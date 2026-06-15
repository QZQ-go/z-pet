# Agentic UI Development Community Methods

> 类型：navigation research report
> 调查日期：2026-06-09
> 适用范围：研究社区与工具链如何让 AI coding agent 更稳定地开发高质量 UI，并判断哪些方法可迁移到 `z-pet` 的 playground 蓝图、真实工具窗口和 UI governance
> 状态：research

## 结论摘要

社区里比较有效的方法并不是“再给 Agent 多看几张好看的图”，而是把 UI 生成从一次性 prompt 改成一套可复用的工作流：

1. **项目上下文文件**：让 Agent 先知道这是 brand / marketing、product app、dashboard、desktop tool 还是 game；不同类型的默认密度、字体、卡片、留白完全不同。
2. **语义中间层**：先描述当前对象、用户任务、信息层级、状态、操作区和约束，再写代码；不要直接从“做得现代一点”跳到 HTML / CSS。
3. **确定性 detector / gate**：用无模型规则检测过度卡片化、过大字号、紫蓝渐变、大圆角、灰字低对比、嵌套卡片、text overflow、响应式溢出等常见 Agent UI 味。
4. **浏览器视觉迭代**：Agent 必须打开真实页面，截图 / DOM / overflow / pixel 观察后再 polish，而不是只写完代码和跑测试。
5. **人类审美输入前置**：用户或项目文档要明确 anti-reference、密度偏好、可接受的视觉性格和不可接受的默认模式；否则 Agent 会回到训练集中最常见的 SaaS 模板。

对 `z-pet` 的核心判断：

- `z-pet` 的控制台、Lab / Hatch、聊天和设置表面属于 **desktop product tool**，不是 brand / marketing，也不是普通 SaaS landing page。
- 通用 frontend design skill 的“大胆、难忘、强视觉”方向可以帮助避免平庸，但如果不叠加 `z-pet` 的工具密度约束，容易从“卡片松散”漂到“装饰过强”。
- 更适合 `z-pet` 的方法是：保留 `docs/design/` 的视觉方向，新增一份短而硬的 `z-pet UI Agent Contract`，再配一个轻量 detector，把“不要松散、不要大字、不要卡片套卡片”变成验收项。

## 证据来源

