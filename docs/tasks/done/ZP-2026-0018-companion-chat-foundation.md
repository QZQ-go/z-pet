ID: ZP-2026-0018
Kind: feature
Priority: P1
Title: 自有桌宠聊天框架：现状基线与分阶段建设
Owner: qzq
Created: 2026-09-12
Updated: 2026-10-25
Scope: product, ai, chat, runtime
Source: user-request（综合 DeepSeek / Pi Harness 调研，自行构建桌宠聊天框架）
Related: ZP-2026-0012, ZP-2026-0015, ZP-2026-0017, ZP-2026-0129

# 自有桌宠聊天框架：现状基线与分阶段建设

## 当前交接摘要（2026-10-25）

- 本任务的自有轮次边界、suite 身份、persona / Skill 快照和上下文预算已落地；按已有专项证据完成收尾。当前调用链与所有权见[聊天框架架构](../../architecture/ai/companion-chat-framework.done.md)。
- 原 F1 剩余项是 native genai 的桌面取消验收。该执行器已由 [ZP-2026-0129](ZP-2026-0129-ai-upstream-runtime-convergence.md) 退役，当前 `streaming/mod.rs` 仅调用 Pi，不支持的路线显式失败；旧验收项因实现退役而失效，不记作 genai 实机验收通过。
- 当前执行层的取消、套组切换与迟到事件证据沿用 [0022](ZP-2026-0022-pi-integration-readiness.md) / [0024](ZP-2026-0024-pi-pet-feedback-lifecycle-experiment.md)；0129 补齐 macOS / Windows 随包运行时、WebView 和真实 provider 回执。上下文后续细化由 [0149.1](ZP-2026-0149.1-context-budget-and-host-prompt-trimming.md) 承接。
- 文件 / 笔记助理、动作能力与聊天稳定性分别由 0030、0109.x、0118.x 专项承接；持续托付、后台调度及未来记忆方案由独立产品任务定义，不属于本次框架验收范围。
- 本轮是代码与既有验收记录的文档复核，没有新增 provider 请求或桌面实测，也不构成发行批准。以下历史章节保留原阶段结论，其旧执行器和验收等待不得作为当前开工指令。

## 历史交接（2026-10-08）

