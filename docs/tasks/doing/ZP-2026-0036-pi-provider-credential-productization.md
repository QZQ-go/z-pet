ID: ZP-2026-0036
Kind: feature
Priority: P1
Title: Pi provider 与凭据产品化
Owner: qzq
Created: 2026-09-14
Updated: 2026-10-22
Scope: ai, settings, credentials, tauri, pi
Source: follow-up from ZP-2026-0024 and ADR 0003
Parent: ZP-2026-0129
Depends-On: ZP-2026-0022
Related: ZP-2026-0024, ZP-2026-0128, ZP-2026-0129, docs/KB/decisions/0003-pi-provider-and-credential-ownership.md

# Pi provider 与凭据产品化

## 当前交接摘要

2026-10-22 本轮完成 **P3 图片消息契约与跨层传递（含真实回执）**。v6 worker 契约以 user 消息 `parts` 携带有界图片（≤4 张、base64 ≤8 MiB/张，文本帧预算不含图片数据），Rust `supports_chat_request` 仅对 anthropic / gemini 预设路线放行图片，worker 转 Pi image content 并显式声明模型 `input` 含 image 防 SDK 静默降级；诊断双侧省略图片 payload。macOS 经构建产物 worker + 私有 Node 完成 anthropic / gemini 各一次成功回执（Go 原生协议端点，128 token 预算，模型准确识别合成图色块，证明图片真实到达）。openai 家族与单模型 A/G 覆盖的图片仍走 native / genai。证据见 [图片切片报告](../../material/reports/pi-anthropic-gemini-image-slice-acceptance-2026-10-22.md)。另 Windows x64 当前随包 Pi worker 已通过当前 OpenCode Go endpoint 完成真实短文本验收；该证据不代表 WebView 聊天或图片 provider 验收。

2026-10-21 本轮新增 **P3 首个切片：Anthropic / Gemini 文本接入**。anthropic / gemini 预设的聊天、无工具标题、auth-status 与 16-token probe 共用 Pi resolver、连接认证与公开 Messages / GenerateContent SDK；Rust 路由扩展后连接测试 / auth-status / 聊天 / 标题自动走 Pi，native 回滚保留。修复 Pi 1.3.0 anthropic 显式 reasoning "off" 的 NaN thinking 预算（省略 + provider default）与 google 适配器 per-call fetch 拒绝（模块级 fetch 同引用替换）；anthropic `/v1` 端点 profile 精确转换；A/G 目录元数据合并要求 base 精确匹配；生产 worker 依赖清单扩至 36 个分发包。macOS 用构建产物 worker + 私有 Node 完成用户授权的 Anthropic / Gemini 各三次真实有预算实测（Go 原生协议端点：probe 16 / 聊天 128 / 标题 128），全部唯一终态、exit 0、无泄漏；Gemini 的 workspace 训练授权开关由用户明确要求开启。证据见 [P3 A/G 切片报告](../../material/reports/pi-anthropic-gemini-slice-acceptance-2026-10-20.md)。

此前（2026-10-20）：P2a operation 详细诊断与固定预算 probe 闭环、显式 custom Responses 文本切片、macOS Pi / Responses WebView 全链路验收均已完成，见 [切片报告](../../material/reports/pi-responses-slice-acceptance-2026-10-20.md) 与 [WebView 验收报告](../../material/reports/pi-responses-webview-acceptance-2026-10-20.md)。

任务保持 doing：官方 Anthropic / Google 账号端点仍未实测（2026-10-22 用户决定暂缓：无官方凭据可用，Go 订阅 key 不能替代；Google 侧后续可用 AI Studio 免费 key 补测，详见父任务 0129 的决定记录）；Windows x64 安装、运行时与 Go 订阅短文本 worker 已验收，但未从已安装 WebView 发起聊天；openai-compatible 单模型 A/G 覆盖、其他协议默认切换、旧 native 退役、OAuth / secure backend 仍有未完成项，由父任务 0129 记录整体迁移状态。

### 本轮开工前快照

下面保留早期证据的时点；其中“probe 失败 / 详细诊断待接入 / Responses 未完成”已由本轮摘要更新，不作为当前阻塞。

2026-10-20：P1 目录与精确绑定已在共享工作区实现：26 项绑定表、纯 resolver、无密钥目录 DTO / 分页 cursor、protocol-7 `catalog-list` 窄 worker、宿主 request registry/取消清理、Tauri `servicePresetId` 贯穿聊天/标题/连接测试/发现和安装包快照均已接入并通过针对性测试。P2a 的 operationProtocolVersion 7 契约基础随后已打包：共享 operation worker、auth-status worker、probe worker、窄 Tauri auth-status 命令和 TS runner 已加入；本轮将已保存的 connection-scoped key 仅通过一次性 worker stdin 交给 Pi `checkAuth()`，renderer 仍只收到严格三态 DTO，worker 结果与诊断不含 key。probe 复用协议 6 `runTurn`，固定 16-token、无工具、固定 prompt、非空文本终态和不继承环境 Key；默认 `ai_test_connection` 的 Pi 已支持兼容 Chat 路线已接入同一 protocol-7 probe，聊天与标题、auth-status、probe 已共享 provider/model 解析与认证策略。后续实测已修复 Go provider 身份、无 preset 兼容认证策略和原生 stdin EOF；Go/DeepSeek 文本与 Go 一次受控读取、新版 macOS 调试包验收通过。该报告中的 Go 16-token `provider-unavailable` 结果是当前 endpoint 修正前的历史观察；2026-10-21 Windows 随包 worker 使用当前 endpoint 和 `kimi-k3` 获得短文本成功回执，报告见父任务 [Windows 验收](../../material/reports/pi-windows-x64-acceptance-2026-10-21.md)。父任务 [ZP-2026-0129](../done/ZP-2026-0129-ai-upstream-runtime-convergence.md) 的整体减负与上游维护入口已于 2026-10-21 完成；operation 详细诊断、真实路线矩阵、P2b Responses、P3 多协议与旧 native 退役随该父任务落地。本任务保持 doing，剩余自有切片为 OAuth 与独立 secure backend / 旧文件迁移。Pi 1.3.0 的升级证据见 [ZP-2026-0128](../verifying/ZP-2026-0128-pi-sdk-upgrade.md)。

