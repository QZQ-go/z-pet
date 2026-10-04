# 动作模板与运行时一致性调查

日期：2026-10-04。代码基线：`442262fa`（`dev`）。来源：用户在完成 ZP-2026-0101 后发现“快乐摇摆”预览只动一次，而正常桌宠持续左右晃动。

关联：[ZP-2026-0100](../../tasks/doing/ZP-2026-0100-action-template-effect-viewer.md)、[ZP-2026-0101](../../tasks/done/ZP-2026-0101-action-template-definition-and-authoring.md)、[已完成修复 ZP-2026-0102](../../tasks/done/ZP-2026-0102-action-template-runtime-consistency.md)。本文主体是修复前的调查基线，修复回执在文末补充。

## 结论

用户报告已在真实浏览器复现。根因不是图片没加载，也不是动画 CSS 丢失，而是预览请求显式覆盖了正常 runtime 的播放投影。

- 默认槽位就存在差异的模板有两项：`peek-out / 快乐摇摆`、`notice-pop / 注意到你`。查看器按模板 `once` 播，正常头部反馈 runtime 按 `loop` 播。
- 任意单次模板适配到 `feedback-head-pat` 都受到同一规则影响，包含用户模板。
- “当前套组”跨槽位使用模板时，查看器还会丢失目标动作组上下文，改在模板原始槽位播放，素材和停留时间也可能来自另一个动作组。
- 蓝图试演把所有模板强制成 `once`；四个非 idle 循环内置模板也因此与 runtime 不同。新增动作组的预览反而读取实际 runtime 播放投影。
- `soft-breath / 轻呼吸` 的模板页播放没有执行该模板，只显示基础待机驱动，却报告“动作执行”。所有基础槽位为 idle 的用户模板存在同一路径问题。
- 内置模板的公开 `motionCycleMs` 与实际 preset 动画时长分离。复制成用户模板后会进入另一条计时路径，原样复制也改变节奏。
- 隔离预览没有继承宿主性能 profile；低功耗模式会出现额外动效差异。

共享 registry 统一了定义查询，但当前执行结果还由目标槽位、preview override、模板来源、性能 profile 和停留策略决定。读取同一个 registry 本身不能证明表现一致。

## 1. 快乐摇摆、注意到你的单次与循环差异

相关入口：

- [catalog](../../../src/runtime/pet-action-template-catalog.ts)：`peek-out` 声明 `once`、1500ms，`notice-pop` 声明 `once`、1100ms，两者基础槽位都是 `feedback-head-pat`。
- [live playback resolver](../../../src/runtime/pet-motion-lifecycle.ts)：先读取 `livePlaybackModeOverride`；没有 override 时，`manual + feedback-head-pat + once` 返回 `loop`。
- [模板页](../../../src/console/action-templates-page.ts)：`playSelectedTemplate()` 始终传 `playbackMode: template.playbackType`。
- [共享 preview session](../../../src/runtime/action-preview-session.ts)：将上述字段传为 `play-action-group.previewPlaybackMode`。
- [runtime](../../../src/runtime/pet-runtime.ts)：`applyTransitionPlan()` 将 preview 模式写为 `livePlaybackModeOverride`，优先于正常槽位语义。

所以实际链路是：模板页选择快乐摇摆 → 传 once override → 使用 once keyframes → 动作结束清除 applied action；正常头部反馈 → 无 override → resolver 返回 loop → 使用循环 keyframes。

`ActionTemplateCurrentSuiteGroupView.templatePlayback` 已有 `runtimeLivePlaybackType` 和 `differsFromRuntime`，测试也明确知道 head-pat 是 once/loop 差异，但模板页详情与播放逻辑没有使用这个差异。页面仍显示“单次播放”和“已通过 runtime motion contract”。后一个标签只说明安全契约通过，不能证明预览与正常执行一致。

历史定位：`git blame` 显示 head-pat 的 once → loop 规则源于 `a46db8dc`（2026-04-24）；当前 catalog 的 peek-out once 定义来自 `abe9bce7`（2026-06-19）；模板页强制 canonical 模式的调用来自 `d7a408b2`（2026-10-03）。0101 没有把原先的连续动作新改成 once；查看器暴露了既有定义与执行投影的分裂。

