# AI Credential Boundary

> 状态：done
> 维护人：qzq
> 最后更新：2026-11-28（ZP-2026-0181：AI 设置迁入用户 profile；此前为 ZP-2026-0165 退役单项明文解析 IPC）
> 更新触发：新增 provider 凭据类型、API key 保存方式变化、套组导入导出规则变化、本机 profile / local credentials file / keychain / auth store 方案变化

## 职责

`AI Credential Boundary` 定义 LLM 聊天所需 API key、token 和账号凭据在 `z-pet` 中的保存、读取和隔离边界。

它的核心结论是：**AI 凭据只属于当前用户本机，不属于桌宠套组，也不属于聊天 UI 或运行时。**

这篇文档固定长期数据归属和访问路径，避免把 key 混入可导出的 suite data。当前默认 Tauri 桌面端把 API key 写入用户目录下的本机凭据文件 `~/.zpet/credentials.json`，并把该文件视为 credential-scoped secret store：它不会触发 macOS Keychain 授权，但文件内包含敏感明文，依赖用户目录与文件权限保护。旧的系统 keychain command 与 `keyring` 依赖已移除；当前兼容的是文件内旧 provider id key，不是旧 keychain 后端。

本文的 `done` 描述已经落地的凭据归属与调用边界。配套的 [ZP-2026-0085](../../tasks/done/ZP-2026-0085-ai-credential-ipc-and-lifecycle-hardening.md) 已于 2026-10-26 完成维护者安全裁决：默认文件后端、Windows 明文 + 用户目录 ACL 风险文案、`pet-lab` 只写不读白名单三项均获接受，Windows ACL 与存储策略已实机核对，Linux 由维护者认定为不支持平台、不设权限门禁。同一 Windows 用户下的进程仍可读取明文，该边界由风险文案表达，不声称加密隔离。[ZP-2026-0036](../../tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md) 的组合目标于 2026-11-03 经维护者确认归档；存量明文 resolve IPC 已由 [ZP-2026-0165](../../tasks/done/ZP-2026-0165-ai-plaintext-credential-ipc-retirement.md) 退役，renderer 不再有任何读回已保存 secret 的命令。OAuth / typed secret / refresh broker 在明确 provider 与账号需求后重新立项，系统安全存储按独立安全需求评估，均不是当前已上线能力或默认实施前置。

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

### 凭据 IPC 与窗口边界（ZP-2026-0085）

Tauri 侧本机凭据能力只通过 intent 命令暴露，全部经参数校验（credential ref 白名单格式）与窗口 label 边界：

| 命令 | 语义 | 允许窗口 |
| --- | --- | --- |
| `ai_save_local_credential` | 单项保存（空白值等价删除该 ref） | pet-console、main（E2E 验收视图）、pet-lab（hatch provider 账号凭据维护；不可解析明文） |
| `ai_delete_local_credential` | 编辑时可仅清除当前连接并阻止旧 Key 回退，删除服务时可同时清理旧 provider id fallback key | 同上 |
| `ai_list_local_credential_refs` | 列出已配置 ref，永不返回明文值 | 同上 |
| `ai_has_chat_credential` | 存在性 boolean 预检 | 所有窗口 |
| `ai_get_credential_storage_health` | 只读存储策略 / Unix 权限位检查 / 风险提示 key，无 secret；Windows 不检测 ACL | 所有窗口 |

已移除的命令（批量明文读取 `ai_read_local_credentials`、整表写入 `ai_write_local_credentials`、单项明文解析 `ai_resolve_local_credential`、legacy keychain `ai_get_credential` / `ai_set_credential` / `ai_delete_credential`）不得回到 invoke handler 或命令策略；`src/ai/ai-provider-runtime-boundary.test.ts` 与 `src-tauri/src/commands/policy.rs` 各以静态检查守护。旧命令在 `authorize_command` 中走默认 `command-not-allowed` 拒绝；现存 intent 命令越权窗口仍返回 `ai-credential-window-not-allowed`。

pet-lab 的当前限制是窗口白名单与通用 ref 格式校验，并非只允许 hatch ref 的独立写权限；它也可枚举 ref，但没有明文解析入口。这一 mutation 授权范围已由 0085 于 2026-10-26 获得维护者确认，不应继续列为待批准项。

