# CrossPet 图片桌宠运行时与装配架构调查

调查日期：2026-12-07。源码基线：`lokicorvus/crosspet` `2b390b0eafc29553b075cba66bf3b3646f91d01e`，提交时间 `2026-12-07T01:52:25+08:00`，版本 `1.4.2`。调查范围是图片桌宠运行时、图片装配、空闲调度、事件输入和多宠窗口；没有安装或运行竞品。本报告记录源码事实与项目自述，不形成产品或架构决策。

## 结论摘要

- CrossPet 的基础角色确实采用“姿态名对应单帧图片”的装配模型。角色目录包含 `character.json` 和以姿态命名的 PNG/WebP，`idle` 是普通角色的准入条件，缺图沿显式 fallback 链寻找替代姿态，最后落到 idle/default。多张同姿态图片可按停留时间轮换，另有单独的眨眼图片。
- 运行时不是静止图播放器。每个 pet 页面持续运行随机眨眼 timeout、每两秒一次的图片兜底/帧轮换检查和若干产品逻辑 interval。待机人物由 CSS infinite animation 驱动，背景光晕也持续循环。省电逻辑重点管理外围 SVG 特效的时钟，空闲后可停止 SVG 特效刷新，窗口隐藏时冻结 CSS 动画并停止特效驱动。
- 每个宠物窗口使用单独的网页实例。Windows 原生宿主通过普通 WinForms 窗口、WebView2 子控件和 DWM 直接合成，源码注释称这取代了旧 WPF/WebView2 截图合成路径。macOS 使用透明 `NSPanel` + `WKWebView`。Linux 使用 GTK/WebKit。多宠时会新开页面/窗口，Windows 共用同一 `CoreWebView2Environment`，Linux 共用 `WebContext`，图片和运行状态投影按角色分配。
- 图片装配刻意偏向作者友好：角色就是目录，不要求动作模板、路由配置或安装包。作者可用一张 idle 图起步，新增姿态只需按约定命名图片，可用 `reactTo` 让同一套角色图响应多个 AI。其代价是状态语义、动作节奏、回退规则和窗口运行行为集中在宿主的代码里，角色格式本身缺少版本化兼容契约。
- 最有参考价值的结构是显式 idle fallback、按场景过滤预加载范围、图像双缓冲交叉淡入、视觉不可见时集中暂停，以及用同一事件流程做姿态/场景试演。源码同时显示主要性能预算不只由“图片还是序列帧”决定，持续 CSS 动画、特效 SVG、定时器、网页实例数和窗口合成路径都参与了运行时成本。当前没有同机对照数据，无法据此断言 CrossPet 的整机 CPU、GPU、能耗或内存优于 z-pet。

## 取证方法与证据等级

用浅克隆读取上述 commit 的 README、架构说明、角色创作说明，以及 macOS、Windows、Linux 宿主和桌宠页面。行号以该 commit 的文件为准。源码与文档是实现机制证据。README 与源码注释中出现的耗电数值属于项目维护者自述，本轮未重测，未获得统一测量方案、空闲负载矩阵或对照机信息。

主要入口：

- 桌面页面和动画调度：[页面源码](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html)
- macOS 宿主角色装配：[角色装配](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/mac/App%2BCharacters.swift)、[应用入口](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/mac/App.swift)
- Windows 宿主窗口与角色装配：[窗口宿主](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/windows/src/DirectHost.cs)、[角色装配](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/windows/src/Store.cs)
- Linux 角色装配：[应用入口](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/linux/app.py)、[窗口实现](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/linux/window.py)
- 角色创作契约：[创作说明](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/docs/%E8%87%AA%E5%AE%9A%E4%B9%89%E8%A7%92%E8%89%B2.md)
- 架构说明：[架构说明](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/docs/%E6%9E%B6%E6%9E%84.md)

## 角色格式与装配

### 文件约定

[创作说明](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/docs/%E8%87%AA%E5%AE%9A%E4%B9%89%E8%A7%92%E8%89%B2.md)所述的普通角色最小形态是一目录中的 `character.json` 和 `idle.webp`。其他姿态按文件名命名，例如 `thinking.webp`。`idle-2.webp`、`thinking-2.webp` 表示同一姿态的变体，`idle-blink.webp` 是覆盖在 idle 上的眨眼帧。展示用途的 `portrait.webp`、`portrait-card.webp`、`avatar.webp` 不参与桌宠姿态。运行时实际接受 PNG 与 WebP，处理角色目录的宿主扫描文件并构造传给页面的 `poses` 映射。

