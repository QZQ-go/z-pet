# UI Modernization, Conversation / Settings Reference, and Lab Blueprint Roadmap

> 类型：development task plan
> 创建日期：2026-06-07
> 状态：active（Wave 3 静态 Lab Blueprint 已完成；Wave 4 真实 Lab 迁移前必须先补齐 Wave 0 Round A-E 与 Wave 1 / 2 决策门禁）
> 相关长期文档：`docs/design/DESIGN.md`、`docs/design/modern-desktop-tool-ui-design.md`、`docs/design/ui-governance.md`、`docs/design/control-console-ui-design.md`、`docs/design/chat-window-ui-design.md`、`docs/design/hatch-generation-ui-design.md`
> 相关调研文档：`docs/navigation/2026-06-07-modern-ai-conversation-and-settings-ui-reference.md`

## 背景

当前仓库已经完成一轮 UI governance：共享 token、app shell、primitive、adapter、playground 审阅入口和人工截图 baseline 已经落地，长期规则也沉淀在 `docs/design/ui-governance.md`。

但开发过程中仍暴露出两个问题：

- 现有治理主要解决“不要漂移得太远”，还没有充分解决“现代桌面工具应该长什么样”。
- `lab` 在早期 UI governance 中仍按“仅消费 token，暂不强制接入 shell”的边界处理；桌宠实验室已经转向真实用户 authoring 窗口，因此继续让 Agent 直接在真实页面里设计和调样式，容易造成布局偏移、密度不稳、极小窗口错位和视觉风格反复。
- 已有 Lab Blueprint 已能静态审阅，但它只能作为第一版结构原型；在真实 Lab 迁移前，仍需要完成源码深读、视觉密度审计和 `z-pet` 映射，避免把入口级调研误当成最终设计依据。

这条路线的核心判断是：不要马上引入大型第三方 UI 框架，也不要让 Agent 直接重画业务页面；应先补齐“真实代码调研 -> 视觉方向 -> 组件范式 -> 静态蓝图 -> 真实窗口实现 -> 视觉验收”的中间层。

## 目标

- 为长期设置 / authoring 工具窗口收口更明确的现代桌面工具气质，避免只停留在抽象的 Apple-inspired 参考。
- 建立带源码直链的现代 AI 对话窗口和设置界面 UI 调研，让后续蓝图有外部代码范式可依。
- 把可稳定借鉴的 conversation workspace、settings workspace、artifact / canvas、composer、inspector、provider detail、model manager 等范式提升到本项目设计文档和共享 primitive。
- 把桌宠实验室从“开发诊断表面”提升为受治理的用户 authoring surface。
- 新增 Lab Blueprint playground，用静态、可审阅、无业务副作用的蓝图先固定实验室窗口结构和状态。
- 让真实 Lab UI 只组合共享 shell / primitive 与蓝图中的领域布局，不继续自由定义基础按钮、表单、panel 外壳和卡片语言。
- 为标准、紧凑、极小桌面窗口建立明确的布局合同和验收方式。
- 在实现稳定后回填 `docs/design/`，让后续 Agent 不再依靠个人审美猜测。

## 当前门禁

本文同时记录已经完成的静态蓝图和后续真实迁移路线。为了避免“蓝图已完成”被误读为“真实 Lab 可以直接迁移”，后续推进必须遵守下面的门禁：

- **Wave 3 已完成的是静态 Lab Blueprint 原型**：它可用于人工审阅、状态讨论和布局方向验证，但还不是 Wave 4 真实 Lab 迁移的充分依据。
- **Wave 4 真实 Lab 迁移前必须完成 Wave 0 Round A-E**：至少产出 primary / secondary / anti-pattern 标记、源码深读表、视觉结构与密度审计、`z-pet mapping table`、primitive / blueprint / deferred 候选清单。
- **Wave 4 真实 Lab 迁移前必须完成 Wave 1 / 2 决策输出**：确认 Lab 接入 shared shell / primitive 的范围，并把稳定规则同步到 `docs/design/`，不能只留在本文。
- **聊天 / 设置 showcase 不阻塞 Lab 迁移**：conversation workspace 与 settings workspace 是重要后续方向，但除非明确另开任务，否则它们只作为 Lab 现代化的参考输入，不扩大本路线的真实 Lab 迁移 scope。

