# Windows Native Pet Renderer Roadmap

> 状态：MVP 前结论已记录，路线暂停为 post-MVP 性能实验；由 `docs/development/done/2026-06-26-windows-native-pet-surface-spike.md` 的 Go 决策升级而来；layered native surface 已证明 Windows 低功耗方向可行，但不进入 MVP 默认 renderer，MVP 继续打磨 WebView 主桌宠体验
> 创建日期：2026-06-27
> 来源路线：`docs/development/done/2026-06-26-windows-native-pet-surface-spike.md`、`docs/development/done/2026-06-25-windows-visible-pet-performance-roadmap.md`
> 关联调查：`docs/navigation/2026-06-25-competitor-windows-gpu-strategy.md`、`docs/navigation/2026-06-25-windows-vs-mac-gpu-investigation.md`

## 背景

Windows WebView2 透明置顶主窗口的持续可见 idle 动画已经被证明存在结构性合成成本。前序 WebView 性能路线完成了 idle driver、窗口面积收敛、低功耗 profile 与测量脚本，但同机 A/B 显示，仅继续调整 WebView 持续 FPS 或 CSS 合成提示无法稳定解决 Windows 可见桌宠功耗问题。

native surface spike 已验证 layered native surface 在 `30fps / 320px`、`30fps / 640px` 和 release-profile dev 口径下显著压低 z-pet WebView2 median / p95 与 DWM rows；人工 smoke 也确认透明边缘、拖动、透明区点击穿透、右键入口和退出清理可接受。DirectComposition 子 spike 暂停，原因是当前实现卡在 surface / visual 呈现层，且桌宠生态缺少 DComp 成功背书。

因此本路线曾正式 Go 到 Windows 可选 native renderer 后端。Go 的含义是：把已验证的 layered native surface 从 dev-only spike 整理成受控可选后端，并逐步接入现有 suite / runtime projection。Go 不表示立即替换默认 WebView 主桌宠，也不表示复制一套新的 authoring 或素材格式。

2026-07-03 经过 flip parity 与动作 handoff 人工观察后，MVP 决策重新收敛：native renderer 作为低功耗实验成果保留，但不继续作为 MVP 默认化路线推进。核心原因不是单段翻牌做不出来，而是 native frame playback 路线会把 WebView 原本天然叠加的 DOM / CSS motion、flip、once / loop handoff 拆成预烘焙帧和相位管理；如果继续沿这条路补齐所有动作 parity，动作设计和调试成本会显著高于当前 WebView authoring 体验。后续若重启，应优先研究“以 WebView renderer 作为动作事实源，自动采样 / 烘焙 native frame sequence”的路线，而不是逐个动作手调 native 参数。

## 目标

1. 把 Windows layered native surface 从 dev-only spike 升级为正式可选低功耗 renderer 后端。
2. 复用现有套组、动作组、trigger binding、runtime duration 与素材语义，不引入新的用户可见桌宠格式。
3. 保持 WebView 承担控制台、设置、动作编辑、聊天、导入审阅和复杂右键菜单能力。
4. 在 native renderer 可用时，让 Windows 主桌宠本体使用原生透明 layered window 播放缓存帧，降低 WebView2 / DWM 常驻成本。
5. 保留清晰 fallback：native renderer 初始化、素材投影、DPI、窗口生命周期或动作能力不满足时，回到当前 WebView 主桌宠路线。

## 非目标

- 不在首轮把 Windows 默认体验切换到 native renderer。
- 不重写控制台、动作编辑、聊天窗口、`.zpet` packaging 或素材 authoring 工具链。
- 不为 native renderer 新建一套和 runtime 分离的动作模型。
- 不恢复 DirectComposition 主线；除非 layered window 后续明确失败且有新的 DComp 可见内容证据。
- 不承诺 Mac / Linux 支持。native renderer 首版只面向 Windows。

## Renderer 边界

长期形态应收敛为两层：

```text
WebView main app / tool windows
  -> preferences / suite state / action editor
  -> runtime policy and action projection
  -> console / chat / import / review surfaces
  -> fallback visible pet renderer

Windows native pet renderer
  -> visible desktop pet body
  -> premultiplied BGRA cached frame playback
  -> pointer hit-test / drag / lightweight right-click entry
  -> position / scale / DPI shell facts
```

native renderer 不拥有偏好设置、动作组 contract、套组事实或 AI 逻辑。它只消费已经整理好的 runtime-facing frame projection，并向 shell / control surface 报告低敏窗口事实。

## Go 判断

当前 Go 条件已经满足到“正式路线”级别：

- 性能：layered native surface 在 `30fps` 和 `640px` 档仍显著优于 WebView baseline。
- 视觉：透明边缘、idle 顺滑度和清晰度通过人工 smoke。
- 输入：左键拖动、透明区点击穿透、右键打开 / 聚焦控制台和退出清理通过 smoke。
- 工程边界：WebView 继续承担控制面，native surface 只承载桌宠本体。
- 风险可控：当前实现已经有 attach failure / unsupported fallback 回 WebView 的路径。

但还不满足“默认切换”级别：

- native renderer 当前正式验收覆盖 idle、once feedback、loop action 与 repeated action switch，但尚未把 WebView 主桌宠高度依赖的双面翻牌过渡纳入 native parity 验收。
- WebView 的翻牌体验依赖 front / back face、`PET_FLIP_TRANSITION_CLASS`、`PET_FLIP_TO_WORKING_CLASS` / `PET_FLIP_TO_IDLE_CLASS` 与 runtime handoff 语义；当前 native frame projection 已新增 `flip-handoff`，但还缺 WebView / native 对照人工观察与正式采样证据，不能默认视为等价承接了翻牌动画。
- DPI、位置持久化、多显示器恢复和用户设置入口仍需要发布前实机验收。
- 完整 WebView 本体右键菜单是否需要恢复，仍未定。

2026-07-03 MVP 路线结论：

