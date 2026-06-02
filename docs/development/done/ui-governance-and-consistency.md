# UI Governance and Consistency Roadmap

> 类型：development task plan
> 创建日期：2026-05-30
> 状态：done（Wave 0-5D 已完成；共享 token / shell / primitive / adapter / playground / baseline / 长期设计文档均已收口）
> 相关长期文档：`docs/design/DESIGN.md`、`docs/design/INDEX.md`、`docs/design/ui-governance.md`、`docs/design/control-console-ui-design.md`、`docs/design/chat-window-ui-design.md`

## 背景

当前仓库已经有长期 UI 设计方向：`docs/design/DESIGN.md` 定义了 Apple-inspired、低噪音、克制层级的通用视觉语言；控制面板和聊天窗口也分别有界面级设计文档。

但实现层还缺少一套能持续约束页面的 UI 管理机制。现有前端样式主要按 view 拆分，例如：

- `src/styles/console.css`
- `src/styles/chat.css`
- `src/styles/lab.css`
- `src/styles/playground.css`
- `src/styles/console-controls.css`
- `src/styles/console-assets-gallery.css`

其中控制台和聊天窗口已经复用了类似的颜色、字体与表面语义，但复用方式更接近“复制一组变量后各自微调”。随着页面继续演进，这会导致侧栏宽度、顶部安全区、主内容 padding、按钮高度、section 间距、卡片半径和文案层级逐渐漂移。

仓库已经有面向人工视觉审阅的 playground：`?view=playground` 会挂载 `src/playground/pet-playground-app.ts`，并通过 `src/playground/pet-playground-registry.ts` 注册 demo。UI 治理推进时应把共享 token、shell、primitive 和典型状态集中展示到 playground，让阶段性审阅发生在稳定入口里，而不是散落在各个真实业务页面中。

本路线的目标不是一次性重画所有页面，而是补齐“设计文档 -> 工程约束 -> 验收机制”之间缺失的中间层。

## 目标

- 建立可被代码直接消费的 UI token 层，减少页面各自定义颜色、字体、间距和阴影。
- 提取稳定的 shell / layout / component primitive，让控制台、聊天窗口和后续设置表面共享基础结构。
- 将控制台与聊天窗口优先迁移到同一套视觉基线，降低页面间偏移。
- 建立 playground 中的集中 UI showcase，让每个治理阶段都有可人工审阅的组件、布局和状态样本。
- 为主要 view 建立轻量视觉验收流程，避免后续改动再次漂移。
- 在实现稳定后，把长期规则回填到 `docs/design/`，让设计文档不再只是视觉参考，而能约束未来实现。

## 非目标

- 不引入大型第三方 UI 框架。
- 不把所有页面一次性重构为组件库。
- 不将桌宠主卡片、右键菜单、缩放编辑层强行套进控制台布局语言；这些表面仍遵守各自设计文档。
- 不把 playground 当作正式用户表面；它是开发和审阅入口，可以消费共享 UI，但不定义产品信息架构。
- 不把窄窗口 fallback 升级为移动端产品兼容目标。
- 不借 UI 治理顺手重构业务状态、持久化、AI Gateway 或 Tauri shell 边界。

## 设计原则

- **先收口 token，再迁移页面**：优先消除重复变量和规格漂移，而不是直接改视觉。
- **先治理长期设置表面**：控制台、聊天窗口、AI 设置、图库和动作编辑属于可停留、可比较的配置表面，应优先统一。
- **页面样式只保留页面语义**：颜色、字体、基础按钮、表面、section header、sidebar 和 modal 不应在每个页面重新发明。
- **治理同时维护文件边界**：每一波迁移不只检查视觉是否统一，也要检查共享层、adapter 层和 demo 样式是否仍有清晰归属；当某个文件开始承接多种职责时，应优先做低风险搬家式拆分，而不是继续追加规则。
- **每波都有 playground 审阅面**：新增 token、primitive 或 shell 后，应先或同步放入 playground showcase，方便人工检查 hover、focus、disabled、empty、loading、error、modal 等状态。
- **视觉验收服务工程节奏**：第一阶段可以用截图 baseline 和人工审查，不必一开始追求严格像素级自动拦截。
- **文档和实现双向回填**：如果迁移后形成稳定规范，应同步更新 `docs/design/`；如果发现设计文档过度理想化，也应修正文档而不是让代码继续漂。

## 建议代码落点

第一阶段建议新增或调整：

- `src/styles/tokens.css`：全局颜色、字体、间距、半径、阴影、motion token。
- `src/styles/ui-primitives.css`：按钮、图标按钮、输入框、section header、empty state、modal、toast、设置表面内 popup / menu 等基础 primitive。这里不覆盖主桌宠右键菜单，右键菜单仍以 `docs/design/context-menu-ui-design.md` 为边界。
- `src/styles/ui-primitive-adapters.css`：当共享 primitive 需要兼容旧业务 class 时，adapter 层负责把 `pet-console-*`、`pet-chat-*`、`pet-ai-*` 等页面 class 接入 `.pet-ui-*` 基线；纯 `ui-primitives.css` 不应继续承接业务 selector。
- `src/styles/app-shell.css`：长期设置表面的窗口 shell、侧栏、主内容区、顶部安全区和滚动区域规则。
- `src/styles.css`：继续作为总入口，建议顺序为 base -> tokens -> app-shell / ui-primitives -> 现有 view 样式 -> responsive / motion。实际顺序必须在样式测试中固定，避免 cascade 变化变成隐性回归。
- `src/styles.test.ts`：更新现有样式测试，增加对关键 CSS 文件引入顺序、共享 token、旧 token alias、关键 class 存在性的低成本检查。
- `src/playground/pet-playground-ui-governance-demo.ts`：新增 UI governance showcase，集中展示 token 色板、字体层级、按钮、输入框、section、card、empty state、modal / toast 样本、设置 shell 片段和典型密度。
- `src/playground/pet-playground-registry.ts`：注册 `ui-governance` demo，方便通过 `?view=playground&demo=ui-governance` 固定打开审阅入口。
- `src/playground/pet-playground-ui-governance-demo.test.ts` 和 `src/playground/pet-playground-registry.test.ts`：覆盖 showcase 注册、基础 DOM 和关键状态样本。