## 编号记录

2026-09-16：修正任务编号冲突，本任务改用 ZP-2026-0036；右键菜单定位任务保留原编号。历史提交不改写，关联本任务时使用新 ID。

## 目标

落实 ADR 0003 已接受的职责边界：z-pet 继续拥有连接、凭据 UX、安全存储与审计边界，Pi 负责 provider / model catalog、wire protocol、API key resolution 和 provider-specific OAuth refresh。把当前受限的 Pi 路线升级为可维护的连接级产品能力，同时避免把 Pi CLI 的 `auth.json` 变成应用运行时依赖。

## 当前事实

- 当前 Pi worker 使用 `createModels` / `createProvider`、共享 resolver 和临时 connection-scoped 认证，支持 Chat 与显式 Responses 文本；z-pet 仍拥有凭据生命周期。其他协议 / 图片 / 生产调用者尚未全部迁入 Pi。
- 设置页、连接测试和模型发现仍有 native provider 事实源；若聊天先迁移到 Pi 而这些能力不迁移，会产生连接状态和实际执行不一致。
- z-pet 已有 connection-scoped `credentialRef`、0600 本机凭据文件和 provider fallback；该文件权限不是加密，也不能直接承担长期 OAuth refresh token 的强隔离承诺。
- Pi `CredentialStore` 以 provider 为键，而 z-pet 允许同一 provider 多连接；适配器必须绑定当前 `connectionId`，不能把 Pi 的 provider scope 直接升级为应用全局数据模型。

## 包含

- 以锁定 Pi 版本的 `Models` / provider factory 取代新增的 z-pet provider wire adapter，并建立受支持 provider / model 能力子集。
- 设计 connection-scoped typed secret record，以及适配 Pi 1.3.0 `CredentialStore` 的 `read` / `list` / 原子 `modify` / `delete` contract；`modify` 是唯一写路径。
- 在可用平台接入 OS secure credential storage；明确当前本机文件迁移、fallback、恢复和删除语义。
- 设置页提供用户可理解的 API key / OAuth 配置状态、登录、重连和删除流程；renderer 不读回 secret payload。
- 让聊天、连接测试、认证状态与模型发现逐步使用同一 Pi provider 绑定，并保留迁移期 native 回滚矩阵；退役后的路线按 ZP-2026-0129 回退应用版本，不永久留存所有旧执行器。
- 对 secret 日志脱敏、并发 refresh、连接切换、进程退出、迁移失败和回滚补齐自动化与少量真实 provider smoke。

## 不包含

- 修改 `PetActionIntent`、thinking / working / expression 生命周期或 Runtime 动作裁决。
- 直接读取、同步或接管用户的 OpenCode CLI `auth.json`。
- 因 Pi catalog 存在某 provider 就默认宣布 z-pet 支持它。
- 在本任务中删除全部 native provider fallback；每条路线须在能力与真实网络验收后逐项退场。
- 修改成员权限、CI secret、正式发布设置或自动迁移未确认的第三方凭据。

## 交付切片

API key 目录、解析和执行先行；下面 typed secret、secure backend 与 OAuth 切片独立推进。Pi `checkAuth()` 只检查配置，静态 provider 的 `refresh()` 不执行在线发现，不能将二者等同于实际调用验收。连接测试须用同一模型 / endpoint / auth 发出有预算的无工具请求；保留连接级通用发现与手填入口。

### 本次开工顺序

- [x] **P1**：实现下面的一份共享绑定表、纯 resolver、目录 DTO 与只读查询；补齐 `servicePresetId` 传递。保持旧默认执行和存储格式，P1 验收通过再进入 P2。
- [ ] **P2a 全路线 / 平台验收**：共享 Chat 文本 / 标题 / auth / probe 与详细诊断已完成；DeepSeek / Go 实际 16-token、keyless loopback 与 macOS 应用包通过。Windows 和其他 provider 默认切换仍按平台门禁验收。
- [x] **P2a 本轮闭环**：operation trace、实际请求 / 失败证据、取消 / deadline / exit、密钥脱敏和固定预算成功 probe。
- [ ] **P2b 全 provider 推广**：OpenAI 官方 / xAI / custom Responses 的实现与契约已接入；官方 / xAI 真实账号、默认切换与平台矩阵未完成。OpenRouter 继续原 Chat，单模型 A/G 和图片留原路线。
- [x] **P2b 本轮完整切片**：显式 custom Responses 的 chat / title / auth / probe、宿主与 UI 配置回归及真实短请求验收；具体边界见报告。
- [ ] **P3**：**文本与图片契约路线已接入**（2026-10-21 anthropic / gemini 预设 chat / title / auth / probe 走 Pi，macOS 真实回执 + 工程门禁通过；2026-10-22 图片 parts 契约跨层贯通 anthropic / gemini 预设，macOS 真实回执 + 工程门禁通过）；剩余单模型 A/G 覆盖迁移、openai 家族图片路线、官方账号 / Windows 平台矩阵。逐路线验收后在 0129 退役清单登记并删除重复执行，更新受影响的当前架构与配置文档。

### 独立后续（不阻塞 P1—P3）

- [ ] 定义持久 connection-scoped typed secret 格式、OS secure backend 与旧 0600 文件的显式迁移 / 恢复，任何失败都不得丢失凭据。
- [ ] 接入实际需要的 OAuth 登录 / 重连 / 删除、provider refresh 与宿主跨 worker 原子 `modify`；不向 renderer 回填 secret。

上述后续未完成时本任务不自动标 done；父任务 0129 可以在完成其核心范围后引用本任务承接剩余认证产品化，不能把父任务完成等同于 OAuth 已上线。

