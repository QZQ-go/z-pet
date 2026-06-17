# Agentic UI Development Governance Roadmap

> 类型：development task plan
> 创建日期：2026-06-09
> 状态：frozen / historical
> 相关长期文档：`docs/design/ui-north-star.md`、`docs/design/modern-desktop-tool-ui-design.md`、`docs/design/ui-governance.md`、`docs/design/control-console-ui-design.md`、`docs/design/hatch-generation-ui-design.md`、`docs/design/chat-window-ui-design.md`
> 相关调研文档：`docs/navigation/2026-06-09-agentic-ui-development-community-methods.md`、`docs/navigation/2026-06-07-lab-ui-hardening-visual-reference.md`、`docs/navigation/2026-06-07-modern-ai-conversation-and-settings-ui-reference.md`
> 后续接手路线：`docs/development/2026-06-15-control-console-framework-refactor-roadmap.md`

## 冻结说明

本文已从 active development 路线冻结为历史追溯资料。其长期有效产物已经提升到 `docs/design/ui-agent-contract.md`、`docs/design/ui-governance.md`、`docs/design/INDEX.md`、`docs/AGENT_NAV.md` 和 `src/styles-agentic-ui-gates.test.ts`。

本文后半段的真实 UI 迁移计划不再作为当前执行入口：App 内 Lab / Hatch UI 已冻结，桌宠生成默认转向外部 Agent skill / toolchain，App 只保留 `.zpet` / Hatch 结果导入与安装前审阅；真实控制台迁移由 `docs/development/2026-06-15-control-console-framework-refactor-roadmap.md` 接手。当前 UI 改造事实应以长期 design 文档、当前代码和 active development 文档为准。

## 背景

`z-pet` 已经完成一轮 UI governance 和 Lab hardening：共享 token、app shell、primitive、standalone blueprint、三档桌面窗口 QA 和长期设计文档都有了基础。但这几轮仍暴露出一个更上游的问题：Agent 在做 UI 时，即使读过 navigation 调研，也容易回到训练集中常见的默认审美。

当前常见偏移包括：

- 把桌面工具表面做成 showcase 或 landing page。
- 使用过大的标题、过松的 gap、过多说明性 copy。
- 用 section card stack 替代 toolbar / row / inspector / disclosure。
- 给工具窗口加装饰性背景、径向光、大阴影和偏软圆角。
- 在 playground shell 中审阅蓝图，导致真实窗口密度和首屏判断失真。

`docs/navigation/2026-06-09-agentic-ui-development-community-methods.md` 的结论已经足够明确：解决路径不是继续扩大外部 UI 调研，而是把 Agent UI 开发从一次性 prompt 改成可复用 workflow，并用确定性 detector 与浏览器 QA 把“不要松散、不要大字、不要卡片化”变成门禁。

## 核心判断

后续 UI 开发应采用这条固定线路：

```text
research evidence
  -> design contract
  -> UI shape brief
  -> standalone blueprint
  -> deterministic detector
  -> browser QA
  -> real surface migration
```

其中：

- `navigation/` 只保留证据、社区方法和外部参考，不直接成为执行规范。
- `design/` 承接稳定规则，尤其是 Agent 开工前必须遵守的短硬契约。
- `development/` 承接波次、迁移顺序和验收清单。
- `src/*.test.ts` 承接可自动判断的 UI anti-pattern gate。
- playground blueprint 必须以 `frame=standalone` 作为视觉验收入口；普通 playground shell 只用于导航和 demo 切换。

## 目标

- 新增 `z-pet UI Agent Contract`，把 `z-pet` 的 surface lane、密度、字号、间距、卡片、圆角、阴影和禁区写成短硬规则。
- 让 Agent 做 UI 前必须先输出 UI shape brief，而不是直接写 HTML / CSS。
- 新增轻量 detector tests，先覆盖 playground blueprint，再逐步覆盖真实长期 surface。
- 收敛当前 `lab-blueprint` 与 `workspace-blueprint` 的 showcase 倾向。
- 为 Lab、Console、AI settings、Chat workspace 后续真实迁移建立统一门禁。
- 把浏览器三档 QA 从“建议”提升为 UI 任务验收步骤。

