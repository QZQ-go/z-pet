ID: ZP-2026-0018
Kind: feature
Priority: P1
Title: 自有桌宠聊天框架：现状基线与分阶段建设
Owner: qzq
Created: 2026-09-12
Updated: 2026-10-08
Scope: product, ai, chat, runtime
Source: user-request（综合 DeepSeek / Pi Harness 调研，自行构建桌宠聊天框架）
Related: ZP-2026-0012, ZP-2026-0015, ZP-2026-0017

# 自有桌宠聊天框架：现状基线与分阶段建设

## 当前交接摘要（2026-09-27）

- 2026-09-27 新增切片：接入 OpenCode Zen 多协议网关补齐真实 provider 回归。genai transport 新增 `openai-compatible + gemini-generate-content` 单模型覆盖路线（对齐既有 Anthropic 覆盖模式），Rust live 测试新增 `live_anthropic_messages_chat` / `live_gemini_generate_content_chat`；四条格式（Chat Completions / Responses / Anthropic Messages / Gemini GenerateContent）在 `https://opencode.ai/zen/v1` 真实端点的流式 + 非流式回归全部通过，首字 1.5-3.1s。本机 dev 应用已种入 OpenCode Zen 连接（gpt-6-luna + claude-haiku-4-5[anthropic] + gemini-3-flash[gemini]）；桌面窗口关闭与套组切换的实机取消验收仍待执行。
- 已完成：native 增量与取消、会话 suite 身份、基础上下文预算和 persona 快照已有实现；当前调用链与边界以[聊天框架架构](../../architecture/ai/companion-chat-framework.doing.md)为准。
- 持久化当前事实（2026-10-07）：[0055](../done/ZP-2026-0055-chat-development-history-reset.md) 已关闭旧历史导入；桌面 SQLite、browser-only history 与演示内存的边界见[聊天持久化架构](../../architecture/ai/chat-persistence-boundary.done.md)。以下 2026-09-12 表格中的旧 localStorage 导入只描述当时实现，已被替代。
- 对标：Agent 产品与架构优先参考 OpenBitFun、OpenClaw、OpenCode，具体分工见 [ADR 0006](../../KB/decisions/0006-agent-product-benchmark-baseline.md)；Cherry Studio / Open WebUI 只保留为局部聊天密度和设置 IA 参考。
- 分工：Pi 集成由 [ZP-2026-0022](../done/ZP-2026-0022-pi-integration-readiness.md) 跟踪；文件 / 笔记助理 v1 已实现并通过维护者人工审阅，见 [ZP-2026-0030](../done/ZP-2026-0030-companion-assistant-v1.md)。不能再把 F4 整体理解成“尚未开始”。
- 剩余：上下文摘要与更细预算策略、桌面窗口关闭 / 套组切换 / 真实网络请求的实机取消验收；持续任务仍需独立切片。已有专项验收优先查关联任务，避免重复要求用户确认。
- 范围裁决（2026-10-08）：维护者决定砍掉自动长期记忆，不再作为本任务的后续切片，也不再规划独立任务；persona 作者手写的 `memorySummary` 与角色知识 Skill 召回不受影响。
- 以下保留 9 月 12 日基线和后续阶段记录；其中“本次”“尚未实现”有时间边界，不能替代本摘要与当前架构。

## 方向和阅读入口

用户已确认：z-pet 自己实现桌宠聊天框架。框架拥有会话、轮次、上下文组织、人格消费、行为反馈和产品策略；底层模型 SDK 或未来 Agent loop 可以按需复用。DeepSeek Harness / Pi 的完整产品不作为默认依赖，也不将接入两个 adapter 设为主线的验收前提。

- 决策：[0001 自有桌宠聊天框架](../../KB/decisions/0001-own-companion-chat-framework.md)。初始授权只确认框架所有权；后续 Pi 采用方向见该 ADR 的补充，2026-09-15 已确认的助理工作方针见 [ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md)。
- 技术边界与当前接线：[聊天框架架构](../../architecture/ai/companion-chat-framework.doing.md)。
- 产品基线：[AI 桌宠聊天](../../product/AI桌宠聊天产品说明.md)、[AI 桌宠个性](../../product/AI桌宠个性产品说明.md)。

2026-09-15：[桌宠助理产品定义](../../product/桌宠助理产品说明.md) 已确认自动自有空间、空间外访问、需审批 / 完全开放和任务范围授权；不要求用户先选项目目录。此轮只记录方针，未开始新的工作能力实现。以下 2026-09-12 的基线与历史判断保留其时间边界，不能替代当前架构与新产品决定。