## 验收标准

- [ ] 同一 provider 的两条连接可以持有彼此隔离的 typed secret；切换连接不会串用 key 或 OAuth record。
- [ ] Pi refresh 通过宿主 broker 对同连接多个 worker 串行、原子的 `modify` 持久化，崩溃或并发请求不会覆盖较新的 token；单 worker mutex 不足以满足此要求。
- [ ] renderer、聊天数据库、preferences、套组、diagnostics 和日志均不包含 API key、refresh token 或 provider 原始 auth payload。
- [ ] API key 保存、OAuth 登录 / refresh、删除、旧文件迁移失败和 secure backend 不可用都有可恢复的产品状态。
- [ ] 聊天、连接测试、auth status 和模型发现使用同一连接绑定，明确区分配置完整、目录候选与实际调用成功；native fallback 只能在迁移期按已记录门控启用。
- [x] OpenCode Go 短文本 smoke：Windows x64 随包 Pi worker 经 Go 订阅 endpoint `/inference/go/openai/v1` 使用临时 Go workspace key 对 `kimi-k3` 返回 `OK`；未启用额外用量，未请求 Console 按量 `/inference/openai/v1`。受控 tool smoke 仍未完成。
- [ ] 相关 Vitest、Rust / worker contract tests、`npm test`、`npm run build`、`npm run docs:check` 和 `git diff --check` 通过；旧 submodule 门禁已随外部素材工具链拆分移除。

## 首批接口与实现约定

以下为实施约定，不是当前 API。P1 保持执行行为不变；本节集中定义接口，0129 只引用本任务，不在两个任务分别维护 schema。

### A. 一份绑定表与一个内部 resolver

- 在 `src/ai/` 新增 `ai-provider-bindings.json`（计划），仅保存稳定 profile / preset ID、现有产品 provider ID、允许 API、默认端点、auth policy、目录来源匹配规则与支持批次。TS、worker 和 Rust 以同一文件导入 / 构建嵌入；禁止在 TS 与 worker 各抄一份套餐表。UI 名称、帮助文案继续放现有 preset catalog，不把 Pi Model 类型引进前端。
- worker 内部的 `model-resolver.mjs`（计划）实现纯解析，并由目录、认证、probe、chat 共用。`resolve` 不新开 UI command 或独立进程 RPC；通过目录结果返回有界解析摘要即可。Rust 请求前分流只消费同一绑定信息与能力门控，不另写品牌兼容表。
- 输入统一为非敏感 `connectionId?`、`servicePresetId?`、原 `providerId`、连接 `apiFormat?` / `baseURL?` / `credentialPolicy`，以及模型 `id`、`upstreamModelId?`、`apiFormat?`、显式能力 metadata。已有 `credentialRef` 保留在宿主凭据边界，不进入公共目录或日志；worker 不从 ID 推导 key scope。
- 优先级为模型显式 API → 连接显式 API → 本表默认；`ai-sdk-adapter-fallback` 按原 provider 默认语义解释为具体协议，不批量回写用户设置。原 `upstreamModelId` 非空时作为 wire ID，否则原 model ID；空白处理沿用现有规范，不增加 alias / reasoning 猜测。
- `servicePresetId` 缺失的旧调用沿用原 provider / 显式 API / 保存 endpoint 的语义；只接受现有、可确定的旧迁移映射，未知 compatible 使用通用 profile，不从模型名或任意相似域名猜套餐。未知 API 在发请求前返回 `unsupported-capability`；缺兼容地址返回 `missing-base-url`，不降级到另一协议。
- 上游 Model 只有 provider、API、最终 endpoint profile 全匹配才成为可执行模型元数据。Mistral / MiniMax / OpenRouter / Go 的不匹配行使用 z-pet 的共享构造器（基于 Pi 公开 `createProvider` + API），保留现有协议；不为了使用原生 factory 增加协议迁移。模型缺少目录项时也可构造已支持 API 的用户模型；unknown 保留在产品 DTO / 来源层，不能直接填入 Pi 强制的数值 / 布尔字段。SDK 内部所需 reasoning、input、cost、contextWindow/maxTokens 使用保守 wire 默认、成本占位和现有本地限额，不能回写成官方能力、官方容量或免费证据。

### B. 请求调用链与凭据接线

现有设置已存 `servicePresetId`，但普通聊天的 `AiTextStreamRequest`、GatewayService 和 Tauri 参数未完整携带；标题 route 虽有该字段，构建 stream request 时也会丢失。P1 将可选 `servicePresetId` 与连接身份贯穿以下链路，并以旧输入无该字段的回归保兼容：

| 入口 | 需要贯穿的现有位置 | 行为约束 |
| --- | --- | --- |
| 聊天 | `src/chat/pet-chat-ai-responder.ts`、`src/ai/companion-gateway-adapter.ts`、`src/ai/ai-gateway-service.ts`、`src/ai/ai-gateway.ts`、`src/ai/ai-tauri-text-chat-runner.ts`、native 请求类型与 Pi transport | 保持 `AiChatEvent`、suite/conversation/turn 归属、审批和取消 |
| 标题 | `src/chat/conversation-title-generator.ts` 与上面的共用 runner | 单次无工具请求，不附带助理上下文；使用既有标题 prompt 与选定连接 |
| 连接测试 | `src/ai/ai-connection-diagnostic.ts`、`src/ai/ai-tauri-connection-test-runner.ts` 与 native probe | 同连接、同 API、同 endpoint；固定 prompt、16-token 上限，不读聊天历史 |
| 目录 / 发现 | 新的只读目录 runner 与 `src/ai/ai-model-discovery.ts`、`src/ai/ai-tauri-model-discovery-runner.ts` | 公共目录与连接 `/models` 结果分开；后者保留当前配置和自定义 path |