## 非目标

- 不引入 Impeccable、Figma agent、多 agent 企业框架或新的大型 UI 工具链。
- 不把 Anthropic frontend-design skill 的 bold / memorable 默认审美直接作为 `z-pet` 工具窗口方向。
- 不在本路线直接重写真实 Lab、控制台或聊天窗口业务逻辑。
- 不新增 React、Vue、MUI、Mantine、Ant Design 或其他 UI 框架。
- 不把 playground 变成用户产品入口。
- 不把窄窗口 fallback 扩展成移动端产品兼容承诺。

## 目标产物

| 产物 | 建议位置 | 作用 |
| --- | --- | --- |
| `z-pet UI Agent Contract` | `docs/design/ui-agent-contract.md` | Agent 做 UI 前必须读的短硬规则 |
| UI shape brief 模板 | `docs/design/ui-agent-contract.md` | 让 Agent 先固定对象、任务、层级、状态、操作区和视觉禁区 |
| Agent 导航入口 | `docs/AGENT_NAV.md`、`docs/design/INDEX.md` | 把 UI Agent Contract 加入 UI 任务阅读路径 |
| Detector tests | `src/styles-agentic-ui-gates.test.ts` 或按现有测试命名收口 | 检测大字号、大间距、卡片套卡片、装饰背景、非 standalone 审阅等 |
| Blueprint hardening patches | `src/playground/`、`src/styles/playground-*.css` | 收敛 Lab / workspace blueprint 的展示页倾向 |
| 视觉 QA 记录 | 对应 active development 文档 | 记录 standalone URL、尺寸、DPR、DOM 指标和人工观察 |

## Surface Lane 合同

`z-pet` UI 任务必须先选择 lane。不同 lane 的默认结构和禁区不同，不能用同一套“现代 SaaS”模板处理。

| Surface | Lane | 默认结构 | 禁止默认 |
| --- | --- | --- | --- |
| 控制台 | desktop settings workspace | sidebar / compact nav + workspace header + status strip + section-owned body layout | hero、section card stack、营销式概览、强制双栏 |
| Lab / Hatch | desktop authoring tool | task toolbar + canvas + inspector + coverage rows | 大表单卡片、说明卡片、tag pile |
| 聊天窗口 | companion conversation workspace | history sidebar + message list + composer + optional context pane | 通用 AI admin workspace、RAG / pipeline 常驻 |
| AI 设置 | provider settings workspace | 全宽连接列表 + credential section + model manager + advanced disclosure；只有真实 selected provider detail 才使用 list/detail | 单个巨型表单、HTTP / payload 主层平铺、重复 overview/detail 双列表 |
| 右键菜单 | compact system menu | Chrome-like menu rows | app shell、card、large CTA |
| 主桌宠 | object / runtime surface | pet stage / runtime card | settings shell、dashboard |

## UI Shape Brief

任何新 UI、蓝图或 hardening 任务，在写代码前先写 8-12 行 brief。brief 可以放在开发文档、PR 描述或任务回复中，不必每次新增长期文档。

```text
Surface lane:
Current object:
Primary user task:
Main layout:
Information hierarchy:
State expression:
Action area:
Density budget:
Card / surface budget:
Typography budget:
Anti-pattern to avoid:
Standalone QA URL:
```

示例：

```text
Surface lane: desktop authoring tool
Current object: 当前 Hatch 生成任务
Primary user task: 审阅 slot 覆盖并继续生成
Main layout: task toolbar + canvas/contact sheet + coverage rows + inspector
Information hierarchy: task status 主层，provider diagnostics 折叠
State expression: status strip + list row value + short tag
Action area: toolbar / sticky action row
Density budget: main gap 8-12px, window padding 12-16px
Card / surface budget: no section card stack, no card-in-card
Typography budget: tool title <= 21px, body/control 12-14px, no 28px+
Anti-pattern to avoid: showcase intro, radial decoration, tag pile
Standalone QA URL: ?view=playground&demo=lab-blueprint&frame=standalone
```

## Detector 候选规则