| 来源 | 类型 | 关键观察 | 对 `z-pet` 的可迁移点 | 风险 / 不迁移点 |
| --- | --- | --- | --- | --- |
| [Anthropic: Improving frontend design through Skills](https://claude.com/blog/improving-frontend-design-through-skills) | 官方方法论 | 用 Skill 注入可复用设计知识，让 Agent 不只依赖一次性 prompt | 把 `z-pet` 的 UI 偏好、surface 类型和 anti-pattern 固化成短规则 | 官方文章偏通用，不会替 `z-pet` 决定密度 |
| [Anthropic frontend-design Skill](https://github.com/anthropics/skills/tree/main/skills/frontend-design) | 官方 skill | 明确反制 generic AI aesthetics，要求选择清晰审美方向、避免模板化 | 证明“设计偏好需要写进 skill / 指令层”是合理路径 | 其默认鼓励 bold / memorable，可能不适合控制台和 Lab 这类安静工具 |
| [Impeccable](https://github.com/pbakaus/impeccable) | 社区工具 | 用 `PRODUCT.md` / `DESIGN.md`、命令集、浏览器 live iteration 和 deterministic detector rules 反制 Agent 默认 UI 味 | 可借鉴 `init -> shape -> audit -> polish` 流程，以及 detector 思路 | 不应直接引入整套工具或外部命令；应做 `z-pet` 本地小版本 |
| [Semantic Guidance for UI Generation](https://arxiv.org/abs/2601.19171) | HCI 研究 | 用户难以表达和评估设计意图；显式语义表示能提高可控性和可解释性 | 支持在代码前先写语义结构：对象、任务、层级、状态、操作、密度 | 论文系统不是直接可用工程方案 |
| [AI4UI](https://arxiv.org/abs/2512.06046) | Agentic frontend 研究 | 企业级 UI 生成依赖 Gen-AI-friendly grammar、专业 agent 角色、human-in-the-loop 和后处理审阅 | 支持“设计语法 + 专用 review gate + 专家审阅”而非一次性生成 | 企业 Figma / 多 agent 框架过重，不适合当前仓库直接照搬 |

## 社区方法分层

### 1. 上下文层：先定义 surface lane

Impeccable 的 `init` 思路很有价值：先区分 surface 是品牌页还是产品工具，再写设计文档。这个分流能直接解决 Agent 常见误判：

- 把设置页做成 landing page。
- 把 authoring tool 做成 dashboard 卡片墙。
- 把状态表面做成 hero + 两个 CTA。
- 把桌面工具做成移动优先的 SaaS 页面。

`z-pet` 应采用的 lane：

| Surface | Lane | 默认结构 | 禁止默认 |
| --- | --- | --- | --- |
| 控制台 | desktop settings workspace | sidebar + toolbar + status strip + detail workspace | hero、section card stack、营销式概览 |
| Lab / Hatch | desktop authoring tool | task toolbar + canvas + inspector + coverage rows | 大表单卡片、说明卡片、tag pile |
| 聊天窗口 | companion conversation workspace | history sidebar + message list + composer + context pane | 通用 AI 工作台后台、RAG / pipeline 常驻 |
| 右键菜单 | compact system menu | Chrome-like menu rows | app shell、card、large CTA |
| 主桌宠 | object / runtime surface | pet stage / runtime card | settings shell、dashboard |

### 2. 语义层：先 shape，再 build

社区工具的共同点是先 shape，再 code。论文中的 semantic guidance 也说明，设计语义应该作为人类意图和 AI 输出之间的中间表示。

对 `z-pet` 来说，一个 UI 任务在写代码前应先回答：

| 语义 | 必填问题 | 示例 |
| --- | --- | --- |
| 当前对象 | 用户第一眼应该看到什么对象？ | 当前 provider、当前套组、当前生成任务、当前聊天对象 |
| 主任务 | 用户停留在这里要完成什么？ | 配置凭据、审阅素材、继续生成、发送消息 |
| 信息层级 | 哪些是主层，哪些是辅助，哪些要折叠？ | provider 状态在主层，HTTP raw response 在 advanced disclosure |
| 密度 | 这是轻松浏览、工具操作还是诊断？ | Lab 是工具操作，row / field 密度高于普通介绍页 |
| 操作区 | 主操作、次操作、危险操作放哪里？ | toolbar / action row，而不是每张卡一个按钮 |
| 状态表达 | 状态是 chip、strip、row value 还是 dialog？ | coverage 用 list row，连接状态用 status strip |
| 视觉禁区 | 这次最容易滑向什么坏味道？ | 卡片套卡片、大标题、section 说明过多 |

### 3. 规则层：用 detector 反制 Agent 默认分布

Impeccable 的 detector 思路最值得迁移。`z-pet` 不需要完整外部工具，但可以有自己的轻量检查。

候选 detector：

| 检测项 | 建议规则 | 目的 |
| --- | --- | --- |
| 大字号 | 工具表面 CSS 中 `font-size >= 28px` 需要人工说明 | 防止 hero 化 |
| 大间距 | `gap >= 18px`、`padding >= 24px` 在工具主区报警 | 防止松散 |
| 大圆角 | 常规 panel / card `border-radius >= 12px` 报警 | 防止软卡片化 |
| 大阴影 | 非 modal / popover 出现大 shadow 报警 | 防止漂浮卡片 |
| 嵌套卡片 | `.pet-ui-surface-card` 内再出现 card / panel 报警 | 防止 card-in-card |
| 背景装饰 | 工具窗口主区出现 radial-gradient / decorative blob 报警 | 防止装饰抢层级 |
| intro / hero | playground blueprint 出现 `__intro`、hero-scale h1 报警 | 防止 showcase 化 |
| 横向溢出 | 三档 viewport 下 `scrollWidth > clientWidth` 报警 | 防止窄窗口破版 |
| 文本溢出 | button / row / chip 文本超出 bounding box 报警 | 防止生成式长文案破坏控件 |
| 主对象缺失 | 首屏没有 canvas / current object / selected detail anchor 报警 | 防止抽象说明页 |

这些检查可以先放在测试里，只覆盖 playground blueprint 和真实长期 surface，不扫全仓库。

### 4. 浏览器层：必须看真实页面

社区经验里，“live browser iteration”非常关键。Agent 只跑 `npm test` 和 `npm run build`，无法发现：

- 页面看起来松散。
- 首屏被 playground shell 挤压。
- 文字在按钮里不专业。
- 视觉重心不是用户任务。
- 卡片层级太多。

`z-pet` 的建议 QA 流程：

1. 蓝图和真实页面都用 standalone URL 评审，而不是只在 playground shell 里看。
2. 固定三档桌面尺寸：`1100x760`、`820x620`、`560x420`。
3. 记录 DOM 指标：最大字号、card-like 节点数、shadow 节点数、主 workspace rect、横向 overflow。
4. 做人工观察：第一眼是否能识别当前对象；主操作是否集中；低频诊断是否折叠。
5. 只有在视觉 QA 后，才把规则提升到 `docs/design/` 或 `docs/development/`。

## `z-pet` 推荐工作流

### Flow A：新 UI / 蓝图

1. 读 `docs/design/ui-north-star.md`、`docs/design/ui-agent-contract.md`、`docs/design/ui-governance.md` 和目标 surface 文档。
2. 写 8-12 行 UI shape brief：
   - surface lane
   - 当前对象
   - 主任务
   - 主布局
   - 状态表达
   - card / typography / spacing budget
   - anti-pattern
3. 先做静态 blueprint，必须有 standalone frame。
4. 用 shared primitive：button、field、list row、status strip、disclosure、tag。
5. 跑测试 + 浏览器三档 QA + detector。
6. 再迁移真实页面。

### Flow B：已有 UI hardening

1. 先审计真实 DOM，不急着改 CSS。
2. 数 card-like 容器、最大字号、主区 gap、窗口 padding、shadow、圆角。
3. 标出哪些是业务布局，哪些只是“Agent 为了好看加的外壳”。
4. 删除或降级 intro、hero、section card、解释性 copy。
5. 把同级卡片改成 toolbar / row / inspector / disclosure。
6. 用 standalone URL 复查。

### Flow C：Agent prompt 模板

以后让 Agent 做 `z-pet` UI 时，可以把需求写成这种形状：

```text
这是 z-pet 的 desktop product tool surface，不是 landing page。
先按 docs/design/ui-north-star.md、docs/design/ui-agent-contract.md 和 docs/design/ui-governance.md 做 UI shape brief。
本页面第一眼应看到当前对象和主操作，不要 intro/hero。
默认字号 12-14px，工作区标题最多 21px；避免 28px+。
主 grid gap 8-12px，窗口 padding 12-16px。
不要 section card stack，不要 card inside card。
状态用 status strip / list row / tag；低频诊断进 disclosure。
完成后用 standalone URL 做 1100x760、820x620、560x420 浏览器 QA。
```

## 与现有文档的关系

这份文档仍是 navigation research，不直接成为长期 UI 规范。建议后续提升路径：

| 后续产物 | 目录 | 内容 |
| --- | --- | --- |
| `z-pet UI Agent Contract` | `docs/design/` 或 `docs/development/` | Agent 做 UI 前必须读的短硬规则 |
| Blueprint detector tests | `src/*.test.ts` | 大字号、大间距、卡片套卡片、横向 overflow 等低成本检查 |
| Playground QA 模板 | `docs/development/` | standalone URL、尺寸、DPR、DOM 指标、人工观察 |
| Surface shape brief 模板 | `docs/design/` | 控制台、Lab、聊天、设置各自的语义 brief |

## 对当前蓝图问题的直接判断

`lab-blueprint` 的问题主要是还残留一部分 showcase / decorative shell：

- 外层窗口圆角和阴影偏大。
- 主区有径向背景光。
- canvas / inspector / summary / review 仍带较明显 panel 感。
- 在非 standalone playground shell 下会被压缩，导致审阅误差。

`workspace-blueprint` 的问题更根本：

- 它同时展示 conversation 和 settings 两个大窗口，本质是 showcase，不是真实工作区。
- intro header 会诱导 Agent 继续做说明页。
- 上下堆叠两个窗口会让密度判断失真。

建议：

1. `workspace-blueprint` 拆成 `conversation-workspace-blueprint` 和 `settings-workspace-blueprint`。
2. 蓝图默认验收 URL 改为 `frame=standalone`。
3. 新增 detector，把 card budget、font budget、gap budget 写进测试。
4. 下一轮 Lab hardening 先做 quiet pass：降圆角、去大阴影、去装饰背景、压缩 toolbar、减少 panel 外壳。

## 不建议采用的做法

- 不直接引入 Impeccable 到仓库作为运行时或子模块；它适合作为方法参考。
- 不把 Anthropic frontend-design skill 的 bold aesthetic 直接作为 `z-pet` 工具窗口默认方向。
- 不把 Figma / 企业多 agent 框架作为当前必要前置。
- 不继续扩大 navigation 调研来替代本地 detector 和浏览器 QA。
- 不让 playground showcase 继续作为真实 UI 的主要验收环境。
