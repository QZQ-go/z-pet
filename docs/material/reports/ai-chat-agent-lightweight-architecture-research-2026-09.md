# z-pet 聊天与工作型 Agent 轻量化架构调查报告

> 类型：外部方案调查
> 状态：调查材料，不构成已批准的架构决策
> 调查日期：2026-09-09
> 适用范围：AI 聊天、桌宠人格、Skill、终端、文件编辑、MCP / 外部工具

## 调查问题

z-pet 原本只需要支持桌宠聊天，但产品方向可能继续扩展到：

- 使用 Skill；
- 读取和搜索工作区文件；
- 使用终端；
- 调用 `write` / `edit` 等修改工具；
- 通过 MCP 或其他协议接入外部工具。

问题是：这些能力是否必须由 z-pet 自己实现，以及如何避免 z-pet 变成一个需要长期维护完整 Agent 平台的产品。

## 当前仓库事实

当前仓库已经把 AI 职责集中在 AI Gateway，但 Gateway 仍然承担较多 provider 细节：

- Tauri 侧有 OpenAI Responses、OpenAI-compatible Chat Completions、Anthropic Messages 和 Gemini GenerateContent 四个 native adapter；
- 另有 provider routing、connection test、model discovery 和 credential persistence；
- `AiChatEvent`、`PetActionIntent`、Pet Action Dispatcher、聊天历史和 persona 已经形成稳定的应用级边界；
- AI 动作建议默认经过 dispatcher、scheduler、orchestrator 和 runtime，不允许模型直接操作桌宠运行时；
- provider-native `suggest_pet_action` 目前属于 advanced 能力，MVP 前默认关闭；基础聊天反馈主要使用本地生命周期和受控 emoji signal。

仅 provider 路由、连接测试、模型发现和四个 native adapter 的非测试代码约 3,800 行。它们是当前最适合被统一 transport 替代的部分。

现有架构文档已经明确：AI Gateway 负责 provider 协议和凭据边界，桌宠运行时只消费规范化事件；MCP / OpenClaw 应作为外部 adapter，而不是内部 runtime bus。

## 外部方案证据

### Pi

Pi 需要区分完整产品和底层包：

- `pi-coding-agent` 是终端编码 Agent harness，包含 `read`、`write`、`edit`、`bash`、会话、Skill、Extension 和交互式运行模式。官方定位是 terminal-based coding agent；
- `pi-agent-core` 提供 Agent loop、状态、工具调用、工具执行事件、取消和继续执行；
- `pi-ai` 提供多 provider LLM API、鉴权解析、流式响应和 tool calling。

官方资料同时说明，Pi 默认没有完整的文件、进程、网络和凭据权限系统，需要通过容器或沙箱自行建立边界。因此完整 Pi CLI 更适合作为外部 Agent 或开发者工具，不适合直接成为桌宠产品内核。

来源：

