ID: ZP-2026-0207
Kind: research
Title: 验证 macOS NSH 原生桌宠窗口
Created: 2026-12-09
Updated: 2026-12-10
Scope: lightweight-pet-runtime
Related: ZP-2026-0204

# 验证 macOS NSH 原生桌宠窗口

## 当前交接摘要

已完成 macOS 独立原型、实机交互验收和同机性能对照。NSH `v0.9.0` 以纯 Rust 根组件嵌入最小 AppKit 宿主后，透明浮层、alpha 轮廓穿透、拖动、680 ms 翻牌、快乐摇摆和呼吸全部通过维护者 2026-12-10 的实机验收。m6、60 Hz、默认性能档下，纯呼吸的原型进程 CPU 时间为 10.53 ms/s，同场 WebView WAAPI 为 24.51 ms/s；计入 WindowServer 合成后为 98.33 对 219.65 ms/s，差值远超轮次波动。原型进程的 interrupt wakeups 更高，为 84.4 对 32.6 次/秒。建议立项做有时间盒的 macOS 宿主集成对照，是否立项由维护者裁决。原型只覆盖固定角色的空闲路径，最低 macOS 14，不改变当前运行时，正常构建仍为 WebView。宿主集成对照、Windows、macOS 13.5、能耗与聊天负载不在本任务范围。[原型说明](../../../tools/nsh-pet-spike/README.md) · [实测数据](#m6-同机采样) · [路线建议](#路线建议) · [NSH 技术路线调研](../../material/reports/nsh-z-pet-architecture-research-2026-12-09.md) · [WAAPI 呼吸实验](ZP-2026-0204-idle-breathing-driver-comparison.md)

## 范围与开发步骤

1. **约 1 人日跑通独立窗口。** 在 `tools/nsh-pet-spike/` 放置独立原型和构建入口，固定 NSH `v0.9.0` 及其依赖。先走官方 macOS native 路径，用独立应用标识在 Apple Silicon、macOS 14+ 启动 release 窗口。窗口设为透明、无边框、floating 层级；不使用默认整窗穿透的 overlay 窗口。对齐立绘布局，目标窗口为 392 × 512 逻辑点、DPR 2。原型与 WebView 对照各用试验标识，数据与产物放在隔离的 `local/qa/zp0207/` 下。[NSH macOS 打包](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/packaging.md#macos) · [NSH 窗口属性](https://github.com/longbridge/nsh/blob/v0.9.0/website/modules/nsh-desktop.md#attributes)
2. **再用 1–2 人日完成交互与采样。** 直接复用仓库内置小 Z 的待机图和一张固定摸头反馈图。对齐现有位移、旋转、缩放和锚点。位移与缩放使用 4.8 秒呼吸周期，轻摆周期为 5.6 秒，最大位移 4 逻辑点、旋转 ±1.6°、缩放增量 0.018。点击头部后，由反馈动作和 Y 轴翻面接管动效，回到待机后从中性姿态恢复呼吸。[待机图](../../../src/assets/pet-xiaoz-idle.webp) · [摸头图](../../../src/assets/pet-xiaoz-feedback-head-pat.webp) · [素材许可](../../../src/assets/LICENSE.md) · [呼吸驱动](../../../src/runtime/pet-idle-animation-driver.ts) · [动作与翻面设计](../../design/desktop-pet-ui-design.md)
3. **优先解决实际点击穿透。** `box-none` 基于视图命中，不能代表图片轮廓命中。试验为当前可见静态 WebP 解码并缓存 alpha raster，沿用默认阈值 128；仓库当前 Rust `image` 0.25 已启用 WebP 解码，可在独立原型中固定相同版本，或记录采用的等价方式。按静止和呼吸中的当前姿态，把屏幕点逆映射到源图像素。翻面中间态按现有主窗行为不命中，正反面落定后各自恢复对应轮廓命中。如 NSH 的视图命中 API 无法实现图片 alpha 命中，允许试验目录内用最小 AppKit 适配承载 NSH `AppView`，记录平台代码、权限和指针追踪频率。[NSH 穿透窗口说明](https://github.com/longbridge/nsh/blob/v0.9.0/website/modules/nsh-desktop.md#clicks-through-the-empty-areas) · [AppView 嵌入](https://github.com/longbridge/nsh/blob/v0.9.0/website/docs/embedding.md#macos) · [主窗命中契约](../../architecture/runtime/pet-runtime.done.md#webview-透明像素命中与输入同步)

第一轮覆盖固定角色、固定尺寸和单显示器的独立原型。依维护者反馈，加入同屏拖动以便放置原型和验证透明穿透。后续宿主试点再评估替换 Tauri `main`、跨屏拖动、套组加载、聊天与快捷输入交接、Windows 及 macOS 13.5 的启动和回退。产品兼容性按现有 ADR 评估。[宿主窗口架构](../../architecture/host-shell-windowing.done.md) · [macOS 支持范围](../../KB/decisions/0005-macos-apple-silicon-only.md)

## 实机验收

2026-12-09 在 M6、macOS 27.2.1、Xcode 27.2 上通过 `cargo fmt -- --check`、`cargo check --locked` 和 `cargo test --bin nsh-pet-spike --locked`。NSH Rust 层与 AppKit layer presentation 的自动探针确认 idle 呼吸、两次 680 ms 翻牌，以及反馈面横移和倾斜变换都在运行。Codex 桌面坐标点击 / 拖动无法自动化，返回 `AXError.notImplemented`。原型最低 macOS 14。

2026-12-10 维护者在 m6 上人工复验 2026-12-09 23:10 构建的 Release，可执行文件 SHA-256 为 `a6dc3425740ccec1ae2376efd3caf69736042c369680a65313899f5b6fe57481`，源码对应提交 `a52ebbab`。下面四项全部通过，维护者对翻牌和快乐摇摆的流畅度评价很高。复验方式为人工操作，没有可入库的自动化回执。

- **展示与置顶。** 用同一套小 Z 素材对照两边的角色位置、尺寸、透明背景和呼吸幅度。在正常应用间切换前台，确认原型仍浮在普通窗口上方。
- **反馈与翻面。** 轻点小 Z 头部，确认翻牌落面后立即进入快乐摇摆。再次轻点头部，观察反馈回落、翻牌和呼吸恢复有无跳位、闪帧或缩放突变。
- **拖动。** 分别从静息面和反馈面的不透明区域按住移动。窗口跟随指针，松手后继续当前动作，拖动不触发翻牌。
- **透明像素穿透。** 把另一应用的可点击控件放在原型下方。在立绘图片矩形内部选一个 alpha 为 0 的缺口和一个不透明的头部点。缺口点击应由后方应用实际收到，主体点击应只触发原型反馈。快速从缺口移到主体，在拖动原型后和翻牌落定后按新位置、新立绘轮廓重复。检查呼吸期间指针停在轮廓边缘时，命中能否随立绘移动刷新。

采样所用的构建在被验源码上只增加了默认关闭的静止开关和采样快照行，可执行文件 SHA-256 为 `4afa43028468bf33b48fb2037126667089995bce82d37c863dc7438d67f007f3`。2026-12-10 用 0.25 秒间隔的自动探针对比两版：呼吸模式下两面状态序列相同，翻牌角度、摆动幅度和回到待机后的呼吸值落在同一轨迹上；静止模式的呼吸值全程为 0。探针运行的构建与采样构建只在采样代码上不同。探针是只记录日志的临时工具，没有断言，日志留在本机忽略目录 `local/qa/zp0207/motion-probe-2/`。

## m6 同机采样

2026-12-10，Apple M6、macOS 27.2.1（26B131）、接电，3840 × 2160 像素虚拟显示器按逻辑 1920 × 1080 和 60 Hz 运行。四组为 NSH 静止、NSH 纯呼吸、WebView `waapi`、WebView `frozen`，按轮次轮转起始组，每组 35 秒，共三轮，覆盖 33.6 秒的呼吸与轻摆共同周期，每轮预热 4 秒。采样期间屏幕由 `caffeinate` 保持唤醒，维护者离席，12 个样本都没有输入，整机忙碌比例为 5%–7%，stderr 均为空，没有触发重测。

两个构建使用同一张内置小 Z 待机图（1529 × 2048 像素）、392 × 512 逻辑点窗口、DPR 2 和默认性能档（60 FPS，位移 4 点，旋转 1.6°，缩放幅度 0.018）。NSH 原型为 ad-hoc 签名的 `com.qzq.zpet.nsh.spike`，源码是 `a52ebbab` 加采样开关。WebView 为 `com.qzq.zpet.idle-breathing-experiment`，带 `idle-breathing-experiment` feature，`src/` 与 `src-tauri/` 自 `544534a3` 起未变，可执行文件 SHA-256 为 `d5fab3f2ba7f801932864e8c0bd41da27ad4ed1eb4019e9dc7681cc01dbdf632`。NSH 窗口位于 (200, 348)，WebView 窗口位于 (1557, 30)，都在主显示器上。

每秒累计值为三轮均值，括号内为单轮范围：

| 组 | 进程数 | footprint | 进程 CPU ms/s | interrupt wakeups | package-idle wakeups | WindowServer CPU ms/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| NSH 静止 | 1 | 85.8（85.7–85.9）MiB | 1.33（1.05–1.73） | 24.7（18.2–34.7） | 16.6（12.4–24.3） | 19.1（18.8–19.3） |
| NSH 纯呼吸 | 1 | 85.9（85.8–86.0）MiB | 10.53（10.36–10.77） | 84.4（81.8–88.6） | 51.6（50.4–53.9） | 87.8（87.2–88.4） |
| WebView `frozen` | 4 | 100.9（100.5–101.2）MiB | 19.81（19.27–20.24） | 32.4（31.2–34.6） | 18.5（17.3–20.9） | 19.6（19.1–20.4） |
| WebView `waapi` | 4 | 102.8（102.1–103.8）MiB | 24.51（24.13–24.89） | 32.6（31.3–34.5） | 13.6（13.1–14.4） | 195.1（194.6–195.7） |

NSH 组只有一个进程，没有子进程，也没有归属的 WebKit 进程。WebView 组的四个进程中，`waapi` 的宿主为 10.00 ms/s、28.2 MiB，WebContent 为 14.34 ms/s、59.8 MiB，GPU 为 0.05 ms/s、10.2 MiB，Networking 为 0.13 ms/s、4.6 MiB；`frozen` 的宿主为 8.16 ms/s，WebContent 为 11.48 ms/s。`waapi` 与 `frozen` 的 JS 回调和样式写入都为 0，起止快照的动作启动计数一致。

- **CPU 时间。** 纯呼吸的进程 CPU 时间，NSH 比 WebView WAAPI 低 57%；相对各自静止组的增量，进程口径为 9.20 对 4.70 ms/s，加上 WindowServer 后为 77.93 对 180.29 ms/s。两组间最小差值 13.36 ms/s，远大于两组各自的单轮波动（不超过 0.76 ms/s）。
- **内存。** 纯呼吸时 NSH 为一个 85.9 MiB 的进程，WebView 为合计 102.8 MiB 的四个进程，低 16%。
- **唤醒。** 方向相反：NSH 纯呼吸的 interrupt wakeups 是 WebView WAAPI 的 2.6 倍，package-idle wakeups 为 3.8 倍。原型用 60 Hz 主线程定时器和逐帧动画值驱动；WAAPI 的逐帧合成主要发生在 WindowServer，而进程口径的唤醒数不计入 WindowServer。因此不能据此推断能耗方向，能耗没有测量。
- **系统级 GPU。** 1 秒间隔的瞬时读数均值为 NSH 纯呼吸 0.57%（0.48–0.68）、WAAPI 2.78%（2.42–3.32），静止与冻结接近 0。该值只能说明系统活跃趋势，不能归因给应用。
- **WindowServer。** 它为整个桌面合成，CPU 时间不能单独归因给被采样的应用。两个静止组的基线相同（19.1 与 19.6 ms/s），所以呼吸组相对各自基线的 WindowServer 增量可以互相比较，为 68.7 对 175.5 ms/s。0204 的对照没有计入这部分。
- **与 0204 的关系。** 本轮 WebView 两臂为 24.51 和 19.81 ms/s，与 0204 的 23.65 和 22.37 ms/s 接近。rAF 本轮没有重测，历史的 185.77 ms/s 只作背景。[0204 实测](ZP-2026-0204-idle-breathing-driver-comparison.md)

试跑中发现两条会影响读数的测量条件，采样器已据此加入校验。维护者离席后屏幕进入关闭状态，此时两个引擎都不再出帧，CPU 时间只剩出帧时的两到三成（NSH 纯呼吸 3.1–3.4 ms/s，WAAPI 5.3 ms/s）；用 `caffeinate -u` 唤醒并等待稳定后回到正式采样的量级。所以采样必须保持屏幕唤醒。采样器用 `CGDisplayIsAsleep` 判断屏幕休眠并重测该臂，但这个标志在空闲关屏时是否翻转没有验证过，不能代替 `caffeinate`。正式采样每一轮里，呼吸组的 WindowServer CPU 都远高于静止组，说明窗口全程在出帧。从非应用父进程启动时，macOS 把应用的 WebKit 进程归属到会话进程而不是应用自身，采样器改为按启动前后的进程差集归属。

十二份逐轮 JSON、空的 stderr 日志、隔离 profile 和元数据保存在本机忽略目录 `local/performance/zp0207/run-20261210-1/`，试跑数据在 `local/qa/zp0207/dry-run-*`。本轮只覆盖单机、单显示器、空闲呼吸和可见静止；自由活动、点击与翻面、隐藏与恢复、聊天、Windows 和能耗都没有采样。

## 复现步骤

使用仓库支持的 Node 版本、macOS 构建工具、Python 3.11 或更新版本和 Rust 1.97.0。先退出桌面上的原型和实验应用，采样器遇到同名进程会拒绝启动。WebView 对照按 [0204 的构建方式](ZP-2026-0204-idle-breathing-driver-comparison.md#复现步骤)生成。

```sh
tools/nsh-pet-spike/package-macos.sh
mkdir -p local/qa/zp0207/webview-experiment
cat > local/qa/zp0207/webview-experiment/tauri.conf.json <<'EOF'
{
  "identifier": "com.qzq.zpet.idle-breathing-experiment",
  "productName": "z-pet Idle Breathing",
  "bundle": { "createUpdaterArtifacts": false }
}
EOF
npm run tauri -- build --bundles app --features idle-breathing-experiment \
  --config "$PWD/local/qa/zp0207/webview-experiment/tauri.conf.json"
caffeinate -u -t 10 && sleep 8
caffeinate -di python3 ops/sample-mac-idle-breathing.py \
  --nsh-app "local/qa/zp0207/nsh-release/Z-Pet NSH Spike.app" \
  --app "src-tauri/target/release/bundle/macos/z-pet Idle Breathing.app" \
  --output-dir local/performance/zp0207/run-1 \
  --arms nsh-static,nsh-breathing,waapi,frozen --rounds 3 --seconds 35
```

`caffeinate -u` 唤醒屏幕，`-d` 在采样期间阻止它休眠。只给 `--app` 时采样器仍按 0204 的 `raf`、`waapi`、`frozen` 三组轮转。屏幕休眠、指针进入窗口、窗口移动、用户输入或动作被打断都会让该臂重测，最多三次，重测原因追加到输出目录的 `perturbed.jsonl`。每个样本还记录整机忙碌比例、WindowServer CPU 时间和原型的子进程列表。

## 路线建议

建议立项做有时间盒的 macOS 宿主集成对照，是否立项由维护者裁决。

- **交互保真。** 实机验收四项全部通过。alpha 轮廓命中、拖动、翻牌和反馈动效都能在原生窗口里实现，维护者对翻牌和反馈动效的流畅度评价很高。alpha 轮廓穿透是调研阶段列为必须实测的一项。
- **收益。** 进程 CPU 时间低 57%，计入 WindowServer 后低 55%，内存低 16%，进程数由四个降为一个，差值远超轮次波动。唤醒次数方向相反，需要用能耗测量裁决。WebView 对照臂是完整 Tauri 应用，原型是只含空闲路径的最小实现，这个差额反映两种运行负载，不代表宿主整合后的常驻收益。
- **平台适配成本。** 见[交付与收尾](#交付与收尾)。实机验收版的 NSH 根组件 301 行，AppKit 宿主 411 行，规模可控，但 alpha 命中和点击判定绕开了 NSH 自带的命中与拖动路径，是以后升级 NSH 时需要回归的部分。

对照任务的建议范围：不创建主 WebView 的内置小 Z 空闲路径，保留托盘、快捷输入、聊天和控制台，用 feature 开关承载并可回退到 WebView。对照里需要回答的问题有四个。其一是宿主整合后的收益是否保留，以及打开聊天、切换套组后的表现。其二是把 60 Hz 命中定时器改为事件驱动后，唤醒能否降到 WebView 的量级。其三是套组加载、自由活动和显隐遮罩等原型省略的能力，原生路径要付出多少。其四是包含 NSH 的二进制能否在 macOS 13.5 上启动和回退，以及 Windows 的动画路径是否可接受。资源改善在整合后仍然成立且核心交互与系统版本可以承接时，再单独评估默认切换与回滚；否则保留 WebView，由 [ZP-2026-0208](../verifying/ZP-2026-0208-macos-waapi-idle-motion-validation.md) 的 WAAPI 路线承接。[决策门槛](../../material/reports/nsh-z-pet-architecture-research-2026-12-09.md#建议的试验与决策门槛)

## 交付与收尾

- **交付物。** 原型源码在 `tools/nsh-pet-spike/`，构建与启动入口为 `tools/nsh-pet-spike/package-macos.sh`，本机 release 位于忽略目录 `local/qa/zp0207/nsh-release/Z-Pet NSH Spike.app`。采样器 `ops/sample-mac-idle-breathing.py` 增加 `--nsh-app` 和 `--arms`，原有用法不变。[原型说明](../../../tools/nsh-pet-spike/README.md)
- **素材与运行方式。** 原型直接链接仓库内置小 Z 的待机图和摸头反馈图，两张都是 1529 × 2048 像素。NSH 以纯 Rust 根组件运行，由 `nsh_core` 的组件宏和 `AnimatedValue` 关键帧驱动，不含 TSX 或 QuickJS；NSH 固定 `=0.9.0`，Rust 固定 1.97.0，最低 macOS 14。
- **平台适配。** 自定义平台代码是 `main.rs` 里的 AppKit 宿主：透明 `NSPanel`、承载 NSH `AppView` 的 alpha 命中视图、本地与全局指针监视器和 60 Hz 主运行循环定时器。没有申请辅助功能、输入监控或屏幕录制权限。四类逻辑不能直接复用 NSH 自带能力：`box-none` 的视图命中无法表达图片轮廓，改为 AppKit 解码 alpha raster 并按当前变换逆映射；NSH 的拖动区域只在视图仍赢得命中时回放点击，点击判定改在 AppKit 事件监视器里按 3 点阈值独立完成；落定背面的朝向需要与翻牌终点一致；命中逆算在 AppKit 侧重复了一份动画数学。
- **原型省略。** 显隐遮罩、反馈后自动回到待机（再次点头部才翻回）、套组加载、自由活动、性能档和跨屏拖动。
- **关闭与清理。** 原型是无 Dock 图标的辅助应用，在活动监视器里退出，或执行 `pkill -x nsh-pet-spike`。同一 bundle identifier 下旧进程还在时，Launch Services 会复用旧进程，重新打包前必须先退出。清理时删除 `local/qa/zp0207/nsh-release/`、`tools/nsh-pet-spike/target/`、`tools/nsh-pet-spike/.nsh/` 和 `~/Library/Application Support/com.qzq.zpet.nsh.spike/`。
- **收尾。** 2026-12-10 完成实机验收与同机采样后移入 `done`。被验原型源码为提交 `a52ebbab`，静止开关、采样器扩展和本记录随后提交。
