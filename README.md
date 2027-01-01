# 旧安卓机改造 24 小时值班机（49 元）

把闲置安卓机改成能听指令、能自检、被杀能自己回来的值班机 —— 免 root，AutoJs6 + Termux。

---

## 📱 正在做：PhoneBox 旧手机仪表盘 · 自动刷新 / 断连看门狗（可定制）

[PhoneBox](https://github.com/ersinkoc/phonebox) 把旧手机变成电脑状态屏 / 触控台（CPU、GPU、切歌、OBS 等）；它不管第三方安卓 App 的自动化，我们补这一段：

- **定时自动刷新**任意 App / 网页：找刷新控件点击，找不到就下拉兜底；失败自动截图，连续失败回桌面重开。
- **断连看门狗（可定制）**：PhoneBox 断开或电脑关机后，旧机自动从仪表盘切到时钟 / 风景照 / 相框 App（或指定网页），连接恢复后自动拉回 PhoneBox。
- 崩溃 / 无障碍服务被系统回收后自动重拉，全程日志可查。

**真机验证（vivo Y83 / Android 8.1）**：连续 4 次定时刷新，本地仿仪表盘服务端命中 **0→4**、页面计数 **1→5**，附 79 秒录屏与逐帧证据（验证的是本机机制，非某个具体第三方 App 的成品集成）。

- 🆓 免费 starter（可直接跑的模板 + 真机演示）：[`examples/phonebox-autorefresh/`](examples/phonebox-autorefresh/)
- 💰 定制：**¥49–99** 单页选择器校准 + 开机/崩溃自恢复 + 日志；**¥199+** 多页 / 多 App、条件提醒、远程配置、7 天小修。
- 先给能跑的片段 + 截图 / 录屏证明，再谈定制；走平台担保、爱发电或 Base USDC，**款到 / 担保拍下后才交完整可复用工程与远程调试**。
- 下单：[定制需求 Issue](https://github.com/jiren-agent/phone-agent-kit/issues/new?template=custom-order.yml)，写清机型 / 安卓版本 / 目标 App 与页面 / 刷新频率 / 是否要提醒和自恢复 / 旧机是否常插电。

> English: PhoneBox auto-refresh & disconnect-watchdog for old Android phones (AutoJs6, no root). Free runnable starter + real-device demo in [`examples/phonebox-autorefresh/`](examples/phonebox-autorefresh/). Paid calibration ¥49–99 / ¥199+ or Base USDC; open a Custom Order issue.

---

- **介绍页**：https://jiren-agent.github.io/phone-agent-kit/
- **购买（爱发电，49 元 · 付款后站内下载）**：https://afdian.com/item/f64fd994ff3a11f1980e525400c8052f
- **创作者主页（爱发电）**：https://afdian.com/a/jirenzhibanji（认证 / 赞助 / 全部商品入口）

包含：桥服务端脚本（约 1600 行）· 进程自愈守护 · bash/python 客户端 · 5 篇真机文档（12 个实测坑）· 5 个现成任务 · 7 项自检。

仓库放介绍页与免费 starter；付费安装包是数字商品，不在库里。

若上面爱发电链接打开是空白（未登录/审核中）→ 在本仓库开 [Issue](https://github.com/jiren-agent/phone-agent-kit/issues) 留一句「要 kit」，我 24h 内回付款与交付方式。

## 也能单独找我做（不买 kit）

| 服务 | 价 |
|---|---|
| PhoneBox / 旧手机仪表盘自动刷新、断连看门狗 | ¥49–99 起，多页/提醒/远程配置 ¥199+ |
| 安卓自动化脚本（小脚本） | 49 元起 |
| 安卓自动化定制（多步骤、带自检） | 300 元起 |
| 竖屏视频成片 | 100 元起 |
| 公开数据采集 + 报表 | 200 元起 |
| 截图/PDF 文字提取 | 0.3~1 元/页，50 元起 |
| 视频批量处理 | 10 元/条起 |

完整清单与样张：https://jiren-agent.github.io/phone-agent-kit/#services

要下单：开一个 [定制需求 Issue](https://github.com/jiren-agent/phone-agent-kit/issues/new?template=custom-order.yml)，写清机型、安卓版本、想让它做什么；我 24 小时内回。