- 2026-09-27 新增切片：接入 OpenCode Zen 多协议网关补齐真实 provider 回归。genai transport 新增 `openai-compatible + gemini-generate-content` 单模型覆盖路线（对齐既有 Anthropic 覆盖模式），Rust live 测试新增 `live_anthropic_messages_chat` / `live_gemini_generate_content_chat`；四条格式（Chat Completions / Responses / Anthropic Messages / Gemini GenerateContent）在 `https://opencode.ai/zen/v1` 真实端点的流式 + 非流式回归全部通过，首字 1.5-3.1s。本机 dev 应用已种入 OpenCode Zen 连接（gpt-6-luna + claude-haiku-4-5[anthropic] + gemini-3-flash[gemini]）；桌面窗口关闭与套组切换的实机取消验收仍待执行。
- 已完成：native 增量与取消、会话 suite 身份、基础上下文预算和 persona 快照已有实现；当前调用链与边界以[聊天框架架构](../../architecture/ai/companion-chat-framework.done.md)为准。
- 持久化当前事实（2026-10-07）：[0055](ZP-2026-0055-chat-development-history-reset.md) 已关闭旧历史导入；桌面 SQLite、browser-only history 与演示内存的边界见[聊天持久化架构](../../architecture/ai/chat-persistence-boundary.done.md)。以下 2026-09-12 表格中的旧 localStorage 导入只描述当时实现，已被替代。
- 对标：Agent 产品与架构优先参考 OpenBitFun、OpenClaw、OpenCode，具体分工见 [ADR 0006](../../KB/decisions/0006-agent-product-benchmark-baseline.md)；Cherry Studio / Open WebUI 只保留为局部聊天密度和设置 IA 参考。
- 分工：Pi 集成由 [ZP-2026-0022](ZP-2026-0022-pi-integration-readiness.md) 跟踪；文件 / 笔记助理 v1 已实现并通过维护者人工审阅，见 [ZP-2026-0030](ZP-2026-0030-companion-assistant-v1.md)。不能再把 F4 整体理解成“尚未开始”。
- 证据边界：Pi 的真实桌面、进程回收、窗口 / 宿主取消和套组切换证据以 [ZP-2026-0022](ZP-2026-0022-pi-integration-readiness.md) 与 [ZP-2026-0024](ZP-2026-0024-pi-pet-feedback-lifecycle-experiment.md) 为准；OpenCode Zen 四协议真网回归只证明 genai transport 的协议层流式 / 非流式可用，不替代 native genai 桌面窗口关闭、套组切换和真实网络停止验收。
- 剩余：native genai 桌面窗口关闭 / 套组切换 / 真实网络请求的实机取消验收；本轮已完成上下文摘要与统一预算。持续托付、后台调度和定时任务仍属于产品后续范围，未因完全开放权限自动接入。已有专项验收优先查关联任务，避免重复要求用户确认。
- 范围裁决（2026-10-08）：维护者决定砍掉自动长期记忆，不再作为本任务的后续切片，也不再规划独立任务；persona 作者手写的 `memorySummary` 与角色知识 Skill 召回不受影响。
- 取舍裁决（2026-10-08）：Agent 能力优先复用成熟执行组件，参考 OpenBitFun / OpenCode 的边界；会话、人格、上下文、权限、取消和桌宠表现仍由 z-pet 拥有，桌宠体验优先于复刻完整 Agent 产品。
- 对标落地（2026-10-08）：参考 [OpenBitFun ContextCompressor](https://github.com/GCWing/OpenBitFun/blob/fcad01528f770e657aba2a3ba686da53d3c19c73/src/crates/assembly/core/src/agentic/session/compression/compressor.rs#L82-L225)，采用“保留 system / 当前轮与最近尾部，旧历史只做有界摘要”的轻量策略；不引入 Pi 的独立 compaction 数据模型，也不把摘要写成自动长期记忆。
- 以下保留 9 月 12 日基线和后续阶段记录；其中“本次”“尚未实现”有时间边界，不能替代本摘要与当前架构。

## 方向和阅读入口

用户已确认：z-pet 自己实现桌宠聊天框架。框架拥有会话、轮次、上下文组织、人格消费、行为反馈和产品策略；底层模型 SDK 或 Agent loop 优先复用成熟执行组件。参考 OpenBitFun / OpenCode 的成熟边界，但不复刻完整 Agent 产品；桌宠体验优先，自动长期记忆不做。DeepSeek Harness / Pi 的完整产品不作为默认依赖，也不将接入两个 adapter 设为主线的验收前提。

- 决策：[0001 自有桌宠聊天框架](../../KB/decisions/0001-own-companion-chat-framework.md)。初始授权只确认框架所有权；后续 Pi 采用方向见该 ADR 的补充，2026-09-15 已确认的助理工作方针见 [ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md)。
- 技术边界与当前接线：[聊天框架架构](../../architecture/ai/companion-chat-framework.done.md)。
- 产品基线：[AI 桌宠聊天](../../product/AI桌宠聊天产品说明.md)、[AI 桌宠个性](../../product/AI桌宠个性产品说明.md)。

2026-09-15：[桌宠助理产品定义](../../product/桌宠助理产品说明.md) 已确认自动自有空间、空间外访问、需审批 / 完全开放和任务范围授权；不要求用户先选项目目录。此轮只记录方针，未开始新的工作能力实现。以下 2026-09-12 的基线与历史判断保留其时间边界，不能替代当前架构与新产品决定。

本次以 2026-09-12 当前分支代码和本机自动测试为实现证据；以下外部结论是对已有调查材料的归纳，未重新验证上游最新版本，也未运行外部 Harness。

## 历史基线：已有能力与实际缺口（2026-09-12）

| 领域 | 当前代码事实 | 建设含义 / 缺口 |
| --- | --- | --- |
| 聊天入口 | `src/chat/pet-chat-bootstrap.ts` 装配 responder、store、标题任务、companion stage；`src/chat/pet-chat-app.ts` 组合 UI 和控制器 | 可以渐进接入内核，保留现有聊天表面 |
| 模型与连接 | `src/ai/ai-model-routing.ts`、`ai-gateway-service.ts`、AI settings 已有 route、模型能力、连接测试和凭据引用 | 优先复用已有 provider 层；支持取决于 route 与模型 metadata，不能凭模型名声称支持图片 / 工具 |
| 原生 transport | `src/ai/ai-tauri-text-chat-runner.ts` 通过 Tauri Channel 接收 native 增量；Rust genai transport 已覆盖四条协议并消费取消信号 | 协议层真网回归已完成；native genai 桌面窗口关闭、套组切换和真实网络停止仍需实机验收，不能用 Pi 证据替代 |
| 轮次事件 | 已有 `AiChatEvent`、`CompanionAgentBridge`、reply controller、请求 registry 和 AbortController | 请求内身份过滤、终态、WebView / native 取消已接线；跨重启恢复和持久化 run 仍不属于本任务 |
| 会话存储 | `src/chat/conversation-store.ts` typed API、桌面 SQLite、browser-only history、消息分支、搜索、附件和标题 metadata 已有；旧历史导入由 [ZP-2026-0055](ZP-2026-0055-chat-development-history-reset.md) 关闭 | 无需重新选数据库；通用 run / tool-call / tool-result 仍由各自助理执行记录拥有，不扩进聊天消息 schema |
| 套组身份 | `ConversationSession.suiteId` 已贯穿 UI session 的创建、持久化、恢复和切换失效；当前轮次绑定 suite identity | 套组切换和旧 / 新会话隔离已有自动回归；native genai 的桌面实机切换验收仍待补充，旧历史不自动迁移归属 |
| 人格与上下文 | `pet-ai-persona.ts` 清洗 persona 并编译提示词；responder 在发送边界固定 persona / 角色知识 / Agent Skill 快照；消息投影已有 40 条 / 24,000 字符边界；本轮已补 system、历史、附件和临时摘要的统一预算 | 作者 `memorySummary` 与角色知识 Skill 保留，自动长期记忆不做 |
| 图片 | 用户图片 metadata / 文件、native vision route 与本轮图片投影已实现；旧轮只投影文本 | 桌面重启后图片解码仍由 ZP-2026-0015 等待验收；本次 mock runner 测试不能替代 native 验收 |
| 陪伴表现 | lifecycle thinking、本地 presence router、聊天舞台 / main fallback、emoji -> `PetActionIntent` 已有 | 保留 dispatcher、trigger binding、scheduler / orchestrator / runtime 的受控通路 |
| 结构化动作 | `suggest_pet_action` 受 allowlist、trigger binding 和 Runtime 裁决；Pi debug 路线已有独立验收，通用 provider-native tool policy 默认关闭 | 动态动作目录与动作注册由 [ZP-2026-0109.3](ZP-2026-0109.3-action-capability-and-trigger-registry.md) 等专项维护；本任务不扩大动作能力 |
| 标题与诊断 | 后台条件标题写入、failure diagnostics、action suggestion 摘要已实现 | 不要把旧标题 / SQLite 调查里的“尚未实现”当成今天的待办；通用工具日志仍需单独定义 |
| 凭据与工具 | 凭据边界是本机文件，legacy keychain 为兼容路径；文件 / 终端 / 搜索与 Skill 已由独立助理工作架构接入 | 保留密钥、suite / history 与工作记录分离；持续托付和后台调度不因复用 Agent 执行器自动获得 |

关键代码导航见架构文档；事实冲突以代码为准。尤其不能用接口名 `streamTurn` 推断 native 实时流式，也不能用数据库里有 `suiteId` 推断身份隔离已贯通。

## 调研资料如何影响今天的选择

| 资料与时间 | 可沿用的结论 | 本次取舍 |
| --- | --- | --- |
| [DeepSeek Harness 决策调查](../proposed/ZP-2026-0012-deepseek-harness-integration-decision.md)，2026-09-08，commit `c389f96bf3a9b6807cb71ed6bdad5849be0df6d8` | 调查区分 host 插件、SDK sidecar、网页 UI、原生壳层，指出双进程分发与身份映射成本 | 保留事件适配思想；原“优先 Harness host PoC”建议不作为当前默认建设顺序。今后有明确外部协作需求时重新评估 |
| [聊天与工作型 Agent 轻量架构调查](../../material/reports/ai-chat-agent-lightweight-architecture-research-2026-09.md)，2026-09-09 | Pi 要区分完整 coding-agent、agent-core、pi-ai；工具执行可复用，工具策略仍由产品拥有 | Pi 底层包属于候选组件；调查未固定本机验证的 Pi commit，正式引入前重新核对包名、版本、许可证和运行环境 |
| 同一轻量调查里的 AI SDK / OpenRouter / Cloudflare / LiteLLM | 统一 provider transport 能减少协议代码，但不会自动实现会话策略和工具权限 | 现有 AI SDK 继续复用；云 relay、账号和计费体系不作为这轮建设前置 |
| 同一轻量调查里的 MCP | 标准化工具发现与调用，并不代替宿主的信任和授权 | 后续通过自有 Tool Broker 接入；协议选择不能替代工作区约束和取消机制 |
| [Cherry Studio 调查](../../navigation/2026-05-25-cherry-studio-research.md)，2026-05-25 | 工作台、消息域、provider、工具和桌宠表现应分层 | 只保留局部 UI / 设置 IA 的职责拆分参考；“先新增通用聊天工作台”是历史建议，也不构成当前 Agent 架构对标 |
| [聊天数据库调查](../../navigation/2026-05-25-chat-app-database-storage-research.md)，2026-05-25 | 本地优先 + typed store + SQLite | 路线已在当前代码落地，继续补 run / identity contract，不再从 localStorage 重做迁移 |
| [附件调查](../../navigation/2026-06-01-ai-chat-attachments-research.md)、[自动标题调查](../../navigation/2026-06-02-ai-chat-auto-title-research.md)，2026-06 | 附件与模型协议分离；标题是后台会话 metadata | 已落地部分作为回归基线；它们不构成文件工具或 Agent memory |
| [动态动作目录](../../draft/ai-callable-action-catalog-dynamic-tool-call.md)、[动作双流 Hook](../../draft/ai-action-sidecar-dual-stream-hook.md)，2026-05-15 | 自定义动作需要受控引用；独立动作推断有时延与成本取舍 | 保留为陪伴能力增强候选，先把轮次归属和失效条件做实，再考虑双流 |

这些资料的主线一致：**产品框架必须由 z-pet 拥有，复用范围应落在可替换的执行组件上。**是否使用 Pi core、是否启动 Node sidecar、是否做工作模式，仍各自需要有可验证的切片。

## 框架分层

1. **聊天产品层**：窗口、会话列表、消息、输入、附件、错误与 companion stage。
2. **自有 Chat Runtime**：轮次 ID、状态、事件归属、完成 / 失败 / 取消、上下文快照和失效处理。本次只接入最小轮次边界。
3. **Context / Conversation**：当前分支、persona、附件、会话存储；后续预算、摘要与私有记忆各有明确归属。
4. **执行适配层**：当前唯一实现是现有 AI Gateway；后续才按需评估 Pi core、外部 Harness 或其他 model transport。
5. **Tool Broker（未来）**：工具目录、参数校验、授权、工作区、执行预算和结果；操作工具和表达动作分开治理。
6. **Pet 表现层**：应用级事件 -> presence / `PetActionIntent` -> 已有 runtime 链路。

本机 history / memory、provider settings / credentials 和可分享 suite persona 是三个不同数据域，不合并进 `.zpet`。

## 分阶段交付与验收

| 阶段 | 可独立验收的结果 | 先决条件 / 验收重点 |
| --- | --- | --- |
| F0 基线与最小接线（本次） | 现有 responder -> bridge -> gateway adapter -> 当前 Gateway；保留上下文 / 图片 / 诊断 | 过滤旧 turn 和错误身份；首个终态后停止；异常 / 无终态转为一次失败；完整回归 |
| F1 可靠的一轮聊天（代码已完成） | native 增量事件 + 请求注册与取消 + UI 停止 / 结束语义 | OpenCode Zen 真网只覆盖 transport；native genai 桌面窗口关闭、套组切换和真实网络停止仍需实机验收 |
| F2 会话身份与上下文（本轮已完成） | 会话绑定 suite，persona / Skill 在发送边界快照；统一请求预算包含 system、历史、附件和临时摘要，超限历史以有界本轮摘要保留 | native genai 的桌面实机取消仍属 F1 证据收尾；自动长期记忆不做 |
| F3 桌宠语义增强（独立专项） | 当前 allowlist、trigger binding 和 Pi debug 建议链路已由动作专项维护 | 目录版本、动作注册和 provider-native tool policy 以 [ai-pet-action-intents](../../architecture/ai/ai-pet-action-intents.done.md) 及 ZP-2026-0109.x 为准，本任务不扩展 |
| F4 桌宠助理工作能力（v1 已完成） | 自有空间、外部文件 / 笔记任务、两档权限与成果交付已由 ZP-2026-0030 等任务验收 | 持续托付、后台调度和定时任务仍是产品后续范围，需独立任务与明确委托，不由本任务承接 |

F1 代码切片已完成，真实 provider 的协议层回归已由 OpenCode Zen 覆盖，但 native genai 桌面窗口关闭 / 套组切换 / 真实网络停止仍需维护者实机验收；Pi 的对应实机证据查 ZP-2026-0022 / 0024。F2 已完成 session suiteId、切换失效、persona / Skill 快照、统一预算和本轮临时摘要；F3 / F4 的已完成部分和后续边界由独立专项承接。无需等外部 Harness adapter 才能推进后续桌宠体验建设。

## 本次实现与边界

- `src/ai/companion-agent-bridge.ts` 是进程内 typed contract，不是 IPC 解析器或完整 Supervisor。它接受完整 message parts，用独立 `turnId` 包装已有 `AiChatEvent`，不再平行维护另一组生命周期事件。
- `src/ai/companion-gateway-adapter.ts` 包装现有 service；默认 `src/chat/pet-chat-ai-responder.ts` 已接入。
- 保留现有 lifecycle `messageId`（当前指触发请求的用户消息）和 trace 语义；独立 turn ID 不替代 assistant 持久化消息 ID。
- bridge 按字段重建事件，保留已脱敏诊断；它不能替代外部 adapter 的 wire schema 校验，也不能保证已知字符串字段不含敏感内容。
- 本次不新增持久化 run、重连游标、通用工具循环或外部 adapter；网络取消、跨请求失效和 UI 停止已由 native registry / controller 接线，native genai 的桌面实机证据仍待补齐。
- 未修改数据库 schema、Tauri 权限、凭据持久化或默认模型路由。

## 历史阶段推进项（截至 2026-10-08）

- [x] 梳理当前实现、既有调查与未落地草稿，确立自有框架方向。
- [x] 现有 Gateway 接入最小轮次边界，保留 persona、图片、历史与诊断。
- [~] F1：native 增量传输、取消及 controller 接线已完成；四条格式经 OpenCode Zen 真实端点的协议层流式 / 非流式回归已通过，native genai 桌面窗口关闭 / 套组切换 / 真实网络停止仍待维护者实机验收。Pi 的相应窗口 / 宿主取消和套组切换证据已在 ZP-2026-0022 / 0024，不重复计入本任务。
- [x] F2：已接通 suiteId 的 session 创建、恢复、持久化、切换失效与旧会话隔离；responder 在发送边界固定 persona、角色知识和 Agent Skill 快照，统一请求预算包含 system、历史、附件和临时摘要，超限历史以有界本轮摘要保留；自动长期记忆不在范围内。
- [x] 工作能力产品方针已由 ADR 0004 确认，文件 / 笔记助理 v1 由 ZP-2026-0030 等专项完成；持续托付、后台调度和定时任务另待明确委托与独立任务，自动长期记忆已于 2026-10-08 裁决砍掉。

## 验证记录

2026-09-12，在当前工作区完成：

- `npm test`：202 个测试文件、1,982 个测试通过；Rust 157 个测试通过。
- `npm run build`：TypeScript 与 Vite 构建通过。
- `npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。
- 新增回归覆盖：增量不被 bridge 缓冲、相同文本 delta 保留、错误身份过滤、首个终态与 iterator 释放、异常 / 空流 / 截断失败、未知字段移除、诊断保留，以及默认 responder 的 persona / 多轮消息 / 图片 / trace 贯通。

2026-09-12 基线仍需独立桌面验收的范围：native genai 真实 provider 首字延迟、窗口关闭、套组切换、聊天窗内停止和各协议 SSE 样本；图片重启加载见 ZP-2026-0015。Pi 的真实桌面窗口 / 进程取消证据不替代 native genai 结论，反之亦然。不得用 mock runner 或浏览器测试替代这些结论。F0/F1 代码切片已完成，任务保持 doing 以跟踪后续 Chat Runtime 建设。

2026-09-27，OpenCode Zen 真网回归切片在当前工作区完成：

- `npm test`：270 个测试文件、3,016 项通过（含新增 openai-compatible 单模型 Gemini 覆盖的路由 / 存储 / 面板用例）；`cargo test genai_transport` 22 项通过、6 项 live 测试按设计保持 ignored。
- `npm run build`、`npm run check:submodules` 通过。
- 真网证据（`https://opencode.ai/zen/v1`，凭据经本机 credential store 引用解析，未在命令行出现明文 key）：
  - `live_anthropic_messages_chat`（claude-haiku-4-5）：流式 chunks=1、首字 1.49s、非流式 OK。
  - `live_gemini_generate_content_chat`（gemini-3-flash）：流式 chunks=1、首字 2.30s、非流式 OK。
  - `live_openai_responses_chat`（gpt-6-luna）：流式首字 1.86s、非流式 OK。
  - `live_opencode_go_chat`（deepseek-flash / kimi-k3，Go 通道）：流式首字 3.11s / 1.85s、非流式 OK。
- Zen 端点鉴权形状与本仓 genai 四 adapter 实际发送的头逐一核对并经最小 curl 冒烟验证（Bearer / x-api-key + anthropic-version / x-goog-api-key 均被接受，Gemini 流式 `:streamGenerateContent?alt=sse` 可用）。
- UI：`?view=console-smoke&section=ai` 验证模型高级设置下拉新增 "Gemini GenerateContent" 选项、选择后保存持久化；`1100x760` / `820x620` / `560x420`、DPR 1 无页面横向溢出。
- 本机 dev 应用已停机种入 OpenCode Zen 连接（gpt-6-luna 默认 + claude-haiku-4-5[anthropic-messages] + gemini-3-flash[gemini-generate-content]，凭据走 provider 级回退）并重启；Pi 的桌面取消和套组切换见 ZP-2026-0022 / 0024 已通过，本切片仍只等待 native genai 桌面窗口关闭 / 套组切换 / 聊天窗内停止按钮的真实网络验收。

2026-10-08，上下文增强切片完成：

- `createAiMessagesFromSession` 保留既有可见分支选择，并在字符超限时生成不落盘的有界临时摘要；当前用户消息和发送边界的 system prompt 优先保留。
- `createPetChatAiResponder` 在人格、角色知识和 Agent Skill 装配完成后再次应用同一消息 / 字符预算，确保 system、历史、附件和临时摘要共同受限；自动长期记忆没有新增。
- 新增 projection / responder 回归覆盖：摘要上限、最新用户消息保留、system prompt 计入总预算、超长当前轮截断和最终请求消息上限；聚焦 26 项通过，`npm run build` 通过。

## 变更风险与回退

本次新增一次进程内事件转发；主要回归面是历史消息 / 图片丢失、事件 ID 错配或诊断丢失，已覆盖相应测试。无终态 EOF 现在会显示已有的可恢复失败提示，而不是当作正常结束。需要回退时，将 responder 恢复为直接调用原 Gateway service 并移除 bridge / adapter 即可；不需要数据库迁移或用户数据回滚。F0 作为独立提交保留，后续阶段不改写其历史。

## 收尾记录（2026-10-25）

复核 `src-tauri/src/commands/ai/streaming/mod.rs` 的 Pi-only 分派、`pi_runtime.rs` 已删除的 backend 回滚开关及 0129 收尾记录，核销已经退役的 genai 验收项。F1 现存路线的证据归属见当前摘要，F2 已完成，F3 / F4 按独立专项交付；长期职责和调用链同步回填聊天框架架构，任务移入 `done/`。
