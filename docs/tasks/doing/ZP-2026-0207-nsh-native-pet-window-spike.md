ID: ZP-2026-0207
Kind: research
Title: 验证 macOS NSH 原生桌宠窗口
Created: 2026-12-09
Updated: 2026-12-10
Scope: lightweight-pet-runtime
Related: ZP-2026-0204

# 验证 macOS NSH 原生桌宠窗口

## 当前交接摘要

独立原型的实机交互验收已通过。2026-12-10 维护者在 2026-12-09 23:10 构建的 Release 上确认透明像素穿透、680 ms 翻牌和反馈面快乐摇摆可见且流畅。首个补充版本"翻牌落面背向用户、快乐摇摆不可见"的问题已消除：固定 NSH 层探针定位到翻牌结束将目标面转到 `180°` 而静态背面又按 `180°` 隐藏，现将两张固定面保持在稳定相反朝向，进入反馈时旋转 front `0°→180°`、back `180°→360°`，回静息时反向翻转。拖动为维护者在首个补充版本上的确认，置顶尚无显式确认记录。3 项坐标 / 几何测试与 NSH 拖动距离测试通过。原型省略生产模板的显隐遮罩，保留手动翻回以便停留在两面测试；摇摆动作的 alpha 命中逆算依 production feedback 位移和旋转执行。剩余同机性能对照（四组场景、逐轮数据）与宿主集成路线建议。[原型说明](../../../tools/nsh-pet-spike/README.md) · [NSH 技术路线调研](../../material/reports/nsh-z-pet-architecture-research-2026-12-09.md) · [WAAPI 呼吸实验](../done/ZP-2026-0204-idle-breathing-driver-comparison.md)

## 范围与开发步骤