第一版 detector 先做低成本静态检查，优先覆盖 `src/styles/playground-*-blueprint.css` 和 `src/playground/*blueprint*.ts`。规则稳定后再扩展到 `lab.css`、`console.css`、`chat.css` 等真实 surface。

| 检测项 | 建议规则 | 目的 |
| --- | --- | --- |
| 大字号 | 工具 surface 中 `font-size >= 28px` 报警；真实 hero 需显式豁免 | 防止 hero 化 |
| 大间距 | 主区 `gap >= 18px`、`padding >= 24px` 报警 | 防止松散 |
| 大圆角 | 常规 panel / card `border-radius >= 12px` 报警 | 防止软卡片化 |
| 大阴影 | 非 modal / popover 出现大 shadow 报警 | 防止漂浮卡片 |
| 背景装饰 | 工具窗口主区出现 `radial-gradient` 或 decorative blob 报警 | 防止装饰抢层级 |
| 嵌套卡片 | `.pet-ui-surface-card` 内再出现 card / panel / summary 报警 | 防止 card-in-card |
| showcase intro | blueprint 出现 `__intro` 或 hero-scale h1 报警 | 防止蓝图变展板 |
| shared primitive 漂移 | 页面 CSS 重新定义 button / field / row / strip 基础外壳报警 | 保持 UI governance 边界 |
| standalone QA | blueprint development 文档必须记录 `frame=standalone` 入口 | 防止 playground shell 误判 |

第二版 detector 可补浏览器 DOM 指标：

- `scrollWidth > clientWidth`。
- button / row / chip 文本超出 bounding box。
- card-like 节点数量超过 surface 预算。
- shadow 节点数量超过 surface 预算。
- 首屏缺少 current object / canvas / selected detail / composer 等 lane anchor。

## 浏览器 QA 合同

每次 UI hardening、blueprint 或真实 surface 迁移都必须记录三档桌面窗口观察。

固定尺寸：

- 标准：`1100x760`
- 紧凑：`820x620`
- 极小：`560x420`

记录项：

| 入口 | 尺寸 | DPR | 横向 overflow | DOM 指标 | 人工观察 |
| --- | --- | --- | --- | --- | --- |
| `?view=playground&demo=<demo>&frame=standalone` | `1100x760` | 1 | TBD | max font / card-like / shadow / workspace rect | TBD |
| `?view=playground&demo=<demo>&frame=standalone` | `820x620` | 1 | TBD | max font / card-like / shadow / workspace rect | TBD |
| `?view=playground&demo=<demo>&frame=standalone` | `560x420` | 1 | TBD | max font / card-like / shadow / workspace rect | TBD |

人工观察至少回答：

- 第一眼是否能识别当前对象。
- 主操作是否集中在 toolbar / action row。
- 低频诊断是否折叠或降级。
- 是否存在 section card stack 或 card-in-card。
- 文本、按钮、chip、row 是否互相遮挡或溢出。

截图文件不提交到 Git。需要长期追溯时只记录 URL、尺寸、DPR、DOM 指标和人工观察结论。

## 波次计划

### Wave 0：路线文档

状态：已完成。

目标：

- 新增本文。
- 明确 community methods 调研的提升路径。
- 把最终线路固定为 `contract -> brief -> detector -> browser QA -> migration`。
- 更新 `docs/development/README.md` active 入口。

验收：

- 本文存在于 `docs/development/` 根目录。
- `docs/development/README.md` 的 Active 列表包含本文。
- 本文明确目标产物、detector 候选、浏览器 QA 合同和波次计划。

结果：

- 已新增本文。
- 已把本文加入 `docs/development/README.md` Active 列表。
- 已提交文档基线：`2ffe6e3 docs: add agentic UI governance roadmap`。

### Wave 1：UI Agent Contract 提升

状态：已完成。

目标：

- 新增 `docs/design/ui-agent-contract.md`。
- 把 surface lane、UI shape brief、密度预算、卡片预算、字号预算、禁区和 QA 合同提升为长期设计规范。
- 更新 `docs/design/INDEX.md` 和 `docs/AGENT_NAV.md` 的 UI 任务入口。
- 在 `docs/navigation/2026-06-09-agentic-ui-development-community-methods.md` 中保留 research 状态，不把 navigation 当执行规范。

