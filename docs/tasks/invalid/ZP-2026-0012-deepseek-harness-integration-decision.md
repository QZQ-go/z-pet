ID: ZP-2026-0012
Kind: decision
Priority: P1
Title: DeepSeek Harness 作为 z-pet 高级智能体后端的产品决策
Owner: qzq
Created: 2026-09-08
Updated: 2026-11-04
Scope: product, ai, host-integration
Source: user-request（DeepSeek Harness 承载 z-pet 可行性调查）
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/product/AI桌宠聊天产品说明.md, docs/product/AI桌宠个性产品说明.md, docs/architecture/ai/ai-gateway.done.md, docs/architecture/ai/ai-chat-runtime-events.done.md, docs/architecture/ai/ai-pet-action-intents.done.md

# DeepSeek Harness 作为 z-pet 高级智能体后端的产品决策

## 归档记录（2026-11-04）

- 归档原因：本任务的前提是“是否采用 DeepSeek Harness 承载 z-pet 智能体”这一待裁决选项；该取舍已由 [ADR 0001](../../KB/decisions/0001-own-companion-chat-framework.md)（2026-09-12）裁决为自有聊天框架，并经 [ZP-2026-0018](../done/ZP-2026-0018-companion-chat-foundation.md) 落地。此后本文件一直停留在 `proposed` 作为“未来可选外部后端 PoC”的提议，不再有独立待裁决事项，维护者于 2026-11-04 确认归档，不保留开放任务。
- 当前事实：z-pet 继续拥有会话、人格、上下文、凭据与 `PetActionIntent` 动作策略，执行层按 ADR 0001 后续确认复用底层 SDK / Pi 等实现；本文件中的 Harness 能力矩阵、迁移路径与 PoC 分期不作为当前实现依据。
- 保留价值：下文是 2026-09-08 对 Harness 插件内核、事件模型、persona preset、工具权限、SDK 协议与分发成熟度的调查快照，可作为“外部 Agent 后端如何与桌宠桥接”的历史证据与对照材料。
- 重启条件：出现明确的外部 Agent 后端协作需求时另建新任务（在 `Related` 关联本 ID），重新核对当时的 Harness 版本、安全声明与分发形态；本文件不原地重开，其结论也不代表当前 Harness 状态。
- 待裁决事项处理：下方“待裁决事项”五条随本次归档关闭，不再等待人类裁决。本节为归档记录，其下正文保持 2026-09-08 / 2026-09-12 原貌。

## 2026-09-12 路线更新

用户已确认自有桌宠聊天框架，见 [ADR 0001](../../KB/decisions/0001-own-companion-chat-framework.md) 与 [ZP-2026-0018](../done/ZP-2026-0018-companion-chat-foundation.md)。默认框架所有权不再待裁决；本任务留在 proposed，仅保留未来可选外部后端 PoC 的提议。下文为 2026-09-08 调查快照与当时建议，不再作为“优先接入 Harness / 冻结自有 Gateway 建设”的当前执行顺序。

## 决策摘要

本次调查的结论是：

> DeepSeek Harness 有能力承载 z-pet 的 AI 大脑，但截至本次调查版本，还不适合承载整个 z-pet 产品，也不适合立即成为 z-pet 的强制运行依赖。

建议采用两层判断：

- **Conditional Go**：验证“DeepSeek Harness 主机适配器 + 独立 z-pet 原生进程”的方案。
- **No-Go**：当前不全面迁移，不删除现有 AI Gateway，不把 z-pet 重写为 Harness Web / Electron UI 插件。

产品定位应保持为：**z-pet 是独立桌宠产品，DeepSeek Harness 是可替换的高级智能体后端。**

这里所说的“z-pet 作为 Harness 插件”，准确含义应是：

1. 一个运行在 Harness 主机侧的 z-pet adapter plugin；
2. 一个继续独立运行的 z-pet Tauri / DComp 原生进程；
3. 两者通过版本化、最小权限的本地桥接协议通信。

它不应被理解为把 z-pet 的透明窗口、渲染运行时和产品 UI 放进 Harness 的浏览器页面。