- WebView renderer 继续作为 MVP / 首版产品默认主桌宠 renderer，因为它完整承接现有动作编辑、CSS motion preset、双面翻牌、once / loop handoff 和用户可见 authoring 体验。
- Windows native renderer 保留为已验证的实验性低功耗后端与 post-MVP 性能优化资产，不再作为 MVP 默认化门槛继续推进。
- 当前代码和文档中已有的 native renderer controller、adapter、frame projection、packaged runner 与实验开关可以保留，作为后续性能实验和自动烘焙路线的基础；但产品口径上不能把它描述为 WebView 主桌宠的完整替代。
- 后续若需要继续降低 Windows 常驻成本，优先级应是先发布并打磨 WebView 体验，再基于真实用户反馈和性能数据决定是否重启 native renderer；重启时应避免“每个动作手搓”，优先评估 WebView 动作录制 / 离屏采样 / spritesheet 自动烘焙。

## Wave 0：Renderer Contract 与 Feature Flag

目标：从 dev-only spike 入口整理出正式 renderer 后端边界，并先建立最小 adapter / fallback / host visibility 合同，但仍默认关闭。

工作项：

- 定义 renderer backend 枚举，例如 `webview`、`windows-native-layered`、`auto-low-power-experimental`。
- 明确启用来源：开发 override、独立 experimental renderer 设置、未来 Windows 低功耗自动尝试策略；首版默认仍为 WebView，不把现有 `performancePowerMode=low-power` 直接等同于 native renderer。
- 把 spike 命名从 `nativePetSurfaceSpike` 逐步迁移为正式 renderer API，同时保留 dev-only smoke 入口直到迁移完成。
- 定义 renderer attach result：supported、visible、ownsHostVisibility、fallbackReason、diagnostics。
- 让 native renderer 和 WebView host visibility guard 成为一个受控 controller，而不是分散在 `pet-app.ts` 的临时代码。
- 定义最小 `PetRendererAdapter` 或等价接口：runtime / pet-app 只向 adapter 提交低敏 render snapshot、action transition 和 fallback intent，不直接调用 native surface spike helper。
- 明确 fallback 原子性：renderer attach、frame projection、action switch、window lifecycle 任一失败时，只能有一个可见桌宠本体，不能出现 WebView 与 native surface 同时可见或同时隐藏。

验收：

- 默认启动路径仍显示 WebView 主桌宠。
- 显式启用 native renderer 时，WebView host 被隐藏且 native surface 接管可见桌宠本体。
- attach 失败、unsupported 或不可见时，WebView 主桌宠稳定恢复。
- runtime / pet-app 到 native renderer 的接线只经过 adapter / controller，不再从业务路径直接调用 spike API。
- 自动测试覆盖 default / native success / native fallback / user show intent release / one-visible-renderer invariant。

阶段记录（2026-06-28）：

- 已新增 `src/pet-app/native-renderer-controller.ts`，把 renderer backend union、attach result 摘要、adapter 入口、host visibility guard、fallback restore 与 user show intent release 从 `src/pet-app.ts` 收拢到受控 controller。
- `src/pet-app.ts` 不再直接调用 native surface spike helper；组合根只负责决定初始 WebView reveal 是否抑制，并装配 native renderer controller。
- 当前 adapter 仍薄包装 `src/shell/native-pet-surface-spike.ts`，spike helper 与 dev smoke query/env 入口继续保留；独立用户设置、auto-low-power 策略与命名迁移留给后续 Wave 0 子阶段。
- 新增 `src/pet-app/native-renderer-controller.test.ts` 覆盖 native attach success、unsupported/attach-failed fallback、user show release、attach pending 后 user show 竞态，以及 non-owning diagnostics 不隐藏 WebView host。
- 已新增 `src/pet-app/pet-renderer-backend.ts` 与纯函数测试，固定首版 renderer backend 策略：默认仍为 `webview`，只有 Windows Tauri dev 显式 native request 才选择 `windows-native-layered`，`performancePowerMode=low-power` 不会隐式切换 renderer。
- 已新增 `src/pet-app/windows-native-layered-renderer-adapter.ts`，把 controller 对 `native-pet-surface-spike` helper 的直接依赖移到正式 Windows native layered renderer adapter 内；controller 只消费 `NativeRendererAdapter` / `NativeRendererSnapshot` 合同。

## Wave 1：Frame Projection v0

目标：把当前前端预烘焙 smoke 输入替换为可复用的 runtime frame projection v0。Wave 1 只定义和验证 projection / manifest / cache 提交流程；runtime dispatch 和 trigger binding 只通过 Wave 0 的 adapter 合同进入，不绕过 adapter 直连 native surface。

第一版范围：

- `idle` 基础态。
- 一个 once feedback 动作，优先 `feedback-head-pat`。
- 一个 loop action smoke，选择当前 suite 中已有且视觉风险低的动作。
- `stop` / fallback 回 idle。

工作项：

- 从现有 active suite / image manager 解析当前 visual source，生成 renderer 可消费的 frame plan。
- 首版可以继续在前端 rasterize image -> RGBA frame，但必须把 projection 边界命名清楚，避免它继续只是 smoke helper。
- 明确 frame manifest 字段：mode / action token、playback kind、frame count、duration、logical size、alpha threshold、diagnostic source kind。
- 避免每帧跨 JS/Rust 传输进入热路径：open / action switch 时提交缓存帧，播放时 Rust 只切换已缓存 bitmap。
- projection 失败或动作不支持时回 WebView renderer，不能切入空 native 动作。

验收：

- native renderer 可以播放当前套组 idle，而不是只播放 bundled smoke image。
- `feedback-head-pat` 的 once frame projection 可以提交给 adapter，并按 action duration 形成回 idle 的 projection plan。
- loop action smoke 可以生成可缓存 frame plan；是否由 runtime command 触发播放由 Wave 2 的 coordination 验收统一确认。
- frame projection 只记录低敏摘要，不记录本机路径、data URL 或套组私有内容到 diagnostic。

阶段记录（2026-06-28）：

