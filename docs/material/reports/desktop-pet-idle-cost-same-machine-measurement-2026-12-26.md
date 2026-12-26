# 桌宠待机开销同机实测与架构对照：dsh-pet / CrossPet / z-pet WebView / NSH

核对日期：2026-12-26（UTC+8）。来源类型：本机实测（Apple M5 Pro，方法见第 1 节）、dsh-pet `v0.4.14`（`41adc39`）与 z-pet `dev`（`781d2252`）的只读源码核对，以及 z-pet 既有实验记录（ZP-2026-0204 / 0207 / 0213 / 0215）。触发问题：维护者询问未来走 NSH 后性能能否做得更好，以及 z-pet 可自定义的桌宠架构是否更优。本文只记录证据与建议，不构成渲染器或产品决定。脱敏摘要见[证据文件](../evidence/desktop-pet-idle-cost-2026-12-26.json)；dsh-pet 的产品形态与生态见[dsh-pet 调查](./dsh-pet-competitor-research-2026-12-26.md)。

## 结论先行

- **当前默认的 WebView 覆盖层是本次实测里最重的一组。** 两轮为 137.0 与 234.6 ms/s、304 与 397 MiB；dsh-pet 独立版两轮为 69.0 与 66.4 ms/s、120 MiB。即 CPU 是 dsh-pet 的 2 到 3.5 倍，内存是 2.5 到 3.3 倍，且两轮之间相差近一倍，原因未定位。
- **NSH 原型在进程口径显著更低。** 同机型的 ZP-2026-0213 数据为 14.9 ms/s、87.3 MiB，对 WebView rAF 覆盖层 193.2 ms/s、304.3 MiB；ZP-2026-0215 在 M6 上拆出静止且关闭命中轮询时为 0.12 ms/s，隐藏后为 0.04 ms/s。本次没有重测 NSH（试验包不在本机）。
- **整机口径没有测成。** 追加的 WindowServer 一轮基线在 235 到 485 ms/s 之间波动，三组增量的方向互相矛盾，数据作废。可用的只有 ZP-2026-0207 在 M6 上的对照：呼吸动画的成本大头在 WindowServer（NSH 进程增量 +9.2、WindowServer 增量 +68.7 ms/s；WebView WAAPI 为 +4.7 与 +175.5）。
- **dsh-pet 的成本来源是结构性的。** 醒着时持续解码视频、没有静帧状态，被遮挡也继续渲染；Windows 上关闭硬件加速。这些都来自素材形态与窗口模型，不是调参能改变的。
- **z-pet 当前覆盖层的成本有可归属项。** 宿主进程每秒约 162 到 164 次中断、40 到 64 ms/s，与代码里每 25ms 一次的光标轮询 IPC 的频率相符；这一归因来自定时器清单，没有单独关停验证。
- **架构对照分轴看。** z-pet 在「行为是数据」与「渲染器可替换」两轴更通用，这是 NSH 原型能成立的前提；dsh-pet 在「生物感模拟」与「对外可被驱动」两轴更完整。
- **调查建议（非决策）**：NSH 路径上可见的优化和当前默认路径可先做的事见第 6 节，均未验证、未实施。

## 1. 方法与环境

| 项 | 内容 |
| --- | --- |
| 机器 | Apple M5 Pro（15 核）、48 GiB、macOS 27.3.1（26C91） |
| 显示器 | 内建 Liquid Retina XDR，3024×1964 像素（1512×982 逻辑点），DPR 2；刷新率未记录 |
| 电源 | 采样时未记录；落档时为接电 |
| 同机负载 | 维护者的开发调试实例 `target/debug/z-pet` 已运行约 9.5 小时，其他负载未控制 |
| 度量 | 复用 `ops/sample-mac-idle-breathing.py` 的 `ProcessMetrics`：`proc_pid_rusage(RUSAGE_INFO_V6)` 取 CPU 时间、interrupt wakeups、physical footprint；进程归属按 responsibility、父进程链与系统路径 |
| 流程 | 直接启动可执行文件，静置 30 秒，采样 40 秒，采样后终止；两轮，第二轮顺序反转 |
| 输入检查 | 采样前后读 `HIDIdleTime`，判断采样期间是否有人操作 |

三个被测对象：

