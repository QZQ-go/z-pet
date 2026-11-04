# Pi Provider 与凭据职责边界

- Status: accepted
- Date: 2026-09-14
- Deciders: qzq
- Sources: [ZP-2026-0022](../../tasks/done/ZP-2026-0022-pi-integration-readiness.md)、[开源 Harness 的 Provider 与凭据边界调查](../../material/reports/open-source-harness-provider-credential-boundary-research-2026-09.md)、本次用户确认

## Context

ZP-2026-0022 已经把 Pi AI / Agent Core 作为 macOS 可选执行组件正式接入，但当前只覆盖 OpenCode Go 的窄文本路由。z-pet 仍自行保存 API key、发现模型、测试连接，并维护 OpenAI Responses、OpenAI-compatible Chat Completions、Anthropic Messages 和 Gemini GenerateContent 等协议实现。

继续扩大这套实现会让 z-pet 长期跟随 provider 的 wire protocol、SSE 方言、tool call、模型目录、OAuth 和 token refresh 变化。完整外部 Harness / ACP 可以把这些责任整体移出应用，但它同时接管 agent session、工具和执行语义，不符合桌宠聊天对人格、上下文、结构化动作建议与受控动作组反馈的核心要求。

Pi 0.85.1 已提供更合适的中间边界：provider 在 Pi 中拥有 model catalog、auth resolution、OAuth login / refresh 和 stream behavior；`Models` 负责路由；宿主通过小型 `CredentialStore` contract 提供持久化。Pi Agent Core 同时允许 z-pet 注入自己的 `suggest_pet_action` 工具并接收结构化 tool call，而不让 Pi 直接操作 Pet Runtime。

因此需要明确区分“z-pet 必须拥有的产品 / 安全责任”和“可以交给 Pi 的 provider 私有实现”。

## Decision

z-pet 继续拥有桌宠聊天产品框架与凭据边界；Pi 成为首选的模型执行、provider 协议和 provider 认证实现。ACP 或完整外部 coding harness 不作为普通桌宠聊天的核心后端。

### 职责划分

| 职责 | 所有者 | 说明 |
| --- | --- | --- |
| 会话、轮次、标题、历史、persona、上下文和记忆策略 | z-pet | 这些共同定义“用户正在和哪只桌宠相处” |
| thinking、emoji、结构化动作建议、`PetActionIntent`、动作组映射与最终执行 | z-pet | 模型只能建议，Dispatcher / Scheduler / Orchestrator / Runtime 保持最终权威 |
| AI 连接、用户可理解的登录 / Key 设置、凭据状态、删除、迁移和日志脱敏 | z-pet | 这是桌面产品必须承担的用户数据与安全责任 |
| 凭据持久化、connection scope、并发修改和 secret backend | z-pet | 不依赖 Pi 的 CLI `auth.json`，不把凭据交给 UI 或套组 |
| provider / model catalog、动态 model refresh、能力 metadata | Pi | z-pet 只选择并验收其中一个受支持子集 |
| provider API wire protocol、SSE、tool-call 方言和兼容修正 | Pi | z-pet 不再按 provider 重复实现 HTTP payload 与 stream parser |
| API key resolution、OAuth login / refresh / `toAuth` 和 provider-specific credential payload | Pi | z-pet 将 OAuth record 当作 opaque typed secret 持久化，不解释其内部字段 |
| Pi 事件到 `AiChatEvent` / `PetActionIntent` 的转换、预算、取消和进程回收 | z-pet Pi adapter | 这是稳定产品 contract 与第三方执行库之间的薄边界 |

### Pi 接入形态

正式多 provider 路线使用 Pi 的 `Models` 与 provider factory / `builtinModels()`，不再直接导入某个 `api/*` 实现并手工构造 `provider`、`api` 和 endpoint。聊天使用 `models.streamSimple` 作为 Pi Agent Core 的 stream function，由 Pi 在请求时解析 auth 并选择 wire implementation。

