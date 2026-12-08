# 轻量图片桌宠运行时竞品横向技术综合

核对日期：2026-12-07。本文汇总 CrossPet、NekoAI、Shijima-Qt、VPet 四份固定源码调查，供 [一只桌宠常驻时的架构开销讨论](./pet-lightweight-runtime-architecture-2026-12-07.md)继续评估。目的在于找出值得对照的实现与其结构代价，不构成 z-pet 的架构决策。源码调查均未运行竞品，也没有同机性能基准。本文中的“轻量”指实现中可观察的调度、绘制、资源装配和缓存机制，不代表测得的 CPU、GPU、内存或能耗优势。

## 对照范围

| 项目 | 固定源码基线 | 主要实现路线 | 深度报告 |
| --- | --- | --- | --- |
| CrossPet | `2b390b0eafc29553b075cba66bf3b3646f91d01e` | 多平台原生壳 + 每宠网页页面 + 单图姿态与 CSS/SVG motion | [源码研究](./crosspet-lightweight-pet-runtime-research-2026-12-07.md) |
| NekoAI | `c8d2a93cc799cbba77bcfef6522a1845ba0b0399` | Tauri + Canvas 2D + 逐帧 PNG + 状态机 | [源码研究](./nekoai-sprite-pet-runtime-research-2026-12-07.md) |
| Shijima-Qt | `57723f1d7a4ea4a32e5fbb90deb7febc0dd49f63` | Qt 原生 widget + Shimeji XML/PNG + 高频模拟 timer | [源码研究](./shijima-qt-sprite-runtime-research-2026-12-07.md) |
| VPet | `74f9e672a81d19681110ecde0645661e968483e6` | WPF + 行为 timer + 线程睡眠逐帧推进 + spritesheet/cache | [源码研究](./vpet-native-sprite-runtime-research-2026-12-07.md) |

同属“图片桌宠”并不意味着系统做相同工作。CrossPet 的姿态图很少承载帧动画，连续呼吸和光效由 CSS/SVG 完成。NekoAI 的动作帧是独立 PNG 列表，由 Canvas 在指定 FPS 绘制。Shijima-Qt 和 VPet 都把行为、帧资源、窗口位置接入成熟原生框架，但使用不同的时钟和资产生态。无法把它们简单排成某种语言或 UI 技术的性能名次。

## 运行时与帧提交对比

| 项目 | 行为/状态检查 | 动画帧驱动 | 稳定静止时源码可见的工作 | 主要代价 |
| --- | --- | --- | --- | --- |
| CrossPet | 多个页面 interval/timeout；状态文件由原生侧周期检查 | idle bob、sleep motion、光晕等 CSS infinite；外围 SVG 动效可降频/暂停 | 即便姿态不变，人物 CSS 与光晕仍可动；另有图片轮换检查、随机眨眼和产品状态定时器 | 窗口可见时“姿态图片是单帧”不能代表视觉静止；每宠网页实例可能复制页面计时任务 |
| NekoAI | 普通静止状态约每 50ms `step()`，指针约每 50ms 走一次 Tauri IPC；睡眠把指针查询放宽至 250ms | `setTimeout(1000 / fps)`；单文件动画绘制一次后不再安排下一帧；行走通过 rAF 保持位置平滑 | 画布可以不再刷新，但状态机、游标检查及低频宿主任务继续唤醒 | 渲染休眠和整套应用休眠是两件事；Linux 每帧可触发 alpha mask IPC |
| Shijima-Qt | 管理器 Qt timer 每 10ms 步进角色模拟 | 行为引擎返回新帧；帧名/绘制几何改变时才请求 QWidget 重绘 | 即使当前帧未变，定时模拟仍继续；单帧内容不会因此每次都重画 | 高频全局 tick 扫描所有桌宠，且首见 PNG 在使用路径同步解码 |
| VPet | 默认每 15 秒随机选择后续行为 | 活动动画线程循环读取帧，以帧时长 `Thread.Sleep` 后通过 Dispatcher 更新 Image | 若无活动动画，主要等待行为 timer；进入 loop 后则持续睡眠唤醒和逐帧 UI 更新 | timer、worker sleep、Dispatcher 多时钟交互；线程池任务取消及帧率不受 vsync 控制 |

