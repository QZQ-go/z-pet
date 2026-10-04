ID: ZP-2026-0102
Kind: bug
Priority: P1
Title: 动作模板预览、复制与运行时表现一致性
Owner: qzq
Created: 2026-10-04
Updated: 2026-10-04
Scope: action-template-preview, live-playback, target-slot, template-timing, authoring-copy, runtime-group-selection
Source: user-investigation-2026-10-04
Parent: ZP-2026-0010
Related: docs/tasks/doing/ZP-2026-0100-action-template-effect-viewer.md, docs/tasks/done/ZP-2026-0101-action-template-definition-and-authoring.md, docs/material/reports/action-template-runtime-consistency-investigation-2026-10-04.md

# 动作模板预览、复制与运行时表现一致性

## 当前交接摘要

调查及用户授权的直接修复已完成。已统一预览的目标动作组、live playback 和性能条件，并为模板定义补向后兼容的显式节奏策略，使复制保留原始效果。idle 槽位保持基础待机驱动，预览明确标示不支持而不报告空执行成功。补齐旧动作卡片的周期 / 功耗投影，以及正常 runtime 同槽位多组的目标模板选择。证据及范围见[调查报告](../../material/reports/action-template-runtime-consistency-investigation-2026-10-04.md)。

显式空素材池与旧图片字段边界回归、真实浏览器回执及最终全量门禁均通过。0100 的“使用真实 runtime”与0101 的“同一 registry”之外，新增相同配置下正常 runtime / preview 的直接对照，作为本次一致性验收依据。

## 已确认问题

- `peek-out`、`notice-pop` 在模板页为 once，正常 head-pat runtime 为 loop；所有 once 模板适配到 head-pat 都受影响。
- 当前套组跨槽位选择模板，查看器会回到模板 baseSlot 的动作组，舞台可能与详情的素材、停留和目标槽位不同。
- 蓝图 workflow preview 固定 once，覆盖四个非 idle loop 内置模板的正常行为；新增动作组 preview 已读取 runtime 播放投影。
- idle 模板预览只更新选择并报告 action，没有执行模板 preset；内置轻呼吸及基础槽位为 idle 的用户模板均涉及。
- 内置 motionCycleMs 是旧 duration 的投影，实际仍使用 preset cadence；原样复制为用户模板后，22 个可执行内置模板均至少一个 preset 层计时变化。
- 隔离预览未继承宿主性能 profile，低功耗时存在额外视觉差异；需要明确处理该条件。
- 旧动作卡片遗漏 uniform 周期与实际 once 完成投影，自定义模板仍按 preset 原速展示；初次渲染和局部刷新也未统一功耗过滤。
- 正常 runtime 同槽位多组可能使用目标组素材，却被同槽位另一组的模板选择覆盖。
- 显式空 / 禁用 / 未解析的素材池可能借用旧图片字段，与正常 runtime 的素材门控不同。

## 目标与验收

- 相同模板、目标动作组、素材和性能条件下，预览的实际播放模式、运动层、周期与正常 runtime 可对照；canonical 事实与 live projection 的差异有明确表达。
- 保持现有快乐摇摆等正常运行时表现，避免仅靠改 canonical 字段或统一所有内置时长造成视觉回归。
- 当前套组及从蓝图进入的预览保留目标动作组身份；跨槽位模板不借用原始槽位的素材、停留和回落上下文。
- 蓝图、模板页和新增动作预览对 loop/once、安全 preset 与完成规则使用一致的执行策略；可感知性 cadence 和持续试演 lease 等例外单独标明。
- idle 模板的播放必须执行实际模板或明确显示不支持，不能把基础待机报告为模板执行。
- 原样复制内置模板保留可验证的节奏；周期展示反映实际执行含义，用户模板与包往返保持兼容。
- 增加 preview/runtime 交叉回归：快乐摇摆、注意到你、循环动作、跨槽位、自定义 idle、原样复制和低功耗 profile。
- 实现后按仓库规范运行 `npm test`、`npm run build`、`npm run docs:check`，补真实 WebView 浏览器证据；DComp 不作为默认门禁。

## 风险与回填

周期修复可能涉及 portable schema 或兼容策略，应保留既有内置节奏和用户包解释，记录迁移边界。正常 runtime 槽位规则、模板本体和预览可感知性不能相互冒充。

