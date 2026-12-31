/*
 * phonebox-demo-runner.js — 真机验证脚本（演示取证用，不是完整交付工程）
 * ------------------------------------------------------------------
 * 在真实 vivo Y83（Android 8.1 / 横屏 1520x720 / Edge 138）上证明：
 *   Edge 打开本地仪表盘 -> 点工具栏「刷新」-> 页面确实重新加载。
 *
 * 双重验证：
 *   1) 主判据 HTTP 命中：demo-server.js 对每次 dashboard.html 请求计数，
 *      脚本点刷新后轮询 /hits，命中数 +1 即“页面真的被重新加载”。
 *      （为什么不用无障碍读数字：Edge 把工具栏和网页放在不同无障碍窗口，
 *        选择器默认只查活动窗口，点了工具栏后可能读不到网页节点。）
 *   2) 辅判据：best-effort 读左侧大数字，读到就记，读不到不影响结论。
 *
 * 演示节奏故意调短（约 8s/轮）；真实定时刷新请用同目录上级 phonebox-refresh.js，
 * 间隔通常 15 分钟。只跑 CYCLES 次即退出，不常驻。
 *
 * 结果：/sdcard/agent/phonebox-demo-result.json（每轮落盘）
 *       /sdcard/agent/phonebox-demo-log.txt
 */

"use strict";

var CONFIG = {
  pkg: "com.microsoft.emmx",
  url: "http://127.0.0.1:8080/dashboard.html",
  hitsUrl: "http://127.0.0.1:8080/hits",
  cycles: 4,
  settleMs: 4500,
  hitWaitMs: 9000,
  gapMs: 8000,
  resultPath: "/sdcard/agent/phonebox-demo-result.json",
  logPath: "/sdcard/agent/phonebox-demo-log.txt",
  countRegion: { maxCx: 690, minCy: 330, maxCy: 650 }
};

function ts() { return new Date().toISOString(); }
function log(msg) {
  var line = ts() + " " + msg;
  try { console.log(line); } catch (e) {}
  try { files.append(CONFIG.logPath, line + "\n"); } catch (e) {}
}
function writeResult(r) {
  try { files.write(CONFIG.resultPath, JSON.stringify(r, null, 2)); } catch (e) { log("write result fail: " + e); }
}

function ensureForeground() {
  try {
    if (currentPackage() !== CONFIG.pkg) {
      log("target not foreground (" + currentPackage() + ") -> launchPackage");
      app.launchPackage(CONFIG.pkg);
      sleep(6000);
    }
  } catch (e) { log("ensureForeground error: " + e); }
}

// 主判据：读 demo-server 的命中数；失败返回 null
function getHits() {
  try {
    var res = http.get(CONFIG.hitsUrl, { timeout: 4000 });
    var b = res.body;
    var s = b && typeof b.string === "function" ? b.string() : ("" + b);
    var j = JSON.parse(s);
    return (typeof j.dashboardHits === "number") ? j.dashboardHits : null;
  } catch (e) { log("getHits error: " + e); return null; }
}

// 辅判据：best-effort 读左侧 hero 大数字（单窗口选择器，可能因 Edge 多窗口读不到）
function readCount() {
  try {
    var nodes = textMatches("^\\d{1,5}$").find();
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var t = ("" + (n.text() || n.desc() || "")).trim();
      if (!/^\d{1,5}$/.test(t)) continue;
      var b = n.bounds(), cx = b.centerX(), cy = b.centerY();
      if (cx < CONFIG.countRegion.maxCx && cy > CONFIG.countRegion.minCy && cy < CONFIG.countRegion.maxCy) {
        return parseInt(t, 10);
      }
    }
  } catch (e) { /* best-effort */ }
  return null;
}

function clickNodeOrParent(node) {
  try {
    var b = node.bounds(), cx = b.centerX(), cy = b.centerY();
    try { click(cx, cy); return "gesture-click@" + cx + "," + cy; } catch (e1) {}
    try { if (node.clickable()) { node.click(); return "node.click"; } } catch (e2) {}
    var p = node.parent();
    for (var i = 0; i < 5 && p; i++) {
      try { if (p.clickable()) { p.click(); return "parent.click" + i; } } catch (e3) {}
      p = p.parent();
    }
  } catch (e) { log("clickNodeOrParent error: " + e); }
  return "click-failed";
}

function triggerRefresh() {
  var n = null;
  try { n = desc("刷新").findOne(2200) || descContains("刷新").findOne(900); } catch (e) {}
  if (n) return clickNodeOrParent(n);
  try { n = text("刷新").findOne(800) || textContains("刷新").findOne(800); } catch (e) {}
  if (n) return clickNodeOrParent(n);
  try {
    var w = device.width, h = device.height;
    swipe(Math.round(w / 2), Math.round(h * 0.22), Math.round(w / 2), Math.round(h * 0.62), 480);
    return "pull-down";
  } catch (e) { return "no-control"; }
}

function main() {
  try { auto.waitFor(); } catch (e) { log("a11y not ready: " + e); }
  try { device.keepScreenOn(15 * 60 * 1000); } catch (e) {}
  try { files.ensureDir("/sdcard/agent/"); } catch (e) {}

  var result = {
    ok: false, verify: "http-hits", pkg: CONFIG.pkg, url: CONFIG.url,
    startedAt: ts(), device: "", note: "", cycles: []
  };
  try { result.device = device.brand + " " + device.model + " Android " + device.release + " " + device.width + "x" + device.height; } catch (e) {}
  result.note = "主判据=/hits 命中递增；digit 为 best-effort（Edge 工具栏与网页分属不同无障碍窗口）";
  writeResult(result);
  log("=== demo runner start cycles=" + CONFIG.cycles + " ===");

  ensureForeground();
  sleep(1200);

  var allReloaded = true;
  for (var i = 1; i <= CONFIG.cycles; i++) {
    var cyc = { i: i, at: ts(), action: null, hitsBefore: null, hitsAfter: null, reloaded: false, digitBefore: null, digitAfter: null };
    try {
      cyc.hitsBefore = getHits();
      cyc.digitBefore = readCount();
      cyc.action = triggerRefresh();
      log("cycle " + i + " " + cyc.action + " hits " + cyc.hitsBefore + " digit " + cyc.digitBefore);

      sleep(CONFIG.settleMs);

      var deadline = Date.now() + CONFIG.hitWaitMs;
      var h1 = getHits();
      while ((h1 == null || (cyc.hitsBefore != null && h1 <= cyc.hitsBefore)) && Date.now() < deadline) {
        sleep(800);
        h1 = getHits();
      }
      cyc.hitsAfter = h1;
      cyc.digitAfter = readCount();
      cyc.reloaded = (cyc.hitsBefore != null && cyc.hitsAfter != null && cyc.hitsAfter > cyc.hitsBefore);
      if (!cyc.reloaded) allReloaded = false;
      log("cycle " + i + " hits " + cyc.hitsBefore + "->" + cyc.hitsAfter +
          " reloaded=" + cyc.reloaded + " digit " + cyc.digitBefore + "->" + cyc.digitAfter);
    } catch (e) {
      cyc.error = String(e);
      allReloaded = false;
      log("cycle " + i + " ERROR " + e);
    }
    result.cycles.push(cyc);
    result.ok = allReloaded;
    result.finishedAt = ts();
    writeResult(result);
    if (i < CONFIG.cycles) sleep(CONFIG.gapMs);
  }

  result.ok = allReloaded;
  result.finishedAt = ts();
  writeResult(result);
  log("=== demo runner done ok=" + result.ok + " ===");
  try { device.cancelKeepingAwake(); } catch (e) {}
}

main();
