# VPet 原生图片桌宠运行时架构调查

调查日期：2026-12-07。核对基线：`LorisYounger/VPet` `main`，commit [`74f9e672a81d19681110ecde0645661e968483e6`](https://github.com/LorisYounger/VPet/commit/74f9e672a81d19681110ecde0645661e968483e6)，提交时间为 2026-12-07 07:20:14 UTC。调查范围是 Windows WPF 宿主的透明窗口、PNG 帧动画执行、缓存和角色 / MOD 素材装配。结论来自固定版本源码与 README，不包含竞品安装、运行或性能采样；本文是技术证据，不构成 z-pet 产品或架构决定。

## 结论摘要

- VPet 没有用 WPF `Storyboard` 或单一的连续渲染时钟播放 PNG 动画。`PNGAnimation.Animation.Run` 在线程池任务中逐帧取出图片，在帧间 `Thread.Sleep(frame.Time)`，只在帧切换时同步派发 `Image.Source` 更新。这使运行节奏直接来自素材帧时长，空闲行为由另一个 15 秒定时器偶尔选择，而不是持续轮询动画状态。
- 它将逐帧 PNG 文件预处理成一张磁盘 spritesheet，再按需创建并缓存各帧 `CroppedBitmap`。帧像素缓存可在两分钟未使用后释放，清理器每 30 秒检查一次；源文件转 spritesheet 的解码会并行处理其余帧，并使用总进程内存阈值延迟启动加载。
- Windows 窗口路径刻意避开 WPF `AllowsTransparency=true`，通过 `HwndSource` 消息钩子保留 `WS_EX_LAYERED`。透明点击穿透另通过 `WS_EX_TRANSPARENT` 切换。该做法绑定 Windows、WPF 内部样式行为与 Win32 消息，不是可直接移植到 Tauri / WebView 的通用渲染技巧。Linux 启动参数则切回 WPF 内建透明窗口。
- 角色动画以目录、文件名和可选 `info.lps` 描述共同组织。目录可自动装配成单图或序列动画，也可显式指定 `pnganimation`、`apnganimation`、`picture`、`foodanimation` 等转换器。MOD 可追加角色素材与配置，也可加载代码插件，扩展性明显高于单纯的图片包，但格式与装配约定更依赖 VPet 宿主。
- 对 z-pet 最值得研究的是“帧变更才提交 UI 更新”、帧元数据驱动时序、延迟帧解码与空闲图像缓存回收。VPet 的整张长 spritesheet 预处理、线程池阻塞等待、WPF 双层 Image 交接和 Win32 窗口钩子都有各自平台和内容模型前提，不能只抽出低功耗结论照搬。
- 源码结构可以支持“没有常驻逐帧动画调度”的判断，但不能证明实际 CPU、GPU、唤醒次数或电量优于其他实现。当前活动动画依旧会逐帧执行线程唤醒和 UI 更新，且活动层的循环图片没有固定 FPS 上限。

## 方法与取证范围

直接查看固定 commit 的 `PNGAnimation.cs`、`GraphCore.cs`、`MainLogic.cs`、`MainDisplay.cs`、`PetLoader.cs`、`GraphInfo.cs`、`Picture.cs`、`MainWindow.xaml`、`MainWindow.xaml.cs`、`CoreMOD.cs`、`IModInfo.cs`、项目文件和 README。用 GitHub refs 核实 `main` 当时指向的 commit，用 GitHub commit API 核实提交时间。没有克隆到仓库内，没有构建或运行 VPet，也没有将六月旧调查中的性能结论当作本次实测。

证据层级如下：代码路径和配置字段是源码事实；源码注释与 README 中的意图按项目自述引用；资源占用、动画观感、调度准确度和跨版本兼容性均未由本调查实测。源文件链接固定到上述 commit，便于后续复核。

## 运行时组成

```text
MainLogic.EventTimer (默认 15 秒)
  └─ 选择 move / idle / sleep / 互动行为
       └─ MainDisplay.Display(...) 选择图形对象
            └─ PNGAnimation.Run(...)
                 ├─ 线程池任务逐帧循环
                 ├─ Dispatcher.Invoke 更新 Image.Source
                 └─ Thread.Sleep(该帧素材时长)

PetLoader / info.lps / MOD 目录
  └─ GraphCore.GraphsList 按动画名、动作阶段、状态索引图形
       └─ Picture / PNGAnimation / APNGAnimation / FoodAnimation
```

`GraphCore` 管理图形资源注册、查询及缓存清理；`MainLogic` 决定何时选行为；`MainDisplay` 交接当前和上一张显示层；`PNGAnimation` 负责序列图读取、帧级执行和缓存。这个拆分令行为选择与素材播放分开，但对象关系仍依附 WPF `Dispatcher`、`Decorator`、`Image` 等 UI 类型。

## PNG 帧动画执行与空闲调度

### 活动动画按帧等待

`PNGAnimation.LoadGraph` 对目录执行 `GetFiles("*.png")`。没有帧时跳过，只有一帧时转交 `Picture.LoadGraph`，多帧才构造 `PNGAnimation`。构造函数异步启动 `startup` 预处理。`Animation.Run` 逐帧取得 `GetFrameSource`，通过 `Dispatcher.Invoke` 将当前裁剪帧设置到 `Image.Source`，再按素材文件名最后一个下划线后的整数毫秒值休眠。循环动画回到第 0 帧，非循环动画结束，除非控制器发出 continue。[PNGAnimation.LoadGraph 与 startup](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/PNGAnimation.cs#L88-L123) · [Animation.Run](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/PNGAnimation.cs#L282-L317)

这不是按显示器刷新率采样的动画时钟。调度精度依赖线程睡眠、Dispatcher 排队和素材时长，源码没有对此做固定帧率或 vsync 校正。每个处于播放状态的动画任务会在每帧等待期间占用一个线程池线程，UI 更新也逐帧同步调用。源代码因此支持“不会为了静止角色持续按屏幕刷新率回调”的描述，但不等同于零后台开销，也不能推导出实际帧间隔或省电比例。

静态 `Picture.Run` 同样通过 `Task.Run` 执行控制循环并以 `Thread.Sleep(Length)` 等待。其帧源是单个 `BitmapImage`，默认长度 1000ms。图片的 `length` 或文件名后缀可覆盖长度，动画目录帧则从每张 PNG 文件名后缀解析时间。[Picture.LoadGraph 与 Picture.Run](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/Picture.cs#L35-L71) · [Picture.Run 控制循环](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/Picture.cs#L120-L176)

### 随机行为由低频逻辑定时器触发

`MainLogic.EventTimer` 构造默认周期为 15,000ms、自动重复且初始启用；`Main.xaml.cs` 的 `Load_3_BindingTimer` 将其 `Elapsed` 事件绑定到 `EventTimer_Elapsed`。该方法执行时间和 UI handler，并在 `IsIdel` 时按随机数选择移动、待机、睡眠或注册的随机互动。`SetLogicInterval` 可以改周期；这属于角色行为选择节奏，不会暂停或降低一个已播放动画自身的逐帧节奏。[EventTimer 与行为计算](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Display/MainLogic.cs#L29-L39) · [空闲状态与行为选择](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Display/MainLogic.cs#L499-L570) · [Timer 事件绑定](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Display/Main.xaml.cs#L71-L76) · [SetLogicInterval](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Display/MainLogic.cs#L628-L634)

因此，纯待机体验可能由一次短序列动画结束后转入单帧/基础图像，等待下一次行为事件。源码暴露的是行为随机策略和图形播放器的组合，并非一个连续运行的“呼吸 idle”。本轮没有逐条追踪默认素材配置来认定每个默认状态的实际帧组和循环标记。

### 图形选择与显示交接

`GraphCore.AddGraph` 按图形名字、`AnimatType`（Start / Loop / End / Single）索引图形对象，并按 `GraphType` 记录可选名称。`FindGraph` 优先取当前健康状态的图形，缺少时尝试相邻状态，再退到非生病状态的候选项。`MainDisplay.Display(IGraph)` 记录当前 `GraphInfo`，在两个 `PetGrid` 交替显示，并停止上一层图形；再次显示同一 PNG 动画时会先准备首帧再隐藏另一层，减少图像闪烁。[GraphCore.AddGraph 与 FindGraph](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/GraphCore.cs#L83-L168) · [MainDisplay.Display 与 ShowExistingGraph](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Display/MainDisplay.cs#L539-L638)

两层 `Decorator` / `Image` 是面向 WPF 控件交接的实现策略，帮助先装载新帧再切换可见层。它增加了共享 UI 元素、父子关系、可见性和动画控制器的生命周期管理。z-pet 当前动作切换的核心对象与其 DOM stage 不同，借鉴点应放在“资源预热完再交接”的原则，而不是复制双 Image 层模型。

## 图片帧装配与缓存

### 文件序列转磁盘 spritesheet

多张 PNG 先在后台解码和合并为一张横向 spritesheet，结果写入 `GraphCore.CachePath`。单帧宽度受 `GraphCore.Resolution` 限制；总宽达到 60,000 像素时进一步缩小，以避免过长纹理。缓存键由 resolution、源路径字符串 hash 和帧数构成；现有缓存检查 PNG 签名及 IEND 尾块。`SpriteSheetBuildLocks` 用每个目标路径的 `SemaphoreSlim` 避免并发重复生成。生成过程中首帧读取用于尺寸探测后再次解码，其他帧用 `Parallel.For` 并行解码，再依次画到合并图上。[spritesheet 构建与缓存键](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/PNGAnimation.cs#L116-L204)

`startup` 在 `Function.MemoryUsage()` 高于 `MaxLoadMemory` 时每 100ms 延迟继续检查。Windows 主窗根据可用内存设置最大加载阈值为可用内存一半，并加上当前进程占用；x86 有 3000MB 上限，阈值最低 512MB。[内存阈值等待](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/PNGAnimation.cs#L111-L122) · [窗口设置 MaxLoadMemory](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Windows/MainWindow.xaml.cs#L59-L67)

这个设计把小文件序列规范化为一个连续图像，帧播放只需裁切共享源图。磁盘缓存能避免每次启动重复合图，不过源文件变更检测有限：从当前实现看，键不含源文件修改时间或内容摘要，缓存有效性检查只确认 PNG 结构签名及结束块。因此同路径同帧数素材更新时，存在继续命中旧图的可能，需结合外部缓存清理/路径变更方式进一步验证。并行解码会一次持有多帧 bitmap 后再绘制，内存阈值只在构建开始前等待，并不限制此次并行工作集的上界。

### 按需裁帧与闲置释放

`GetFrameSource` 首次使用时建立 `BitmapImage`，设为 `OnDemand` 与 `DelayCreation`，冻结后作为源；每一帧首次访问时创建 `CroppedBitmap` 并冻结，后续复用同一帧对象。`Touch` 记录最后使用时间。`GraphCore` 默认每 30 秒调用一次所有图形的 `CleanupIdleCache`，超过两分钟未用且未播放的图形将丢弃 `CachedFrames` 与 `SpriteSheetSource`；PNG 动画对象停止或释放时也会清理相应资源。[GetFrameSource 与 CleanupIdleCache](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/PNGAnimation.cs#L414-L471) · [GraphCore 缓存清理 timer](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/GraphCore.cs#L25-L60)

这是比“启动时将所有帧长期常驻内存”更有弹性的策略，但再次播放已回收动画会重新创建 bitmap 源与裁剪帧。`BitmapCacheOption.OnDemand` 和延迟创建有助于推迟解码，实际是否只解码当前裁片、底层解码会保留多少 sheet 像素由 WPF 图片解码实现决定，本报告没有运行时验证。

## 角色格式与扩展装配

### 目录约定与 `info.lps`

`PetLoader.Graph` 对每个角色素材根路径创建 `GraphCore`，再交给 `PetLoader.LoadGraph` 递归装配。目录存在 `info.lps` 时，文件逐条声明图形类型、相对路径与元数据，`IGraphConvert` 将图形类型映射至 PNG 序列、APNG、静态图片或多层食物动画加载器。没有 `info.lps` 且目录没有子目录时，加载器按文件数量自动推断单图或 PNG 帧序列；否则递归遍历子目录。[PetLoader.Graph 与转换器注册](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Handle/PetLoader.cs#L17-L69) · [PetLoader.LoadGraph](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Handle/PetLoader.cs#L71-L130)

`GraphInfo` 从显式字段或目录/文件名推导图形类型、动画动作阶段和健康状态。动画名用于跨开始、循环、结束阶段建立关联，图形类型决定主行为分类，状态决定素材变体。[GraphInfo 文件路径解析与枚举](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/GraphInfo.cs#L20-L147)

这种模式允许 MOD 增加资源、覆盖不同健康状态下的同名动作，并沿宿主行为语义参与随机选择。与此同时，素材命名和路径本身会承担隐式 schema。`PNGAnimation.LoadGraph` 使用 `DirectoryInfo.GetFiles("*.png")` 直接取得帧集合，没在此处显式排序；若素材顺序依赖序号，应由文件枚举行为、预整理或作者约定保证，源码入口本身没有表达排序规则。

### MOD 与代码插件

README 将 VPet 描述为支持 Steam 创意工坊的可 MOD 桌宠，能添加动画、物品、工作、说话文本、主题和代码插件。`CoreMOD` 处理 MOD 元数据和资源目录，并通过宠物 `.lps` 配置将新增素材路径合并进现有 `PetLoader`，或创建新角色。图像资源递归登记到 `ImageSources`，`.lps` 可增改图像设置和图集。插件目录则经扫描后由 `UnifiedPluginHost` 或 `MainPlugin` 加载。[README 的 MOD 扩展面](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/README.md#支持创意工坊) · [CoreMOD 资源加载](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Windows/Function/CoreMOD.cs#L63-L105) · [CoreMOD 宠物素材合并](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Windows/Function/CoreMOD.cs#L246-L279)

代码插件是可扩展性的重要来源，也意味着角色生态绑定 .NET / WPF 宿主 API、MOD 兼容性与代码插件生命周期。与只分发图片和动作声明的包格式相比，它允许扩展行为边界更大，代价是跨平台运行时复用与纯数据包校验更难统一。README 提到几乎可通过插件扩展任意功能，这属于项目的功能描述，不代表本轮对插件隔离、安全或兼容性的评估。

## 方案优势、代价与证据边界

| 方面 | 源码呈现的优势 | 结构代价或未验证处 |
| --- | --- | --- |
| 空闲更新 | 行为决策 timer 默认 15 秒；动画播放器只在动作执行期间逐帧工作 | `EventTimer` 仍周期唤醒；活动 loop 没有帧率上限且会在每帧同步更新 WPF 控件 |
| 图像解码 | spritesheet 磁盘缓存、按需裁片、帧对象复用、两分钟 idle eviction | 重新播放会重新创建回收对象；缓存键无内容版本；构建并行解码可能造成工作集峰值 |
| 时序表达 | 素材帧时长决定驻留，可表达不同帧时长，无持续轮询刷新率 | `Thread.Sleep` 不是精准计时器；素材不具备显式时长时由文件名契约承担；取消响应可能等到当前 sleep 结束 |
| 资源生态 | 目录自动推断降低单角色入门成本；显式 LPS 配置和 MOD 可组合变体、工作与多类内容 | 路径和命名约定构成隐式协议；图形对象与 WPF 控件生命周期紧耦合；旧素材兼容规则较多 |
| 透明窗口 | Windows 上绕过 WPF 内建透明路径，利用 Win32 分层窗口样式 | WPF 样式消息钩子和操作系统特定；Linux 走不同透明实现；未对视觉边缘、DPI、GPU 能耗作本次测试 |

这些是源码结构与控制流的比较，不是对实际性能优劣的结论。此前 2026-06-25 的竞品 GPU 策略历史报告也指出 VPet 路线有 WPF / Windows 特定性，但其当时数据快照早于本次固定版本。若将其用于下一轮架构裁决，应基于同一系统、同一角色尺寸、同一动画素材和同一 idle 场景重新采集 CPU 时间、进程唤醒、GPU residency、物理内存与首次加载开销。

## 对 z-pet 轻量化讨论的参考点

下列内容是待评估的设计参照，未形成采纳决定。

1. **用“何时需要改变像素”决定唤醒方式。** 可将纯静止状态建模为定时或事件驱动更新，将有动画状态切到按帧推进。对 z-pet 而言，讨论重点可放在基础呼吸、动作层和用户交互之间是否需要同一种驱动，以及动作结束后如何自然回落。
2. **把逻辑行为定时与渲染帧率拆开。** VPet 的 15 秒随机行为周期和帧动画间隔是两个独立时钟。z-pet 已有 scheduler、orchestrator、renderer 分层，竞品例子支持继续独立评估“行为何时选”与“画面何时更新”，而不是让一个定时器承担全部节奏。
3. **保留帧素材的时间语义。** 如果未来导入精灵序列，逐帧 duration 可以避免硬塞固定 FPS；需要一并定义顺序、终止、循环、暂停恢复和读取失败的包级契约。VPet 当前实现把部分这些规则留在路径/文件名与宿主控制器里，z-pet 的开放 `.zpet` 格式更适合显式声明。
4. **给解码缓存一个可观察的生命周期。** 以活动角色优先、最近访问时间回收非活动帧缓存，是可比较的资源策略。验证时需要同时看内存下降、重新播放首帧延迟、重复动作稳定性和应用切换/偏好更新是否正确失效缓存。
5. **将 WPF 的窗口技巧当作平台实验线索。** 它说明“框架透明选项”的合成代价值得单独测量，但 `WS_EX_LAYERED` 不是 Tauri 配置替换项。任何 z-pet Windows 原生透明路线都需要 Windows-only 原型和画质/命中测试，并继续满足当前主窗口及点击穿透契约。

## 局限

- 本报告未启动 VPet，无法验证默认动画的真实 idle 时长、线程数量、帧实际顺序、透明边缘质量、鼠标穿透行为、缓存释放后的内存变化或窗口切换效果。
- 没有覆盖 `APNGAnimation`、`FoodAnimation` 和具体默认/创意工坊内容的完整动画契约，也没有检查 MOD Maker 的制作 UI。
- 性能机制属于源码推断；VPet 社区内容规模、常驻角色实际素材量和机器状态均可能改变资源成本。
- 主分支在调查日仍有提交。引用固定 commit 便于复核，但后续源码演变会使当前描述失效。

## 主要源码与官方资料

- [固定源码 commit](https://github.com/LorisYounger/VPet/commit/74f9e672a81d19681110ecde0645661e968483e6)
- [README 与扩展说明](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/README.md)
- [PNGAnimation.cs](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/PNGAnimation.cs)
- [GraphCore.cs](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/GraphCore.cs)
- [MainLogic.cs](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Display/MainLogic.cs)
- [MainDisplay.cs](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Display/MainDisplay.cs)
- [PetLoader.cs](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Handle/PetLoader.cs)
- [GraphInfo.cs](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/GraphInfo.cs)
- [Picture.cs](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/Graph/Picture.cs)
- [MainWindow.xaml](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Windows/MainWindow.xaml)
- [MainWindow.xaml.cs](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Windows/MainWindow.xaml.cs)
- [CoreMOD.cs](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Windows/Function/CoreMOD.cs)
- [IModInfo.cs](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Windows.Interface/Mod/IModInfo.cs)
- [项目版本：Core 与 Windows 壳层](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Core/VPet-Simulator.Core.csproj) · [Windows 壳层项目](https://github.com/LorisYounger/VPet/blob/74f9e672a81d19681110ecde0645661e968483e6/VPet-Simulator.Windows/VPet-Simulator.Windows.csproj)