- **dsh-pet 0.4.14 独立版**：已安装的 `/Applications/dsh-pet.app`（`com.pc2005.dsh-pet`），默认一只宠物（`main`，462px），维护者配置的模型连接生效。
- **CrossPet 1.4.3**：已安装的 `/Applications/CrossPet.app`（`io.github.crosspet`），作为「静态图 + 原生壳 + WKWebView」的参照。
- **z-pet WebView 覆盖层**：`z-pet ZP0213 WebView.app`（`com.qzq.zpet.zp0213.webview`，0.3.0，2026-12-17 构建），环境变量 `ZPET_PET_WINDOW_MODE=single-display-overlay`、`ZPET_IDLE_BREATHING_MODE=raf`，隔离 profile，无凭据。该构建早于 ZP-2026-0223 的默认覆盖层切换，但本组臂由环境变量显式指定。

未做的事：没有用 `caffeinate` 保持唤醒（系统显示器休眠设为 10 分钟，采样前最长无操作 178 秒，未直接核对显示器状态）；没有把指针移出窗口的校验；能耗代理 `ri_energy_nj` 在两组之间单位 CPU 时间的读数相差约 3 倍，方向无法解释，本文不采用。脚本与原始 JSON 留在采样机 `/tmp`，不入 Git。

**重测时的注意事项**：已配置模型连接的 dsh-pet 独立版每次启动，只要距上次碎碎念超过周期，就会立即生成一条碎碎念并查询一次余额。本次共启动三次，各触发一次。

## 2. 实测结果

### 2.1 合计

| 臂 | 轮次 | 进程 CPU ms/s | 中断/秒 | 足迹 MiB | 进程数 | 采样期间输入 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| dsh-pet | 1 | 69.0 | 55.6 | 120.2 | 4 | 无 |
| dsh-pet | 2 | 66.4 | 57.2 | 119.8 | 4 | 末段有 |
| CrossPet | 1 | 84.6 | 398.8 | 210.5 | 7 | 无 |
| CrossPet | 2 | 101.2 | 419.0 | 229.7 | 6 | 末段有 |
| z-pet WebView 覆盖层 | 1 | 137.0 | 253.9 | 303.8 | 6 | 无 |
| z-pet WebView 覆盖层 | 2 | 234.6 | 257.9 | 397.4 | 7 | 无 |

每个臂处于各自的正常待机：dsh-pet 按默认权重播放随机动作并自主走位；z-pet 运行自由活动并在其间呼吸；CrossPet 为默认状态。三者的可见动态程度不同，这组数字比较的是「各自待机时的代价」，不是等量动画的代价。

### 2.2 进程明细

| 臂 | 进程 | CPU ms/s（轮 1 / 轮 2） | 中断/秒（轮 1 / 轮 2） | 足迹 MiB（轮 1 / 轮 2） |
| --- | --- | ---: | ---: | ---: |
| dsh-pet | Helper (Renderer) | 58.1 / 55.3 | — | 53.5 / 53.3 |
| dsh-pet | 主进程 | 9.7 / 9.9 | 42.5 / 43.2 | 57.2 / 57.3 |
| dsh-pet | Helper（无后缀） | 1.2 / 1.1 | — | 7.3 / 7.2 |
| z-pet 覆盖层 | WebKit WebContent | 61.7 / 111.1 | 71.7 / 73.2 | 155.0 / 221.1 |
| z-pet 覆盖层 | 宿主 | 39.6 / 64.3 | 162.5 / 164.2 | 33.5 / 33.9 |
| z-pet 覆盖层 | WebKit GPU | 35.6 / 59.2 | 18.9 / 19.9 | 103.5 / 112.1 |
| CrossPet | 宿主 | 34.5 / 38.4 | 348.4 / 363.9 | 25.0 / 24.5 |
| CrossPet | WebKit WebContent | 27.6 / 35.0 | 37.2 / 43.3 | 63.8 / 98.9 |
| CrossPet | WebKit GPU | 22.2 / 27.7 | 12.2 / 11.1 | 94.3 / 93.1 |

其余归属进程（WebKit Networking、SetStoreUpdateService、MTLCompilerService、audio SandboxHelper）CPU 接近 0，只计入足迹合计。中断明细见证据文件。

### 2.3 读数

- **dsh-pet 稳定。** 两轮差 2.6 ms/s，足迹相同；成本集中在渲染进程。
- **z-pet 覆盖层波动大。** 两轮之间试验包日志记录的行为一致（各 6 次 driver-start，其中 5 次自由活动；约 3,735 次 rAF 回调、约 2,450 次样式写入），差异原因未定位。z-pet 自己的两次测量为 193.2（ZP-2026-0213）与 228.38（ZP-2026-0215）ms/s，偏高的那一档更常见。
- **CrossPet 每秒约 400 次中断。** 宿主进程 CPU 不高但中断频繁。静态图素材本身不保证低占用。

