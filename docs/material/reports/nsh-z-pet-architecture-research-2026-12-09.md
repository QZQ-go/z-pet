# NSH 与 Z-Pet 技术路线调研

调查日期 2026-12-09。Z-Pet 代码基线 `e8de3650b40ff7d553d457265bf26a93495075cc`，NSH 固定 `v0.9.0`（`24aaed6cad66d4456cbaae5145694dd9c1aafae0`），OpenBitFun beta 固定 `v2.0.0-beta.2`（`4af2a347aa92dc11913a23d5ed92ed69e6ff49da`）。本文是资料调查与架构建议，不是已批准的技术决策。没有构建或运行 NSH 原型，也没有新增同机性能测量。

2026-12-10 更新：下文"建议的试验与决策门槛"的第一阶段已完成。macOS 独立原型通过实机交互验收，并取得同机对照数据，见 [ZP-2026-0207](../../tasks/done/ZP-2026-0207-nsh-native-pet-window-spike.md)。本文其余内容保持调查当天的原貌，第二阶段的宿主集成和双平台验证仍未进行。

## 结论与判断

NSH 值得进入桌宠原生渲染实验的候选集，但当前证据不足以支持整个产品换栈。最有价值的问题是保留现有宿主、聊天与创作能力，能否移除桌宠主窗的 WebView，并在相同的角色、动作和交互条件下显著减少全天常驻成本。NSH 官方支持在 Rust 宿主嵌入平台 AppView，不过这还不是 Tauri 集成已被验证的证据。[NSH 嵌入](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/embedding.md#L151-L183)

两项限制影响双平台判断。NSH 官方支持 macOS 14+，而 Z-Pet 当前承诺 macOS 13.5+。Windows 的 Direct2D 动画路径会重绘变化区域，官方高刷新率测试中动画 CPU 明显高于其他平台；实际桌宠情况仍需同机验证。保留旧系统 fallback 也是一种可能，但必须验证包含 NSH 的二进制能在 13.5 上启动。[NSH 平台表](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/platforms.md#L16-L29) · [Z-Pet macOS ADR](../../KB/decisions/0005-macos-apple-silicon-only.md) · [NSH Windows 测量](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/performance-report.md#L599-L633)

## 产品与现状

Z-Pet 将可自定义的角色、开放套组、动作编排、桌面陪伴和聊天助理组合在一起。产品讨论稿关注从现有立绘制作角色、分享给朋友、全天常驻成本和接入已有 Agent 工作流，尚不是正式路线决策。开放 `.zpet` / `.zip` 包以 manifest 和素材为接口，渲染器替换不应改变作者包及其动作语义。[产品方向讨论稿](../../draft/pet-product-directions.md) · [开放包格式](../../product/开放桌宠包格式.md)

默认创建的是桌宠主窗，聊天、控制台和其他工具窗口按需创建。聊天关闭后会收起并保留已创建的 WebView。由此可知窗口数量影响已使用过各功能的常驻成本，但不能把 4 个以上窗口假设为所有用户的启动基线。[窗口配置](../../../src-tauri/tauri.conf.json) · [窗口生命周期](../../architecture/host-shell-windowing.done.md)

12 月 7 日在 M5 Pro 的旧版本 release 自然运行采样中，主进程及 WebKit WebContent、GPU、Networking 四进程的 CPU 平均为单核 20.6%，footprint 中位数 445 MiB。样本约 31 秒，包含自由活动，未计 WindowServer，不代表当前版本的稳定指标。随后 ZP-2026-0202 已减少空闲宿主调用，ZP-2026-0203 已按活动套组加载素材。前者 60 秒六项调用总数从 1,903 降到 607，但 CPU 和唤醒数未显示一致改善。该历史基线需要在当前版本重新采样。[原采样](./pet-lightweight-runtime-architecture-2026-12-07.md) · [轮询优化](../../tasks/done/ZP-2026-0202-idle-pet-host-queries.md) · [素材加载优化](../../tasks/done/ZP-2026-0203-on-demand-pet-assets-and-preferences.md)

12 月 8 日的 M6 release 纯呼吸对照中，四进程 CPU 时间由 rAF 的 185.77 ms/s 降到 WAAPI 的 23.65 ms/s，三轮各 25 秒。小 Z、窗口大小、视觉幅度和 60 Hz 相同，自由活动暂停。维护者验证了呼吸、点击、翻面交接及隐藏后恢复。WAAPI 当时仅为实验入口，尚未成为默认生产驱动。系统级 GPU device 使用率两组接近，不能据此认定整个能耗同步降低。Windows 和内存收益仍需测量。[呼吸驱动实验](../../tasks/done/ZP-2026-0204-idle-breathing-driver-comparison.md)

Windows 已有 DComp 实验，但其主 WebView 仍承载运行时和菜单，因而不是去除 WebView 的验证。已有 native layered surface 实验给出过 GPU 下降信号，也暴露了创作、动作烘焙与交接成本，不能直接外推为 NSH 的效果。[窗口架构](../../architecture/host-shell-windowing.done.md) · [Windows native surface 实验](../../development/done/2026-06-26-windows-native-pet-surface-spike.md)

## NSH 是什么，能带来什么

NSH 有共同的 Rust 引擎与平台后端。TSX native 目标使用 QuickJS 驱动平台视图，纯 Rust 根组件可以省去 JS VM。macOS 使用 AppKit、Core Animation 和 CoreText，Windows 使用 Win32、Direct2D 和 DirectWrite。Web 目标输出 HTML/CSS，仍使用浏览器引擎。NSH 的共享响应式模型可能改善复杂 UI 更新，但在 z-pet 现有手写 TypeScript 上收益未知。[平台](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/platforms.md) · [官方比较](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/comparison.md)

官方 `v0.9.0` 报告的 counter 数据来自 **0.8.1**、M6 Mac mini、锁屏、release、完整 runtime。静态窗口 footprint 26.4–26.5 MB，RSS 108 MB，CPU 0%；Swift AppKit 对照 footprint 18.7–18.8 MB。旧 M3 nightly 才是完整 runtime 23–24 MB、AppKit 19–20 MB，不能混算为同一组数据。counter 不是包含大图、调度、命中缓存、后台业务和 WebView 工具窗的 z-pet。[固定版本性能表](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/performance-report.md#L28-L65)

流畅度报告的动画帧 p95 与列表滚动是特定样例、设备和刷新率下的帧耗时，不等于桌宠长期 CPU 或电池消耗。Windows 144 Hz、1800 × 1200 像素下三个 native 动画循环使用单核 20–41% CPU，官方说明变化区域通过 Direct2D 重绘。可见动画负载的效果需要按两平台、对应刷新率和真实图片重新测量。[真实窗口测试](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/performance-report.md#L128-L145) · [Windows 动画](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/performance-report.md#L599-L633)

NSH 在 2026-12-09 发布 0.9.0，已提供流式 Markdown、编辑器、列表和测试工具等能力，显示其覆盖复杂应用的潜力。上游发展很快，0.9 移除了旧 Rust API 别名，需承担版本升级和平台适配成本。其核心声明 Apache-2.0，真正分发前仍需审查选用模块及依赖许可证。[0.9.0 发布说明](https://github.com/longbridge/nsh/releases/tag/v0.9.0) · [许可证](https://github.com/longbridge/nsh/blob/v0.9.0/LICENSE-APACHE)

## 初步调查逐项复核

| 说法 | 复核 |
| --- | --- |
| 原生静态 19–24 MB、0% CPU | 静态 counter 有低 footprint 和 0% 的官方结果，但 19–20 MB 是旧实验 AppKit 对照，NSH 完整版为 23–24 MB。0.8.1 新实验为 26.4–26.5 MB。持续呼吸不是静态。 |
| 每窗一个 WebView 是主要瓶颈 | 多窗成本值得测，默认只有主窗。自然运行中的渲染、动画、图片和后台任务也有成本，现有证据尚不能拆分归因。 |
| 原生桌宠约 20 MB、0% | 目前仅有简易 counter 静态数据，不能预测完整桌宠，更不能推算整个混合应用。 |
| 支持透明、置顶、穿透、快捷键 | NSH overlay 支持透明、层级、整窗穿透和全局快捷键。`box-none` 是视图命中，不能证明图片内部透明像素自动按角色轮廓穿透。移动、翻面、缩放及屏幕切换需要实测；Windows box-none 源码有 16 ms 光标追踪 timer。[窗口 API](https://github.com/longbridge/nsh/blob/v0.9.0/website/modules/nsh-desktop.md#L163-L255) · [Windows 跟踪](https://github.com/longbridge/nsh/blob/v0.9.0/crates/nsh-platform-windows/src/box_none.rs#L1-L35) · [快捷键](https://github.com/longbridge/nsh/blob/v0.9.0/website/modules/nsh-desktop.md#L1240-L1264) |
| 动画 WebP 与动作格式直接对口 | NSH 支持 GIF/WebP/APNG、关键帧和 `rotateY`，macOS 单个编码动画解码上限 600 帧。Z-Pet 开放包包含素材引用、动作组、路由、模板和切换语义，并非仅一个 WebP 播放器。正确的兼容性需要按真实包测试。[图像](https://github.com/longbridge/nsh/blob/v0.9.0/website/elements/image.md#L10-L13) · [帧上限](https://github.com/longbridge/nsh/blob/v0.9.0/crates/nsh-platform-macos/src/image.rs#L100-L102) · [动作契约](../../architecture/runtime/pet-action-group-contract.done.md) |
| Pi 和 Node 不受影响 | 作为独立执行资源，它们可原则上保留。主窗现有聊天状态投影、安装管理和窗口事件需要重新接线，权限、生命周期和分发不能假定自动兼容。 |
| updater 和 OSS 对得上 | NSH 有自托管签名更新协议，OSS 可作为文件存储。Tauri 更新协议、既有安装、Windows NSIS、签名、用户数据和回滚跨方案兼容尚需设计与验证。[NSH 更新](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/app-updates.md) · [Z-Pet 发行检查](../../ops/release-checklist.md) |

## OpenBitFun 的证据

OpenBitFun 的 1.x 主线及本次查看的 `main` Web UI 声明 React、React DOM、Vite 和 Tauri API，其 React 入口调用 `createRoot`。2026-12-07 发布的 **2.0.0-beta.2** 则采用独立 NSH 桌面 runner，固定 NSH 0.8.1，macOS 走 AppKit。Windows runner 的源码标注 Win32 + WebView2 且启用了 webview 模块，具体 WebView 的启用场景、进程开销仍需运行验证。该项目另有 web 输出，不能以 web 输出推断 macOS 桌面入口。[1.x Web UI](https://github.com/openBitFun/OpenBitFun/blob/7ce436e587221db1383fe7079864485204213d67/src/web-ui/package.json) · [beta runner](https://github.com/openBitFun/OpenBitFun/blob/4af2a347aa92dc11913a23d5ed92ed69e6ff49da/src/apps/desktop-nsh/native/src/runner/main.rs) · [beta 依赖](https://github.com/openBitFun/OpenBitFun/blob/4af2a347aa92dc11913a23d5ed92ed69e6ff49da/src/apps/desktop-nsh/native/Cargo.toml)

beta 的构建将 NSH 依赖固定版本、对部分 crate 打补丁，并为旧 macOS 安装的更新器保留兼容入口。这是复杂应用采用 NSH 的有价值案例，也说明平台适配和发行迁移需要工程投入；本次没有实测其手感和资源开销。[补丁](https://github.com/openBitFun/OpenBitFun/blob/4af2a347aa92dc11913a23d5ed92ed69e6ff49da/patches/README.md) · [macOS 打包](https://github.com/openBitFun/OpenBitFun/blob/4af2a347aa92dc11913a23d5ed92ed69e6ff49da/scripts/package-desktop-nsh-macos.mjs)

## 路线比较

| 路线 | 可能收益 | 代价与关键未知 |
| --- | --- | --- |
| 继续 Tauri，优化主窗 | 保留已验证产品与分发，WAAPI 已显示 macOS 纯呼吸 CPU 改善潜力 | WebView 基础占用仍在；需测正式工作负载、Windows 和内存 |
| Tauri 宿主 + NSH 主宠物视图 | 聚焦常驻窗口，保留聊天、控制台、宿主与发行管线；官方有 Rust AppView | 尚无 Tauri 对接证明。需建立原生窗口或视图生命周期，迁移主窗承担的后台行为，并解决 13.5 与透明像素命中 |
| 独立 NSH 桌宠进程 + Tauri 主程序 | 进程与故障隔离，实验边界明确 | 增加 IPC、双进程、单实例、焦点、退出及升级一致性成本。合计资源收益未知 |
| 全部迁至 NSH | 如果框架成熟，可统一原生 UI 并减少对 WebView 的依赖 | 聊天、富文本、设置、动作编辑、预览、样式、测试、权限、安装升级及两平台交互需要重建和验收；13.5 承诺也需处理 |
| macOS AppKit / Windows 原生表面 | 可针对纯桌宠控制内存、图层与命中，现有 DComp 调研有参考价值 | 两平台实现与渲染语义维护成本高，WebView 工具窗仍存在；与 NSH 应按相同需求及进程口径比较 |

混合方案的工作不止渲染。当前 scheduler 和 orchestrator 有可复用逻辑，但 runtime 与渲染装配直接使用 DOM、图片对象和事件。主窗还处理聊天投影、桌面回复气泡、套组管理、透明命中和布局。原生宿主负责托盘、快捷键、聊天交接和恢复。可继续由现有 Tauri Rust 宿主注册快捷键，重点验证窗口焦点和交接。[运行时契约](../../../src/runtime/pet-runtime-contract.ts) · [运行时](../../../src/runtime/pet-runtime.ts) · [主窗装配](../../../src/bootstrap/main-pet-view.ts) · [宿主窗口](../../architecture/host-shell-windowing.done.md)

## 建议的试验与决策门槛

先在 macOS 做有时间盒的可丢弃原型，固定 NSH 版本，并使用相同的小 Z 立绘与现有 `.zpet` 动作语义。第一阶段验证透明、置顶、基于 alpha 的真实穿透与后台窗口点击、拖拽、跨屏 DPI、翻面、呼吸、点击动作和中断恢复。应记录自定义平台代码与不能复用的逻辑，避免只做一个动画图后就推断迁移完成。

第二阶段做实际宿主集成。关闭或不创建主 WebView，保留托盘、快捷输入、聊天与控制台，验证冷启动、显示隐藏、聊天交接与后台回复气泡、套组切换及安装工作。验证 macOS 13.5 启动和回退。官方 AppView 需要 AppKit 主线程、Windows 父 HWND 与尺寸同步，能嵌入普通 Rust 宿主不意味着直接嵌入 Tauri 的窗口已经可行。[NSH 嵌入](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/embedding.md#L151-L183)

在两平台各用同机 release 构建做交替多轮对照，比较当前默认、WAAPI 候选、NSH 最小原型、完整混合原型。分别测试静止、纯呼吸、自由活动、点击与翻面、隐藏、打开再关闭聊天以及切换套组。统一角色、像素尺寸、DPI、帧率、窗口、profile、供电、运行时间、启动预热和素材缓存。统计所有归属进程 footprint 或 Windows private working set、CPU 时间、唤醒、启动和内存峰值，同时记录系统 GPU 与 WindowServer 或桌面合成器指标的归因限制。报告中保留每轮数据、版本、噪声和功能覆盖。

建议在看数据前由维护者确定值得投入长期维护的目标，例如可接受的单宠内存与 CPU 预算、交互保真、最低系统版本，以及可接受的双平台维护成本。若原型只在静止 counter 中胜出，或必须保留原主 WebView 才能工作，则不能据此判断真实产品收益。若资源改善明显且核心交互与系统版本可承接，再单独评估完整迁移计划与回滚，原型本身不构成切换决策。