### 横向观察

1. **“静态图片”是素材形态，“静止”是调度状态。** CrossPet 可以用单张姿态图持续做 CSS 动画；NekoAI 的单帧 idle 才停止绘制 timer；Shijima-Qt 仍运行行为逻辑而只在图片变化时重绘；VPet 可以长时间等待下一次行为后才启动帧播放。
2. **唤醒源与像素提交需要分开测量。** NekoAI 单帧 renderer 停表但游标/状态检查保留；Shijima-Qt 的绘制请求受变化约束但模拟每 10ms 运行；VPet 活动动画每帧唤醒，而待机行为 timer 只有 15 秒周期；CrossPet 暂停 SVG 后页面仍可有其他 timer 和 CSS 动画。
3. **把不可见生命周期接到宿主有明确价值。** CrossPet 通过各平台窗口遮挡、锁屏等信号通知页面冻结动画。其他项目的截图或源码表现并不能证明同等范围的遮挡暂停。
4. **每种时钟都需要与用户可感知能力匹配。** 高频移动可能需要平滑位置更新；低频表情变化可能不需要；系统闲置检测和 AI 事件订阅也不应复用绘制刷新周期。

## 图片装配、缓存与扩展性

| 项目 | 作者资产输入 | 动作语义在哪里 | 载入与缓存 | 维护/分发成本 |
| --- | --- | --- | --- | --- |
| CrossPet | 角色文件夹、`character.json`、姿态名 PNG/WebP；`idle` 是基础姿态 | 宿主姿态、motion class、fallback 表；角色可提供多状态台词与偏好 | 按角色预热 Image；切图用双 Image 交叉淡入；主要依赖 WebView image cache | 上手快、缺姿态可回退；角色格式没有版本 schema，行为词汇由应用版本控制 |
| NekoAI | `pet.json`、manifest、命名动画和逐帧 PNG | 宿主状态机选择动画；角色映射 AI/mood trigger | 模块级 `Map<string, HTMLImageElement>`；当前动画的帧先预加载，Canvas 逐帧画 | schema 易理解、可随应用打包；当前基线没有发现任意用户包安装与缓存淘汰路径 |
| Shijima-Qt | `.mascot` 目录、`behaviors.xml`、`actions.xml`、`img/*.png` | libshijima XML 行为/动作模板 | `AssetLoader` 按规范化路径缓存解码后的裁切图、镜像和 Linux mask；显式角色卸载清缓存 | 复用 Shimeji 行为生态；XML 解释、Qt widget 与跨平台窗口适配一并进入宿主维护面 |
| VPet | 文件/目录约定，可自动推断或由 `info.lps` 声明图类型与元数据，支持 MOD | `MainLogic` 选行为，`GraphCore` 选动作阶段/状态图形，资源 loader 将配置装配为图形对象 | PNG 序列可合并为磁盘 spritesheet；帧裁剪按需创建，闲置两分钟回收对象缓存 | 扩展类型多、MOD 可深度参与；LPS、路径和文件名也承担隐式协议，WPF API 参与插件边界 |

### 横向观察

- **低门槛通常来自宿主承接更多约定。** CrossPet/NekoAI 的文件命名和默认状态让单角色容易运行。Shimeji/VPet 的成熟行为和素材生态更灵活，但运行时必须理解其兼容规则、阶段和状态。
- **预加载和按需解码解决不同问题。** CrossPet/NekoAI 以预热和小帧对象换取切换即时性；VPet 以磁盘 sheet 和裁帧懒加载降低重复合图与常驻帧对象；Shijima-Qt 访问到才解码并让路径缓存跨宠共享。各策略在首次切换延迟、内存峰值和释放速度间做不同取舍。
- **缓存正确性属于资产合同的一部分。** VPet 的 spritesheet 缓存键和变更失效逻辑需要验证；内存淘汰会引入重新解码成本；浏览器图片缓存是否被释放则不能仅凭 JS `Image` 对象表推断。比较 z-pet 时应记录首屏资源查询、解码时点、alpha hit-test 数据和缓存失效范围。
- **可分享包与角色目录不是同一层级。** 前三种轻资产模型本身不能覆盖 z-pet 已有的套组版本、动作组编排、运行投影、升级交换和图库空间。减少空闲运行开销不要求先取消这些作者和分发能力。

