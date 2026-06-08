# Lab UI Hardening and Visual Direction Roadmap

> 类型：development task plan
> 创建日期：2026-06-07
> 状态：done
> 前置路线：`docs/development/done/2026-06-07-ui-modernization-and-lab-blueprint-roadmap.md`
> 相关长期文档：`docs/design/DESIGN.md`、`docs/design/modern-desktop-tool-ui-design.md`、`docs/design/ui-governance.md`、`docs/design/hatch-generation-ui-design.md`、`docs/design/control-console-ui-design.md`
> 相关调研文档：`docs/navigation/2026-06-07-modern-ai-conversation-and-settings-ui-reference.md`
> Lab 视觉收敛文档：`docs/navigation/2026-06-07-lab-ui-hardening-visual-reference.md`

## 背景

上一轮 UI modernization 已完成外部源码调研、Lab Blueprint、真实 Lab shared primitive 迁移、conversation / settings workspace showcase 和长期设计文档回填。它的主要价值是把 `z-pet` 的 UI 从自由发挥推进到有治理、有源码证据、有布局合同。

但评阅后发现一个关键问题：调研有效，落地不够硬。

具体表现是：

- 调研更偏工程范式：shell、composer、artifact、settings detail、shared primitive、反模式等证据充足。
- 视觉迁移偏弱：Raycast / Linear / Chatbox / Cherry Studio 等参考的可见气质没有在 Lab 中形成明确识别度。
- 蓝图虽然有 canvas / inspector / task summary / toolbar，但在 playground 外壳中被压缩，默认观感偏紧凑，不能代表 `1100x760` 标准窗口。
- 真实 Lab 仍残留说明型 hero、section card grid 和表单卡片堆叠，和 `hatch-generation-ui-design.md` 中要求的现代 authoring workspace 仍有距离。
- 验收目前更多证明“能用、不溢出、接入 primitive”，没有证明“第一眼像一个现代桌面 authoring 工具”。

这条路线的目标不是重新做泛调研，而是把 UI 设计工作流从“源码调研 -> 蓝图”升级为“主参考收敛 -> 截图解剖 -> visual translation table -> 样板间实现 -> 气质验收”。

## 收口摘要

完成日期：2026-06-08。

阶段性提交：

- `b5d6efe docs: add lab visual hardening reference`
- `7eb8e15 feat: harden lab blueprint review surface`
- `39a88cc feat: migrate lab to hardened workspace layout`
- `b0b428b fix: preserve standard lab blueprint split`

最终落地：

- 新增 `docs/navigation/2026-06-07-lab-ui-hardening-visual-reference.md`，固定 `Chatbox + Cherry Studio + Open WebUI` 主参考和 visual translation table。
- `?view=playground&demo=lab-blueprint&frame=standalone` 已作为 full-frame / standalone 审阅入口落地。
- `pet-ui-list-row`、`pet-ui-status-strip`、`pet-ui-disclosure`、`pet-ui-segmented-control` 已提升到 shared primitive，并进入 UI governance showcase。
- Lab Blueprint 已硬化为 toolbar + status strip + canvas / inspector + row list / disclosure 的静态样板间。
- 真实 `?view=lab` 已移除 `.pet-lab-hero`、`.pet-lab-grid`、`.pet-lab-panel` 主结构，迁移为 task summary toolbar、canvas、inspector、summary、slot coverage row list、credential section 和 action row。
- 长期设计文档已回填：`docs/design/hatch-generation-ui-design.md`、`docs/design/modern-desktop-tool-ui-design.md`、`docs/design/ui-governance.md`、`docs/design/INDEX.md`、`docs/AGENT_NAV.md`。

最终验证：

- `npx vitest run src/playground/pet-playground-lab-blueprint-demo.test.ts src/styles.test.ts`
- `npm test`
- `npm run docs:check`
- `npm run build`

视觉 QA 记录：