已回填 motion semantics、动作组 contract、preview lifecycle 和0100当前交接摘要。0101保持历史完成记录，通过本任务承接新发现。既有省略 timingPolicy 的用户副本不自动推断迁移；需要原始 preset 节奏时重新复制或显式选择预设节奏。

## 实现回执

- 模板页保留目标组身份并按实际 live playback 试演；详情区分模板声明、实际播放、预置各层节奏与统一周期。蓝图、新增动作与共享 session 默认消费解析后目标组的播放投影。
- 内置显式采用可选 V1 `motion.timingPolicy: preset`，原样复制及实际包往返保留节奏；省略字段的旧用户 / 导入定义继续按 uniform 解释。作者入口可显式选择策略，preset loop 隐藏但保留完成预算。
- 共享 session 和旧卡片传入宿主性能 profile；偏好重挂载和卡片局部刷新均使用最新 profile。旧卡片消费实际 uniform 周期与 once 完成投影，长动作完成后保留至少 500ms idle hold。
- 正常 runtime 直接播放、绑定触发和 scheduler 按本次目标组选择模板，不让同槽位其他组覆盖。旧槽位选择命令保留唯一组兼容语义，组目录更新清掉临时 override。
- idle 目标明确不可试演；idle-base 模板可适配到非 idle 目标执行。显式空 / 禁用 / 未解析素材池不借旧图片，示例替换与无素材失败均有回归。
- 直接对照正常 runtime 与 preview 的21个非 idle 内置模板，覆盖实际 mode / playback / preset / cycle / 素材 / 完成状态；22个内置模板的复制适配及包往返保留原始节奏。

## 浏览器回执（2026-10-04）

沿用已有 `http://127.0.0.1:1420/?view=console&section=action-templates`，ego Chromium，DPR 2。动作 / authoring 集成样本使用 `?view=console-smoke&scenario=suite-list&section=blueprint` 的 Map-backed 内存 Storage，不写真实偏好。

| 视口 | 横向 overflow | 实际行为 |
| --- | --- | --- |
| 1100×760 | 0 | 快乐摇摆在0.4s和1.8s仍为 action / loop，tilt / peek 均1.8s infinite |
| 820×620 | 0 | 注意到你持续 action，bob 2.8s / alert 1.3s infinite |
| 560×420 | 0 | 爪爪轻点单次完成后 hold；详情文字无溢出 |

三档文字 overflow 列表为空，素材正常呈现；跟随视线仍为 bob 2.8s / tilt 1.8s infinite。从手机组进入模板页再切快乐摇摆，目标仍为 rest-phone，保留手机素材与5s停留，按 once 执行；轻呼吸适配该非 idle 目标可循环。idle 目标明确显示基础待机 / 不可试演。

作者入口验证 preset once 完成预算、preset loop 隐藏且保留1500ms、uniform 3400ms 显示 / 保存。新增预览和高级卡片实际动画均为3.4s；高级 once 完成后清理再受控重播。停止后 idle、action IDs 为空、动作动画0；离页销毁舞台和动作动画。smoke reload 后临时组消失，真实 localStorage 无 QA 标记。既有服务保持运行。

截图留在本地 `/tmp/zpet-0102-{1100-peek,820-notice,560-paw,authoring-1100,authoring-560}.png`，不入 Git。ego CDP 截图超时后改用既有窗口 CUA 原生截图，含 ego 控制覆盖层；高级卡片经现有导航事件进入，因为旧高级入口已隐藏。DComp、用户安装版与 reduced-motion 完整矩阵不属于本次验收范围。

## 收尾与验收证据

- `npm test -- --maxWorkers=4`：305个测试文件全部通过，3697个测试通过、1个跳过（共3698），85.40s。
- `npm run build`：Pi资源、TypeScript类型检查与Vite构建通过，676个模块。
- `npm run docs:check`、`git diff --check` 通过；任务状态迁移后已重新生成任务索引并检查文档。
- 默认并发两次完整运行出现既有Pi worker 1s启动等待超时，第二次另有两个5s UI测试超时，当时本机1分钟load为56.72。Pi文件单独13项通过，限制4并发的完整集全部通过；未修改测试超时或Pi代码。默认并发在高负载机器上仍可能不稳定。