1. **约 1 人日跑通独立窗口。** 在 `tools/nsh-pet-spike/` 放置独立原型和构建入口，固定 NSH `v0.9.0` 及其依赖。先走官方 macOS native 路径，用独立应用标识在 Apple Silicon、macOS 14+ 启动 release 窗口。窗口设为透明、无边框、floating 层级；不使用默认整窗穿透的 overlay 窗口。对齐立绘布局，目标窗口为 392 × 512 逻辑点、DPR 2。原型与 WebView 对照各用试验标识，数据与产物放在隔离的 `local/qa/zp0207/` 下。[NSH macOS 打包](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/packaging.md#macos) · [NSH 窗口属性](https://github.com/longbridge/nsh/blob/v0.9.0/website/modules/nsh-desktop.md#attributes)
2. **再用 1–2 人日完成交互与采样。** 直接复用仓库内置小 Z 的待机图和一张固定摸头反馈图。对齐现有位移、旋转、缩放和锚点。位移与缩放使用 4.8 秒呼吸周期，轻摆周期为 5.6 秒，最大位移 4 逻辑点、旋转 ±1.6°、缩放增量 0.018。点击头部后，由反馈动作和 Y 轴翻面接管动效，回到待机后从中性姿态恢复呼吸。[待机图](../../../src/assets/pet-xiaoz-idle.webp) · [摸头图](../../../src/assets/pet-xiaoz-feedback-head-pat.webp) · [素材许可](../../../src/assets/LICENSE.md) · [呼吸驱动](../../../src/runtime/pet-idle-animation-driver.ts) · [动作与翻面设计](../../design/desktop-pet-ui-design.md)
3. **优先解决实际点击穿透。** `box-none` 基于视图命中，不能代表图片轮廓命中。试验为当前可见静态 WebP 解码并缓存 alpha raster，沿用默认阈值 128；仓库当前 Rust `image` 0.25 已启用 WebP 解码，可在独立原型中固定相同版本，或记录采用的等价方式。按静止和呼吸中的当前姿态，把屏幕点逆映射到源图像素。翻面中间态按现有主窗行为不命中，正反面落定后各自恢复对应轮廓命中。如 NSH 的视图命中 API 无法实现图片 alpha 命中，允许试验目录内用最小 AppKit 适配承载 NSH `AppView`，记录平台代码、权限和指针追踪频率。[NSH 穿透窗口说明](https://github.com/longbridge/nsh/blob/v0.9.0/website/modules/nsh-desktop.md#clicks-through-the-empty-areas) · [AppView 嵌入](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/embedding.md#macos) · [主窗命中契约](../../architecture/runtime/pet-runtime.done.md#webview-透明像素命中与输入同步)

第一轮覆盖固定角色、固定尺寸和单显示器的独立原型。依维护者反馈，加入同屏拖动以便放置原型和验证透明穿透。后续宿主试点再评估替换 Tauri `main`、跨屏拖动、套组加载、聊天与快捷输入交接、Windows 及 macOS 13.5 的启动和回退。产品兼容性按现有 ADR 评估。[宿主窗口架构](../../architecture/host-shell-windowing.done.md) · [macOS 支持范围](../../KB/decisions/0005-macos-apple-silicon-only.md)

## 实机验收

2026-12-09 在 M6、macOS 27.2.1、Xcode 27.2 上通过 `cargo fmt -- --check`、`cargo check --locked` 和 `cargo test --bin nsh-pet-spike --locked`，共 4 项测试通过。NSH Rust 层与 AppKit layer presentation 的自动探针确认 idle 呼吸、两次 680 ms 翻牌，以及反馈面横移和倾斜变换都在运行。朝向修正后的 Release 已于 2026-12-09 23:10 构建并启动。Codex 桌面坐标点击 / 拖动无法自动化，返回 `AXError.notImplemented`。原型最低 macOS 14。

2026-12-10 维护者在 m6 上人工复验该 Release，可执行文件 SHA-256 为 `a6dc3425740ccec1ae2376efd3caf69736042c369680a65313899f5b6fe57481`，由尚未提交的工作区源码构建。结论：透明像素穿透通过，680 ms 翻牌与反馈面快乐摇摆可见且动作流畅。拖动、置顶和翻回待机后的呼吸恢复同样在该 Release 上由维护者确认通过，实机验收四项全部通过。复验方式为人工操作，无可入库的自动化回执。

- **展示与置顶。** 用同一套小 Z 素材对照两边的角色位置、尺寸、透明背景和呼吸幅度。在正常应用间切换前台，确认原型仍浮在普通窗口上方。
- **反馈与翻面。** 轻点小 Z 头部，确认翻牌落面后立即进入快乐摇摆。再次轻点头部，观察反馈回落、翻牌和呼吸恢复有无跳位、闪帧或缩放突变。
- **拖动。** 分别从静息面和反馈面的不透明区域按住移动。窗口跟随指针，松手后继续当前动作，拖动不触发翻牌。
- **透明像素穿透。** 把另一应用的可点击控件放在原型下方。在立绘图片矩形内部选一个 alpha 为 0 的缺口和一个不透明的头部点。缺口点击应由后方应用实际收到，主体点击应只触发原型反馈。快速从缺口移到主体，在拖动原型后和翻牌落定后按新位置、新立绘轮廓重复。检查呼吸期间指针停在轮廓边缘时，命中能否随立绘移动刷新。

## 同机性能对照

- **四组场景。** NSH 静止、NSH 纯呼吸、WebView `frozen`、WebView `waapi`。WebView 按 ZP-2026-0204 的 `idle-breathing-experiment` feature 和专用 bundle identifier 构建，显式使用隔离 profile 和凭据路径，沿用采样开关暂停自由活动。历史 WAAPI 的 23.65 ms/s 用作背景，本轮以重新采到的同机数据为准。[隔离 release 复跑入口](../done/ZP-2026-0204-idle-breathing-driver-comparison.md#复现步骤)
- **采样条件。** 使用同一台 Mac、同一显示器和刷新率，记录系统版本、供电、构建版本、素材、窗口尺寸、位置和 DPR。每组交替采三轮，每轮预热 4 秒后采 35 秒，覆盖 33.6 秒的呼吸与轻摆共同周期。每次只运行当前对照应用，窗口保持可见且无操作，指针放在窗外，保留正常的命中机制。进程成员变化、窗口被遮挡或场景发生中断的轮次记录原因并重跑。
- **进程归属与指标。** 复用现有采样器的 macOS 进程计量与窗口探针，增加 `phys_footprint` 输出和原生侧就绪与进程检查。WebView 侧保留对归属 WebContent 的校验，并计入归属的 GPU、Networking 进程。NSH 侧计入原型及实际归属的辅助进程，核查 WebKit 进程数。报告每轮各进程和合计的内存足迹、CPU ms/s、interrupt wakeups/s 与 package-idle wakeups/s，同时给出波动范围。若采集系统级 GPU 或 WindowServer 数据，注明归因限制。[macOS 呼吸采样器](../../../ops/sample-mac-idle-breathing.py)

## 交付与收尾

- 交付独立原型源码、锁定版本的构建与启动命令、供维护者试用的本机 release `.app` 路径。记录素材版本、NSH 运行方式（TSX/QuickJS 或 Rust）、平台适配成本以及关闭原型和清理隔离产物的方法。
- 在本任务回填实机结果、逐轮数据与复跑命令。临时截图、原始 JSON 和打包产物留在 `local/`，在正文记录环境、数据和缺测原因。到 2–3 人日复盘时，若真实穿透仍未通过，记录最小复现、卡点和已取得的可用数据。仅完成整窗穿透或矩形命中时，将像素穿透记为未通过，并注明该轮采样使用的输入行为。
- 依据交互保真、收益相对轮次波动的大小，以及平台适配成本，给出是否值得立项做宿主集成对照的建议。独立原型的资源差额反映本轮两种运行负载，宿主整合后的常驻收益、使用聊天后的表现及续航由后续实验验证。