| 入口 | 尺寸 | DPR | 横向 overflow | DOM / 结构观察 | 人工观察结论 |
| --- | --- | --- | --- | --- | --- |
| `?view=playground&demo=lab-blueprint&frame=standalone` | `1100x760` | 1 | false | standalone shell、toolbar、task summary、canvas、inspector 均存在；canvas `496x546`，inspector `305x546` | 侧栏 + 主工作区 + inspector 保持横向结构，canvas 是第一视觉重心；QA 曾发现 `1100px` 断点误折叠，已通过 `b0b428b` 修复 |
| `?view=playground&demo=lab-blueprint&frame=standalone` | `820x620` | 1 | false | standalone shell、toolbar、task summary、canvas、inspector 均存在；单列 fallback | 主区优先，辅助区下移；主操作可达，无页面级横向溢出 |
| `?view=playground&demo=lab-blueprint&frame=standalone` | `560x420` | 1 | false | standalone shell、toolbar、task summary、canvas、inspector 均存在；单列 fallback | 极小窗口可滚动，按钮组不遮挡，长内容不撑破容器 |
| `?view=lab` | `1100x760` | 1 | false | toolbar `3`、canvas `2`、inspector `1`、status strip `3`、list row `22`、disclosure `1`；`.pet-lab-hero/.pet-lab-grid/.pet-lab-panel` 为 `0` | 真实 Lab 第一屏从说明页变为 authoring workspace，canvas 和 inspector 明确；主操作集中 |
| `?view=lab` | `820x620` | 1 | false | 同上；主内容单列 fallback | 无页面级横向溢出；状态短且可扫读；slot coverage 是 row list |
| `?view=lab` | `560x420` | 1 | false | 同上；极小窗口单列 fallback | 主操作 sticky 可达；长 slot 名称和按钮组不遮挡 |

人工 QA checklist：

- 第一眼视觉重心明确：通过，canvas / preview 比说明文本和表单更突出。
- 像工具而不是说明页：通过，hero-first 和 section card stack 已从真实 Lab 主结构移除。
- 有当前对象 / 当前任务：通过，toolbar、status strip、canvas header 和 provider object header 提供当前对象。
- 主操作集中：通过，创建、保存、生成、审阅安装等动作集中到 toolbar / action row / task action row。
- 状态短、低噪音、可扫读：通过，status strip、tag 和 row meta 承接短状态。
- 是否还有过多同级卡片：通过，真实 Lab 只保留 reference upload 与 package review 这类需要边界的对象。
- 能看出 Chatbox / Cherry Studio / Open WebUI 开源主参考痕迹：通过，compact shell / toolbar、provider object header / credential section、canvas / status strip / disclosure 均有对应落点。
- Raycast / Linear 是否只作为低权重旁证：通过，未单独支撑实现决策。
- 极小窗口下主操作是否可达：通过，action row 在极小窗口 sticky。
- 长中文、slot 名称、按钮组是否不遮挡：通过，三档 DOM/overflow 检查无页面级横向溢出。

## 核心判断

`z-pet` 当前不缺更多参考项目，缺的是更明确的视觉偏好和可迁移的设计参数。

下一阶段应先把 Lab / Hatch 做成项目里的 UI 样板间。Lab 是最适合硬化的 surface，因为它同时包含：

- 左侧导航；
- 当前任务摘要；
- 表单输入；
- 预览 / canvas；
- 任务进度；
- slot coverage；
- 安装前 review；
- provider 配置；
- 三档桌面窗口 fallback。

如果 Lab 做硬，后续聊天窗口、AI 设置页和控制台子表面可以复用它沉淀出的 toolbar、row、status strip、object header、compact field 和视觉验收规则。反过来，如果继续同时改多处，视觉方向仍会被稀释。

## 目标

- 将 Lab 从“说明型页面 + 卡片表单”升级为真正的现代桌面 authoring workspace。
- 把视觉参考从宽泛的 Apple / Linear / Raycast / Vercel / Cal 样本收敛到 2-3 个开源主参考，并明确它们在 Lab 中分别贡献什么。
- 新增截图解剖和 visual translation table，把参考项目的视觉规律转译为 `z-pet` 可执行的尺寸、密度、层级、状态和控件规则。
- 为 Lab Blueprint 增加 full-frame / standalone 审阅模式，避免 playground 侧栏压缩目标窗口。
- 改真实 `?view=lab`，移除残留 hero-first 与 section card stack 语言。
- 补齐硬 UI 所需的 shared primitive 或 primitive candidate，例如 list row、status strip、disclosure、segmented control、compact object header、toolbar icon button。
- 把视觉验收从“无溢出”升级为“有明确视觉重心、工具气质和参考痕迹”。
- 稳定后回填 `docs/design/`，让后续 Agent 不再只照旧蓝图做温和卡片化。