共享 token 命名默认使用 `--pet-ui-*`，继续保留项目现有 `pet-*` 前缀，不引入新的 `zp-*` 前缀。第一阶段允许 `--pet-console-*` / `--pet-chat-*` 作为兼容 alias 映射到 `--pet-ui-*`，但新增共享语义必须优先写入 `--pet-ui-*`；如果某个旧 token 只是页面专属语义，应明确保留在对应页面 CSS 中。

兼容 alias 的退场规则：

- Wave 1 可以保留旧 token alias，用来降低一次性迁移风险。
- Wave 2 开始，新增或重写的共享 UI 不应继续引用 `--pet-console-*` / `--pet-chat-*`，除非该变量确实表达页面专属语义。
- Wave 3 迁移控制台子表面时，应同步删除已经没有页面专属含义的 console alias。
- Wave 4 迁移聊天窗口时，应同步删除已经没有聊天专属含义的 chat alias。
- 若某个 alias 因兼容或渐进迁移必须继续保留，应在 `src/styles/tokens.css` 或对应页面 CSS 中用注释标明保留原因和预计移除波次。

## Playground 审阅要求

playground 是本路线的人工视觉审阅入口，不替代真实窗口截图，但负责把“抽象出来的 UI”集中摆出来。

每个波次完成时，`ui-governance` demo 至少应覆盖本波新增或迁移的可视元素：

- Wave 1 展示 token：颜色、文本层级、半径、阴影、focus ring、motion 节奏说明样本。
- Wave 2 展示 shell 与 primitive：sidebar / main 布局片段、按钮、图标按钮、输入框、section heading、card、empty state、modal、toast。
- Wave 3 展示控制台子表面组合：图库卡片、动作编辑 toolbar / field / preview wrapper、AI 设置表单片段、套组管理列表样本。
- Wave 4 展示聊天窗口共享部分：sidebar、header、composer 控件、菜单、modal，以及保留聊天专属样式的消息区样本。
- Wave 5 固化审阅入口：在文档中记录固定打开地址、推荐窗口尺寸和截图保存位置。

showcase 中的样本应尽量是静态、可预测、无真实业务副作用的 markup。真实业务页面仍要单独验证，因为 playground 只能证明 primitive 本身稳定，不能证明业务容器、滚动区和 Tauri titlebar 安全区没有被破坏。

## 波次计划

### Wave 0：UI Inventory 与偏移审计

目标：

- 确认主要 view 的当前 UI 状态和偏移来源。
- 明确第一批迁移范围，不在没有截图和清单的情况下改样式。

建议动作：

- 列出当前所有 UI 表面和 view 入口，并标记治理策略：主桌宠、右键菜单、缩放底部 toolbar、控制台、聊天窗口、lab、playground、gallery preview、design drafts。
- 统计各 CSS 文件中重复定义的颜色、字体、半径、阴影、按钮高度、sidebar 宽度、内容 padding。
- 对控制台、聊天窗口、lab 至少各保留一组桌面窗口截图。
- 将 Wave 0 inventory 直接记录在本路线文档的“执行记录”小节中；如果内容明显膨胀，再拆出 `docs/development/ui-governance-inventory.md`。
- 截图 baseline 暂存到 `docs/development/ui-governance-screenshots/`，按 `wave0-<view>-<size>.png` 命名，例如 `wave0-console-desktop.png`、`wave0-chat-desktop.png`、`wave0-lab-desktop.png`。
- 建立 `ui-governance` playground demo 的初始空壳或占位入口，记录后续每波要追加的展示项。
- 记录明显漂移项，例如侧栏宽度、标题区高度、section header 间距、按钮样式、卡片半径、modal 层级。

验收：

- 有一份 UI inventory 记录，能说明哪些表面优先进入治理。
- inventory 至少包含表面名称、入口 URL、治理策略、当前主要 CSS 文件、是否需要截图 baseline、首轮迁移波次。
- 截图 baseline 记录了窗口尺寸、系统缩放或像素比、截图日期，避免后续人工对比时失去上下文。
- 每个 UI 表面都有治理策略：纳入共享 shell、仅消费 token、保持独立设计边界，或暂不处理。
- playground 中能打开 `ui-governance` demo，即使 Wave 0 只展示 inventory / placeholder。
- 明确 Wave 1 只提取 token，不改变用户可感知布局。

### Wave 1：提取共享 UI Token

目标：

- 把已在 `console.css` 和 `chat.css` 等文件中重复出现的视觉语义收口到共享 token。
- 保持页面视觉基本不变，减少回归风险。

建议动作：

- 新增 `src/styles/tokens.css`。
- 提取颜色 token：背景、侧栏背景、表面、强化表面、弱表面、文本、弱文本、辅助文本、边框、强调色、危险色。
- 提取字体 token：UI 字体、display 字体、mono 字体。
- 提取间距、半径、阴影、focus ring 和 motion token。
- 将 `console.css` 与 `chat.css` 中重复的 `--pet-console-*` 变量替换为共享 token 或映射到共享 token。
- 在 `ui-governance` playground demo 中展示 token 色板、字体层级、半径、阴影和 focus ring 样本。

验收：