P2 的 API key 先复用当前 `credentialRef` 和宿主凭据读写，worker 注入绑定当前连接的临时 CredentialStore / auth adapter。宿主给 worker 的 key 仅用于该请求、诊断先注册脱敏；renderer 不从执行适配器读回 key。`checkAuth()` 使用这份 adapter，不能仍只在 `streamSimple` 的 options 传 key；禁止 env / CLI / OAuth 自动回退。目录 list 不需要 key，required 缺 key 只影响执行与 auth-status，不阻止公共目录浏览。

无 Key / optional 无 Key 使用一处共享兼容适配，落实后文的实际出站无 `Authorization` 测试；用户不保存占位凭据。暂不实现持久 OAuth 或跨 worker token 刷新 broker，避免把原子刷新系统变成 API key 首批前置。

### C. worker v7 与有界只读查询

继续采用**一次宿主请求启动一个私有 worker**、stdin/stdout JSONL、宿主 owner/request 注册、ready 握手和进程回收。聊天 worker 仍保持协议 v6；`catalog-list` 使用独立目录协议 v7，auth-status / probe 使用已打包的 `operationProtocolVersion: 7` operation worker 和新增 `operation` 判别字段；不混跑不同 worker 协议、不加 HTTP 服务或常驻模型进程。SDK 仍固定 1.3.0。

请求保留扁平 JSON 与逐 operation 字段白名单；公共字段为 version、requestId、operation。ready 在读取请求前发出，不含 requestId；ready 后每帧与 tool-result 必须匹配当前 requestId/operation，tool-N 继续使用独立序号。P1 已固定目录查询形状；本轮新增 auth-status/probe 的窄 operation worker 契约，当前兼容 Chat 路线已消费，其他协议仍不把契约存在写成迁移完成。

| operation | 输入 / 返回 | 首次交付 |
| --- | --- | --- |
| `chat` | 共用连接与模型输入、messages、既有工具权限、可选请求级 `maxOutputTokens`；继续原 text/tool/completed/error 流事件 | P1 保持当前已支持 Chat 执行，P2扩路线 |
| `catalog-list` | 无 key 的连接 profile、可选模型 ID 过滤、cursor；返回一页模型 DTO、binding 摘要与 nextCursor | P1 |
| `auth-status` | 连接 profile 与宿主临时 credential adapter；返回 configured / missing / unavailable、auth type 与非敏感来源 | P2a 已接入兼容 Chat 的 Pi `checkAuth()`；UI DTO 已稳定，共享 resolver 与其他协议仍待完成 |
| `probe` | 共用连接/model，不接受外部 messages/tools，固定16-token输出与最小prompt；返回现有诊断需要的终态摘要 | P2a 已接入兼容 Chat 的默认 `ai_test_connection`；诊断完整回接与共享 model resolver 待完成 |

纯查询用 `operation-result` 作为唯一成功终态，不伪造文本以满足当前 `completed` 必须有文本的规则；失败用既有 `error` 和有限 `AiChatErrorKind`。probe 内部必须排空实际模型流，确认真实终态后才产生 operation-result；不把 HTTP 2xx 或首次 delta 当成功。正常聊天终态语义和工具校验保持现有 contract。

宿主以单 worker 对应一个 requestId/owner，不额外建立多路复用；结果的 operation 必须等于请求，重复终态、终态后帧、目录/认证阶段的 tool-call、未知字段按协议错误拒绝。错误经现有脱敏类别和 causeCode 归一化，不新增 raw provider error 出口。

保留 `ai_stream_text_chat`、`ai_complete_text_chat`、`ai_test_connection` 和 `ai_cancel_text_chat` 命令名；已新增窄命令 `ai_get_model_catalog` 与 `ai_get_auth_status`，auth-status 的 UI 消费仍只接收非敏感 DTO，兼容 Chat 路线已调用 Pi `checkAuth()`；probe 当前由 Rust operation helper / worker 提供，并已接入默认 `ai_test_connection` 的 Pi 路由，不向 UI 暴露任意 operation RPC。查询 / auth / probe 的宿主路径复用 request registry、owner 检查和取消/退出清理；旧调用未带requestId时由host生成。仍可达的complete入口也纳入相同取消/退出清理，不仅覆盖stream。命令白名单按所需窗口最小扩展，无新文件/终端工具权限。

`operation-result` 只是候选终态；当前 Rust 已验证 ready + 单一 operation frame、request/operation 匹配、没有额外 stdout、正常 EOF 与 exit 0，才向上层返回成功；结果后崩溃、重复数据或未结束进程不能被当作成功。ready 启动独立 5 秒，auth-status 执行 5 秒，probe 执行 30 秒；失败/取消沿用相同进程kill/reap和脱敏诊断。合法请求失败返回有限 `error` frame，Rust 只接受绑定 request/operation 和 allowlist kind；未知 kind、额外字段或错误退出码按协议错误关闭。

以下上限是本计划的新设计值，实施时写成常量和边界测试：

- 保持现有普通单帧 64 KiB、总输出 4 MiB、工具单独帧上限；目录一页最多 100 项，序列化后连同信封不超过 48 KiB，按字节提前截页，单条超限按目录协议错误失败。禁止为容纳全目录放大聊天 / 工具的通用限额。
- cursor 使用可验证的目录 revision + profile + 规范化过滤条件 + endpoint-profile匹配结果 + offset；排序稳定，任一条件不匹配时拒绝旧 cursor，前端重新从第一页查询。revision覆盖SDK、数据与已注册factory集合，不只hash模型ID。不同连接的private endpoint不进入公共缓存；key、认证配置和运行时诊断不缓存到目录。
- auth-status / probe 的 Rust operation 路径已增加独立 ready 启动5秒硬上限，ready后分别为5秒 / 30秒；当前chat launch和独立catalog worker尚不共用这层包装，不能把verify的5秒当现成实现。probe使用 `maxRetries=0`，关闭全工具且不暂停等待审批。启动与执行合计上限分别10秒/35秒；UI消费与文案接线仍待完成，其他native路线未迁移前保持各自语义。
- chat 继续既有活跃时间预算与审批暂停语义。请求级 `maxOutputTokens` 为正整数，在产品已有上限内校验并传给 Pi，probe 强制16，标题沿用自身预算；不能再被 agent 的硬编码8192覆盖。无请求级限制时沿用现有本地策略，不冒充上游模型容量。
- 关闭窗口 / 取消 / owner丢失复用原宿主中止与worker清理；目录页面换连接时丢弃旧revision结果。probe新增可选宿主requestId并接入现有cancel command，不要求另造一套中止服务；对旧调用保持可选兼容。

