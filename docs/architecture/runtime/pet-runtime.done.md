# Pet Runtime

> 状态：done
> 维护人：qzq
> 最后更新：2027-01-02（点击分流、触点轻弹和摸头短片）
> 更新触发：Runtime Action DTO 与带 generation 的 snapshot commit 收敛；动作模板 once / loop 语义、默认候选或退休 ID 失效边界变化；桌宠视觉缩放改为按套组 idle alpha bounds 校准；projection contract、stage base-size owner 与动作 authoring preview owner 收敛
> Verified: 2027-01-02
> Code-Anchor: `src/runtime/pet-touch-bounce.ts#createPetTouchBounce`
> Code-Anchor: `src/pet-app/first-meeting.ts#createPetFirstMeeting`
> Code-Anchor: `src/suite/pet-action-line-timing.ts#petActionLineAt`
> Code-Anchor: `src/pet-action-line-bubble.ts#layoutPetActionBubble`
> Code-Anchor: `src/pet-app/desktop-pet-interactions.ts#createDesktopPetInteractions`
> Code-Anchor: `src/pet-app/pet-interaction-observation.ts#createPetInteractionObserver`
> Code-Anchor: `src/runtime/pet-clip-player.ts#prepareClip`
> Code-Anchor: `src/runtime/pet-material-playback.ts#createPetMaterialPlayback`
> Code-Anchor: `src/runtime/pet-clip-resolver.ts#resolveClip`
> Code-Anchor: `src/pet-app/runtime-clip-source.ts#createRuntimeClipSource`
> Code-Anchor: `src/runtime/pet-hover.ts#createPetHover`
> Code-Anchor: `src/pet-app/pet-hover-quick-actions.ts#createPetHoverQuickActions`
> Code-Anchor: `src/runtime/pet-runtime.ts#dispatchClickAtPoint`
> Code-Anchor: `src/runtime/pet-runtime-projection.ts#PetRuntimeProjection`
> Code-Anchor: `src/runtime/action-preview-session.ts#createActionPreviewSession`
> Code-Anchor: `src/pet-app/preferences-snapshot.ts#createPetAppPreferencesSnapshotController`
> Code-Anchor: `src/pet-app/preferences-snapshot.ts#applySnapshot`

## 职责

`Pet Runtime` 负责决定桌宠“现在是什么状态、接下来要切到什么状态、应该展示哪套素材”。

它是桌宠行为层的单一事实来源，当前拥有：

- 模式切换：`idle`、`working`、`rest-*`、`feedback-*` 与 `expression-*`
- 翻转切换请求与可见素材语义输出
- 空闲后的自由活动循环与回退
- 点击反馈、右键菜单电话反馈、AI 表情 / 动作组触发、聊天 presence feedback 与回退
- 动作组、trigger binding、可用动作模式、动作时长与选中动作模板的运行时投影消费
- 基于指针位置的交互性同步
- 运行时配置变更后的重新调度
- 可见基础态的 idle animation driver：在没有 applied action 接管 motion layer 时，按 performance profile 维持低频但持续的生命感

## 当前代码位置

- `src/runtime/pet-runtime.ts`：运行时核心实现
- `src/runtime/pet-scheduler.ts`：空闲后自由活动触发、rest target candidate、持续时间与 return timer 管理
- `src/runtime/pet-orchestrator.ts`：把 scheduler / user / AI / control command intent 组织成 transition plan
- `src/runtime/pet-runtime-renderer.ts`：把运行时给出的视觉结果落到 DOM 与双面翻牌结构上
- `src/runtime/pet-runtime-material-selector.ts`：每个运行时实例持有一份分动作组的素材洗牌。优先使用可用的指定素材，缺失时按原有池抽取，旧单素材兼容路径沿用已解析视觉。独立试演使用自己的运行时实例和素材池状态。
- `src/runtime/pet-material-playback.ts` 管理选中素材的播放序号、短片准备、静图回退和终态。由 `pet-clip-resolver.ts` 校验已选绑定与资源版本，`pet-clip-player.ts` 负责帧时钟和分页。
- `src/pet-app/runtime-clip-source.ts` 编译套组短片、可用绑定、静息图与已解析分页来源，供桌面和独立试演使用。
- `src/runtime/pet-performance-profile.ts`：定义跨平台 performance profile，当前承接基础 idle motion 的目标帧率 / 幅度参数、profile power mode 与主桌宠视觉效果降级策略
- `src/runtime/pet-idle-animation-driver.ts`：驱动没有 applied action 时的基础持续生命感，把节奏写入 motion layer CSS 变量，并在 detach / hidden / shell rendering inactive 时清理 frame
- `src/runtime/pet-motion-lifecycle.ts`：管理 applied action 的 live playback mode、once completion timer、stale completion token 和完成回调
- `src/runtime/pet-motion-contract.ts`：定义 motion preset、handoff metadata、canonical motion layer、once duration 和 runtime action validation
- `src/runtime/pet-runtime-contract.ts`：运行时命令和默认节奏配置
- `src/runtime/pet-runtime-projection.ts`：runtime-facing projection data shape；suite / preferences 到该 DTO 的投影过程由应用 adapter 编译
- `src/suite/pet-action-capability-registry.ts`：动作能力 token、名称、trigger 映射及 route diagnostics lookup。情绪降级顺序由 `src/chat/pet-chat-action-runtime-adapter.ts` 持有
- `src/runtime/pet-state.ts`：模式类型与基础状态工具
- `src/runtime/pet-stage-viewport.ts`：嵌入式桌宠舞台的纯 viewport fit contract，输入为外部可用矩形、subject base size、visual bounds、insets、min/max scale 和 anchor，输出 scale、subject frame、offset、visual rect 与 overflow / unfit 诊断事实
- `src/runtime/pet-stage-diagnostics.ts`：stage fit trace、layout health snapshot、最近 100 条 ring buffer 与低敏 diagnostics copy；只记录白名单 CSS 变量和结构化 rect 数值，不记录素材 URL、data URL、本机路径、聊天正文或 provider payload
- `src/asset-store/pet-appearance.ts`：按模式解析素材；`src/pet-appearance.ts` 仅保留旧路径兼容 re-export
- `src/runtime/pet-feedback-target.ts`：点击反馈语义判断
- `src/runtime/pet-stage.ts`：把运行时结果渲染到舞台
- `src/runtime/pet-hit-test.ts`：alpha raster 缓存、失败诊断与重试、同步和异步命中查询
- `src/runtime/pet-hit-test-geometry.ts`：可见图片的二维逆变换与保守几何校验
- `src/asset-store/pet-geometry.ts`：视觉边界和缩放相关几何数据
- `src/asset-store/pet-visual-scaling.ts`：从套组基准 idle 素材推导可见高度校准比例、可见包络与脚底锚定变换
- `src/pet-app/runtime-projection.ts`：把 suite / preferences / canonical routes 投影成 editor 兼容视图、trigger bindings 与 selected applied actions；返回 `src/runtime/pet-runtime-projection.ts` 拥有的 runtime-facing shape
- `src/pet-app/runtime-action-adapter.ts`：把 editor 投影单向编译为 `PetRuntimeActionGroup` DTO；`src/pet-app/runtime-preferences.ts` 以单一带 generation 的 `PetRuntimeSnapshot` 提交运行时
- native-renderer-frame-projection（2026-08-28 已剔除）：把 runtime projection 与 image manager snapshot 转成 Windows native renderer 可缓存的 idle / once / loop frame plan 与低敏 manifest
- native-renderer-controller（2026-08-28 已剔除）：在 native renderer 接管 host visibility 时，把 runtime command result 转交 adapter，并暂停 / 恢复 WebView runtime rendering activity

## 输入与输出

### 输入

运行时当前主要接收以下输入：

- 来自控制面的命令，例如刷新休息循环、更新节奏配置、更新素材、播放动作组、打开或关闭右键菜单反馈姿态
- 来自应用状态 / 偏好设置边界整理后的配置，例如 `schedulerConfig`、appearance config、divider config、trigger bindings、action groups、free activity action groups
- 来自宿主环境的上下文，例如窗口交互状态、鼠标位置、命中检测结果
- 来自渲染边界的点击位置语义，例如头部反馈区或下半身反馈区