## 非目标

- 不在本路线第一阶段引入 React、Vue、MUI、Ant Design、Bootstrap 或其他大型 UI 框架。
- 不一次性重画控制台、聊天窗口、图库详情、主桌宠、右键菜单或缩放 toolbar。
- 不把 playground 当成用户产品入口；它只服务设计审阅和实现约束。
- 不把桌面窗口窄宽 fallback 扩展成移动端适配承诺。
- 不改变 Hatch task runner、native command、`.zpet` package、AI Gateway、provider 凭据或套组导入行为。
- 不在 Lab 表面中扩展完整动作编辑器；生成后的素材微调仍回到既有动作编辑表面。
- 不把 ChatGPT、Claude、Perplexity 等闭源产品当作可直接固化到组件库的主要证据；它们只能作为形态灵感，工程范式必须优先来自可读源码或官方代码文档。

## 调研约束

本路线中的 UI 调研必须符合以下约束：

- 每个准备固化到 `z-pet` 的范式，都要配套真实代码证据：开源源码直链、官方组件代码或本机只读参考路径。
- UI 调研分成两块独立沉淀：AI 聊天窗口和设置界面。两者可以互相借鉴，但不能把聊天工作台和设置后台混成一套模糊组件。
- 调研文档先进入 `docs/navigation/`，保持 research 状态；只有稳定结论才能提升到 `docs/design/`。
- 提升到组件库前，必须先明确它是 shared primitive、app shell、blueprint-only 样式，还是某个 surface 的领域样式。
- 如果外部项目的代码结构本身是反面案例，也应记录为“不要照搬”，例如巨型 settings 文件、过密 composer 或大型后台 IA。
- 外部源码不复制进本仓库，也不作为 submodule 引入；长期证据使用 commit permalink、调查 commit、关键文件路径和 navigation 摘要。
- 如需本机深读，可把外部项目只读 clone 到 `local/reference/<project>/`，并在调研文档记录本机路径和 commit；该目录只是可选缓存，不属于 `z-pet` 包、workspace 或运行时依赖。

## 设计方向

当前 `DESIGN.md` 的 Apple-inspired 方向仍可作为低噪音、克制、单一蓝色强调和浅色表面的基础。`docs/design/modern-desktop-tool-ui-design.md` 已进一步把 `getdesign.md` 中 Apple、Linear、Raycast、Vercel、Cal 等样本的可借鉴规律转译成项目内的现代桌面工具规范。

对控制台、聊天、Lab 这类桌面工具窗口，应遵守这些“modern desktop tool”参考原则：

- 更接近 Linear、Raycast、Arc Settings 这类紧凑工具气质，而不是营销页、产品发布页或大 hero 页面。
- 使用清晰的窗口级工具栏、当前对象摘要、状态 chip、列表 / inspector / canvas 分区，而不是大段解释文字和层层卡片。
- 保持浅色、低噪音和少量蓝色强调，但用更稳定的密度、间距、分组和状态锚点提升现代感。
- 卡片只用于任务、review、重复项或需要明确边界的工具，不把页面 section 都做成浮动卡片。
- 在 authoring 表面中，预览 / canvas 区应成为视觉重心，表单和状态区服务当前任务，而不是所有内容平均铺开。

这些原则如果稳定，应在后续波次同步提升到 `docs/design/DESIGN.md` 或新增更具体的桌面工具 surface 设计文档中。

## Lab 产品表面定位

桌宠实验室应被视为用户 authoring 工作面，而不是开发诊断页。

它至少承接：

- 人设图输入：名字、描述、画风、参考图和创建任务入口。
- 槽位素材生成：当前任务摘要、阶段进度、slot 覆盖、继续生成、取消、重试和清理。
- 安装前审阅：`.zpet` 包摘要、素材数量、覆盖情况、预览和确认安装。
- 配置：provider 凭据状态、保存 / 清除动作和本机生成环境摘要。

它不承接：

- provider 调试控制台。
- prompt / payload / run folder / 原始日志主层展示。
- 完整动作编辑能力。
- 云端市场发布流程。

## 代码落点

建议新增或调整：