## 2. 当前套组跨槽位预览错位

registry 允许把模板适配到其他有效槽位：`baseSlot` 记录原始姿态，不限制目标槽位。这也是用户自由组合模板与素材的正式能力。

但模板页的 `createTemplatePreviewRuntime().resolveActionGroupId()` 只在 `preferredGroup.slot === template.baseSlot` 时接受所选动作组。跨槽位时会返回模板基础槽位的动作组，或合成预览组。

例如，把 `paw-tap` 用于头部反馈动作组：正常 runtime 在 head-pat 的素材与槽位上以 loop 执行；当前套组查看器详情仍对应 head-pat，实际播放目标却回到 rest-phone，以 once 执行。另一个例子是 working 动作组使用 `smug-tilt`：查看器会转到 feedback-shy，丢失 working 的素材与保持行为。

`createTemplatePreviewGroupResolver()` 保留最终播放组自己的素材；因此这不只是槽位技术 ID 的差异，而是舞台对象、停留和回落语义都可能与详情上下文不一致。

Vite SSR + JSDOM 实际挂载模板页的两组复现（测试数据仅存在内存）：working 使用 peek-out，素材 `/audit-working.webp`、停留17秒，详情对应工作动作组，stage 却为 `pet--feedback-head-pat`，图片为 `/audit-head.webp`；rest-phone 使用 smug-tilt，素材 `/audit-phone.webp`、停留17秒，详情对应手机动作组，stage 却为 `pet--feedback-shy`，显示默认害羞素材。实际播放均沿基础槽位组的配置。

## 3. 各预览表面的播放语义没有收敛

| 表面 | 当前请求来源 | 结果 |
| --- | --- | --- |
| 动作模板页 | `template.playbackType` | 绕过 head-pat 的正常循环投影 |
| 蓝图线路 / 动作试演 | 固定 `playbackMode: 'once'` | 循环模板也只执行一次 |
| 新增动作组预览 | `summary.previewRuntimePlaybackType` | 播放模式与目标槽位的 runtime 投影一致 |
| 旧动作编辑卡片 | runtime 播放投影，once 另有 perceptibility cadence | 有已登记的可感知性例外，不等同于模板页 session |

蓝图入口是 [pet-action-workflow-preview.ts](../../../src/playground/pet-action-workflow-preview.ts) 的 `playChain()`；新增动作预览入口是 [action-editor-create-group-preview.ts](../../../src/console/action-editor-create-group-preview.ts)。

默认非 idle 槽位的 `sleepy-float / 昏昏漂浮`、`smug-tilt / 得意歪头`、`follow-look / 跟随视线`、`thinking-tilt / 思考歪头` 都是 loop，但蓝图试演覆盖为 once。`soft-opacity-breath` 在 contract 中被标记为 once 不安全，蓝图对包含它的 loop 模板仍可强制使用 once keyframe；现有 validator 检查的是模板声明，而不是覆盖后的实际播放模式。

## 4. 轻呼吸预览实际没有执行模板

session 的 idle 分支仅派发 `update-selected-applied-actions`，随后直接把 phase 标成 action。这个 runtime command 只更新偏好，没有重绘。orchestrator 在 idle 初始化及回落时都固定返回 `appliedAction: null`。

浏览器实测点击轻呼吸后：

- 页面 phase 是 action，HUD 显示循环播放。
- stage 的 applied action ID、effect presets、playback mode 均为空。
- bob / tilt / image 的 computed `animation-name` 均是 `none`。
- `data-pet-idle-motion="active"`，变化来自 `--pet-idle-transform` 的基础待机驱动。

因此这条路径是播放被接受但模板未执行。内置轻呼吸与普通 idle 都显示基础待机，二者可能外观接近；但自定义 idle 模板的 preset 和周期会被忽略，不能作为有效模板预览。

## 5. 内置周期字段与复制模板的节奏变化

V1 适配直接把旧 catalog `durationMs` 映射为 `motionCycleMs`。但 [pet-applied-actions.ts](../../../src/runtime/pet-applied-actions.ts) 的 `createAppliedPetAction()` 对 builtin 省略 `motionCycleMs`，保留各 preset 的旧 CSS 时长；用户模板则把它传入 renderer，并通过 [pet-stage.css](../../../src/styles/pet-stage.css) 的周期 marker 将所有活动层统一到该值。

