# Cherry Studio 调查与 z-pet 演化判断

> 类型：navigation research report
> 调查日期：2026-05-25
> 适用范围：评估 `z-pet` 是否适合从桌宠优先应用演化为对标 Cherry Studio 的桌面 AI 聊天应用，并保留桌宠能力
> 状态：research

## 结论摘要

Cherry Studio 是一个成熟的桌面 AI 聊天工作台，而不是桌宠或多 agent coding 产品。它的主形态是 Electron 桌面壳 + React 工作台 + Redux/Dexie 本地状态 + AI SDK / 自研 aiCore + MCP / 知识库 / 文件 / 助手 / 话题 / provider 管理等大量应用层能力。

对 `z-pet` 来说，路线判断是：**产品方向兼容，代码形态不直接兼容；可以演化成“带桌宠功能的桌面 AI 聊天应用”，但不适合试图复刻 Cherry Studio 的代码架构或把桌宠 runtime 改造成通用 agent host。**

更具体地说：

1. `z-pet` 现有 Tauri + TypeScript + AI Gateway 已经能承接“桌宠 companion chat”的第一阶段。
2. 如果要对标 Cherry Studio，必须新增一个“AI 聊天工作台”主 surface，而不是继续把所有能力塞进当前 `pet-chat` 窗口。
3. 桌宠能力应成为工作台的差异化表现层：聊天 / 工具 / MCP / agent 状态通过受控事件驱动桌宠，而不是让外部工具直接操作 runtime。
4. MCP 市场可以做，但第一阶段应做“外部市场入口 + 手动 MCP server 配置 + 受控 pet.* 工具”这种轻量形态；不要一开始就实现 Cherry Studio 级别的 MCP runtime、DXT 包、内置 server、OAuth、日志、provider marketplace 和工具权限全套。
5. 若目标长期接近 Cherry Studio 的复杂度，`z-pet` 需要补数据层、组件化 UI、会话库、附件/文件、知识库、provider 管理和工具权限系统；这比“加一个聊天窗口”大很多。

一句话建议：**把 z-pet 调整为“桌宠增强的 AI Chat Client”，而不是“agent coding / 多 agent 协同平台”。先做主聊天工作台，再让桌宠成为状态、情绪和动作外设。**

## 调查来源

本次调查使用源码级只读分析和当前 `z-pet` 文档对照。

Cherry Studio 源码：

- 仓库：`https://github.com/CherryHQ/cherry-studio`
- 本地调查副本：`/tmp/cherry-studio-research`
- 调查 HEAD：`b1d63a3`
- HEAD 日期：2026-05-24
- `package.json` 版本：`1.9.6`

重点查看文件：

- `/tmp/cherry-studio-research/package.json`
- `/tmp/cherry-studio-research/electron.vite.config.ts`
- `/tmp/cherry-studio-research/README.md`
- `/tmp/cherry-studio-research/docs/en/guides/ai-core-architecture.md`
- `/tmp/cherry-studio-research/src/main/index.ts`
- `/tmp/cherry-studio-research/src/main/services/WindowService.ts`
- `/tmp/cherry-studio-research/src/renderer/src/store/index.ts`
- `/tmp/cherry-studio-research/src/renderer/src/databases/index.ts`
- `/tmp/cherry-studio-research/src/renderer/src/services/ApiService.ts`
- `/tmp/cherry-studio-research/src/renderer/src/services/ConversationService.ts`
- `/tmp/cherry-studio-research/src/renderer/src/services/MessagesService.ts`
- `/tmp/cherry-studio-research/src/main/services/MCPService.ts`
- `/tmp/cherry-studio-research/src/renderer/src/pages/settings/MCPSettings/`
- `/tmp/cherry-studio-research/src/main/services/KnowledgeService.ts`
- `/tmp/cherry-studio-research/src/main/services/agents/`

`z-pet` 对照资料：

- `docs/README.md`
- `docs/architecture/overview.md`
- `docs/architecture/host-shell-windowing.done.md`
- `docs/architecture/ai/ai-gateway.done.md`
- `docs/architecture/ai/ai-provider-integration.done.md`
- `docs/architecture/ai/ai-chat-runtime-events.done.md`
- `docs/architecture/ai/ai-pet-action-intents.done.md`
- `docs/product/AI桌宠聊天产品说明.md`