运行时装配层先把偏好 / suite 事实编译为 `PetRuntimeSnapshot`。snapshot 内包含 scheduler、duration overrides、canonical route 编译后的 trigger targets、action capability diagnostics、runtime action groups、free-activity pool、模板定义、appearance、短片来源和 generation。`commit-snapshot` 以 generation 拒绝过期提交，并按上一次已提交的 scheduler 配置应用 A→B→A 回滚。runtime 不读取 preferences JSON 或 editor action-group model，editor model 只在 `runtime-action-adapter` 这一条单向边界出现。

`PetRuntimeProjection` 位于 `src/runtime/pet-runtime-projection.ts`。runtime preview 以类型引用 suite 动作组、route diagnostics 与动作能力契约，保留试演的内存编辑覆盖。 `src/pet-app/runtime-projection.ts` 持有 suite / preferences 到该 shape 的编译实现，供桌宠、聊天舞台、控制台和动作试演复用。预览 DTO 收敛的重启条件见 [ZP-2026-0185.5](../../tasks/deferred/ZP-2026-0185.5-runtime-preview-projection-contract.md)。

route projection 对单路由、多目标 pool、缺失 / inactive group、idle anchor 和 malformed route 都输出结构化 `actionRouteDiagnostics`。idle group 只能作为回退锚点，不能成为 runtime action target；sanitizer 在保留兼容 DTO 形状的同时，通过带诊断的内存边界把 malformed entry 传给 projection，capability registry 复用同一份诊断。套组包的 v3 / v4 manifest 共用 action groups v2 / routes v1，坏输入由导入边界拒绝或进入诊断。

当前与动作组相关的 runtime command 主要包括：

- `play-action-group`
- `stop-action-group`
- `renew-action-group-presence`
- `toggle-working`
- `update-trigger-bindings`
- `update-action-groups`
- `update-free-activity-action-groups`
- `update-available-action-group-modes`
- `update-selected-applied-actions`
- `update-rest-duration-overrides`
- `update-feedback-duration-overrides`

`PetRuntime.dispatch()` 返回结构化 `PetRuntimeCommandResult`。这让 AI chat action / presence bridge 可以区分“adapter 已接受请求”和“runtime 实际接受或忽略命令”：

- `accepted`：runtime 已接受命令，并返回当前 mode、可选 actionToken / actionGroupId 与低敏 snapshot；
- `ignored`：runtime 没有执行命令，例如 `play-action-group` 指向当前没有可用素材的 action group；
- `failed`：保留给后续 runtime command 异常场景的结构化失败形态。

调用方仍可以像过去一样只 `await` 命令完成；返回值主要服务本机诊断和多窗口链路观测，不要求普通 UI 直接展示。

### 输出

运行时当前主要产出两类结果：

- 行为语义结果，例如模式切换、反馈目标、当前 visual slot
- 对运行时渲染器的视觉切换请求，例如是否翻牌、切到哪个 visual slot、当前 applied action 与 live playback mode
- 对基础 idle motion driver 的启停请求，例如 applied action 存在时暂停基础 motion，没有 applied action 时恢复 profile 控制的持续 motion
- 对宿主可见性的渲染活动同步，装配层通过 `PetRuntime.setRenderingActive()` 告知主窗口隐藏或恢复，供基础动效和自由活动生命周期使用
- 对窗口交互性的同步请求，例如是否忽略鼠标事件
- 最近一次低敏诊断快照，可通过 `getDiagnosticSnapshot()` 或 `dispatch()` 结果读取；字段包括 mode、visualSlot、actionToken、actionGroupId、appliedActionId、assetKey、assetSrcKind 和 updatedAt，不暴露本机完整素材路径
- 对 Windows native renderer adapter 的动作切换输入。装配层只转交 `PetRuntimeCommandResult` 和 runtime-facing frame projection，runtime 不知道当前是否由 WebView DOM 或 native layered window 承载可见桌宠

## 不应承担的职责

以下内容不应进入运行时：

- 右键菜单和设置入口的展示
- 独立控制台窗口的 UI
- 偏好设置的存储读写细节
- 跨窗口共享配置的同步策略
- 双面翻牌 DOM class 与图片节点同步细节
- resize overlay 的视觉框架测量与 CSS 变量写入
- 聊天窗口、动作预览或图库预览的外部容器布局策略；这些 surface 只应把可用矩形和 visual bounds 交给 `PetStageViewport`，不应让 runtime 行为层理解 rail/sidebar/window CSS
- stage diagnostics 的普通用户 UI；diagnostics 只作为 debug / 本机排障能力保留，并必须遵守低敏字段白名单
- Tauri 窗口 API 的直接封装
- Windows / Mac 的平台识别细节；runtime 只消费由装配层传入的 performance profile，不自行推断 `isWindows`
- Windows DComp surface 选择、host visibility、DPI / 位置同步或 fallback 清理；这些属于 `src/shell/native-pet-surface-spike.ts` 与 host shell 边界
- AI provider 通信和响应协议

## 当前边界判断

### 桌宠可见主体缩放

用户的 `petScale` 乘以套组基准 idle alpha bounds 推导出的视觉变换；校准目标是 400 逻辑像素可见高度，底部中心固定。运行时只校准一次套组基准，动作槽位复用同一倍率，不按每帧 alpha 高度归一化。校准后的可见宽 / 高包络与固定 subject frame 分开计算，窗口布局、屏幕可用上限、主桌宠与独立缩放编辑器使用相同包络。小窗先扩到包络范围，覆盖层直接在工作区内应用图片变换；图片的二维平移和缩放由 `pet-hit-test-geometry.ts` 逆变换回源图坐标。

基准 alpha geometry 不可用时不应用视觉变换和校准包络，继续使用旧的 `object-fit: contain` 布局。几何 pending 时保留确定性旧布局，校准和窗口包络完成同步后再恢复几何框与 hit-test 对齐。套组切换重新从新 idle 素材推导校准，不能沿用上一套组的倍率。

当前 `src/runtime/pet-runtime.ts` 已经收敛为运行时核心：它继续装配调度器、编排器、applied action lifecycle、命中同步与运行时命令，但把 DOM 细节收敛到了 `src/runtime/pet-runtime-renderer.ts`，把 once action 完成计时收敛到了 `src/runtime/pet-motion-lifecycle.ts`，把点击区域解释收敛到了 `src/runtime/pet-feedback-target.ts`。后续如果新增行为规则，应优先扩展运行时契约、scheduler、orchestrator 或 lifecycle helper，而不是回到装配层或渲染层里用零散 DOM 逻辑硬接。

基础 idle motion 当前由 `src/runtime/pet-idle-animation-driver.ts` 承接。它不是新的行为状态，也不改变 `PetMode`；它只在当前渲染没有 applied action 时，根据 `src/runtime/pet-performance-profile.ts` 写入单一 `--pet-idle-transform` motion layer CSS 变量，保持可见桌宠的持续生命感。动作组和 applied action 仍然优先拥有 motion preset 对应的 layer；只要 `data-pet-effect-presets` 存在，基础 idle driver 的 CSS selector 不参与竞争。driver 必须同时响应 DOM `visibilitychange` 与 shell-level rendering-active 信号：前者覆盖浏览器 / WebView 页面可见性，后者覆盖 Tauri 原生 `window.hide()`、托盘和快捷键路径。`setRenderingActive(false)` 只清理 idle frame 与 CSS 变量，不清空 scheduler / mode / applied action 语义；恢复为 true 后，如果仍处于可见基础 idle 条件，则继续按 profile 调度。平台差异只来自装配层传入的 profile：Windows 默认 `30fps`，Mac / Linux / Browser 默认保持 neutral `60fps`。用户可通过 `PetPreferences.performancePowerMode` 请求低功耗；主桌宠装配层用 `createPetPerformanceProfile(platform, { powerMode })` 解析最终 profile，并在偏好变化时通过 `runtime.setPerformanceProfile(profile)` 即时更新 idle driver policy 与当前 applied action 渲染。Windows production 测量可以通过 Host Shell 暴露的本次启动诊断 override 临时请求 `low-power`，但这个 override 只影响装配层传入的最终 profile，不写入 `PetPreferences`，控制面仍显示用户真实保存的性能模式。Windows 与 Mac 会实际进入 `low-power`：Windows 降到 `15fps` 和更低 idle 幅度；Mac 首版实验降到 `30fps` 和较低 idle 幅度，并允许 dev-only `VITE_ZPET_IDLE_EXPERIMENT=continuous-24fps` 做 24fps 对照采样。两端都会通过装配层写入 `.pet-stage` 的 `data-pet-performance-power-mode` / `data-pet-visual-effects` 触发主桌宠表面的轻量视觉降级；默认路径不进入低功耗，也不把平台识别逻辑下放给 runtime。