这意味着两个来源用同一 schema，却对周期字段作不同解释。内置 once 的旧 duration 还可能包含动画完成后的静态保持；working 的 once 动作另按最长 preset 时长释放 applied action。

“复制模板”的 helper 和作者 UI 都照搬原定义的周期和 presets。保存后身份成为 user，于是即使不编辑参数也改变视觉节奏。

| 原模板 | 原模板实际 preset 节奏 | 原样副本统一周期 |
| --- | --- | --- |
| 快乐摇摆（头部反馈） | 探头、歪头均为 1800ms loop | 两层均为 1500ms |
| 注意到你（头部反馈） | 弹起 1300ms、上下 2800ms loop | 两层均为 1100ms |
| 跳一跳 | 回弹 980ms、缩放 900ms once | 两层均为 1600ms |
| 困倦下坠 | 上下 780ms、歪头 900ms once | 两层均为 2200ms |
| 跟随视线 | 歪头 1800ms、上下 2800ms loop | 两层均为 1700ms |
| 得意歪头 | 歪头 1800ms、缩放 2200ms loop | 两层均为 1400ms |
| 昏昏漂浮 | 上下 2800ms、明暗 2600ms loop | 两层均为 2600ms |
| 思考歪头 | 歪头 1800ms、明暗 2600ms loop | 两层均为 1800ms |
| 踉跄回弹（working） | 回弹 980ms、歪头 900ms；980ms 释放动作层 | 两层均为 1700ms；1700ms 完成 |

程序化枚举 22 个已注册内置模板，并通过 CSS AST 读取实际 preset 时长，22 个原样副本均至少有一层计时变化。这个统计指可执行 preset 路径；`soft-breath` 在原始 idle 槽位还有上一节的未执行问题，不能声称它在 idle 中实际播放了 catalog 的 bob / tilt。

0101 明确要求内置保留旧节奏，所以直接把所有 builtin 统一到字段值会改变既有桌宠表现。修复应同时处理复制语义和周期展示，并保留兼容性证据。

## 6. 性能 profile 差异与已登记例外

主桌宠从偏好创建 mac / Windows 的性能 profile；preview session 的 options 和 `PetRuntimeProjection` 不包含 profile，因此隔离 runtime 使用 browser/default。

低功耗模式会过滤 loop 的 `overshoot-bounce`、`freeze-then-release`、`peek-hide-reveal`、`alert-pop`、`soft-opacity-breath`。例如快乐摇摆可能只保留歪头、昏昏漂浮只保留上下、思考歪头只保留歪头。模板预览仍展示完整组合。这个条件差异已由代码确认，本轮没有切换用户安装版的低功耗偏好做实机验收。

另有两项已登记的预览例外，不能一概当作动作错误：loop session 用 presence lease 持续到显式停止，而正常临时动作组可在停留时间结束后返回；旧动作编辑 once 卡片为可感知性重复生命周期。它们与“把 loop keyframe 改播 once”是不同的问题。

## 全量模板核对

catalog 有 26 个动作定义，其中 runtime 注册 22 个（17 once、5 loop），另有未注册系统基线 `idle-baseline`。下表比较默认基础槽位、普通性能 profile 下的播放模式；“一致”只表示这项播放模式核对一致，不代表跨槽位、复制节奏和所有视觉条件均已验收。

