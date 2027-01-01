/*
 * PhoneBox 断连看门狗 · AutoJs6 适配器（Android 8+ / 免 root）
 * ==================================================================
 * 状态机逻辑全在同目录 watchdog-core.js（Node 11 项测试 + 真机 Rhino
 * 9 项冒烟均通过，见 README「验证状态」）。本文件只做三件事：
 *   1) 采集信号：PC 心跳 HTTP / PhoneBox 前台断连文案 / 前台包名
 *   2) 执行动作：点刷新(或下拉) -> 重拉 PhoneBox -> 切时钟/相框 App
 *   3) 60s 循环、状态文件、心跳文件、失败截图、通知
 *
 * 【2027-01-01 诚实状态】
 *   - 状态机核心：已测（node --test 11/11；vivo Y83 / AutoJs6 Rhino 冒烟 9/9）。
 *   - 本适配器：语法与 API 按 AutoJs6 6.8.x 编写，但开发机未安装 PhoneBox
 *     （包名 net.oxog.phonebox.deskpanel 来自上游 android/app/build.gradle.kts），
 *     所以心跳地址、断连文案、刷新控件、fallback App 四项必须按真机校准后再用。
 *   - 它不是 PhoneBox 官方组件，只是手机侧的自动化补丁；PhoneBox 官方仓库：
 *     https://github.com/ersinkoc/phonebox （相关讨论 issue #1034）
 *
 * 部署：把 watchdog-core.js 和本文件放同一目录（如 /sdcard/脚本/pb-watchdog/），
 *       先改下面 CONFIG，再用 AutoJs6 运行本文件。
 * ==================================================================
 */

var Core = require("./watchdog-core.js");

var CONFIG = {
  // —— PhoneBox App（包名来自上游构建文件；装机后用 pm list packages 复核）——
  phoneboxPackage: "net.oxog.phonebox.deskpanel",
  phoneboxAppName: "PhoneBox",

  // —— PC 桌面代理心跳：PhoneBox Settings 里那台电脑的局域网 IP，端口默认 8765 ——
  // 手机必须能访问该地址（同一 WiFi / Tailscale）。留空 "" 则只靠前台 UI 文案判断，
  // 一旦切走到时钟 App 就无法再发现恢复（不推荐）。
  heartbeatUrl: "http://192.168.1.20:8765/",
  heartbeatTimeoutMs: 4000,

  checkIntervalMs: 60000,        // 每 60s 巡检一次

  // —— 断连状态文案（按真机实际增删；中英文都列了常见写法）——
  disconnectedNeedles: [
    "断开连接", "连接已断开", "已断开", "连接中断",
    "Disconnected", "Connection lost", "No connection"
  ],
  // —— 刷新/重连控件（reload 动作优先点控件，找不到再下拉）——
  refreshTexts: ["刷新", "重新连接", "重试", "重连", "Refresh", "Reconnect", "Retry"],
  refreshDescs: ["刷新", "重新连接", "重试", "Refresh", "Reconnect", "Retry"],
  usePullDownFallback: true,
  settleMs: 2500,
  launchWaitMs: 5000,

  // —— 断连恢复无望时切换到的 App（时钟 / 相框 / 折时 等）——
  // 优先包名；留空字符串则用应用名启动。下面包名是 vivo/iQOO 自带时钟，
  // 其他品牌请改成自己的时钟/相框，或直接填 "折时" 这类应用名。
  fallbackPackage: "com.android.BBKClock",
  fallbackAppName: "时钟",

  // —— 记录 ——
  logFile: "/sdcard/agent/phonebox-watchdog.log",
  statusFile: "/sdcard/agent/phonebox-watchdog-status.json",
  heartbeatFile: "/sdcard/agent/phonebox-watchdog-heartbeat.txt",
  failShotDir: "/sdcard/agent/watchdog-fails/",
  enableNotification: true,
  keepScreenOn: false,           // 旧机常插电、要保持仪表盘常亮可设 true

  // —— 透传给状态机（一般不用改；含义见 watchdog-core.js DEFAULTS）——
  fsm: {
    failThreshold: 3,
    recoverGoodChecks: 2,
    reloadGraceMs: 120000,
    relaunchCooldownMs: 120000,
    maxRelaunchAttempts: 2,
    fallbackRetryMs: 300000,
    probeGraceMs: 150000
  }
};

/* ---------------- 基础工具 ---------------- */

function nowIso() {
  try { return new Date().toISOString(); } catch (e) { return String(Date.now()); }
}

function log(msg) {
  var line = nowIso() + " " + msg;
  try { console.log(line); } catch (e) {}
  try { files.append(CONFIG.logFile, line + "\n"); } catch (e2) {}
}