### 2.4 作废的整机口径

追加的一轮里，每个臂先测 20 秒无桌宠基线，再在采样窗口内同时读 WindowServer CPU。三个臂的基线分别是 464.9、485.5、235.5 ms/s，带桌宠时是 456.7、372.6、506.9 ms/s。基线自身波动大于任何可归因的增量，且方向不一致（前两组低于基线，第三组高于），整轮不采用。该轮同时段的应用进程读数同样受扰（dsh-pet 48.6、z-pet 240.5、CrossPet 173.4 ms/s），不计入第 2.1 节。

## 3. 既有实验数据

以下来自 z-pet 任务记录，机器与显示器各不相同，只作同机型参照，不与第 2 节直接相减。

| 来源 | 机器与显示器 | 臂 | 进程 CPU ms/s | 足迹 |
| --- | --- | --- | ---: | --- |
| [ZP-2026-0204](../../tasks/done/ZP-2026-0204-idle-breathing-driver-comparison.md) | M6，60 Hz | 小窗 rAF / WAAPI / 冻结 | 185.77 / 23.65 / 22.37 | — |
| [ZP-2026-0207](../../tasks/done/ZP-2026-0207-nsh-native-pet-window-spike.md) | M6，虚拟显示器 1920×1080，60 Hz | NSH 纯呼吸 / WebView WAAPI | 10.53 / 24.51 | 单进程对四进程 |
| [ZP-2026-0213](../../tasks/done/ZP-2026-0213-compare-nsh-and-webview-idle-animation.md) | M5 Pro，1920×956 逻辑点，120 Hz | WAAPI / rAF60 / rAF30 / NSH60 | 102.3 / 193.2 / 181.4 / 14.9 | 138.0 / 304.3 / 308.9 / 87.3 MiB |
| [ZP-2026-0215](../../tasks/done/ZP-2026-0215-nsh-readiness-and-cost-check.md) | M6，1920×1080，60 Hz | NSH 呼吸 / NSH 静止 / 呼吸关命中 / 静止关命中 / rAF 覆盖层 / WAAPI 小窗 | 18.93 / 5.39 / 12.64 / 0.12 / 228.38 / 36.95 | 97.30 / 97.22 / 97.20 / 97.08 / 419.38 / 150.74 MB |

- **WindowServer 份额**（ZP-2026-0207，相对各自静止组的增量）：NSH 为进程 +9.20、WindowServer +68.7、合计 +77.93 ms/s；WebView WAAPI 为 +4.70、+175.5、+180.29 ms/s。interrupt wakeups 方向相反，NSH 为 84.4、WAAPI 为 32.6 次每秒，因为 WAAPI 的逐帧合成发生在 WindowServer。
- **交付帧**（ZP-2026-0213）：NSH 60.1 次/秒、间隔中位数 16.7 ms，最稳；WebView rAF60 只有 39.6 次/秒；WAAPI 92.7 次/秒但间隔最不均匀，主观评为最抖。维护者的主观排序是 rAF60 与 NSH 并列第一。
- **已知质量缺口**（ZP-2026-0213）：NSH 的动作之间衔接不如 WebView。

## 4. 成本来源

### 4.1 dsh-pet（`v0.4.14`）

路径相对 dsh-pet 仓库的包目录 `dsh-pet/`，源码文件相对其 `src` 目录；行号对应 `v0.4.14`。