本次以 2026-09-12 当前分支代码和本机自动测试为实现证据；以下外部结论是对已有调查材料的归纳，未重新验证上游最新版本，也未运行外部 Harness。

## 已有能力与实际缺口

| 领域 | 当前代码事实 | 建设含义 / 缺口 |
| --- | --- | --- |
| 聊天入口 | `src/chat/pet-chat-bootstrap.ts` 装配 responder、store、标题任务、companion stage；`src/chat/pet-chat-app.ts` 组合 UI 和控制器 | 可以渐进接入内核，保留现有聊天表面 |
| 模型与连接 | `src/ai/ai-model-routing.ts`、`ai-gateway-service.ts`、AI settings 已有 route、模型能力、连接测试和凭据引用 | 优先复用已有 provider 层；支持取决于 route 与模型 metadata，不能凭模型名声称支持图片 / 工具 |
| 原生 transport | `src/ai/ai-tauri-text-chat-runner.ts` 对 native route 先 `await invoke(ai_complete_text_chat)`，再 yield 返回的完整 text；Rust 内部即使读 SSE 也先聚合 | **尚非 native 到 WebView 的实时增量传输**；SDK fallback 有自身流式消费链路，不能把两条路径混称“流式已完成” |
| 轮次事件 | 已有 `AiChatEvent` 与 reply controller；本次加入 `CompanionAgentBridge`，默认 responder 已使用它 | 本次落实请求内的身份过滤、终态和异常收口；跨请求抢占、网络取消、重启恢复仍未实现 |
| 会话存储 | `src/chat/conversation-store.ts` typed API、Tauri SQLite、旧 localStorage 导入、消息分支、搜索、附件和标题 metadata 已有 | 无需重新选数据库；当前没有通用 run / tool-call / tool-result 记录模型 |
| 套组身份 | store 的 `ConversationSession` 有可选 `suiteId`；`PetChatSession` 尚无该字段，`ensureSessionPersisted()` 也未写入它 | **suite persona 已存在不等于聊天历史已按 suite 隔离**；需要完整接线、旧会话归属策略和切换验收 |
| 人格与上下文 | `pet-ai-persona.ts` 清洗 persona 并编译提示词；`pet-chat-ai-message-projection.ts` 取当前可见分支，过滤不进入 AI 的消息 | 没有 token 预算、压缩和检索记忆；persona 的 `memorySummary` 是作者字段，不是自动长期记忆系统 |
| 图片 | 用户图片 metadata / 文件、native vision route 与本轮图片投影已实现；旧轮只投影文本 | 桌面重启后图片解码仍由 ZP-2026-0015 等待验收；本次 mock runner 测试不能替代 native 验收 |
| 陪伴表现 | lifecycle thinking、本地 presence router、聊天舞台 / main fallback、emoji -> `PetActionIntent` 已有 | 保留 dispatcher、trigger binding、scheduler / orchestrator / runtime 的受控通路 |
| 结构化动作 | `AI_PET_ACTION_TOOL_CALLS_ENABLED = false`；动作 token 为静态 allowlist | 不能声称已开放通用工具或所有用户自定义动作；动态动作目录仍是草稿 |
| 标题与诊断 | 后台条件标题写入、failure diagnostics、action suggestion 摘要已实现 | 不要把旧标题 / SQLite 调查里的“尚未实现”当成今天的待办；通用工具日志仍需单独定义 |
| 凭据与工具 | 默认凭据边界是本机文件，legacy keychain 为兼容路径；无桌宠聊天 Tool Broker / MCP / Shell 工作工具链 | 保留密钥与 suite / history 分离；文件、终端、Skill 权限不因复用 SDK 自动解决 |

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
| F1 可靠的一轮聊天（本轮推进） | native 增量事件 + 请求注册与真实取消 + UI 停止 / 结束语义 | 与 ZP-2026-0017 的响应预算统筹；验证首字早于 HTTP 结束、取消后无落盘 / 表演、窗口关闭释放资源 |
| F2 会话身份与上下文 | 会话绑定 suite，persona 在开轮时快照；历史归属、请求预算和重试分支明确 | 旧会话不自动误归属；套组切换、A -> B -> A、重启和正在运行时切换都有验收；涉及迁移需维护者 review |
| F3 桌宠语义增强 | 将当前允许的动作目录投影给 AI，继续受控执行 | 动作删除 / 禁用、目录版本过期、fallback、重复触发与低时延指标；独立动作推断只做可测实验 |
| F4 桌宠助理工作能力（方向已确认） | 自动自有空间、外部文件 / 笔记任务、两档权限与成果交付；后续再扩展办公及持续任务 | 按 ADR 0004 落实任务范围授权、执行状态、取消、预算和结果记录；具体工程切片尚未建立，不凭产品方向扩大现有运行时权限 |