z-pet 只承诺经过自身能力与真实网络验收的 Pi provider / model 子集。Pi SDK 中存在某个 provider 不等于 z-pet 已经支持它；但新增支持默认应通过注册、能力门控和验收完成，不再复制其协议 adapter。

连接测试、认证状态和模型发现应逐步改用同一 Pi `Models` 实例的 `checkAuth()`、`getAuth()`、`refresh()` 与 catalog，避免出现“聊天走 Pi、设置页仍走另一套 native 协议”的双事实源。

### 凭据模型

凭据管理不能从 z-pet 剥离，因为连接由 z-pet 创建、状态由 z-pet 展示、secret 由用户在 z-pet 的产品表面输入或登录获得，且套组导出、日志和 Pet Runtime 的隔离责任仍属于 z-pet。

但是 z-pet 不维护 provider-specific OAuth schema 和 refresh 算法。实现一个适配 Pi `CredentialStore` 的通用 typed secret store：

- API key 使用通用 `api_key` record；
- OAuth / subscription credential 作为 Pi 定义的 opaque record 保存；
- 前端只读取 `configured`、credential type、来源和错误状态，不能读回 secret payload；
- `modify(providerId, fn)` 必须在当前连接范围内串行、原子地完成，使 Pi 的 refresh token rotation 不会被并发请求覆盖；
- 删除、迁移、失败保留和重新登录遵从 Pi auth contract，但由 z-pet 提供产品 UI 与审计边界。

Pi 的 `CredentialStore` 以 provider 为键，而 z-pet 允许同一 provider 存在多条连接。adapter 必须绑定当前 `connectionId`，把 Pi 看到的 `providerId` 映射到 `ai-connection:<connectionId>` 的 typed secret record；不能把 Pi 的“一 provider 一 credential”直接升级为 z-pet 全局数据模型。

secret backend 是 z-pet 的长期基础设施。目标是在可用平台优先使用 OS secure credential storage；当前 `0600` 本机文件可在迁移期或显式 fallback 中继续存在，但必须承认同一 OS 用户进程可以读取，不能把文件权限描述成加密或强隔离。OAuth refresh token 不得进入普通 preferences、聊天数据库或套组数据。