- **没有静帧状态。** 每段动画播完按权重接下一段，默认 `idle` 10、`turn` 5、`move` 5（`dsh-pet/assets/config.jsonc` 第 511–513 行），其余 80 归随机动作；睡姿与单候选状态无限循环（`dsh-pet/runtime/electron-helper/sprite/playback.js` 第 40 行）。
- **被遮挡不停。** `dsh-pet/runtime/electron-helper/main/windows.js` 第 325 行关闭后台节流，注释说明是为了避免窗口被盖住时表现为「消失」。
- **Windows 关闭硬件加速。** `dsh-pet/runtime/electron-helper/main.js` 第 155–159 行，注释写明原因是 WS_EX_LAYERED 透明窗在 DWM 硬件合成下的缺陷；非 Windows 保留硬件加速。本机数字是 macOS 的结果，不代表 Windows。
- **窗口远大于可见内容。** 宽为宠物宽的 2 倍，上下各外扩 0.5 倍（`dsh-pet/runtime/electron-helper/constants.js` 第 189 行、`dsh-pet/runtime/electron-helper/main/windows.js` 第 177 行）。按代码推算，462px 宠物对应约 924×744 的窗口，可见内容约 462×260，合成面约为可见内容的 5.7 倍；窗口尺寸没有实测。
- **位移靠改窗口位置。** 每帧 `setContentBounds`（`dsh-pet/runtime/electron-helper/main/ipc.js` 第 38 行）。
- **常驻定时器。** 每窗一次 `/state` 长轮询（`dsh-pet/runtime/electron-helper/constants.js` 第 187 行，`STATE_WAIT_MS = 1000`）；主进程每 60ms 光标轮询（`dsh-pet/runtime/electron-helper/main/windows.js` 第 16 行）、每秒置顶看门狗、每 2 秒宿主存活探测（后两项为子调查读数）。
- **rAF 按需启停。** 走位、拖拽、抛掷、挤压各有循环，静止时没有常驻 rAF；视频解码照常进行。
- **alpha 修正滤镜默认关闭。** `shared/constants.ts` 第 72 行，注释写明开启会掉帧。

### 4.2 z-pet WebView 覆盖层（`dev`）

- **光标轮询。** 覆盖层每 25ms 调用一次宿主取光标位置并做 alpha 命中（`src/pet-app.ts` 第 1345 行），配合 500ms 租约续期、宿主 1500ms 到期恢复穿透和 100ms 看门狗（`src-tauri/src/platform/windowing.rs`）。宿主进程的中断与 CPU 推断主要来自这条链路（见第 7 节）。
- **静息动画。** 覆盖层强制使用 rAF，目标 60fps（`src/pet-app/idle-renderer-selection.ts`）；试验包日志显示每秒约 55 次回调、约 36 次样式写入。
- **解码分辨率。** 立绘按 1529×2048 原分辨率解码，显示时在合成期缩放。
- **常驻进程。** 宿主与 WebKit 的 WebContent、GPU、Networking；私有 Node 与 Pi worker 按需启动、回合结束即退出（`src-tauri/src/commands/ai/pi_transport.rs`）。

### 4.3 NSH 原型

- **动画。** 呼吸与翻牌由 NSH 引擎自带的 60Hz ticker 驱动，进程侧约 12.6 ms/s、每秒约 60 次中断（ZP-2026-0215 的归因）。
- **命中。** 60Hz NSTimer 轮询（`src-tauri/src/platform/nsh_pet_surface.rs` 第 60 行，`HIT_INTERVAL_SECONDS = 1.0 / 60.0`），约 5 到 7 ms/s、每秒 6 到 10 次中断。
- **静止与隐藏。** 关闭动画与命中轮询后 0.12 ms/s；隐藏后 0.04 ms/s。
- **内存。** 约 97 MB，报告只记为「宿主与 NSH 运行时的基线」，构成没有拆分。
- **motion token 未原生渲染。** 原型手写了呼吸、翻牌和摸头；现有 8 个动作模板里 `peek-hide-reveal` 用 clip-path、`soft-opacity-breath` 用 filter，不是单纯的 transform 与 opacity（`src/styles/motion-keyframes.css`）。

## 5. 架构对照

| 轴 | z-pet | dsh-pet |
| --- | --- | --- |
| 行为模型 | 套组清单里的动作组、素材池、路由与动作模板，带校验和版本（[动作组契约](../../architecture/runtime/pet-action-group-contract.done.md)、[编辑模型](../../product/桌宠编辑模型.md)） | 代码里写死的类别加片段名；配置须手写完整 |
| 自定义边界 | 情境与 8 个动作模板由产品定义；除静息组外的动作组可重写、删改、重配（[作者自由度](../../architecture/runtime/pet-action-authoring-freedom.done.md)） | 片段、权重、位置、开关可配；行为类别在代码里 |
| 渲染器 | 运行时不感知由谁渲染（[Pet Runtime](../../architecture/runtime/pet-runtime.done.md)）；NSH 与 DComp 原型已跑通空闲路径 | 播放状态机绑定 `<video>` 元素；社区的原生版本是另行重写 |
| 包与分发 | `.zpet` 单文件，带版本与校验 | 目录约定 |
| 生物感模拟 | 无物理、无睡眠状态机、无自主走位、单宠 | 抛掷反弹互撞、睡眠梦话、自主走位、多宠，且位于与 DOM 无关的共享核 |
| 对外接口 | 无；`ops/pet-control.mjs` 只能管理套组 | HTTP 与 Cordis 双通道 |
| 常驻定时器 | 覆盖层 25ms 光标轮询 IPC | 每窗 60ms 光标轮询、每秒长轮询 |

