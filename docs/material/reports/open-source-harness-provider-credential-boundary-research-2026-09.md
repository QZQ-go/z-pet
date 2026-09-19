# 开源 Harness 的 Provider 与凭据边界调查

> 类型：外部方案调查
> 状态：调查材料，不构成已批准的架构决策
> 调查日期：2026-09-14
> 关联背景：[ZP-2026-0022 Pi 执行层正式集成](../../tasks/verifying/ZP-2026-0022-pi-integration-readiness.md)

## 调查问题

ZP-2026-0022 已经把 Pi 作为受控执行组件接入 z-pet，但当前产品仍然自己承担：

- 用户 API key 的保存、读取、删除和错误诊断；
- provider、endpoint、API format 与 model catalog 的映射；
- OpenAI Responses / Chat Completions、Anthropic Messages、Gemini GenerateContent 等协议适配；
- provider OAuth、订阅账号登录、token refresh 和兼容性漂移。

本次调查关注两个不同问题：

1. 开源 harness 如何减少多 provider 协议维护；
2. 它们是否真的接管用户凭据生命周期，还是只把凭据换了一个存放位置。

调查对象包括 OpenBitFun、Pi、DeepSeek Harness、OpenCode、Aider、Goose、Roo Code、OpenHands 和 Agent Client Protocol（ACP）。结论基于 2026-09-14 获取的官方文档与源码；各项目仍在快速变化，引用尽量固定到当日 commit。

## 结论摘要

没有一种“嵌入式多 provider SDK”能够同时让宿主完全不维护 provider 协议和凭据。主流项目实际采用四类模式：

| 模式 | 代表项目 | 协议由谁维护 | 凭据由谁维护 | 实际效果 |
| --- | --- | --- | --- | --- |
| 宿主原生适配 | OpenBitFun 内置 Runtime、Roo Code、Goose 核心 provider | 宿主项目 | 宿主项目 | 控制力最强，长期成本最高 |
| 嵌入统一 SDK / adapter | Pi、DeepSeek Harness、OpenCode、Aider | Pi / AI SDK / LiteLLM 为主，宿主仍处理兼容与配置 | 宿主或用户环境 | 显著减少 wire protocol 工作，但没有消除凭据产品责任 |
| 统一云网关 | OpenRouter、OpenCode Zen / Go 一类入口 | 网关 | 单一网关 key 或托管账号 | 客户端最简单，但转化为网关依赖、计费与隐私问题 |
| 外部 harness + 标准协议 | OpenBitFun ACP、OpenHands Agent Canvas | 外部 harness / provider CLI | 外部 harness / provider CLI | 唯一能把协议与账号生命周期一起移出宿主的成熟方向 |

OpenBitFun 最有价值的事实不是“它已经统一维护好了所有 provider”，而是它同时保留了两条边界完全不同的路线：

- 内置 Agent Runtime 仍自己实现 provider adapter、provider catalog、OAuth 和凭据 vault；这条路线并没有摆脱维护成本。
- ACP external agent 只保存启动命令、参数和能力配置，OpenCode、DSH、Oh My Pi、Claude Code 或 Codex 自己处理模型与登录；这条路线才真正转移了维护责任。

后续产品判断否决了 ACP 作为普通桌宠聊天核心：它转移的是完整 agent，而 z-pet 必须拥有 persona、每轮上下文、结构化动作建议和动作组反馈。最终采用的边界是：**停止继续扩展自有 provider 协议矩阵；z-pet 拥有凭据产品 / 安全边界和桌宠动作语义，Pi 的 `Models` / provider abstraction 拥有 model catalog、wire protocol、OAuth payload 与 refresh。** 详见 [ADR 0003](../../KB/decisions/0003-pi-provider-and-credential-ownership.md)。

## z-pet 当前边界

当前实现并没有使用 Pi 的完整 provider 与认证抽象：