## 非目标

- 不重新发起一轮广泛 UI 调研。
- 不同时重画聊天窗口、AI 设置页、控制台、图库和动作编辑器。
- 不引入 React、Vue、MUI、Mantine、Ant Design 或大型 UI 框架。
- 不把 Lab 做成营销页、完整动作编辑器、artifact IDE、RAG 后台、provider marketplace 或素材批处理后台。
- 不为了“硬”而引入深色默认主题、饱和渐变、装饰背景或品牌化大视觉。
- 不改变 Hatch task runner、provider 凭据、`.zpet` 包、native command 或套组导入语义。

## 主参考收敛

本路线只允许 2-3 个开源主参考进入视觉硬化，其他参考只作为补充、低权重灵感或反例。可见视觉效果必须优先来自有源码证据的开源项目；闭源或不开源产品不能单独支撑 visual translation table 或实现决策。

建议主参考：

| 参考 | 采用原因 | 在 Lab 中承担什么 | 不采用什么 |
| --- | --- | --- | --- |
| Chatbox | 开源桌面 AI 客户端心智最接近 `z-pet`，会话 shell、sidebar、composer、附件和 artifact 都较轻 | workspace shell、compact sidebar、toolbar、composer-like reference input、附件 / 参考图状态、轻量 artifact / preview | MUI / Mantine 实现、copilot / 远端 usage、会话线程重能力 |
| Cherry Studio | 开源 Electron 桌面工作台，chat inputbar、message workspace、provider settings 边界清楚 | provider object header、credential section、inputbar / attachment preview、settings detail、workspace 分区 | assistant / topic / 多 tab 工作台、多模型重功能、provider marketplace |
| Open WebUI | 开源 AI workspace，pane split、artifact right pane、settings connection / model list 和状态反馈完整 | split pane、artifact / canvas、status strip、connection row、model / provider row list、advanced disclosure | RAG / pipeline / terminal / skills、admin console 密度、服务端后台 IA |

执行时应在 Wave 0 复核并固定最终组合，默认使用 `Chatbox + Cherry Studio + Open WebUI`。Raycast / Linear 只能作为 `inspiration-only` 的低权重视觉旁证，用来校准紧凑工具感、hairline、surface ladder 和状态层级；它们不能作为主证据链，不能单独决定尺寸、密度、控件结构或真实 Lab 实现。

## Visual Translation Table 要求

本路线必须产出一张视觉迁移表，不再只写“借鉴某产品”。

表格至少包含：

| 维度 | 主参考 | 证据类型 | 源码 / 截图来源 | 参考观察 | z-pet 目标 | 首个落点 | 验收方式 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| sidebar 宽度 / row 高度 | Chatbox / Cherry Studio | source + screenshot | commit permalink、README / 本机截图记录 | 例如 200-260px、34-44px row | Lab sidebar / nav row 尺寸 | `lab.css`、blueprint | 三档 viewport 不挤压、不横向溢出 |
| toolbar 高度 / 内容 | Chatbox / Open WebUI | source + screenshot | shell / navbar 文件、截图观察 | 当前对象、短摘要、状态、主操作 | task summary toolbar | `lab/app.ts` | 主操作集中，DOM 有 toolbar 锚点 |
| preview canvas | Open WebUI / Cherry Studio | source + screenshot | artifact / preview / workspace 文件 | 视觉重心、inset stage、真实对象 | persona preview / contact sheet | `lab.css` | canvas 是第一视觉重心 |
| inspector field | Cherry Studio | source | provider settings / credential files | 短 label、低层级 hint、紧凑输入 | 表单与配置 | `.pet-ui-field` | 不再用普通表单卡片堆叠 |
| status strip / chip | Open WebUI / Chatbox | source + screenshot | connection / composer / toolbar 状态文件 | 低饱和、短文本、语义色 | task / credential / review 状态 | primitive candidate | 状态短、可扫读、非装饰 |
| row list | Cherry Studio / Open WebUI | source | provider / model list 文件 | 线性、可扫读、少卡片 | slot coverage、model / provider list 后续复用 | primitive candidate | slot coverage 不再是 tag pile |
| radius / shadow | Chatbox / Cherry Studio | screenshot + CSS observation | 本机截图记录、相关样式文件 | 6-10px 或 8-12px、极轻阴影 | 去除过软大卡片感 | tokens / CSS | 无 section card stack |
| typography | Chatbox / Cherry Studio | screenshot + source | shell / settings 文件与截图观察 | 小标题、短摘要、避免 hero scale | Lab 不再用大 hero 开场 | `lab.css` | 首屏不是 hero-first |