两家的「可自定义」都是在词汇表之内：z-pet 的词汇表是产品定义的情境加 8 个动作模板，dsh-pet 的词汇表是代码定义的动画类别。差别在于 z-pet 把词汇表做成了可校验、可版本化的数据格式，并配了编辑工具。

## 6. 对 z-pet 的含义（调查建议，非决策）

以下均未验证、未实施。

**NSH 路径上可见的优化**，按预期收益排序：

1. **把常驻的呼吸交给系统合成器。** 现在动画本身占约 12.6 ms/s 和每秒约 60 次中断。若改由 Core Animation 驱动，进程侧有望接近静止臂的 0.12 ms/s；这不会减少 WindowServer 那一份。需要绕过或修改 NSH 的动画层。
2. **命中改为事件驱动。** NSH 模式已有 NSEvent monitor，可改为鼠标移动时才判定；全局 monitor 的延迟与权限条件未验证。
3. **按用户在场程度定动画帧率。** WindowServer 的份额随帧率走，这是整机口径最大的杠杆。长时间无操作降到 30Hz、离开后冻结，只有静态图架构能无缝冻结；30Hz 的观感需要另测，ZP-2026-0213 里 rAF30 被评为可见跳跃。
4. **按显示尺寸解码并给缓存设上限。** 现在按原分辨率解码，命中用的 alpha 栅格缓存没有淘汰。
5. **工具窗用完销毁。** 聊天开过一次后隐藏的 WebContent 仍占约 20 ms/s 和内存（ZP-2026-0215）。
6. **Windows 单独评估。** NSH 在 Windows 上的动画走 Direct2D 重绘，官方测试里三个动画循环在 144 Hz 下占单核 20 到 41%（[NSH 技术路线调研](./nsh-z-pet-architecture-research-2026-12-09.md)）；现有 DComp 原型仍是 16.7ms 的进程内定时器。ZP-2026-0215 对 Windows 只有源码评估。

**当前默认路径上可以先做的事**：把光标命中挪到宿主侧，直接对应宿主进程的 40 到 64 ms/s 和每秒约 162 次中断；定位两轮之间 137 与 235 ms/s 的差异来源。

**架构层面的观察**：

- 「行为是数据、动作是 transform 与 opacity 级别的小词汇表」是原生宿主能画出来的前提，dsh-pet 的视频模型做不到这一点。
- 物理与睡眠这类逻辑在 dsh-pet 里与渲染无关，可以作为新的行为意图放进 z-pet 的运行时，在 NSH 上同样适用。
- NSH 会让行为模型出现 TypeScript 与 Rust 两份实现，[ZP-2026-0214](../../tasks/deferred/ZP-2026-0214-nsh-pet-runtime-roadmap.md) 的 P2 计划用同事件、同随机种子的重放做对齐，这是现在单实现架构没有的维护成本。

## 7. 局限与缺测

- 单机、单显示器、单日，每臂两轮各 40 秒；没有用 `caffeinate`，没有指针排除校验。
- NSH 当日没有重测，第 2 节与第 3 节不能直接相减；ZP-2026-0213 用的是外接 120 Hz 显示器，ZP-2026-0215 在 M6 上。
- 整机口径作废；相对 dsh-pet 的 WindowServer 份额没有数据。
- 能耗没有结论：能耗代理在两组之间不可比。
- dsh-pet 的数字来自 macOS（保留硬件加速），Windows 上它关闭硬件加速，应当另测。
- 三个臂的可见动态程度不同；z-pet 覆盖层两轮差异的原因未定位；CrossPet 第二轮采样末段有人操作。
- z-pet 覆盖层的常驻定时器、解码分辨率与 NSH 归因为子调查核对，未逐条运行验证。
- 下一次对照需要补的：同场配对的 NSH 试验包、`caffeinate` 保持唤醒、指针移出、WindowServer 增量，以及 Windows x64 上三者的同口径读数。