ZP-2026-0204 验证了 macOS 主桌宠的 WAAPI 候选。隔离 release 构建通过 `idle-breathing-experiment` Cargo feature 在可见动作层驱动 `transform`，点击、翻面和隐藏时取消该动画。m6 在 60 Hz 和默认性能档下，WAAPI 将宿主和 WebKit 进程的平均 CPU 时间从 185.77 ms/s 降至 23.65 ms/s，系统级 GPU 使用率与 rAF 的样本范围重叠。维护者使用内置猫娘小 Z 完成视觉验收。[ZP-2026-0204 实测与验收](../../tasks/done/ZP-2026-0204-idle-breathing-driver-comparison.md)

ZP-2026-0207 验证了 macOS 上用 NSH 0.9.0 原生窗口承载内置小 Z 空闲路径的可行性。纯 Rust 根组件嵌入最小 AppKit 宿主后，透明浮层、alpha 轮廓命中、拖动、680 ms 翻牌和呼吸通过维护者实机验收；alpha 命中和点击判定由 AppKit 侧完成，没有复用 NSH 自带的命中与拖动路径。m6 在 60 Hz 和默认性能档下，纯呼吸的原型进程 CPU 时间为 10.53 ms/s，同场 WebView WAAPI 为 24.51 ms/s；计入 WindowServer 合成后为 98.33 对 219.65 ms/s。原型进程的 interrupt wakeups 更高，为 84.4 对 32.6 次/秒，能耗没有测量。原型只覆盖固定角色的空闲路径，最低 macOS 14，不改变当前运行时；是否做宿主集成对照由维护者裁决。[ZP-2026-0207 实测与路线建议](../../tasks/done/ZP-2026-0207-nsh-native-pet-window-spike.md)

ZP-2026-0208 在同一 M6、60 Hz、默认性能档下开启小 Z 自由活动，三对隔离 release 样本的可见 CPU 均值从 195.41 降至 35.21 ms/s。隐藏时 WAAPI 动画取消，显示后只恢复一个实例，隐藏段两种驱动的 CPU 均值均约 16.7 ms/s。真实桌宠右键隐藏、菜单栏状态项恢复与连续翻面观感均通过维护者实机复核，任务结论支持将 WAAPI 用作 macOS 主桌宠默认性能档的驱动。[ZP-2026-0208 实测和复现步骤](../../tasks/done/ZP-2026-0208-macos-waapi-idle-motion-validation.md)

ZP-2026-0209 在主桌宠装配层为 macOS 小窗默认档选择 WAAPI。`src/runtime/pet-idle-animation-driver.ts` 在可见动作层创建 Web Animation。可见层缺失、API 不可用或创建抛错时启动单个 rAF 循环。页面或宿主隐藏、动作接管和卸载会清理驱动，WAAPI 路线也在翻面期间停止，落面后从当前可见层接回。低功耗、其他平台和未启用 WAAPI 策略的舞台沿用 rAF。运行中切档时先停止原驱动并清理位姿，再按新档位启动。本机诊断在 macOS 主窗默认档的显隐边界记录驱动和动画实例数。[ZP-2026-0209 实现与普通 release 复验记录](../../tasks/done/ZP-2026-0209-macos-waapi-idle-motion-adoption.md)

