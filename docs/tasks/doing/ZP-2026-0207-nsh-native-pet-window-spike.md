ID: ZP-2026-0207
Kind: research
Title: 验证 macOS NSH 原生桌宠窗口
Created: 2026-12-09
Updated: 2026-12-09
Scope: lightweight-pet-runtime
Related: ZP-2026-0204

# 验证 macOS NSH 原生桌宠窗口

## 当前交接摘要

维护者检查原型后报告待机正常，但摸头没有翻牌，透明像素没有穿透。此前打包脚本用相同 bundle ID 执行 `open`，旧进程仍运行时 Launch Services 会复用旧进程，因此旧构建观察不能证明新代码。现已将翻牌改为 NSH 原生 `AnimatedValue` 驱动，并把 AppKit `hitTest:` 父视图坐标转换到 alpha raster 本视图坐标。新增几何检查覆盖源图顶部、中部、底部与横向留白。脚本检测到旧进程时停止打包。最终 680 ms Release 已重新构建并启动。Codex 原生窗口自动化对自定义 NSView 的坐标点击返回 `AXError.notImplemented`，所以动画中间帧和跨应用真实穿透仍需维护者验收。原型与操作说明见[原型说明](../../../tools/nsh-pet-spike/README.md)。环境为 M6、macOS 27.2.1、Xcode 27.2；原型最低 macOS 14。确认后继续采样并给出路线建议。[NSH 技术路线调研](../../material/reports/nsh-z-pet-architecture-research-2026-12-09.md) · [WAAPI 呼吸实验](../done/ZP-2026-0204-idle-breathing-driver-comparison.md)

## 范围与开发步骤