## Cherry Studio 是什么

Cherry Studio README 把它定义为支持多 LLM provider 的跨平台桌面客户端，覆盖 Windows、macOS 和 Linux。它的核心能力包括：

- 多 LLM provider：OpenAI、Gemini、Anthropic、本地 Ollama / LM Studio 等；
- AI assistants 与 conversations：预置助手、自定义助手、多模型同时对话；
- 文档和数据处理：文本、图片、Office、PDF、Mermaid、代码高亮；
- 实用工具：全局搜索、话题管理、翻译、Mini Program、MCP Server；
- 路线图中明确出现 MCP Marketplace、Memory、Document Preprocessing、Plugin System、ASR、移动端等。

因此它不是“一个 Agent coding 产品”。Cherry Studio 里确实有 agents、CherryClaw、Claude Agent SDK、channels、tasks 等 agent 化能力，但它的主用户心智仍是通用 AI 聊天 / 助手 / 工作台。agent 能力是后续增强层，不是唯一主线。

## 技术栈

Cherry Studio 当前是 pnpm workspace，但主体仍是一个 Electron 桌面应用。

关键技术栈：

| 层 | Cherry Studio |
| --- | --- |
| 桌面壳 | Electron `41.2.1`、electron-builder、electron-vite |
| 前端 | React `19.2`、React Router、React Redux、Ant Design、styled-components、Tailwind v4、lucide-react |
| 状态 | Redux Toolkit、redux-persist、跨窗口 StoreSyncService |
| 本地数据库 | Dexie / IndexedDB 保存普通聊天、文件、知识库笔记、翻译历史；Drizzle ORM + LibSQL/SQLite 保存 agents、sessions、tasks、channels、skills 等 agent 数据 |
| AI 调用 | Vercel AI SDK v6、自研 `@cherrystudio/ai-core`、provider extension、plugin/middleware、流式 chunk adapter |
| MCP | `@modelcontextprotocol/sdk`、stdio / SSE / streamableHTTP / inMemory transports、DXT 包导入、OAuth、server logs、tool/prompt/resource list |
| 知识库 | `@cherrystudio/embedjs`、LibSQL vector store、文件/URL/sitemap/note loader、embedding/rerank/preprocess provider |
| 外部服务 | WebDAV、S3、Nutstore、OCR、selection assistant、tray、global shortcuts、API server、OpenClaw service |
| 测试与质量 | Vitest 多 project、Playwright e2e、Biome、ESLint、oxlint、OpenAPI generation |

和 `z-pet` 的差异很明显：`z-pet` 是 Tauri v2 + Vite + 原生 TypeScript，依赖极少；Cherry Studio 是 Electron + React 组件化工作台，依赖面和功能面都大很多。

## Cherry Studio 架构拆解

### 1. 桌面壳与窗口

Cherry Studio 的主进程在 `src/main/index.ts` 启动，创建主窗口、托盘、菜单、快捷键、selection service、API server、OpenClaw service、agents scheduler、channels 等服务。

`WindowService` 创建主窗口：

- 主窗口是普通工作台窗口，不是透明置顶桌宠窗口；
- macOS 使用 hidden title bar / vibrancy，Windows/Linux 使用 frameless 或系统 titlebar；
- preload 暴露大量 `window.api` IPC；
- 还有 miniWindow、selectionToolbar、selectionAction、traceWindow 等多入口。

这说明 Cherry Studio 的桌面形态是“主工作台 + 工具窗”，而 `z-pet` 当前是“透明置顶主桌宠 + 控制台 / 聊天辅助窗”。如果 `z-pet` 要转向 Cherry Studio 类产品，应新增一个普通主工作台窗口，而不是把透明桌宠窗口继续当主应用入口。

### 2. 前端信息架构

Cherry Studio renderer 目录下的核心页面包括：

- `home`：聊天主界面；
- `settings`：provider、assistant、MCP、memory、tool、display、channels 等设置；
- `knowledge`：知识库；
- `agents`：agent 管理；
- `files`、`history`、`notes`、`translate`、`minapps`、`openclaw`、`paintings` 等。