- 已新增 `src/pet-app/native-renderer-frame-projection.ts`，先落地 runtime-facing frame projection v0 合同：从 `PetRuntimeProjection` 生成 `idle-loop`、`feedback-head-pat` once-then-idle 与一个 loop action 的可缓存 frame plan / manifest，明确 open 与 action-switch 时提交缓存，播放热路径不逐帧跨 JS/Rust 传输；manifest 同步记录低敏 `assetSrcKind`，不携带真实 source。
- 已新增 `src/pet-app/native-renderer-frame-projection.test.ts`，覆盖 idle / once / loop manifest、缺 once action group 时 fallback、source kind 分类，以及 diagnostic manifest 不包含素材 src、data URL 或本机路径。
- `WindowsNativeLayeredRendererAdapter` 已能消费 open 阶段的 idle projection plan，并把 visual source / logical size / alpha threshold 传给 native surface helper 生成 cached frames；无 projection 时仍保留旧 smoke helper 路径。
- adapter 已为 `action-switch` projection plan 建立 JS 侧 frame cache 摘要边界，覆盖 `feedback-head-pat` once 与 loop action plan；当前只提交低敏 manifest / cache metadata，实际 Rust playback 切换仍留给 Wave 2。
- `attachPetNativeRendererController` 已接收 projection result，projection 失败时不 attach native renderer，而是记录低敏 fallback diagnostic 并恢复 WebView。
- `mountPetApp` 已用初始 `PetRuntimeProjection` 与 active image manager snapshot 生成首个 native renderer frame projection；runtime command / action switch dispatch 仍留给 Wave 2 coordination。

## Wave 2：Runtime / Renderer Coordination

目标：让 runtime 仍然是行为事实来源，renderer 只承载可见表现。

工作项：

- 完成 `PetRendererAdapter` 或等价边界与 runtime 的正式接线，接收 runtime render snapshot / action transition，而不是让 native surface 自己解释业务状态。
- 将 `PetRuntime.setRenderingActive()` 与 native renderer host visibility 对齐：WebView host hidden 时，WebView runtime 不应继续驱动可见 idle；native renderer 自己承担播放。
- 明确 native renderer 不支持的 effect preset 列表，并为这些动作选择 fallback 策略：跳过 native action、回 WebView、或降级为 idle。
- 保持 AI / chat trigger binding 仍通过现有 runtime command 链路，不直接调用 native renderer。

验收：

- idle、once feedback、loop action 都通过 runtime-facing command 进入 renderer adapter。
- unsupported action 不会造成桌宠消失或停留在旧帧。
- runtime diagnostic 能表达当前 renderer backend 和低敏 action token / mode。

阶段记录（2026-06-28）：

- `attachPetNativeRendererController` 已返回 `PetNativeRendererController`，在 native renderer 可见且拥有 host visibility 时接收 runtime command result，并通过 adapter 的 `submitRuntimeActionTransition` 解析 cached projection plan。
- `mountPetApp` 已把 chat bridge、control surface 与初始 interactivity dispatch 统一经过 `dispatchRuntimeCommand`，使 runtime-facing command result 可以转交 native renderer；普通 WebView 默认路径保持不创建 controller。
- `WindowsNativeLayeredRendererAdapter` 已能从 JS 侧 frame cache 中解析 idle / action-switch transition，接受 `feedback-head-pat` 等已缓存 action plan，缺失 plan 时返回低敏 ignored reason，不直接解释业务状态；accepted transition 会复用现有 `open_native_pet_surface_spike` 的同 HWND update 路径提交新的 cached frames，不 close / reopen native surface。
- native renderer attach success 且拥有 host visibility 时会暂停 WebView runtime idle rendering；fallback、用户显式 show WebView 或 unload 时恢复 WebView rendering active。
- 已新增 dev-only `VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE=idle-once-loop-idle` / `nativeRendererValidationSequence` 入口，只在 native renderer 可见后通过正常 `dispatchRuntimeCommand` 自动触发 `feedback-head-pat` once、`rest-phone` loop 和 stop 回 idle，用于验收 action-switch 路径；它不让 native renderer 直接解释业务动作，也不进入生产用户路径。

## Wave 3：Window Lifecycle、Position 与 DPI

目标：把原生窗口从 smoke companion window 变成稳定 shell surface。

工作项：

- 复用或扩展现有主窗口位置状态，记录 native surface 的桌面位置。
- 明确 native surface 与 WebView 主窗口的位置同步规则：native 启用时哪个位置是 source of truth。
- 支持 scale / DPI：至少在当前显示器 scale factor 下尺寸正确，跨显示器移动后不模糊或错位。
- 处理系统托盘 / 全局快捷键 show / hide：native renderer active 时不应闪回 WebView，再被 guard 隐藏。
- 应用退出、renderer 切换、dev reload 和 crash fallback 后不残留置顶窗口或 timer thread。

验收：

- 拖动 native surface 后重启仍能恢复合理位置。
- 托盘显示 / 隐藏与快捷键在 native active 下语义稳定。
- 多显示器 / DPI smoke 记录完成，失败时 fallback WebView。

阶段记录（2026-06-28）：

- `WindowsNativeLayeredRendererAdapter` 已暴露 `readSnapshot()`，复用现有 native surface snapshot 的 `x/y` 作为低敏 shell 位置事实，不新增单独用户设置格式。
- `attachPetNativeRendererController` 在 native renderer 拥有 host visibility 时会定时读取 native snapshot，并写回现有 `saveWindowOuterPosition` 状态；用户显式 show WebView、fallback 或 unload 时会尝试 flush 最后一次位置。
- 当前阶段先复用主 WebView window state 作为 source of truth，使拖动 native surface 后下一次打开可用同一位置恢复；多显示器 / DPI smoke 仍留在 Wave 3 后续子阶段。
- Rust shell presence snapshot 已新增 `nativeDesktopRendererVisible` 低敏事实；native renderer 接管时前端写入该事实，使托盘菜单和全局快捷键在 WebView host hidden 但 native pet visible 时选择 `HidePet`，不再误触发 WebView show。
- 系统 presence 对 native desktop renderer 的 hide 会经 `z-pet://presence/command` 分发到前端 controller，由 controller 关闭 native surface、保持 WebView 不闪回，并清理 native presence；chat-docked presence listener 会忽略 desktop target。
- `resolveNativePetSurfacePosition()` 已把 WebView host 逻辑尺寸、当前 scale factor 与 native frame 物理尺寸统一换算成 native surface 物理坐标，并用 150% DPI 与负坐标 secondary display smoke 覆盖；Rust `window` command 单测也覆盖多 work area 下的负坐标恢复合法性。
- Wave 3 当前以自动 smoke 记录 DPI / 多显示器基础坐标 contract；真实双屏拖动 / 跨 DPI 人工 smoke 可并入 Wave 6 performance / soak 或发布验收，不再阻塞本阶段代码接线。