- `npm test` 通过。
- `npm run build` 通过。
- 控制台和聊天窗口截图与 Wave 0 baseline 没有明显视觉变化。
- 新 token 有清晰命名，不出现同一语义多个名字并行扩散。
- `?view=playground&demo=ui-governance` 能集中查看本波 token 样本。

### Wave 2：提取 Shell 与基础 Primitive

目标：

- 统一长期设置表面的窗口外壳和基础组件规格。
- 让页面 CSS 从“完整视觉系统”退回“页面语义补充”。

建议动作：

- 新增 `src/styles/app-shell.css`，定义设置类窗口的 shell、sidebar、main、toolbar、scroll region。
- 新增 `src/styles/ui-primitives.css`，定义按钮、图标按钮、输入框、section heading、caption、card、modal、toast 等基础规格。
- 控制台优先接入共享 shell 和 primitive。
- 聊天窗口先接入颜色、字体、按钮、侧栏基础规格，保留聊天消息区的专属样式。
- 在 `ui-governance` playground demo 中补齐 primitive 的 normal / hover / focus / disabled / danger / empty / loading 等静态状态样本。

建议拆成两个较小实施切片：

- Wave 2A：只提取并接入 app shell。完成 `app-shell.css`、控制台 shell 接入、聊天窗口 sidebar / header 的最小接入，以及 playground shell 片段；不同时重做按钮、表单和 modal。
- Wave 2B：再提取并接入基础 primitive。完成 `ui-primitives.css`、按钮 / 输入框 / section / card / modal / toast 的 showcase 和首批页面替换；迁移时每类 primitive 都应保留 hover、focus、disabled、danger 等状态样本。

如果 Wave 2A 后发现 titlebar 安全区、滚动区域或窗口最小尺寸存在回归，应先修复 shell，再进入 Wave 2B。

验收：

- 控制台各 section 的主内容边距、标题层级、按钮高度和 modal 视觉稳定。
- 聊天窗口与控制台在侧栏、顶部安全区、按钮和基础表面上读起来属于同一产品。
- 页面内没有文本重叠、按钮溢出或滚动区域被挤没。
- playground showcase 能在一个页面里横向比较 shell、按钮、输入框、section、card、modal、toast。
- `npm test` 和 `npm run build` 通过。

### Wave 3：迁移控制台内部子表面

目标：

- 处理控制台内部已经拆分出来但容易漂移的子表面。
- 让图库、动作编辑、AI 设置、套组管理共用同一套 section 与控件节奏。

建议动作：

- 迁移 `console-controls.css`、`console-assets-gallery.css`、`action-editor.css` 中可共享的按钮、card、toolbar、field、empty state。
- 保留动作编辑预览、素材卡片、图库格子等领域专属样式，但它们应消费共享 token。
- 清理只因历史原因存在的近似重复 class。
- 在 `ui-governance` playground demo 中展示控制台子表面的典型组合，不需要接入真实状态或持久化。

验收：

- 控制台内不同 panel 切换时，标题、说明、按钮区和表单密度不再明显跳变。
- 图库、动作编辑、AI 设置在基础视觉上统一，但各自领域信息仍可辨认。
- playground showcase 能并排审阅图库、动作编辑、AI 设置、套组管理的代表性片段。
- 关键 panel 测试通过，必要时补充 render markup 测试。

### Wave 4：迁移聊天窗口与其他桌面表面

目标：

- 让聊天窗口在不丢失 companion chat 特性的前提下，接入统一 shell 和基础组件。
- 评估 lab、playground、gallery preview 是否应接入同一套长期设置表面语言。

建议动作：

- 将聊天窗口 sidebar、顶部 header、composer button、modal、context menu 接入 shared primitive。
- 保留消息气泡、分支切换、代码块、typing/error 状态作为聊天专属样式。
- 对 lab / playground 做分级判断：若它们是开发诊断表面，可以只消费 token；若后续转正为用户表面，再接入 shell primitive。
- 在 `ui-governance` playground demo 中加入聊天共享控件与聊天专属消息区的对照样本，避免把消息区过度控制台化。

验收：

- 聊天窗口与控制台在基础 shell、按钮、modal、菜单、字体层级上保持一致。
- 聊天消息区仍保持聊天产品的可读性，不被控制台表格化。
- playground showcase 能看到聊天共享部分与消息区专属样式的边界。
- lab / playground 的治理边界有明确记录，不再处于“半用户表面半调试表面”的模糊状态。

### Wave 5：视觉回归与文档回填

目标：

- 建立持续防漂移机制。
- 把已落地的长期 UI 规则提升到 `docs/design/`。

建议动作：

- 第一阶段使用现有浏览器验证方式和人工截图 baseline，为控制台、聊天窗口、lab / gallery preview、`ui-governance` playground demo 建立固定尺寸截图记录。
- 暂不默认引入 Playwright；只有当人工 baseline 已稳定且需要自动阈值拦截时，再单独评估是否新增依赖、脚本、截图目录和更新命令。
- 固定截图命名和记录格式应沿用 Wave 0 约定；如果截图数量增加到难以在 development 文档中维护，应将索引迁移到独立 inventory 文档，并在本路线文档中保留链接。
- 更新 `docs/design/INDEX.md`，说明共享 UI governance 文档和各表面文档的关系。
- 新增或更新长期设计文档，沉淀 token、shell、primitive、迁移边界和禁止事项。
- 在本 development 文档中记录完成波次和验证命令。

验收：

- 主要用户表面有稳定截图 baseline。
- playground `ui-governance` demo 有固定审阅地址、推荐窗口尺寸和截图记录。
- 未来新增用户表面时，有明确文档说明应使用哪些 token / shell / primitive。
- development 文档中的稳定结论已经同步到 `docs/design/`。

## 风险与注意事项