`home` 页由 `HomePage -> Chat -> Messages + Inputbar + Tabs/Navbar` 组成。用户围绕 assistant 与 topic 工作：

```text
Assistant
  -> Topics
    -> Messages
      -> MessageBlocks
```

这套结构比 `z-pet` 当前 `pet-chat` 的 companion chat 更接近真正聊天工作台：它有助手列表、话题列表、消息搜索、模型切换、附件、知识库输入、多模型 mention、快捷命令、消息块、工具块、引用块、翻译块、图片块等。

### 3. 状态与持久化

Cherry Studio 同时使用三类状态持久化：

1. `redux-persist + localStorage`：保存 assistants、settings、llm、mcp、knowledge 等配置切片；`runtime`、`messages`、`messageBlocks`、`tabs`、`toolPermissions` 被 blacklist。
2. Dexie / IndexedDB：`CherryStudio` 数据库保存 files、topics、settings、knowledge_notes、translate_history、quick_phrases、message_blocks 等。
3. Drizzle + LibSQL/SQLite：agent service 使用真正关系型 schema，保存 agents、sessions、session_messages、skills、scheduled_tasks、channels 等。

这和 `z-pet` 当前轻量 `pet-chat-history-store` 差距很大。`z-pet` 已经有 session/message/parentId/currentMessageId 结构，适合 companion chat；但如果要对标 Cherry Studio，需要尽早做“稳定会话库”，否则后续附件、搜索、导出、分支、多模型、工具块都会很痛。

### 4. AI Core 与 provider 系统

Cherry Studio AI 调用路径在官方架构文档中描述为：

```text
UI
  -> renderer services / ApiService
  -> renderer aiCore / AiProvider
  -> packages/aiCore / RuntimeExecutor
  -> Vercel AI SDK
  -> LLM Provider API
```

关键点：

- `ApiService.transformMessagesAndFetch` 先调用 `ConversationService.prepareMessagesForModel` 过滤 UI messages，再注入 prompt variables、知识库检索 prompt、MCP tools、web search、middleware config；
- `AiProvider` 负责 provider 配置转换、特殊 provider 兼容、image/text 路由；
- `packages/aiCore` 有 `RuntimeExecutor`、provider extension system、`PluginManager` / `PluginEngine`、内置 toolUse / webSearch / reasoning 等 plugin；
- provider 不是简单 switch，而是 extension + plugin + middleware 体系。

`z-pet` 的 AI Gateway 与这个方向在理念上兼容：同样坚持 provider 私有协议只在 gateway 内部、下游只看应用级事件。但 `z-pet` 当前是“足够小的聊天 gateway”，Cherry Studio 是“完整聊天工作台 AI runtime”。短期无需照搬 Cherry 的 aiCore，但可以借鉴：

- provider id 与请求格式分离；
- 能力判断集中在 route/model metadata；
- tools / web search / knowledge / reasoning 都作为 middleware 或插件式能力注入；
- 流式输出先转应用级 chunk，再进 UI。

### 5. MCP 能力与 MCP 市场

你记得 Cherry Studio 有 MCP 市场，这个记忆基本正确，但源码里它不是一个内置可安装的完整 app store，而是几层能力叠加：

1. **MCP runtime**：`MCPService` 是主进程里的 MCP client 管理器，支持 stdio、SSE、streamableHTTP 和 inMemory transport。
2. **内置 MCP servers**：`builtinMCPServers` 包括 memory、sequential thinking、fetch、filesystem、browser、python、brave search、flomo、Nowledge、Dify、Didi MCP、mcp-auto-install 等。
3. **MCP server 管理 UI**：`MCPSettings` 有 servers、built-in servers、marketplaces、providers 几个入口。
4. **Marketplace 外链列表**：`McpMarketList` 列出 MCP World、BigModel MCP Market、ModelScope、mcp.higress.ai、mcp.so、Smithery、Glama、PulseMCP、Composio、官方 servers、awesome-mcp-servers 等。
5. **Provider 集成**：`MCPSettings/providers/` 下有 302AI、百炼、蓝耘、MCPRouter、ModelScope、TokenFlux 等服务商入口。
6. **DXT 导入**：支持从 `.dxt` 包上传，解析 manifest、解压、应用 platform overrides、变量替换、命令/参数路径校验。
7. **工具 / Prompt / Resource 管理**：UI 可以 list tools、list prompts、list resources、查看 server logs、版本、连接状态。
8. **信任与安全**：protocol install 的 server 需要 trust；filesystem server 默认把 write/edit/delete 放入 `disabledAutoApproveTools`；MCPService 会脱敏日志中的 authorization/apiKey/token。