## Wave 4：Control Surface Strategy

目标：确定 native renderer 下轻量控制入口的产品边界。

首版已定：

- native surface 右键打开 / 聚焦独立控制台。
- 不在 native surface 上直接复刻隐藏 WebView 主窗口内的完整右键菜单。

后续评估：

- 是否需要在 native surface 右键时显示一个最小原生菜单：打开控制台、打开聊天、隐藏桌宠、退出。
- 是否需要恢复 WebView 本体右键菜单作为 transient overlay。如果需要，应优先通过独立控制面窗口承载，而不是 show 隐藏的主 WebView pet。
- resize 入口是否统一走独立 resize editor，而不是 native surface 内嵌编辑。

验收：

- 右键、托盘和控制台入口语义一致。
- native renderer active 时，控制台、聊天和 resize editor 都能打开并不破坏 native pet visibility。
- 不出现“显示桌宠”使 WebView 闪现又消失的体验。

阶段记录（2026-06-28）：

- Windows layered native surface 的 `WM_RBUTTONUP` 路径已固定为打开 / 聚焦 `ToolWindowKind::Console`，并用单测约束“右键只进入独立控制台，不复刻 WebView 主窗口右键菜单”的首版策略。
- native surface 右键失败只写入低敏错误摘要和 `native-pet-surface-spike-right-click` 诊断 category，不记录本机素材路径、窗口内容或业务状态。
- Host Shell 架构文档已回填 native renderer 控制入口边界：native surface 仅承担桌宠本体轻量输入；聊天、控制台、显示 / 隐藏和 resize 继续由独立工具窗口、托盘 / 菜单栏、全局快捷键与独立 resize editor 承接。
- Wave 3 已完成的 native presence hide/show 分派保证系统托盘和全局快捷键在 native active 下不通过显示主 WebView 来恢复桌宠；本阶段不新增 native surface 最小原生菜单，仍保留为后续产品评估项。

## Wave 5：Performance 与 Release Validation

目标：证明正式化后的 native renderer 仍保留 spike 的性能收益。

测量矩阵：

- WebView default `30fps` baseline。
- native renderer `30fps` 当前目标尺寸。
- native renderer `30fps` 放大尺寸。
- native renderer with once action switch smoke。
- native renderer repeated idle / once / loop / idle action switching soak。
- production 或 release-profile dev。

口径：

- 至少 `3 runs × 30s / 1s`。
- 记录 z-pet process-tree WebView2 median / p95、DWM rows、系统总 3D rows、z-pet CPU、内存。
- 记录 Windows layered window 专项指标：GDI object count、USER object count、native renderer thread / timer cleanup、action switch 后 cached bitmap / memory DC 是否稳定释放。
- 记录 frame cache replacement 成本：open、action switch、fallback 期间是否出现明显 CPU copy spike 或主线程卡顿。
- 同时记录视觉、输入、退出清理观察。

验收：

- native renderer 在正式 projection 路径下仍显著低于 WebView baseline。
- 不能因为 projection、DPI 或 action switching 引入高 CPU copy 成本。
- repeated action switching 后不泄漏 GDI / USER object、timer thread、置顶窗口或 cached frame resources。
- 如果性能优势丢失，暂停默认化，只保留 spike / fallback。

阶段记录（2026-06-28）：