- CSS 迁移容易出现“视觉看似没变，但滚动区域或 titlebar 安全区被破坏”的隐性回归，必须用真实窗口尺寸验证。
- 控制台和聊天窗口虽然共享基础 UI，但产品心智不同；聊天消息区不应被过度控制台化。
- 主桌宠窗口、右键菜单、缩放编辑层有独立设计边界，不应被共享 shell 强行覆盖。
- playground showcase 只能降低人工审阅成本，不能替代真实业务页面和 Tauri 窗口验证。
- 如果 token 命名过细，会造成新一轮复杂度；第一阶段应优先沉淀高频语义，不追求完整设计系统。
- 如果迁移时只新增共享 CSS、不删除旧重复定义，漂移问题会继续存在。
- 如果 alias 没有明确退场点，旧页面命名会变成新的事实来源；每波迁移都应顺手减少无页面专属含义的 alias，而不是只追加共享 token。
- 如果只持续抽 token / primitive，而不拆 adapter、demo 或领域样式文件，共享 CSS 会变成新的复杂中心。拆分应按拥有者、审阅入口和业务边界进行，避免按属性类型拆成难以维护的碎片。

## 执行记录

### Wave 5D Console Adapter Finalization Slice

- 新增 `src/console/ui-classes.ts`，集中提供 console 侧真实 DOM 复用的 `.pet-ui-*` / 旧业务 class 组合，避免按钮、field、input、card、menu、tag 和 toast class 继续散落硬编码。
- 控制台、AI 设置、动作编辑、套组管理、图库菜单、桌宠属性、divider toolbar、gallery preview 和 playground UI governance 样本开始同时挂真实 `.pet-ui-*` primitive class；旧业务 class 继续保留为页面语义、测试定位和渐进兼容边界。
- `src/styles/ui-primitive-adapters.css` 删除 console button、field/input/select、surface card、menu、tag、toast 的大段 primitive 基线复制，退回为少量页面变量覆写、业务定位和结构子元素样式。
- `src/styles.test.ts` 改为检查 shared primitive 本体、adapter 薄覆写边界和旧 selector 不再复制 primitive；相关 console / playground DOM 测试补充真实 `.pet-ui-*` class 防回流断言。
- 验证：`npx vitest run src/styles.test.ts src/console/action-editor-card.test.ts src/console/action-editor-create-group-panel.test.ts src/console/ai-settings-panel.test.ts src/console/gallery-panel.test.ts src/console/suite-panel.test.ts src/console/pet-console-toast.test.ts src/playground/pet-playground-ui-governance-demo.test.ts` 通过；`npm test` 通过；`npm run build` 通过。

### Wave 5C Chat Adapter Lightening Slice

- `src/chat/pet-chat-app.ts` 与 `?view=playground&demo=ui-governance` 中的聊天共享控件开始同时挂真实 `.pet-ui-*` primitive class：icon button、sidebar action、sidebar row、search input、compact empty、composer surface、borderless textarea、route chip、pill action 和 branch button。
- `src/styles/ui-primitive-adapters.css` 删除聊天侧上述控件的大段 primitive 基线复制，保留 chat 的少量变量覆写、特殊状态、dialog/load-more 兼容以及 menu 定位接入；adapter 的主要剩余厚度集中在 console button、form field/input、modal/dialog、surface card、menu trigger/menu、tag 和 toast。
- `src/styles.test.ts` 不再要求 chat 业务 class 在 adapter 中复制完整 primitive 声明，改为检查 adapter 薄化边界；`src/chat/pet-chat-app.test.ts` 与 `src/playground/pet-playground-ui-governance-demo.test.ts` 补充真实 DOM 挂载 `.pet-ui-*` class 的防回流断言。
- 验证：`npx vitest run src/styles.test.ts src/chat/pet-chat-app.test.ts src/playground/pet-playground-ui-governance-demo.test.ts` 通过。

### Wave 5B Visual Baseline Freeze and Primitive Token Cleanup

- `src/styles/ui-primitives.css` 中纯 `.pet-ui-*` primitive 已清理旧页面 token fallback，不再引用 `--pet-console-*`、`--pet-chat-*`、`--pet-lab-*`、`--pet-context-menu-*` 或 `--pet-menu-*`；页面旧 token 仍允许留在 app shell、adapter 和领域样式中作为兼容边界。
- `src/styles.test.ts` 更新 Wave 2B primitive 契约，新增 pure primitive 不引用旧页面 token 的防回流检查，并避免继续把旧 alias fallback 锁死在 shared primitive 测试里。
- `?view=playground&demo=ui-governance` 更新为 Wave 5B 审阅入口，baseline 列表固定展示 Wave 5 截图文件、入口 route、推荐尺寸 `1280x720`、DPR 1 和页面类型。
- 新增 Wave 5 固定截图 baseline：`wave5-console-desktop.png`、`wave5-chat-desktop.png`、`wave5-lab-desktop.png`、`wave5-gallery-preview-desktop.png`、`wave5-playground-ui-governance-desktop.png`。
- `docs/design/control-console-ui-design.md` 与 `docs/design/chat-window-ui-design.md` 的维护约定已补充 `docs/design/ui-governance.md`，明确涉及共享 token / shell / primitive / adapter 时应同步核对共享治理边界。
- 验证：`npx vitest run src/styles.test.ts` 通过；完整 `npm test` 与 `npm run build` 需在本波最终收口后再次执行。

补充说明：

- 截图文件沿用历史 `.png` 命名约定；当前浏览器截图管线产出的文件内容可被 `file` 识别为 JPEG 数据，Wave 0 / Wave 3A / Wave 5 baseline 均保持一致。若后续需要严格二进制格式一致，应单独做截图格式转换或命名规范迁移。

### Wave 5A Design Governance Backfill

