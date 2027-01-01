/*
 * PhoneBox 断连看门狗 · 纯状态机核心（无 AutoJs6 / 无 Android 依赖）
 * ------------------------------------------------------------------
 * 同一份代码两处跑：
 *   - Node：node --test test/watchdog-core.test.js（mock 时钟/信号）
 *   - AutoJs6(Rhino)：phonebox-watchdog.js 用 require 或 eval 加载
 *
 * 设计目标：旧手机当 PhoneBox 仪表盘时，PC 关机 / 断连 / 配对丢失后，
 *   不要立刻乱点乱跳——连续 N 次坏信号才动作；恢复也要连续 M 次好信号
 *   才确认，防抖动；恢复手段按 刷新 -> 重拉 App -> 切时钟/相框 逐级升级，
 *   切走后仍靠 PC 心跳探测恢复，恢复后自动把 PhoneBox 拉回前台。
 *
 * 本文件不含任何设备 API；所有时间由 observe(sig, nowMs) 参数注入，
 * 方便测试。ES5 语法（与生产桥 00-agent-v39.js 同档，Rhino 可跑）。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PhoneBoxWatchdogCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof this !== "undefined" ? this : null), function () {
  "use strict";

  var DEFAULTS = {
    failThreshold: 3,          // 连续坏信号 N 次才判定异常（60s 巡检 ≈ 3 分钟防抖）
    recoverGoodChecks: 2,      // 异常后连续好信号 N 次才宣布恢复（防抖动）
    reloadGraceMs: 120000,     // 发出 reload 后等多久仍坏才升级 relaunch
    relaunchCooldownMs: 120000,// 两次 relaunch 之间最小间隔
    maxRelaunchAttempts: 2,    // 升级到 fallback 前最多 relaunch 次数（不含首次升级那次）
    fallbackRetryMs: 300000,   // 切到 fallback App 后，多久探测性拉回 PhoneBox 一次
    probeGraceMs: 150000       // 探测性 relaunch 后多久仍坏 -> 把 fallback App 切回前台
  };

  /**
   * 把三路原始信号归一成 true(好) / false(坏) / null(未知，不计数)。
   * sig:
   *   heartbeatOk        true=PC 心跳通；false=HTTP 超时/拒绝；null/undefined=未配置
   *   uiDisconnected     true=PhoneBox 前台读到断连文案；false=前台是 PhoneBox 且无断连文案；
   *                      null=当前不在 PhoneBox 前台，读不到它的 UI
   *   foregroundPhoneBox 前台包名是否为 PhoneBox（布尔，可选）
   *
   * 冲突时“明确坏”优先：看门狗漏判一次断连的代价 > 误触发一次刷新。
   */
  function healthOf(sig) {
    if (!sig || typeof sig !== "object") return null;
    var hb = sig.heartbeatOk;
    var ui = sig.uiDisconnected;
    var fg = sig.foregroundPhoneBox;

    var explicitBad = (hb === false) || (ui === true);
    var explicitGood = (hb === true) || (ui === false && fg === true);

    if (explicitBad) return false;
    if (explicitGood) return true;
    return null;
  }

  function create(opts) {
    var cfg = {};
    var k;
    for (k in DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULTS, k)) cfg[k] = DEFAULTS[k];
    }
    if (opts) {
      for (k in opts) {
        if (Object.prototype.hasOwnProperty.call(opts, k) && opts[k] !== undefined) cfg[k] = opts[k];
      }
    }

    var fsm = {
      cfg: cfg,
      phase: "ok",              // ok | degraded | unhealthy | fallback
      fails: 0,                 // 连续坏信号数（好信号清零）
      goods: 0,                 // 非 ok 阶段连续好信号数
      level: 0,                 // 恢复阶梯：0 未动作 / 1 reload / 2 relaunch / 3 fallback
      relaunchAttempts: 0,      // 当前阶梯已发 relaunch 次数
      nextRecoveryAt: 0,        // 冷却闸门（ms 时间戳）
      lastProbeAt: 0,           // fallback 阶段上次探测 relaunch
      restoreFallbackAt: 0,     // 探测后该把 fallback 切回的时间
      fallbackRestored: false,  // 本轮探测后是否已切回 fallback
      stats: {
        checks: 0, unknown: 0, good: 0, bad: 0,
        reloads: 0, relaunches: 0, fallbacks: 0, recoveries: 0
      },
      events: []
    };

    function emit(ev, now) {
      ev.t = now;
      fsm.events.push(ev);
      if (fsm.events.length > 200) fsm.events.shift();
    }

    function pushAction(list, a, now) {
      list.push(a);
      var ev = { type: "action", action: a.type };
      if (a.reason) ev.reason = a.reason;
      emit(ev, now);
    }

    /**
     * 喂一次巡检信号。返回本次要执行的动作数组（可能为空）。
     * 动作：
     *   {type:"reload-phonebox", reason}
     *   {type:"relaunch-phonebox", reason, attempt}
     *   {type:"open-fallback-app", reason}
     *   {type:"recovered", from}            仅日志/通知，不需要操作 App
     *   {type:"relaunch-phonebox", reason:"recovered-from-fallback"} 恢复后拉回前台
     */
    fsm.observe = function (sig, now) {
      var t = (typeof now === "number") ? now : Date.now();
      var actions = [];
      var h = healthOf(sig);
      fsm.stats.checks++;

      if (h === null) {
        fsm.stats.unknown++;
        emit({ type: "unknown" }, t);
        return actions;
      }

      /* ---------- 好信号 ---------- */
      if (h === true) {
        fsm.stats.good++;
        fsm.fails = 0;

        if (fsm.phase === "ok") {
          fsm.goods = 0;
          return actions;
        }

        fsm.goods++;
        if (fsm.goods < cfg.recoverGoodChecks) return actions;

        var from = fsm.phase;
        fsm.phase = "ok";
        fsm.level = 0;
        fsm.relaunchAttempts = 0;
        fsm.nextRecoveryAt = 0;
        fsm.lastProbeAt = 0;
        fsm.restoreFallbackAt = 0;
        fsm.fallbackRestored = false;
        fsm.goods = 0;
        fsm.stats.recoveries++;

        actions.push({ type: "recovered", from: from });
        emit({ type: "recovered", from: from }, t);
        if (from === "fallback") {
          fsm.stats.relaunches++;
          pushAction(actions, { type: "relaunch-phonebox", reason: "recovered-from-fallback", attempt: 0 }, t);
        }
        return actions;
      }

      /* ---------- 坏信号 ---------- */
      fsm.stats.bad++;
      fsm.goods = 0;
      fsm.fails++;

      if (fsm.phase === "ok") {
        fsm.phase = "degraded";
        emit({ type: "degraded", fails: fsm.fails }, t);
      }

      // 防抖阈值未到：只记录，不动作
      if (fsm.phase === "degraded" && fsm.fails < cfg.failThreshold) {
        return actions;
      }

      // 阈值到达：degraded -> unhealthy，立即允许第一级动作
      if (fsm.phase === "degraded") {
        fsm.phase = "unhealthy";
        fsm.level = 0;
        fsm.relaunchAttempts = 0;
        fsm.nextRecoveryAt = t;
        emit({ type: "unhealthy", fails: fsm.fails }, t);
      }

      /* ----- fallback 阶段：低频探测 + 探测失败切回时钟 ----- */
      if (fsm.phase === "fallback") {
        if (fsm.lastProbeAt === 0 || t >= fsm.nextRecoveryAt) {
          fsm.lastProbeAt = t;
          fsm.nextRecoveryAt = t + cfg.fallbackRetryMs;
          fsm.restoreFallbackAt = t + cfg.probeGraceMs;
          fsm.fallbackRestored = false;
          fsm.relaunchAttempts++;
          fsm.stats.relaunches++;
          pushAction(actions, {
            type: "relaunch-phonebox",
            reason: "fallback-probe",
            attempt: fsm.relaunchAttempts
          }, t);
          return actions;
        }
        if (!fsm.fallbackRestored && fsm.restoreFallbackAt && t >= fsm.restoreFallbackAt) {
          fsm.fallbackRestored = true;
          fsm.stats.fallbacks++;
          pushAction(actions, { type: "open-fallback-app", reason: "probe-still-bad-restore" }, t);
        }
        return actions;
      }

      /* ----- unhealthy 恢复阶梯（冷却闸门） ----- */
      if (t < fsm.nextRecoveryAt) return actions;

      if (fsm.level === 0) {
        fsm.level = 1;
        fsm.stats.reloads++;
        fsm.nextRecoveryAt = t + cfg.reloadGraceMs;
        pushAction(actions, { type: "reload-phonebox", reason: "fail-threshold" }, t);
        return actions;
      }

      if (fsm.level === 1) {
        fsm.level = 2;
        fsm.relaunchAttempts = 1;
        fsm.stats.relaunches++;
        fsm.nextRecoveryAt = t + cfg.relaunchCooldownMs;
        pushAction(actions, { type: "relaunch-phonebox", reason: "reload-did-not-recover", attempt: 1 }, t);
        return actions;
      }

      if (fsm.level === 2) {
        if (fsm.relaunchAttempts < cfg.maxRelaunchAttempts) {
          fsm.relaunchAttempts++;
          fsm.stats.relaunches++;
          fsm.nextRecoveryAt = t + cfg.relaunchCooldownMs;
          pushAction(actions, {
            type: "relaunch-phonebox",
            reason: "relaunch-retry",
            attempt: fsm.relaunchAttempts
          }, t);
          return actions;
        }

        // relaunch 用尽仍坏 -> 切 fallback App，进入低频探测
        fsm.level = 3;
        fsm.phase = "fallback";
        fsm.lastProbeAt = t;
        fsm.nextRecoveryAt = t + cfg.fallbackRetryMs;
        fsm.restoreFallbackAt = 0;
        fsm.fallbackRestored = true; // 下面这个动作本身就是切 fallback
        fsm.stats.fallbacks++;
        pushAction(actions, { type: "open-fallback-app", reason: "relaunch-exhausted" }, t);
        return actions;
      }

      return actions;
    };

    fsm.snapshot = function () {
      return {
        phase: fsm.phase,
        fails: fsm.fails,
        goods: fsm.goods,
        level: fsm.level,
        relaunchAttempts: fsm.relaunchAttempts,
        nextRecoveryAt: fsm.nextRecoveryAt,
        stats: fsm.stats
      };
    };

    return fsm;
  }

  return { create: create, healthOf: healthOf, DEFAULTS: DEFAULTS };
});
