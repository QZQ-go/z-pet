ID: ZP-2026-0214
Kind: maintenance
Priority: P1
Title: NSH 桌宠原生运行时迁移与宿主集成验证
Created: 2026-12-18
Updated: 2026-12-24
Scope: pet-runtime, host-shell, native-rendering
Source: 维护者在 ZP-2026-0213 验收后决定启动 NSH 重构
Children: ZP-2026-0214.1, ZP-2026-0214.2, ZP-2026-0214.3, ZP-2026-0215
Related: ZP-2026-0207, ZP-2026-0209, ZP-2026-0212, ZP-2026-0213

# NSH 桌宠原生运行时迁移与宿主集成验证

## 当前交接摘要

2026-12-24，维护者决定沿用 WebView 推进单屏工作区覆盖层，暂缓 NSH 迁移。P0、P1 和 0215 已收尾，[P2](./ZP-2026-0214.3-nsh-suite-and-runtime.md) 及后续阶段暂停。WebView 覆盖层默认启用由 [ZP-2026-0223](../done/ZP-2026-0223-default-webview-overlay.md) 独立承接。依据见 [ADR 0017](../../KB/decisions/0017-webview-single-display-overlay.md)。

**重启条件**　产品获得真实使用反馈后，结合用户遇到的性能问题和双平台迁移成本，由维护者重新评估投入。聊天主线完成或单项性能对照通过均不自动启动 P2。

## 前期实验（2026-12-19）

2026-12-19，首批两项 macOS 隔离实验已收尾。[P0 动作衔接](../done/ZP-2026-0214.1-nsh-action-handoff.md)通过 m6 60 Hz 与 MBP 120 Hz 实机评审。[P1 宿主集成](../done/ZP-2026-0214.2-nsh-tauri-host-integration.md)通过维护者桌面主流程验收。在 P1 首轮 M6 持续呼吸测试中，NSH 覆盖层比 WebView rAF 覆盖层占用更少 CPU 和内存，比日常 WAAPI 小窗占用更少内存，但 CPU 和两类唤醒更高。