operation v7 已更新 `ops/pi/operation-worker.mjs`、`auth-status-worker.mjs`、`probe-worker.mjs`、`ops/pi/build-runtime.mjs`、`src-tauri/src/commands/ai/pi_transport.rs`、`src-tauri/src/commands/ai/pi_runtime.rs` 的 manifest、validator、ready与fixture；聊天仍使用 `ops/pi/worker-input.mjs` / `worker-runtime.mjs` 的 v6，`agent.mjs` 增加请求级输出预算供 probe 复用。实际资源由构建脚本生成，不手改生成文件。协议升级相关已存在助理工具/history fixture 仍必须通过。

### 本轮 P2a 交接（2026-10-19—2026-10-20）

- auth-status 的凭据事实只由宿主读取当前 ref 后压缩为 `configured` / `missing` / `unavailable`；Pi 已接管的兼容 Chat 路线另将当前 key 通过一次性 stdin 写入临时 provider-scoped CredentialStore，worker 不回传或记录 secret，renderer 仍只收到窄状态 DTO。
- probe 以固定 prompt、16-token、关闭全部工具的方式复用 v6 `runTurn`，要求 completed 与非空 assistant 文本；请求显式携带自定义兼容路线的 `credentialPolicy`，`none` 强制不向 Pi SDK 转发 key，keyless fixture 验证不继承环境 Key。聊天、标题和 auth-status 已与 probe 共用 provider-scoped auth adapter / model resolver；连接测试的有限错误、预算、终态和 HTTP 状态摘要已接回低敏诊断。
- 下一步：把 operation worker 的有限 stderr / 完整 trace 接入现有诊断边界，解决真实16-token probe兼容性，并继续补齐 Windows 工件与其他路线的有预算验收。P2a 保持未勾选。
- 本轮最终验证：私有 Node 24.21 下完整 `npm test` 为356个文件 / 4,633项通过 / 无跳过；完整 Rust 为563项通过 / 13项忽略，另4项原生确定性 ignored loopback显式通过。auth/catalog/probe 真实 bundled helper回归已实际启动，`npm run build` 与修复后 macOS 调试包15项自检通过。
- 后续补验：使用私有 Node 24.21 真实启动 Rust auth/catalog/probe，暴露并修复 Tokio Unix `ChildStdin.shutdown()` 不关闭管道的问题；operation/catalog 写完显式 drop stdin，保留严格 EOF 校验。Go provider 身份及 no-preset 的 `required`/`optional`/`none` 有回归，后者验证 `none + 非空Key + 污染环境` 仍无出站 Authorization。完整前端测试 356 个文件 / 4,633 项通过 / 无跳过，最终原生与安装包详情见上述报告。
- 2026-10-20：`ops/pi/connection-auth.mjs` 抽出聊天与 auth-status 共用的 provider-scoped CredentialStore / API-key resolver；聊天不再通过 `streamSimple` 请求选项绕过 resolver，keyless 继续使用内部占位并在 fetch 边界移除 Authorization。新增隔离与无 ambient credential 回归；随后聊天 / 标题 / probe 接入同一 `model-resolver.mjs` 和显式 `credentialPolicy`，legacy auth-status 统一按上游 provider 隔离临时凭据，连接测试写入低敏完成摘要。最终门禁数字以本轮重跑结果为准；P2a 仍未完成 operation 详细诊断、Windows / 真实路线矩阵。

### D. 目录 DTO 与用户数据边界

DTO 只含 schemaVersion、sdkVersion、catalogRevision、generatedAt、profileId、上游来源 ID，以及每个模型的 id、可选 displayName / API / contextWindow / maxOutput / capability。能力采用 true/false/unknown；unknown不序列化为false，执行门控仍保守处理。价格首批不新增UI，后续如展示须同时带来源与未知状态。binding摘要只表示 `supported` / `legacy-only` / `unsupported` 和有限原因，不能当账号已验证。

目录候选在新 `ai-model-catalog.ts`（计划）中合成，只读展示，不能直接调用现有 discovery merge 把上游对象 spread 进 `AiConnectionModel`。明确保留用户的 added/enabled、默认/最近/会话选项、alias、upstreamModelId和显式apiFormat。新目录项默认不是用户成员；只有用户点击添加时按现有保存入口创建配置，来源保留推荐语义而非伪装为连接远端发现。P1不改settings schema；公共来源/revision留在独立DTO和可重建缓存。

上游目录不覆盖用户字段；连接 `/models` 候选也不以 undefined 冲掉显式值。旧 metadata 缺乏逐字段 provenance 时，已保存值保留，公共值仅补展示空缺并注明来源；若无法证明 endpoint/profile完全匹配，能力保持 unknown，不套同名官方模型。没有Pi同源目录的compatible预设允许空公共目录，继续发现/手填；旧少量首配推荐可作为明确legacy项保留，不编造同源覆盖率。

### E. 首批回归与删除清单