每个条目都必须明确：

- 来自哪个主参考；
- 证据类型：源码、官方 / README 截图、本机截图观察或低权重灵感；
- 源码证据：repo、commit、文件路径或 GitHub commit permalink；
- 迁移后落到 shared primitive、Lab-specific layout 还是 blueprint-only；
- 不可复制内容：外部项目中不进入 `z-pet` 的框架、业务或密度；
- 是否进入真实 Lab；
- 是否需要长期设计文档回填。

Raycast / Linear 相关观察如果进入表格，证据类型必须标为 `inspiration-only`，且必须同时绑定至少一个 Chatbox / Cherry Studio / Open WebUI 的开源主证据后才能影响实现。

## 目标界面方向

真实 Lab 的第一屏应从当前的“左侧介绍 + 大标题 + 两张卡片”调整为：

```text
Lab shell
  sidebar / compact stage nav
  main
    task summary toolbar
      current stage + status + slot coverage + primary action
    workspace
      canvas / preview
      inspector / summary
    action row / status strip
```

各页面方向：

- 人设图：左或中间是 persona canvas，右侧是 inspector；主操作在 toolbar 或 action row。
- 槽位素材：canvas 是 contact sheet / current slot preview，右侧是 stage progress + slot coverage row list。
- 安装审阅：preview grid 是主视觉，summary / coverage / install action 是右侧或下方辅助区。
- 配置：provider credential detail 不再像普通表单卡片，而是 provider object header + credential section + local environment / diagnostics disclosure。

应移除或显著降级：

- 大标题 hero；
- 首屏长说明；
- 同级 section card grid；
- 标签堆式 slot coverage；
- 没有当前对象的抽象状态卡片；
- 只为了“看起来完整”而添加的解释性文本。

## 波次计划

### Wave 0：视觉审计与主参考收敛

状态：已完成（2026-06-08）。产物见 `docs/navigation/2026-06-07-lab-ui-hardening-visual-reference.md`。

完成摘要：

- 主参考固定为 `Chatbox + Cherry Studio + Open WebUI`，分别承担 compact shell、provider detail / credential section、split pane / artifact / status row 的 Lab 视觉职责。
- Raycast / Linear 已降级为 `inspiration-only`，只作为 hairline、surface ladder、紧凑圆角和状态层级的低权重旁证。
- 已产出 Lab 专用 visual translation table，覆盖 sidebar、toolbar、canvas、inspector、status strip、row list、disclosure、radius / shadow、typography 和 action row。
- 已标出真实 Lab 需要删除 / 降级的旧 UI 语言：`.pet-lab-hero`、section card grid、表单卡片堆叠、tag pile 和没有当前对象的抽象状态卡片。
- 已明确 shared primitive 与 Lab-specific layout 边界：`list-row`、`status-strip`、`disclosure`、`segmented-control` 可提升；canvas、slot coverage 业务结构、package review 和 Hatch action row 保留为 Lab 领域布局。

目标：

- 把上一轮“调研有效但视觉弱”的评阅转成明确设计输入。
- 收敛主参考，不继续泛调研。
- 产出 visual translation table。

建议动作：