- 新增 `docs/design/ui-governance.md`，把已落地的共享 UI token、app shell、primitive、adapter、playground 审阅入口、截图 baseline 位置和迁移边界提升为长期设计规范。
- 更新 `docs/design/INDEX.md`，将 UI governance 加入设计文档入口，并把控制台 / 聊天窗口 UI 的建议阅读顺序调整为先确认 surface 文档，再确认共享治理边界。
- 本波只做文档回填，不改运行时代码或视觉样式；后续 UI 迁移仍应同步维护 `?view=playground&demo=ui-governance` 和 `src/styles.test.ts` 中的低成本样式契约。

### Wave 4I CSS File Boundary Split

- `src/styles/ui-primitives.css` 拆为纯 `.pet-ui-*` primitive 基线，业务旧 class 兼容接入迁移到 `src/styles/ui-primitive-adapters.css`，避免共享 primitive 文件继续承接页面 class 适配。
- `src/styles/playground.css` 拆出 `src/styles/playground-ui-governance.css` 与 `src/styles/playground-action-review.css`，让 playground 主样式只保留 shell 与通用 demo 样式，大型 demo 自己拥有样式文件。
- `src/styles.css` 固定新导入顺序：shared primitive 后接 adapter，playground shell 后接大型 demo 样式，保持 cascade 顺序可审计。
- `src/styles.test.ts` 增加 playground namespace 拆分契约，并把 shared primitive 测试改为区分纯 primitive、adapter 和最终合并样式，避免测试继续锁死旧的大 selector group 文件形态。
- 验证：`npm test` 与 `npm run build` 通过。

### Wave 4H Chat Dialog Typography Primitive Cleanup

- `src/styles/ui-primitives.css` 新增 `pet-ui-dialog__title` 与 `pet-ui-dialog__body`，并通过兼容 selector 接入聊天 rename / delete dialog 的标题和说明文案 typography。
- `src/styles/chat.css` 删除聊天弹窗 copy 区域的标题、说明与 margin reset 重复定义；聊天窗口 header、消息气泡和 companion opening empty state 继续保留为聊天专属样式。
- `?view=playground&demo=ui-governance` 的 dialog 样本改用共享 title / body class，方便后续人工审阅 dialog typography。
- `src/styles.test.ts` 增加 dialog title / body primitive 契约，并防止相关 typography 回流到 `chat.css`。

### Wave 4G Chat Dialog Field Primitive Cleanup

- `src/styles/ui-primitives.css` 新增 `pet-ui-compact-field`，并通过兼容 selector 接入 `pet-chat-dialog__field`，承接聊天重命名弹窗字段标签的 grid / gap / muted label / 字重基线。
- `src/styles/chat.css` 删除 `pet-chat-dialog__field` 的重复基础表单标签定义；聊天弹窗仍保留业务文案、panel、input 和 actions 的现有结构。
- `src/styles.test.ts` 增加 compact field primitive 契约，并防止聊天弹窗 field 基础样式回流到 `chat.css`。

### Wave 4F Chat Icon Disabled Primitive Cleanup

- `src/styles/ui-primitives.css` 扩展 icon button disabled 状态变量，统一承接 `pet-chat-composer__icon-button` 和 `pet-chat-send` 的 disabled background / color / border / transform / shadow 基线。
- `src/styles/chat.css` 删除 composer 附件按钮与发送按钮的 disabled 视觉重复定义，继续保留发送按钮 hover 位移、可访问性 label 和 toolbar / routing 布局等聊天专属语义。
- `src/styles.test.ts` 增加 icon button disabled primitive 契约，并防止聊天 composer icon button / send button disabled 样式回流到 `chat.css`。

### Wave 4E Chat History Empty Primitive Cleanup

- `src/styles/ui-primitives.css` 新增 `pet-ui-compact-empty` 基线，并用兼容 selector 接入 `pet-chat-history__empty`，承接紧凑空状态的 padding、dash border、radius、background、text color 和 line-height。
- `src/styles/chat.css` 删除会话栏空状态的基础外壳重复定义，只保留 history summary / search summary 等聊天列表语义；消息区大号 `pet-chat-empty` 仍作为 companion chat 专属开场，不迁入共享 empty primitive。
- `?view=playground&demo=ui-governance` 的聊天审阅样本补充会话栏空状态，方便和 history row / menu / search input 一起审阅侧栏密度。
- `src/styles.test.ts` 增加 compact empty primitive 契约，并防止 `pet-chat-history__empty` 基础外壳回流到 `chat.css`。

### Wave 4D Chat Composer Primitive Cleanup

- `src/styles/ui-primitives.css` 继续扩展聊天共享 primitive：新增 `pet-ui-composer-surface` 和 `pet-ui-borderless-textarea` 基线，并用兼容 selector 接入 `pet-chat-composer__surface` 与 `pet-chat-input`。
- `src/styles/chat.css` 删除 composer surface 和 borderless textarea 的基础 display / gap / padding / border / radius / background / shadow / blur / textarea size / placeholder / focus 外壳重复定义，只保留 composer 容器、可访问性 label、toolbar、tools、routing、route menu anchor、发送按钮文案隐藏和 disabled 语义。
- `?view=playground&demo=ui-governance` 的聊天审阅样本继续覆盖 composer surface、textarea、route chip、route menu、附件占位按钮和发送按钮，确保 composer 基础规格能和 sidebar / history / 消息边界一起人工审阅。
- `src/styles.test.ts` 增加 composer surface 与 borderless textarea 的共享 primitive 契约，并防止这些基础外壳重新回流到 `chat.css`。
- 本波仍不迁移聊天 header identity、消息时间线、消息气泡、Markdown 内容、代码块深色背景、typing / error 气泡和 route menu 业务布局；这些继续作为聊天窗口专属样式。