历史：本任务当时位于 `proposed`，调查已完成，但是否启动适配器 PoC、是否调整现有 AI 路线仍需人类裁决；该裁决后续由 ADR 0001 给出，本文件已归档。本文从未是 accepted ADR，也未改变现有产品和架构事实。

## 决策问题

z-pet 最初希望做好一个有生命感、动效扎实的桌宠产品，但 AI 聊天会持续带来以下通用 Agent 平台负担：

- 多模型供应商协议、认证和模型发现；
- 流式会话、消息持久化和错误恢复；
- 工具、Skills、沙箱、权限审批和运行环境；
- 长期记忆、任务调度和上下文管理；
- Agent Runtime 的版本演进与生态兼容。

DeepSeek Harness 提出“所有能力均为插件”的轻量架构，因此需要判断：

1. 它是否能承担上述通用 AI 能力；
2. 它是否能表达每只桌宠的人设，并把 Agent 状态转换为桌宠动作；
3. 它是否能承载 z-pet 的原生窗口、DComp 渲染和消费级产品体验；
4. 它当前是否稳定、安全、易分发到足以成为默认产品依赖；
5. z-pet 应全面迁移、可选集成，还是继续独立实现 AI 能力。

## 调查快照

- 调查日期：2026-09-08
- 官方仓库：[deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)
- 源码快照：[`c389f96bf3a9b6807cb71ed6bdad5849be0df6d8`](https://github.com/deepseek-ai/deepseek-harness/commit/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8)
- 快照提交时间：2026-09-08T00:46:19+08:00
- 调查时最新预发布：[dsh-v0.1.3-alpha.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.1.3-alpha.2)
- 项目阶段：官方标记为 Developer Preview，允许破坏性兼容变更
- 许可证：MIT

调查主要基于官方站点、官方仓库、源码内 README / guide / protocol，以及一份第三方插件开发者在官方 Discussions 中的实践反馈。Star、Fork 和宣传文本只作为生态热度参考，不作为稳定性证据。

## z-pet 当前基线

### 产品基线

当前稳定产品定义已经明确：

- AI 聊天服务于桌宠人格、生命感、情绪和动作，不是普通 LLM 客户端换皮；
- 桌宠人设属于 suite-scoped 非敏感配置；
- AI 只能建议动作，最终必须进入 `PetActionIntent`、dispatcher、scheduler、orchestrator 和 runtime 的受控链路；
- API key、provider 设置和本机权限不能随 `.zpet` 套组分享；
- OpenClaw 等外部 Agent Gateway 当前被定义为后续高级集成，而非第一阶段默认依赖。

相关事实源：

- [AI 桌宠聊天产品说明](../../product/AI桌宠聊天产品说明.md)
- [AI 桌宠个性产品说明](../../product/AI桌宠个性产品说明.md)
- [AI Gateway](../../architecture/ai/ai-gateway.done.md)
- [AI Chat Runtime Events](../../architecture/ai/ai-chat-runtime-events.done.md)
- [AI Pet Action Intents](../../architecture/ai/ai-pet-action-intents.done.md)

### 实现基线

当前仓库并不是从零开始接 AI。`src/ai/` 与 `src/chat/` 已有 119 个 tracked files、约 34,970 行代码，覆盖第一阶段的：

- provider registry 和多协议 adapter；
- provider / model 配置、模型发现和连接诊断；
- 凭据隔离；
- 流式聊天、会话历史、搜索、标题和附件；
- suite-scoped persona；
- 归一化聊天事件；
- emoji 情绪路由、结构化动作建议和 `PetActionIntent`；
- Tauri 原生请求与本机持久化边界。

因此，这个决策不是“是否从头实现 AI”，而是“是否逐步停止扩张并替换一套已经存在的 AI 应用层”。立即删除的迁移成本和回归面都很高。

### 原生运行时基线

z-pet 的独特资产仍在自身运行时：

- Tauri 透明、无边框、置顶窗口；
- WebView 与 DComp 双渲染路线；
- 桌宠 suite、素材、动作组和 authoring；
- scheduler、orchestrator、runtime 和动作回退；
- 桌面态与聊天态 Presence；
- 面向普通用户的控制台和产品设置。

这些能力不能被通用 Agent Harness 的网页 UI 或会话内核替代。

## DeepSeek Harness 能承载什么

### 插件内核与会话事件

Harness 建立在 Cordis service / event 模型上，模型、工具、Skills、会话、沙箱、存储、Loop、调度和 UI 都可以作为插件组合。Profile / Bundle 用于构造 Web、Headless、SDK、ACP 等不同运行形态。

它提供 durable `session/event` 和 live Agent events，可观察用户消息、assistant stream、tool call、tool result、turn end、status 和 error。这些事件足够转换为 z-pet 的本地聊天生命周期和动作意图，例如：

| Harness 信号 | z-pet 侧候选语义 |
| --- | --- |
| 用户消息进入新一轮 | 开始 `ai.presence.thinking` |
| assistant 首个 stream delta | 结束 thinking，进入回复态 |
| tool call / tool result | 进入或退出受控工作反馈 |
| Agent error | 本地错误反馈 |
| turn end | 回到稳定 idle / conversation state |
| `pet_express` 自定义工具调用 | 转换为 `PetActionIntent` |

来源：[Harness Architecture](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/%64ocs/architecture.md)。

### 模型供应商与协议

官方 `llm-pi-ai` 插件已经提供：

- 多供应商模型目录；
- OpenAI-compatible / self-hosted server 配置；
- OpenAI 和 Anthropic 风格协议；
- per-request settings 和 credentials；
- 部分供应商 OAuth / 登录；
- 模型 catalog 和 discovery。

这意味着 Harness 可以实质性接管 z-pet 最不希望继续扩张的 provider compatibility 工作。

来源：[LLM Pi AI Provider Adapter](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/packages/llm/llm-pi-ai/README.md)。

### 人设和 Agent 组合

官方 Persona Preset 支持为每个 Agent 配置 persona prefix / suffix，也可以用 `complete: true` 让指定 Persona 成为完整 system prompt。自定义 Agent Preset 还可以组合自己的 prompt、tools 和 skills。

因此，z-pet 可以把当前 suite persona 编译成 Harness Preset：

```text
.zpet / active PetSuite persona
  -> sanitize + context budget
  -> Harness companion preset
  -> session
```

需要保留的约束是：

- `.zpet` / active suite 仍是人格事实源；
- Harness 配置只是运行时投影，不反向成为套组事实；
- 套组切换后的身份隔离应通过新 session 或明确的 session boundary 完成；
- 外部导入的人设仍按 z-pet 当前 untrusted prompt 规则处理。

来源：[Persona Preset](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/packages/preset/persona/README.md)。

### 工具和环境

Harness 默认组合已经覆盖 filesystem、shell、web、skills、plans、goals、subagents 和 workflows。z-pet 不需要继续自建完整通用 Agent 工具体系。

但 z-pet 不应直接给桌宠会话开放默认 coding-agent 工具集。面向陪伴场景应建立专用 companion preset，只开放经过产品设计的最小工具；文件、命令、窗口控制和套组写入默认禁止。

## DeepSeek Harness 当前不能直接承载什么

### 原生桌宠窗口和 DComp

Harness 的 UI 插件系统是 React 客户端扩展机制。`shell.overlay`、rightbar、settings 等 slots 可以追加页面内容，root、conversation、sidebar 等 slots 可以替换客户端区域，但这些能力仍运行在 Harness Web / Electron 客户端页面中。

它不能直接创建或取代 z-pet 的：

- Tauri 透明置顶窗口；
- DComp 原生渲染宿主；
- 桌面命中、拖拽和 click-through；
- 独立桌宠进程的窗口生命周期。

因此，“做成浏览器 UI 插件”最多只能在 Harness 页面里画一只宠物，不能承载真正的桌面桌宠。

来源：[UI Slots](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/packages/client/ui-slots/README.md)、[Client Modules](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/packages/client/modules/README.md)。

### 消费级聊天产品体验

Harness 当前首先是开发者 / coding-agent host：默认需要工作区，默认 Agent 带有文件、Shell、Web 和开发工作流，Web UI 也是面向 Agent 工作台的三栏结构。

z-pet 的目标却是：

- 用户感觉在和“这一只桌宠”相处；
- 聊天打开时桌宠进入聊天舞台；
- provider、工具和权限复杂度不成为普通用户主心智；
- 桌宠动效和陪伴 Presence 是主要产品表面。

如果直接把 Harness Web UI 当成默认聊天窗口，结果更接近“coding agent 旁边有一只桌宠”，而不是“会聊天的桌宠”。自定义 companion preset 能消除一部分能力错位，但不能自动解决产品外壳和交互问题。

### 长期记忆和调度

Harness 可以接入第三方 MCP Memory，但官方指南中的长期记忆方案仍是默认关闭的第三方组件，Harness 负责连接，不负责统一下载、初始化、数据治理和产品支持。

调度能力目前也更接近 session-local reminder：只有会话打开且运行时存活时才活动，不等价于桌面应用需要的 OS 通知、常驻陪伴调度和跨会话生活节奏。

因此，“接入 Harness 后长期记忆和环境完全解决”目前不成立。准确说法是：Harness 提供了可插拔承载位置，但 z-pet 仍需定义用户可理解的数据边界、权限和生命周期。

来源：[MCP Memory Guide](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/%64ocs/user/guide/mcp-memory.md)。

### SDK 与外部 UI 集成

TypeScript SDK 可以用 stdio JSON-RPC 启动 runtime、创建 session、发送 prompt 并接收事件，适合 Headless PoC。但当前协议面仍然较窄：

- 没有稳定的公开版本协商；
- 缺少完善的 mid-turn cancel 和 session close；
- server-to-client approval request 尚不足以覆盖完整交互；
- TS SDK 需要另行解析并分发同版本 runtime；
- SDK 路线不会替 z-pet 提供完整聊天 UI、设置和产品生命周期。

这使 SDK 更适合自动化和原型，不适合在当前版本直接成为不可替换的消费级产品内核。

来源：[SDK Protocol](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/packages/sdk/protocol/README.md)、[SDK Client](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/packages/sdk/client/README.md)。

### 插件分发与版本耦合

外部插件可以通过 npm bundle 安装，也可以从 Git 安装；Git 安装需要 `prepare`，pnpm 10+ 还需要显式 `allowBuilds`，本质上允许安装阶段执行代码。Desktop 对 lifecycle scripts 有额外限制。

外部 UI 插件还需要复制当前仓库内未独立发布的 client bundler 配置。第三方开发者已经记录过 client package 版本错位、错误注入导致 Harness 整体启动失败、未声明 service 读取直接抛错等问题。该讨论是单个第三方案例，不能代表全部插件，但与 Developer Preview 阶段相符。

来源：[Plugin Publishing](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/%64ocs/user/develop/basic/publish.md)、[第三方插件实践反馈](https://github.com/deepseek-ai/deepseek-harness/discussions/3472)。

### 安全与生产成熟度

官方安全声明明确指出：

- 项目处于 experimental developer preview；
- 尚未进行安全审计；
- 不应视为 secure 或 production-ready；
- 可运行模型生成的代码和命令；
- 插件、网络、进程、凭据和文件访问都扩大了攻击面；
- sandbox 和 approval 不能被当作唯一安全边界。

最新 alpha 发布仍在修复长会话内存 / 卡顿、Web 重连、Windows Python SDK 崩溃和进程清理，并包含 Persona 配置的 breaking change。这些都说明核心方向成立，但产品基础设施仍在快速成形。

来源：[Safety](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/SAFETY.md)、[dsh-v0.1.3-alpha.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.1.3-alpha.2)。

## 能力矩阵

| 能力 | 当前判断 | 对 z-pet 的意义 |
| --- | --- | --- |
| 多供应商和模型配置 | 可以接管 | 可停止继续扩张大部分 provider compatibility 工作 |
| 会话、流式事件和工具调用 | 可以接管 | 能驱动聊天状态和动作意图 |
| Persona / Agent Preset | 可以，需适配 | `.zpet` persona 可投影为 per-session preset |
| Skills、工具、沙箱和环境 | 可以，需收权 | 应使用最小 companion preset，不开放默认 coding 工具集 |
| 长期记忆 | 部分可以 | 有 MCP 接口，但产品和数据治理仍需 z-pet 定义 |
| 常驻调度 | 部分可以 | 不能替代桌宠自身 scheduler 和 OS 生命周期 |
| 原生透明窗口 / DComp | 不能直接接管 | 必须保留独立 z-pet 原生进程 |
| 陪伴式聊天体验 | 不能直接接管 | 默认 UI 与消费级桌宠产品不匹配 |
| 桌面分发和升级 | 尚未成熟 | 当前不适合成为强制默认依赖 |
| 生产安全性 | 不满足 | 必须最小权限隔离并等待成熟度提升 |

综合主观评分：

- 技术承载能力：8 / 10
- 以 adapter 形态接入的战略匹配度：8 / 10
- 以 UI 插件全面替代 z-pet 的匹配度：4 / 10
- 当前作为强制生产基础的成熟度：3 / 10

## 集成形态比较

### A. z-pet 作为 Harness 浏览器 UI 插件

结论：**No-Go。**

优点：

- 最接近“所有功能在一个 Harness 页面内”；
- 可复用 Harness 现有会话和设置 UI。

问题：

- 无法承载透明置顶原生窗口和 DComp；
- 产品体验受 Harness coding UI 支配；
- 外部 client plugin 构建和版本耦合较重；
- 一旦替换 root / conversation 等 exclusive slot，就需要承担整个页面表面。

### B. Harness 主机插件 + 独立 z-pet 原生进程

结论：**Conditional Go，推荐 PoC。**

优点：

- Harness 负责 provider、会话、工具、环境和高级 Agent 能力；
- z-pet 保留 Tauri / DComp、动作运行时、套组和产品体验；
- Harness 事件可以稳定转换成现有 `PetActionIntent`；
- 两侧可以独立崩溃、升级和回退；
- 不要求重写 z-pet 的核心差异化资产。

问题：

- 需要双进程安装、发现、启动、退出和版本协调；
- 需要自定义本地 IPC；
- 如果直接使用 Harness Web UI 聊天，仍存在双应用和产品体验割裂；
- 必须明确谁拥有会话 UI、通知、审批和连接错误恢复。

### C. z-pet 通过 SDK 启动 Harness Sidecar

结论：**技术可行，但不能完全实现“停止维护聊天产品”。**

优点：

- 用户入口仍是 z-pet；
- 可以隐藏工作区和 Harness Web UI；
- 更容易保持桌宠聊天舞台体验。

问题：

- z-pet 仍需拥有聊天 UI、设置、审批、会话生命周期和 runtime 分发；
- SDK 当前功能与稳定性不足；
- 本质上只是把 provider / agent loop 换成 sidecar，没有完全卸下聊天产品负担。

### D. 用 Harness Electron Desktop 替换 z-pet 壳层

结论：**No-Go。**

这会放弃 Tauri / DComp 投资，让桌宠产品绑定到快速变化的 Electron、client package 和 Desktop 发布内部结构；收益不足以覆盖重写成本。

## 推荐目标架构

```text
DeepSeek Harness Host
  provider / credentials / session / tools / skills / memory MCP
                         |
                 z-pet adapter plugin
  event mapping / persona projection / pet_express tool / lifecycle
                         |
          versioned local IPC / named pipe / local socket
                         |
z-pet Tauri + DComp
  suite + persona source of truth
  PetActionIntent validation and dispatch
  scheduler / orchestrator / runtime
  transparent native windows and product UI
```

### Harness 侧职责

- provider、model 和 credential；
- session、stream 和 Agent loop；
- 通用 tools、skills、sandbox 和高级 memory plugin；
- 发出归一化会话状态；
- 注册受控 `pet_express` / `suggest_pet_action` 工具；
- 发现、启动或连接 z-pet，并处理断线重连。

### z-pet 侧职责

- `.zpet`、active suite 和 persona 的事实源；
- Tauri / DComp 原生窗口、桌宠渲染和交互；
- 桌宠 scheduler、orchestrator、runtime；
- `PetActionIntent` schema、allowlist、冷却、降级和权限；
- 陪伴式产品 UI、用户设置和本机应用生命周期；
- 对外部 Agent 来源做审计和可撤销授权。

### Adapter 职责

- 把 suite persona 编译为 Harness companion preset；
- 把 `agent/status`、`assistant-stream`、`session/event` 转成版本化 bridge events；
- 把 Harness tool call 转成现有 `PetActionIntent`；
- 维护 session id、suite id、turn id 和 reconnect cursor 的对应关系；
- 过滤重复、过期和跨 suite 的事件；
- 只传递业务语义，不传 provider raw payload、credential、本机路径或任意命令。

内部边界建议命名为 `CompanionAgentBridge`，而不是 `DeepSeekHarnessBridge`。DeepSeek Harness 只是第一个 adapter，未来 OpenClaw 或其他 runtime 可以复用同一协议。

## 建议的 PoC

### Phase 1：最小事件桥接，2 至 3 天

- Pin 精确 Harness commit / prerelease；
- 写最小 host plugin，订阅 status、assistant stream 和 durable session events；
- 通过本地 IPC 向 z-pet dev runtime 发送只读诊断事件；
- 验证 Harness 退出、z-pet 退出、重复启动和断线重连。

### Phase 2：Persona 与动作闭环，3 至 5 天

- 从 active `.zpet` persona 生成 companion preset；
- 注册 `pet_express` 工具；
- 将工具输入转换成 `PetActionIntent`；
- 验证 thinking、assistant reply、tool call、error 和 idle 映射；
- 验证 suite 切换必须建立新的身份 / session boundary。

### Phase 3：产品与运维验证，2 至 3 天

- Windows DComp 和 macOS 生命周期验证；
- 安装、更新、卸载、崩溃恢复和自动重连；
- credential、workspace、tool permission 和 memory data boundary 审计；
- 比较 Harness Web UI、z-pet 自有聊天 UI 和 SDK sidecar 三种用户体验成本。

PoC 不应先做 Harness UI 插件，也不应在验证前删除或重构现有 AI Gateway。

## 转向门槛

只有满足以下条件，才适合把 Harness 提升为推荐默认后端：

1. Windows DComp 和 macOS 均能一键安装、启动、退出、重连和升级。
2. 普通用户不需要手动安装 Node / pnpm、选择代码工作区或打开浏览器。
3. 连续 100 轮消息、至少 10 次工具调用、长文本流式回复均无重复或过期动作。
4. Harness / z-pet 任一侧重启后能够恢复或明确终止当前 turn，不产生幽灵动作。
5. suite 切换不会串用 persona、会话、memory 或动作事件。
6. credential 只由 Harness 持有；z-pet bridge 不接触 provider secret。
7. 所有桌宠动作都经过 `PetActionIntent` allowlist、冷却和 scheduler 裁决。
8. 插件至少跨连续 2 至 3 个 Harness 版本保持兼容，或适配层修改可控。
9. memory、tool、workspace 和 process 权限对普通用户可解释、可关闭、可清理。
10. Harness 安全状态改善，或者进程和工作区能以最小权限充分隔离。

在这些门槛通过前，Harness 不应成为安装 z-pet 的前置条件。

## 对现有 AI Gateway 的建议

如果本决策后续被接受，建议先调整投入方向，而不是立即删除代码：

1. 暂停继续扩张通用 provider、工具和 Agent 平台能力，只修复影响现有用户的缺陷。
2. 保留现有 AI Gateway 作为 standalone fallback 和对照基线。
3. 先建立 provider-neutral 的 `CompanionAgentBridge`。
4. DeepSeek Harness 作为第一个高级后端 adapter。
5. PoC 和发布门槛通过后，再逐步把 Harness 设为推荐高级模式。
6. 只有安装体验、稳定性和回退策略经过实际发布验证后，才评估废弃自有 provider 层。

这样可以立即减少继续造通用 Agent 平台的投入，同时避免把产品成败绑定到一个刚进入 alpha 的外部项目。

## 风险与回滚

### 主要风险

- Harness API / plugin contract 继续发生 breaking changes；
- 双进程分发和升级比预期复杂；
- 默认 coding-agent 工具带来过大本机权限；
- Harness UI 无法满足陪伴式聊天体验，最终仍需维护 z-pet 聊天 UI；
- memory plugin 产生新的隐私、迁移和数据清理责任；
- 外部 runtime 崩溃或升级造成桌宠表现卡死；
- 社区热度很高但项目历史过短，生态质量尚未形成可靠信号。

### 回滚条件

出现以下任一情况时，停止将 Harness 提升为默认依赖：

- 连续两个版本都需要大范围重写 adapter；
- 无法提供无需开发工具的桌面安装体验；
- Windows DComp 生命周期或进程清理长期不稳定；
- 权限边界无法限制到 companion 所需最小集合；
- 用户必须在两个复杂应用之间管理同一个聊天会话；
- SDK / plugin API 无法支持必要的取消、审批、恢复或版本协商。

回滚方式是继续使用当前 AI Gateway；由于 renderer、suite、persona 和 `PetActionIntent` 不直接依赖 Harness，回滚不应影响桌宠运行时。

## 备选方案

### 继续完全自研 AI 平台

优点是产品和发布体验完全可控；缺点是 provider、tools、memory、sandbox 和 Agent loop 会持续吞噬桌宠动效与产品投入。不建议继续扩张为完整 Agent 平台。

### 只支持最小 LLM Chat，不接 Agent Harness

可以维持最轻依赖和最好的一体化体验，但工具、长期记忆和复杂环境能力会长期受限。适合作为 standalone fallback，不适合作为唯一长期路线。

### 绑定 OpenClaw 或其他现有 Agent Gateway

总体拓扑与本建议相同，但仍需 adapter 和原生 sidecar 边界。建议先把 bridge 做成 runtime-neutral，再比较不同 Agent Host，而不是在 z-pet 内散落某个产品的专用 API。

## 待裁决事项

（2026-11-04 归档：以下五项已随归档关闭，处理说明见开头「归档记录」。）

1. 是否接受“z-pet 独立产品 + 可替换 Agent Backend”的长期方向。
2. 是否启动推荐的 Harness host adapter PoC。
3. PoC 期间是否冻结 AI Gateway 的通用能力扩张，只保留缺陷修复。
4. 第一轮 PoC 是接受 Harness Web UI 作为临时聊天表面，还是同步验证 z-pet 自有聊天 UI + SDK sidecar。
5. PoC 通过后，Harness 应作为可选高级模式、推荐默认模式，还是仅开发者集成。

如果人类接受长期方向，应新增 accepted ADR，明确 `CompanionAgentBridge`、默认 / fallback 策略和双方职责；如果只接受 PoC，则本任务进入 `ready` / `doing`，架构文档仍保持现状，待验证结果再回填。

## 主要外部来源

- [DeepSeek Harness 官方介绍](https://www.deepseek.com/harness/en/)
- [DeepSeek Harness GitHub 仓库](https://github.com/deepseek-ai/deepseek-harness)
- [Architecture](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/%64ocs/architecture.md)
- [Safety](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/SAFETY.md)
- [LLM Pi AI Provider Adapter](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/packages/llm/llm-pi-ai/README.md)
- [Persona Preset](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/packages/preset/persona/README.md)
- [UI Slots](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/packages/client/ui-slots/README.md)
- [Client Modules](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/packages/client/modules/README.md)
- [Plugin Publishing](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/%64ocs/user/develop/basic/publish.md)
- [SDK Protocol](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/packages/sdk/protocol/README.md)
- [SDK Client](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/packages/sdk/client/README.md)
- [MCP Memory Guide](https://github.com/deepseek-ai/deepseek-harness/blob/c389f96bf3a9b6807cb71ed6bdad5849be0df6d8/%64ocs/user/guide/mcp-memory.md)
- [dsh-v0.1.3-alpha.2 Release](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.1.3-alpha.2)
- [Field notes from shipping a third-party plugin](https://github.com/deepseek-ai/deepseek-harness/discussions/3472)