验收：

- UI 任务阅读路径中出现 `ui-agent-contract.md`。
- Contract 文档短而硬，不重复 community research 的长证据链。
- Contract 明确 `navigation/` 是证据层，`design/` 才是长期执行层。

结果：

- 已新增 `docs/design/ui-agent-contract.md`。
- 已更新 `docs/design/INDEX.md`，把 UI Agent Contract 加入设计索引和控制台 / Hatch / 聊天 UI 阅读顺序。
- 已更新 `docs/AGENT_NAV.md`，把控制台 UI 与 Hatch / Lab UI 入口接到 UI Agent Contract 和本文。

### Wave 2：Detector 第一版

状态：已完成。

目标：

- 新增 agentic UI gate 测试。
- 第一版只做静态 CSS / TS 扫描，降低落地成本。
- 先覆盖 playground blueprint，避免误伤历史真实页面。
- 为每条规则提供豁免注释或 allowlist 机制，避免合理 hero / modal 被误判。

建议覆盖：

- `src/styles/playground-lab-blueprint.css`
- `src/styles/playground-workspace-blueprint.css`
- `src/styles/playground-console-blueprint.css`
- `src/playground/pet-playground-lab-blueprint-demo.ts`
- `src/playground/pet-playground-workspace-blueprint-demo.ts`
- `src/playground/pet-playground-console-blueprint-demo.ts`

验收：

- `npx vitest run <agentic-ui-gate-test>` 通过。
- 测试能识别至少：大字号、大 gap、大圆角、radial-gradient、`__intro`、card-in-card 倾向。
- 检查失败时给出文件路径、命中片段和建议处理方向。

当前进展：

- 已新增 `src/styles-agentic-ui-gates.test.ts`。
- 第一版 detector 覆盖 playground Lab / workspace / console blueprint 的 CSS 与 TS。
- 已为当前已知待整改项建立带 Wave 原因的 allowlist，避免把 Wave 3 的整改对象误判成已完成。

结果：

- `npx vitest run src/styles-agentic-ui-gates.test.ts` 已通过。
- Detector 已覆盖大字号、大 gap / padding、大圆角、`radial-gradient`、`__intro` 和 card-in-card 倾向。
- 当前 allowlist 明确把 workspace blueprint showcase split、Lab quiet pass 和 console blueprint hardening 归到 Wave 3 / Wave 5。

### Wave 3：Blueprint 收敛

状态：已完成。

目标：

- `lab-blueprint` 做 quiet pass。
- `workspace-blueprint` 拆分为独立 conversation 与 settings blueprint，避免上下堆叠 showcase。
- 所有 blueprint 的主要视觉 QA 入口改为 `frame=standalone`。

Lab quiet pass 建议：

- 降低外层窗口圆角和大阴影。
- 移除主区径向背景光。
- 压缩 toolbar 高度和说明 copy。
- 减少 summary / review / config 的 panel 外壳。
- 保留 canvas、inspector、status strip、list row 和 disclosure 作为主结构。

Workspace split 建议：

- 新增或重命名 `conversation-workspace-blueprint`。
- 新增或重命名 `settings-workspace-blueprint`。
- 每个 demo 只展示一个真实窗口状态，不再使用 intro + 两个窗口堆叠。

验收：

- `workspace-blueprint` 不再作为两个大窗口 showcase。
- `lab-blueprint` 在 `1100x760` standalone 下首屏能识别当前对象和主操作。
- Detector 第一版通过。
- 对应 playground registry 和测试已更新。

结果：

- 已移除 `workspace-blueprint` 注册入口，并拆分为 `conversation-workspace-blueprint` 与 `settings-workspace-blueprint`。
- Conversation / settings blueprint 不再使用 intro + 两个大窗口堆叠的 showcase 结构。
- Settings workspace blueprint 已把 credential / model / diagnostics 从 surface-card 堆叠收敛为 detail section、field stack、model row 和 disclosure。
- Lab blueprint quiet pass 已降低窗口 / panel 圆角、减弱外层阴影，并移除径向装饰背景。
- Detector allowlist 已自动清理 workspace 和 Lab 相关豁免；剩余豁免仅指向 console blueprint 的 Wave 5 hardening 债。