前端桌面路径使用 `createIntentAiCredentialStore`（`src/ai/ai-credential-store.ts`）：只维护“已配置 ref 集合”与写入意图，`getSnapshot` 永不暴露明文；`getCredential` 同步接口恒为 `undefined`。ZP-2026-0129 退役 WebView SDK 后，`createAiGatewayService` 的聊天和连接测试只读取凭据存在性，所有受支持桌面路线跨越原生凭据边界。ZP-2026-0165 之后前端 store 与 Tauri driver 都没有明文解析入口，需要 key 的请求只由原生侧读取；浏览器 demo 继续使用显式 memory store，不能代表桌面持久化实现。

至此 renderer 侧没有任何可从凭据文件读回已保存 secret 的 IPC：命令、命令策略分组、窗口白名单与前端转发层一并退役。这不改变用户手工输入 key 的既有事实——设置表单在保存时仍会短暂持有输入值并交给原生写入；也不表示本机凭据文件变成加密存储，同一用户下的进程仍可读取明文。边界收窄的是 IPC 读回路径，不是本地文件保护强度。

### 存储策略与系统钥匙串评估（ZP-2026-0085）

默认后端维持本机凭据文件 `~/.zpet/credentials.json` + 平台权限：

- macOS / Linux：目录 `0700`、文件 `0600`，每次读写路径强制收紧（含 symlink 拒绝与原子替换写入）；健康检查命令如实报告实测权限。
- Windows：无 Unix 权限模型，依赖用户 profile 的 NTFS ACL；同一用户下的进程可读取明文，UI（AI 设置 → 更多设置 → 本机凭据存储）显示该风险。当前健康检查只报告策略与风险标识，`directory_private` / `file_private` 返回 `None`，没有读取或验证实际 ACL。

系统钥匙串（macOS Keychain / Windows Credential Manager / Linux Secret Service）目前未接入，`keyring` 依赖已移除。0085 已于 2026-10-26 记录维护者接受默认本机文件后端的裁决；其历史评估考虑过 Linux 无 Secret Service 的环境和无确认迁移的回滚风险，最终平台范围另明确 Linux 不受支持。接受现行方案不代表文件权限与系统安全存储提供等同保护，也不代表 OAuth 长期 token 存储已获实现验收。

Windows 风险文案、pet-lab mutation 白名单及默认存储选择均已按 0085 收尾；Windows ACL 与存储策略有 2026-10-26 专项实测，Linux 权限负例按不支持平台关闭，不能写成已经实测通过。0036 的旧 secure backend / 迁移范围需按这项后续裁决解释，不能继续作为默认文件后端尚未获批的证据。未来若实施系统钥匙串或加密文件迁移，必须单独立项、由用户显式触发并保留原文件备份与回滚路径，禁止无确认删除已有凭据。

### Bootstrap 与降级语义（ZP-2026-0084）

settings store 与 credential store 的解析统一由 `src/ai/ai-persistence-bootstrap.ts` 承接：Tauri 桌面读取 `<profile>/data/settings/ai-settings.json` 与本机凭据文件：设置文件的绝对路径由原生 `user_profile_paths` 命令按用户 profile 解析后交给 plugin-store（ZP-2026-0181）；保存时 plugin-store 只提供缓存，文件由原生 `user_profile_write_settings` 以临时文件加改名原子提交（`src/ai/ai-settings-store-loader.ts`），各平台位置一致，不再落在 Tauri 的 AppData；凭据文件跟随用户目录下的 `.zpet`。分区合同见[用户 profile 存储](../state/user-profile-storage.done.md)。历史 `origin: "app-local-data"` 是桌面持久化模式标签，不代表所有 store 的目录。加载失败或超时进入显式 degraded（`timeout` / `load-failed`），各消费表面（控制台 AI 设置、聊天就绪、故事就绪、备份的 AI 部分）显示只读 / 可重试状态，不得静默回退 WebView localStorage 或内存实现伪装可用；超时后的晚到成功结果会恢复 ready 并通知订阅者。纯浏览器 demo 走显式 browser-local（localStorage 设置 + 内存凭据，易失），不是桌面事实源。生产代码路径禁止隐式创建内存 credential store，由 `src/ai/ai-persistence-boundary.test.ts` 静态边界检查守护。窗口内各消费者通过 `getDefaultAiPersistenceBootstrap()` 共享同一组已解析的 store，不再各自创建第二份持久化实例。

