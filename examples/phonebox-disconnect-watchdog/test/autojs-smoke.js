/*
 * AutoJs6 真机冒烟（不是 node 测试）：把 watchdog-core.js 放到同目录，
 * 用 AutoJs6 运行本文件（或 engines.execScriptFile），结果写到
 * /sdcard/agent/wd-smoke/result.txt。
 *
 * 目的：验证 ES5 版状态机在手机 Rhino 引擎上能加载、跑通关键时序。
 * 不启动任何 App、不点屏、不碰 UI，只做内存计算 + 写结果文件。
 */
(function () {
  var OUT = "/sdcard/agent/wd-smoke/result.txt";
  var lines = [];
  var checks = 0;
  var failures = 0;

  function out(s) { lines.push(String(s)); }
  function check(name, cond) {
    checks++;
    if (cond) { out("  ok " + name); }
    else { failures++; out("  FAIL " + name); }
  }

  try {
    var Core = null;
    var loadMode = "";
    try {
      Core = require("./core.js");
      loadMode = "require(./core.js)";
    } catch (e1) {
      out("require 失败，转 eval：" + e1);
      var src = files.read("/sdcard/agent/wd-smoke/core.js");
      eval(src);
      if (typeof module !== "undefined" && module.exports && module.exports.create) {
        Core = module.exports;
      } else if (typeof PhoneBoxWatchdogCore !== "undefined") {
        Core = PhoneBoxWatchdogCore;
      }
      loadMode = "eval(files.read core.js)";
    }

    check("core 加载成功 (" + loadMode + ")", !!(Core && Core.create && Core.healthOf));
    out("core keys=" + Object.keys(Core).join(","));

    // 场景 1：防抖 + reload + 恢复
    var fsm = Core.create({});
    var a;
    fsm.observe({ heartbeatOk: false }, 0);
    fsm.observe({ heartbeatOk: false }, 60000);
    a = fsm.observe({ heartbeatOk: false }, 120000);
    check("第3次坏信号触发 reload", a.length === 1 && a[0].type === "reload-phonebox");
    check("phase=unhealthy", fsm.phase === "unhealthy");

    fsm.observe({ heartbeatOk: true }, 180000);
    a = fsm.observe({ heartbeatOk: true }, 240000);
    check("连续2次好信号 -> recovered", a.length === 1 && a[0].type === "recovered");
    check("恢复后 phase=ok", fsm.phase === "ok");

    // 场景 2：激进配置快速走完整阶梯
    var f2 = Core.create({
      failThreshold: 1, recoverGoodChecks: 1,
      reloadGraceMs: 0, relaunchCooldownMs: 0, maxRelaunchAttempts: 1
    });
    var seq = [];
    a = f2.observe({ heartbeatOk: false }, 0); seq.push(a[0].type);
    a = f2.observe({ heartbeatOk: false }, 1); seq.push(a[0].type);
    a = f2.observe({ heartbeatOk: false }, 2); seq.push(a[0].type);
    check("阶梯 reload>relaunch>fallback",
      seq.join(">") === "reload-phonebox>relaunch-phonebox>open-fallback-app");
    check("最终 phase=fallback", f2.phase === "fallback");
    a = f2.observe({ heartbeatOk: true }, 3);
    check("fallback 恢复带拉回动作", a.length === 2 &&
      a[0].type === "recovered" && a[1].type === "relaunch-phonebox");

    // 场景 3：信号归一
    check("health false/unknown/true",
      Core.healthOf({ heartbeatOk: false }) === false &&
      Core.healthOf({}) === null &&
      Core.healthOf({ uiDisconnected: false, foregroundPhoneBox: true }) === true);

    out("");
    out("checks=" + checks + " failures=" + failures);
    out(failures === 0 ? "RESULT PASS" : "RESULT FAIL");
  } catch (e) {
    out("RESULT FAIL 异常: " + e);
    try { out("stack: " + (e.stack || "")); } catch (_) {}
  }

  try {
    files.ensureDir("/sdcard/agent/wd-smoke/");
    files.write(OUT, lines.join("\n"));
  } catch (we) {
    // 最后兜底：控制台
    console.log(lines.join("\n"));
    console.log("write result failed: " + we);
  }
})();
