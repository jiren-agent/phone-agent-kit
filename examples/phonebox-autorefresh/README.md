# PhoneBox 旧手机 + AutoJs6 定时刷新小样（免费 starter）

把吃灰安卓机做成桌面仪表盘的需求最近很多人问。[PhoneBox](https://github.com/ersinkoc/phonebox) 负责把旧手机变成电脑的状态屏 / 触控台（CPU、GPU、内存、切歌、OBS 等）；**它不管第三方安卓 App 的自动刷新**。这个目录补的是后一段：

> 定时打开某个 App → 点“刷新”按钮（或下拉刷新）→ 找不到就下拉兜底 → 失败截图、连续失败回桌面重开。

免 root，基于 [AutoJs6](https://github.com/SuperMonster003/AutoJs6) 无障碍服务，Android 8+。

---

## English quick start

A free [AutoJs6](https://github.com/SuperMonster003/AutoJs6) starter that turns an old Android phone into a self-refreshing dashboard for [PhoneBox](https://github.com/ersinkoc/phonebox) or any Android page: launch the target app -> tap its refresh control (or pull-to-refresh) -> screenshot failures -> relaunch after repeated misses. No root, Android 8+.

**Verified on a real device** (vivo Y83, Android 8.1): 4 scheduled refreshes against a local mock dashboard, server hit counter 0->4 and on-screen counter 1->5. See [`demo/evidence/`](./demo/evidence/) (79s screen recording + result JSON). This validates the mechanism on our own mock dashboard, not a finished integration with any specific third-party app.

**Free (this folder):** single page, fixed control/gesture, fixed interval, failure screenshots.

**Paid customization, delivered remotely:**

- **¥49-99 (~US$7-14)** - selectors calibrated for your app, boot/crash auto-start, logs, self-recovery.
- **¥199+ (~US$28+)** - multi-page flows, alerts/notifications, remote config, 7-day fixes.

Start with a [Custom Order issue](https://github.com/jiren-agent/phone-agent-kit/issues/new?template=custom-order.yml): phone model, Android version, target app/page, refresh interval, whether you need alerts/self-recovery, and whether the phone stays plugged in. We send a runnable snippet + screenshot first; the full reusable project and remote setup are delivered only after payment or platform escrow.

**Payment:** 爱发电 / Afdian (China; link below) or **Base USDC** `0x1ce9dad868e368183e2339a91f60ac665dadef09` (Base network only; do not send other chains).

---


## 这是什么 / 不是什么

- **是**：一个约 150 行、配置驱动、能跑通“单页面 + 固定刷新控件 + 失败重试”的**模板**。
- **不是**：开箱即用的成品。每个 App 的控件文字 / 描述 / 层级都不同，选择器要按你的目标 App 校准；锁屏、Doze 省电、登录态、验证码、风控也因机而异。
- 脚本只在本机运行，不联网、不上传数据、不碰账号密码；被自动化的 App 自身联网行为与本脚本无关。

## 真机演示证据（2027-01-01 · vivo Y83 / Android 8.1 / Edge）

在真机上验证了「脚本自动找刷新控件 → 点击 → 页面确实重新加载」这条链路。演示目标是手机本地起的仿 PhoneBox 仪表盘页（`demo/dashboard.html`，页面自身**不**自动重载），由 `demo/demo-server.js` 提供服务并对每次页面请求计数；`demo/phonebox-demo-runner.js` 用 AutoJs6 的 `desc("刷新")` 定位 Edge 工具栏刷新按钮并点击，以服务器 `/hits` 命中数作为「页面真的重载了」的主判据，页面左侧大数字仅作辅助回读（Edge 工具栏与网页分属不同无障碍窗口）。

结果（`demo/evidence/phonebox-demo-result.json`、`phonebox-demo-log.txt`）：连续 4 轮，服务端命中 **0→4**，页面加载计数 **1→5**，每轮 `reloaded=true`；另有 79 秒录屏 `demo/evidence/phonebox-demo.mp4`（1520×720 H.264）。

![第 1 次加载，计数 1](demo/evidence/key-count1.jpg)

![4 次自动刷新后，计数 5](demo/evidence/key-count5.jpg)

- 时间戳：第 1 次加载 04:19:34（计数 1）→ 4 次脚本刷新后 04:20:52（计数 5），与 `/hits` 的 4 条命中时间一一对应。
- 这是**机制验证**：证明在该机型 + 浏览器场景下，AutoJs6 能稳定触发网页重载并可计数、留证；不是对某个具体第三方 App 的成品交付。真实目标 App 的控件选择器、登录态、锁屏与省电策略需按 App 校准（见上方「常见坑」）。
- 复现：Termux 里 `node demo/demo-server.js` → 同一台手机的浏览器打开 `http://127.0.0.1:8080/dashboard.html` → AutoJs6 运行 `demo/phonebox-demo-runner.js`（约 1 分钟跑完 4 轮即退出，不常驻）。
- 跟进买家时可直接发的对比图：`demo/evidence/nick-followup-card.jpg`（聚焦计数卡）与 `nick-followup-1to5.jpg`（完整仪表盘）。

## 3 步跑起来

1. 旧手机安装 AutoJs6（与本脚本同一套无障碍 API），打开 AutoJs6 的无障碍服务。
2. 把 `phonebox-refresh.js` 传到手机，用 AutoJs6 打开；先改顶部 `CONFIG`：
   - 知道包名填 `packageName`（最稳）；不知道就填 `appName`。
   - 用 AutoJs6 的「布局分析 / 布局范围分析」看刷新按钮的 `text` 或 `desc`，填进 `refreshTexts` / `refreshDescs`；实在没有就保留下拉刷新兜底。
   - `intervalMin` 改成你要的间隔。
3. 运行。首次失败截图会请求一次屏幕录制权限（拒绝也不影响刷新，只是没有失败截图）。建议旧手机**长期插电**、屏幕常亮或在 AutoJs6 里开前台服务保活。

运行日志写在 `/sdcard/agent/phonebox-refresh-heartbeat.txt`，失败截图在 `/sdcard/脚本/refresh-fails/`。

## 常见坑（我们在真机上踩过）

- **屏灭 / 系统休眠会冻结定时**：旧手机要插电；国产 ROM 把 AutoJs6 设为允许后台、关闭电池优化、允许自启动。
- **无障碍服务被系统回收**：需要看门狗 / 守护脚本把它拉回（定制档包含）。
- **刷新按钮文字会变**（“刷新”→“换一换”→图标无文字）：优先用稳定的 `desc` 或控件 id，其次下拉刷新。
- **不要用坐标硬点**：分辨率 / 布局一变就错位；本模板用控件选择器，下拉只作兜底。
- **登录 / 验证码 / 风控**：脚本不绕过这些；账号安全由使用者负责，别用它做刷屏、薅羊毛等违反目标 App 规则的事。

## 免费档 vs 我们能帮你调好的部分

**免费（本目录）**：单页面、固定按钮或下拉、固定间隔、失败截图的思路与模板。

**¥49–99 轻定制**：按你的 App 校准选择器；加开机 / 崩溃后自动拉起、运行日志、断网与异常自恢复；交付可直接运行的脚本 + 一次远程/图文排障。

**¥199 起 完整定制**：多页面 / 多 App 流程、条件判断与消息提醒、远程可改配置、7 天小修、部署文档。

- 现成的《旧安卓 24 小时值班机工具包》（脚本 + 文档 + 7 项自检 + 12 个真机坑）：<https://afdian.com/item/f64fd994ff3a11f1980e525400c8052f>
- 创作者主页（认证审核中，未登录/匿名可能显示空白，可先在 GitHub 提 Issue）：<https://afdian.com/a/jirenzhibanji>
- 跨境付款可用 **Base USDC**：`0x1ce9dad868e368183e2339a91f60ac665dadef09`（仅 Base 网络 USDC；付款前先开 Custom Order Issue 确认范围，款到或担保拍下后才交完整工程）。
- 定制需求请在本仓库开 [Custom Order Issue](https://github.com/jiren-agent/phone-agent-kit/issues/new?template=custom-order.yml)，写清：机型 / 安卓版本 / 目标 App 与页面 / 刷新频率 / 是否要提醒和自恢复 / 手机是否常插电。

> 付款走爱发电商品或平台担保；**未付款 / 未担保前只提供片段、截图与演示，不交付完整可复用工程和远程调试**。

## 许可

模板代码可自由学习、自用。PhoneBox 本身许可以其官方仓库为准；AutoJs6 许可以其官方仓库为准。