- `ops/measure-visible-pet-performance.mjs` 已新增 `--renderer-backend` 元数据，可在同一脚本中区分 `webview`、`windows-native-layered`、`auto-low-power-experimental`、manual / unknown 采样，避免后续 WebView baseline 与 native renderer 样本混账。
- Windows 采样的 process snapshot 已补充 z-pet / WebView2 / DWM 的 working set、private memory、handle count、thread count、GDI object count 与 USER object count；重复采样摘要会汇总 z-pet process tree 的 handles、threads、memory、GDI / USER objects，用于观察 layered native surface cached bitmap / timer thread 是否稳定释放。
- 已新增 ops 单测覆盖 renderer backend 元数据、非法 backend 拒绝、重复采样资源摘要输出；`--dry-run --renderer-backend windows-native-layered --repeat-runs 2` 已通过，真实 GPU / GDI / USER 采样仍需在手工把桌宠置入对应场景后运行。
- 本阶段只补齐 Wave 5 测量工具链，不把 dry-run 视为性能证据；正式 `3 runs × 30s / 1s` dev idle baseline / native idle / native large 候选样本已在 2026-06-29 首轮采集，release-profile idle、once / loop action switch 与 repeated action switching soak 也已在 2026-06-29 补齐首轮自动候选证据；packaged 路径和人工视觉 / 输入观察仍需后续发布验收回填。
- 2026-06-28 已做一次自动短 smoke：用 `VITE_ZPET_NATIVE_SURFACE_SPIKE=idle`、`VITE_ZPET_NATIVE_SURFACE_FPS=30`、`VITE_ZPET_NATIVE_SURFACE_SIZE=640` 启动 dev native layered surface，确认 `z-pet native pet surface spike` 可见进程能被 `--renderer-backend windows-native-layered` 采样；gitignored 报告为 `local/performance/visible-pet/2026-06-28-native-renderer-short-smoke-2x10.md`。该样本只有 `2 runs × 10s`，且系统总 3D / DWM 受非 z-pet 进程干扰明显，只能证明启动与采样链路可用，不能作为正式性能优劣证据。
- 已新增 `ops/run-native-renderer-validation.mjs` 与 `npm run ops:run-native-renderer-validation`，把 Windows dev 验收里的启动 Tauri、等待 WebView / native window、调用采样脚本、保存 run plan 和清理进程树收成可复跑 helper；`--matrix smoke --dry-run` 会只写计划，`--matrix idle-dev` 会覆盖 WebView baseline、native 320 与 native 640 的 dev idle 候选矩阵。
- 2026-06-28 runner 短 smoke 已通过：`npm run ops:run-native-renderer-validation -- --matrix smoke --output-dir local/performance/visible-pet/native-renderer-validation/smoke-runner-smoke` 成功启动 native layered surface、采样并清理进程，报告中 z-pet root window title 为 `z-pet native pet surface spike`，GDI objects 两轮均为 `130`，USER objects 为 `105` / `107`。该 runner smoke 同样只有 `2 runs × 10s`，且系统总 3D 仍受外部 PID 干扰，不替代正式 `3 runs × 30s / 1s` 安静桌面矩阵。
- `ops/run-native-renderer-validation.mjs` 已新增 `--matrix idle-release-dev`，通过 `npm run tauri dev -- --release` 启动 release-profile dev native 640 / 30fps idle 候选矩阵，并在 run plan 中记录 Tauri dev args。2026-06-29 短 smoke `npm run ops:run-native-renderer-validation -- --matrix idle-release-dev --duration-seconds 10 --repeat-runs 1 --repeat-gap-seconds 0 --output-dir local/performance/visible-pet/native-renderer-validation/idle-release-smoke-2` 通过，window snapshot 显示运行路径为 `src-tauri/target/release/z-pet.exe`、root window title 为 `z-pet native pet surface spike`；报告记录 GDI objects `98`、USER objects `44`、z-pet process-tree WebView median sample `0%` / p95 `12.879%`。该样本只有 `1 run × 10s`，且 stderr 中存在本机热键已注册警告，只证明 release-profile dev 启动与采样链路可用，不替代正式 `3 runs × 30s / 1s` release-profile evidence。
- `ops/run-native-renderer-validation.mjs` 已新增 `--matrix action-switch-dev`，在 native 640 / 30fps dev surface 下开启 dev-only validation sequence，并把测量脚本场景标记为 `--scenario action`，用于复跑 idle -> once -> loop -> idle 的 frame cache replacement / GDI / USER 观察；`ops/README.md` 已补充对应命令。2026-06-28 短 smoke `npm run ops:run-native-renderer-validation -- --matrix action-switch-dev --duration-seconds 12 --repeat-runs 1 --repeat-gap-seconds 0 --output-dir local/performance/visible-pet/native-renderer-validation/action-switch-smoke` 通过，报告记录 root window title 为 `z-pet native pet surface spike`、GDI objects `98`、USER objects `55`；该样本只有 `1 run × 12s` 且仍受外部 GPU PID 干扰，只证明自动 action-switch 采样链路可用，不替代正式 soak / release-profile 性能证据。
- `ops/run-native-renderer-validation.mjs` 已新增 `--matrix action-soak-dev`，默认 `3 runs × 90s / 1s`，使用 `VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE=idle-once-loop-idle-repeat` 在每轮中重复 6 次 idle -> once -> loop -> idle 切换，专门用于 cached frame replacement、GDI / USER object、timer thread 与退出清理的 soak 观察。2026-06-28 短 smoke `npm run ops:run-native-renderer-validation -- --matrix action-soak-dev --duration-seconds 16 --repeat-runs 1 --repeat-gap-seconds 0 --output-dir local/performance/visible-pet/native-renderer-validation/action-soak-smoke` 通过，报告记录 root window title 为 `z-pet native pet surface spike`、GDI objects `98`、USER objects `60`；该样本只证明 repeated sequence 采样链路可用，正式 release evidence 仍需在安静桌面和 release-profile / packaged 路径下采集后回填。
- 2026-06-29 已完成首轮正式 dev idle 候选矩阵，报告位于 gitignored `local/performance/visible-pet/native-renderer-validation/idle-dev-formal-2026-06-29`。WebView baseline、native 320 和 native 640 均按 `3 runs × 30s / 1s` 采集；baseline 先完成，native case 后续通过新增的可重复 `--case-id` 过滤恢复采集，runner 也同步放宽 measurement timeout，以覆盖 Windows 计数器采样的多轮开销。关键摘要：WebView baseline total avg 3D mean `26.081`、z-pet WebView median / p95 sample mean `1.606` / `1.835`、DWM avg row mean `1.516`；native 320 total avg 3D mean `8.578`、z-pet WebView median / p95 sample mean `0` / `15.858`、DWM avg row mean `0`、GDI / USER objects mean `127` / `99`；native 640 total avg 3D mean `9.524`、z-pet WebView median / p95 sample mean `0` / `12.515`、DWM avg row mean `0.871`、GDI / USER objects mean `127` / `99`。该轮支持 native renderer 在 dev idle 路径下继续降低系统总 3D 与 DWM row，但 native p95 WebView sample 仍受 dev runner / sampling 噪声影响，不能单独作为默认化证据；action switching soak、release-profile / packaged 路径和人工视觉 / 输入观察仍需继续补齐。
- 2026-06-29 已完成 release-profile dev native 640 / 30fps idle 正式候选矩阵，报告位于 gitignored `local/performance/visible-pet/native-renderer-validation/idle-release-formal-2026-06-29`，window snapshot 确认为 `src-tauri/target/release/z-pet.exe`。关键摘要：total avg 3D mean `5.061`、z-pet WebView median / p95 sample mean `0` / `11.135`、DWM avg row mean `0.103`、GDI / USER objects mean `130` / `107`。该轮补齐 release-profile dev idle 证据，但仍不是 installed packaged app 证据。
- 2026-06-29 已完成 native action-switch 正式候选矩阵，报告位于 gitignored `local/performance/visible-pet/native-renderer-validation/action-switch-formal-2026-06-29`。矩阵使用 `idle-once-loop-idle` dev validation sequence，通过 runtime command 触发 `feedback-head-pat` once、`rest-phone` loop 和 stop 回 idle；关键摘要：total avg 3D mean `4.922`、z-pet WebView median / p95 sample mean `0` / `11.151`、DWM avg row mean `0.107`、GDI objects 三轮固定 `130`、USER objects mean `121.667`。
- 2026-06-29 已完成 repeated action switching soak 正式候选矩阵，报告位于 gitignored `local/performance/visible-pet/native-renderer-validation/action-soak-formal-2026-06-29`。矩阵按默认 `3 runs × 90s / 1s` 使用 `idle-once-loop-idle-repeat` 重复 native cached frame replacement；关键摘要：total avg 3D mean `2.745`、z-pet WebView median / p95 sample mean `0` / `19.216`、DWM avg row mean `0`、GDI objects 三轮固定 `127`、USER objects `106` / `109` / `106`，handles、threads 与内存没有单调上升迹象。为了让该长 soak 完整写出报告，`ops/measure-visible-pet-performance.mjs` 与 `ops/run-native-renderer-validation.mjs` 已同步放宽 Windows counter / measurement timeout，并用 ops 单测覆盖。
- 2026-07-02 已完成一轮人工 dev native 640 / 30fps smoke：用 `VITE_ZPET_NATIVE_SURFACE_SPIKE=idle`、`VITE_ZPET_NATIVE_SURFACE_FPS=30`、`VITE_ZPET_NATIVE_SURFACE_SIZE=640` 启动 `npm run tauri dev`，window snapshot 确认 root title 为 `z-pet native pet surface spike`。人工观察通过项包括桌宠视觉清晰度与透明边缘、透明区点击穿透、左键拖动、右键打开 / 聚焦独立控制台、控制台打开后 native 桌宠保持可见，以及退出 / 清理路径；主观视觉反馈为“桌宠视觉上还不错”。
- 2026-07-02 packaged smoke 首轮发现安装版实验开关无法切入 native renderer：偏好能保存为 `windows-native-layered-experimental`，但 `resolvePetRendererBackend` 把 native backend 限定在 `import.meta.env.DEV`，且 native surface helper 仍只接受 dev env / query mode，导致 packaged runtime 重开后稳定回 WebView。已修复为：dev env / query override 继续只在 dev 生效，用户显式实验偏好可在 Windows Tauri packaged runtime 启用 idle layered native renderer，并在首屏 reveal 前抑制 WebView 闪现。
- 2026-07-02 修复后重新构建 `npm run tauri:build:windows`，产物 `src-tauri/target/release/bundle/nsis/z-pet_0.1.0_x64-setup.exe` 覆盖安装后 packaged smoke 通过；用户反馈“这版也没什么问题”。该轮补齐 installed packaged app 的基础实验开关路径，但多屏 DPI 实机观察仍后置。
- 2026-07-03 已新增 packaged runner：`ops/run-native-renderer-validation.mjs --matrix packaged-smoke --app-exe <path>` 会直接启动已安装或 unpacked packaged exe，记录 packaged launch kind、app exe、expected process path、script / runtime commit、app version、`production` measurement metadata、`window.json` 和启动日志；清理只停止本次启动的 process tree，不扫描并杀掉用户其他安装版进程。`ops/README.md` 已记录前置条件、命令与真实 app data 风险，`ops/run-native-renderer-validation.test.mjs` 已覆盖 packaged matrix 与 `--app-exe` 参数规则。
- 2026-07-03 packaged runner dry-run 通过：`npm run ops:run-native-renderer-validation -- --matrix packaged-smoke --dry-run --app-exe "C:\Program Files\z-pet\z-pet.exe" --output-dir local/performance/visible-pet/native-renderer-validation/packaged-smoke-dry-run-2` 写出可审阅 run plan，明确区别于 `tauri dev --release`。
- 2026-07-03 packaged runner 真实短 smoke 通过：使用既有 unpacked release exe `src-tauri/target/release/z-pet.exe` 运行 `--matrix packaged-smoke --duration-seconds 8 --repeat-runs 1 --repeat-gap-seconds 0 --wait-timeout-seconds 60`，报告位于 gitignored `local/performance/visible-pet/native-renderer-validation/packaged-smoke-2026-07-03`。`window.json` 记录 root title 为 `z-pet native pet surface spike`、process path 为 release exe；报告记录 `Run mode: production`、`Renderer backend: windows-native-layered`、`Commit / Runtime commit: 9db7398`，关键摘要为 total avg 3D `4.334%`、DWM avg row `2.048%`、z-pet process-tree WebView median / p95 sample `0%` / `2.341%`、z-pet GDI / USER objects `98` / `44`，runner 结束后未发现残留 `z-pet` 进程。该样本只有 `1 run x 8s`，只作为 packaged runner 链路证据，不替代正式发布性能矩阵。
- 截至 2026-07-02，自动证据链已覆盖 dev idle baseline / native 320 / native 640、release-profile dev native idle、一次 action switch 与 repeated action switching soak，人工 dev smoke 已覆盖基础视觉 / 输入 / 拖动 / 右键控制入口 / 退出观察，packaged smoke 已覆盖 Windows 安装包中显式实验开关启用 native renderer 的基础路径。剩余发布验收项集中在多屏 DPI 实机观察，以及新增的 WebView 翻牌动画 native parity 验收。