- `docs/navigation/2026-06-07-modern-ai-conversation-and-settings-ui-reference.md`：带源码直链的现代 AI 对话窗口与设置界面 UI 调研。
- `docs/design/modern-desktop-tool-ui-design.md`：后续承接稳定的现代桌面工具规则。
- `docs/design/chat-window-ui-design.md`：后续承接 conversation workspace、composer、artifact / context pane 等聊天表面规则。
- `docs/design/control-console-ui-design.md`：后续承接 settings workspace、provider detail、model manager 和 diagnostics 分层规则。
- `docs/design/hatch-generation-ui-design.md`：后续承接 Lab / Hatch authoring workspace 结构规则。
- `docs/design/ui-governance.md`：后续承接需要成为共享 primitive / shell / adapter 的范式。
- `src/playground/pet-playground-lab-blueprint-demo.ts`：Lab 静态蓝图 demo。
- `src/styles/playground-lab-blueprint.css`：只服务蓝图审阅的布局样式。
- `src/playground/pet-playground-registry.ts`：注册 `lab-blueprint` demo。
- `src/playground/pet-playground-lab-blueprint-demo.test.ts`：覆盖蓝图 DOM、状态样本和入口注册。
- `src/styles/lab.css`：后续迁移为只保留 Lab 领域布局和特殊状态。
- `src/lab/app.ts`：真实业务 markup 按蓝图和 shared primitive 收敛。
- `src/styles.test.ts`：补充 Lab 不再重新定义 shared primitive 的防回流检查。

如果后续引入浏览器截图自动化，建议优先新增独立脚本或测试入口，不把它混进第一波蓝图搭建。

## 布局合同

Lab 至少应固定三档桌面窗口验收尺寸：

- 标准：`1100x760`，用于主要设计审阅。
- 紧凑：`820x620`，用于常见缩小窗口。
- 极小：`560x420`，用于错位、溢出和最小可读性防回归。

预期行为：

- 标准尺寸下可以使用侧栏 + 主工作区，主工作区中表单 / 预览 / 状态按任务阶段分区。
- 紧凑尺寸下减少横向分栏，优先保证当前任务摘要、主操作和滚动区域可用。
- 极小尺寸下明确进入单列 fallback，避免按钮、标题、状态 chip 和输入框互相挤压；主要操作可集中到顶部或底部 action row。
- 所有尺寸下窗口级 titlebar 安全区、滚动容器、sticky action、表单字段、长中文文案和 slot 名称都不能互相遮挡。

## 波次计划

### Wave 0：代码伴随的 UI 范式调研

目标：

- 先调查现代 AI 对话窗口和设置界面，避免蓝图继续在旧 UI 习惯里自我迭代。
- 为后续 design / primitive / blueprint 提供可追溯代码证据。

建议动作：

- 新增 `docs/navigation/2026-06-07-modern-ai-conversation-and-settings-ui-reference.md`。
- AI 聊天窗口至少调查 Cherry Studio、Open WebUI、LibreChat、Chatbox、NextChat 等有源码的项目。
- 设置界面至少调查 Cherry Studio Provider Settings、Open WebUI Admin Settings、LobeChat / LobeHub Settings、LibreChat Settings、NextChat Settings 等有源码的项目。
- 每个对象记录源码直链、信息架构、可固化范式和不要照搬的点。
- 闭源产品只作为灵感备注，不进入组件库固化证据。

入口级验收：

- navigation 调研文档存在，并且按“AI 聊天窗口 / 设置界面”分块。
- 每个准备借鉴的范式都有源码直链或代码路径。
- `docs/navigation/README.md` 已更新入口。

实现准入验收：

- navigation 文档中每个 primary 对象都有 `primary`、`secondary`、`anti-pattern` 或 `inspiration-only` 标记。
- primary 对象完成源码深读表，至少包含文件路径、职责、可借鉴点和不可迁移点。
- 形成视觉结构与密度审计，明确 sidebar、toolbar、composer、panel、card、chip、row、button、field 的可采用范围。
- 形成 `z-pet mapping table`，把每个缺口归到 `shared primitive`、`surface-specific layout`、`playground blueprint only` 或 `deferred`。
- 形成 primitive 候选、blueprint 候选和不做清单，可以进入 Wave 2 Design 提升。

当前进展（2026-06-07）：

