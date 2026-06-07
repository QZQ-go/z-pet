# Modern AI Conversation and Settings UI Reference

> 类型：navigation research report
> 调查日期：2026-06-07
> 适用范围：为 `z-pet` 后续 AI 聊天窗口、控制台设置界面、桌宠实验室 / Hatch authoring surface 和共享 UI primitive 现代化提供外部代码参考
> 状态：research

## 结论摘要

这次调研的目标不是收集“好看的截图”，而是找出可以被 `z-pet` 固化到文档、蓝图和组件库里的现代 UI 范式。调研必须伴随真实代码证据：每个外部范式至少要能落到开源项目源码、官方组件代码或可直接打开的代码路径。

当前建议分成两条 UI 研究线：

1. **AI 聊天窗口**：重点研究 conversation shell、message list、composer、附件、artifact / canvas、右侧上下文面板和状态反馈。
2. **设置界面**：重点研究 settings shell、provider list/detail、connection form、model manager、advanced settings 和 diagnostics。

对 `z-pet` 的核心判断：

- 聊天窗口应从“单列气泡 + 输入框”升级为轻量 companion conversation workspace，但不能变成 Open WebUI / Cherry Studio 级通用 AI 工作台。
- 设置界面应继续保持 summary-first，但需要更明确的 provider detail、model manager、advanced / diagnostics 分层，避免把路由、协议和诊断细节平铺在主层。
- 桌宠实验室不应继续用“卡片堆叠”的默认页面语言，而应从现代 AI authoring workspace 中借鉴 canvas / inspector / task summary / toolbar 结构。
- 闭源产品如 ChatGPT、Claude、Perplexity 可以作为产品形态灵感，但不能成为本项目固化组件范式的主要证据；固化规则优先来自可读代码的开源项目。

## 证据要求

后续所有用于改造 `z-pet` 组件库或蓝图的 UI 参考，都应至少满足以下之一：

- 有开源仓库中的源码文件直链。
- 有官方文档中的可复制组件代码或 API 代码。
- 有本机 `local/reference/` 中的只读源码路径，并在文档中写明调查 commit / 路径。

不满足代码证据的产品参考，只能作为“灵感备注”，不能直接写成 `z-pet` 的长期 UI 规则。

外部源码保存策略：

- 不把 Cherry Studio、Open WebUI、LibreChat、Chatbox、NextChat、LobeHub 等外部源码复制进本仓库，也不作为 submodule 引入。
- 长期可复查证据应优先使用 GitHub commit permalink，而不是只指向 `main` 分支；同时记录调查 commit、关键文件路径和当时提炼出的 UI 范式。
- 本机深读可以把外部项目只读 clone 到 `local/reference/<project>/`。该目录已被 `.gitignore` 忽略，只作为可选缓存，不属于 `z-pet` 包、workspace 或运行时依赖。
- 如果本机缓存不存在，后续 Agent 应按文档中的 commit permalink 或仓库路径重新获取源码，而不是假设源码已经存在于项目树内。

## AI 聊天窗口调研

### Cherry Studio

源码证据：