## Wave 5.5：Flip Transition Parity

目标：补齐 native renderer 对 WebView 主桌宠核心翻牌体验的等价性判断。这个阶段是当前路线的默认化门槛，不是新的产品方向；在通过前，native renderer 只能保持 Windows 实验性低功耗后端，不能默认替换 WebView 主桌宠。

背景：

- 当前 WebView renderer 的切换质感依赖 `.pet-card` front / back 双面结构、`PET_FLIP_TRANSITION_CLASS`、`PET_FLIP_TO_WORKING_CLASS` / `PET_FLIP_TO_IDLE_CLASS` 和 runtime handoff timing。
- 当前 native frame projection 已表达 `idle-loop`、`once-then-idle`、`loop` 和 `flip-handoff` 四类缓存帧播放计划；`flip-handoff` 先覆盖 `idle -> working` 与 `working -> idle` 的 source / target 预烘焙帧，但仍需要自动采样和人工观察确认它足以承接 WebView 的翻牌语义。
- 用户 smoke 已覆盖 native 基础可见性、拖动、右键和退出，但没有把桌宠模式切换时最重要的翻牌动画作为人工观察项。

工作项：

- 明确 native renderer 对翻牌的首版产品策略：等价复现 WebView 翻牌、以预烘焙 transition frame 表达，或明确降级为无翻牌 / 弱化过渡。若选择降级，必须作为实验模式限制写入产品口径，不能进入默认化。
- 扩展 runtime-facing projection 或 adapter command，使 `idle -> working`、`working -> idle`、once action 完成回 idle、loop action 切换等路径能携带翻牌 / handoff intent，而不是只提交目标动作帧。
- 确认 native 翻牌是否需要同时缓存 source frame、target frame、transition timing、return-to-idle timing 与 alpha hit-test source；避免在播放热路径逐帧跨 JS / Rust 传输。
- 对快速连续触发、once action 未完成时再次切换、fallback 过程中用户 show WebView 等竞态定义原子性：不能抽帧、停旧帧、闪出 WebView 或同时显示两个桌宠本体。
- 将 flip 场景纳入 ops runner 或等价手工脚本，至少覆盖 dev、release-profile dev 和 packaged smoke 的可复跑入口。