### Wave 4C Chat Sidebar / History Primitive Cleanup

- `src/styles/ui-primitives.css` 继续扩展聊天共享 primitive：`pet-chat-sidebar__collapse` 接入 icon button 基线，`pet-chat-sidebar__action` 接入 sidebar action 基线，`pet-chat-history__row` 接入 sidebar row 基线，`pet-chat-history__search input` 接入 search input 基线，`pet-chat-history__load-more` 接入 button 基线。
- `src/styles/chat.css` 删除上述控件的基础 border / radius / background / hover / focus / disabled / input 外壳重复定义，只保留聊天 sidebar 折叠动画、图标 / 文案布局、历史当前项蓝条、菜单定位、窄窗口 row 高度和消息 / composer 专属结构。
- `?view=playground&demo=ui-governance` 的 Wave 4A 聊天审阅样本补充 sidebar collapse、sidebar action、history search input 和 history row，方便和 route chip、route menu、composer 圆形按钮、消息区边界一起人工审阅。
- `src/styles.test.ts` 增加 sidebar action、sidebar row、search input 和 load more button 的共享 primitive 契约，并防止这些基础外壳重新回流到 `chat.css`；允许 `chat.css` 继续保留窄窗口 row 高度等页面响应式覆盖。
- 本波仍不迁移聊天 header identity、composer glass surface、borderless textarea、消息时间线、消息气泡、Markdown 内容、代码块深色背景、typing / error 气泡和 route menu 业务布局；这些仍由聊天窗口专属设计边界约束。

### Wave 3A Console Sub-surface Baseline

- `src/styles/ui-primitives.css` 继续扩展共享 primitive，新增设置表面可复用的 `pet-ui-surface-card`、`pet-ui-menu-trigger`、`pet-ui-menu` 和 `pet-ui-tag` 基线，并用兼容 selector 接入动作编辑卡片、图库素材卡、动作组更多菜单、图库更多菜单和动作编辑 tag。
- Wave 3A 继续补齐套组管理列表：`pet-console-suite-card`、`pet-console-suite-menu-trigger`、`pet-console-suite-menu` 和 `pet-console-suite-hero__status` 已接入共享 card / menu / tag 基线；`console.css` 只保留套组 hero、active 高亮、动作区和菜单定位等领域布局。
- Wave 3B 补齐 AI 设置列表与服务商选择片段：`pet-ai-config-card`、`pet-ai-service-preset-card` 已接入共享 card 基线，连接摘要 chip 与服务商推荐模型 badge 已接入共享 tag 基线；`console.css` 只保留 AI 设置自己的列布局、hover / active 状态、表单结构和可选择推荐模型控件。
- `src/styles/action-editor.css` 删除动作组卡片基础 card 外壳、更多菜单按钮 / popover 外壳和 tag 基础视觉重复定义，仅保留动作编辑自己的布局、预览舞台、运行时 preview、字段网格、picker 和位置规则。
- `src/styles/console-assets-gallery.css` 删除素材卡基础 card 外壳与图库更多菜单按钮 / popover 外壳重复定义，仅保留图库网格、图片比例、lock badge / hint、caption 和 menu 定位规则。
- `?view=playground&demo=ui-governance` 已更新为 Wave 3 审阅入口，新增“控制台子表面组合”静态样本，展示动作编辑卡片、图库素材卡、套组管理卡片与 AI 设置片段如何共享 card / menu / tag 基线，同时保留领域专属结构。
- `src/styles.test.ts` 增加 Wave 3 共享 primitive 契约和防回流检查；`src/playground/pet-playground-ui-governance-demo.test.ts` 覆盖 Wave 3 showcase 样本。
- 本波明确不迁移动作编辑 preview / runtime pet stage、图库图片网格 / 缩放语义、AI 模型管理高级信息结构、suite hero、traits preview 和主右键菜单；这些仍保留各自领域边界。

### Wave 4A Chat Shared-control Baseline

- `src/styles/ui-primitives.css` 新增聊天可复用的 `pet-ui-icon-button` 与 `pet-ui-route-chip` 基线，并用兼容 selector 接入聊天历史新建按钮、composer 附件按钮、发送按钮和 provider / model route chip；聊天页面只保留按钮字号、发送 hover 位移和 disabled 语义。
- `pet-ui-menu` 基线扩展到 `pet-chat-history__menu` 与 `pet-chat-composer__route-menu`，聊天 `chat.css` 只保留历史菜单坐标、route 菜单 anchor、宽度和 z-index 等页面定位。
- `?view=playground&demo=ui-governance` 已新增 Wave 4A “聊天共享控件与消息边界”静态样本，展示聊天 sidebar、历史菜单、header、route chip、route menu、composer 圆形按钮、消息操作和分支控件；样本明确消息气泡仍是 companion chat 专属样式，不纳入控制台化 card 基线。
- `src/styles.test.ts` 增加 icon button / route chip / chat menu primitive 契约，并防止聊天 route chip、composer 圆形按钮和历史新建按钮的基础视觉回流到 `chat.css`。
- `src/playground/pet-playground-ui-governance-demo.test.ts` 覆盖 Wave 4A showcase DOM，确保后续 UI 治理审阅入口持续包含聊天共享控件和聊天专属消息区边界。
- 本波明确不迁移聊天消息气泡、Markdown 内容排版、typing / error 气泡、代码块、消息分支控件和窄窗口布局；这些仍保留聊天窗口专属边界，后续 Wave 4B 再评估是否只消费 token 或提取更小 primitive。

### Wave 4B Chat Message Micro-control Baseline