- 复核 `docs/navigation/2026-06-07-modern-ai-conversation-and-settings-ui-reference.md`、`docs/design/modern-desktop-tool-ui-design.md`、`docs/design/hatch-generation-ui-design.md`。
- 固定 2-3 个开源主参考：默认 `Chatbox + Cherry Studio + Open WebUI`。
- 为每个开源主参考收集 3-5 个截图证据或官方 / README 图；如使用本机截图，按仓库规则不提交 PNG，只在文档中记录来源、尺寸和观察。
- 为每个准备落地的视觉决策补源码证据：repo、commit、文件路径、commit permalink、观察到的 UI 规则和 `z-pet` 落点。
- 将 Raycast / Linear 降级为 `inspiration-only`，只记录可辅助判断的紧凑工具感、hairline、surface ladder 和状态层级，不作为主证据。
- 对当前 Lab Blueprint 和真实 Lab 做一次视觉差距表：哪些已经符合，哪些只是名义符合，哪些明显违背。
- 新增 `visual translation table` 到本文或拆出 `docs/navigation/2026-06-07-lab-ui-hardening-visual-reference.md`。

验收：

- 明确开源主参考组合，且每个参考只承担 1-3 个视觉职责。
- 形成视觉迁移表，包含尺寸、密度、层级、状态、控件、落点、证据类型、源码 / 截图来源、调查 commit、不可复制内容和验收方式。
- 每个进入真实实现的条目至少有一个 Chatbox / Cherry Studio / Open WebUI 的开源源码证据；Raycast / Linear 只能作为旁证。
- 标出真实 Lab 必须删除 / 降级的旧 UI 语言。
- 明确哪些内容进入 shared primitive，哪些保留 Lab-specific layout。

### Wave 1：Standalone Lab Blueprint 审阅入口

状态：已完成（2026-06-08）。入口为 `?view=playground&demo=lab-blueprint&frame=standalone`。

目标：

- 让蓝图可以按真实目标窗口审阅，而不是被 playground 外层压缩。

建议动作：

- 为 Lab Blueprint 增加 full-frame / standalone 模式，例如：

```text
?view=playground&demo=lab-blueprint&frame=standalone
```

- standalone 模式隐藏 playground 外层侧栏，只展示目标 Lab 窗口或目标 stage。
- 明确 `1100x760`、`820x620`、`560x420` 三档视口下蓝图真实占用尺寸。
- 如现有 playground 架构不适合 query 参数，可新增独立 `?view=lab-blueprint` 开发入口，但必须保持静态、无业务副作用。

验收：

- `1100x760` 下蓝图窗口不再被 playground 侧栏压缩。
- DOM 中有稳定锚点区分普通 playground 与 standalone frame。
- `npx vitest run src/playground/pet-playground-lab-blueprint-demo.test.ts src/playground/pet-playground-registry.test.ts` 通过。
- 浏览器检查记录三档尺寸、DPR、入口 URL 和是否出现页面级横向溢出。

### Wave 2：硬 UI Primitive 与 Token 候选

状态：已完成（2026-06-08）。`pet-ui-list-row`、`pet-ui-status-strip`、`pet-ui-disclosure`、`pet-ui-segmented-control` 已进入 shared primitive 和 UI governance showcase。

目标：

- 补齐 Lab 做硬所需的基础控件，避免页面继续用 card / form / button 拼凑。

建议动作：

- 在 `src/styles/ui-primitives.css` 或候选样式中评估并实现：
  - `pet-ui-list-row`
  - `pet-ui-status-strip`
  - `pet-ui-disclosure`
  - `pet-ui-segmented-control`
  - compact object header / toolbar group
  - 更明确的 icon button / toolbar icon state
- 不把 Lab canvas、slot coverage、package review 这类完整业务结构提升为 shared primitive。
- 更新 `src/styles.test.ts` 或相关样式测试，防止 Lab 再次重定义基础外壳。
- 在 `?view=playground&demo=ui-governance` 或 Lab standalone blueprint 中补样本。

验收：

- 新 primitive 有静态样本和最小测试覆盖。
- 文档明确它们跨 surface 的复用理由。
- Lab 不再用 ad hoc tag pile / card pile 代替 list row 或 status strip。
- `npm test` 通过。

### Wave 3：Lab Blueprint Visual Hardening

状态：已完成（2026-06-08）。蓝图四状态保持覆盖，并接入 toolbar、status strip、canvas / inspector、row list、object header 和 disclosure。

目标：

- 先把静态蓝图打到目标气质，再迁移真实 Lab。

建议动作：

