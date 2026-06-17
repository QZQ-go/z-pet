# UI Agent Contract

## 文档目的

这份文档是 Agent 修改 `z-pet` UI 前必须遵守的短契约。它不替代 `ui-north-star.md`、`modern-desktop-tool-ui-design.md` 或具体 surface 文档；它只把最容易被 Agent 忘掉的执行规则压缩成开工门禁。

长证据链和社区方法保留在 `docs/navigation/2026-06-09-agentic-ui-development-community-methods.md`。执行时以本文、`docs/design/` 具体 surface 文档和 active development 文档为准。

## 总原则

`z-pet` 是 Tauri 桌面桌宠应用。控制台、Lab / Hatch、聊天窗口和 AI 设置属于 desktop product tool，不是 landing page、品牌官网、移动端 SaaS 或服务端 admin console。

Agent 做 UI 时应优先呈现用户可操作的当前对象、当前任务、状态和主操作；不要用大标题、长说明、展示页 intro 或卡片墙来解释功能。

正式 UI 默认遵守“界面自明优先”：能通过对象名、字段 label、状态 chip、控件形态、布局位置和操作反馈表达的内容，不再额外写说明。helper、空状态和错误提示只在能消除真实误解或给出下一步时出现。

默认追求现代简约，必要时可以接近极简：每个元素都应服务当前对象、状态或操作。不能说清这个元素为什么存在，就先删除它。不要为了“丰富”加入装饰、说明、卡片、标签、背景效果或额外分区。

## 开工顺序

UI 任务在写代码前先读：

1. `docs/design/ui-agent-contract.md`
2. `docs/design/ui-north-star.md`
3. `docs/design/ui-governance.md`
4. `docs/design/modern-desktop-tool-ui-design.md`
5. 目标 surface 文档，例如 `control-console-ui-design.md`、`hatch-generation-ui-design.md` 或 `chat-window-ui-design.md`
6. 相关 active `docs/development/` 路线

如果需要引用外部调研，只把 `docs/navigation/` 当证据层，不把 navigation 结论直接当执行规范。

## Surface Lane

每个 UI 任务必须先选择 lane。

| Surface | Lane | 默认结构 | 禁止默认 |
| --- | --- | --- | --- |
| 控制台 | desktop settings workspace | sidebar / compact nav + workspace header + status strip + section-owned body layout | hero、section card stack、营销式概览、完整 sidebar 堆到窄窗口首屏、为统一而强拆双栏 |
| Lab / Hatch | desktop authoring tool | task toolbar + canvas + inspector + coverage rows | 大表单卡片、说明卡片、tag pile |
| 聊天窗口 | companion conversation workspace | history sidebar + message list + composer + optional context pane | 通用 AI admin workspace、RAG / pipeline 常驻 |
| AI 设置 | provider settings workspace | 全宽连接列表 + credential section + model manager + advanced disclosure；只有真实 selected provider detail 才使用 list/detail | 单个巨型表单、HTTP / payload 主层平铺、overview 列表和重复详情列表并排 |
| 右键菜单 | compact system menu | Chrome-like menu rows | app shell、card、large CTA |
| 主桌宠 | object / runtime surface | pet stage / runtime card | settings shell、dashboard |

## UI Shape Brief