所以 Cherry Studio 的 MCP 市场能力不是“点一个市场链接”就完事，它背后有 MCP runtime、安装格式、服务商、信任、日志和工具调用链路。

对 `z-pet` 的启发是：第一阶段可以只做“市场入口 + 手动配置 + 少量内置安全 server / pet server”，但只要要让模型真实调用 MCP，就必须有完整的工具权限和执行审计。桌宠 UI 会降低用户警觉，这一点比 Cherry Studio 更敏感。

### 6. 知识库与文件

Cherry Studio 的知识库在主进程 `KnowledgeService` 中实现，支持文件、目录、URL、sitemap、notes 等来源。它使用 EmbedJS + LibSQL 存储向量数据，并实现了任务队列和 workload 控制，例如最大工作负载、最大处理项目数、pending delete、启动清理等。

聊天发送前，`ApiService` 会调用 `injectUserMessageWithKnowledgeSearchPrompt`，把知识库检索结果注入模型上下文，并在消息块里形成 citation / knowledge references。

`z-pet` 当前没有类似知识库底座。若对标 Cherry Studio，知识库属于第二阶段之后的大块能力，不应该和“转向聊天应用”的第一阶段绑死。

### 7. Agents、CherryClaw 与 OpenClaw

Cherry Studio 现在已经不只是普通聊天客户端。`src/main/services/agents` 使用 Drizzle + LibSQL 保存：

- agents；
- sessions；
- session_messages；
- skills；
- scheduled_tasks / task_run_logs；
- channels / channel_task_subscriptions。

CherryClaw 是基于 Claude Agent SDK 的 autonomous agent 类型，包含自定义人格、任务调度器、IM channels、内部 MCP server、skills 和 memory 工具。OpenClawService 则负责安装/启动/同步本地 OpenClaw Gateway，并把 provider config 同步给 OpenClaw。

这部分说明 Cherry Studio 正在往 agent platform 延伸。但它不是一开始就从多 agent coding 切入，而是建立在聊天工作台、provider、消息、工具、文件、知识库之后。

对 `z-pet` 来说，这反而支持你的新判断：**先做桌面 AI 聊天应用是更稳的，agent / MCP / coding 协同都应作为后续高级层。**

## 和 z-pet 的兼容性判断

### 兼容的部分

`z-pet` 已有的架构和 Cherry Studio 的核心方向存在明显兼容点：

- 都是桌面应用，且都采用 Web 前端 + 原生壳；
- `z-pet` 已有多窗口入口：主桌宠、控制台、AI 聊天、图库预览；
- `z-pet` 已有 AI Gateway、provider registry、provider/model/baseURL/apiFormat、连接测试、凭据边界；
- `z-pet` 已有聊天事件、聊天历史、suite-scoped persona；
- `z-pet` 已有 `PetActionIntent -> Dispatcher -> Scheduler / Orchestrator -> Runtime` 的受控动作链路；
- `z-pet` 文档已经明确 MCP/OpenClaw 只能作为 adapter 进入动作意图，不应成为 runtime 内部协议。

这些都说明产品方向上兼容：`z-pet` 可以从“桌宠会聊天”演化到“聊天工作台带一个有生命感的桌宠”。

### 不兼容或有代价的部分

真正不兼容的是工程形态和产品重心：

- Cherry Studio 是 Electron + React/Redux 工作台；`z-pet` 是 Tauri + 原生 TS。不能直接复用 Cherry Studio UI 组件、Redux store、Dexie schema 或 main process service。
- Cherry Studio 主窗口是普通工作台；`z-pet` 主窗口是透明置顶桌宠。若产品转向聊天应用，需要重新定义默认启动窗口和窗口层级。
- Cherry Studio 的聊天是 assistant/topic/message block 模型；`z-pet` 当前聊天还是 companion chat 历史快照。
- Cherry Studio 的 provider key 多数保存在 renderer Redux 持久化状态中，另有部分 OAuth token 用文件权限或 Electron safeStorage；`z-pet` 当前更强调 AI credential boundary。这个边界应该保留，不要为了模仿 Cherry Studio 退回到 UI store 存 key。
- Cherry Studio MCP 是主进程 Node 生态天然适配 stdio/npx/uvx；`z-pet` Tauri/Rust 要做 MCP runtime 时，需要决定是 Rust MCP client、Node sidecar，还是只做外部 MCP adapter。
- Cherry Studio 功能面很宽，复制它会显著增加依赖、权限、安全审计和维护成本。