- [`Chat.tsx`](https://github.com/CherryHQ/cherry-studio/blob/main/src/renderer/pages/home/Chat.tsx)
- [`Inputbar.tsx`](https://github.com/CherryHQ/cherry-studio/blob/main/src/renderer/pages/home/Inputbar/Inputbar.tsx)
- [`Sidebar.tsx`](https://github.com/CherryHQ/cherry-studio/blob/main/src/renderer/components/app/Sidebar.tsx)
- [`HtmlArtifactsCard.tsx`](https://github.com/CherryHQ/cherry-studio/blob/main/src/renderer/components/CodeBlockView/HtmlArtifactsCard.tsx)

信息架构：

- 左侧是全局 sidebar 和会话 / assistant 相关入口。
- 聊天主区由 navbar、content、search、topic tabs 等模块组成。
- composer 独立为 `Inputbar`，承接附件、模型提及、知识库、发送 / 停止等状态。
- artifact 主要以消息内 HTML 卡片和弹出预览承接。

可固化范式：

- `chat shell` 只负责窗口布局，composer、artifact、topic / session 列表应模块化。
- artifact 可以先作为消息内 preview card，再升级为弹窗或侧边面板。
- 复杂输入能力应收纳进 composer 子模块，而不是把按钮散落在消息区和顶部。

不要照搬：

- Cherry Studio 的 assistant / topic / 多 tab 工作台心智偏重，不适合直接搬进 `z-pet` 的轻量 companion chat。
- 不应把桌宠聊天窗口做成完整 AI IDE 导航。

### Open WebUI

源码证据：

- [`Chat.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/chat/Chat.svelte)
- [`Messages.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/chat/Messages.svelte)
- [`MessageInput.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/chat/MessageInput.svelte)
- [`Artifacts.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/chat/Artifacts.svelte)
- [`layout/Sidebar.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/layout/Sidebar.svelte)

信息架构：

- 左侧 chats / folders / sidebar。
- 中间是 navbar、messages、message input。
- `Chat.svelte` 通过 pane group 预留横向工作台结构。
- 右侧可挂 controls、file nav、artifacts 等上下文面板。
- composer 集成文件、网页、工具、技能、终端、队列和任务状态。

可固化范式：

- `z-pet` 聊天窗口应预留“右侧上下文面板”插槽，后续可用于附件详情、桌宠记忆、生成过程、小型 canvas 或 action trace。
- conversation shell 可以有 sidebar / main / context pane 三段，但小窗默认只展开必要部分。
- 工具、附件和任务状态应以 composer / context pane 分层，而不是全部常驻在主输入行。

不要照搬：

- Open WebUI 是通用 Web 工作台，composer 功能密度过高。
- `z-pet` 不应默认暴露终端、技能、RAG、pipeline 等重功能入口。

### LibreChat

源码证据：

- [`ChatView.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/components/Chat/ChatView.tsx)
- [`ChatForm.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/components/Chat/Input/ChatForm.tsx)
- [`MessagesView`](https://github.com/danny-avila/LibreChat/tree/main/client/src/components/Chat/Messages)
- [`Artifacts.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/components/Artifacts/Artifacts.tsx)
- [`ArtifactContext.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/Providers/ArtifactContext.tsx)

信息架构：

- `ChatView` 骨架清晰：header、messages / landing、chat form、footer。
- composer 中承接文件、badge、语音、停止 / 发送等输入状态。
- artifact 有独立 provider，支持 code / preview、版本、复制 / 下载和移动端拖拽面板。

可固化范式：

- 主骨架保持极简，复杂状态下沉到独立 controller / provider / helper。
- artifact / canvas 应有独立状态域，不应绑死在 message list。
- 消息区、输入区和 artifact 区的职责边界适合作为 `z-pet` 后续组件拆分参考。

不要照搬：

- LibreChat artifact 体系偏大型 SaaS，Sandpack、分享、版本全套能力不适合 `z-pet` 初版。

### Chatbox

源码证据：

- [`Sidebar.tsx`](https://github.com/Bin-Huang/chatbox/blob/main/src/renderer/Sidebar.tsx)
- [`MessageList.tsx`](https://github.com/Bin-Huang/chatbox/blob/main/src/renderer/components/chat/MessageList.tsx)
- [`InputBox.tsx`](https://github.com/Bin-Huang/chatbox/blob/main/src/renderer/components/InputBox/InputBox.tsx)
- [`Attachments.tsx`](https://github.com/Bin-Huang/chatbox/blob/main/src/renderer/components/InputBox/Attachments.tsx)
- [`Artifact.tsx`](https://github.com/Bin-Huang/chatbox/blob/main/src/renderer/components/Artifact.tsx)

信息架构：

- 桌面 drawer sidebar + session list。
- message list 使用虚拟滚动。
- composer 独立为 `InputBox`，承接模型、MCP、知识库、token count、附件、链接预处理、压缩状态、发送 / 停止。
- artifact 以消息内 preview card 呈现，可展开 iframe 或全屏 modal。

可固化范式：

- 对 `z-pet` 最接近的是“轻桌面客户端”心智：session sidebar、消息主列、composer、附件 mini-card、消息内 artifact。
- 附件 preview 和 artifact preview 可以先用小卡片承接，但页面结构不能因此变成大卡片堆叠。
- 状态小组件化值得借鉴，例如 token / 压缩 / 工具状态都不占用主层大段文案。

不要照搬：

- Chatbox 混用 Mantine / MUI；`z-pet` 当前不应为了 UI 现代感引入多套组件库。

### NextChat

源码证据：

- [`chat.tsx`](https://github.com/ChatGPTNextWeb/NextChat/blob/main/app/components/chat.tsx)
- [`sidebar.tsx`](https://github.com/ChatGPTNextWeb/NextChat/blob/main/app/components/sidebar.tsx)
- [`chat-list.tsx`](https://github.com/ChatGPTNextWeb/NextChat/blob/main/app/components/chat-list.tsx)
- [`artifacts.tsx`](https://github.com/ChatGPTNextWeb/NextChat/blob/main/app/components/artifacts.tsx)

信息架构：

- 左侧可拖拽 sidebar + chat list。
- 主区 header、message body 和 input panel 集中在 `chat.tsx`。
- composer 承载图片上传、插件 / MCP、停止、上下文和设置入口。
- artifact 有独立分享 / iframe 预览页。

可固化范式：

- 小窗 MVP 可以采用“单主列 + 底部输入 + 可折叠左栏”的直接模型。
- 折叠左栏和主输入区固定是适合桌面小窗口的基础结构。

不要照搬：

- `chat.tsx` 职责过大，消息渲染、输入、设置、上传、语音和插件混在一起。
- `z-pet` 后续应坚持拆成 `ChatWindow / MessageList / Composer / AttachmentTray / StatusStrip / ArtifactPreview` 等清晰模块。

## 设置界面调研

### Cherry Studio Provider Settings

源码证据：

- [`ProviderSetting.tsx`](https://github.com/CherryHQ/cherry-studio/blob/main/src/renderer/pages/settings/ProviderSettings/ProviderSetting.tsx)
- [`ConnectionSettings`](https://github.com/CherryHQ/cherry-studio/tree/main/src/renderer/pages/settings/ProviderSettings/ConnectionSettings)
- [`ModelList`](https://github.com/CherryHQ/cherry-studio/tree/main/src/renderer/pages/settings/ProviderSettings/ModelList)

信息架构：

- provider list / detail。
- detail 中稳定分成 provider header、authentication section、model list。
- 模型列表提供搜索、能力筛选、启用 / 禁用分组、编辑抽屉、健康检查和同步。

可固化范式：

- `z-pet` AI 设置可以把“连接认证”和“模型管理”固定为同一个 provider / connection detail 下的两个主区块。
- API key、自定义 header、连接检查等可以用 modal / drawer / advanced section 承接。
- 模型列表应成为独立管理对象，不应在连接表单中零散平铺。

不要照搬：

- Cherry Studio provider 管理复杂度高，初期不复制多 key、批量同步、健康检查和 provider marketplace 全套。

### Open WebUI Admin Settings

源码证据：

- [`admin/Settings.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/admin/Settings.svelte)
- [`Connections.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/admin/Settings/Connections.svelte)
- [`Models.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/admin/Settings/Models.svelte)
- [`Models 子组件`](https://github.com/open-webui/open-webui/tree/main/src/lib/components/admin/Settings/Models)

信息架构：

- 管理设置顶层按 General、Connections、Models、Documents、Interface、Audio、Images、Pipelines、DB 等 tab 分区。
- Connections 管 Ollama / OpenAI / direct connections。
- Models 管模型开关、隐藏、导入导出、分页和管理弹窗。

可固化范式：

- 设置页可以采用“搜索关键词 + 可路由 tab / sidebar”的结构。
- AI connection 和 model display / capability 管理应分离。
- 模型列表需要 enabled / disabled / visible / hidden 等状态筛选。

不要照搬：

- Open WebUI 是服务端管理后台，不适合作为 `z-pet` 桌面端默认 IA。
- 不应复制 admin 权限、用户角色、数据库、pipeline 等后台功能密度。

### LobeChat / LobeHub Settings

源码证据：

- [`settings layout`](https://github.com/lobehub/lobehub/tree/canary/src/routes/%28main%29/settings/_layout)
- [`componentMap.ts`](https://github.com/lobehub/lobehub/blob/canary/src/routes/%28main%29/settings/features/componentMap.ts)
- [`routeMeta.ts`](https://github.com/lobehub/lobehub/blob/canary/src/routes/%28main%29/settings/features/routeMeta.ts)
- [`model-bank providers`](https://github.com/lobehub/lobehub/tree/canary/packages/model-bank/src/modelProviders)
- [`model-runtime providers`](https://github.com/lobehub/lobehub/tree/canary/packages/model-runtime/src/providers)

信息架构：

- settings 有独立 layout、sidebar、body。
- 设置分类路由化。
- provider / model / runtime 被抽到 model-bank / model-runtime 数据与运行时包。

可固化范式：

- `z-pet` 设置侧栏应由 route metadata / section metadata 驱动，而不是散落硬编码。
- provider / model 能力应由 registry 描述，再由 UI 投影消费。
- component map 适合后续降低控制台 section 渲染漂移。

不要照搬：

- LobeHub 是大型 monorepo / SaaS 级架构，`z-pet` 不应引入过重包边界。

### LibreChat Settings

源码证据：

- [`Settings.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/components/Nav/Settings.tsx)
- [`EndpointSettings.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/components/Endpoints/EndpointSettings.tsx)
- [`Endpoint provider settings`](https://github.com/danny-avila/LibreChat/tree/main/client/src/components/Endpoints/Settings)

信息架构：

- 普通设置使用 vertical tabs。
- endpoint settings 根据当前 endpoint 动态选择 OpenAI、Anthropic、Google、Bedrock、Advanced 等表单。

可固化范式：

- 基础 app settings 和当前 provider / endpoint 高级参数应分开。
- 高级参数只在相关 provider / model 下出现，不进入全局第一页。
- 对 `z-pet` 来说，provider-specific advanced settings 应被收纳到高级兼容设置或诊断详情。

不要照搬：

- 不应把 account、balance、speech 等通用聊天产品功能全部搬进桌宠设置。
- endpoint 动态表单可以借鉴，但不能让普通用户默认面对过多参数。

### NextChat Settings

源码证据：

- [`settings.tsx`](https://github.com/ChatGPTNextWeb/NextChat/blob/main/app/components/settings.tsx)
- [`model-config.tsx`](https://github.com/ChatGPTNextWeb/NextChat/blob/main/app/components/model-config.tsx)

信息架构：

- 单个 settings 组件承载大量 app、provider、model、prompt、sync、danger 项。
- 模型参数使用统一 `ModelConfigList`，provider 选择器按 optgroup 分组。

可固化范式：

- 小型桌面工具可以借鉴统一 list item / field row 表单结构。
- provider 分组选择器清晰，适合 `z-pet` 后续服务商选择。

不要照搬：

- NextChat 是反面提醒：巨型 settings 组件后续难拆。
- `z-pet` 不应把控制台设置重做成一个大文件或一个大表单。

## z-pet 应固化的 UI 范式

### Conversation Workspace

建议后续在设计文档和 primitive 中固化这些概念：

- `conversation-shell`：承接历史栏、消息主区、可选上下文面板。
- `message-list`：只负责消息时间线、消息操作和流式占位。
- `composer`：承接文本、附件 tray、发送 / 停止、模型 / 能力摘要。
- `attachment-tray`：承接图片 / 文件 mini-card、移除、状态和能力提示。
- `artifact-preview`：先支持消息内 preview card，后续再支持右侧 pane 或 modal。
- `context-pane`：可选右侧面板，用于附件详情、桌宠记忆、生成过程或 action trace。
- `status-strip`：低噪音表达连接、route 能力、thinking / streaming / error 等状态。

这些范式应服务 `z-pet` 的 companion chat，不应把通用 AI 工作台的所有工具入口搬进第一层。

### Settings Workspace

建议后续在设计文档和 primitive 中固化这些概念：

- `settings-shell`：稳定 sidebar / main / titlebar safe area。
- `settings-section-meta`：设置导航和 section 由 metadata 驱动。
- `provider-list-detail`：左侧连接 / 服务商列表，右侧 detail。
- `connection-summary`：只展示用户可理解的连接状态。
- `credential-section`：API key / provider 凭据独立承接，不泄露 secret。
- `model-manager`：搜索、启用 / 禁用、默认模型、能力标签和高级编辑。
- `advanced-disclosure`：协议、endpoint path、headers、模型级覆盖等进入高级折叠。
- `diagnostics-panel`：连接测试、最近错误、脱敏导出和兼容详情集中到诊断。

### Lab / Hatch Authoring Workspace

桌宠实验室可以从两条调研线合并借鉴：

- 从 conversation workspace 借鉴：composer-like input、attachment tray、task status、artifact / preview。
- 从 settings workspace 借鉴：inspector form、provider credential section、advanced disclosure、diagnostics。

推荐结构：

- 左侧：阶段 / 页面导航。
- 顶部：当前任务摘要 + 主操作 toolbar。
- 中间：persona / slot asset / contact sheet preview，作为 canvas / artifact 区。
- 右侧或下方：inspector 表单。
- 状态区：阶段进度、slot coverage、needs-review、失败恢复。

反模式：

- 每个 section 都包成卡片。
- 第一屏是大标题、长说明和一个主按钮。
- provider、payload、run folder、task snapshot 等内部词进入主层。

## 后续提升路径

这份 navigation 调研不直接定义长期产品承诺。建议按以下顺序提升：

1. 在 `docs/development/2026-06-07-ui-modernization-and-lab-blueprint-roadmap.md` 中拆分波次和验收。
2. 稳定结论同步到 `docs/design/modern-desktop-tool-ui-design.md`、`docs/design/chat-window-ui-design.md`、`docs/design/control-console-ui-design.md`、`docs/design/hatch-generation-ui-design.md`。
3. 需要工程固化的范式进入 `docs/design/ui-governance.md` 和 `src/styles/ui-primitives.css` / playground showcase。
4. 真实 UI 改造前，先在 playground 里做对应 blueprint，避免 Agent 直接在业务页面中自由发挥。