- 根据 visual translation table 重做 Lab Blueprint 的视觉结构。
- 降低大标题存在感，强化 task summary toolbar。
- 让 preview / canvas 成为视觉重心，而不是让表单和说明平均分布。
- slot coverage 改为 row list，状态 chip 更短、更语义化。
- 配置页改成 provider object header + credential section + disclosure，而不是普通卡片表单。
- 减少大 radius、大卡片和解释性文案；用 hairline、surface ladder、compact rows 建立硬朗工具感。

验收：

- 蓝图四类状态仍覆盖：人设图输入、槽位素材任务中、安装前审阅、配置页。
- standalone 三档视口检查通过。
- 人工 QA 明确通过：
  - 第一眼能识别当前对象 / 当前任务；
  - 主操作集中；
  - canvas / preview 是视觉重心；
  - 没有 section card stack；
  - 能看出 Chatbox / Cherry Studio / Open WebUI 中至少两类开源主参考痕迹。
- 新增 / 重构的 toolbar、row list、status strip、object header、canvas / inspector 布局都能回链 visual translation table 的具体条目。
- `npx vitest run src/playground/pet-playground-lab-blueprint-demo.test.ts src/styles.test.ts` 通过。

### Wave 4：真实 Lab 结构迁移

状态：已完成（2026-06-08）。真实 Lab 保留业务语义和 `data-lab-*` 锚点，主结构已迁移为 hardened workspace。

目标：

- 让真实 `?view=lab` 跟上硬化后的蓝图，而不是只接入 primitive。

建议动作：

- 重组 `src/lab/app.ts` markup：
  - 移除 hero-first 结构；
  - 新增 task summary toolbar；
  - 将 persona form 收敛为 inspector；
  - 将 preview / contact sheet / package review 收敛为 canvas；
  - 将 workflow steps / slot coverage 收敛为 summary / row list；
  - 将 actions 集中到 toolbar / action row；
  - 配置页采用 provider object header + credential section。
- 收窄 `src/styles/lab.css`：
  - 删除残留 `.pet-lab-hero` 主导布局；
  - 删除 section card grid 默认语言；
  - 保留 Lab-specific canvas / inspector / summary / action row / fallback。
- 保持现有业务语义和测试锚点，不改变 task runner、credential store、package review 行为。
- 在实现说明或文档回填中记录主要布局和 primitive 对应的 visual translation table 条目，确保真实 Lab 的可见视觉效果仍来自开源主证据链。

验收：

- `npx vitest run src/lab/app.test.ts src/styles.test.ts` 通过。
- `npm test` 通过。
- `npm run build` 通过。
- 真实 Lab DOM 至少有稳定锚点覆盖：
  - task summary toolbar；
  - canvas / preview；
  - inspector；
  - status strip；
  - slot coverage row list；
  - stage progress；
  - package review；
  - credential section；
  - action row。
- 新增 / 重构的 primitive、toolbar、row list、status strip、object header、canvas / inspector 布局均有 translation table 回链。
- `src/styles/lab.css` 不再由 hero + grid + panel 作为主结构。

### Wave 5：视觉 QA 与气质验收

状态：已完成（2026-06-08）。三档 standalone blueprint 与真实 Lab 均无页面级横向 overflow，记录见“收口摘要”。

目标：

- 把“UI 够不够硬”变成可复查的人工验收，而不是只靠开发者自评。

建议动作：

- 对 standalone Lab Blueprint 和真实 Lab 分别做 `1100x760`、`820x620`、`560x420` 三档浏览器检查。
- 记录入口 URL、尺寸、DPR、日期、DOM / overflow 度量和人工观察结论。
- 截图 PNG 只作为本地 QA 产物，不提交 Git。
- 增加人工 QA checklist：
  - 第一眼视觉重心是否明确；
  - 是否像工具，而不是说明页；
  - 是否有当前对象 / 当前任务；
  - 主操作是否集中；
  - 状态是否短、低噪音、可扫读；
  - 是否还有过多同级卡片；
  - 是否能看出 Chatbox / Cherry Studio / Open WebUI 的开源主参考痕迹；
  - Raycast / Linear 是否只作为低权重旁证，没有替代开源主证据；
  - 极小窗口下主操作是否可达；
  - 长中文、slot 名称、按钮组是否不遮挡。

验收：