F1 已完成代码切片，真实 provider / 桌面关闭验收作为后续回归；F2 已完成 session suiteId 与基础上下文预算切片；persona 开轮快照、摘要和更细的预算策略仍需独立切片；F3 / F4 尚未排入本次实现。无需等外部 Harness adapter 才能推进 F1。

## 本次实现与边界

- `src/ai/companion-agent-bridge.ts` 是进程内 typed contract，不是 IPC 解析器或完整 Supervisor。它接受完整 message parts，用独立 `turnId` 包装已有 `AiChatEvent`，不再平行维护另一组生命周期事件。
- `src/ai/companion-gateway-adapter.ts` 包装现有 service；默认 `src/chat/pet-chat-ai-responder.ts` 已接入。
- 保留现有 lifecycle `messageId`（当前指触发请求的用户消息）和 trace 语义；独立 turn ID 不替代 assistant 持久化消息 ID。
- bridge 按字段重建事件，保留已脱敏诊断；它不能替代外部 adapter 的 wire schema 校验，也不能保证已知字符串字段不含敏感内容。
- 本次没有网络取消、跨请求抢占、持久化 run、重连游标、通用工具循环或外部 adapter；不能把接口占位视为这些能力已实现。
- 未修改数据库 schema、Tauri 权限、凭据持久化或默认模型路由。

## 待推进项

- [x] 梳理当前实现、既有调查与未落地草稿，确立自有框架方向。
- [x] 现有 Gateway 接入最小轮次边界，保留 persona、图片、历史与诊断。
- [x] F1：打通 native 增量传输、取消及关闭释放；四条格式经 OpenCode Zen 真实端点的流式回归已于 2026-09-27 通过，桌面窗口关闭 / 套组切换的实机验收仍待补充。
- [~] F2：已接通 suiteId 的 session 创建、恢复、持久化、切换失效与旧会话隔离；每轮上下文已有消息数/字符预算，responder 会在创建时固定 persona 快照；摘要与更细的预算策略仍待实现。
- [x] 工作能力产品方针已由 ADR 0004 确认，记忆按阶段定义；F4 具体工程切片与持续任务仍待后续任务。自动长期记忆已于 2026-10-08 裁决砍掉，不再规划独立切片。

## 验证记录

2026-09-12，在当前工作区完成：

- `npm test`：202 个测试文件、1,982 个测试通过；Rust 157 个测试通过。
- `npm run build`：TypeScript 与 Vite 构建通过。
- `npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。
- 新增回归覆盖：增量不被 bridge 缓冲、相同文本 delta 保留、错误身份过滤、首个终态与 iterator 释放、异常 / 空流 / 截断失败、未知字段移除、诊断保留，以及默认 responder 的 persona / 多轮消息 / 图片 / trace 贯通。

仍需独立桌面验收的范围：真实 provider 的首字延迟、窗口关闭和各协议 SSE 样本；图片重启加载见 ZP-2026-0015。不得用 mock runner 或浏览器测试替代这些结论。F0/F1 代码切片已完成，任务保持 doing 以跟踪后续 Chat Runtime 建设。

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
- 本机 dev 应用已停机种入 OpenCode Zen 连接（gpt-6-luna 默认 + claude-haiku-4-5[anthropic-messages] + gemini-3-flash[gemini-generate-content]，凭据走 provider 级回退）并重启；桌面窗口关闭 / 套组切换 / 聊天窗内停止按钮的实机取消验收仍待维护者执行。

## 变更风险与回退

本次新增一次进程内事件转发；主要回归面是历史消息 / 图片丢失、事件 ID 错配或诊断丢失，已覆盖相应测试。无终态 EOF 现在会显示已有的可恢复失败提示，而不是当作正常结束。需要回退时，将 responder 恢复为直接调用原 Gateway service 并移除 bridge / adapter 即可；不需要数据库迁移或用户数据回滚。F0 作为独立提交保留，后续阶段不改写其历史。