function ensureDirs() {
  var files2 = [CONFIG.logFile, CONFIG.statusFile, CONFIG.heartbeatFile];
  for (var i = 0; i < files2.length; i++) {
    var p = files2[i];
    var d = p.substring(0, p.lastIndexOf("/") + 1);
    try { files.ensureDir(d); } catch (e) {}
  }
  try { files.ensureDir(CONFIG.failShotDir); } catch (e) {}
}

function writeStatus(fsm, sig, actionNames) {
  try {
    var s = fsm.snapshot();
    var obj = {
      ts: Date.now(),
      iso: nowIso(),
      phase: s.phase,
      fails: s.fails,
      goods: s.goods,
      level: s.level,
      relaunchAttempts: s.relaunchAttempts,
      stats: s.stats,
      lastSignal: sig,
      lastActions: actionNames
    };
    files.write(CONFIG.statusFile, JSON.stringify(obj, null, 2));
  } catch (e) {}
  try {
    files.write(CONFIG.heartbeatFile, Date.now() + " " + fsm.phase + "\n");
  } catch (e2) {}
}

/* ---------------- 信号采集 ---------------- */

function safeForegroundPkg() {
  try { return currentPackage() || ""; } catch (e) { return ""; }
}

// 返回 true=PC 代理可达 / false=不可达 / null=未配置心跳
function heartbeatOnce() {
  if (!CONFIG.heartbeatUrl) return null;
  var conn = null;
  try {
    var url = new java.net.URL(CONFIG.heartbeatUrl);
    conn = url.openConnection();
    conn.setConnectTimeout(CONFIG.heartbeatTimeoutMs);
    conn.setReadTimeout(CONFIG.heartbeatTimeoutMs);
    conn.setRequestMethod("GET");
    conn.setUseCaches(false);
    var code = conn.getResponseCode();
    // 只要拿到任何 HTTP 状态码（含 401/404），都说明主机和端口活着
    return code > 0;
  } catch (e) {
    return false;
  } finally {
    if (conn) { try { conn.disconnect(); } catch (e2) {} }
  }
}

// 仅当 PhoneBox 在前台时读它的断连文案；不在前台返回 null（读不到，不是 false）
function phoneBoxUiDisconnected(pkg) {
  if (pkg !== CONFIG.phoneboxPackage) return null;
  var needles = CONFIG.disconnectedNeedles;
  for (var i = 0; i < needles.length; i++) {
    var s = needles[i];
    try { if (textContains(s).exists()) return true; } catch (e) {}
    try { if (descContains(s).exists()) return true; } catch (e2) {}
  }
  return false;
}

function collectSignal() {
  var pkg = safeForegroundPkg();
  var hb = null;
  try { hb = heartbeatOnce(); } catch (e) { hb = false; }
  var ui = null;
  if (pkg === CONFIG.phoneboxPackage) {
    try { ui = phoneBoxUiDisconnected(pkg); } catch (e2) { ui = null; }
  }
  return {
    heartbeatOk: hb,
    uiDisconnected: ui,
    foregroundPhoneBox: pkg === CONFIG.phoneboxPackage,
    pkg: pkg
  };
}

/* ---------------- 动作执行 ---------------- */

function clickNodeOrParent(node) {
  try {
    if (node.clickable()) return node.click();
    var p = node.parent();
    for (var i = 0; i < 4 && p; i++) {
      if (p.clickable()) return p.click();
      p = p.parent();
    }
  } catch (e) {}
  try { return node.click(); } catch (e2) { return false; }
}

function findRefreshNode() {
  var i, n;
  for (i = 0; i < CONFIG.refreshTexts.length; i++) {
    try {
      n = text(CONFIG.refreshTexts[i]).findOne(400) ||
          textContains(CONFIG.refreshTexts[i]).findOne(700);
      if (n) return n;
    } catch (e) {}
  }
  for (i = 0; i < CONFIG.refreshDescs.length; i++) {
    try {
      n = desc(CONFIG.refreshDescs[i]).findOne(300) ||
          descContains(CONFIG.refreshDescs[i]).findOne(600);
      if (n) return n;
    } catch (e2) {}
  }
  return null;
}

function doReload() {
  var pkg = safeForegroundPkg();
  // 不在 PhoneBox 前台时找不到它的控件，直接走重拉
  if (pkg !== CONFIG.phoneboxPackage) {
    doRelaunch("reload-while-not-foreground");
    return;
  }
  var node = findRefreshNode();
  if (node) {
    clickNodeOrParent(node);
    sleep(CONFIG.settleMs);
    log("reload: clicked refresh control");
    return;
  }
  if (CONFIG.usePullDownFallback) {
    var w = device.width, h = device.height;
    swipe(Math.round(w / 2), Math.round(h * 0.20),
          Math.round(w / 2), Math.round(h * 0.55), 450);
    sleep(CONFIG.settleMs);
    log("reload: pull-down gesture");
    return;
  }
  log("reload: no control matched and pull-down disabled");
}