因此结论不是“完全兼容”或“完全不兼容”，而是：**产品兼容，源码/架构不可直接平移；需要在 z-pet 现有边界上增量演化。**

## z-pet 是否可能演化为带桌宠功能的桌面 AI 聊天应用

可以，而且这是比“强绑定 agent coding / 多 agent 协同”更自然的方向。

推荐的目标形态：

```text
AI Chat Workspace Window
  - assistants / personas
  - topics / sessions
  - messages / blocks
  - provider / model / tool settings
  - files / knowledge / MCP later

Pet Overlay Window
  - idle / thinking / error / success / tool-running / waiting-approval
  - emotion / action expression
  - suite asset authoring
  - desktop companion presence

AI Gateway / Tool Gateway
  - provider route
  - stream normalization
  - tool / MCP / agent events
  - PetActionIntent adapter

Pet Runtime
  - only consumes controlled intents
  - no provider raw payload
  - no arbitrary local tool execution
```

关键是主次关系要变：

- 以前：桌宠是主产品，聊天是辅助窗口；
- 新方向：AI 聊天工作台是主产品，桌宠是常驻桌面 companion / 状态外设 / 情绪表达层。

这不是推倒重来。`z-pet` 的桌宠 runtime、素材套组、动作编辑、persona、AI Gateway 都可以保留，只是需要新增一个更正式的聊天工作台表面。

## 推荐演化路线

### Phase 0：产品定位收口

目标：先从文档层明确新方向，避免代码边界混乱。

建议：

- 在 product 文档中区分 `Companion Chat` 与 `AI Chat Workspace`；
- 保留“AI 能力服务桌宠生命感”的特色，但承认工作台会承接普通 AI 聊天能力；
- 明确 agent coding / 多 agent 协同不是第一阶段核心卖点；
- 明确桌宠 runtime 仍只消费受控事件。

验收：

- 后续开发者知道应该新增工作台 surface，而不是继续堆当前 `pet-chat`。

### Phase 1：新增 AI 工作台窗口

目标：形成 Cherry Studio 类产品的主入口，但范围先小。

建议：

- 新增 `view=workspace` 或 `view=chat-workspace`；
- 普通装饰窗口，作为应用默认主界面候选；
- 支持 assistant / topic / message 基础三层；
- 复用现有 AI Gateway 和 provider settings；
- 桌宠主窗口变成可开关 overlay。

不要第一版就做 MCP、知识库、插件市场。

### Phase 2：会话库和消息块

目标：补 Cherry Studio 类应用真正需要的数据底座。

建议：

- 把 `pet-chat-history-store` 演化为 app-scoped chat database；
- 引入 `MessageBlock` 概念：main_text、thinking、tool、file、image、citation、error；
- 支持消息搜索、导出、会话归档、分支或重试；
- 保持 provider 原始 payload 和凭据不入库。

这一步比 UI 更关键。没有它，后续附件、工具和知识库都会反复返工。

### Phase 3：Provider / model 管理升级

目标：从“能聊天”走向“聊天客户端”。

建议：

- 复用现有 `AI Gateway` 的 provider/model/apiFormat route；
- 补 provider 列表、模型发现、模型能力、默认模型、连接诊断；
- 保留 `z-pet` 的凭据隔离，不模仿 Cherry Studio 把 API key 直接放 Redux persist；
- 将 suite-scoped persona 与 app-scoped provider 设置继续分离。

### Phase 4：附件、文件与知识库

目标：逐步接近 Cherry Studio 的文档能力。

建议顺序：

1. 先做聊天附件：图片、文本、PDF / Office 的只读提取；
2. 再做文件消息块和本机文件存储；
3. 最后做知识库 / RAG，必要时引入 SQLite / vector store / embedding queue。