### Wave 4：真实 Lab / Hatch 验证迁移

状态：待开始。

目标：

- 以 Lab / Hatch 作为第一块真实 surface 验证新工作流。
- 真实迁移前必须提交 UI shape brief。
- 真实页面只组合 shared primitive 与 Lab-specific layout，不重新定义基础按钮、field、row、strip、disclosure 外壳。
- 完成三档浏览器 QA。

验收：

- 真实 `?view=lab` 不再 hero-first 或 section card stack。
- 当前对象、主任务和主操作在首屏明确。
- `npm test` 和 `npm run build` 通过。
- 稳定规则回填到 `docs/design/hatch-generation-ui-design.md` 或 `docs/design/ui-governance.md`。

### Wave 5：控制台与 AI Settings 接入

状态：待开始。

目标：

- 与 `docs/development/2026-06-08-control-console-ui-refactor-blueprint-roadmap.md` 对齐。
- 先让 console blueprint 和真实 console 迁移遵守 UI Agent Contract。
- AI settings workspace 采用全宽连接管理列表、credential section、model manager、advanced disclosure；只有真实 selected provider detail 才使用 list/detail。
- 低频诊断不进入普通主层。

验收：

- 控制台相关 UI 任务都有 shape brief。
- console blueprint / real console 三档 QA 记录完整。
- detector 覆盖 console blueprint。
- 稳定规则回填到 `docs/design/control-console-ui-design.md`。

### Wave 6：Chat Workspace 独立推进

状态：待开始。

目标：

- 聊天窗口按 companion conversation workspace 独立推进，不再和 settings showcase 绑在一个 demo 中。
- history sidebar、message list、composer、attachment tray、context pane 各自保持边界。
- 不把聊天窗口扩成通用 AI 后台。

验收：

- conversation blueprint 或真实 chat hardening 不出现 settings workspace 混入。
- composer 不被过密工具按钮污染。
- 稳定规则回填到 `docs/design/chat-window-ui-design.md`。

## 与现有路线的关系

- 本文是 Agentic UI 开发治理总路线，优先解决“Agent 如何稳定做 UI”。
- `2026-06-08-control-console-ui-refactor-blueprint-roadmap.md` 是控制台专项路线，后续应消费本文的 contract、detector 和 QA 合同。
- 已归档的 Lab hardening 与 UI modernization 文档保留历史追溯；后续真实 Lab 工作按本文的新门禁推进。
- `docs/navigation/2026-06-09-agentic-ui-development-community-methods.md` 保留为社区方法证据，不直接替代本文和后续 design contract。

## 风险与处理

| 风险 | 处理方式 |
| --- | --- |
| detector 过严导致合理 UI 被误判 | 第一版只覆盖 blueprint；提供 allowlist 与注释豁免 |
| 文档太长导致 Agent 不读 | Contract 文档必须短，community research 保持在 navigation |
| 浏览器 QA 成本上升 | 固定三档尺寸和少量 DOM 指标，不要求提交截图 |
| 继续在 playground shell 里误判密度 | 所有 blueprint 视觉验收 URL 必须带 `frame=standalone` |
| 多条 UI 路线互相打架 | 本文只提供开发治理门禁，具体 surface 仍以对应 design 文档为长期事实 |

## 完成条件

这条路线可以归档到 `docs/development/done/` 的条件：

- `docs/design/ui-agent-contract.md` 已存在并被 `docs/AGENT_NAV.md` 和 `docs/design/INDEX.md` 引用。
- Detector 第一版已落地并纳入常用测试。
- Lab / workspace blueprint 的 showcase 倾向已收敛。
- 至少一个真实 surface 按 `shape brief -> standalone blueprint -> detector -> browser QA -> migration` 完成迁移并回填长期设计文档。
- `docs/development/README.md`、相关 design 文档和 active roadmap 引用已同步。