非设置窗口（pet-chat / pet-quick-input / pet-story）按窗口边界拿不到 `ai_list_local_credential_refs` 枚举（该命令只允许设置表面窗口）；ZP-2026-0093 起 intent store 的构造与 refresh 只把这一边界拒绝（`ai-credential-window-not-allowed`）当作预期结果容忍（本地 refs 集合为空），其他枚举失败（如凭据文件不可读）仍然抛出并触发 0084 的显性降级。这些窗口的聊天就绪凭据检查走原生 `ai_has_chat_credential`，实际请求再由原生宿主读 key，不依赖本地 refs 集合，也没有因此扩大任何 credential IPC 权限；此前无条件 await 枚举会让真实聊天窗口以 `load-failed` 降级（发行 E2E 捕获）。

Tauri 侧本机文件凭据能力封装在上一节的 intent 命令后面。前端模块只应调用“保存 / 删除 / 列出 ref / 检查连接状态 / 发起聊天”这类意图接口，不应长期持有明文 key；legacy keychain command 已随 ZP-2026-0085 移除（见“存储策略与系统钥匙串评估”）。

当前聊天与连接测试由 Tauri 宿主解析连接级 credential ref，从 `~/.zpet/credentials.json` 读取 key，再经私有 stdin 请求交给 Pi worker。未设置过独立 key 的历史连接兼容旧 provider id key。点击“保存时清除 Key”后，原生凭据文件为该连接保存无密钥的 `type: "cleared"` 条目。此连接重启后仍显示缺少密钥，聊天、连接测试、模型发现与备份导出均跳过旧 provider key，其他连接仍可使用原共享密钥。重新输入 Key 会替换清除标记。备份导入的独立 ref 只使用显式恢复或录入的密钥。Pi worker 只接收当前连接的临时 API-key store / auth adapter，不持久化凭据；宿主清空继承环境，仅保留启动所需变量，不向 worker 传入 provider 环境变量或其他工具的 auth store。旧 Rust/genai provider wire 与 WebView SDK 执行路径已经退役，协议级认证由当前 Pi 执行层承接，详见 [Pi 执行层](./pi-execution-layer.done.md)。

该调用链不把 key 回传 Chat UI、Control Surface 或 Pet Runtime，也不得写入日志、套组导出或普通 preferences。连接诊断和聊天失败诊断只返回脱敏 origin、`apiFormat`、endpoint kind、credential source、HTTP status、错误类别和失败阶段；provider 原始 body、Authorization header、API key 和完整请求 payload 不能进入 UI、聊天历史或诊断导出。后续 secure backend 的实施仍需遵守相同外部契约与独立安全验收。

聊天就绪预检使用 `ai_has_chat_credential`，复用相同连接级 / 旧 provider 本机查找，只返回 boolean；异常统一为 `credential-unavailable`。它不联网、不证明 Key 有效，也不把明文凭据返回聊天 UI。无需 Key 或可选 Key 的服务由预设策略跳过必需凭据判断。

### 外部账号服务与 OAuth 边界（ZP-2026-0092）

对标资料不自动扩大 credential boundary。智谱 ZCode 的首启账号连接（OAuth 授权窗口、编程套餐绑定、团队席位）是 [ADR 0006](../../KB/decisions/0006-agent-product-benchmark-baseline.md) 增补的对标事实，不是 z-pet 的当前能力或既定目标：z-pet 的智谱路线当前只有 API key（连接级 credential ref + 本机凭据文件），没有 access token、refresh token 或账号绑定流程。ZCode 源码把账号权益 overlay 与凭据分离（overlay 只保存模型权益约束，Token / API Key / Header 不写入配置）与本文档“返回状态枚举而不是明文”的方向一致，可作为参考；外部事实固定在 [ZCode 连接与 Provider 配置调查](../../material/reports/zcode-provider-connection-research-2026-09-28.md)。但其账号后端、授权窗口与套餐 / 席位管理不属于 z-pet credential boundary。ZCode 账号 OAuth 非目标已由已完成的 [ZP-2026-0090](../../tasks/done/ZP-2026-0090-zcode-zhipu-account-and-coding-plan-route.md) 确认；0036 中通用 OAuth / typed secret 目标未交付，已随旧组合范围归档，具体新路线按其收尾记录的触发条件重新立项；不能把对标资料或 SDK 能力写成已经上线的认证路线。

