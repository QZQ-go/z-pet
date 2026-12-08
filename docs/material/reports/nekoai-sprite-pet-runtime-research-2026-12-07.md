# NekoAI 图片桌宠运行时与素材装配调查

核对日期：2026-12-07。源码基线：[nucket/NekoAI `c8d2a93cc799cbba77bcfef6522a1845ba0b0399`](https://github.com/nucket/NekoAI/commit/c8d2a93cc799cbba77bcfef6522a1845ba0b0399)，提交时间 2026-11-12 19:59:51 UTC。调查方式为 GitHub 公开仓库浅克隆后阅读当前 HEAD 的源码、配置、schema、角色包和作者文档。未安装或运行 NekoAI，也未执行跨机性能采样。本文是技术证据与架构取舍分析，不构成 z-pet 的实现决策。

## 结论摘要

- NekoAI 的角色演出是**逐帧 PNG + Canvas 2D**。动画按自身 FPS 使用 `setTimeout` 推进；单帧循环动画画一次后不再安排帧回调。源码中的四个内置角色，其 idle 都是单张图、2 FPS、loop=true。
- 它把“桌宠什么时候需要运行”拆成了两条循环。渲染器在没有新帧时休眠，但指针位置仍每 50ms 经 Tauri IPC 查询一次；移动状态机也以 50ms 周期检查，只有移动窗口时才用 `requestAnimationFrame`。睡眠状态将指针查询放宽到 250ms，但状态机检查仍按 50ms 调度。因此单帧 idle 的绘制非常静止，整个运行时仍有常驻唤醒。
- 素材采用 `pet.json + sprites/逐帧 PNG`，定义动作帧列表、FPS、循环标志和事件触发映射。角色以编译时随应用分发的目录为主，清单同时驱动前端选择器与原生托盘菜单。相较完整的可安装套组，这条路径容易读懂、缺动画时容易降级，但没有独立包的导入、版本兼容、升级与用户作者工作区。
- 跨平台窗口处理不是一套透明窗策略。Windows/macOS 配透明无边框窗口；Linux 使用不透明洋红色底并根据 canvas alpha 生成 GTK 视觉和输入 shape。后者解决了该仓注释所述的 WebKitGTK 透明帧叠加问题，同时引入每个动画帧的像素扫描、JS→Rust 序列化和区域重建。
- 这份实现对 z-pet 最有参考价值的是**按需安排帧绘制**、**单帧静态动作真正停表**、以及把作者可读的动作数据与渲染器分离。其常驻指针轮询提示我们，降低渲染频率不能替代事件驱动的后台控制面。任何“更省电”的比较都需要同机、同平台、同场景采样，源码结构只能说明可能的唤醒来源。

## 1. 运行时结构

NekoAI 的 Tauri 主窗口默认是 32×32、无装饰、置顶、跳过任务栏、启动隐藏，应用 setup 将其移到屏幕右下方后显示。另有一个同样启动隐藏的 `house` 窗口。Windows/macOS 配置 `transparent: true`，Linux 配置覆盖为 `transparent: false`。[主窗口配置](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src-tauri/tauri.conf.json#L14-L46) · [Linux 窗口覆盖](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src-tauri/tauri.linux.conf.json#L4-L37) · [主窗口 setup](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src-tauri/src/lib.rs#L610-L629)

前端的 `PetRenderer` 负责图片解码后绘制，`usePetMovement` 维护位置与状态，`useIdleSequencer` 维护到达光标后的梳理/休息序列，`resolveAnimation()` 集中解析各个动画来源的优先级。Rust 暴露游标、窗口、系统输入和 Linux shape 操作。AI、存储、凭据等也在同一个 Rust 宿主，但不属于本次的图片桌宠轻量化范围。[PetRenderer](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/pets/PetRenderer.tsx#L67-L169) · [动画优先级](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/pets/resolveAnimation.ts#L1-L38) · [项目架构说明](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/docs/architecture.md#L1-L42)

### 帧推进与图像缓存

`PetRenderer` 为 Canvas 取得 2D context，关闭图像平滑并设 `globalCompositeOperation = 'copy'`。动画定义里的文件列表按顺序形成 URL，模块级 `Map<string, HTMLImageElement>` 缓存每个已请求帧图像。动画切换时先逐帧建立 `Image` 并赋 `src`，之后按 `1000 / fps` 设置单次 timer。图像仍在解码时以 50ms 间隔重试；正常播放在动画帧变化时才绘制。只有一个文件的动画不再排下一次 timer；非循环动画抵达最后一帧也停下，并保留最后画面。组件卸载时清除 timer。[渲染器与缓存](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/pets/PetRenderer.tsx#L25-L38) · [帧绘制与调度](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/pets/PetRenderer.tsx#L81-L152)

源码中 `PetRenderer` 的节奏是 `setTimeout`，不是持续的 `requestAnimationFrame`。移动状态机只在 WALKING 用 rAF 保持窗口移动平滑，静止时改为 50ms timeout 检查。[移动调度](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/hooks/usePetMovement.ts#L343-L372)

### 空闲与睡眠的真实唤醒面

`usePetMovement` 独立维护一个游标查询 timer。普通状态每轮调用 `invoke('get_cursor_pos')` 后等待 50ms，SLEEPING 等待 250ms。另一个状态机循环用 rAF 驱动 WALKING，其余状态每 50ms 调用 `step()`。静止时这段 `step()` 仍负责判断距离、空闲时间、状态转移和 wanderer 行为。因此单帧 idle 的 renderer 已经停表，并不意味着主 WebView 或宿主进入事件等待。[游标轮询与静态状态调度](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/hooks/usePetMovement.ts#L307-L372)

睡眠有两类语义。系统游标长时间不动时，桌宠可以进入 `SLEEPING`，它仍需查询游标以发现用户离开；靠近光标后则由 idle sequencer 走过固定阶段，再进入睡眠姿态。`useIdleSequencer` 的阶段间隔使用一次性 timeout，休息期会安排到下一次哈欠、梳理或睡眠边界的 timer，而非每帧检查。[移动状态转移](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/hooks/usePetMovement.ts#L496-L528) · [休息序列](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/hooks/useIdleSequencer.ts#L100-L225)

还有单独的低频工作。桌面 mood 每 60 秒更新；显示器布局每 10 秒重读；Rust 后台通知监视线程每 500ms 检查一次。主 WebView `document.hidden` 时移动 `step()` 会提前返回，但它的调度链仍继续排下一次 timeout，游标查询 effect 也没有基于可见性停止。因此不能从“隐藏时不走路”推断“隐藏时无周期唤醒”。[mood timer](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/hooks/useMoodEngine.ts#L82-L123) · [显示器刷新](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/hooks/usePetMovement.ts#L202-L230) · [通知监视线程](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src-tauri/src/lib.rs#L631-L670)

## 2. 角色数据与装配

### 文件和字段

角色目录有 `pet.json`、`sprites/` 和可选 README。`pet.json` 带角色名称、语义版本、作者、描述、人格提示、`spritesDir`、命名动画表和事件触发映射。每个动画是 `{ files, fps, loop }`，文件名对应单帧 PNG。schema 要求 `idle`、`walk_right`、`walk_left`、`sleep`，FPS 限定 1–60；`pet.json` 禁止未声明的顶层字段。作者文档建议 32×32 RGBA 像素素材并以整数倍缩放。[Pet schema](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/schemas/pet.schema.json#L1-L18) · [动画 schema](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/schemas/pet.schema.json#L165-L191) · [作者指南](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/docs/creating-a-pet.md#L7-L24)

`pets/manifest.json` 是角色注册表，列出 id、展示信息和 bundled 标记。Vite 开发服务器提供 `pets/` 静态文件，生产构建把整个目录复制到 `dist/pets`。Rust 又在编译时嵌入 manifest，给原生托盘菜单生成同一份角色列表。`usePetDefinition` 按配置中的 id 读取 `pet.json`，先测试 idle 第一帧能否加载，再切换 active 定义；失败时把 id 退回 `classic-neko`。这些机制形成一个低复杂度的 bundled-content 管线，但没有发现运行时扫描任意用户角色目录或独立安装包入口。[manifest](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/pets/manifest.json) · [Vite 资源复制](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/vite.config.ts#L52-L56) · [角色加载与 id 回退](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/hooks/usePetDefinition.ts#L16-L56) · [托盘注册表](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src-tauri/src/lib.rs#L564-L580)

仓库自带的 `validate-pets.mjs` 遍历 manifest，检查角色路径、必填字段、必要动画、引用文件是否存在、trigger 是否指向已定义动画。它直接读取 schema 中的 required 字段，但并未调用 JSON Schema 验证器，所以 schema 声明的所有类型、字符串长度、FPS 上下界和文件名 pattern 并不都由这份脚本复核。[角色检查脚本](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/scripts/validate-pets.mjs#L17-L85)

缺帧的表现分为两处。角色切换前只试探 idle 第一帧，其他动画文件要到播放时才加载；帧图像加载失败时，renderer 不会画出新帧，并每 50ms 重试当前图像。`animations[currentAnimation]` 不存在时回退到角色 idle 动画定义。作者文档表述“其他缺动画时回退 idle”，实现层对此主要依靠动画解析与该 fallback，而文件引用错误可让当前画面继续保留旧帧或空画布，无法等同于包级校验或资源修复。[渲染器的动画 fallback 与解码等待](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/pets/PetRenderer.tsx#L81-L83) · [作者指南的角色要求](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/docs/creating-a-pet.md#L108-L114)

### 状态路由

核心动作是由代码状态机产生，角色文件提供动作资源和事件映射。`resolveAnimation()` 优先级将通知、行走方向、边缘反馈、聊天/AI 触发、idle 序列、mood 反应组合成最终的动画名称。行走态保护方向行走动画，只允许边缘反馈覆盖。这给角色作者一个稳定的少量动作词汇，同时把状态竞争留在宿主侧。[动画解析器](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/pets/resolveAnimation.ts#L1-L38)

NekoAI 的 `pet.json` 同时承载图片帧定义与人格文本。这让一个角色目录可以被简单理解和提交，但形象素材与聊天 persona 生命周期耦合。z-pet 当前把可分享桌宠套组、资源、动作组与 persona 分层，不能把这个简化的数据结构直接等同于完整套组对象。[z-pet 套组包架构](../../architecture/assets/pet-suite-package-and-asset-store.done.md) · [z-pet 运行时架构](../../architecture/runtime/pet-runtime.done.md)

## 3. 透明窗口与平台成本

Windows/macOS 使用原生透明窗口。Linux 的配置将窗口改为不透明，CSS 提供洋红色底色；绘制器在每次帧变化时从 canvas 读 alpha 字节，经 Tauri invoke 转成 `Vec<u8>`。Rust 遍历 mask，每一行将 alpha 大于 128 的像素合并为水平 spans，再由 GTK 同时设置视觉 shape 与输入 shape。单帧 sprite 的透明区域因而可见穿透，但边缘 alpha 被阈值化为二值形状。角色动画每走一帧都可能有读回像素、创建 JS 数组、IPC 序列化以及 Cairo region 构建的附加成本。[Linux shape 采样与 IPC](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/pets/PetRenderer.tsx#L40-L65) · [GTK shape 重建](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src-tauri/src/lib.rs#L115-L181) · [Linux 洋红底色](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/index.css#L17-L28)

`PetRenderer` 的 shape 更新在 Linux 且 `applyWindowShape` 开启时按 frame index 变化执行。气泡打开时父层关闭 shape，配合大窗口显示 UI；非 Linux 平台则跳过 shape IPC。实现选择用像素形状兼顾透明视觉和点击穿透，代价是多了一条逐帧 native 路径。[条件更新](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/pets/PetRenderer.tsx#L116-L152) · [平台窗口参数](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src-tauri/tauri.linux.conf.json#L4-L37)

## 4. 优势、代价与适用边界

| 设计 | 优势 | 代价或边界 |
| --- | --- | --- |
| 分立 PNG 帧 + `{files,fps,loop}` | schema 易读，工具门槛低，帧序列和动作时长可直接配置；静止单帧能不再安排绘制 timer | 每个帧独立资源，动画帧多时涉及很多小图；缓存是进程级无界 Map，没有卸载/预算策略 |
| renderer 按 FPS 逐帧 timeout | 绘制调用只在动画帧变化时执行，避免按显示刷新率重复绘制低 FPS sprite | 当前接口只调度正在播放的动画；首次切换仍会预取该动画全部帧并异步等待；加载失败以 50ms 轮询而非解码完成事件唤醒 |
| 静止状态 timeout 状态机 + walking rAF | 行走平滑度与非移动状态的检查频率分开 | 所有普通静止状态的状态机仍每秒约 20 次运行，游标另有约 20 次 IPC 查询；注释所描述的空闲降频只覆盖移动循环，不代表进程静默 |
| bundled manifest + pet.json | 新增角色不需要新增 renderer 分支，前端和托盘共享清单；静态资源可随前端 bundle 分发 | 注册和分发绑定仓库/应用发布；没有发现对用户安装角色包、升级兼容或作者自测工作台的支持 |
| Linux GTK shape mask | 让透明像素同时不绘制并可点击穿透，绕开源码注释所述的 WebKitGTK 合成伪影 | 每个帧变更都有像素读回和 Tauri IPC；阈值化损失半透明边缘，具体视觉和 CPU/GPU 成本需实测 |

源码中四个 bundled pet 的 idle 都引用单个帧，设置 2 FPS 和 `loop: true`。按 renderer 的分支，只有一次绘制，不会因为该 idle 定义每 500ms 重画。[内置角色 idle 配置示例](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/pets/tabby/pet.json#L12-L20) · [渲染停止条件](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/pets/PetRenderer.tsx#L134-L147)

上述特点足以描述源码工作量，但不足以推断实际 CPU、GPU、功耗、内存或响应体验。WebView 合成、系统窗口管理、Canvas 读回和 Tauri IPC 的成本都随操作系统、GPU、缩放率、宠物帧尺寸、应用前后台状态而变。本次没有启动竞品，亦没有与 z-pet 在相同设备上比较。

## 5. 对 z-pet 架构讨论的参考点

z-pet 的当前讨论基线来自[低功耗运行时架构报告](./pet-lightweight-runtime-architecture-2026-12-07.md)。NekoAI 与 z-pet 在整图素材方向相似，但其图片对象是简单帧列表，z-pet 还包含动作语义、动作组路由、效果层、套组安装与版本语义。可比较的维度如下。

1. **把“选画面”和“画画面”分开安排。** NekoAI 的 action resolver 输出一段动画，renderer 只处理该 clip。z-pet 可继续核查 idle 动画驱动是否每次刷新都执行 JS，即便画面保持不变，并以 callback 数、DOM/CSS 写入数、系统能耗采样验证优化。
2. **静止内容不必保留动画循环。** NekoAI 把单帧动作看作一次绘制而非每秒重复刷新。这个实现约定对含单图待机素材的角色尤其有价值。多帧呼吸是否应采用 CSS/Web Animations、低频定时器或现有 rAF，应单独比较实测结果与动作接管连续性。
3. **渲染节流后要检查所有常驻唤醒源。** NekoAI 以 50ms 指针 IPC 与 50ms 静止状态机保持响应；它说明“低帧率”并不等于“低唤醒次数”。z-pet 今日调查已经把无输入轮询列为优先方向，可进一步评估原生事件驱动、窗口外快速排除、缓存窗口几何和事件到快照的恢复路径。
4. **manifest/schema 可做严格的作者契约，但要与用户内容分发模型配套。** NekoAI 将动作缺图错误尽量提前到校验期。z-pet 可借鉴验证器覆盖完整 schema、资源引用和 fallback 链的清晰表达，同时保留 `.zpet` 的版本化、可安装与可分享对象边界。
5. **平台分歧应显式记在渲染适配边界。** NekoAI 将 Linux 的 GTK shape 代码限制在 Rust `cfg(target_os = "linux")`，UI 层按平台条件上传 mask。若 z-pet 评估不同透明机制，也应分别记录视觉表现、点击区域和每帧 IPC 成本，不宜仅比较配置项。

这些是调查提出的验证方向，不是采纳清单。对架构设计更可靠的输入需要在 z-pet 已有四进程采样口径下，用同角色、同尺寸、相同静止/动作时长，记录 CPU 时间、物理内存、回调频率、窗口/宿主 IPC 数、GPU 活跃度与唤醒相关指标。

## 6. 来源与覆盖范围

- 直接源码包括 [PetRenderer](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/pets/PetRenderer.tsx)、[移动状态机](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/hooks/usePetMovement.ts)、[休息序列](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/hooks/useIdleSequencer.ts)、[动画解析器](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/pets/resolveAnimation.ts)、[角色加载器](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/hooks/usePetDefinition.ts)、[mood engine](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src/hooks/useMoodEngine.ts)、[Rust 壳层](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/src-tauri/src/lib.rs)、Tauri 配置、pet schema、校验脚本、角色 manifest 和一个内置角色定义。
- 项目自述用于确认作者预期和设计说明，例如[架构文档](https://github.com/nucket/NekoAI/blob/c8d2a93cc799cbba77bcfef6522a1845ba0b0399/docs/architecture.md)仍称 renderer 使用 `requestAnimationFrame`，但所检查的固定源码版本里 `PetRenderer` 实际使用 `setTimeout`。此处以代码为实际实现依据，并把该处视为文档未同步。
- 未检查历史 tag 和所有角色的图片许可/来源；未运行生产构建、Tauri 应用、视觉验收、Linux Wayland 实机或性能测试。源码可确认的计时结构不代表线程调度、WebView 实际休眠和电量收益。