- `ops/pi/agent.mjs` 直接导入 `@earendil-works/pi-ai/api/openai-completions` 的 `streamSimple`；
- worker 请求固定构造 `provider: "opencode-go"`、`api: "openai-completions"`；
- Tauri 从 z-pet credential store 取出明文 key，再通过子进程 stdin JSON 传给 Pi worker；
- native backend 仍包含 OpenAI、Anthropic、Gemini 等自有协议实现、连接测试与模型发现；
- 本地连接凭据以 provider / connection ref 为键写入 `~/.zpet/credentials.json`，Unix 权限为目录 `0700`、文件 `0600`；仓库同时保留 provider-scoped OS keyring command。

因此，“已经接入 Pi”目前只代表执行与流式链路接入，并不代表 provider 与认证责任已经转交给 Pi。

## OpenBitFun：同一产品里的两种答案

调查 commit：[`dd1385940bed`](https://github.com&#47;GCWing&#47;OpenBitFun&#47;tree&#47;dd1385940bed766e662669d411941ad2a7b8ca31)

### 内置 Agent Runtime

OpenBitFun 的内置 runtime 在 Rust 中拥有 OpenAI、Anthropic、Gemini 等 adapter，也拥有 Codex / ChatGPT、Google Antigravity、OpenCode、xAI / Grok、Hermes 等订阅认证模块。

它使用 Models.dev 作为 provider / model 基础事实，再叠加 OpenBitFun 自己维护的 endpoint、API format 和 alias overlay。订阅 token 与普通配置分离；Windows / Linux 优先原生 credential store，macOS 为避免 Keychain 反复弹窗，使用应用自己的 AES-GCM vault。该 macOS vault 把密钥与密文放在两个 `0600` 文件中，源码明确说明它只能降低意外泄漏，不能阻止同一 OS 用户下的进程同时读取并解密。

这是一套完整但维护面很大的自有实现，并不是 z-pet 想寻找的长期卸责方案。

来源：

- [内置 provider catalog 与 OpenBitFun overlay](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;dd1385940bed766e662669d411941ad2a7b8ca31&#47;src&#47;crates&#47;assembly&#47;core&#47;src&#47;infrastructure&#47;ai&#47;provider_catalog.rs)
- [subscription auth 模块](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;dd1385940bed766e662669d411941ad2a7b8ca31&#47;src&#47;crates&#47;adapters&#47;ai-adapters&#47;src&#47;subscription_auth&#47;mod.rs)
- [subscription auth store](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;dd1385940bed766e662669d411941ad2a7b8ca31&#47;src&#47;crates&#47;adapters&#47;ai-adapters&#47;src&#47;subscription_auth&#47;store.rs)
- [macOS prompt-free credential vault](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;dd1385940bed766e662669d411941ad2a7b8ca31&#47;src&#47;crates&#47;services&#47;services-core&#47;src&#47;credential_vault.rs)

### ACP external agent

OpenBitFun 的另一条路线是启动外部 ACP agent。当前内置 profile 包括：

- `opencode acp`；
- OpenBitFun 提供 bridge、用户安装 harness 的 DeepSeek Harness；
- `omp acp`（Oh My Pi）；
- `@agentclientprotocol/claude-agent-acp`；
- `@agentclientprotocol/codex-acp`。

在这条链路里，OpenBitFun 主要负责进程生命周期、ACP session、权限 UI 和模型 / mode selector。DSH profile 源码特别注明 model 与 API key 留在 DSH 中，OpenBitFun 不保存两者。对已有 CLI 登录的 agent，同样可以复用 agent 自己的账号状态。

但当前 OpenBitFun ACP client 初始化仍声明 `ProtocolVersion::V1`，没有使用 ACP v2 新增的 `authMethods`、`auth/login` 和 `auth/logout`。也就是说，它今天主要依赖“外部 CLI 已登录”或显式进程环境，而不是由 OpenBitFun 统一驱动登录流程。

来源：

- [内置 ACP clients](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;dd1385940bed766e662669d411941ad2a7b8ca31&#47;src&#47;crates&#47;interfaces&#47;acp&#47;src&#47;client&#47;builtin_clients.rs)
- [ACP client manager 与 v1 initialize](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;dd1385940bed766e662669d411941ad2a7b8ca31&#47;src&#47;crates&#47;interfaces&#47;acp&#47;src&#47;client&#47;manager.rs)

## Pi：协议与 OAuth 可复用，持久化刻意留给宿主

调查版本：`@earendil-works/pi-ai` / `pi-agent-core` 0.85.1，源码 commit [`71dca871bc80`](https://github.com&#47;earendil-works&#47;pi&#47;tree&#47;71dca871bc80)

Pi 需要区分底层 `pi-ai` 和完整 coding agent：

- `pi-ai` 自带约 30 个 provider 注册项及 OpenAI Completions、OpenAI Responses、Anthropic Messages、Google Generative AI 等 wire protocol；
- Pi coding agent 支持 ChatGPT Codex、Claude Pro / Max、GitHub Copilot、xAI 等 OAuth 登录，也支持 API key；
- coding agent 把凭据写入 `~/.pi/agent/auth.json`，文件模式为 `0600`，内容仍是可被同一用户读取的 JSON；
- `pi-ai` 的默认 `CredentialStore` 只是内存 store，源码明确要求应用注入持久化实现；OAuth refresh 通过 store 的原子 `modify()` 做并发保护。

因此，嵌入 `pi-ai` 可以把协议、provider 目录和 OAuth payload / refresh 算法交给 Pi，但 z-pet 仍需决定：凭据放在哪里、如何写入、如何不回传秘密、如何锁定 refresh，以及 UI 如何表示登录状态。运行完整 Pi / Oh My Pi 并通过 ACP 连接，才会进一步把这些责任交给外部 harness。

来源：

- [Pi provider 与认证文档](https://github.com&#47;earendil-works&#47;pi&#47;blob&#47;71dca871bc80&#47;packages&#47;coding-agent&#47;docs&#47;providers.md)
- [`pi-ai` CredentialStore contract](https://github.com&#47;earendil-works&#47;pi&#47;blob&#47;71dca871bc80&#47;packages&#47;ai&#47;src&#47;auth&#47;credential-store.ts)
- [coding agent file-backed auth storage](https://github.com&#47;earendil-works&#47;pi&#47;blob&#47;71dca871bc80&#47;packages&#47;coding-agent&#47;src&#47;core&#47;auth-storage.ts)
- [Pi provider registry](https://github.com&#47;earendil-works&#47;pi&#47;blob&#47;71dca871bc80&#47;packages&#47;ai&#47;src&#47;providers&#47;all.ts)

## DeepSeek Harness：最清晰的“通用凭据层 + Pi adapter”示例

调查 commit：[`c291e7961a51`](https://github.com&#47;deepseek-ai&#47;deepseek-harness&#47;tree&#47;c291e7961a51)

DeepSeek Harness（DSH）没有把 provider 凭据字段散落在模型配置中，而是定义通用 credential seam：

- 普通 API key 在配置中只保存环境变量式 credential ref；值由 credential provider 按每次操作解析；
- OAuth 使用带 scope 的 opaque record；provider adapter 拥有 payload 格式，credential provider 只负责保存与并发原子更新；
- 远程 UI 的读接口只返回 `configured`、来源和可写状态，不返回 secret value；secret 只允许沿写方向进入；
- 默认 local provider 使用 `~/.dsh/.credentials.yaml`，并定义 process env、stored file、project `.env`、harness-home `.env` 的优先级；文档明确承认同一 OS 用户运行的 agent tool 仍能读取该文件。

它的 `llm-pi-ai` adapter 将 DSH credential records 映射为 Pi `CredentialStore`：DSH 负责通用持久化与产品 contract，Pi 负责 OAuth 结构、刷新和 provider 协议。这是 z-pet 若暂时继续嵌入 Pi 时最值得复用的设计，但它仍然没有让宿主摆脱“保存秘密”这件事。

来源：

- [DSH credential subsystem](https://github.com&#47;deepseek-ai&#47;deepseek-harness&#47;blob&#47;c291e7961a51&#47;docs&#47;subsystems&#47;credentials.md)
- [local credential provider](https://github.com&#47;deepseek-ai&#47;deepseek-harness&#47;blob&#47;c291e7961a51&#47;packages&#47;credentials&#47;credentials-local&#47;README.md)
- [`llm-pi-ai` adapter](https://github.com&#47;deepseek-ai&#47;deepseek-harness&#47;blob&#47;c291e7961a51&#47;packages&#47;llm&#47;llm-pi-ai&#47;README.md)
- [DSH 到 Pi CredentialStore 的桥接](https://github.com&#47;deepseek-ai&#47;deepseek-harness&#47;blob&#47;c291e7961a51&#47;packages&#47;llm&#47;llm-pi-ai&#47;src&#47;auth.ts)

## 其他主流 Harness

### OpenCode

OpenCode 使用 AI SDK provider packages 和 Models.dev 覆盖大量 provider，但仍维护几十个 provider plugin、认证流程、endpoint 特例和兼容修正。稳定文档写明 `/connect` 将 key 保存到 `~/.local/share/opencode/auth.json`；当日 `dev` 分支已出现 SQLite credential table，说明存储层正在迁移，不能把某一种格式当成长期公共 contract。

它的 ACP 模式是明确且正式的：`opencode acp` 作为 stdio JSON-RPC 子进程运行，外部 client 不必理解下游 provider。官方也说明 ACP 下 OpenCode 配置中的工具、MCP、agent 和权限系统仍然有效。

来源：

- [OpenCode providers 文档](https://opencode.ai&#47;docs&#47;providers&#47;)
- [OpenCode ACP 文档](https://opencode.ai&#47;docs&#47;acp&#47;)
- [provider plugins](https://github.com&#47;anomalyco&#47;opencode&#47;blob&#47;df23b7f9488a38e6f8064a0739d4f8cde86d7cfb&#47;packages&#47;core&#47;src&#47;plugin&#47;provider.ts)
- [Models.dev catalog](https://github.com&#47;anomalyco&#47;opencode&#47;blob&#47;df23b7f9488a38e6f8064a0739d4f8cde86d7cfb&#47;packages&#47;core&#47;src&#47;models-dev.ts)

判断：作为外部 ACP agent 时，OpenCode 能替 z-pet 接管 provider 与登录；把其 AI SDK 层嵌入 z-pet，则仍会留下 credential store 和 provider plugin 维护。

### Aider

Aider 把 provider 调用和模型 metadata 大量委托给 LiteLLM，自己通过环境变量、命令行参数和 `.env` 接收凭据，没有面向普通桌面用户的 secret manager。这是 wire protocol 维护最少的 CLI 模式之一，但其代价是把凭据 UX 和安全责任交给用户 / shell，而不是解决它。

来源：

- [LiteLLM 依赖](https://github.com&#47;Aider-AI&#47;aider&#47;blob&#47;5dc9490bb35f9729ef2c95d00a19ccd30c26339c&#47;requirements.txt)
- [Aider LLM adapter](https://github.com&#47;Aider-AI&#47;aider&#47;blob&#47;5dc9490bb35f9729ef2c95d00a19ccd30c26339c&#47;aider&#47;llm.py)
- [模型与 credential environment 校验](https://github.com&#47;Aider-AI&#47;aider&#47;blob&#47;5dc9490bb35f9729ef2c95d00a19ccd30c26339c&#47;aider&#47;models.py)

### Goose

Goose 的 secret 读取顺序是 process env、系统 keyring、`~/.config/goose/secrets.yaml` fallback；同时用 declarative JSON provider definitions 覆盖大量 OpenAI / Anthropic / Ollama-compatible 服务。这个设计压缩了兼容 provider 的代码量，但核心 wire format、OAuth token cache 和特殊 provider 仍由 Goose 维护。

来源：

- [Goose config 与 secret precedence](https://github.com&#47;block&#47;goose&#47;blob&#47;50666ae0b9a51e260b52b7efbab2e4e020346e94&#47;crates&#47;goose&#47;src&#47;config&#47;base.rs)
- [provider architecture](https://github.com&#47;block&#47;goose&#47;blob&#47;50666ae0b9a51e260b52b7efbab2e4e020346e94&#47;crates&#47;goose-providers&#47;README.md)
- [declarative providers](https://github.com&#47;block&#47;goose&#47;blob&#47;50666ae0b9a51e260b52b7efbab2e4e020346e94&#47;crates&#47;goose-providers&#47;src&#47;declarative.rs)

### Roo Code

Roo Code 在 VS Code 中使用 `ExtensionContext.secrets` 保存大量 provider secret，读取后在内存中与 provider settings 合并；独立 CLI shim 的 fallback 则是 `0600` 明文 JSON，并显式警告未加密。它仍然拥有大量 first-party provider handler，因此宿主 secret store 改善了保存方式，却没有减少协议维护面。

来源：

- [VS Code secret/config boundary](https://github.com&#47;RooCodeInc&#47;Roo-Code&#47;blob&#47;b867ec9145750d0ae1ff7f02d35406e9bf2a0b16&#47;src&#47;core&#47;config&#47;ContextProxy.ts)
- [first-party provider handlers](https://github.com&#47;RooCodeInc&#47;Roo-Code&#47;blob&#47;b867ec9145750d0ae1ff7f02d35406e9bf2a0b16&#47;src&#47;api&#47;providers&#47;index.ts)
- [CLI SecretStorage fallback](https://github.com&#47;RooCodeInc&#47;Roo-Code&#47;blob&#47;b867ec9145750d0ae1ff7f02d35406e9bf2a0b16&#47;packages&#47;vscode-shim&#47;src&#47;storage&#47;SecretStorage.ts)

### OpenHands / Agent Canvas

OpenHands 当前产品同样采用双轨：内置 OpenHands agent 继续通过 LiteLLM、LLM profile 和 Agent Server secret 管理 provider；Agent Canvas 也可以启动 Claude Code、Codex、Gemini 等 ACP agent。外部 agent 自己管理 LLM、工具和执行，Agent Server 管理子进程；已有 CLI 登录可以直接复用 provider 自己的 credential file / keychain，API key fallback 则作为指定名称的全局 secret 注入子进程环境。

来源：

- [OpenHands / Agent Canvas README](https://github.com&#47;OpenHands&#47;OpenHands&#47;blob&#47;28464621d879e3e9b3ceeae9d70a71d96da6212d&#47;README.md)
- [ACP agents 与凭据边界](https://docs.openhands.dev&#47;openhands&#47;usage&#47;agent-canvas&#47;acp-agents)
- [内置 agent 的 LLM settings](https://docs.openhands.dev&#47;openhands&#47;usage&#47;settings&#47;llm-settings)

判断：OpenHands 与 OpenBitFun 独立得出了相同架构——内置 agent 提供完全控制，外部 ACP agent 提供真正的 provider / 登录卸责。

## ACP v2 能覆盖什么

调查 spec commit：[`ada6b108389a`](https://github.com&#47;agentclientprotocol&#47;agent-client-protocol&#47;tree&#47;ada6b108389a63a2625298f2be3eacde33a1d8c5)

ACP v2 已经不只是 prompt stream：

- initialize 时 agent 声明 `authMethods`；client 可调用 `auth/login` 与 `auth/logout`；
- terminal auth method 允许 client 用同一 agent 程序启动交互式登录，完成后重新连接和 initialize，secret 不必穿过 ACP；
- session config options 由 agent 声明 model、mode、thought level 等 selector，client 只渲染和设置；
- stdio JSON-RPC 规定 stdout 只承载协议，stderr 用于日志；
- session 具备 new、list、resume、close、prompt、cancel 与 update 生命周期。

来源：

- [ACP v2 authentication](https://agentclientprotocol.com&#47;protocol&#47;v2&#47;authentication)
- [ACP v2 initialization](https://agentclientprotocol.com&#47;protocol&#47;v2&#47;initialization)
- [ACP v2 session config](https://agentclientprotocol.com&#47;protocol&#47;v2&#47;session-config-options)
- [ACP v2 transports](https://agentclientprotocol.com&#47;protocol&#47;v2&#47;transports)

ACP 能让 z-pet 不理解 provider OAuth payload、refresh token 或 model catalog。但协议只定义协作边界，不会自动解决：agent 可执行文件的安装与升级、供应链校验、子进程沙箱、工具审批、资源占用，以及某个 agent 对 ACP v2 能力是否完整实现。

## 对 z-pet 的建议边界

### 推荐目标

```text
z-pet
  ├── 拥有：persona、会话展示、长期记忆、AiChatEvent、PetActionIntent
  ├── 拥有：AI 连接、凭据 UI、secure store、删除 / 迁移 / 脱敏
  ├── 拥有：Pi 进程生命周期、取消、错误归一化
  ├── 拥有：桌宠动作建议 contract 与最终 runtime 授权
  └── Pi Models / Agent Core adapter
        ├── Pi 拥有：provider / model catalog
        ├── Pi 拥有：API wire protocol 与兼容修正
        ├── Pi 拥有：OAuth payload、login / refresh / toAuth
        └── z-pet CredentialStore adapter：持久化 opaque credential
```

这条边界接受一个事实：只要连接设置、账号状态和数据删除发生在 z-pet 产品里，凭据管理就是 z-pet 应承担的责任，不能真正剥离。但 provider-specific credential 结构和认证算法不必由 z-pet 实现；Pi `CredentialStore` contract 允许 z-pet 只保存 type-tagged opaque record，并让 Pi 在原子 `modify()` 内刷新。

Pi store 以 provider 为键，z-pet 则允许同 provider 多连接。实现时应为当前 connection 建立 scoped store view，把 Pi 的 `providerId` 映射到 `ai-connection:<connectionId>`，而不是把整个应用压成“一家 provider 只能登录一个账号”。

### 不应一并交出的职责

Pi 负责模型执行，不负责桌宠产品语义：

- persona、上下文投影和记忆选择仍由 z-pet 在每轮请求前装配；
- z-pet 向 Pi 注册 provider-neutral 的 `suggest_pet_action`，Pi 只返回结构化 tool event；
- `PetActionIntent` 仍经过 suite binding、allowlist、fallback、cooldown 和 runtime 裁决；
- thinking、错误反馈和 assistant emoji 路由仍由 z-pet 本地产生；
- Pi 或 provider 不能直接访问 Pet Runtime，也不能把 provider 原始 tool payload 传入运行时。

### 建议推进顺序

1. 冻结新的 native provider wire adapter；已有 native / Pi OpenCode Go 路线继续作为兼容与回滚能力。
2. 把 Pi worker 从直接 `streamSimple` + 手工 model 改为 `Models` provider abstraction，先保持现有 OpenCode Go 行为等价。
3. 实现 connection-scoped Pi `CredentialStore` adapter：typed API key、opaque OAuth record、原子 `modify`、只读状态和删除；前端不获得 secret payload。
4. 将连接测试、auth 状态与模型发现迁到同一个 Pi Models 边界，消除“聊天走 Pi、设置走 native”的双协议维护。
5. 将 `suggest_pet_action` 作为受控 Pi Agent Core 工具接入，验证不同 provider 的结构化动作事件都归一化为相同 `PetActionIntent`。
6. 按 provider / capability 验收后逐项删除重复 native 实现；Pi 未覆盖的图片或协议能力继续走现有 fallback，不做一次性重写。

## 最终判断

外部调查说明了技术上存在两种卸责层级，但产品边界决定 z-pet 不能采用最彻底的那一种：

> z-pet 必须维护凭据的产品、安全与持久化边界，也必须维护聊天和桌宠动作语义；provider model catalog、wire protocol、OAuth payload 和 token refresh 则交给 Pi。

因此，ZP-2026-0022 的 Pi 集成不是窄路由的终点，而是统一模型执行边界的起点。下一阶段应扩大 Pi abstraction、补齐 z-pet 自有通用 credential store，而不是建设 ACP client 或继续增加 native provider parser。

## 局限

- 结论是 2026-09-14 的源码快照。OpenCode credential storage 和 ACP 实现都在快速变化。
- 未在本轮安装并登录每一个外部 harness，也未消耗真实 provider 配额；调查验证的是源码边界和公开协议，不是端到端性能。
- ACP v2 的调查结论仅保留为外部生态事实；它不再是普通桌宠聊天的推荐实现。
- 本报告不批准新的运行时依赖、凭据迁移、默认 backend 变更或公开发行。
