/*
 * PhoneBox 旧手机 · 第三方 App 定时刷新小样（免费模板 / starter）
 * ------------------------------------------------------------------
 * 适用：AutoJs6（免 root，Android 8+）。PhoneBox 本身负责把旧手机变成
 *       电脑状态屏/触控台；它不负责自动化“第三方安卓 App”。本脚本补的是
 *       后一段：定时打开某个 App → 点“刷新”（或下拉刷新）→ 失败截图/重试。
 *
 * 这是“单页面 + 固定刷新控件 + 失败重试/截图”的演示模板，不是完整交付工程。
 * 按你的 App 校准控件、开机/崩溃自恢复、条件提醒、多页面、远程配置等属于定制。
 *
 * 免费/付费边界与下单：见同目录 README.md
 *   商品：https://afdian.com/item/f64fd994ff3a11f1980e525400c8052f
 */

// ====================== 按目标 App 修改这一段 ======================
const CONFIG = {
  appName: "小红书",              // 不知道包名就用应用名；知道包名优先填 packageName
  packageName: "",               // 例如 "com.xingin.xhs"；留空则用 appName 启动
  intervalMin: 15,               // 刷新间隔（分钟）
  // 刷新控件的文字 / 描述（任一命中即可；不同 App 叫法不同，按实际改；都没有就留空走下拉）
  refreshTexts: ["刷新", "重新加载", "Retry", "Refresh", "换一换"],
  refreshDescs: ["刷新", "Refresh", "reload", "重新加载"],
  usePullDownFallback: true,     // 找不到按钮时，用下拉刷新兜底
  settleMs: 2500,                // 点击/下拉后等待加载的毫秒
  launchWaitMs: 5000,            // 启动 App 后等待毫秒
  failShotDir: "/sdcard/脚本/refresh-fails/",
  heartbeatFile: "/sdcard/agent/phonebox-refresh-heartbeat.txt",
  maxFailsBeforeRelaunch: 3,     // 连续失败 N 次 → 回桌面并重新拉起 App
  keepScreenOn: true             // 运行期间保持亮屏（旧手机常插电时建议 true）
};
// ===================================================================

function nowIso() {
  try { return new Date().toISOString(); } catch (e) { return String(Date.now()); }
}

function log(msg) {
  const line = nowIso() + " " + msg;
  try { console.log(line); } catch (e) {}
  try { files.append(CONFIG.heartbeatFile, line + "\n"); } catch (e) {}
}

function ensureDirs() {
  try { new java.io.File(CONFIG.failShotDir).mkdirs(); } catch (e) {}
  try {
    const dir = CONFIG.heartbeatFile.substring(0, CONFIG.heartbeatFile.lastIndexOf("/") + 1);
    new java.io.File(dir).mkdirs();
  } catch (e) {}
}

function startTarget() {
  if (CONFIG.packageName) {
    app.launchPackage(CONFIG.packageName);
  } else {
    app.launchApp(CONFIG.appName);
  }
  sleep(CONFIG.launchWaitMs);
}

function findRefreshNode() {
  let n = null;
  for (const t of CONFIG.refreshTexts) {
    try { n = text(t).findOne(500) || textContains(t).findOne(900); } catch (e) { n = null; }
    if (n) return n;
  }
  for (const d of CONFIG.refreshDescs) {
    try { n = desc(d).findOne(500) || descContains(d).findOne(900); } catch (e) { n = null; }
    if (n) return n;
  }
  return null;
}

function clickNodeOrParent(node) {
  // 有些 App 文字节点本身不可点，点它可点击的父节点
  try {
    if (node.clickable()) return node.click();
    let p = node.parent();
    for (let i = 0; i < 4 && p; i++) {
      if (p.clickable()) return p.click();
      p = p.parent();
    }
  } catch (e) {}
  try { return node.click(); } catch (e2) { return false; }
}

function pullDownRefresh() {
  const w = device.width, h = device.height;
  swipe(Math.round(w / 2), Math.round(h * 0.20),
        Math.round(w / 2), Math.round(h * 0.55), 450);
}

function saveFailShot(tag) {
  try {
    const p = CONFIG.failShotDir + "fail-" + Date.now() + "-" + tag + ".png";
    const img = captureScreen();   // 首次需授予“屏幕录制/截图”权限；拒绝则只记日志
    images.save(img, p);
    try { img.recycle(); } catch (e) {}
    log("saved fail screenshot " + p);
  } catch (e) {
    log("screenshot skipped (no capture permission?): " + e);
  }
}

function refreshOnce() {
  startTarget();
  let node = null;
  try { node = findRefreshNode(); } catch (e) { log("find node error: " + e); }

  if (node) {
    clickNodeOrParent(node);
    sleep(CONFIG.settleMs);
    return "clicked-refresh";
  }
  if (CONFIG.usePullDownFallback) {
    pullDownRefresh();
    sleep(CONFIG.settleMs);
    return "pull-down-refresh";
  }
  return "no-refresh-control";
}

function main() {
  try { auto.waitFor(); } catch (e) { log("accessibility service not ready: " + e); }
  ensureDirs();
  if (CONFIG.keepScreenOn) {
    try { device.keepScreenOn(24 * 3600 * 1000); } catch (e) {}
  }
  log("starter started; target=" + (CONFIG.packageName || CONFIG.appName) +
      " interval=" + CONFIG.intervalMin + "min");

  let fails = 0;
  while (true) {
    try {
      const r = refreshOnce();
      fails = 0;
      log("ok " + r);
    } catch (e) {
      fails++;
      log("refresh error (" + fails + "): " + e);
      saveFailShot("e" + fails);
      if (fails >= CONFIG.maxFailsBeforeRelaunch) {
        // 无 root 模板不强行 force-stop；回桌面再重新拉起，多数情况下能回到干净前台。
        // 真正的“杀进程重启 / 开机自启 / 崩溃看门狗”属于定制档（见 README）。
        log("too many failures -> home + relaunch target");
        try { home(); sleep(1200); } catch (e2) {}
        try { startTarget(); } catch (e3) { log("relaunch failed: " + e3); }
        fails = 0;
      }
    }
    sleep(CONFIG.intervalMin * 60 * 1000);
  }
}

main();