- 已新增 `docs/navigation/2026-06-07-modern-ai-conversation-and-settings-ui-reference.md`。
- 已覆盖 AI 聊天窗口与设置界面两块调研，并保留开源源码直链。
- 已把候选范式收束为 conversation workspace、settings workspace 和 Lab / Hatch authoring workspace 三类后续固化方向。

第一版调研定位：

- 当前 navigation 调研是 **Wave 0 启动版**，不是最终研究报告。
- 它已经完成“源码入口 + 信息架构 + 初步范式提炼”，但尚未完成逐文件源码深读、视觉结构审计、与 `z-pet` 当前 CSS / DOM 的逐项映射，也尚未形成最终 primitive 改造清单。
- 后续进入 Design 提升或真实 Lab 迁移前，应先完成下面的调研执行计划，避免把第一轮入口级观察误当作完整设计依据。当前已完成的 Wave 3 Lab Blueprint 应视为静态原型，不代表 Round A-E 已完成。

#### 调研执行计划

##### Round A：源码入口校准与候选收敛

目标：

- 确认所有外部源码链接仍可打开，路径没有过期。
- 从广泛样本中收敛 2-3 个主要深读对象，避免调研面过宽导致无法落地。

建议动作：

- 校验 Cherry Studio、Open WebUI、LibreChat、Chatbox、NextChat、LobeHub 等源码链接。
- 聊天窗口优先深读 Chatbox、Open WebUI、Cherry Studio；LibreChat 和 NextChat 作为补充 / 反例。
- 设置界面优先深读 Cherry Studio Provider Settings、Open WebUI Admin Settings、LobeHub Settings metadata；LibreChat 和 NextChat 作为高级参数 / 反例。
- 在 navigation 文档中标记每个项目的调研等级：`primary`、`secondary`、`anti-pattern` 或 `inspiration-only`。

验收：

- navigation 文档中每个 primary 对象都有可打开源码直链。
- 每个 primary 对象都有明确“为什么值得深读 / 为什么不照搬”说明。

##### Round B：逐文件源码深读

目标：

- 不只看入口文件名，而是理解外部项目如何把 UI 拆成 shell、列表、输入、状态、弹窗、provider detail 和 model manager。

建议动作：

- 对每个 primary 聊天对象记录：shell 文件、message list 文件、composer 文件、attachment / artifact 文件、状态 / store / hook 文件。
- 对每个 primary 设置对象记录：settings layout、sidebar / route metadata、provider list、provider detail、credential form、model list、advanced / diagnostics 文件。
- 记录外部项目中“组件拆得好”的边界，以及“文件过大 / 状态过密 / UI 与业务耦合”的反例。
- 不复制外部实现，只提炼结构、状态归属和可迁移 UI 语法。

验收：

- navigation 文档新增源码深读表格，至少包含文件路径、职责、可借鉴点、不可迁移点。
- 至少为聊天窗口和设置界面各沉淀 5 个可迁移结构范式。

##### Round C：视觉结构与密度审计

目标：

- 把“现代感”拆成可观察的布局和密度指标，而不是停留在主观评价。

建议动作：

- 对 primary 项目截图或官网 / README 图进行只读视觉审计，记录 sidebar 宽度、composer 高度、toolbar 层级、panel 分区、卡片使用位置、状态 chip 使用方式。
- 重点记录什么时候不用卡片：例如列表行、inspector field row、toolbar、split pane、message block、artifact preview。
- 输出 `z-pet` 可采用的密度范围：按钮高度、row 高度、section 间距、side pane 宽度、composer 最小 / 最大高度、panel radius 和 border 规则。

验收：

- 调研文档中有“视觉结构审计”小节。
- 形成明确反模式清单：卡片套卡片、section 全卡片化、大 hero 首屏、过密 composer、巨型 settings 表单。

##### Round D：映射到 z-pet 当前实现

目标：

- 把外部范式映射回当前仓库，判断哪些可以直接进入 shared primitive，哪些只能进入 blueprint，哪些暂缓。

建议动作：

- 对照 `src/styles/ui-primitives.css`、`src/styles/app-shell.css`、`src/styles/chat.css`、`src/styles/console.css`、`src/styles/lab.css`。
- 标记已有等价物：例如 button、field、surface card、sidebar row、composer surface、route chip。
- 标记缺口：例如 conversation context pane、artifact preview、attachment tray、provider list/detail、model manager、advanced disclosure、diagnostics panel、task summary toolbar。
- 对每个缺口给出归属：`shared primitive`、`surface-specific layout`、`playground blueprint only`、`deferred`。