[P1 收尾记录](../done/ZP-2026-0214.2-nsh-tauri-host-integration.md#验收范围与缺测)列明冷启动与开窗计数、故障下的输入恢复、安装请求处理和分场景性能的证据缺口，并记录两处开发环境问题。是否扩大迁移由维护者另行决定。日常版继续使用 WebView 小窗。

2026-12-19，维护者确认[桌宠体验优先，Agent 能力从属](../../KB/decisions/0016-desktop-pet-first-agent.md)。[聊天现状复核](../done/ZP-2026-0216-chat-gap-refresh.md)与 [NSH 补测](../done/ZP-2026-0215-nsh-readiness-and-cost-check.md)并行，完整 NSH 运行时阶段拆为 [0214.3](./ZP-2026-0214.3-nsh-suite-and-runtime.md)。

2026-12-19，[NSH 补测](../done/ZP-2026-0215-nsh-readiness-and-cost-check.md)已通过维护者验收，[报告](../../material/reports/nsh-pet-host-readiness-and-cost-2026-12-19.md)建议按限定范围继续。同日同机三轮：只开桌宠时 NSH 宿主 CPU 约为 WAAPI 小窗的一半、足迹少约 53 MB，隐藏后接近零；interrupt wakeups 约 1.5 倍、package-idle 约 1.9 倍，其中命中轮询只占约 5–7 ms/s。从启动到首个工具窗请求没有创建 WebView，五类原生故障有确定结局；维护者决定跳过人工复核，故障后的真实点击路由未验证，Windows 只有源码评估。

## 为什么从这里开始

| 已有证据 | 可以沿用的结论 | 下一步还要证明什么 |
| --- | --- | --- |
| [0207 原生窗口](../done/ZP-2026-0207-nsh-native-pet-window-spike.md) | macOS 独立原型已能完成透明轮廓穿透、拖动、翻牌和呼吸。M6 上进程 CPU 低于 WAAPI 小窗，但中断唤醒更多。 | 加入宿主后要重测唤醒、合成和隐藏成本。 |
| [0212 单屏覆盖层](../done/ZP-2026-0212-single-display-pet-overlay-spike.md) | 可复用角色局部定位、脚底缩放、气泡跟随和交还输入的验收场景。macOS 同 DPR 跨屏已有人工记录。 | 保留 WebView 覆盖层作对照，本任务不继续调优它。原生穿透、故障恢复和混合 DPI 需另验，0212 已按单屏原型范围收尾，缺测项见原任务记录。 |
| [0213 同屏对照](../done/ZP-2026-0213-compare-nsh-and-webview-idle-animation.md) | M5 Pro、120 Hz 下，NSH 60 和 rAF 60 的观感与交互并列第一。三轮中位数分别为 14.9 / 193.2 ms CPU 每秒、87.3 / 304.3 MiB。NSH 动作衔接落后。 | 独立原型只跑小 Z，采样时强制穿透。上述差值不能外推到完整产品、Windows 或整机耗电。 |

平台沿用 [ADR 0005](../../KB/decisions/0005-macos-apple-silicon-only.md) 的 macOS 14.0+ Apple Silicon，以及 Windows x64。此前[调研](../../material/reports/nsh-z-pet-architecture-research-2026-12-09.md)中的 macOS 13.5 兼容问题已由系统下限调整解决。

## 用户验收主线与分工

只启动桌宠时，从进程启动到首次请求工具窗，**不创建任何 WebView**。用户能摸头、拖动、从托盘隐藏并找回角色。打开快捷输入，角色留在桌面。打开完整聊天，舞台就绪后桌面角色让位，收起聊天后回到原处。最终还应能在控制台切换真实套组，按新套组的编排自由活动，收到后台回复并在相应角色旁显示气泡。

| 职责 | 迁移边界 |
| --- | --- |
| Tauri / Rust 宿主 | 继续管理应用生命周期、单实例、托盘、快捷键、窗口、用户 profile、套组存储、AI / Pi 和聊天轮次。宿主选择桌宠窗口实现并负责找回与退出。 |
| 桌宠运行时 | 逐步让行为调度、动作编排、素材选择与动作完成计时脱离主 WebView。每次运行只有一套行为决策。以[当前运行时](../../architecture/runtime/pet-runtime.done.md)和[动作组契约](../../architecture/runtime/pet-action-group-contract.done.md)为对照，保留 `.zpet` 格式、制作链路和预览语义。 |
| NSH 与平台适配 | 消费已选定的素材和动作，绘制角色与桌面浮层，按当前可见姿态命中。平台负责窗口、输入、显示器与 DPI。 |
| 按需 WebView | 保留聊天及其舞台、快捷输入、控制台、设置、动作编辑器和预览。工具窗用后按原生命周期收起或销毁，单独记录曾开窗后的资源。 |

## 推进顺序

| 阶段 | 启动条件 | 独立交付与判断依据 |
| --- | --- | --- |
| P0 · [动作衔接](../done/ZP-2026-0214.1-nsh-action-handoff.md) | 已于 2026-12-18 通过 | 可重放的动作序列、边界轨迹、维护者实机评审。覆盖自动返回、连续输入和中断；rAF 并排轮换未执行，维护者单机两侧评审裁决通过。 |
| P1 · [真实宿主集成](../done/ZP-2026-0214.2-nsh-tauri-host-integration.md) | 2026-12-19 研究验收收尾 | 验证原生常驻、按需开窗、工具窗交接与 WebView 回退，记录同机 release 对照。0215 已补齐全程 WebView 创建计数和原生故障注入记录。 |
| P2 · [真实套组与行为](./ZP-2026-0214.3-nsh-suite-and-runtime.md) | 维护者按上方重启条件确认恢复 NSH 投入 | 先用相同事件、时钟与随机选择重放 TS 和原生结果，对比模式、动作组、素材身份、时长和返回目标。再接内置与导入套组、切换与重启、自由活动、手动动作、聊天状态与性能档。接管安装和管理执行器，验证请求只完成一次，旧套组回调不污染新角色。 |
| P3 · 桌面交互 | 真实套组可驱动原生角色 | 在单屏工作区验证拖动、显隐遮罩、透明缺口、圆形菜单、缩放保存与取消、后台气泡跟随和换侧。记录同屏原生几何写入、下层输入、跨屏抓取点和失联恢复。复跑 0212 第一轮试用。 |
| P4 · 双平台候选验证 | 功能对齐且可回退 | macOS 14.0+ Apple Silicon 与 Windows x64 分别验证原生接入、安装包启动、混合 DPI、拔屏、休眠恢复和回退。各自对照本平台默认，加入自由活动、真实套组切换、聊天负载和低功耗档。列明缺测与平台差异。 |
| P5 · NSH 启用决策 | 双平台报告和回退演练齐备 | 维护者裁决是否启用 NSH，记录启用范围、已接受差异与撤回条件。获准后再改默认渲染器、验证升级与切回，按[发行检查清单](../../ops/release-checklist.md)单独处理发布。 |

P2–P5 先保留在路线中，按上一阶段的实测结果拆出可验收子任务。进入 P2 前先检查 Windows 原生视图嵌入、动画和透明输入所需的平台工作量，尽早暴露会改变共享接口的差异。DComp 继续按原约定独立处理。

## 何时继续，何时停下

- **继续到 P2** 需要 P0 观感与命中通过，P1 在真实宿主无需常驻 WebView 即可完成桌面与工具窗交接，且按 [P1 对照方法](../done/ZP-2026-0214.2-nsh-tauri-host-integration.md#同机对照与判断)能分辨常驻收益。报告列明与日常小窗相比的代价和仍缺失的功能。
- **缩小范围复测** 适用于差值落入波动、收益只在强制穿透时出现、唤醒或合成成本反向上升、动作仍有可见断点。保留失败样例，先定位单一变量，再决定是否扩大迁移。
- **立即回退** 适用于桌面输入无法交还、桌宠无法找回、重复执行或数据隔离失效。先释放输入并隐藏原生窗，退出隔离实例，关闭实验开关，以 `npm run dev:pet:agent` 恢复 WebView 小窗。若集成仍要求常驻隐藏主页面，记录未解依赖，暂停扩大范围。

## 交接与收尾

各子任务在正文留下版本、复现命令、平台、实测与缺测、回退结果和后续建议。关键验收按[证据规则](../../material/README.md#入库规则)保留脱敏报告。变更代码后跑相应 Rust / 前端测试和仓库提交门禁 `npm test`、`npm run build`、`npm run docs:check`。涉及前端视觉改动按 [UI 工作流](../../../.agents/skills/z-pet-ui-workflow/SKILL.md)验收，原生输入另用真实桌面测试。

父任务在维护者作出最终采用、限定范围或停止迁移的决定后收尾。将实际边界回填[宿主窗口](../../architecture/host-shell-windowing.done.md)与[桌宠运行时](../../architecture/runtime/pet-runtime.done.md)，跨域选型写入 [ADR](../../KB/decisions/README.md)。若停止，记录决定依据、可保留成果、实验入口处置与重启条件。