- `src/styles/ui-primitives.css` 继续新增 `pet-ui-pill-action` 与 `pet-ui-branch-button` 微型 primitive，并用兼容 selector 接入聊天代码块复制按钮、消息复制 / 编辑 / 重试 / 重新生成按钮和消息分支切换按钮。
- `src/styles/chat.css` 删除聊天消息操作按钮与分支按钮的基础 border / radius / background / hover / focus / disabled 外壳，只保留消息操作行、用户消息对齐、分支计数排布和代码块复制按钮的 `justify-self`。
- `src/styles.test.ts` 增加 pill action / branch button primitive 契约，并防止这些基础按钮外壳重新回流到 `chat.css`。
- 本波仍不迁移消息气泡、Markdown 内容排版、代码块容器、typing / error 气泡和消息时间线布局；这些继续作为聊天窗口专属样式，由 `docs/design/chat-window-ui-design.md` 约束。

### Wave 2B UI Primitive Baseline

- 新增 `src/styles/ui-primitives.css`，承接设置表面基础 primitive：button / ghost / primary / danger、field、text input / textarea / select、modal scrim、dialog panel、empty state 和 toast stack。
- `src/styles.css` 的共享层入口顺序更新为 `base.css` -> `tokens.css` -> `app-shell.css` -> `ui-primitives.css` -> view CSS -> `responsive.css` / `motion-keyframes.css`，让 primitive 在页面样式之前提供基础规格。
- 控制台旧 class 先以兼容 alias 方式接入共享 primitive：`pet-console-button`、`pet-console-field`、`pet-console-text-input` / `textarea` / `select`、`pet-console-toast`、套组删除 modal 和 AI 空状态不再各自在 view CSS 中重复定义基础视觉。
- 聊天窗口 rename / delete dialog 的 modal、dialog panel、input 和 button 基础规则已接入共享 primitive；消息区、composer、history row 和聊天专属 bubble 仍留在 `chat.css`。
- `?view=playground&demo=ui-governance` 已补充 Wave 2B primitive 静态样本，覆盖 button normal / primary / ghost / danger / disabled、field、empty、toast 和 dialog。
- `src/styles.test.ts` 增加 `ui-primitives.css` 文件级契约、入口顺序检查和防重复回流检查；`src/playground/pet-playground-ui-governance-demo.test.ts` 覆盖 Wave 2B showcase 样本。
- 本波仍保留 `--pet-console-*` 作为页面兼容 alias；Wave 3 迁移控制台子表面时应继续减少没有页面专属含义的旧命名。

### Wave 2A App Shell Baseline

- 新增 `src/styles/app-shell.css`，承接长期设置表面的基础窗口骨架：控制台 shell、sidebar、main scroll region、console markup / toast host，以及聊天窗口 shell、history sidebar 和 workspace grid。
- `src/styles/tokens.css` 补充 `--pet-ui-shell-*` 尺寸 token，固定控制台 sidebar 宽度、主内容 padding / gap、聊天 sidebar 展开 / 折叠宽度和 titlebar safe top。
- `src/styles.css` 的入口顺序更新为 `base.css` -> `tokens.css` -> `app-shell.css` -> view CSS -> `responsive.css` / `motion-keyframes.css`，让共享层先提供基础规则，窄窗口和 motion 覆盖仍在后面生效。
- `console.css` 与 `chat.css` 已移除对应基础 shell 重复声明；页面 CSS 继续保留页面语义、聊天消息区、composer、控制台 nav / panel 和窄窗口专属 override。
- `?view=playground&demo=ui-governance` 已补充 Wave 2A app shell 静态样本，展示共享 sidebar / main 骨架，不接真实业务状态。
- `src/styles.test.ts` 增加 app shell 文件级契约、导入顺序相对检查和防重复回流检查；`src/playground/pet-playground-ui-governance-demo.test.ts` 覆盖 Wave 2A shell review sample。
- 本波没有推进按钮、输入框、modal、toast primitive 的抽取；它们留给 Wave 2B，避免 shell 与控件重构混在同一次视觉风险里。

### Wave 1 Token Baseline

- 新增 `src/styles/tokens.css`，以 `--pet-ui-*` 作为共享 UI token 事实源，覆盖设置表面高频颜色、字体、间距、半径、阴影、focus ring 与 motion。
- `src/styles.css` 的入口顺序调整为 `base.css` -> `tokens.css` -> 现有 view 样式；后续 app shell / primitive 应继续插入在 view 样式之前。
- 控制台、聊天窗口、lab、playground 和 gallery preview 的旧页面 token 先保留为兼容 alias，并映射到共享 `--pet-ui-*`，避免 Wave 1 产生可感知视觉变化。
- `?view=playground&demo=ui-governance` 已补充 Wave 1 token 色板、字体、半径、阴影、focus 和 motion 样本。
- `src/styles.test.ts` 与 `src/playground/pet-playground-ui-governance-demo.test.ts` 已覆盖 token 存在性、样式入口顺序、旧 token alias 和 playground 样本。
- alias 退场仍按路线执行：Wave 2 以后新增共享 UI 不再引用 `--pet-console-*` / `--pet-chat-*`；迁移控制台和聊天窗口时再删除无页面专属含义的 alias。

### Wave 0 Inventory