新 UI、蓝图或 hardening 任务，在写代码前先形成 8-12 行 brief。brief 可以放在开发文档、任务回复或 PR 描述中。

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
Scroll owner:
Compact nav behavior:
Narrow fallback:
Anti-pattern to avoid:
Standalone QA URL:
```

## 密度预算

这些是工具表面的默认预算；真实 hero、桌宠本体或明确浮层可在对应文档中单独豁免。

| 项目 | 默认预算 |
| --- | --- |
| 工具标题 | `17-21px` |
| 窗口 / 当前对象标题 | 最多 `24px`，且不能成为 hero |
| 正文、row、field、button | `12-14px` |
| 主 grid gap | `8-12px` |
| 窗口 / 主区 padding | `12-16px` |
| sidebar row 高度 | `32-40px` |
| 常规 panel / card 圆角 | `6-8px` |
| preview / canvas 圆角 | `8-10px` |
| 状态 chip 文案 | 短文本，避免解释句 |

需要警惕：

- 工具表面出现 `28px+` 字号。
- 主区 `gap >= 18px` 或 `padding >= 24px`。
- 常规 panel / card 使用 `12px+` 圆角。
- 非 modal / popover 使用大阴影。

## 卡片规则

卡片只用于：

- 任务摘要。
- 安装前 review。
- 重复项列表。
- 明确需要边界的工具面板。
- 空状态或错误恢复区域。

不要：

- 把每个 section 都包成卡片。
- 在 `.pet-ui-surface-card` 内继续嵌套 card / panel / summary。
- 用卡片墙替代 toolbar、row list、inspector、canvas 或 disclosure。
- 让每张卡都有自己的主按钮，导致主操作分散。

## 状态与操作

状态表达优先级：

1. `pet-ui-status-strip`：连接、任务、streaming、route 能力、错误摘要。
2. `pet-ui-list-row` value：slot coverage、模型能力、provider 状态。
3. `pet-ui-tag`：短状态和低饱和语义标记。
4. `pet-ui-disclosure`：低频诊断、高级参数、本机路径、兼容信息。
5. dialog / toast：需要打断、确认或反馈结果的动作。

主操作应集中在 toolbar、action row 或极小窗口 sticky action row。危险操作降权，不和成功主路径抢同一视觉层级。

## 禁止模式

工具型 surface 默认禁止：

- showcase intro。
- hero-first 首屏。
- section card stack。
- card-in-card。
- 装饰性 `radial-gradient`、orbs、blob、mesh background。
- 过大的圆角和大阴影。
- 灰字长说明替代结构层级。
- 用长说明、引导段落或功能介绍补救本应由对象、状态和控件表达的信息。
- provider id、HTTP raw response、payload、prompt、本机敏感路径进入普通主层。
- 在 playground shell 中完成视觉验收后就直接迁移真实页面。

## Blueprint 规则

Blueprint 是真实 UI 迁移前的审阅样板，不是展示页。

- 主要视觉 QA URL 必须带 `frame=standalone`。
- 一个 blueprint demo 只展示一个真实窗口或一个真实状态族。
- 不用 intro + 多个大窗口堆叠来表达未来方向。
- DOM 必须有稳定 anchor，用于测试和浏览器 QA。
- CSS 只保留领域布局，不重新定义 shared primitive 基础外壳。

## 浏览器 QA

UI hardening、blueprint 和真实 surface 迁移必须做三档桌面窗口 QA：

- `1100x760`
- `820x620`
- `560x420`

记录：

- 入口 URL，优先 standalone。
- DPR。
- `scrollWidth > clientWidth` 是否出现。
- 最大字号、card-like 节点数、shadow 节点数和主 workspace rect。
- 人工观察：第一眼是否能识别当前对象，主操作是否集中，低频诊断是否折叠，文本和控件是否溢出。

截图文件不提交到 Git。需要追溯时只记录 URL、尺寸、DPR、DOM 指标和人工观察。

真实控制台迁移还必须记录：

- `.pet-console-main[data-console-main-scroll]` 是否为页面主滚动域。
- 当前 section 是否存在 `data-console-workspace`、workspace header、status anchor 和 body anchor。
- `data-console-compact-nav` 是否只在低于正式最小宽度的 fallback 中接管导航。
- navigation rect 与 main workspace rect 是否重叠。
- `document.scrollingElement.scrollWidth <= clientWidth` 是否成立。

这些窄窗口规则是桌面窗口保护，不是移动端产品承诺；目标是控制台在缩小后的 Tauri / browser 诊断窗口中仍可读、可滚动、可操作。

## 测试门禁

后续 detector tests 应优先覆盖：

- 大字号。
- 大 gap / padding。
- 大圆角。
- 非浮层大阴影。
- `radial-gradient` / 装饰背景。
- `__intro` / hero-like blueprint header。
- card-in-card。
- shared primitive 基础外壳被页面 CSS 重写。

测试先覆盖 playground blueprint，稳定后再扩展到真实长期 surface。