## 对 z-pet 讨论稿的映射

| z-pet 现有问题 | 外部源码提供的参照 | 可执行的验证方向 |
| --- | --- | --- |
| 桌宠主窗口在无输入时仍查聊天轮次和管理队列 | CrossPet 将外部 AI 状态从网页分离，但使用状态文件轮询；NekoAI 有专门游标及行为轮询 | 统计空闲期每类 timer、Tauri invoke、文件查询与宿主命令数；试验事件唤醒、首次订阅快照和断线恢复 |
| 指针每 100ms 跨进程查全局位置、窗口位置、scale | NekoAI 固定频率调用原生游标；Shijima-Qt 统一更新环境 | 缓存窗口几何，先用指针位置筛掉远处输入，测量进入/离开透明边缘和穿透恢复；不要把竞品轮询当作目标频率 |
| idle 呼吸采用 rAF 申请、按 profile 限制样式写入 | NekoAI Canvas 按动画帧时钟、单帧停表；Shijima-Qt 只在帧/几何变化时请求重绘；CrossPet 显示 CSS 动画自身也需计量 | 同图同动幅比较 rAF、低频 timeout、CSS/Web Animations 和冻结静止态，记录 JS 回调、样式写入、CPU 时间、GPU active 与 wakeups |
| 启动按全部安装素材逐条解析路径、偏好快照会重建多个投影/缓存 | VPet 显示大型帧组可用磁盘合图和闲置缓存；CrossPet 说明预热范围影响窗口数量；NekoAI 的 manifest 限制角色索引 | 以活动套组首屏资源为基线，比较逐条 IPC、批量路径解析、按需加载和预热，分别改动作、素材、气泡偏好验证失效范围 |
| 透明命中缓存对高分辨率图像有内存与首次处理成本 | Shijima-Qt 预先裁切透明边界并缓存 Linux mask；NekoAI Linux 按帧建立 GTK mask | 在保证透明点击契约下测量 RGBA 读取、压缩 alpha mask 字节、首次提取耗时、缓存复用/销毁及平台命中精度 |
| 单桌宠 WebView 运行时四进程合计约 445 MiB footprint | 所有竞品报告都没有在相同设备、窗口、素材和后台条件下的可比数字 | 仅建立同机竞品参考组，固定角色视觉尺寸、屏幕、供电、系统前后台和自然运行状态，覆盖纯静态、idle、动作、隐藏及多宠；同时采 CPU time、物理 footprint、GPU residency、唤醒数和响应延迟 |

上述映射是后续实验问题。它们不意味着迁移到 Qt/WPF、改成序列帧、移除 WebView 或以固定参数替代 z-pet 现有 scheduler/orchestrator。

## 证据局限与后续材料

- 四个报告均固定到各自源码提交，描述的是代码机制和项目文档，不是运行态的资源占用结论。
- 本次没有统一操作系统、窗口大小、素材、动作、供电条件或进程统计口径。跨报告的语言/框架性能比较没有效力。
- CrossPet 部分省电比例来自 README/维护者自述且源码注释口径有差异，未复测。NekoAI 的状态 timer 和缓存事实来自源码，未运行应用。Shijima-Qt 已归档，其维护者报告 Qt 跨平台适配难以维护。VPet 的线程、图片解码和 WPF 行为还需要实机核对。
- 如需用竞品评估架构改动，实验应优先复用 z-pet 已有的 CPU time 和 process footprint 口径，增加 GPU active、timer/IPC 数及系统 wakeup 指标；每种实验只改变一个驱动、缓存或查询路径。

对照的 z-pet 当前材料为 [低功耗运行时架构讨论稿](./pet-lightweight-runtime-architecture-2026-12-07.md)、[桌宠运行时架构](../../architecture/runtime/pet-runtime.done.md)、[调度器](../../architecture/runtime/pet-scheduler-design.done.md)、[动作编排器](../../architecture/runtime/pet-orchestrator-design.done.md) 和 [图片资源管理器](../../architecture/assets/pet-image-manager-design.done.md)。