知识库是大系统，不应抢在会话库之前。

### Phase 5：MCP 市场与工具生态

目标：做 `z-pet` 特色的低风险 MCP 能力。

建议第一版只包含：

- MCP 市场外链列表；
- 手动配置 MCP server；
- server health / tools list；
- 工具调用权限弹窗；
- 一个内置 `zpet` 或 `pet` MCP server，只暴露低风险能力：`pet.message.show`、`pet.action.suggest`、`pet.emotion.set`、`pet.status.set`。

不要第一版就实现：

- 任意 shell / filesystem 能力；
- DXT 完整安装；
- OAuth；
- 自动安装依赖；
- MCP provider 商店深集成；
- 外部 agent 绕过 `PetActionIntent` 直接操作 runtime。

### Phase 6：Agent / OpenClaw / CherryClaw 类能力

目标：在聊天工作台稳定后再加高级 agent 层。

建议：

- OpenClaw 继续作为高级可选集成；
- agent run lifecycle 映射成桌宠状态：thinking、tool-running、waiting-approval、failed、completed；
- 若要做本机 agent，需要先有权限、日志、任务、session DB 和安全策略；
- 多 agent 协同不作为主卖点，只作为高级用户能力。

## 产品取舍建议

如果现在改方向，我建议这样定义产品：

**主定位**：一个有桌宠陪伴感的桌面 AI 聊天应用。

**不是**：通用 agent coding IDE、完整多 agent 协作平台、MCP host 大而全替代品。

**差异化**：Cherry Studio 解决“AI 工作台功能丰富”；`z-pet` 应解决“AI 工作台不冰冷，有一个能表达状态和情绪的桌面 companion”。

这意味着优先级应是：

1. 聊天工作台基本盘：会话、助手、模型、消息体验；
2. 桌宠状态表达：thinking、错误、完成、工具执行、需要确认；
3. persona 与套组联动：不同桌宠就是不同 assistant/persona；
4. 工具/MCP：先低风险、可审计、可关闭；
5. 知识库和 agent：稳定后再做。

## 关键风险

- **复杂度风险**：Cherry Studio 是多年级别的工作台复杂度，复制功能列表会拖垮当前轻量项目。
- **UI 技术栈风险**：原生 TypeScript 可继续做，但大型工作台会越来越需要组件化和状态管理；应尽早评估是否局部引入框架。
- **安全风险**：桌宠 UI 会让工具权限看起来更可爱，但实际风险不变；所有工具调用必须有权限、日志、脱敏和撤销。
- **凭据风险**：应坚持 `z-pet` 现有 credential boundary，不把 key 混进套组、聊天历史或普通 UI store。
- **窗口心智风险**：需要重新定义默认主窗口。普通用户打开应用应先看到聊天工作台还是桌宠？这会影响全产品信息架构。
- **MCP 运行时风险**：Tauri app 要跑 stdio/npx/uvx 类 MCP，比 Electron/Node 路线多一层技术选择。

## 近期行动建议

如果要继续这个方向，建议先做三件事：

1. 新增一份 product / development 草案，定义 `AI Chat Workspace` 的第一版范围，不急着改 runtime。
2. 设计会话库 schema：assistant、topic/session、message、message block、attachment、provider metadata 的边界。
3. 做一个最小工作台窗口原型：左侧 assistant/topic，中间消息，底部输入，右侧模型/连接状态；桌宠只响应 `chat-started`、`chat-completed`、`chat-failed` 三类状态。

等这三件事成立，再讨论 MCP 市场和知识库会稳很多。

## 参考链接

- Cherry Studio GitHub: https://github.com/CherryHQ/cherry-studio
- Cherry Studio Docs: https://docs.cherry-ai.com/docs/en-us
- Cherry Studio README: https://github.com/CherryHQ/cherry-studio/blob/main/README.md
- Cherry Studio AI core architecture: https://github.com/CherryHQ/cherry-studio/blob/main/docs/en/guides/ai-core-architecture.md
- Model Context Protocol SDK: https://github.com/modelcontextprotocol/typescript-sdk
- MCP official servers: https://github.com/modelcontextprotocol/servers