2026-10-26 后续裁决（2026-11-03 同步）：[ZP-2026-0085](../../tasks/done/ZP-2026-0085-ai-credential-ipc-and-lifecycle-hardening.md#维护者安全裁决与平台实测2026-10-26)已由维护者接受本机文件作为默认后端，不默认采用系统钥匙串，并接受 Windows 明文 + 用户目录 ACL 的风险文案；Linux 明确不受支持。上段“优先 OS secure storage”不再作为当前默认后端的实施要求。凭据归属、connection scope、脱敏与可恢复原则继续有效；系统存储或加密文件若要引入，应单独立项并采用用户显式触发、备份与可回滚迁移。这不表示 OAuth / typed record 已实现，也不替未来 OAuth 路线作安全验收。

2026-11-03 范围收尾：维护者接受[0036 调查](../../material/reports/zp-0036-scope-reassessment-2026-11-03.md)，取消无具体 provider 的通用 OAuth / 安全存储整包实施承诺，将 [0036](../../tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md)归档为 invalid；已交付成果由 0129 / 0085 承接。未使用的明文解析 IPC 作为 [0165](../../tasks/verifying/ZP-2026-0165-ai-plaintext-credential-ipc-retirement.md)独立处理。OAuth 以真实 provider / 账号场景触发新任务，typed record 与宿主刷新 broker 随完整路线实现；系统存储按独立安全需求评估。职责归属与 secret 隔离原则不变，本节目标不能解释为这些能力已经上线。

### 桌宠动作反馈

Pi 负责让模型产生文本与结构化 tool call，不负责决定桌宠最终如何表现。z-pet 向 Pi Agent Core 注册 provider-neutral 的 `suggest_pet_action` 工具，其参数只包含稳定动作语义；Pi tool event 转换为 `PetActionIntent` 后仍经过现有 allowlist、suite trigger binding、fallback、cooldown 和 runtime 裁决。

thinking lifecycle、本地错误反馈和 assistant emoji 路由继续由 z-pet 产生。任何 provider 是否原生支持 tool calling 由 Pi model capability 与 z-pet route policy 共同门控；不支持时仍保持文本聊天和已有本地反馈，不用恢复 provider-specific parser。

### Native 路线处置

冻结新的 z-pet native provider wire adapter。现有 native / `rust-genai` 路线作为迁移期回滚和 Pi 尚未覆盖能力的兼容实现保留；只有在 Pi 路线完成对应 provider 的文本、图片、动作 tool、连接测试、模型发现、取消和错误验收后，才逐项移除重复实现。

若 Pi 长期缺少某项 z-pet 必需能力，可以提交一个有明确范围的例外决策；不能因为单个缺口重新默认走向“所有 provider 都由 z-pet 实现”。

2026-09-28 落实：[ZP-2026-0080](../../tasks/done/ZP-2026-0080-native-ai-legacy-adapter-retirement.md) 裁决旧 HTTP adapter 作为迁移期兼容层暂留。保留 SDK 会改写的模型 ID 与默认关闭的非流式桌宠动作工具，收紧过宽排除，补齐 Gemini 命令入口、固定分流原因与取消回归。此结论不将 native 升格为永久 provider 实现；后续 SDK / Pi 补齐能力或产品明确取消切片时，按实际 wire 与应用契约验收后逐项删除。

## Consequences

- z-pet 接受凭据产品、安全和持久化是自身应做的基础设施，不再以“避免麻烦”为目标把它交给外部 CLI。
- z-pet 不接受 provider wire protocol 是自身核心竞争力；这部分跟随锁定的 Pi 版本、上游升级和本项目 provider 验收矩阵。
- Pi worker 协议需要从“每请求传一个 API key”升级为 connection-scoped credential broker，支持 typed record、原子 `modify`、登录交互和状态查询。
- Pi worker 需要改用 `Models` provider abstraction；当前硬编码 OpenCode Go / `openai-completions` 只是迁移起点。
- `suggest_pet_action` 进入 Pi Agent Core 后，桌宠动作仍不绕过现有应用级 contract，Pi 升级不能改变动作 token 或 runtime 权限。
- z-pet 需要承担 secure store 的跨平台行为、迁移、恢复和测试成本；这是用户数据所有权的必要成本。
- 项目需要锁定 Pi 版本、审查上游变更、维护 adapter contract tests 和少量真实 provider smoke tests，但不再维护每家 provider 的 payload / stream 实现。

## Alternatives

### ACP / 外部 Harness 作为默认聊天后端

不采用。ACP 的抽象对象是完整 agent，会把 session、工具、权限和执行环境一起带入。即使能够返回文本或 tool call，也不能自然表达 z-pet 对 persona、每轮上下文、动作建议、动作组反馈和 Pet Runtime 裁决的产品所有权，集成成本会转化为约束外部 agent 行为。

ACP 仍可作为未来高级工作模式或第三方 agent 驱动桌宠的可选集成，但不用于解决普通聊天的 provider 维护问题。

### z-pet 继续拥有全部 native provider 协议

不采用为默认方向。它能获得最大控制，但重复 Pi 已经维护的 provider catalog、auth 和 wire implementation，并把大量非差异化兼容工作变成永久成本。现有实现只作为迁移期 fallback。

### 完整采用 Pi coding-agent 与其 `auth.json`

不采用。它会造成 z-pet 连接设置与外部 CLI 配置双事实源，并让桌宠产品的数据删除、迁移、状态和安全边界依赖 Pi 的产品级目录结构。选择的是 `pi-ai` / `pi-agent-core` 库边界，不是 Pi CLI 的产品边界。

### 只支持单一云网关

不作为唯一方案。它能显著减少客户端维护，但会把开放 provider 选择转化为网关账号、计费、隐私和可用性依赖。网关可以作为普通 Pi provider 被支持，不改变本决策。
