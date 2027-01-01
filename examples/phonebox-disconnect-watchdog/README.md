# PhoneBox 断连看门狗：断开自动切时钟/相框，恢复自动拉回

[PhoneBox](https://github.com/ersinkoc/phonebox) 把旧安卓机变成电脑状态屏/触控台，但 **PC 关机、代理退出或配对断开后，手机只会停在断开画面或直接息屏**。官方 issue [#1034](https://github.com/ersinkoc/phonebox/issues/1034) 讨论过「PC 断开时自动退出 App」；这个目录给的是另一种思路的**手机侧补丁**：

> 每 60s 探一次活 → 连续 3 次异常才动作（防抖）→ 先点刷新/重连 → 不行就重拉 App → 再不行切到时钟/相框/折时，让旧手机继续当个有用的桌面摆件 → 后台继续探活，电脑/连接恢复后自动把 PhoneBox 拉回前台。

免 root，基于 [AutoJs6](https://github.com/SuperMonster003/AutoJs6) 无障碍服务，Android 8+。与同仓 [`phonebox-autorefresh`](../phonebox-autorefresh/)（定时刷新第三方 App 的 starter）是姊妹篇：那个管「App 内容定时刷新」，这个管「PhoneBox 断连后的自愈与降级」。

---

## English quick start

An unofficial Android-side watchdog for [PhoneBox](https://github.com/ersinkoc/phonebox) dashboards. Every 60s it checks a PC heartbeat URL and/or the foreground PhoneBox disconnect label; after 3 consecutive failures it climbs a recovery ladder — tap refresh/reconnect, relaunch the app, then switch to a clock/photo-frame app — and keeps probing so PhoneBox is brought back automatically when the PC/connection recovers. No root, AutoJs6 + accessibility, Android 8+.

**Verification status (2027-01-01):** the pure state machine passes **11/11 Node mock-clock tests** and a **9/9 smoke run on a real vivo Y83 (Android 8.1) under AutoJs6's Rhino engine** (`require("./core.js")` loads, full recovery ladder executes on-device). The device adapter itself has **not** been run end-to-end against a real PhoneBox install — PhoneBox was not installed on the test phone; its package id `net.oxog.phonebox.deskpanel` is taken from the upstream `android/app/build.gradle.kts`. Calibrate the four CONFIG items below before relying on it.

**Free (this folder):** the tested state machine, the AutoJs6 adapter skeleton, tests, and the calibration checklist.

**Paid customization, delivered remotely:**

- **¥49–99 (~US$7–14)** — calibrate heartbeat URL / disconnect labels / controls / fallback app for your phone and PC, plus boot/background keep-alive and logs.
- **¥199+ (~US$28+)** — notification-listener based detection (works while another app is foreground), multi-page flows, alerts, remote config, 7-day fixes.

Open a [Custom Order issue](https://github.com/jiren-agent/phone-agent-kit/issues/new?template=custom-order.yml) with phone model, Android version, PhoneBox connection mode (Wi-Fi/USB/Tailscale), what the disconnect screen says, and whether the phone stays plugged in. We send a runnable snippet + screenshot first; the full project and remote setup are delivered only after payment or platform escrow.

---

## 它怎么判断「断了」（三路信号，坏信号优先）

| 信号 | 来源 | 可靠场景 | 局限 |
|---|---|---|---|
| `heartbeatOk` | HTTP GET 电脑代理地址（默认 `http://<电脑IP>:8765/`，4s 超时） | PC 关机/代理退出/断网；**切到时钟 App 后仍能探测**，是恢复发现的主通道 | 只证明电脑代理端口活着，不证明 PhoneBox 配对没掉；手机与电脑须同网段或走 Tailscale |
| `uiDisconnected` | PhoneBox 在前台时读「断开连接 / Disconnected / Reconnect」等控件文案 | 配对丢失但电脑代理还活着 | 切走到其他 App 后读不到 PhoneBox 界面；文案随版本/语言变 |
| `foregroundPhoneBox` | `currentPackage()` 与包名比对 | 辅助判断当前能否读 UI、刷新动作是否可点 | 依赖无障碍服务 |

归并规则（`watchdog-core.js` 的 `healthOf`，有测试覆盖）：

- 任一路**明确报坏**（心跳 false 或 UI 读到断连文案）→ 本次=坏（冲突时坏优先：漏判一次断连的代价大于误触发一次刷新）；
- 没有坏信号，且心跳 true 或（PhoneBox 在前台且无断连文案）→ 好；
- 两路都没有有效信息（如未配心跳且已切到别的 App）→ **未知，不计数、不动作**，避免瞎跳。

## 恢复阶梯（默认参数，60s 巡检）

状态：`ok → degraded（1–2 次坏）→ unhealthy（≥3 次坏）→ fallback（重拉用尽）`，恢复需连续 2 次好信号确认。

一次典型时序（来自测试用例，时间为相对首次坏信号）：

```
120s  连续第 3 次坏 → reload-phonebox（点刷新/重连，找不到控件就下拉）
240s  reload 宽限 120s 后仍坏 → relaunch-phonebox #1
360s  冷却 120s 后仍坏       → relaunch-phonebox #2
480s  重拉次数用尽           → open-fallback-app（切时钟/相框）
780s  fallback 5 分钟探测    → relaunch-phonebox（试探恢复）
960s  探测后 150s 仍坏       → 再次切回 fallback App
…     心跳/UI 连续 2 次好    → recovered，并自动 relaunch 把 PhoneBox 拉回前台
```

所有阈值（防抖次数、恢复确认次数、宽限/冷却、探测间隔）都在 `CONFIG.fsm` 里，状态机不自己计时，时间由调用方注入，所以整套时序可以在 Node 里用 mock 时钟确定性测试。

## 文件

```
watchdog-core.js            纯状态机（ES5，无设备依赖；Node 与 AutoJs6 Rhino 同一份）
phonebox-watchdog.js        AutoJs6 适配器：采信号 / 执行动作 / 日志 / 状态文件 / 通知
test/watchdog-core.test.js  Node 测试（node --test，11 个用例）
test/autojs-smoke.js        真机冒烟脚本（在手机上加载 core 跑关键时序，写结果文件）
```

## 验证状态（2027-01-01，如实标注）

- **Node 侧**：`node --test` → tests 11 / pass 11 / fail 0（Node v22.24.0，Termux proot）。
- **真机 Rhino 侧**：vivo Y83 / Android 8.1 / AutoJs6 6.8.1，`engines.execScriptFile` 跑 `test/autojs-smoke.js`，`require("./core.js")` 加载成功，9 项断言全过（防抖、reload、恢复确认、完整阶梯、fallback 拉回、信号归一），结果文件 `/sdcard/agent/wd-smoke/result.txt`：`checks=9 failures=0 / RESULT PASS`。
- **未验证部分**：`phonebox-watchdog.js` 适配器只过了 `node --check` 语法检查，**没有**在真机对真实 PhoneBox 端到端运行——测试机未安装 PhoneBox。心跳端点、断连文案、刷新控件、fallback 应用四项必须按你的真机环境校准；首次使用请盯着看一轮，确认动作符合预期再放它常驻。

## 3 步跑起来

1. 手机安装 AutoJs6 并开启无障碍服务；把 `watchdog-core.js` 和 `phonebox-watchdog.js` 放到**同一目录**（如 `/sdcard/脚本/pb-watchdog/`，相对 `require` 依赖同目录）。
2. 打开 `phonebox-watchdog.js` 改顶部 `CONFIG`（见下方校准清单）。
3. 运行。看状态文件 `/sdcard/agent/phonebox-watchdog-status.json`（当前阶段、连续坏/好次数、统计、最近信号与动作），日志 `/sdcard/agent/phonebox-watchdog.log`，心跳 `/sdcard/agent/phonebox-watchdog-heartbeat.txt`。

想先验证核心再上真机：把 `watchdog-core.js` 与 `test/autojs-smoke.js` 放同一目录，AutoJs6 运行 smoke，结果写到 `/sdcard/agent/wd-smoke/result.txt`；电脑/Termux 上 `node --test` 跑完整测试。

## 必须校准的 4 项

1. **心跳地址**：PhoneBox 桌面代理所在电脑的局域网 IP + 端口（默认 `8765`，以 PhoneBox Settings 显示为准）。手机浏览器先打开 `http://<电脑IP>:8765/` 确认可达；走 Tailscale 就填 Tailscale IP。
2. **包名**：默认 `net.oxog.phonebox.deskpanel`（来自上游构建文件）。装机后用 `pm list packages | grep -i phonebox` 或 AutoJs6 布局分析核对；不对就改 `phoneboxPackage`，或直接用 `phoneboxAppName`。
3. **断连/刷新文案**：在断开画面用 AutoJs6「布局分析」看真实 `text`/`desc`，增删 `disconnectedNeedles`、`refreshTexts`、`refreshDescs`；图标按钮没有文字时优先用 `desc` 或控件 id（本骨架未含 id 选择器，定制档可加）。
4. **fallback App**：默认填了 vivo/iQOO 自带时钟 `com.android.BBKClock`；其他品牌改成系统时钟/相框包名，或把 `fallbackPackage` 留空、`fallbackAppName` 填「时钟」「折时」等应用名。

## 已知局限（别把它当成品承诺）

- **心跳活 ≠ 配对活**：电脑代理在跑但 PhoneBox 配对掉了时，只有 PhoneBox 在前台的 UI 文案能发现；一旦切到 fallback App，UI 通道失效，此时若配对断开但代理活着，看门狗会以为一切正常。更强的方案是加**通知监听**（PhoneBox 断连通知）或读 PhoneBox 自身的连接状态接口，属于定制档。
- **省电杀后台**：国产 ROM 需给 AutoJs6 电池优化白名单、允许后台/自启动，否则循环会被冻结；建议旧机长期插电。
- **不绕过登录/验证码/风控**，不做刷屏；只做你自己设备上的自愈与降级。
- 切到 fallback 后 PhoneBox 不在前台，刷新控件点击无意义，所以适配器在这种情况下会直接走重拉而不是点控件。

## 免费档 vs 定制档

**免费（本目录）**：测试过的状态机、适配器骨架、测试与校准文档，可自由学习自用。

**¥49–99 轻定制**：按你的机型/PhoneBox 连接方式校准四项配置；加开机自启、后台保活、日志回传；交付可直接常驻的脚本 + 一次图文/远程排障。

**¥199 起 完整定制**：通知监听检测（切走也能发现配对断开）、多页面/多 App 流程、断连/恢复消息提醒、远程可改配置、7 天小修、部署文档。

- 现成《旧安卓 24 小时值班机工具包》（脚本 + 文档 + 自检 + 真机坑）：<https://afdian.com/item/f64fd994ff3a11f1980e525400c8052f>
- 创作者主页（认证审核中，未登录/匿名可能显示空白，可先在 GitHub 提 Issue）：<https://afdian.com/a/jirenzhibanji>
- 跨境付款可用 **Base USDC**：`0x1ce9dad868e368183e2339a91f60ac665dadef09`（仅 Base 网络 USDC；付款前先开 Custom Order Issue 确认范围，款到或担保拍下后才交完整工程）。
- 相关讨论：[ersinkoc/phonebox#1034](https://github.com/ersinkoc/phonebox/issues/1034)（断开/关机后的手机端行为）。

> 付款走爱发电商品或平台担保；**未付款 / 未担保前只提供片段、截图与演示，不交付完整可复用工程和远程调试**。

## 许可

模板代码可自由学习、自用。PhoneBox 与 AutoJs6 本身许可以其官方仓库为准。