| 回归组 | 必须证明 | 现有验证落点 |
| --- | --- | --- |
| 绑定 / resolver | 26/26、GLM四路线、DashScope非TokenPlan、Go非Zen、Mistral/MiniMax旧Chat、OpenRouter原协议、目录缺ID和model API override保真 | `src/ai/ai-service-preset-catalog.test.ts`、`src/ai/ai-model-routing.test.ts`；计划新增worker resolver/目录tests |
| 目录 / 配置 | 零Key可浏览、分页字节边界与坏cursor、未知不冒充false、空目录不补回零模型服务、不更改added/enabled/default/manual、不同endpoint不继承能力 | `src/ai/ai-settings-store.test.ts`、`src/ai/ai-model-discovery.test.ts`、设置页相关回归 |
| 调用链 | servicePresetId/credentialRef/model覆盖贯穿聊天/标题/probe/发现；旧请求无preset继续原行为 | `src/ai/ai-tauri-text-chat-runner.test.ts`、`src/chat/conversation-title-generator.test.ts`、Tauri connection/discovery runner tests |
| 认证 / probe | required缺Key拒绝执行、同provider双连接不串、keyless出站无Authorization、污染env不生效、固定prompt无history/tools、16token真实出站、错误终态/空文本/超时不成功 | `ops/pi/agent.test.mjs`、`src/ai/ai-connection-test-semantics.test.ts`、`src/ai/ai-credential-boundary.test.ts`、native probe/transport tests |
| 生命周期 / IPC | v6-v7/manifest不匹配拒绝、错误operation、重复终态、查询工具注入、broken pipe/取消/owner丢失、超大帧/输出、助理工具/history既有contract保持 | `ops/pi/worker-input.test.mjs`、`ops/pi/worker-runtime.test.mjs`、`ops/pi/history-worker.integration.test.mjs`、`src-tauri/src/commands/ai/pi_transport/tests.rs` |
| 实际工件 | Pi/Node随包、checkout外无系统Node启动；每目标平台独立证据，真实provider smoke有预算和脱敏终态 | `ops/pi/check-installed-runtime.mjs` 与0128既有复现命令；正式切换前补新版工件验收 |

P1至少运行相关绑定/目录/worker/native contract及`npm test`、`npm run build`、`npm run docs:check`、`git diff --check`；运行新增设置交互时按repo UI workflow验证。每份P2/P3 PR列明旧runner/probe/wire/依赖的保留调用者。（2026-10-22 已按 ZP-2026-0129 执行完毕：Anthropic/Gemini SDK fallback、OpenRouter旧Completion特殊模型、图片与非目标平台引用全部迁出，旧 runner/probe/wire 分支与测试同 PR 移除，`genai_transport` 测试 helpers 已随 genai 删除一并清理，最后引用清零后删除 `genai`、`futures-util` 与 7 个 WebView AI SDK 依赖包；浏览器验证使用 loopback fixture，不再保留第二套正式执行引擎。）

## 26 个现有预设的 Pi 1.3.0 迁移绑定表（源码核验，非服务实测）