- 三档真实 Lab 与 standalone blueprint 均无页面级横向溢出。
- 人工 QA checklist 全部有记录，不能只写“看起来可以”。
- 如检查发现视觉方向仍弱，应回到 Wave 3 / 4 迭代，不能直接收口。

### Wave 6：长期设计文档回填与收口

状态：已完成（2026-06-08）。长期设计文档已回填，本文已移入 `docs/development/done/`。

目标：

- 把稳定视觉方向提升为长期规则，避免本路线成为孤立审美记录。

建议动作：

- 更新 `docs/design/hatch-generation-ui-design.md`：
  - 写入 hardened Lab workspace 的最终结构；
  - 删除或修正仍可能暗示 hero/card stack 的旧描述。
- 更新 `docs/design/modern-desktop-tool-ui-design.md`：
  - 补充主参考收敛、visual translation table 和硬 UI 验收规则。
- 更新 `docs/design/ui-governance.md`：
  - 如新增 primitive，记录其共享边界；
  - 明确哪些仍是 Lab-specific layout。
- 必要时更新 `docs/design/INDEX.md` 和 `docs/AGENT_NAV.md`。
- 完成后把本文移入 `docs/development/done/`，同步 `docs/development/README.md`。

验收：

- 长期设计文档与真实实现一致。
- 后续 Agent 修改 Lab UI 前能从 `docs/AGENT_NAV.md` 找到 hardened 路线与长期规范。
- `npm run docs:check` 通过。

## 代码落点

预计涉及：

- `src/playground/pet-playground-lab-blueprint-demo.ts`
- `src/playground/pet-playground-app.ts`
- `src/playground/pet-playground-registry.ts`
- `src/styles/playground-lab-blueprint.css`
- `src/styles/playground.css`
- `src/styles/ui-primitives.css`
- `src/styles/ui-primitive-adapters.css`
- `src/styles.test.ts`
- `src/lab/app.ts`
- `src/styles/lab.css`
- `src/lab/app.test.ts`

预计文档落点：

- `docs/development/2026-06-07-lab-ui-hardening-visual-direction-roadmap.md`
- `docs/navigation/2026-06-07-lab-ui-hardening-visual-reference.md`（如 Wave 0 拆出独立视觉参考）
- `docs/design/hatch-generation-ui-design.md`
- `docs/design/modern-desktop-tool-ui-design.md`
- `docs/design/ui-governance.md`
- `docs/design/INDEX.md`
- `docs/AGENT_NAV.md`

## 验证命令

常规：

```bash
npm run docs:check
npm test
npm run build
```

Lab / Blueprint 切片：

```bash
npx vitest run src/playground/pet-playground-registry.test.ts src/playground/pet-playground-lab-blueprint-demo.test.ts src/styles.test.ts
npx vitest run src/lab/app.test.ts src/styles.test.ts
```

## 风险与注意事项

- 如果 Wave 0 没有收敛主参考，后续仍会回到“什么都参考一点”的温和卡片化。
- 如果只改蓝图不改真实 Lab，用户仍看不到 UI 变硬。
- 如果只改真实 Lab 不先硬化蓝图，业务状态会再次和视觉探索纠缠。
- 如果把所有 Lab 结构都提升为 shared primitive，会污染 `ui-primitives.css`，后续聊天和设置页会被迫继承错误抽象。
- 如果为了硬朗而过度降低留白、增大边框对比或缩小字号，Lab 会变成后台工具而不是桌面 authoring surface。
- 如果忽略 Tauri titlebar 安全区，浏览器里看起来正确的布局可能在桌面壳里错位。

## 当前决策

- 先硬化 Lab，不同时重画全项目。
- 主参考必须收敛，默认使用 `Chatbox + Cherry Studio + Open WebUI`。
- Raycast / Linear 降级为 `inspiration-only`，只能作为低权重旁证，不能作为 visual translation table 或真实实现的主证据。
- 视觉迁移必须写成 translation table，不能停留在“借鉴某某”的描述。
- 可见视觉效果必须有开源项目证据链：源码 permalink / 调查 commit / 文件路径 / 截图观察 / `z-pet` 落点。
- standalone blueprint 是真实迁移前门禁。
- 真实 Lab 必须移除 hero-first 和 section card stack 主导结构。
- 验收必须包含“气质”和“参考痕迹”，不只检查无溢出和测试通过。