按 [ADR 0017](../../KB/decisions/0017-webview-single-display-overlay.md)，macOS 和 Windows 默认使用 WebView 单屏工作区覆盖层，保留[小窗回退](../host-shell-windowing.done.md#默认覆盖层与小窗回退)，暂缓 NSH 迁移。小窗与覆盖层在 `src/pet-app.ts` 共用 `createMountedPetRuntime`，复用套组、动作编排和聊天反馈。覆盖层在页面内更新角色锚点，同屏拖动无需移动系统窗口。

`src/pet-app/idle-renderer-selection.ts` 为覆盖层沿用 0212 验收的 rAF 驱动。macOS 小窗默认性能档仍使用 WAAPI，低功耗档和 Windows 沿用 rAF。仅隔离 overlay 开发实例设置 `VITE_ZPET_OVERLAY_IDLE_AB=1` 时显示驱动 A/B 控件，允许把 rAF 切回 WAAPI 复核。取舍依据和运行入口见 [ZP-2026-0212](../../tasks/done/ZP-2026-0212-single-display-pet-overlay-spike.md)。

ZP-2026-0213 在同一 M5 Pro、120 Hz 单屏 overlay 上对照了 NSH 原生 60 Hz、WebView WAAPI、rAF 60 与 rAF 30 四条静息路径。三轮 25 秒资源采样中 NSH 的进程 CPU 能耗代理与足迹最低（14.9 ms/s、87.3 MiB，对照 WAAPI 102.3 ms/s / 138.0 MiB、rAF 60 193.2 ms/s / 304.3 MiB）；320 × 440 舞台逐帧探针显示 WAAPI 换帧率最高（92.7/s）但间隔不规则，rAF 60 只送出约 39.6/s，NSH 以 60.1/s 最稳。维护者主观与交互评审同序：感知顺畅度跟随换帧间隔的规律性而非帧率本身，NSH 与 rAF 60 观感、交互同为第一梯队，WAAPI 最卡，rAF 30 次之；NSH 的缺口是动作衔接不如 WebView 丝滑。长期渲染方向由维护者裁决，2026-12-17 决定暂不选定，本结论留作后续依据。[ZP-2026-0213 对照实验](../../tasks/done/ZP-2026-0213-compare-nsh-and-webview-idle-animation.md)

2026-12-18，维护者决定启动 [ZP-2026-0214 NSH 桌宠原生运行时迁移与宿主集成验证](../../tasks/deferred/ZP-2026-0214-nsh-pet-runtime-roadmap.md)。[动作衔接](../../tasks/done/ZP-2026-0214.1-nsh-action-handoff.md)通过实机评审。[宿主集成实验](../../tasks/done/ZP-2026-0214.2-nsh-tauri-host-integration.md)复用了小 Z 的动作逻辑，跳过主 WebView，控制台、快捷输入和聊天仍按需创建。M6 上持续呼吸时，原生覆盖层的进程 CPU 和内存均低于 WebView rAF 覆盖层，相对 WAAPI 小窗则内存较低、CPU 和唤醒较高。原型未接入真实套组和完整行为调度。2026-12-24，维护者暂停 NSH 迁移。

套组的 `idleMotionStyle` 只影响无 applied action 时的基础动效。`vertical` 将平台性能 profile 的旋转幅度设为零，保留同 profile 的位移、缩放、周期与帧率。字段缺省时使用呼吸轻摆。主桌宠通过套组快照更新该选项，聊天舞台与套组预览各自消费所展示套组的选项。应用内置小 Z 的官方记录缺省 `vertical`，用户在本机的选择存于 `PetPreferences.builtinIdleMotionOverride`；桌面运行时快照、聊天舞台、套组卡片预览与蓝图试演都经 `resolveSuiteIdleMotionStyle` 按「本机覆盖 → 套组字段 → 呼吸轻摆」取值，用户套组不受该覆盖影响。[应用内置默认桌宠边界](../state/builtin-default-pet.done.md#运行时投影)

套组卡片静息预览复用同一个 driver，基于同平台 `idleAnimation` profile 与卡片对应套组的静息选项计算动效和几何余量，并按 suite identity 提供可选的归一化 phase offset。预览 controller 只在图片就绪、卡片可见且未触发省电 / reduced-motion / document-hidden 降级时 attach driver；离开条件或卸载时清除 animation frame 与 transform。它将 `appliedAction: null` 作为纯展示输入，不创建或修改 runtime、scheduler、套组动作选择或当前主桌宠状态。

### 桌面点击与轻弹

主 WebView 先检查手势、拖动抑制、控件与当前可见轮廓。翻面期间穿透。静息、呼吸或静息悬停时，按现有分区解析绑定。首次受理在触点显示亮线，并选择一次动作和素材。无绑定时结束本次处理。初次见面的问候和摸头邀请通过 `allowPetClicks` 允许用户提前回应。

首帧准备、已有动作、工作姿态或说话租约占用期间，点击只叠加[轻弹](../../../src/runtime/pet-touch-bounce.ts)。分流发生在打断调度、清计时和抽取素材之前，保留当前播放序号、画布和回落时刻。真实触摸发起的回应仍在播放时，同入口连点可沿用原 `playbackId` 发送 `touch-repeat`。桌面互动只在相邻 450 ms 内合并，按最后一次触摸重检静默窗口，每轮发言至多一次。其他活动的轻弹只影响画面。键盘激活在上半区居中确认，和程序派发一样不产生可信触摸。

点击绑定到用户反馈的摸头槽时，选中启用的静息衔接短片就并行准备首帧、淡出悬停并收回呼吸。可见后按片长播放一次，停用、限制动态、静息不匹配或首帧不可用时，沿用本次素材的代表图与静图计时。摸头短片使用触摸单句。换宠、隐藏和卸载会清理轻弹与亮线。参数快照只改轻弹时，下一次触碰读取新值。[桌宠设计](../../design/desktop-pet-ui-design.md#触摸反馈) · [验收](../../tasks/done/ZP-2027-0004-pet-touch-bounce.md)

### 自由活动短片

WebView 先按自由活动路由抽取动作组，再在组内轮换素材，最后决定该素材走短片还是代表图与模板。小 Z 默认模板和自定义套组共用这条路径。自由活动组的短片只在自动活动和蓝图指定试演时解析。点击复用自由活动组时，与即时活动、悬停、工作、说话和聊天舞台一样使用静图。[素材绑定](./pet-action-group-contract.done.md#3-visual-contract)

自动自由活动抽到带启用短片的素材时，素材是 clip-only：短片不可用（低功耗、减少动态效果、静息图不匹配、首帧准备失败或解码失败）就取消本次活动并回到静息，不再用同一素材的代表图替代。只有未绑定或已停用短片的素材才沿用代表图、模板和普通计时。本机限制包括低功耗、减少动态效果和桌面渲染模式的支持范围。显式试演在独立运行时指定素材与表现，仍会检查资源、低功耗及减少动态效果。准备、可见和终态以 `playbackId` 关联，首帧落到可见面才发出 `visible`，静图回退沿用同一次播放序号。

静息衔接核对静息图原始字节摘要及当前可见面，等第 0 帧准备好后收回呼吸，在原面播放并恢复呼吸。翻牌演出通常翻入首帧，也可用 `entryIdleSha256` 标明首帧对应的静息图。500 ms 内核对成功且原面就绪时收回呼吸直接起播，超时、换图或未就绪则照常翻入。两种入场均在首帧可见后起算片内时钟，从最后一帧翻回目标，由编排器处理回落。播放中暂停基础呼吸和模板，片长由有效帧数决定。中途失败保留最后可见画面交接。进出场见[双面卡片约定](../../design/desktop-pet-ui-design.md#31-flip-transition-is-a-core-identity)。

自动活动中点击角色只产生轻弹。拖动、菜单、缩放、回复接管、换宠或隐藏会中止活动短片。停用自动播放或活动、解绑、换资源或切到低功耗 / 减少动态效果也会撤销当前片段。运行时取消读取、释放解码位图并丢弃过期回调。宿主隐藏 WebView 时 `document.hidden` 可能仍为 `false`，`syncClipVisibility()` 同时核对两侧。任一方隐藏就停止本次自由活动等待和播放，双方恢复且符合静息条件后重新等待完整间隔。

`pet-clip-player.ts` 准备时只请求首个目标帧所在页。桌面和整段试演从首页开始，指定句首试演直接解码该毫秒所在页。开播后预读下一页，按首帧可见后的实际时间以 24 fps 选帧，保留末帧绘制机会，跳页或取消时释放旧页及迟到的位图。`pet-clip-assets.ts` 的 `decodePage` 同时返回位图和该页轮廓。缓存未命中时从同一位图的 alpha ≥ 128 像素派生轮廓，按摘要缓存、按最近使用顺序淘汰。每次绘制同步提交该帧轮廓，沿用现有指针采样和几何映射。翻面中按保守规则穿透。[分页预算](../assets/pet-clip-package.done.md#页时钟和预算)

### 画面进度与桌面台词

[素材播放](../../../src/runtime/pet-material-playback.ts)用 `playbackId` 关联 `started → visible → progress* → finished`。`started` 先登记来源、组与素材，`visible` 指明实际显示静图还是短片。短片的 `visible.atMs` 给出首个可见画面的起始毫秒。指定句首试演和该请求的重播从句首开始，编辑器的「重播短片」从 0 开始。翻面结束前的解码、隐藏面和预加载均不推进台词。正常播放绘制成功后按 `ceil(frame × 1000 / fps)` 提交毫秒进度，片尾保留最后一个有效毫秒。试演允许暂停、按毫秒定位与恢复，拖动后按目标画面重新计算字幕。桌面保持单调，跨时点只显示当前有效句，重复帧和迟到的旧序号不能重播。[短片播放器](../../../src/runtime/pet-clip-player.ts) · [隔离试演](../../../src/runtime/action-preview-session.ts)

`visible.durationMs` 由播放方给出。短片使用解析后的片长。定时静图使用调度或点击回落计时的剩余时间，包含本次随机偏移并扣除翻牌、加载耗时。缓存命中的静图在微任务里取值，让本轮有时间安装回落计时。静图和触摸短答等气泡定位就绪才开始单调计时，最多 3000 毫秒，已知剩余时间更短时随动作结束。减少动态效果时静图整句直显。

[排字计划](../../../src/suite/pet-action-line-timing.ts)在开演或修改草稿时按扩展字素簇编排，桌面和蓝图按时间取可见前缀。首字随句首出现。相邻指定字之间按普通字 50 毫秒、停顿标点 250 毫秒的相对权重分配，连续省略号各占一拍。末个指定字之后恢复默认节奏，尽量预留 600 毫秒阅读，时间不足则等比压缩余字间隔，最短时随该字一起显示。无指定字时从句首按同样方式自动排字。与快捷回复共用[分字和节拍](../../../src/suite/pet-speech-rhythm.ts)，动作继续由原播放持有。

短片每句的可见区间从 `atMs` 起，至句首加 3000 毫秒、下一句起点与片尾的最早者之前。仅用绘制进度取样，解码等待时停字，定位迟到时直接呈现最新有效前缀，跳过已过期的句子。以 24 fps 的 2800 毫秒为例，手动定位显示该毫秒的台词，正常播放首个到达点为第 68 帧的 2834 毫秒。试演的倒拖、重播和暂停改字均按当前画面重新取样。[实机验收](../../tasks/done/ZP-2026-0240-pet-action-line-timing.md)

按本次素材和短片取得序列，用排字计划的 `cueIndex` 取同一句的 `bubblePlacement`。省略位置时桌面自动找脸，试演显示底部字幕。编辑器用过滤后的有效序列播放并保留到草稿原行的映射。逐字时点有误时仅回退排字。坐标只供显示，宿主按相同字段规则校验整段台词，确认和聊天上下文只使用原句与画面进度。[字段约定](../../product/开放桌宠包格式.md#v4-动作短片) · [宿主校验](../../../src-tauri/src/commands/pet_interaction/materials/action_text.rs)

手动句读取可见面 `canvas.pet-clip` 对齐和缩放后的完整矩形 R，按 `(R.left + x × R.width, R.top + y × R.height)` 投影中心与尾尖，单位为逻辑像素。桌面和试演共用[全文测量与布局](../../../src/pet-action-line-bubble.ts)。从全文中心向尾尖求圆角轮廓交点，以此固定尾根。逐字时只移动正文相对尾根的位置，尾尖在正文内时隐藏尾巴。试演先还原桌面有效比例，再把整个构图等比缩放到预览区。[试演气泡](../../../src/action-authoring/pet-action-preview-bubble.ts)

[桌面定位](../../../src/pet-app/reply-bubble-placement.ts)在开口和外部几何变化时重算手动句，跳过脸部取样及左右选侧。同一句在工作区宽度相同时复用全文尺寸。正文超出工作区时做最小平移，只把屏外尾尖限制到可见边缘，再求交点。桌宠缩放和边缘修正只影响当次显示。[位置验收](../../tasks/done/ZP-2027-0002-clip-line-bubble-placement.md)

小窗以桌宠主体中心选择显示器。按校准后的静息布局、对齐后的完整短片画布、全文和尾尖的并集预留空间，贴边时裁掉超出工作区的额外留白。扩缩窗口保持主体的屏幕位置。换句、抢占、结束或工作区变化会使在途的显示器查询失效，新句可立即开始定位。原生窗口写入仍按序完成，待应用的缩放随换句保留。[窗口布局同步](../../../src/pet-app/window-layout-sync.ts)

[主窗](../../../src/bootstrap/main-pet-view.ts)只处理可见像素命中、拖动抑制和入口检查通过的可信触摸（`userTouch`）及调度器的自动活动。程序派发、聊天舞台、即时动作、工作姿态和蓝图试演均不进入互动。按本次选中的素材 ID 回查动作组，兼容旧单图槽位。桌面使用独立的[台词抽取](../../../src/suite/pet-action-line-selection.ts)，保留动作和素材抽取顺序。

- 触摸按本宠合并，间隔 ≤ 450 ms，保留最近 8 个部位与总次数。连续超过 3 秒只做动作。连续条件按相邻的同入口、同组判断。先匹配素材专属句，再匹配次数，等条件尽量避开上句。本地触摸台词冷却 3 秒。启用 AI 时由同一个播放对象在短答、明确沉默、本地回退中择一，展示定位也受 2.5 秒期限约束。
- 自由活动仅在本次静图有匹配单句、短片有匹配序列时决定是否开口。每次活动独立按[本机台词频率](../state/preferences-state.done.md)抽取一次，默认 25%，最高档在每次匹配时显示。命中的序列按实际画面推进。每句显示至多 3 秒，遇到下一句、动作结束或抢占立即收起。片中失败时放弃余句。关闭自动台词保留可见画面进度。
- [桌面互动](../../../src/pet-app/desktop-pet-interactions.ts)在首字真正可见时记本地避重、标记本轮触摸已开口、解除短答期限，并从此刻开始本地触摸冷却。整句含尾标点实际可见才按原索引确认。整句直显时在同一帧依次处理两件事。抢占、换宠、隐藏、销毁会清理气泡、定时器和余句，迟到回调只能操作原气泡。
- [互动观察](../../../src/pet-app/pet-interaction-observation.ts)串行取得宿主签发的版本。按可见画面阶段与整句实际显示帧发送进度，同帧按进度、整句确认、正常完成入队。定位迟到时以真正亮出末字的画面为准。该帧进度上报失败时跳过相应引语，后续画面继续上报。逐字更新留在前端。触摸与活动两个开关各自控制上报。宿主授权、模型期限和一次性取用见[会话生命周期](../ai/conversation-execution-lifecycle.done.md)。

### 初次见面

[主桌宠](../../../src/bootstrap/main-pet-view.ts) 在确认初次见面资格期间暂存已受理的真实触摸。进入[引导](../../../src/pet-app/first-meeting.ts)后，运行时的播放事件只交给本场演出。仅当前套组带 `userTouch` 的 `pet-click.head` 可以推进摸头。按 `playbackId` 等待可见画面，首句实际显示完才解锁「那再摸一下？」。首帧前的连点等可见后处理，首句读完后最多追加一次引导回应。动作结束和台词读完可以任意先后，静息面就位后才进入小键盘邀请。用同一个 `begin-speech-playback` ID 暂停自由活动，只有这一步带 `allowQuickActions`，重新采样静止指针，继续暂停普通悬停表演。结束后新触摸恢复日常互动。对应的[控制面](../state/control-surface.done.md#主窗口菜单布局会话)负责拖动、右键接管及菜单可操作通知。

### 静息悬停回应

主桌宠 WebView 从现有指针采样中取角色本体命中，排除覆盖控件、手势、菜单、缩放编辑、翻面及聊天占用。聊天舞台、独立试演、待机性能实验与 DComp 不启用。计时与静止指针防重复由 `pet-hover.ts` 负责。[触发和退出规则](../../product/动作编辑产品说明.md#鼠标悬停)只控制表演，不延缓原生穿透。回应期间仍处于 `idle`，暂停抽取自由活动，正常离开后重新等待。主动输入、换宠、隐藏和卸载取消回应，迟到的读图结果按可见版本丢弃。

`pet-hover` 经现有路由解析到动作组，沿用组内素材抽取。renderer 在当前面叠加独立动作层，基底保留原有待机立绘。新图解码且命中缓存就绪后，两层以互补透明度和隔离的 `plus-lighter` 合成。两图分别按实时变换取点，像素 alpha 乘各自有效透明度后相加，再应用命中阈值。无可用目标或解码失败时使用原图轻歪。悬停不改主线模式、动作时长或翻牌投影。

悬停快捷操作消费同一次角色像素命中采样，不新增轮询。连续命中 400 ms 后由控制面呈现入口，按钮命中独立于角色 alpha 命中；移向按钮期间的透明间隙只延迟 800 ms 收起，仍保持穿透。右键、手势、非静息行为、回复气泡占用、隐藏、切宠与卸载都会清除等待或当前入口。详见[控制面职责](../state/control-surface.done.md#主桌宠窗口)。

### WebView 透明像素命中与输入同步

2026-09-26（ZP-2026-0077）起，`pet-hit-test.ts` 以 renderer 当前可见 face 保存的 `{ assetKey, src, hitTestSrc }` 快照作为 raster 身份，不按 mode 重新随机解析 action-group material。图片未就绪、翻牌中、来源不一致或无法可靠映射几何时返回未命中；解码完成后再次核对图片和实时几何。`pet-hit-test-geometry.ts` 将可逆的二维位移、缩放、倾斜旋转及落定背面的镜像映射回图片内容框；部分 3D 翻牌、透视、裁剪或 mask 等不支持的情况保守穿透，并计入祖先透明度。

alpha 图片在设置 `src` 前使用 anonymous CORS。decode、加载超时、尺寸未就绪、Canvas context / draw / getImageData 与 SecurityError 分别诊断，失败不回退为整卡矩形。临时失败以 1 秒到 30 秒退避重试，稳定不支持等待显式失效；appearance 更新、图片 load、页面恢复可见或 shell rendering-active 恢复会使失败可立即重试。成功 raster 继续缓存。持久诊断只记录素材身份指纹、来源种类和失败阶段，不保存原始 URL、本机路径或浏览器错误正文；可选内存 observer 接收原始 snapshot 供调试。

小窗每 100 ms 轮询原生指针。`src/pet-app/overlay-controller.ts` 在覆盖层可见时每 25 ms 采样并换算到工作区，按有效采样续期，宿主负责租约看门狗。两种模式都用 `pointermove` 即时刷新。运行时拥有命中裁决及串行交互写入，按请求代次和可见素材 revision 淘汰旧结果，detach / 隐藏使在途结果失效。待解码状态先按同步缓存结果释放旧 interactive 状态。菜单、拖拽、resize 和独立 overlay 按各自控制面命中规则参与交互。

Windows 小窗交给系统拖动后，WebView2 可能收不到 `mouseup`。`pet-app/control-surface.ts` 在已触发原生拖动时，也接受恢复接收的 `mousemove` 中主键已松开的信号，结束手势、重新等待自由活动并清除遗留的点击抑制。覆盖层仍由页面跟踪拖动，正常收到 `mouseup` 的路径继续抑制拖动末尾的点击。

2026-12-16（ZP-2026-0211）主桌宠桌面态右键入口将 `.pet-context-menu` 作为透明命中宿主，将各圆形 `button[data-action]` 的圆形几何单独注册到 overlay hit test。菜单打开期间，`applyCursorInteractivity()` 仍由当前 sprite alpha 命中或圆形控件命中决定整窗交互状态，菜单状态本身不强制整窗可交互；透明宿主、按钮间隙和圆角外部不计入 overlay 命中。`src/pet-app/runtime.ts` 同步每个按钮的指针悬停属性，原有 alpha 主体检测、指针 watchdog 及菜单离开关闭计时、拖拽手势继续保留。Tauri 的 ignore-cursor 写入仍是最终系统交互边界。聊天态 companion stage 沿用其窗口内列表菜单与自身交互 adapter。实现入口见 [ZP-2026-0211](../../tasks/done/ZP-2026-0211-desktop-pet-context-controls.md)。

主窗成功注册移动、尺寸和缩放监听后，指针探测会复用物理窗口原点和缩放率。几何事件、显隐切换和控制面的显式刷新使缓存及在途命中失效，下一次探测重新读取。监听未就绪或注册失败时按次读取，宿主缩放率读取失败时继续探测，直到取得有效几何。macOS 主窗用 Quartz 屏幕逻辑坐标采样指针，按桌宠所在屏幕的缩放率把物理窗口原点换算为同一坐标空间。指针在整个 WebView 可视区外时恢复穿透，并保留菜单的离开关闭计时。

主窗口偏好 adapter 按输入变化范围维护派生状态。动作路由、动作组、模板或触发绑定变化时重建 runtime projection；套组外观源变化时更新 image manager appearance；idle 图像源或几何 identity 变化时刷新视觉校准。alpha hit tester 生命周期覆盖偏好快照，透明度 raster 通过 `{ assetKey, src, hitTestSrc }` 身份复用，立绘换源后使用新 raster key。气泡时长等不影响外观和动作投影的偏好更新仍提交必要的运行时快照，保持其他订阅方的新值生效。

卡片 pointer click 在派发反馈前调用 `isInteractiveAtSettled()`，透明或未解析点不能利用旧 native interactive 状态触发摸头；mousedown / contextmenu 捕获阶段也执行相同保护。键盘 Enter/Space 激活和 `dispatchClickAtPoint()` 命令入口按上述点击分流处理。拒绝拖拽末尾的透明 click 时消费该次 click suppression，避免吞掉下一次主体点击。这些保护不承诺将已经被原生窗口截获的同一次 click 重放给后层应用。

当前 `PetMode` 由 `src/runtime/pet-state.ts` 定义，覆盖：

- 主线状态：`idle`
- 工作展示：`working`
- 自由活动：`free-activity`（scheduler 从该 state group 的动作组池中选择具体 action-group ID；`rest-phone`、`rest-tiptoe`、`rest-popsicle`、`rest-looking` 是保留的 legacy opaque IDs，不是 PetMode 或 visual slot）
- 用户反馈：`feedback-head-pat`、`feedback-shy`、`feedback-phone-call`、`feedback-thinking`
- AI / 表情动作：`expression`、`expression-singing`、`expression-crying`、`expression-angry`、`expression-happy`、`expression-sleepy`、`expression-smug`、`expression-confused`

其中 `free-activity`、`feedback-*` 与 `expression-*` 都属于临时态，结束后回到主线 `idle`；`working` 是可切换展示态，但当前 `getMainlineMode()` 仍把所有状态的主线回退锚点收敛到 `idle`。动作组 ID 与 runtime state 分离：同一 `free-activity` state group 可以承载多个稳定 action-group ID。

`feedback-phone-call` 当前是右键菜单触发的电话反馈姿态，也属于 runtime 的 click feedback mode 类型；但从 preferences/action editor 投影生成的 feedback duration override 当前只覆盖 `feedback-head-pat` 与 `feedback-shy`，电话反馈更多受右键菜单打开/关闭命令和 `PET_CONTEXT_MENU_POSE_RETURN_DELAY_MS` 约束。

卡片点击路由可以指向任意 runtime 激活动作组。静图目标属于固定 click feedback mode 时，runtime 使用对应 click-feedback 计时规则。点击绑定到其他目标（含工作姿态）时，按组的 `editable.durationMs` 回落。摸头短片由播放器报告结束。动作模板的 `loop` 只决定 motion layer 持续循环，不会取消动作组结束计时。

运行时与偏好设置之间的正确关系应是：

- 运行时只消费经过 sanitize / projection 的运行时配置
- 控制面和控制台不直接改运行时内部状态，而是通过命令或配置更新进入运行时
- 偏好设置的持久化结构变化，不应倒逼运行时理解 JSON 结构或 UI 表单结构

当前 `src/pet-app/runtime-projection.ts` 还负责把当前 active suite 的动作组整理成 runtime 激活态集合。这里必须区分“动作组定义存在”和“动作组可执行”：

- `idle` / fallback anchor 始终进入 runtime projection；
- 非 `idle` 动作组如果当前 suite-scoped visual source 是空素材，就不进入 `actionGroups`、`availableActionGroupModes`、`freeActivityActionGroups` 和 `selectedAppliedActionIds`；
- trigger binding 只能指向 runtime 激活动作组，指向空素材动作组时应投影为 `null`；
- 这让缺少 `feedback-thinking` 等可选素材的非默认套组在聊天 thinking presence 到来时保持静息，而不是切入无素材动作态。

Windows native renderer 不建立第二套行为状态机。native-renderer-frame-projection（2026-08-28 已剔除） 只消费已经整理好的 `PetRuntimeProjection` 和 image manager `resolveSnapshot()` 结果，生成 renderer 可缓存的 frame plan：首版包括 `idle-loop`、`once-then-idle`、一个 `loop` action，以及 `idle -> working` / `working -> idle` 的 `flip-handoff` transition plan。frame plan 的 manifest 只记录 action token、action group id、playback kind、frame count、duration、logical size、hit-test threshold、effect preset token、transition from / to token 和低敏 `assetSrcKind`；真实素材 `src` 只进入提交给 adapter 的 visual source，不进入 diagnostic manifest。projection 缺少 idle、once、loop action group 或对应 visual source 时，装配层必须 fallback 到 WebView renderer，不能让 native renderer 切入空动作；缺少 working flip visual source 时，native renderer 可以继续保留 idle / once / loop 实验能力，但不能把该状态视为通过翻牌 parity。

runtime command 仍是动作语义的事实来源。`PetRuntime.dispatch()` 返回 accepted / ignored / failed 后，native renderer controller 只在 native renderer 可见且拥有 host visibility 时调用 adapter 的 `submitRuntimeActionTransition()`；adapter 根据已缓存的 projection plan 选择 open / action-switch / flip-handoff frame cache，不让 runtime 直接知道 native window、GDI bitmap、timer thread 或 `UpdateLayeredWindow`。`toggle-working` 是当前 `idle` / `working` 翻牌轴的 runtime command，WebView renderer 仍用双面 DOM flip 承载 baseline 表现；右键菜单手动入口已移除，产品内 `working` 态由聊天 AI presence（`ai.presence.working` 的 play / stop 租约）驱动，该命令当前仅由 playground 动作工作流试演等内部创作工具派发。native renderer 只消费该 command result 和 projection manifest 中的 source / target visual source，不能自行解释工作态业务。用户显式 show WebView、native fallback 或 unload 时，controller 会恢复 `setRenderingActive(true)`；native renderer 接管时则用 `setRenderingActive(false)` 暂停 WebView idle frame，避免隐藏 WebView 继续驱动可见 idle。

当前 AI / 聊天相关 trigger binding 包括：

- `ai.action.*`：explicit AI 动作建议入口；
- `ai.expression.happy` / `ai.expression.shy`：稳定开放的 emotion fallback 入口；
- `ai.presence.thinking`：聊天 lifecycle presence 的思考反馈入口，默认投影到 `feedback-thinking`，也可以被套组重定向或设为无响应；
- `ai.presence.working`：聊天本轮首次工作 execution 触发的工作态入口，默认投影到 `working`，同样可重定向或禁用；保持到聊天终态，覆盖工具间推敲和流式回应，等待审批时暂停。工具 start / end 的细粒度事实由聊天层处理，不逐次重播 runtime 动作。

`ai.presence.thinking` 不表示 provider reasoning 能力，也不要求 runtime 理解 AI stream。聊天窗口只把本地 lifecycle 整理成 runtime-facing signal，当前 active feedback target 再通过 trigger binding 转成 `play-action-group` command：聊天内 companion stage ready 时 target 是 `pet-chat` 内的 embedded runtime；否则 fallback 到 `main` 主桌宠窗口 runtime。已被 adapter/runtime 接受的 thinking presence 会在 chat bridge 层保证约 700ms 最短可见时长，再把 `presence-ended/thinking` 转成 scoped `stop-action-group`；如果绑定被禁用、动作不可用或套组缺少 thinking 素材，则保持静息 / rejected 语义，不为了最短时长强行调度空素材动作。

thinking / working presence 的命令带 `presenceLeaseId`，由聊天 adapter 按 conversation / message / slot 构造；生命周期跟随 presence end，不使用动作组 `editable.durationMs` 或默认 5 秒时长提前返回。这条规则按命令来源生效，同一动作组的手动播放、预览、点击反馈和自动自由活动仍使用原有计时规则。once applied action 仍按原契约完成并回交当前语义态的基础动效，不因 presence 自动改成循环。默认 `working` 的 `expression-angry-pop` 入场完成后清除 applied action / effect / playback 数据，让基础 idle animation driver 在 `working` 姿态上持续呼吸和轻摆；这一交接保留当前抽取的素材、action group 和 presence 租赁，只有动画投影 generation 增加一次。后续工具、流式文字和续租不重播入场；自定义 `loop` 动作继续占有 motion layer，直到动作组结束或被打断。

聊天表现层每 15 秒发送一次 `presence-renewed`；adapter 经开始时租赁的目标派发 `renew-action-group-presence`，只重置 120 秒失联 watchdog，不重播动画、不重新抽取素材。stop / renew 必须匹配租赁 ID、action token 和 group ID；旧轮次事件不能影响新轮次或同组的手动播放，过期或被打断的租赁不能由迟到心跳复活。正常 end、显式中断、动作组移除与 detach 清理租赁；缺失 end 且持续收不到心跳时回 idle。右键菜单开合、聊天交接中的主窗隐藏和显示、休息循环刷新、无关 scheduler / free activity 配置更新均保留活动租赁及其 watchdog。

当 AI chat bridge 触发 `play-action-group` 时，runtime result 与最近 render snapshot 会进入本机 trace。trace 只记录 source / target window、action token、action group id、mode、visual slot、asset key 和 asset source kind 等低敏摘要；provider stream、聊天正文、API key、本机绝对路径或 provider raw body 仍不得进入 runtime 或 trace。聊天内 embedded runtime 使用同一套 runtime contract、motion layer、trigger binding、duration override 和 action group projection；它不能另写一套和主 runtime 漂移的动画规则。

长期上，运行时更适合被看作“scheduler / orchestrator / image-manager 等协作者之上的 façade”，而不是“配置读写 + 行为解释 + UI 协调”三者混在一起的超级对象。

## Runtime-Aligned Preview Invariant

正式动作 authoring feature 通过 `src/action-authoring/pet-action-workflow-preview.ts` 挂载隔离 runtime，消费同一 suite projection、素材解析与动作生命周期；正式 console 与 playground standalone adapter 共用这条预览装配路径。预览关闭自动自由活动和卡片反馈，显式选定动作模板后执行目标组，不连接聊天 presence 或主窗口。feature host 管理当前试演、待播目标与视口；once 完成和动作组时长仍由 runtime 决定。

`createPetRuntime` 与 renderer 提供可选 `onVisualTransitionComplete`：双面翻牌完成并收敛 DOM 后通知；没有翻牌的静态 render 会同步通知。该通知不携带动作语义，宿主还需消费 `onAnimationProjectionChanged`，并处理构造期间的同步回调。它不是 once 动作完成信号。`runtime.detach()` 会调用 renderer 的 `dispose()` 取消翻牌定时器和过期回调，已销毁实例不再写 DOM；再次挂载 surface 应创建新 runtime。交互约束见 [单一运行时预览](../../design/action-orchestration-workspace/decisions/0002-single-runtime-preview.md)。

`Pet Runtime` 虽然不负责渲染动作编辑 UI，但它应继续被视为动作组 preview 的默认参照面。

只要某个 preview 声称自己是在表达“这组动作当前会怎么演”，那么默认就应满足下面这条长期 invariant：

- preview 应优先对齐 runtime 真正会消费的动作语义、播放方式与可见表现
- preview 与 runtime 之间如果存在差异，默认应先按 drift 排查，而不是先假定 UI 有权单独定义另一套表现
- action editor / console 可以为了 authoring 体验做轻量辅助，但这种辅助不能隐式改写 runtime truth

这条 invariant 的核心意思不是“所有 preview 都必须逐帧复刻 runtime DOM”，而是：

- preview 默认回答的是 runtime truth，而不是独立 demo truth
- 允许存在受控抽象、受控降级或受控保底表现
- 但只要产生了和 runtime 不一致的结果，就必须能说清这是哪一种**显式 UX 例外**，以及为什么允许它存在

当前长期允许的例外边界应理解为：

- 例外服务于 authoring 可理解性，而不是替代 runtime 定义事实
- 例外不改变 `selectedAppliedActionId`、动作组 contract、scheduler/orchestrator 语义或 applied action handoff invariant
- 例外必须在控制面 / contract / runtime 文档中都可追溯，而不是只藏在某个 render helper 或样式特判里
- `action editor action-card perceptibility preview` 是已批准的受控 UX 例外：动作编辑动作组 preview 可以在 UI 层模拟 canonical `once` applied action 生命周期，即先按 `once` 原速播放动作，完成后清掉 preview DOM 上的 applied action / playback / effect 数据并回到基础待机态，再经过约 4s 总周期中的 idle hold 后重新挂回同一 once 动作；这让用户滚动到卡片时仍能感知动作效果，但不把 once 动作改写成 CSS infinite loop，也不改变动作卡片标签、动作组 contract、runtime applied action 或 once completion / handoff 语义。

因此，若后续发现 preview 在动作模板、播放模式、标签语义或 handoff 表现上与 runtime 不一致，默认处理顺序应是：

1. 先确认 preview 是否在表达 runtime truth
2. 若不是，判断它是否属于已批准、已命名的 UX 例外
3. 若两者都不是，就按架构 drift 处理，而不是把偏差合理化成“UI 自己的预览逻辑”

## Unified Action Item Invariant

围绕动作模板与默认待机的长期运行时约束，应继续固定为下面这条 invariant：

- runtime、action editor preview 与 playground review 最终应围绕同一套**扁平动作项**事实来源收敛；
- 其中允许存在少量带系统角色的动作项，例如“默认待机 / 系统基线 / fallback anchor”；
- 这些系统项与普通动作模板的**结构应保持一致**，但 role metadata 可以不同；
- 运行时对某个动作项的特殊处理，不应再依赖“它来自另一种形状的数据”这类隐式前提。

这条 invariant 的重点不是要求所有动作项在运行时拥有完全相同的行为，而是要求：

- canonical item shape 保持统一；
- 特殊项的“不可删除、默认归宿、系统兜底”语义来自显式字段或 role；
- preview / summary / fallback 只是对统一动作项的解释层，而不是新的事实来源。

因此，若后续继续收口 `idle`、baseline preview、默认模板绑定与 runtime fallback：

1. 应优先把差异收口到 item role / metadata；
2. 而不是继续新增一套只给 baseline 使用的独立 contract；
3. 也不应把 runtime fallback helper 直接等同为 canonical baseline item 本身。

## Runtime Motion Layer Invariant

动作项和 motion preset token 已经收敛到统一事实源后，runtime 还必须拥有稳定的**视觉承载层 contract**。否则 preview 与 runtime 即使消费同一组 `effectPresets`，也可能因为 DOM 层级和 CSS 落点不同而出现表现漂移。

长期规则是：

- `PetActionEffectPreset` 只表达动作语义，不直接拥有最终 DOM selector；
- `PetActionEffectPreset`、handoff metadata、once duration、runtime-once safety 和 preset-to-layer 映射由 `src/runtime/pet-motion-contract.ts` 持有；
- 每个 motion preset 必须先映射到一个稳定 motion layer，例如 frame、tilt、scale、mask 或 image/effect；
- 同一个 canonical layer 内如果存在可同时出现的多个 preset，runtime 必须继续拆出 layer-owned sublayer 或属性槽位，不能让它们重新竞争同一个 `animation` 声明；
- runtime 和 action editor / playground preview 可以拥有不同外壳，但必须共享同一份 preset-to-layer 语义映射；
- CSS 不应把多个互相独立的 preset 长期压到同一个 `.pet-image` 上竞争 `animation`、`transform`、`clip-path` 或 `opacity`；
- 组合 selector 只能作为迁移期安全网或明确命名的例外，不能作为新增动作组合的常规扩展方式。

这条 invariant 的目标不是要求 preview 和 runtime 逐 DOM 完全一致，而是要求：

- 同一个 motion token 在两个表面上落到同一种视觉责任层；
- 多个 motion token 组合时，各自占用的层或属性槽位不会互相覆盖；
- `frame` 这类较宽的 canonical layer 可以在 runtime 内部继续细分为 `translate-y-bob`、`overshoot-bounce`、`freeze-then-release`、`alert-pop` 等 sublayer，但这些 sublayer 仍归属于同一个 canonical layer；
- 若某个 preview 为了 authoring 可理解性故意偏离 runtime layer contract，必须被记录为受控 UX 例外。

当前 runtime、action editor preview 和 playground review 已经共享 frame / tilt / scale / mask / image motion layer contract。runtime 通过 `src/runtime/pet-runtime-renderer.ts` 把 `data-pet-effect-presets` / `data-pet-playback-mode` 写到 `.pet-stage`，CSS 按 `src/runtime/pet-motion-contract.ts` 中的 preset-to-layer 语义落到对应 layer 或 sublayer。performance profile 可以通过 `visualEffects.disabledLoopEffectPresets` 在 loop playback 下过滤高成本 preset；过滤发生在 renderer 写 dataset 前，once 动作保持原 motion 语义。后续新增 preset 不应重新绕过 layer contract 回到直接 `.pet-image` 组合 selector。

## Applied Action Handoff Invariant

`Pet Runtime` 里的 applied action 只表示“叠加在当前语义态之上的一段临时动作表现”，不表示新的长期语义态。

这意味着只要一次性 applied action 播放完成，运行时必须遵守下面这条规则：

- 保持当前 `mode` / `visualSlot` 不变；
- 清掉当前 applied action，让该语义态的基础持续动效重新接管；
- 不要为了收顺观感优先补新的 runtime 状态或额外过渡分支。

这条规则同时覆盖非临时态的 `working`（包括聊天 presence 与手动播放）和右键菜单仍保持打开时的 `feedback-phone-call`：一次性动作结束后仍停留在同一语义态，清掉 applied action，由基础持续动效接管，而不是把 once 动作冻结在终帧上。动作完成不清理动作组的归属、抽取素材或 presence watchdog；这些仍由 stop、结束、打断、动作组移除或失联超时处理。

once action 的完成计时不属于 renderer 职责。`src/runtime/pet-motion-lifecycle.ts` 负责：

- 根据 live playback mode 判断是否需要 armed completion timer；
- `working` 的 once 入场按 effect presets 中最长的实际动效时长完成，动画投影复用同一 duration resolver；默认 `expression-angry-pop` 在 900ms 交给基础动效，不等待模板 1200ms 完成预算中的静态保持。无 preset 时保留模板时长；其他模式、loop 播放和动作组 / presence 持续时间沿用原契约；
- 用 completion key 避免同一 once action 在重复 render 时重启 timer；
- 用 stale token 忽略被后续 action 替换后的旧完成回调；
- 按模板声明判断 once / loop，不因 manual `feedback-head-pat` 改变轨迹；快乐摇摆与轻快回应以独立 loop 模板保留旧循环效果，探头显现与弹起回落在所有有效槽位都按 once 完成。

`src/runtime/pet-runtime-renderer.ts` 只消费 runtime 注入的 `resolveLivePlaybackMode()`，并把结果同步到 `data-pet-playback-mode`。renderer 不应重新拥有 once completion callback、timer 或 handoff 语义。

这条规则的视觉前提同样需要明确固定下来：

- 一次性动作的 `100%` 终帧必须和后续基础持续动画的 `0%` / 起始姿态对齐；
- 基础 idle driver 的呼吸以 `(1 - cos(phase)) / 2` 从中性位移、缩放起步，轻摆从零角度开始，避免接管首帧突然上移或放大；
- 至少要核对 `transform`、`rotate`、`clip-path`、`filter`、透明度等会直接影响观感的维度；
- 如果 runtime 已经只是“清 applied action 后让基础动画接管”，那 handoff 卡顿、跳帧、左偏/右偏应优先按关键帧错位排查，而不是先改调度器或编排器。

这条 invariant 当前由以下回归约束共同守住：

- `src/runtime/pet-runtime.test.ts`：一次性 rest/action 与 working 入场播放完成后必须清掉 stage 上的 applied action 数据；working 必须继续输出基础 motion，保留素材与 presence 租赁，续租不重播，旧入场完成不能清掉新轮次入场，自定义 loop 保持原播放方式；
- `src/runtime/pet-motion-lifecycle.test.ts`：工作态不同模板按实际最长动效完成、其他 once completion、重复 sync、不新旧 action completion 混淆，以及模板跨槽位与复制后的声明播放一致性；
- `src/runtime/pet-idle-animation-driver.test.ts`：工作入场的中性姿态接管、下一帧开始轻摆、呼吸完整幅度与帧清理；
- `src/styles.test.ts`：一次性动作终帧必须回到 motion layer ownership 下的接管姿态；外层 sublayer 不能复制基础 `pet-sway` 的旋转；
- `docs/learning/2026-04-21-pet-action-handoff-keyframe-lessons.md`：保留这条规则形成时的排障复盘，但不再作为唯一事实来源。

## 维护检查点

更新本文档时，至少要核对以下事实是否仍然成立：

- `PetMode` 的枚举值是否变化
- 休息循环和默认节奏是否迁移到其他文件
- 素材选择是否仍由运行时按模式驱动
- DOM 翻牌细节是否仍由 `src/runtime/pet-runtime-renderer.ts` 承接
- once action lifecycle 是否仍由 `src/runtime/pet-motion-lifecycle.ts` 承接，而不是回到 renderer
- runtime / action editor preview 是否仍通过同一 live playback resolver 理解 manual feedback once action
- 窗口交互性是否仍由运行时根据命中状态同步
- 运行时是否仍只消费已整理好的配置，而没有重新接回偏好设置存储细节
- 一次性 applied action 是否仍在完成后清掉自己，并把视觉连续性交给关键帧终帧对齐来保证
- 动作编辑 / 控制面 preview 是否仍默认把 runtime 当作参照面；若存在偏差，是否已被记录为受控 UX 例外
- runtime 与 preview 是否仍共享 motion preset 到 motion layer 的映射，而不是让 preset 直接绕过 layer contract 命中 `.pet-image`
- Windows native renderer adapter 是否仍只消费 `PetRuntimeCommandResult` 与 runtime-facing frame projection，而没有让 runtime 直接理解 renderer backend、native window、GDI / USER resource 或 fallback lifecycle