验收：

- roadmap 或 navigation 文档中形成 `z-pet mapping table`。
- 每个准备进入 Wave 2 design 提升的范式都有明确代码落点或暂缓理由。

##### Round E：固化决策与任务拆分

目标：

- 把调研从 research 推进到可执行开发任务。

建议动作：

- 产出 primitive 候选清单，明确名称、用途、是否跨 surface、首个落地 surface。
- 产出 blueprint 候选清单，至少覆盖 Lab、conversation workspace、settings workspace。
- 产出不做清单：明确哪些外部功能不进入 MVP，例如完整 artifact IDE、多模型工作台、RAG 管理后台、provider marketplace、巨型设置页。
- 决定是否需要新增专门的 development 文档，例如 `conversation-workspace-blueprint-roadmap.md` 或 `settings-workspace-blueprint-roadmap.md`。

验收：

- 可以进入 Wave 2 Design 提升，而不是继续停在泛调研。
- 后续每个 UI 改造任务都有文档入口、代码落点和验收方式。

### Wave 1：视觉方向审计与 Lab 转正判断

目标：

- 确认 Lab 不再只是开发诊断表面，而是进入用户 authoring surface。
- 对当前 Lab、控制台、聊天窗口和 UI governance playground 做一次现代感与结构问题审计。

建议动作：

- 对比当前 `wave5-lab-desktop.png` 与真实 `?view=lab` 页面，记录主要问题：信息层级、密度、卡片使用、按钮层级、窄窗口行为。
- 明确 Lab 应接入 shared shell / primitive 的范围。
- 核对 `docs/design/modern-desktop-tool-ui-design.md`，记录 Lab 具体采用和放弃的模式。
- 暂不改真实业务 UI。

验收：

- 本文新增 `Lab audit findings` 小节或等价表格，记录 `wave5-lab-desktop.png`、真实 `?view=lab` 和 Lab Blueprint 的主要差异。
- 明确 `shared primitive adoption scope`：哪些使用 `.pet-ui-*`，哪些保留 Lab 领域 class，哪些暂缓。
- 明确 `approved layout modes`：标准、紧凑、极小三档下的 shell、canvas、inspector、task summary 和 action row 行为。
- 明确 `do-not-copy patterns`：例如 section 全卡片化、大段首屏解释、provider 调试主层、日志 / payload 主层。
- 相关长期设计文档已经同步说明 Lab 不再按“仅开发诊断 / 只消费 token”的例外处理。

### Wave 2：Design 提升与 Primitive 候选清单

目标：

- 把 navigation research 中稳定、适合 `z-pet` 的范式提升为本项目自己的设计语言。
- 在改真实页面前，先明确哪些概念进入共享 primitive，哪些只进入某个 surface 蓝图。

建议动作：

- 更新 `docs/design/modern-desktop-tool-ui-design.md`，补充 conversation workspace、settings workspace、canvas / inspector / task summary 等现代工具范式。
- 更新 `docs/design/chat-window-ui-design.md`，明确聊天窗口未来可用的 `conversation-shell`、`message-list`、`composer`、`attachment-tray`、`artifact-preview`、`context-pane`、`status-strip`。
- 更新 `docs/design/control-console-ui-design.md`，明确设置界面的 `settings-shell`、`provider-list-detail`、`connection-summary`、`model-manager`、`advanced-disclosure`、`diagnostics-panel`。
- 更新 `docs/design/hatch-generation-ui-design.md`，明确 Lab / Hatch authoring workspace 应采用 canvas / inspector / task summary / toolbar，而不是 section card stack。
- 更新 `docs/design/ui-governance.md`，只把确实跨 surface 复用的范式列入 shared primitive 候选。

验收：

- 设计文档不再只说 Apple-inspired，而是有现代 AI conversation / settings / authoring workspace 的具体结构规则。
- 卡片使用规则进一步收紧：卡片不是默认 section 容器。
- 后续 Agent 能在 `docs/design/INDEX.md` 路径下找到调研结论提升后的长期规范。
- `docs/design/ui-governance.md` 明确 Lab / Hatch authoring surface 的共享 UI 边界。
- `docs/design/hatch-generation-ui-design.md` 明确 Lab Blueprint 与真实 Lab 迁移前后的关系。