| 模板 | 模板声明 | 模板页 | 正常 runtime / 基础槽位 |
| --- | --- | --- | --- |
| `soft-breath` 轻呼吸 | loop | 实际未执行模板 | idle 基础驱动 |
| `drowsy-drop` 困倦下坠 | once | once | once，一致 |
| `stretch-pop` 跳一跳 | once | once | once，一致 |
| `sleepy-float` 昏昏漂浮 | loop | loop | loop，一致 |
| `peek-out` 快乐摇摆 | once | once | loop，不一致 |
| `double-take` 嘿！ | once | once | once，一致 |
| `expression-pop` 表情弹出 | once | once | once，一致 |
| `expression-singing-pop` 唱歌弹出 | once | once | once，一致 |
| `expression-crying-pop` 大哭弹出 | once | once | once，一致 |
| `expression-angry-pop` 生气弹出 | once | once | once，一致 |
| `expression-happy-pop` 开心弹出 | once | once | once，一致 |
| `expression-sleepy-pop` 困倦弹出 | once | once | once，一致 |
| `expression-smug-pop` 得意弹出 | once | once | once，一致 |
| `expression-confused-pop` 疑惑弹出 | once | once | once，一致 |
| `stumble-bounce` 踉跄回弹 | once | once | once，一致；working 按 980ms 释放 |
| `smug-tilt` 得意歪头 | loop | loop | loop，一致 |
| `panic-shake` 害羞抖动 | once | once | once，一致 |
| `notice-pop` 注意到你 | once | once | loop，不一致 |
| `paw-tap` 爪爪轻点 | once | once | once，一致 |
| `follow-look` 跟随视线 | loop | loop | loop，一致 |
| `thinking-tilt` 思考歪头 | loop | loop | loop，一致 |
| `edge-peek` 边缘探头 | once | once | once，一致 |

`slow-blink / 慢眨眼`、`shy-hide / 害羞躲闪`、`tiny-wave / 小小挥手`、`loading-sway / 加载摇摆` 未注册到 runtime；默认“全部模板”不将它们作为可播放动作展示。本次没有把这四项算成预览运行差异。

## 验证范围与缺口

- 已执行模板 catalog / adapter / live playback resolver 的全量程序化枚举，以及复制 helper 与 CSS AST 时长核对。
- 已在已有 `127.0.0.1:1420` 开发服务做真实浏览器复现；没有修改偏好或停止用户已有服务。浏览器摘要如下。
- 8 个聚焦测试文件、94 项测试全部通过：模板页、ViewModel、motion lifecycle、runtime renderer、共享 preview session、蓝图 workflow preview、新增动作组 preview、template registry。
- 这些测试分别验证了 preview override 和 runtime head-pat loop，却没有把相同配置下的两种执行结果进行交叉比较。已有通过结论不能用来关闭本调查发现。
- 本轮没有执行 DComp 实机验收，也没有对用户安装版配置、全部素材变体、低功耗实机或 reduced-motion 做完整矩阵验收。

### 浏览器证据

浏览器：ego Chromium；视口1450×782，DPR 2；日期2026-10-04。入口为 `http://127.0.0.1:1420/?view=console&section=action-templates`。每次先点击停止、等待750ms，再选择模板，分别在约0.4秒和1.8秒读取可见 face 的 computed animation 与 stage dataset。截图未入 Git，以下数据和入口用于重放。

| 模板 | 0.4秒 | 1.8秒 |
| --- | --- | --- |
| 快乐摇摆 | once；tilt-once 0.9s / 1、peek-once 1.1s / 1 | hold，action ID / mode / effects 已清空 |
| 注意到你 | once；bob-once 0.78s / 1、alert-once 0.78s / 1 | hold，动作字段已清空 |
| 跟随视线 | loop；bob-loop 2.8s / infinite、tilt-loop 1.8s / infinite | 仍为 action / loop，动画和动作字段存在 |
| 爪爪轻点 | once；overshoot-once 0.98s / 1、tilt-once 0.9s / 1 | hold，动作字段已清空 |
| 轻呼吸 | UI 为 action / 循环播放；动作字段全空，bob / tilt 为 none | 仍全空，只有基础 idle transform 变化 |

在 `http://127.0.0.1:1420/` 聚焦普通桌宠并按 Enter 触发头部反馈，0.4秒与1.8秒两次均为 `peek-out / loop`，tilt-loop、peek-loop 都是1.8s / infinite，直接对照复现用户描述的连续摇摆。结束时已停止预览；本轮没有启动持久服务或关闭已有1420服务。

复现要点：在动作模板页选择快乐摇摆，检查可见面的 tilt / mask 动画和动作 dataset；再在普通桌宠入口触发头部反馈，核对 1.8 秒后是否仍为 loop。notice-pop 可在相同 head-pat 槽位复核。跨槽位场景需要比较被选动作组的 `slot`、实际 stage mode、显示素材和停留，而不能只检查 action ID。

## 修复建议

