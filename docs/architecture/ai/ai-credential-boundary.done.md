# AI Credential Boundary

> 状态：done
> 维护人：qzq
> 最后更新：2026-09-28
> 更新触发：新增 provider 凭据类型、API key 保存方式变化、套组导入导出规则变化、本机 profile / local credentials file / keychain / auth store 方案变化

## 职责

`AI Credential Boundary` 定义 LLM 聊天所需 API key、token 和账号凭据在 `z-pet` 中的保存、读取和隔离边界。

它的核心结论是：**AI 凭据只属于当前用户本机，不属于桌宠套组，也不属于聊天 UI 或运行时。**

这篇文档固定长期数据归属和访问路径，避免把 key 混入可导出的 suite data。当前默认 Tauri 桌面端把 API key 写入用户目录下的本机凭据文件 `~/.zpet/credentials.json`，并把该文件视为 credential-scoped secret store：它不会触发 macOS Keychain 授权，但文件内包含敏感明文，必须依赖用户目录与文件权限保护。旧的系统 keychain command 仍保留为兼容/迁移能力，不是当前默认后端。

## 数据分类

AI 相关数据必须拆成三类。

### Shareable Persona Data

可随桌宠套组切换、复制和导出的非敏感配置：

- 桌宠名字
- 性格设定
- 说话风格
- 角色提示词
- 非 provider 绑定的回复能力倾向
- 与这只桌宠表现相关的非敏感行为偏好

这些数据定义“这只桌宠是谁”，属于 suite-scoped data。

### Local Provider Settings

只属于当前设备的非密钥连接设置：

- provider 是否启用
- provider 排序或最近使用记录
- OpenAI-compatible endpoint base URL
- 本机代理或网关的非敏感开关
- 当前设备默认 provider / model

这些数据可以进入 app-scoped preferences，但不应随 suite export 分享。

### Local Credentials

必须留在本机凭据边界的敏感信息：

- AI connection API key
- access token
- refresh token
- OAuth account credential
- 私有代理认证信息
- 本机私有路径或环境相关 secret
- 用户未明确选择分享的私密上下文

这些数据不得进入桌宠套组、`.zpet` package、控制台表单草稿、运行时 config、日志或错误消息。

## Credential Store

当前实现提供独立的 credential store，而不是复用普通 suite 或 preferences JSON。

credential store 的职责是：

- 按 credential ref 保存、读取、删除本机凭据；当前应用保存的 key 使用 `ai-connection:<connectionId>`，旧 provider id key 仅作为兼容 fallback
- 给 AI Gateway 提供最小读取接口
- 给设置表面提供连接状态，例如已连接、缺少凭据、凭据无效
- 支持凭据更新后通知 AI Gateway 刷新连接状态
- 避免把明文 key 传给不需要它的模块

### Bootstrap 与降级语义（ZP-2026-0084）

settings store 与 credential store 的解析统一由 `src/ai/ai-persistence-bootstrap.ts` 承接：Tauri 桌面读取 AppLocalData canonical（`ai-settings.json` + `~/.zpet/credentials.json`），加载失败或超时进入显式 degraded（`timeout` / `load-failed`），各消费表面（控制台 AI 设置、聊天就绪、故事就绪、备份的 AI 部分）显示只读 / 可重试状态，不得静默回退 WebView localStorage 或内存实现伪装可用；超时后的晚到成功结果会恢复 ready 并通知订阅者。纯浏览器 demo 走显式 browser-local（localStorage 设置 + 内存凭据，易失），不是桌面事实源。生产代码路径禁止隐式创建内存 credential store，由 `src/ai/ai-persistence-boundary.test.ts` 静态边界检查守护。窗口内各消费者通过 `getDefaultAiPersistenceBootstrap()` 共享同一组已解析的 store，不再各自创建第二份持久化实例。

Tauri 侧默认本机文件凭据能力封装在 Tauri 命令后面：`ai_read_local_credentials`、`ai_write_local_credentials`。前端模块只应调用“保存 / 删除 / 检查连接状态 / 发起聊天”这类意图接口，不应长期持有明文 key。`ai_get_credential`、`ai_set_credential`、`ai_delete_credential` 是 legacy keychain command，仅用于后续迁移或兼容场景。

第一阶段已原生拥有的 provider 请求由 Tauri-side `ai_complete_text_chat` 执行，Rust command 在发起 OpenAI Responses API、OpenAI-compatible chat-completions、Anthropic Messages API 或 Gemini GenerateContent 请求时从 `~/.zpet/credentials.json` 读取当前连接 credential ref 对应的明文 key；如果连接级 key 缺失，才回退读取旧 provider id key。这个风险只在本机桌面应用内接受，不能扩大到 Chat UI、Control Surface、Pet Runtime、日志、套组导出或普通 preferences。Gemini native 路线通过当前连接 credential ref 取 key，并通过 `x-goog-api-key` header 发送。连接诊断和聊天失败诊断都只能返回脱敏 origin、`apiFormat`、endpoint kind、credential source、HTTP status、错误类别和失败阶段；provider 原始 body、Authorization header、API key 和完整请求 payload 不能进入 UI、聊天历史或诊断导出。后续如果 executor 迁移到 sidecar、系统 keychain 或其他隔离执行边界，credential store 的外部契约不应变化。

聊天就绪预检使用 `ai_has_chat_credential`，复用相同连接级 / 旧 provider 本机查找，只返回 boolean；异常统一为 `credential-unavailable`。它不联网、不证明 Key 有效，也不把明文凭据返回聊天 UI。无需 Key 或可选 Key 的服务由预设策略跳过必需凭据判断。