## Access Rules

长期访问规则如下：

| 模块 | 能否读取明文凭据 | 说明 |
|---|---:|---|
| Tauri 凭据宿主 / Pi worker | 有限制 | 宿主按连接读取；worker 只持有当前请求注入的临时凭据，不落盘 |
| TypeScript AI Gateway | 不读取本机 key | 当前聊天 / 连接测试只用存在性与原生执行入口；不再有 WebView SDK 取 key 路径 |
| Credential settings surface | 有限制 | 可以接收用户输入和发起保存，不应持久持有 |
| 原生应用备份命令 | 有限制 | 用户显式勾选后，只在原生侧加解密所选连接凭据，不向备份 UI 返回明文 |
| Pet Runtime | 不可以 | 只消费应用级 AI event |
| Control Surface / Chat UI | 不可以 | 只展示连接状态和错误类别 |
| Pet Suite import/export | 不可以 | 导入导出必须排除 credential-scoped data |
| Action Editor / Gallery | 不可以 | 与 provider 凭据无关 |

如果某个模块需要知道“当前 AI 连接是否可用”，credential store 应返回状态枚举，而不是返回 key 本身。

上表约束当前模块职责，不是完整的 IPC 能力证明；单项明文解析命令已随 ZP-2026-0165 从 handler、命令策略和前端转发层一并退役。

## Environment Variables

provider catalog 与 TypeScript `resolveAiCredential` helper 仍保留环境变量名称及显式注入 `env` 的解析能力，例如：

- `OPENAI_API_KEY`
- `ANTHROPIC_API_KEY`
- `GOOGLE_GENERATIVE_AI_API_KEY`
- `GEMINI_API_KEY`
- `OPENROUTER_API_KEY`
- `OPENAI_COMPATIBLE_API_KEY`

这不是当前桌面聊天的隐式凭据来源。原生宿主的 `ai_get_local_credential_for_ref` 只查本机凭据文件，Pi worker 的启动环境也不继承上述变量；不能把 helper 或测试中注入 `env` 的结果写成桌面请求可从系统环境自动取 key。任何显式注入的环境凭据仍属于 credential source，不得写入套组、导出包、日志或普通 preferences。

当前桌面请求的查找顺序为：`ai-connection:<connectionId>` 显式保存的凭据 → 旧 provider id key / 已知 legacy provider id key → missing credential；无 Key / optional 服务遵守各自凭据策略。已显式清除和备份导入的连接跳过旧 provider fallback。OpenCode 的本机 auth store 不属于 z-pet credential boundary；如果未来需要参考 OpenCode 配置，也只能作为用户显式触发的一次性导入。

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
- ZCode / 智谱 BigModel / Z.ai 的 OAuth 账号协议、套餐与席位服务（对标边界见上文；是否引入由 ZP-2026-0090 裁决）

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
- 凭据 IPC 只允许单项 intent 命令 + 窗口边界；批量明文读取与整表写入命令不得回归，WebView 侧凭据 store 不得持有全表明文（ZP-2026-0085）
- 删除连接必须提供“同时删除本机凭据”的显式语义；保留凭据时 UI 必须说明保留原因（ZP-2026-0085）
- 默认存储后端的安全裁决与平台边界已由 ZP-2026-0085 于 2026-10-26 验收（文件后端 + 用户目录权限，明确不使用系统钥匙串）；系统存储或加密文件迁移若要引入，必须由用户显式触发并保留回滚路径

## Related Docs

- `docs/architecture/ai/ai-gateway.done.md`
- `docs/architecture/ai/ai-provider-integration.done.md`
- `docs/architecture/state/pet-suite-profile-boundary.done.md`
- `docs/architecture/state/preferences-state.done.md`
- `docs/product/AI桌宠聊天产品说明.md`
- `docs/KB/decisions/0006-agent-product-benchmark-baseline.md`（对标基线，含 ZCode 增补）
- `docs/material/reports/zcode-provider-connection-research-2026-09-28.md`（ZCode 外部事实）