验收：

- WebView baseline 与 native renderer 分别记录 `idle -> working`、`working -> idle`、`feedback-head-pat -> idle` 和 loop action switch 的视觉表现，人工确认 native 表现不会破坏桌宠切换语义。
- native renderer 在 flip / handoff 期间不出现空白、旧帧停留、反向切换错误、透明边缘破损或点击命中区域明显错位。
- 快速连续触发 flip / once / loop / idle 后，renderer controller 仍保持 one-visible-renderer invariant，fallback 能稳定回 WebView。
- flip validation 的性能采样覆盖至少 `3 runs × 30s / 1s` 或等价 soak；GDI / USER object、timer thread、cached frame resources 不出现单调泄漏。
- 若 native renderer 选择弱化或取消翻牌，产品文档和控制台实验开关文案必须明确这是低功耗实验模式的视觉差异；该状态不能作为 Windows 默认 renderer。

阶段记录（2026-07-03）：

- 已新增 runtime command `toggle-working`，让 `idle -> working` / `working -> idle` 可通过正式 `PetRuntime.dispatch()` 进入 WebView baseline 和 native renderer controller；`src/runtime/pet-runtime.test.ts` 覆盖该命令会触发 WebView 双面 flip class、工作态素材和返回 idle 的 baseline 行为。
- `src/pet-app/native-renderer-frame-projection.ts` 已为 `idle -> working` 和 `working -> idle` 生成 `flip-handoff` plans，manifest 记录低敏 `transitionFromActionToken` / `transitionToActionToken`，并分别携带 source / target visual source；真实素材路径仍不进入 diagnostic manifest。
- `WindowsNativeLayeredRendererAdapter` 已能在 runtime command result 显示切到 working 或从 working 回 idle 时选择 cached `flip-handoff` plan，并复用 layered native surface 的预烘焙 flip frame helper 更新同一 native window；缺少匹配 source token 时仍回到 idle / action-switch 既有路径，避免反向切换错误。
- 已新增 `VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE=idle-working-idle-once-loop-idle` / `nativeRendererValidationSequence=idle-working-idle-once-loop-idle`，先通过 `toggle-working` 覆盖 idle / working flip，再触发 `feedback-head-pat` once、`rest-phone` loop 和 stop 回 idle；repeat 版本为 `idle-working-idle-once-loop-idle-repeat`。
- `ops/run-native-renderer-validation.mjs` 已新增 `--matrix flip-parity-dev`、`--matrix flip-parity-release-dev` 与 `--matrix flip-parity-packaged-smoke`。dev / release-profile dev 矩阵用于采集 native 640 / 30fps 下 flip parity sequence 的 `3 runs × 30s / 1s` 候选证据；packaged smoke 矩阵直接启动显式 `--app-exe` 并记录 production/manual action 采样计划，用于配合人工触发 / 观察安装版 flip handoff；`ops/README.md` 已记录命令和人工观察要求。
- 2026-07-03 dry-run 通过：`npm run ops:run-native-renderer-validation -- --matrix flip-parity-dev --dry-run --output-dir local/performance/visible-pet/native-renderer-validation/flip-parity-dry-run` 写出 run plan，确认 sequence、measurement metadata 和输出路径正确。该 dry-run 只证明 runner 计划链路，不替代正式采样或人工视觉确认。
- Runtime 与 Pet Image Manager 架构文档已回填 `toggle-working`、`flip-handoff` 和 source / target visual source 仍来自同一 image manager / action group material resolution chain 的长期边界。
- 2026-07-03 人工 native flip 观察发现首版 `flip-handoff` 问题：最初 `idle -> working` / `working -> idle` 翻牌不明显，后续 `feedback-head-pat`、`rest-phone` 与回 idle 动作切换仍像直接切图；进一步修正为 native surface 支持 `once-hold-last` 播放模式，flip 帧播完停在目标最终帧，普通 action switch 先提交 source -> target flip，再进入目标 idle / once / loop 帧，避免动作切换绕过翻牌。
- 2026-07-03 二轮人工观察确认动作切换已能看到翻牌，但原实现存在“从左边进、从右边出”的横向漂移感，以及接近匀速导致的僵硬感；已把 native flip 采样调整为原地中心翻，角度曲线改为前后慢、中间快，并让 flip frame duration 对齐 `PET_FLIP_TRANSITION_MS`，不再受 idle `VITE_ZPET_NATIVE_SURFACE_FPS=30` 覆盖而被后续动作帧中途打断。人工结论：当前 native 翻牌已有可接受雏形，证明路线可继续打磨，但灵动度仍低于 WebView 双面 DOM 翻牌，不能把 Flip Transition Parity 视为已通过或作为 Windows 默认 renderer 依据。
- 2026-07-03 三轮调优把 native flip 曲线改为更强的前后慢 / 中段快 bezier，放宽中线压缩并让 flip raster frame 继承 native idle motion 相位，避免翻牌期间完全冻结；人工观察认为这一版“有模有样”，可确认 native 翻牌动画本身有机会达到较好效果。但当前 sequence 仍表现为动作一会停、一会翻牌，action handoff 连续性比较混乱；后续优化重点应转向 source / target 动作帧连续采样、flip 与 loop / once 播放相位衔接，而不是继续只调单段 flip 参数。

## Wave 6：User-Facing Enablement

目标：在正式后端稳定后决定用户如何启用。2026-07-03 MVP 决策后，本阶段暂停进入默认化产品路线；Flip Transition Parity 与动作 handoff 连续性未通过前，只能保留显式实验开关或开发验证入口，不能推进 Windows 默认启用或低功耗 profile 自动切换。

候选策略：

