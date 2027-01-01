/*
 * watchdog-core 状态机测试（node --test）
 * 运行：node --test test/
 * 全部用显式时间戳，不依赖真实时钟；信号全部 mock。
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const Core = require("../watchdog-core.js");

const T0 = 0;
const MIN = 60 * 1000;

function badHb() { return { heartbeatOk: false }; }
function goodHb() { return { heartbeatOk: true }; }

// 连续喂 n 次坏信号（每次间隔 60s），返回所有动作
function feedBad(fsm, n, start) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = (start || 0) + i * MIN;
    const acts = fsm.observe(badHb(), t);
    for (const a of acts) out.push(Object.assign({ t: t }, a));
  }
  return out;
}

test("healthOf 信号归一矩阵", () => {
  const h = Core.healthOf;
  assert.equal(h({ heartbeatOk: false }), false);
  assert.equal(h({ heartbeatOk: true }), true);
  assert.equal(h({ uiDisconnected: true }), false);
  assert.equal(h({ uiDisconnected: false, foregroundPhoneBox: true }), true);
  assert.equal(h({}), null);
  assert.equal(h(null), null);
  assert.equal(h(undefined), null);
  // 冲突时明确坏优先（漏判代价 > 误刷新）
  assert.equal(h({ heartbeatOk: false, uiDisconnected: false, foregroundPhoneBox: true }), false);
  assert.equal(h({ heartbeatOk: true, uiDisconnected: true }), false);
  // 只有“不在前台”的 UI 未知 + 无心跳 => 未知，不允许瞎判
  assert.equal(h({ uiDisconnected: null, foregroundPhoneBox: false }), null);
});

test("正常时连续好信号不产生任何动作", () => {
  const fsm = Core.create();
  for (let i = 0; i < 10; i++) {
    assert.deepEqual(fsm.observe(goodHb(), i * MIN), []);
  }
  assert.equal(fsm.phase, "ok");
  assert.equal(fsm.stats.checks, 10);
  assert.equal(fsm.stats.good, 10);
  assert.equal(fsm.stats.reloads, 0);
});

test("未知信号不计数、不触发动作（避免无检测通道时误动）", () => {
  const fsm = Core.create();
  for (let i = 0; i < 10; i++) {
    assert.deepEqual(fsm.observe({}, i * MIN), []);
  }
  assert.equal(fsm.phase, "ok");
  assert.equal(fsm.fails, 0);
  assert.equal(fsm.stats.unknown, 10);
});

test("防抖：前两次坏只降级不动作，第三次才 reload", () => {
  const fsm = Core.create();
  assert.deepEqual(fsm.observe(badHb(), 0), []);
  assert.equal(fsm.phase, "degraded");
  assert.deepEqual(fsm.observe(badHb(), MIN), []);
  assert.equal(fsm.fails, 2);

  const acts = fsm.observe(badHb(), 2 * MIN);
  assert.equal(acts.length, 1);
  assert.equal(acts[0].type, "reload-phonebox");
  assert.equal(fsm.phase, "unhealthy");
  assert.equal(fsm.stats.reloads, 1);
});

test("恢复阶梯完整时序：reload -> relaunch x2 -> fallback -> 探测 -> 切回", () => {
  const fsm = Core.create();
  const seq = [];
  // 从 t=0 到 t=1080s，每 60s 一次坏信号
  for (let i = 0; i <= 18; i++) {
    const t = i * MIN;
    const acts = fsm.observe(badHb(), t);
    for (const a of acts) seq.push({ t: t, type: a.type, reason: a.reason, attempt: a.attempt });
  }
  const types = seq.map((s) => s.t / 1000 + "s:" + s.type + (s.attempt ? "#" + s.attempt : "") + (s.reason ? "(" + s.reason + ")" : ""));
  // 关键时间点（默认配置，见文件头计算）
  assert.deepEqual(types, [
    "120s:reload-phonebox(fail-threshold)",
    "240s:relaunch-phonebox#1(reload-did-not-recover)",
    "360s:relaunch-phonebox#2(relaunch-retry)",
    "480s:open-fallback-app(relaunch-exhausted)",
    "780s:relaunch-phonebox#3(fallback-probe)",
    "960s:open-fallback-app(probe-still-bad-restore)",
    "1080s:relaunch-phonebox#4(fallback-probe)"
  ]);
  assert.equal(fsm.phase, "fallback");
  assert.equal(fsm.stats.reloads, 1);
  assert.equal(fsm.stats.relaunches, 4);
  assert.equal(fsm.stats.fallbacks, 2); // 进入 + 探测失败切回
});

test("reload 后恢复：连续 2 次好信号 -> recovered，不升级 relaunch", () => {
  const fsm = Core.create();
  feedBad(fsm, 3, 0); // 120s 已发 reload
  assert.equal(fsm.stats.reloads, 1);

  assert.deepEqual(fsm.observe(goodHb(), 3 * MIN), []); // 第 1 次好，还在确认
  const acts = fsm.observe(goodHb(), 4 * MIN);          // 第 2 次好
  assert.equal(acts.length, 1);
  assert.equal(acts[0].type, "recovered");
  assert.equal(acts[0].from, "unhealthy");
  assert.equal(fsm.phase, "ok");
  assert.equal(fsm.stats.recoveries, 1);
  assert.equal(fsm.stats.relaunches, 0);
  assert.equal(fsm.stats.fallbacks, 0);

  // 重新武装：再来 3 次坏，应能再次 reload（计数器已复位）
  feedBad(fsm, 3, 5 * MIN);
  assert.equal(fsm.stats.reloads, 2);
});

test("fallback 中恢复：recovered + 自动拉回 PhoneBox", () => {
  const fsm = Core.create();
  feedBad(fsm, 9, 0); // 到 480s 已进入 fallback
  assert.equal(fsm.phase, "fallback");

  assert.deepEqual(fsm.observe(goodHb(), 9 * MIN), []);
  const acts = fsm.observe(goodHb(), 10 * MIN);
  assert.equal(acts.length, 2);
  assert.equal(acts[0].type, "recovered");
  assert.equal(acts[0].from, "fallback");
  assert.equal(acts[1].type, "relaunch-phonebox");
  assert.equal(acts[1].reason, "recovered-from-fallback");
  assert.equal(fsm.phase, "ok");
  assert.equal(fsm.stats.recoveries, 1);
});

test("fallback 探测后若立即转好，不需要切回动作，直接恢复", () => {
  const fsm = Core.create();
  feedBad(fsm, 9, 0); // 480s fallback
  // 780s 探测 relaunch（仍坏才会继续）
  let acts = fsm.observe(badHb(), 13 * MIN); // 780s
  assert.equal(acts.length, 1);
  assert.equal(acts[0].type, "relaunch-phonebox");
  // 探测后下一次巡检心跳恢复，连续两次好
  assert.deepEqual(fsm.observe(goodHb(), 14 * MIN), []);
  acts = fsm.observe(goodHb(), 15 * MIN);
  assert.equal(acts[0].type, "recovered");
  assert.equal(acts[1].type, "relaunch-phonebox");
  // 不应再发 open-fallback
  assert.equal(fsm.stats.fallbacks, 1);
});

test("冷却闸门：reload 宽限期内即使继续坏也不升级", () => {
  const fsm = Core.create();
  feedBad(fsm, 3, 0); // t=120 reload，next=240
  const early = fsm.observe(badHb(), 121 * 1000);
  assert.deepEqual(early, []);
  assert.equal(fsm.fails, 4);
  assert.equal(fsm.level, 1);
});

test("自定义激进配置：阈值1/恢复1/零冷却，坏->reload->relaunch->fallback 快速走完", () => {
  const fsm = Core.create({
    failThreshold: 1,
    recoverGoodChecks: 1,
    reloadGraceMs: 0,
    relaunchCooldownMs: 0,
    maxRelaunchAttempts: 1,
    fallbackRetryMs: 1000,
    probeGraceMs: 1000
  });
  let a = fsm.observe(badHb(), 0);
  assert.equal(a[0].type, "reload-phonebox");
  a = fsm.observe(badHb(), 1);
  assert.equal(a[0].type, "relaunch-phonebox");
  a = fsm.observe(badHb(), 2);
  assert.equal(a[0].type, "open-fallback-app");
  assert.equal(fsm.phase, "fallback");
  a = fsm.observe(goodHb(), 3);
  assert.equal(a[0].type, "recovered");
  assert.equal(a[1].type, "relaunch-phonebox");
});

test("snapshot 暴露阶段/计数/统计，供适配器写状态文件", () => {
  const fsm = Core.create();
  feedBad(fsm, 3, 0);
  const s = fsm.snapshot();
  assert.equal(s.phase, "unhealthy");
  assert.equal(s.fails, 3);
  assert.equal(s.level, 1);
  assert.equal(s.stats.reloads, 1);
  assert.ok(typeof s.nextRecoveryAt === "number");
});