### Wave 3：Lab Blueprint Playground

目标：

- 先做可审阅的静态蓝图，不直接改真实 Lab 业务页面。

建议动作：

- 新增 `?view=playground&demo=lab-blueprint`。
- 静态展示四类页面 / 状态：人设图输入、槽位素材任务中、安装前审阅、配置页。
- 覆盖空状态、运行中、失败、needs-review 和安装成功后下一步入口。
- 使用真实 `.pet-ui-*` primitive class，蓝图样式只负责 Lab 领域布局。
- 在 demo 中标注或结构化呈现标准、紧凑、极小尺寸的布局假设。

验收：

- `npm test` 通过。
- `npm run build` 通过。
- 蓝图入口可打开并用于人工审阅。
- 蓝图样本不依赖真实 task runner、credential store 或本机文件。

当前进展（2026-06-07）：

- 已新增 `?view=playground&demo=lab-blueprint` 静态审阅入口，并注册到 playground 导航。
- 已覆盖四类 Lab authoring 状态：人设图输入、槽位素材任务中、安装前审阅、配置页。
- 蓝图使用 `.pet-ui-*` button、field、input、textarea、select、surface card、tag 等共享 primitive；`playground-lab-blueprint.css` 只承接 Lab 领域布局和状态排版。
- 蓝图内显式记录 `1100x760`、`820x620`、`560x420` 三档桌面窗口布局合同；真实截图 baseline 留到 Wave 6。
- 已补充 `src/playground/pet-playground-lab-blueprint-demo.test.ts`、playground app / registry 测试和 `src/styles.test.ts` 导入顺序契约。
- 已通过 `npm test`、`npm run build`，并在现有 `localhost:1420` dev server 上用浏览器验证入口可打开、状态导航可切换。

准入说明：

- Wave 3 只证明静态蓝图入口可审阅，不证明真实 Lab 已经可以直接迁移。
- 如果 Wave 0 Round A-E 或 Wave 1 / 2 后续结论推翻蓝图结构，应优先修订蓝图，再进入 Wave 4。
- 在 Wave 4 完成前，真实 Lab 仍以当前业务实现为准；蓝图只作为下一步实现约束和人工审阅对象。

### Wave 4：真实 Lab 接入 Blueprint 与 Shared Primitive

目标：

- 让 `src/lab/app.ts` 和 `src/styles/lab.css` 按蓝图收敛。

建议动作：

- 真实 Lab markup 开始挂载共享 `.pet-ui-*` primitive class。
- 删除或收窄 Lab 中重新定义按钮、输入框、基础 panel、empty state 的样式。
- 保留 Lab 专属布局：任务摘要、slot coverage、persona preview、stage progress、review summary、credential section。
- 为页面切换、任务状态更新、凭据保存 / 清除、package review 保持现有测试语义。

验收：

- `npx vitest run src/lab/app.test.ts src/styles.test.ts` 通过。
- `npm test` 通过。
- `npm run build` 通过。
- 真实 Lab 与 blueprint 在结构、密度和状态层级上保持一致。
- 真实 Lab DOM 至少有稳定锚点覆盖 task summary、canvas / preview、inspector、stage progress、slot coverage、review summary、credential section 和 action row。
- `src/styles/lab.css` 不重新定义 button、input、textarea、select、field、empty state、dialog、toast、surface card、menu 或 tag 的共享基础外壳；确需覆盖时必须是 Lab 领域布局或特殊状态。
- `src/styles.test.ts` 覆盖 Lab shared primitive 防回流契约。
- 至少完成标准 `1100x760`、紧凑 `820x620`、极小 `560x420` 三档人工视觉检查，并记录入口 URL、尺寸、DPR 和日期。

### Wave 5：AI 聊天与设置表面的 Blueprint / Showcase

目标：

- 不只让 Lab 受益，也为 AI 聊天窗口和设置界面建立后续现代化蓝图入口。
- 本波是 follow-up，不阻塞 Wave 4 真实 Lab 迁移；如果范围继续扩大，应拆成独立 development 文档。

建议动作：