function doRelaunch(reason) {
  var ok = false;
  try {
    if (CONFIG.phoneboxPackage) {
      app.launchPackage(CONFIG.phoneboxPackage);
      ok = true;
    }
  } catch (e) { log("launchPackage failed: " + e); }
  if (!ok) {
    try { app.launchApp(CONFIG.phoneboxAppName); } catch (e2) { log("launchApp failed: " + e2); }
  }
  sleep(CONFIG.launchWaitMs);
  log("relaunch phonebox (" + reason + ")");
}

function doOpenFallback() {
  var ok = false;
  try {
    if (CONFIG.fallbackPackage) {
      app.launchPackage(CONFIG.fallbackPackage);
      ok = true;
    }
  } catch (e) {}
  if (!ok) {
    try { app.launchApp(CONFIG.fallbackAppName); } catch (e2) {
      log("fallback launch failed: " + e2);
    }
  }
  log("open fallback app: " + (CONFIG.fallbackPackage || CONFIG.fallbackAppName));
}

function notify(title, content) {
  if (!CONFIG.enableNotification) return;
  try {
    var mgr = context.getSystemService(android.content.Context.NOTIFICATION_SERVICE);
    var chId = "pb-watchdog";
    if (android.os.Build.VERSION.SDK_INT >= 26) {
      var ch = new android.app.NotificationChannel(
        chId, "PhoneBox Watchdog", android.app.NotificationManager.IMPORTANCE_LOW);
      mgr.createNotificationChannel(ch);
      var b = new android.app.Notification.Builder(context, chId)
        .setSmallIcon(android.R.drawable.stat_sys_warning)
        .setContentTitle(title)
        .setContentText(content)
        .setAutoCancel(true);
      mgr.notify(20270101, b.build());
    } else {
      var b2 = new android.app.Notification.Builder(context)
        .setSmallIcon(android.R.drawable.stat_sys_warning)
        .setContentTitle(title)
        .setContentText(content)
        .setAutoCancel(true);
      mgr.notify(20270101, b2.build());
    }
  } catch (e) { log("notify failed: " + e); }
}

function saveFailShot() {
  try {
    var p = CONFIG.failShotDir + "tick-" + Date.now() + ".png";
    var img = captureScreen();
    images.save(img, p);
    try { img.recycle(); } catch (e) {}
    log("fail screenshot saved: " + p);
  } catch (e) {
    log("screenshot skipped (permission?): " + e);
  }
}

/* ---------------- 主循环 ---------------- */

function main() {
  try { auto.waitFor(); } catch (e) { log("accessibility not ready: " + e); }
  ensureDirs();
  if (CONFIG.keepScreenOn) {
    try { device.keepScreenOn(24 * 3600 * 1000); } catch (e) {}
  }

  var fsm = Core.create(CONFIG.fsm);
  log("=== watchdog start pkg=" + CONFIG.phoneboxPackage +
      " heartbeat=" + (CONFIG.heartbeatUrl || "(none)") +
      " fallback=" + (CONFIG.fallbackPackage || CONFIG.fallbackAppName) +
      " interval=" + CONFIG.checkIntervalMs + "ms");
  writeStatus(fsm, null, "started");

  var tick = 0;
  while (true) {
    tick++;
    try {
      var sig = collectSignal();
      var actions = fsm.observe(sig);
      var names = [];
      for (var i = 0; i < actions.length; i++) {
        var a = actions[i];
        names.push(a.type);
        if (a.type === "reload-phonebox") {
          doReload();
        } else if (a.type === "relaunch-phonebox") {
          doRelaunch(a.reason || "");
        } else if (a.type === "open-fallback-app") {
          doOpenFallback();
        } else if (a.type === "recovered") {
          notify("PhoneBox 看门狗：已恢复", "从 " + a.from + " 恢复，继续值守");
        }
      }
      writeStatus(fsm, sig, names.join(","));
      if (names.length) {
        log("tick#" + tick + " pkg=" + sig.pkg + " hb=" + sig.heartbeatOk +
            " ui=" + sig.uiDisconnected + " -> " + names.join("|"));
      }
    } catch (e) {
      log("tick error: " + e);
      if (tick % 5 === 0) saveFailShot();
    }
    sleep(CONFIG.checkIntervalMs);
  }
}

main();