优先修复执行上下文：当前套组预览应使用所选动作组的目标槽位、素材和实际 live playback；全部模板的试演也应明确采用可解释的 runtime 投影。随后收敛蓝图、新增动作与模板页的播放策略，补齐 idle 模板的真实执行。

周期需要区分旧 preset cadence、once 完成预算和作者统一周期，并保证原样复制的视觉行为可验证。性能 profile 和 presence lease 等预览条件应被显式传入或明确展示。应增加相同模板、目标动作组与性能条件下的 preview/runtime 对照回归，覆盖 head-pat、跨槽位、自定义 idle 和未编辑副本，而不只断言页面调用了某个 override。

## 修复回执（ZP-2026-0102）

用户授权直接修复后，已落实以下行为；本文上方的逐项表格保留为修复前基线。

- 模板页、蓝图和新增动作预览默认使用目标组的 runtime live playback。快乐摇摆、注意到你在 head-pat 目标下持续循环，详情同时展示模板声明和实际播放差异。
- 指定目标组在浏览模板时保持身份，跨槽位不切回模板 baseSlot 的另一组；隔离替换按组 ID 生效。同槽位多个动作组的正常 runtime 也改为使用本次目标组的模板选择，覆盖直接播放、绑定触发与自由活动 scheduler。
- 预览与旧动作卡片继承宿主平台 / 功耗 profile；偏好变化重建 session，局部卡片刷新使用当前 profile。低功耗 loop 过滤与正常 runtime 相同。
- V1 增加可选 `motion.timingPolicy`。内置显式为 preset，原样复制保留各层节奏和目标槽位完成规则；uniform 使用统一周期。省略字段的既有用户 / 导入模板继续按 uniform 解释，不根据名称或 preset 自动改写旧副本。
- 作者可选择预置节奏或统一周期；preset loop 隐藏无执行意义的完成预算，preset once 显示预算。复制、保存、套组切换与实际 `.zpet` 导出 / 导入保留策略。
- 旧动作卡片补齐实际周期和 once 完成时间，自定义 3400ms 周期传入 CSS；一次完成后清理并在受控重播时恢复，长动作完成后至少停留 500ms。
- idle 目标仍由基础待机驱动，明确显示“待机模板暂不支持试演”并禁用播放；共享 session 拒绝请求。idle-base 模板适配到有效非 idle 目标仍可执行。
- 显式空池、全部禁用或启用资源未解析时，不使用旧 `imageSrc`。模板查看器只可回落到明确标示的 catalog 示例；共享 session 检查替换后的实际可用素材。

新交叉回归同时挂载正常 runtime 与共享 preview，对21个非 idle 内置模板核对实际 action ID、live playback、preset、uniform CSS 周期、目标 mode、素材及完成状态；另覆盖低功耗、跨槽位、同槽位多组、绑定触发和 idle 拒绝。22个 runtime 注册内置模板的复制在原槽位和 working / rest-phone / head-pat 适配中对照运动层、周期与完成时间，并验证实际包往返。

最终 `npm test -- --maxWorkers=4` 为305个文件、3697项通过、1项跳过；`npm run build`、`npm run docs:check`、`git diff --check` 通过。默认并发在本机高负载下两次出现启动 / UI 超时，Pi文件单跑及4并发全量均通过，未修改相关超时或Pi代码；详情留在任务回执。

真实浏览器使用已有1420服务，ego Chromium、DPR 2，在1100×760、820×620、560×420三档均无页面横向和文字溢出。快乐摇摆在0.4 / 1.8s持续loop，tilt / peek均1.8s infinite；注意到你持续bob 2.8s / alert 1.3s infinite；爪爪轻点正常完成到hold。蓝图手机组进入后切换模板保持rest-phone / 手机素材 / 5s停留，快乐摇摆按该目标的once规则执行；轻呼吸在非idle目标可执行。新增预览和高级卡片自定义uniform3400ms实际为3.4s动画，完成后清理再受控重播；停止和离页无残留动作。样本仅保存在console-smoke内存Storage，未修改真实偏好。

截图仅本地，浏览器详细入口、清理证据与DComp / reduced-motion等未覆盖边界见[已完成任务](../../tasks/done/ZP-2026-0102-action-template-runtime-consistency.md)。