- 在 playground 中为 conversation workspace 增加静态 showcase 或 blueprint：history sidebar、message list、composer、attachment tray、artifact preview、context pane、status strip。
- 在 playground 中为 settings workspace 增加静态 showcase 或 blueprint：settings sidebar、provider list/detail、credential section、model manager、advanced disclosure、diagnostics panel。
- showcase 使用真实 `.pet-ui-*` primitive；领域样式只表达布局和状态。

验收：

- 后续改聊天窗口或控制台设置页前，有固定 playground 样本可审阅。
- showcase 能清楚区分聊天、设置和 Lab authoring 三类 workspace。
- 如果 conversation / settings showcase 需要进入真实实现，应新增或拆出独立 roadmap，而不是继续扩大本文 scope。

### Wave 6：窄窗口与视觉基线

目标：

- 把“极小化错位”从人工感觉变成可重复检查的合同。

建议动作：

- 对 Lab blueprint 和真实 Lab 分别保留标准、紧凑、极小尺寸截图。
- 如果人工 baseline 稳定，再评估是否引入 Playwright 截图自动化或现有浏览器验证脚本。
- 对长中文文案、长 slot 名称、按钮组换行、滚动容器、titlebar 安全区做专项检查。

验收：

- `docs/development/ui-governance-screenshots/` 或后续专门目录中有 Lab 三档尺寸 baseline。
- 截图记录包含尺寸、DPR、入口 URL 和生成日期。
- 极小尺寸下无明显遮挡、错位、按钮溢出或主操作不可达。

### Wave 7：长期设计文档回填与任务收口

目标：

- 把稳定结论提升为长期设计规则。

建议动作：

- 更新 `docs/design/ui-governance.md`：Lab 从“仅开发诊断 / 只消费 token”的例外中移出，说明其作为 authoring surface 的共享 UI 边界。
- 更新 `docs/design/chat-window-ui-design.md`：补充 conversation workspace、composer、attachment tray、artifact / context pane 和 status strip 的长期边界。
- 更新 `docs/design/control-console-ui-design.md`：补充 settings workspace、provider list/detail、model manager、advanced disclosure 和 diagnostics panel 的长期边界。
- 更新 `docs/design/hatch-generation-ui-design.md`：补充 Lab blueprint、现代桌面工具气质、三档窗口 fallback 和安装前 review 布局规则。
- 更新 `docs/design/modern-desktop-tool-ui-design.md`：补充 Lab Blueprint 落地后的稳定模式和反模式。
- 必要时更新 `docs/design/DESIGN.md`：补充设置 / authoring 工具窗口与营销式 Apple hero 的区别。
- 完成后将本文移入 `docs/development/done/`，并更新 `docs/development/README.md`。

验收：

- 长期文档与实现事实一致。
- 后续 Agent 在修改 Lab UI 前能通过 `docs/AGENT_NAV.md`、`docs/design/INDEX.md` 或 development done 文档找到蓝图和约束。

## 验证命令

常规验证：

```bash
npm test
npm run build
```

Lab 与样式治理相关切片：

```bash
npx vitest run src/lab/app.test.ts src/styles.test.ts
```

新增 blueprint 后：

```bash
npx vitest run src/playground/pet-playground-registry.test.ts src/playground/pet-playground-lab-blueprint-demo.test.ts
```

## 风险与注意事项

- 如果只新增蓝图但真实 Lab 不受约束，治理仍会停留在人工参考层。
- 如果直接改真实 Lab 而不先做蓝图，后续仍会在审美和业务状态之间反复拉扯。
- 如果 Lab 接入 shared shell 时忽略 titlebar 安全区和滚动区域，Tauri 窗口里可能出现浏览器预览看不出的错位。
- 如果过度追求现代感，可能把 Hatch 表面做成营销页或 provider 调试台，违背 `hatch-generation-ui-design.md` 的 authoring 工作面定位。
- 如果新视觉方向稳定，应及时回填 `docs/design/`；不要让 development 文档长期成为唯一事实源。

## 当前决策

- 第一阶段不引入大型第三方 UI 框架。
- Lab 需要从“只消费 token 的开发诊断页”转为受共享 UI 治理约束的 authoring surface。
- 先做静态 Lab Blueprint，再迁移真实 Lab。
- 现代感优先从结构、密度、状态层级、预览重心和窗口 fallback 入手，而不是先大改配色。