| 表面 | 入口 URL | 治理策略 | 主要 CSS | 截图 baseline | 首轮迁移波次 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| 控制台 | `?view=console` | 纳入共享 shell / primitive | `console.css`、`action-editor.css`、`console-assets-gallery.css`、`console-controls.css` | `ui-governance-screenshots/wave0-console-desktop.png` | Wave 1 / 2 | 长期设置表面的主样本，优先迁移。 |
| 聊天窗口 | `?view=chat` | 纳入共享 shell，消息区保持专属 | `chat.css` | `ui-governance-screenshots/wave0-chat-desktop.png` | Wave 1 / 4 | 已复用 `--pet-console-*` 命名，后续需要改为 `--pet-ui-*` alias。 |
| lab | `?view=lab` | 仅消费 token，暂不强制接入 shell | `lab.css` | `ui-governance-screenshots/wave0-lab-desktop.png` | Wave 1 / 4 | 开发诊断表面，有一套近似 console 的 `--pet-lab-*` token。 |
| playground | `?view=playground&demo=ui-governance` | 审阅入口，消费共享 UI | `playground.css`、`playground-card-refactor.css` | `ui-governance-screenshots/wave0-playground-ui-governance-desktop.png` | Wave 0+ | Wave 0 已新增固定 demo；每波追加静态样本。 |
| 图库详情预览 | `?view=gallery-preview` | 先消费 token，后续按用户表面评估 shell | `gallery-preview.css` | `ui-governance-screenshots/wave5-gallery-preview-desktop.png` | Wave 4 / 5 | 独立工具型窗口，Wave 5 冻结 baseline，但不强制套控制台 shell。 |
| 主桌宠 | 默认入口 | 保持独立设计边界 | `base.css`、`pet-stage.css` | 按桌宠变更单独维护 | 不纳入 | 卡片与动作运行时不接受设置表面 shell。 |
| 右键菜单 | 桌宠窗口右键 | 保持独立设计边界 | `console.css` 中 context menu 段落 | 按菜单变更单独维护 | 仅共享 token | 继续遵守 `context-menu-ui-design.md`。 |
| 缩放底部 toolbar | 桌宠缩放编辑态 | 保持独立设计边界 | `pet-stage.css`、`responsive.css` | 按缩放变更单独维护 | 仅共享 token | 继续遵守 `resize-bottom-toolbar-design.md`。 |

### Wave 0 偏移审计

- `src/styles.css` 当前导入顺序仍是 `base.css` -> 各 view CSS -> `responsive.css` / motion / chat；尚无 `tokens.css`、`app-shell.css` 或 `ui-primitives.css`。
- `chat.css` 在文件开头重新定义 `--pet-console-*` 并大量消费这些 token，说明聊天窗口和控制台视觉语义已经相近，但命名边界漂移。
- `lab.css` 定义了 `--pet-lab-*`，其背景、侧栏、表面、文字、边框、强调色与 console/chat 语义同构，适合 Wave 1 做共享 token alias。
- `console.css` 仍承担控制台 shell、基础按钮、modal、toast、context menu 等多类职责；Wave 2 拆 shell / primitive 前应保持导入顺序测试。
- 主桌宠、右键菜单和缩放底部 toolbar 已确认保持独立设计边界，不进入共享设置表面 shell。

### Wave 0 截图 baseline

截图目录：`docs/development/ui-governance-screenshots/`

- `wave0-console-desktop.png`：`?view=console`，视口 1280x720，DPR 1，日期 2026-05-30，备注：默认控制台挂载状态。
- `wave0-chat-desktop.png`：`?view=chat`，视口 1280x720，DPR 1，日期 2026-05-30，备注：默认聊天窗口挂载状态。
- `wave0-lab-desktop.png`：`?view=lab`，视口 1280x720，DPR 1，日期 2026-05-30，备注：默认 lab 挂载状态。
- `wave0-playground-ui-governance-desktop.png`：`?view=playground&demo=ui-governance`，视口 1280x720，DPR 1，日期 2026-05-30，备注：Wave 0 UI governance demo，inventory 8 个表面。

### Wave 5 截图 baseline

截图目录：`docs/development/ui-governance-screenshots/`

- `wave5-console-desktop.png`：`?view=console`，视口 1280x720，DPR 1，日期 2026-05-31，备注：Wave 5 控制台最终设置表面 baseline。
- `wave5-chat-desktop.png`：`?view=chat`，视口 1280x720，DPR 1，日期 2026-05-31，备注：Wave 5 聊天窗口共享控件与消息边界 baseline。
- `wave5-lab-desktop.png`：`?view=lab`，视口 1280x720，DPR 1，日期 2026-05-31，备注：开发诊断表面，仅消费 token / baseline，不强制接入设置 shell。
- `wave5-gallery-preview-desktop.png`：`?view=gallery-preview`，视口 1280x720，DPR 1，日期 2026-05-31，备注：图库详情预览工具型窗口 baseline，不强制套控制台 shell。
- `wave5-playground-ui-governance-desktop.png`：`?view=playground&demo=ui-governance`，视口 1280x720，DPR 1，日期 2026-05-31，备注：Wave 5B UI governance demo，覆盖 token、shell、primitive、控制台子表面、聊天共享控件和 baseline 列表。

说明：截图文件沿用历史 `.png` 命名约定；当前浏览器截图管线产出的文件内容可被 `file` 识别为 JPEG 数据，Wave 0 / Wave 3A / Wave 5 baseline 均保持一致。

### Wave 0 实现记录

- 新增 `src/playground/pet-playground-ui-governance-demo.ts`，作为固定审阅入口。
- 在 `src/playground/pet-playground-registry.ts` 注册 `ui-governance` demo，可通过 `?view=playground&demo=ui-governance` 打开。
- 新增 `src/playground/pet-playground-ui-governance-demo.test.ts`，并更新 playground app 测试覆盖 query 选择。
- 更新 `src/styles/playground.css` 和 `src/styles.test.ts`，为 inventory 表格、偏移卡片和 baseline 列表建立最小样式契约。
- 浏览器验证 4 个 baseline view 均能挂载，未观察到 console error。

## 推荐首批验收命令

```bash
npm test
npm run build
```

涉及具体 view 视觉调整时，还应启动前端开发环境并用浏览器检查目标 view：

```bash
npm run dev
```

然后打开：

```text
http://localhost:1420/?view=playground&demo=ui-governance
```