- 默认仍 WebView，Windows 设置中提供实验性“原生低功耗桌宠渲染”开关。
- Windows 低功耗 profile 后续可选择自动尝试 native renderer，失败回 WebView；该策略必须作为显式产品决策落地，不能让现有 `performancePowerMode=low-power` 在无提示下改变 renderer backend。
- 后续经过 release 包、更多机器验证、多屏 DPI 实机观察和翻牌 parity 验收后，再讨论 Windows 默认启用。

验收：

- 用户可以明确知道当前是否使用低功耗 native renderer。
- 切换 renderer 不丢失套组、位置、缩放或控制入口。
- 失败 fallback 不需要用户手动恢复。
- 若 native renderer 尚未通过翻牌 parity，用户可见入口必须保持实验性表述，不能暗示它是 WebView 主桌宠的完整替代。

阶段记录（2026-06-28）：

- 已新增 app-scoped `PetPreferences.rendererPreference`，默认 `webview`，当前只接受 `webview` 与 `windows-native-layered-experimental`；非法或旧数据回退 WebView。
- `PetPreferencesService.setRendererPreference()` 已提供局部写入入口，保存候选会在后续偏好写入中保留该字段；该偏好不进入 suite-scoped data，也不随 `.zpet` 套组导出。
- renderer backend resolver 已把 `windows-native-layered-experimental` 映射到内部 `windows-native-layered` backend；dev env / query override 仍只在 Windows Tauri dev runtime 生效，用户显式实验偏好则可在 Windows Tauri packaged runtime 生效；`performancePowerMode=low-power` 继续不会隐式切换 renderer。
- 主桌宠启动时会把初始 `rendererPreference` 传给 native renderer controller；当前阶段不做运行中即时切换 renderer，控制台高级页的实验开关会显式提示“重新打开主桌宠后生效”。
- 控制台高级页已新增“Windows 原生低功耗渲染”实验开关：用户可以在默认 WebView 与 `windows-native-layered-experimental` 之间显式切换，设置通过 `PetPreferencesService.setRendererPreference()` 落盘，并由单测覆盖双向切换与 toast 提示。
- Preferences 架构文档已回填 `rendererPreference` 与 `performancePowerMode` 的 app-scoped 边界：它们不拥有套组、动作组、素材、缩放、位置或 fallback 清理逻辑。

## 长期文档回填

Wave 0-3 稳定后，需要同步：

- `docs/architecture/host-shell-windowing.done.md`：记录 Windows native renderer、窗口层级、host visibility、tray / shortcut 语义和 fallback。（已回填）
- `docs/architecture/runtime/pet-runtime.done.md`：记录 runtime 如何把动作语义投影到 renderer adapter。（已回填；2026-07-03 已补 `toggle-working` / `flip-handoff`）
- `docs/architecture/state/control-surface.done.md`：记录 native 右键入口、控制台、resize 和 WebView 菜单的职责。（已回填）
- `docs/architecture/assets/pet-image-manager-design.done.md`：如果 frame projection 稳定依赖 image manager 或新增 frame manifest。（已回填；2026-07-03 已补 flip handoff source / target visual source 边界）
- `docs/design/desktop-pet-ui-design.md`：如果 native renderer 可见质感、边缘或动效有平台差异。（已回填 renderer 承载边界；真实平台视觉差异仍需随 release smoke 追加）
- `docs/development/done/2026-06-26-windows-native-pet-surface-spike.md`：在 roadmap 不再依赖 spike 正文作为 active 验收记录、Wave 0-1 的正式合同已承接 Go 证据、并完成长期文档回填后移入 `done/`；移动时同步更新 `docs/development/README.md` 和仍引用该路径的 development 文档。

阶段记录（2026-06-28）：

- Runtime、Control Surface、Pet Image Manager 与 Desktop Pet UI 设计文档已回填 native renderer 正式化边界：native renderer 只消费 runtime projection / image manager snapshot，不建立第二套行为、素材或 UI 语义；控制入口保持独立控制台、系统 presence 和显式实验开关；无法等价表达的 native 动作需要受控 fallback 或记录平台差异。
- `docs/development/done/2026-06-26-windows-native-pet-surface-spike.md` 已移入 `done/`，作为 Go 证据、首轮性能摘要和 spike 决策背景保留；本路线只保留 post-MVP native renderer 重启所需的后续判断与开放问题。

## 当前开放问题

- frame projection v0 是否继续由前端 rasterize，还是 Rust 侧直接解码 PNG/WebP / spritesheet。
- native renderer `flip-handoff` 已有原地翻牌雏形，第三轮人工观察确认单段翻牌效果有机会达到较好水平；但 action handoff 仍有“先停、再翻、再恢复”的混乱衔接感。MVP 不继续把每个动作手调到 native parity；post-MVP 若重启，需要把 source / target 动作帧和 loop / once 播放相位纳入自动采样 / 烘焙，再补正式 `flip-parity-dev` / `flip-parity-release-dev` 采样，未通过前仍不能进入默认 renderer。
- native renderer 首版产品化策略已暂缓到 post-MVP：当前保留独立 experimental renderer 开关 / 开发入口，不接入默认低功耗 profile 自动切换。
- 完整本体右键菜单是否值得恢复，还是右键打开控制台已经足够。
- native surface 的位置是否复用主 WebView window state，还是建立 renderer-specific shell state。
- 多宠物或聊天 companion stage 是否永远不进入 native renderer，还是作为 post-MVP 方向单独评估。
- packaged validation 是否需要 isolated app data / WebView data root：2026-07-03 首版 runner 只支持显式 `--app-exe` 与调用方预先准备的偏好；由于 packaged rendererPreference 当前由 WebView localStorage / app data profile 承载，自动预置实验偏好需要后续设计 validation profile、`--use-existing-app-data` opt-in 和低敏 before / after preference summary。
- packaged action-switch / soak 是否需要自动化：2026-07-03 决策为暂缓，继续用 dev / release-profile dev action-switch 与 repeated soak 作为自动证据，packaged 发布前优先补人工 action smoke；只有 packaged idle smoke 暴露安装包专属问题或发布门槛要求自动 action soak 时，再设计 packaged-safe validation command、IPC 或独立 internal build flavor。
