# UI Governance and Consistency Roadmap

> 类型：development task plan
> 创建日期：2026-05-30
> 状态：active
> 相关长期文档：`docs/design/DESIGN.md`、`docs/design/INDEX.md`、`docs/design/control-console-ui-design.md`、`docs/design/chat-window-ui-design.md`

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
- **每波都有 playground 审阅面**：新增 token、primitive 或 shell 后，应先或同步放入 playground showcase，方便人工检查 hover、focus、disabled、empty、loading、error、modal 等状态。
- **视觉验收服务工程节奏**：第一阶段可以用截图 baseline 和人工审查，不必一开始追求严格像素级自动拦截。
- **文档和实现双向回填**：如果迁移后形成稳定规范，应同步更新 `docs/design/`；如果发现设计文档过度理想化，也应修正文档而不是让代码继续漂。

## 建议代码落点

第一阶段建议新增或调整：

- `src/styles/tokens.css`：全局颜色、字体、间距、半径、阴影、motion token。
- `src/styles/ui-primitives.css`：按钮、图标按钮、输入框、section header、empty state、modal、toast、设置表面内 popup / menu 等基础 primitive。这里不覆盖主桌宠右键菜单，右键菜单仍以 `docs/design/context-menu-ui-design.md` 为边界。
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

## 执行记录

### Wave 0 Inventory 模板

Wave 0 开始执行时，优先在这里补充 inventory；如果记录超过本路线文档适合承载的规模，再拆到独立文档。

| 表面 | 入口 URL | 治理策略 | 主要 CSS | 截图 baseline | 首轮迁移波次 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| 控制台 | `?view=console` | 待审计 | 待审计 | 待补充 | 待审计 | - |
| 聊天窗口 | `?view=chat` | 待审计 | 待审计 | 待补充 | 待审计 | - |
| lab | `?view=lab` | 待审计 | 待审计 | 待补充 | 待审计 | - |
| playground | `?view=playground` | 待审计 | 待审计 | 待补充 | 待审计 | - |

截图 baseline 建议记录格式：

```text
- wave0-console-desktop.png：?view=console，窗口 <width>x<height>，DPR <value>，日期 <YYYY-MM-DD>，备注 <主要状态>
```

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
