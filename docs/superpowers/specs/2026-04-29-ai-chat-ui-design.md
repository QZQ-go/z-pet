# AI Chat UI Design

> 状态：implementation-ready draft  
> 日期：2026-04-29  
> 范围：只实现前端聊天入口与聊天窗口 UI，不接真实 LLM provider、MCP、OpenClaw 或凭据存储。

## Context

`docs/product/AI桌宠聊天产品说明.md` 将 AI 聊天定位为“当前桌宠的人格与生命感”的一部分，而不是普通 LLM 客户端。当前代码里右键菜单属于 Control Surface：`src/pet-stage.ts` 渲染菜单，`src/pet-control-surface.ts` 处理动作，`src/pet-app.ts` 做主应用 wiring。独立窗口已有 `view=console`、`view=gallery-preview` 与 `WebviewWindow` 复用模式，因此聊天 UI 应作为新的可停留表面打开，而不是塞进轻量右键菜单或主透明桌宠窗口。

## Goals

- 在主桌宠右键菜单新增一级动作 `聊天`。
- 点击 `聊天` 后关闭菜单，并打开独立的前端聊天窗口。
- 聊天窗口先提供可交互的假聊天体验：用户可输入、发送、本地追加消息、看到桌宠“思考中”，再收到模板化桌宠回复。
- UI 文案与视觉应表达“正在和当前桌宠聊天”，不是通用机器人控制台。
- 保持 AI provider、凭据、OpenClaw、真实网络请求为非范围。

## Non-goals

- 不实现真实 LLM 请求、流式 token、provider 配置或 API key 管理。
- 不让聊天窗口直接驱动桌宠动作组、运行时状态机或 AI Gateway。
- 不把聊天 UI 做成控制台设置分区。
- 不在右键菜单内嵌输入框、状态摘要或多级菜单。

## Recommended Approach

采用“独立聊天窗口 + 可交互假聊天”。右键菜单只承担入口职责；聊天窗口是新的 `view=chat` 表面，窗口打开逻辑复用现有独立窗口工厂模式。这样既保护 `docs/design/context-menu-ui-design.md` 定义的轻量菜单边界，也为后续接入真实 AI Gateway、人格配置和流式回复留下清晰扩展点。

备选方案已排除：

1. 主窗口内浮层会让透明桌宠窗口承载重聊天表面，破坏菜单和桌宠本体的轻量边界。
2. 控制台新增 Chat 分区会让聊天像设置页，弱化“和当前桌宠相处”的产品心智。

## Information Architecture

### Right-click menu

`聊天` 属于 primary utilities group，和 `设置` 一样是进入更重表面的入口。建议排序：

1. `聊天`
2. `设置`
3. `调整大小`
4. separator
5. `关闭桌宠`

该排序把产品主体验放在最显眼位置，同时仍保持单列动作列表与轻分组结构。菜单项继续使用短中文文案、`data-action` kebab-case，以及现有 `.pet-context-menu__action` 样式。

### Chat window

聊天窗口分为四块：

1. Header：显示桌宠名称占位（例如“当前桌宠”）、状态 pill（“前端预览”或“本地模拟”）、关闭/窗口原生控制由系统处理。
2. Intro / empty state：说明“和当前桌宠聊点什么”，并提示当前还未连接模型。
3. Message list：左侧桌宠气泡、右侧用户气泡，包含初始欢迎语、用户发送内容、思考状态与模板回复。
4. Composer：多行输入框、发送按钮、轻量说明“当前为前端模拟，不会发送到模型”。

## Interaction Details

- 右键点击 `.pet-card` 打开现有菜单。
- 点击 `聊天` 后必须先关闭菜单，再打开或聚焦聊天窗口。
- 如果聊天窗口已存在，再次点击 `聊天` 应复用并聚焦该窗口，而不是创建多个聊天窗口。
- 输入为空或只包含空白时，发送按钮 disabled，按 Enter 不发送。
- 输入有内容时，点击发送或按 Enter 发送；Shift+Enter 保留换行。
- 发送后立即追加用户消息，清空输入，显示桌宠 typing/思考状态。
- 经过短暂本地延迟后移除 typing 状态，追加模板回复，例如“我听到啦。等接上模型后，我就能更认真地陪你聊天了。”
- 所有交互只保存在当前窗口内存中；刷新后恢复初始假聊天状态。

## Visual Direction

遵循 `docs/design/DESIGN.md` 的 Apple-like 克制视觉语言，并兼顾桌宠陪伴感：

- 背景使用 `#f5f5f7`，窗口主体为浅色卡片/玻璃感容器。
- 主要文字使用 `#1d1d1f`，次级说明使用半透明黑。
- 发送按钮使用 Apple Blue `#0071e3`，作为唯一强调色。
- 消息气泡保持低装饰：用户消息用蓝色填充，桌宠消息用白色/浅灰表面。
- 圆角控制在 8px-12px，避免过度卡通化；整体应像精致桌面 companion UI，而不是网页聊天室。
- focus-visible 使用现有蓝色 focus ring，保证键盘可访问性。

## Code Boundaries

预计新增或修改：

- `src/pet-stage.ts`：新增 `聊天` 菜单项。
- `src/pet-control-surface.ts`：新增 chat action element 与 `openChatWindow` 回调，动作先关闭菜单再回调。
- `src/pet-app.ts`：查询 chat menu element，并传入打开聊天窗口的函数。
- `src/pet-chat-window.ts`：新增独立窗口工厂，复用/聚焦 `view=chat`。
- `src/pet-chat-app.ts`：新增聊天窗口 DOM UI 与本地交互状态。
- `src/main.ts`：新增 `view=chat` 路由。
- `src/styles.css`：新增聊天窗口样式，复用现有字体、focus、面板节奏。

对应测试：

- `src/pet-stage.test.ts`：菜单项与排序。
- `src/pet-control-surface.test.ts`：点击 chat 关闭菜单并调用回调。
- `src/pet-app.test.ts`：主应用 wiring。
- `src/pet-chat-window.test.ts`：窗口复用、show、focus、URL。
- `src/pet-chat-app.test.ts`：初始 UI、输入/发送、空输入禁用、typing 到模板回复。
- `src/styles.test.ts`：如新增可测试的 CSS contract，则覆盖聊天关键选择器。

## Acceptance Criteria

- 用户右键桌宠卡片能看到 `聊天`。
- 点击 `聊天` 会关闭菜单，并打开或聚焦聊天窗口。
- 聊天窗口无需真实 AI 配置即可展示完整前端体验。
- 用户可发送非空消息，并看到本地模拟的桌宠思考与回复。
- 空输入不可发送，Shift+Enter 可换行。
- 不新增真实网络请求、凭据处理或 AI Gateway 逻辑。
- `npm test` 与 `npm run build` 通过。

## Self-review

- Placeholder scan：无 TBD/TODO/占位实现要求；所有当前范围与非范围均明确。
- Consistency check：设计遵守产品文档“AI 聊天服务桌宠生命感”，也遵守右键菜单“轻量入口”边界。
- Scope check：本 spec 只覆盖前端入口、窗口与模拟交互，适合作为单个实现计划。
- Ambiguity check：选择了独立窗口而非浮层/控制台分区，并明确了点击、输入、发送、复用窗口与非范围行为。