- [Pi 文档](https://pi.dev&#47;docs&#47;latest)
- [Pi GitHub 仓库](https://github.com&#47;earendil-works&#47;pi)
- [pi-agent-core npm](https://www.npmjs.com&#47;package&#47;@earendil-works&#47;pi-agent-core)
- [pi-ai npm](https://www.npmjs.com&#47;package&#47;@earendil-works&#47;pi-ai)

### Vercel AI SDK

AI SDK 提供统一的文本生成、结构化输出、tool calling 和 Agent 基础 API。它适合减少 provider 请求代码，但不会替 z-pet 决定工具权限、工作区范围、审批、审计或 Skill 信任等级。

来源：

- [AI SDK 概览](https://ai-sdk.dev&#47;docs&#47;introduction)
- [AI SDK Tool Calling](https://ai-sdk.dev&#47;docs&#47;ai-sdk-core&#47;tools-and-tool-calling)

### OpenRouter

OpenRouter 提供统一模型入口，并对支持的模型和 provider 标准化 tool calling。它适合把客户端的多 provider 适配收缩成一个 OpenAI-compatible transport，但仍需要处理 OpenRouter API key、数据路由、计费和 provider 可用性。

来源：

- [OpenRouter API Reference](https://openrouter.ai&#47;docs&#47;api-reference&#47;overview)
- [OpenRouter Tool Calling](https://openrouter.ai&#47;docs&#47;guides&#47;features&#47;tool-calling)

### Cloudflare AI Gateway

Cloudflare AI Gateway 提供统一 REST API、日志、分析、缓存、限流、重试和 fallback。provider 鉴权可以使用 Cloudflare 统一计费、托管 BYOK，或由请求携带 provider key。

它可以减少 provider SDK 和网关运维，但桌面端仍不能安全地内置 Cloudflare Account ID / API Token。若要做到客户端完全不接触 provider key，需要在 AI Gateway 前再放置 z-pet 自己的 Relay 或用户身份层。

来源：

- [Cloudflare AI Gateway 概览](https://developers.cloudflare.com&#47;ai-gateway&#47;)
- [Cloudflare Getting Started](https://developers.cloudflare.com&#47;ai-gateway&#47;get-started&#47;)
- [Cloudflare Authenticated Gateway](https://developers.cloudflare.com&#47;ai-gateway&#47;configuration&#47;authentication&#47;)

### LiteLLM

LiteLLM 提供统一的 OpenAI 格式，并有 Proxy、虚拟 Key、预算和限流能力。它适合自托管团队网关，但会增加一个长期运行的 Python 服务，不会自动解决 z-pet 的本地工具授权和桌宠体验。

来源：

- [LiteLLM 文档](https://docs.litellm.ai&#47;docs&#47;)
- [LiteLLM Proxy](https://docs.litellm.ai&#47;docs&#47;simple_proxy)

### MCP

MCP 标准化了工具发现和调用，例如 `tools/list` 与 `tools/call`，并支持本地和远程 server。MCP 是协议，不是权限系统，也不规定具体产品 UI；宿主仍需要决定哪些 server / tool 可信、何时询问用户以及如何显示调用结果。

来源：

- [MCP 架构概览](https://modelcontextprotocol.io&#47;docs&#47;learn&#47;architecture)
- [MCP Tools 规范](https://modelcontextprotocol.io&#47;specification&#47;2025-06-18&#47;server&#47;tools)

## 形成的判断

### 1. 不必自己实现每一个工具，但必须拥有 Tool Broker

可以复用 Pi、MCP server 或现有文件 / Shell 工具的执行实现。z-pet 仍必须定义自己的稳定工具 contract 和中间层，至少负责：

- 工具目录和 schema 版本；
- 工作区根目录和路径 allowlist；
- 终端命令的超时、取消、环境变量清理和输出上限；
- `write` / `edit` 的 diff 预览、确认和回滚；
- Skill 的来源、安装和信任等级；
- MCP server allowlist、认证和连接生命周期；
- 工具输出脱敏，避免泄漏 API key 或私人文件；
- 调用审计、错误分类和重试策略；
- 工具事件到聊天 UI、presence 和桌宠动作的映射。

因此，“复用工具实现”可行，“把工具权限完全交给外部 harness”不适合默认产品路线。

### 2. Agent Engine 可以外置，产品策略不能外置

推荐把职责拆成：

```text
z-pet Tauri UI
    ↕ RPC / event stream
Agent Supervisor sidecar
    ├── Agent loop（可复用 pi-agent-core）
    ├── Model transport（pi-ai / AI SDK / OpenAI-compatible）
    ├── Skill loader
    ├── z-pet Tool Broker
    └── MCP client
```

不建议嵌入完整 `pi-coding-agent` CLI。可选地使用 `pi-agent-core` 和 `pi-ai`，但它们应被放在 Node sidecar 或独立执行进程中，不能让 WebView 直接拥有 Shell、文件系统和 provider credential。

如果不使用 Pi，则可以用 AI SDK 自己实现 Agent loop；代价是重新维护上下文压缩、工具循环、审批、取消和错误恢复。因此“不使用 harness”并不等于“不需要 Agent runtime”。

### 3. 默认产品应有能力模式

建议至少区分：

- **陪伴模式**：聊天、persona、thinking presence、emoji 情绪和少量动作；不启用终端和写入工具；
- **工作模式**：用户明确选择工作区后启用 Skill、文件、终端和 MCP；
- **高级开发模式**：允许更高风险工具，但需要独立开关和更强审批。

工具风险可以按下列方式处理：

| 风险 | 示例 | 默认策略 |
| --- | --- | --- |
| 低 | 读取、搜索、Git status | 当前工作区内可自动执行 |
| 中 | `write`、`edit`、测试、普通命令 | 展示参数和 diff 后确认 |
| 高 | 删除、安装、访问工作区外路径、发布、读取密钥 | 默认禁止或逐次明确授权 |

### 4. Key 是否剥离取决于部署形态

- `local-key`：用户自带 Key，隐私和成本边界清楚，但 z-pet 仍需本机凭据存储；
- `hosted-session`：客户端只持有短期 session token，Relay / Cloudflare 侧持有 provider key，用户最轻，但 z-pet 需要承担账号、滥用防护、成本和隐私责任；
- `none`：连接本机 Ollama、LM Studio、llama.cpp 等兼容服务，不需要云端 Key，但用户需要自行运行模型。

如果产品目标是“桌面端完全不管理 API key”，必须选择 `hosted-session`，没有纯客户端替代方案。

## 暂不决策的开放问题

本报告不决定以下事项：

- 是否将 Pi agent-core 作为正式运行时依赖；
- 是否自建 z-pet Relay；
- 是否默认支持 MCP；
- 工作模式是否属于第一版产品范围；
- Skill 是否兼容 Pi 的 `SKILL.md` 目录格式；
- 文件和终端工具应该放在 Rust sidecar、Node sidecar 还是独立沙箱。

## 未来重新启动时的验证清单

1. 用最小 sidecar 原型验证 Tauri 与 Agent loop 的双向事件流、取消和进程回收。
2. 对 `read`、`write`、`edit`、`shell` 建立工具 contract 和审批 UI 原型。
3. 测试工作区路径限制、符号链接逃逸、环境变量泄漏、命令超时和子进程清理。
4. 评估 Pi agent-core 的版本稳定性、Node 运行时体积、许可证和升级成本。
5. 对比 OpenRouter、Cloudflare AI Gateway 和自建 Relay 的数据保留、计费、限流和故障恢复。
6. 用真实 Skill 和 MCP server 验证信任模型，确认 Skill 指令不能绕过 Tool Broker。
7. 重新估算“陪伴模式”和“工作模式”是否应共用同一会话历史、人格和权限上下文。

## 暂定方向

当前最稳妥的研究方向是：

> 保留 z-pet 的 `AiChatEvent`、`PetActionIntent`、persona 和 Pet Action Dispatcher；把 Agent loop、Skill、MCP 和工具执行放入受控 sidecar；优先复用 `pi-agent-core` / `pi-ai` 或等价 SDK，但不嵌入完整 Pi coding-agent；所有工具调用经过 z-pet Tool Broker；普通聊天默认不启用工作工具。

这只是调查结论，不改变当前代码，也不构成排期或架构批准。