## Access Rules

长期访问规则如下：

| 模块 | 能否读取明文凭据 | 说明 |
|---|---:|---|
| AI Gateway provider adapter / Tauri native command | 可以 | 仅在发起 provider 请求时读取 |
| AI Gateway executor | 有限制 | TypeScript 侧只输出应用级事件；默认 OpenAI-compatible 请求交给 Tauri command |
| Credential settings surface | 有限制 | 可以接收用户输入和发起保存，不应持久持有 |
| 原生应用备份命令 | 有限制 | 用户显式勾选后，只在原生侧加解密所选连接凭据，不向备份 UI 返回明文 |
| Pet Runtime | 不可以 | 只消费应用级 AI event |
| Control Surface / Chat UI | 不可以 | 只展示连接状态和错误类别 |
| Pet Suite import/export | 不可以 | 导入导出必须排除 credential-scoped data |
| Action Editor / Gallery | 不可以 | 与 provider 凭据无关 |

如果某个模块需要知道“当前 AI 连接是否可用”，credential store 应返回状态枚举，而不是返回 key 本身。

## Environment Variables

开发者或高级用户可以通过环境变量提供凭据，例如：

- `OPENAI_API_KEY`
- `ANTHROPIC_API_KEY`
- `GOOGLE_GENERATIVE_AI_API_KEY`
- `GEMINI_API_KEY`
- `OPENROUTER_API_KEY`
- `OPENAI_COMPATIBLE_API_KEY`

环境变量应被视为 credential source，而不是 suite config。应用可以读取它们来建立连接状态，但不得把环境变量值写入套组、导出包、日志或普通 preferences。

如果同一 provider 同时存在连接级本机凭据、旧 provider id 本机凭据和环境变量，具体优先级应由 AI Gateway 固定并保持可解释。当前优先级是：`ai-connection:<connectionId>` 显式保存的凭据优先，其次旧 provider id key 作为迁移 fallback，其次读取 provider catalog 声明的环境变量，最后返回 missing credential。OpenAI-compatible native chat 路径也接收当前连接 credential ref，由 Tauri command 在本机文件中解析连接级 key 并兼容旧 `openai-compatible` key。OpenCode 的本机 auth store 不属于 z-pet credential boundary；如果未来需要参考 OpenCode 配置，也只能作为用户显式触发的一次性导入。

真实 API key 不得明文出现在源码、测试、桌宠套组、导出包、日志或文档中。示例、fixture 和截图也只能展示变量名或脱敏状态，不能包含看起来像真实密钥的占位字符串。用户显式选择的加密应用备份例外见下节。

## Import / Export Behavior

维护者于 2026-09-20 确认新增一种应用级 `.zpetbackup`：默认不读取/导出凭据；勾选后必须用密码加密所选连接的本机 Key，由原生备份命令处理，公开配置与套组均不包含 Key。普通 `.zpet` 不适用此例外。导入连接使用独立 ref，不能借用目标机器已有 provider 或环境凭据；详见 [应用备份边界](../state/app-backup.done.md)。

导出桌宠套组时必须排除：

- API key
- access token
- refresh token
- OAuth account credential
- 本机私有路径
- provider 代理认证信息
- 用户未明确选择分享的私密上下文

导入桌宠套组时，套组不得携带具体 provider / model / baseURL 配置；如果本机缺少 AI 连接设置，应用应进入可恢复状态：

- 套组仍可导入
- 桌宠仍可运行非 AI 能力
- 聊天入口提示需要补充本机 AI 连接设置
- 不要求导入包携带原作者密钥

## Logging and Error Redaction

任何 AI 相关日志必须默认脱敏。

禁止记录：

- 明文 API key 或 token
- Authorization header
- provider 请求完整 headers
- 包含 key 的 base URL
- 用户未同意保存的私密上下文

允许记录：

- provider id
- model id
- 错误类别
- HTTP status code
- 是否发生限流、超时或缺少凭据
- 不包含敏感内容的 request id / session id

## Non-goals

本文档不定义：

- 云端密钥托管
- 多设备密钥同步
- 团队账号、组织级 provider 管理
- OpenClaw 或外部 agent gateway 的 token 协议

## Invariants

长期维护时必须守住以下规则：

- API key、token、账号凭据永远不属于桌宠套组
- 运行时、动作编辑和图库永远不能读取明文 AI 凭据
- 导入别人分享的套组不能要求包内携带密钥
- 缺少凭据是可恢复状态，不是套组损坏
- 错误展示和日志必须使用脱敏后的错误类别
- credential store 是 AI Gateway 的依赖，不是 UI 的全局变量
- native chat 凭据来自应用保存到 `~/.zpet/credentials.json` 的连接级 `ai-connection:<connectionId>` key，并兼容旧 provider id key；OpenCode `auth.json` 不应作为 z-pet 默认运行时凭据来源
- canonical 加载失败或超时必须显式降级（只读 + 可重试），不得隐式回退内存实现或 WebView localStorage（ZP-2026-0084）

## Related Docs

- `docs/architecture/ai/ai-gateway.done.md`
- `docs/architecture/ai/ai-provider-integration.done.md`
- `docs/architecture/state/pet-suite-profile-boundary.done.md`
- `docs/architecture/state/preferences-state.done.md`
- `docs/product/AI桌宠聊天产品说明.md`