核验于 2026-10-18；来源为当前 src/ai/ai-service-preset-catalog.ts、ai-provider-catalog.ts、ai-model-routing.ts、ai-settings-store.ts（当时的 ai-sdk-text-stream-runner.ts 已随 ZP-2026-0129 退役删除）以及已装 pi-ai@1.3.0 的公开 providers/*。下表不代表网络、账号权益、工具或图片已经实测。

缩写：compat=openai-compatible；C=当前 openai-chat-completions / Pi openai-completions；R=openai-responses；A=anthropic-messages；G=当前 gemini-generate-content / Pi google-generative-ai；F=ai-sdk-adapter-fallback。K=required、N=none、O=optional；D=openai-models、OR=openrouter-models、—=none。API 首项为现有默认，括号为 preset 宣告的其他格式。已保存模型覆盖优先，见表后规则。

全部 26 项先进入 P1 目录与连接解析（不切换执行）。P2=API key/无 Key 文本执行，包含 Responses；P3=其他协议与图片。P2 不承诺图片。profile 为本计划约定名称；共享 compatible 表示一个 createProvider + Pi 公开 API 实现，不能为每品牌写新 wire。

| servicePresetId | 当前 provider / API / auth / discovery | 当前默认 baseURL（保存值优先） | Pi 1.3.0 factory / API / 默认端点匹配 | 约定 profile、批次与必须保留的覆盖 |
| --- | --- | --- | --- | --- |
| openai | openai / F / K / D | preset未设；当前SDK默认 https://api.openai.com/v1 | openaiProvider / R / 同地址；当前AI SDK默认也是Responses | openai-api：openai+R，P2；F由resolver解释而不批量改写持久化；custom显式C不得改R；保留目录外ID |
| anthropic | anthropic / A(F) / K / — | https://api.anthropic.com/v1 | anthropicProvider / A / https://api.anthropic.com；SDK会追加/v1/messages，baseURL表示不同 | anthropic-api：anthropic+A，P3；官方地址按明确profile转换保证最终请求地址相同，不对代理盲删/v1；保留F与metadata |
| gemini | gemini / G(F) / K / — | preset未设；native/SDK默认 https://generativelanguage.googleapis.com/v1beta | googleProvider / G / 同地址；Pi ID=google | google-gemini-api：google+G，P3；保留旧gemini产品ID与显式metadata，Key按连接注入 |
| openrouter | openrouter / F / K / OR | preset未设；SDK默认 https://openrouter.ai/api/v1 | openrouterProvider为C+A混合；C=/api/v1，部分Claude A=/api；旧SDK默认chat，不完全匹配 | openrouter-legacy-chat：P2保留C+/api/v1；协议不匹配目录项保留C手填/发现；native-mixed仅以后另行明示迁移，不因目录选A静默改协议 |
| deepseek | compat / C / K / — | https://api.deepseek.com | deepseekProvider / C / 同地址；目录缺旧默认deepseek-v4-flash | deepseek-api：deepseek+C，P2；目录外原ID走共享compatible model，不换成deepseek-flash别名 |
| qwen-dashscope | compat / C / K / — | https://dashscope.aliyuncs.com/compatible-mode/v1 | 无通用DashScope factory；qwenTokenPlan*是套餐，CN默认 https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1 | dashscope-cn-payg：共享C，P2；保留北京/用户地域地址，禁止误绑qwen-token-plan[-cn/-individual]及其套餐价格/权益 |
| moonshot-kimi | compat / C / K / D | https://api.moonshot.ai/v1 | moonshotaiProvider / C / 同地址；moonshotai-cn为api.moonshot.cn，kimi-coding是套餐 | moonshot-global-api：moonshotai+C，P2；不因Kimi名字绑kimi-coding；国内/代理覆盖按保存profile，不默换区域 |
| siliconflow | compat / C / K / D | https://api.siliconflow.cn/v1 | 无siliconflow factory；可用共享C API | siliconflow-cn-api：共享C，P2；保留组织前缀/大小写/手填与D，不按模型品牌切到直连 |
| groq | compat / C / K / D | https://api.groq.com/openai/v1 | groqProvider / C / 同地址 | groq-api：groq+C，P2；保留connectionId、D、自定义endpoint与目录外ID |
| mistral | compat / C / K / D | https://api.mistral.ai/v1 | mistralProvider是mistral-conversations / https://api.mistral.ai；不匹配 | mistral-legacy-chat：共享C，P2；保持/v1/chat/completions与D；不得把同名ID套Conversations Model，后者另做明示协议切片 |
| perplexity | compat / C / K / — | https://api.perplexity.ai | 无perplexity factory；可用共享C API | perplexity-sonar-api：共享C，P2；保留Sonar原ID、现有纯文本无工具路径，不猜工具/图片能力 |
| minimax | compat / C / K / D | https://api.minimax.io/v1 | minimaxProvider / A / https://api.minimax.io/anthropic，不匹配；CN=api.minimaxi.com/anthropic | minimax-global-chat：共享C，P2；保持全球/v1/chat/completions与D；不能只覆盖A模型baseURL伪装为C，A/国内为另行选择 |
| xai | compat / R(C) / K / D | https://api.x.ai/v1 | xaiProvider / R / 同地址；factory不声明C | xai-responses：xai+R，P2；已保存C走同端点共享C，不能改写；OAuth非本切片前置 |
| zhipu-glm | compat / C / K / D | https://open.bigmodel.cn/api/paas/v4 | 无BigModel通用factory；zai-coding-cn是/api/coding/paas/v4套餐 | bigmodel-cn-payg：共享C，P2；保留国内通用地址/凭据，不继承Coding目录价格/权益 |
| zhipu-glm-coding | compat / C / K / D | https://open.bigmodel.cn/api/coding/paas/v4 | zaiCodingCnProvider / C / 同地址 | bigmodel-cn-coding：zai-coding-cn+C，P2；保留国内套餐scope；D不证明套餐可用，不与通用/海外合并 |
| zai-glm | compat / C / K / D | https://api.z.ai/api/paas/v4 | zaiProvider默认/api/coding/paas/v4，是全球Coding，故不匹配 | zai-global-payg：共享C，P2；按量profile/凭据与Coding分开，不能因Pi名称zai误绑 |
| zai-glm-coding | compat / C / K / D | https://api.z.ai/api/coding/paas/v4 | zaiProvider / C / 同地址；Pi ID=zai在此才正确 | zai-global-coding：zai+C，P2；保留全球套餐scope、D，不合并四条GLM路线 |
| volcengine-doubao | compat / C / K / — | https://ark.cn-beijing.volces.com/api/v3 | 无Volcengine/Ark factory；可用共享C API | volcengine-ark-cn：共享C，P2；保留地域与推理接入点/部署ID，模型名和endpoint ID不互换 |
| baidu-qianfan | compat / C / K / D | https://qianfan.baidubce.com/v2 | 无Qianfan factory；可用共享C API | qianfan-cn-v2：共享C，P2；保持国内v2/Bearer Key与D，不误绑amazon-bedrock/IAM |
| tencent-hunyuan | compat / C / K / — | https://api.hunyuan.cloud.tencent.com/v1 | 无Hunyuan factory；可用共享C API | hunyuan-legacy-api：共享C，P2；保留原平台地址与ID，不因目录升级默迁新平台 |
| ollama | compat / C / N / D | http://localhost:11434/v1 | 本地Pi1.3无ollamaProvider；README示例不代表存在导出 | ollama-local-chat：共享C+keyless，P2；零Key/不读隐式环境，保留端口与D；鉴权代理由用户改custom |
| lm-studio | compat / C / N / D | http://localhost:1234/v1 | 无LM Studio factory；可用共享C API | lmstudio-local-chat：共享C+keyless，P2；保留加载的模型/端口/D，local-model占位不替换真实ID |
| llama-cpp | compat / C / N / D | http://localhost:8080/v1 | 本地Pi1.3无llamacppProvider；README动态示例非当前factory | llamacpp-local-chat：共享C+keyless，P2；保留server alias/端口/D，不要求用户保存假 Key 或改模型名；SDK 内部兼容见后文 |
| vllm | compat / C / O / D | http://localhost:8000/v1 | 无vLLM factory；可用共享C API | vllm-compatible-chat：共享C+optional auth，P2；无Key不发Authorization，有Key仅用该连接Key，保留D |
| custom-openai-compatible | compat / R(C) / K(可覆盖N/O) / D | 无默认，用户填写 | 公开createProvider+R/C API；A/G单模型覆盖见文后规则 | custom-compatible：P2 R/C与K/N/O，P3已有A/G单模型/图片；全部保存值包括upstreamModelId、D/path优先，不按域名/ID猜品牌 |
| opencode-go | compat / C / K / D | https://opencode.ai/inference/go/openai/v1 | Pi `opencode-go` provider；Go Chat Completions 使用该订阅 endpoint 并附加 `x-opencode-session: z-pet`；Pi 其他 Go 协议 route 不代表本 app 已启用多协议 | `opencode-go-chat`：P2 保持 Go 专属 Chat 路线，旧 `/zen/go/v1` 已停用并在本地设置读取时迁移；目录外已保存 model ID 仍保留。Console PAYG `/inference/openai/v1` 是另一条按量路线，不自动替代 Go 订阅 |

### 共同迁移规则与遗漏风险

1. 已保存优先级：model.apiFormat ?? connection.apiFormat ?? preset/default mapping；model.upstreamModelId?.trim() || model.id 是 wire ID。当前 openai-compatible 单模型覆盖允许 A/G，虽然 preset 宣告的连接级格式通常是 C/R；同时保留 supportsVision、alias、enabled/default、discovery.path、connectionId。P2未覆盖A/G模型继续原路线，P3验收后逐模型切。
2. OpenAI的F不是Chat：本机@ai-sdk/openai的createOpenAI(...)(id)返回Responses，Pi R保持默认语义。不能顺带重写custom显式C或所有apiFormat。F可由resolver映射而不持久化改写。
3. OpenRouter旧SDK通常返回Chat，但openai/gpt-3.5-turbo-instruct走旧Completion endpoint；若用户实际保存该ID，需单独兼容记录，Pi openai-completions（Chat）并不天然等价。部分Claude Pi目录走A，不能同ID直接合并完整执行metadata。
4. 套餐/区域：BigModel通用、BigModel Coding、Z.ai通用、Z.ai Coding四分；DashScope按量≠qwen-token-plan*；Moonshot通用≠Kimi Coding；OpenCode Go 订阅 `/inference/go/openai/v1` ≠ Console PAYG `/inference/openai/v1`。Pi 的 `opencodeProvider`（Zen/PAYG）不代表 Go preset 支持 Zen 路线。amazonBedrockProvider、Azure、Vertex没有现有preset，不能顺带扩展账号/平台支持。Bedrock实际是bedrock-converse-stream，IAM/profile/role/bearer，与当前26条通用Key配置不同，不注册其ambient credential chain。
5. endpoint按最终请求地址验收：Anthropic官方/v1与SDK根地址可由明确profile转换，但代理不做字符串猜测。Mistral、MiniMax、OpenRouter、Go差异有真实协议/路径变更，不能只覆盖baseURL就视为兼容。旧 Go `/zen/go/v1` 已实测停用（HTTP 410）；代码将保存的旧 Go 地址迁移到官方当前订阅 Chat 根路径，不能迁到按量 `/inference/openai/v1` 或改变计费目的地。
6. 认证是连接级：K/O由宿主提供Key；factory自带env/OAuth不自动启用。N/O用共享keyless/optional auth adapter，fixture检查无Key无Authorization。checkAuth若使用逐请求Key，需要同连接CredentialStore/auth adapter提供配置状态；checkAuth和/models不证明模型权益。
7. 目录缺项不能删配置：Pi1.3中deepseek/deepseek-v4-flash与opencode-go/deepseek-v4-flash均不存在。保持原ID的共享compatible model路径，不改alias/猜参数。适配层限额标本地策略，未知价格不显示免费，不再接第二公共目录。
8. P2可覆盖24个preset默认文本路线，Anthropic/Gemini默认文本在P3；不等于24项全功能迁移。Mistral Conversations、MiniMax A、OpenRouter A、Go 其他新协议路线并非此 preset 的 Chat 默认协议，保持共享 Chat 即可达到单 SDK 执行；不为了原生 factory 扩大迁移范围。

### 覆盖校验与证据

- 已执行listAiServicePresets()提取，表共26项；当前默认required=22、none=3、optional=1，custom另外允许none/optional覆盖。
- 当前发现配置openai-models=18、openrouter-models=1、none=7。已保存discovery.path仍需保留。
- 原生factory：node_modules/@earendil-works/pi-ai/dist/providers/{openai,anthropic,google,openrouter,deepseek,moonshotai,groq,mistral,minimax,xai,zai,zai-coding-cn,qwen-token-plan-cn,opencode,opencode-go,amazon-bedrock}.js；均1.3.0。
- 旧默认wire：当时的 ai-sdk-text-stream-runner 第199行（已随 ZP-2026-0129 退役删除）；已装 @ai-sdk/openai 与 @openrouter/ai-sdk-provider 的 `createLanguageModel`。现有Gemini默认地址见 `src-tauri/src/commands/ai/types.rs`。
- 没有服务请求、用户Key、生成费用；未修改用户连接；本表是计划而非执行接入结果。

### Keyless 实现前置（追加核验）

2026-10-20：已新增 custom Responses 的 none / optional 与污染环境专用 fixture，验证出站无 Authorization；这是 Responses 的独立证据，不从 Chat 成功外推，也不代表所有实际本地服务器已经验收。以下为开工前核验。

Pi1.3 的 openai-completions API 仍要求非空 apiKey 或非空 auth header。仅让自定义 auth.resolve 返回 {auth:{}} 会在发HTTP前报 No API key。2026-10-18 通过无网络 fetch fixture 验证：共享keyless adapter可在进程内提供固定非秘密占位apiKey，同时 headers.Authorization=null；Pi/OpenAI SDK抑制出站Authorization，fixture完成stop，未访问实际服务。因此‘零Key’指用户无需提供/保存Key且HTTP不携带认证，不应写成内部绝无占位。该兼容处理集中一个adapter、附上游退出条件；custom Responses还需单独fixture验收，不能从Chat成功外推。

## 风险与回滚

credential migration 和 OAuth refresh 涉及用户长期 secret，必须通过 Pull Request 明确风险并等待维护者人工确认。迁移采用保留旧记录、验证新 backend、再切换读取优先级的顺序；任何一步失败都回到原有 connection ref，不自动删除旧凭据。

Pi 版本升级可能改变 model catalog、auth record 或 refresh 语义。保持版本锁定、contract fixtures 和受支持子集；迁移期若新 Pi 路线回归，在请求开始前按 provider 门控恢复已验收 native fallback；旧路线退役后回退已验收应用 / worker 版本，不重新引入永久双执行层，不回滚用户的连接或聊天数据。