macOS 的 `loadCharacters()` / 局部 `sprites(_:)` 在文件名去扩展名后按 `-` 分组，将 `idle-blink` 单独提取，并把 `portrait`、`portrait-card`、`avatar` 排除在姿态映射之外。[源码](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/mac/App%2BCharacters.swift#L22-L48) Windows 的 `Store.Sprites()` 和 Linux 的 `load_characters()` 采用相似映射逻辑。[Windows](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/windows/src/Store.cs#L128-L153) · [Linux](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/linux/app.py#L673-L690)

`character.json` 的创作文档字段包括 `name`、`accent`、`apps`、`reactTo`、`greeting`、`lines`、`idleActions`、`pokePose`、`correctedPose`、`longThink`、`fx` 等。角色目录名承担 ID。它没有 manifest 版本号或 schema version，来源文档提供字段定义和示例，但宿主主要按 JSON 字典读取字段并在运行时筛选。格式简洁，改文件后可重载，适合快速创作；兼容演进的显式门槛和未知字段策略在本次核对的核心代码中未见。[创作说明](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/docs/%E8%87%AA%E5%AE%9A%E4%B9%89%E8%A7%92%E8%89%B2.md#characterjson)

### fallback 与动作语义

宿主只要求普通角色至少有 `idle` 或兼容用 `default`，彩蛋角色要求 `pop`。页面 `framesFor(p)` 最多沿 `POSE_FALLBACK` 走四层，找不到后取 `idle` 或 `default`。例如 `compact → writing`、`asking → listening`，`edge_left → idle`。因此作者无需为每个状态准备专属图片，且退路在代码中可追踪。未解析到基础图片的普通角色会从 manifest 中过滤，而不是运行时渲染空角色。[页面状态与 fallback](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L272-L340) · [macOS manifest 准入](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/mac/App%2BCharacters.swift#L81-L94)

`setPose(p, instant)` 将状态转为姿态图片、motion CSS class、光晕颜色和 SVG 特效。图像用于状态的静态完整画面，连续运动由全局 `MOTION` 状态到 CSS class 的映射承担。每个状态图本身没有动作时间、优先级、播放 once/loop 选择或 route 配置。此模型很容易作者理解，视觉表现与语义映射主要由应用版本决定。

### 图片加载、缓冲与预热

页面 `showImage(url, instant)` 使用 `#a` / `#b` 两个图片节点交叉淡入。普通切图先在备用节点加载，`onload` 成功且角色/url 未过期时再交换 active/spare，避免空白和过时回调覆盖新图。角色切换时可以 instant 直接赋值。`init(m)` 预创建 `Image` 对象对角色图片做预加载，源码注释说明这解决初始切换等待；额外 companion 页面只预热它自己的角色，以免每个额外窗口重复加载全角色数百张图片。源码没有显示一个显式的 LRU 或 decoded bitmap cache，主要依赖浏览器图片加载/资源缓存和页面内预加载。[交叉淡入](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L343-L376) · [预加载范围](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L893-L902)

该预热策略把延迟成本转为启动/切换前的图片读取和解码工作。主窗口的角色数、图片数增大时，批量 `new Image()` 可能延长初始资源准备并增加浏览器缓存占用；源码没有在这次调查中给出上限或基准。companion 限定为自己的角色预热，是对多窗口放大问题的直接优化。

## 空闲运行与视觉调度

### 页面仍然有常驻工作

基础 idle motion 是 `.m-bob` CSS infinite animation，休眠态是 `.m-slow` infinite animation；`#aura` 也有 `pulse 3s ... infinite`。`setPose()` 对每次姿态设置 motion class。换言之，待机图片是静态图资源，但默认画面并不静态。[CSS 动画](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L40-L45) · [motion class](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L169-L191) · [姿态应用](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L393-L405)

即使特效暂停，`index.html` 仍有 2 秒 interval 检查当前图片状态、尝试修复“没有图在显示”的情况，并在同一姿态拥有多图且停留超过 8 秒时轮换图片；还有一个递归随机 timeout 检查眨眼条件。页面还有每分钟彩蛋检查、伴宠状态每 5 秒重算、迷你帮手每分钟重算等逻辑。它们中的许多只在条件满足时改变 DOM，但 timer callback 仍存在。[图片兜底/轮换](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L369-L376) · [伴宠重算](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L1917-L1977) · [眨眼检查](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L2746-L2765)

### 省电策略有明确作用域

`applyFxRate()` 管理外围 `#fx svg` 和 `#cards svg` 的 SMIL 动画时钟。普通可见状态目标 60 FPS，省电模式 30 FPS。`noteRest()` 在 `idle`、`tired`、`sleeping` 持续一段时间后将外围效果淡出并将其帧率设为 0；睡眠姿态的 zZz 特效保留 5 FPS。窗口不可见时特效帧率设为 0，并以 CSS `animation-play-state: paused` 冻结全页面动画。该策略可以减少特效 SVG 和不可见页面的活动，应用可见且处于 idle 时并不暂停人物 bob、光晕 pulse 或所有 timer。[特效帧率与暂停](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L1320-L1390)

宿主会把遮挡、屏幕休眠、锁屏等信号转换为 `setPageHidden`。macOS 使用 `NSWindow.didChangeOcclusionStateNotification` 和工作区睡眠/会话通知，Windows 监听锁屏事件并更新页面，Linux 也有 visibility/page-hidden 状态桥接。这种职责划分把 OS 可见性检测交给壳层，把动画暂停机制留在共享网页。[macOS 隐藏状态](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/mac/App.swift#L228-L242) · [Windows 锁屏处理](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/windows/src/Pet.cs#L115-L129) · [隐藏后应用帧率](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L1383-L1389)

项目自述称人物 CSS 变换“几乎不花钱”，而 M 系列 Mac 上 SVG 特效时钟对耗电影响显著。README 称 idle 超过 30 秒后特效停止时约占 1% CPU，省电模式把特效目标改为 30 FPS 并在 idle 10 秒后停下；较早源码注释写省电模式 30 FPS，macOS `App+Dock.swift` 和 Windows `Pet.Dock.cs` 注释则写 15 FPS / 10 秒。当前页面代码实际 `setPowerSave()` 传入后设置为 30 FPS / 10 秒。说明至少注释与运行实现存在跨版本或文案口径差异，应以本次固定 commit 的可执行代码为准。上述数值均为项目自述，调查未复测。[README 性能表述](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/README.md#L234-L239) · [macOS 省电说明](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/mac/App%2BDock.swift#L33-L40) · [运行实现](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L1343-L1376)

## 宿主窗口与多宠实例

- **Windows**：`DirectHost` 是 WinForms 无边框窗口，内含透明背景 WebView2 子控件。它使用 `WS_EX_NOREDIRECTIONBITMAP`、layered/pass-through/non-activate 样式，源码注释说明由系统 DWM 直接合成，之前 WPF composition control 会有截图通道初始化卡顿。构造时以 30ms timer 更新 pass-through。额外 companion 也会创建独立窗口与 WebView2，但使用主程序的 CoreWebView2Environment。窗口样式解决的是合成与输入交互问题，不等于低功耗结论。[DirectHost](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/windows/src/DirectHost.cs#L12-L78) · [Companion](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/windows/src/Companion.cs#L13-L61)
- **macOS**：主窗口为透明无边框 `NSPanel`，承载透明背景 `WKWebView`，通过遮挡状态通知控制 `setPageHidden`。macOS 的角色事件由宿主 300ms 轮询状态文件，再把更新交给共享页面。主线程另外有 50ms click-through 更新循环。[主窗口创建与轮询](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/mac/App.swift#L175-L242) · [状态轮询](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/mac/App%2BState.swift#L10-L105)
- **Linux**：`PetSurface` 封装透明 GTK 窗口和 WebKit2 WebView，设置 keep-above、透明背景和 click-through/WM 适配；Linux 为社区维护路线。主页面与 companion 页面均复用 WebContext。[窗口/WebView](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/linux/window.py#L80-L118) · [Companion](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/linux/companion.py#L18-L95)

单宠轻量场景不应将其多窗口能力当作无成本能力。每只 companion 都增加窗口和页面执行上下文，即使 Windows/Linux 复用浏览器环境，也会加载桌宠页面脚本。CrossPet 的 companion init 会限制角色图片预热，但页面中的部分常驻 interval 仍会被每个 pet 页创建。源码未提供多宠逐只 CPU/GPU/内存曲线。

## 事件输入与状态路由

核心事件路线以“外部工具状态文件 → 原生宿主轮询 → 共享网页状态映射”为主。macOS `pollStates()` 检查角色 `state`、`quota`、`sessions` 等 JSON 文件修改时间，有变更才读取内容，丢弃超龄状态后调用 `applyCharState()` / `setSessions()`。Windows 的 `Poll` 同样按修改戳检测状态文件。网页将工具事件映射到 pose，再通过 fallback 找素材。自有事件来源可扩展，桌宠页面不需要直接读取每个 AI 工具的协议和配置。[macOS 状态轮询](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/mac/App%2BState.swift#L10-L82) · [共享网页入口与状态接口](https://github.com/lokicorvus/crosspet/blob/2b390b0eafc29553b075cba66bf3b3646f91d01e/app/web/index.html#L260-L310)

`character.json.reactTo` 允许一个角色响应其他 AI 的姿态/会话/额度事件；没有画对应姿态仍会 fallback。这是“事件源/当前角色/姿态图资源”相对解耦的轻量办法。产品代价是当前状态词汇和视觉映射是宿主共享代码的约定，作者不能仅凭一个角色包定义独立的完整行为图。

## 优势、代价与对 z-pet 的参考问题

### 可取之处

1. **让低门槛素材包有可靠底线**：只有 idle 也能启动，缺少姿态有显式 fallback，目录扫描按文件名装配，创作者无需先学动作编辑器。这可作为 z-pet 作者体验观察点，同时保留 z-pet 更丰富动作组的能力。
2. **区分静态画面资源和连续动效**：整帧图承担角色形象，少量全局 CSS motion class 提供呼吸/摇摆，SVG layer 提供动作情境特效。资源按语义状态组织，运行表现仍能独立调度。可借鉴的是分层和逐层预算，而不是照搬目前无限循环的实现。
3. **把不可见暂停做成跨平台共同页面接口**：宿主负责判断遮挡/锁屏，统一调用网页 `setPageHidden`。这是可复用的生命周期桥接模式，且比让页面自行猜测窗口是否可见更准确。
4. **对图像切换和多宠预热做了实用处理**：双节点加载完成后交叉切换，避免空白/旧异步回调；额外窗口只预热自身角色，减少重复全库预热。
5. **事件演练直接复用生产路线**：开发者控制台把测试姿态和场景注入与真实桌宠相同的状态接口，有利于发现姿态素材缺失和路由错误。这个架构方法与桌宠运行时优化无关，但有助于验证调度改动。

### 成本与风险

- **空闲时仍有运动和唤醒源**：人物、光晕无限 CSS 动画继续存在，若按“低功耗”目标看，外围特效的省电不足以证明主绘制成本已休眠。高频视觉元素从 SVG 迁到 CSS 可能节省一个瓶颈，也可能留下动画合成/刷新常驻，需要按平台实测。
- **批量预热成本与首次响应延迟之间有取舍**：主窗口预热全角色所有姿态，可降低后续角色切换闪烁/延迟，代价是初始读取解码和缓存范围随素材库扩大。companion 限定预热范围是边界清晰的优化，但不解决主窗口冷启动规模问题。
- **角色 schema 简单但行为能力集中在应用版本**：命名约定减少包结构复杂度，fallback 和每种姿态的运动方式依赖应用内表。新增状态要同时更新路由、姿态兜底、动作 class、作者文档和场景试演，遗漏容易使角色表现变得通用或退回 idle。
- **每只宠物是一个活动页面**：自然适合每个 AI 各有一只角色，但会线性放大部分页面定时逻辑和 WebView 页面开销。多宠是产品功能，不能当作单宠能耗证据。
- **平台外壳分叉**：Windows direct composition、macOS WKWebView、Linux GTK/WebKit，各自处理窗口、隐藏和点击。统一前端动画逻辑减少重复，但壳层差异意味着性能与可见性边界必须分别测量。

### 供后续架构讨论使用的验证问题

- 单帧图片 + CSS motion 与纯静态图片、现有 z-pet idle driver 的可见桌面/被遮挡/锁屏 CPU 时间、GPU active、wakeups、内存差异分别是多少？
- SVG 特效、光晕和人物 motion 分层停用时，各层的边际成本是什么？省电的受益者是 browser process、宿主进程、系统合成器还是整机功耗？
- 按需图片解码、当前角色预热、全库预热，在小型/大型角色库下的首次启动、换宠延迟和 resident memory 怎么变化？
- 当多个状态事件快速到达、角色切换或套组更新时，异步图片 decode、旧回调、动作中断与闲置动画接管能否保证一致？CrossPet 的 generation guard 和双图缓冲可作为检查样本。
- 单 WebView 多角色舞台与每宠独立 WebView 的成本和故障隔离如何比较？多实例下要分别测窗口数、页面数、渲染进程、WebContent/GPU 进程、事件轮询和总能耗。

当前资料足以说明 CrossPet 的结构取舍，不能推断其总资源占用胜过或低于 z-pet。要把方向性判断升级为架构选择，需要固定单机、同一素材、同窗口尺寸、同可见性与时长，对各驱动层做独立开关和进程归属采样。