1. **约 1 人日跑通独立窗口。** 在 `tools/nsh-pet-spike/` 放置独立原型和构建入口，固定 NSH `v0.9.0` 及其依赖。先走官方 macOS native 路径，用独立应用标识在 Apple Silicon、macOS 14+ 启动 release 窗口。窗口设为透明、无边框、floating 层级；不使用默认整窗穿透的 overlay 窗口。对齐立绘布局，目标窗口为 392 × 512 逻辑点、DPR 2。原型与 WebView 对照各用试验标识，数据与产物放在隔离的 `local/qa/zp0207/` 下。[NSH macOS 打包](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/packaging.md#macos) · [NSH 窗口属性](https://github.com/longbridge/nsh/blob/v0.9.0/website/modules/nsh-desktop.md#attributes)
2. **再用 1–2 人日完成交互与采样。** 直接复用仓库内置小 Z 的待机图和一张固定摸头反馈图。对齐现有位移、旋转、缩放和锚点。位移与缩放使用 4.8 秒呼吸周期，轻摆周期为 5.6 秒，最大位移 4 逻辑点、旋转 ±1.6°、缩放增量 0.018。点击头部后，由反馈动作和 Y 轴翻面接管动效，回到待机后从中性姿态恢复呼吸。[待机图](../../../src/assets/pet-xiaoz-idle.webp) · [摸头图](../../../src/assets/pet-xiaoz-feedback-head-pat.webp) · [素材许可](../../../src/assets/LICENSE.md) · [呼吸驱动](../../../src/runtime/pet-idle-animation-driver.ts) · [动作与翻面设计](../../design/desktop-pet-ui-design.md)
3. **优先解决实际点击穿透。** `box-none` 基于视图命中，不能代表图片轮廓命中。试验为当前可见静态 WebP 解码并缓存 alpha raster，沿用默认阈值 128；仓库当前 Rust `image` 0.25 已启用 WebP 解码，可在独立原型中固定相同版本，或记录采用的等价方式。按静止和呼吸中的当前姿态，把屏幕点逆映射到源图像素。翻面中间态按现有主窗行为不命中，正反面落定后各自恢复对应轮廓命中。如 NSH 的视图命中 API 无法实现图片 alpha 命中，允许试验目录内用最小 AppKit 适配承载 NSH `AppView`，记录平台代码、权限和指针追踪频率。[NSH 穿透窗口说明](https://github.com/longbridge/nsh/blob/v0.9.0/website/modules/nsh-desktop.md#clicks-through-the-empty-areas) · [AppView 嵌入](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/embedding.md#macos) · [主窗命中契约](../../architecture/runtime/pet-runtime.done.md#webview-透明像素命中与输入同步)

第一轮覆盖固定角色、固定尺寸和单显示器的独立原型。后续宿主试点再评估替换 Tauri `main`、拖拽与跨屏、套组加载、聊天与快捷输入交接、Windows 及 macOS 13.5 的启动和回退。产品兼容性按现有 ADR 评估。[宿主窗口架构](../../architecture/host-shell-windowing.done.md) · [macOS 支持范围](../../KB/decisions/0005-macos-apple-silicon-only.md)

## 实机验收

Release 原型复跑入口为 `tools/nsh-pet-spike/package-macos.sh --launch`，产物位于忽略目录 `local/qa/zp0207/nsh-release/Z-Pet NSH Spike.app`。2026-12-09 已执行 `cargo fmt -- --check`、`cargo check --locked`、`cargo build --release --locked`、`cargo test --bin nsh-pet-spike --locked`、ad-hoc 签名及启动。2 个源图坐标几何测试通过。Codex 桌面能截图观察静息画面，但对该窗口坐标点击返回 `AXError.notImplemented`，所以自动化没有验证到动画中间帧或跨应用输入转发。

- **展示与置顶。** 用同一套小 Z 素材对照两边的角色位置、尺寸、透明背景和呼吸幅度。在正常应用间切换前台，确认原型仍浮在普通窗口上方。
- **反馈与翻面。** 真机点击小 Z 头部，确认摸头反馈和翻面可见，动作结束后连续恢复呼吸，观察是否跳位、闪帧或缩放突变。
- **透明像素穿透。** 把另一应用的可点击控件放在原型下方。在立绘图片矩形内部选一个 alpha 为 0 的缺口和一个不透明的头部点。缺口点击应由后方应用实际收到，主体点击应只触发原型反馈。快速从缺口移到主体，再在翻面落定后按新立绘轮廓重复。检查呼吸期间指针停在轮廓边缘时，命中能否随立绘移动刷新。

## 同机性能对照

- **四组场景。** NSH 静止、NSH 纯呼吸、WebView `frozen`、WebView `waapi`。WebView 按 ZP-2026-0204 的 `idle-breathing-experiment` feature 和专用 bundle identifier 构建，显式使用隔离 profile 和凭据路径，沿用采样开关暂停自由活动。历史 WAAPI 的 23.65 ms/s 用作背景，本轮以重新采到的同机数据为准。[隔离 release 复跑入口](../done/ZP-2026-0204-idle-breathing-driver-comparison.md#复现步骤)
- **采样条件。** 使用同一台 Mac、同一显示器和刷新率，记录系统版本、供电、构建版本、素材、窗口尺寸、位置和 DPR。每组交替采三轮，每轮预热 4 秒后采 35 秒，覆盖 33.6 秒的呼吸与轻摆共同周期。每次只运行当前对照应用，窗口保持可见且无操作，指针放在窗外，保留正常的命中机制。进程成员变化、窗口被遮挡或场景发生中断的轮次记录原因并重跑。
- **进程归属与指标。** 复用现有采样器的 macOS 进程计量与窗口探针，增加 `phys_footprint` 输出和原生侧就绪与进程检查。WebView 侧保留对归属 WebContent 的校验，并计入归属的 GPU、Networking 进程。NSH 侧计入原型及实际归属的辅助进程，核查 WebKit 进程数。报告每轮各进程和合计的内存足迹、CPU ms/s、interrupt wakeups/s 与 package-idle wakeups/s，同时给出波动范围。若采集系统级 GPU 或 WindowServer 数据，注明归因限制。[macOS 呼吸采样器](../../../ops/sample-mac-idle-breathing.py)

## 交付与收尾

- 交付独立原型源码、锁定版本的构建与启动命令、供维护者试用的本机 release `.app` 路径。记录素材版本、NSH 运行方式（TSX/QuickJS 或 Rust）、平台适配成本以及关闭原型和清理隔离产物的方法。
- 在本任务回填实机结果、逐轮数据与复跑命令。临时截图、原始 JSON 和打包产物留在 `local/`，在正文记录环境、数据和缺测原因。到 2–3 人日复盘时，若真实穿透仍未通过，记录最小复现、卡点和已取得的可用数据。仅完成整窗穿透或矩形命中时，将像素穿透记为未通过，并注明该轮采样使用的输入行为。
- 依据交互保真、收益相对轮次波动的大小，以及平台适配成本，给出是否值得立项做宿主集成对照的建议。独立原型的资源差额反映本轮两种运行负载，宿主整合后的常驻收益、使用聊天后的表现及续航由后续实验验证。
