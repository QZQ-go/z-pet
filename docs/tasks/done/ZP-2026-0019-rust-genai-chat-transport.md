ID: ZP-2026-0019
Kind: maintenance
Priority: P1
Title: rust-genai 聊天传输迁移
Owner: qzq
Created: 2026-09-13
Updated: 2026-09-28
Scope: ai, chat, tauri
Source: user-request（将 AI 聊天执行能力从自研协议实现剥离到可替换的开源组件）
Depends-On: ZP-2026-0018
Related: ZP-2026-0012, ZP-2026-0017

# rust-genai 聊天传输迁移

## 目标

在不让外部 Harness 接管桌宠产品语义的前提下，引入 `rust-genai` 作为 Tauri 原生 AI provider transport。z-pet 继续拥有会话、轮次事件、上下文、人格、凭据、取消、错误诊断和桌宠动作策略；第三方库只负责模型协议与流式响应。

第一切片只迁移 OpenCode Go 的实际聊天请求。其他 provider、连接测试与模型发现保留现有实现，待第一切片通过真实服务和全量回归后再逐个迁移。

## 已确认事实

- 采用稳定版 `genai 0.6.5`，不把 beta 版本作为首轮生产依赖。
- `genai 0.6.5` 已内置 OpenCode Go adapter，并支持自定义 endpoint、认证、SSE 流和额外 HTTP headers。
- OpenCode Go 当前要求 `x-opencode-session`；`rust-genai` 的内置 adapter 不会自动添加该 header，因此由 z-pet 的薄适配层显式补齐。
- 仅官方 OpenCode Go API 根地址、`openai-chat-completions` 格式且未启用桌宠工具调用的请求进入首轮新 transport；另外排除 `minimax-` 前缀和带 `::` namespace 的模型，避免 SDK 自动修改显式协议或模型 ID。

## 验收标准

- OpenCode Go 文本聊天通过 `rust-genai` 发起，并继续向前端发送既有 `AiChatEvent` 增量事件。
- 请求保留原生取消、120 秒总超时、错误类型映射和脱敏诊断，不向前端暴露 provider 响应正文或密钥。
- OpenCode Go 的 `x-opencode-session` header、历史和图片消息转换有自动测试覆盖；未迁移的工具请求保留原路线。
- 原有 provider 行为不变，前端无需知道底层 transport 已切换。
- `npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 与 `git diff --check` 通过，并完成一次真实 OpenCode Go 流式聊天验证。

## 分步交付

- [x] 引入 `genai 0.6.5`，建立仅承担协议转换的 native transport 模块。
- [x] 将符合条件的 OpenCode Go 流式与非流式聊天切换到新模块。
- [x] 添加 route、消息转换、header、流式事件和错误映射测试。
- [x] 完成真实服务与仓库全量验证，记录首轮迁移结果。
- [x] 根据首轮结果确定后续迁移顺序。
- [x] 2026-09-26：与 ZP-2026-0017 完成响应体读取预算统一（`response_budget.rs` 覆盖全部自有 native HTTP 读取与 SSE 累积；任务归档），为扩展通用 endpoint 扫清前置条件。
- [x] 2026-09-26：第二切片——genai 路由扩展到任意显式配置的 OpenAI-compatible Chat Completions 根地址（含无密钥本地服务）。OpenCode Go 根地址继续用内置 Go adapter 与 `x-opencode-session`；其他根地址走 `AdapterKind::OpenAI`，无密钥请求通过 `AuthData::RequestOverride` 完全省略 Authorization header。模型名以 `-none/-low/-medium/-high/-xhigh/-max/-minimal` 结尾的请求保留旧路线（上游会裁剪模型名并注入 reasoning_effort）；未显式配置根地址的默认 endpoint 也暂留旧路线。新增 route 矩阵、session header 作用域、无密钥流式 / 非流式 header 与模型保持回归。
- [x] 2026-09-26：第三切片——Anthropic Messages 与 Gemini GenerateContent 的纯文本聊天（含图片输入）迁移到 genai。Anthropic 走上游 `AdapterKind::Anthropic`（`x-api-key` + `anthropic-version`、`{base}/messages`、system 提升与 base64 image source），Gemini 走 `AdapterKind::Gemini`（`x-goog-api-key`、`streamGenerateContent?alt=sse`、systemInstruction 与 inline_data）；两者沿用旧实现的 1024 输出 token 上限。`openai-compatible + anthropic-messages` 单模型覆盖路线同样进入 genai。工具请求、`::` 模型与带 SDK 改写后缀的模型 ID（Gemini 另含 `-zero`）保留旧路线；Anthropic / Gemini 当前无本机凭据，真实服务验证待凭据补齐后执行，loopback 回归已覆盖 URL、header、payload、SSE 与错误分类。
- [x] 2026-09-26：第四切片——`openai-compatible + openai-responses` 的显式根地址聊天迁移到 genai（`AdapterKind::OpenAIResp`）。system 消息按旧实现提升为顶层 `instructions`（无 system 时回填默认指令），始终携带 `reasoning.effort: high` 与 `store: false`；非流式保留 `gpt-5.5` ↔ `openai/gpt-5.5` 模型名重试；`::` 模型与 effort 后缀模型保留旧路线，隐式默认 endpoint 也暂留旧路线。新增路由矩阵、instructions / input_text / input_image / reasoning 映射、模型重试与 SSE 流式回归；`live_openai_responses_chat` 真实入口已备。
- [x] 2026-09-26：第五切片——连接测试与模型发现随各 provider 一并验收：四条连接测试与模型发现全部经 `response_budget.rs` 有界读取，现有回归（header、payload、脱敏、无密钥策略、endpoint 规整）在全量测试中通过；它们本就不经过聊天 transport，不需要迁移。遗留默认 endpoint（wecodemaster）本机凭据已失效（401），无法真实验证，继续留在旧路线。
- [x] 2026-09-26：收尾裁决（qzq 确认收尾）——旧实现按上文保留边界暂留；三类残余流量（工具请求、SDK 改写形状、隐式默认 endpoint）的去向分流到 [ZP-2026-0080](../done/ZP-2026-0080-native-ai-legacy-adapter-retirement.md) 独立裁决后再执行删除。本任务以"genai 承接全部四条 native 聊天格式纯文本请求 + 连接测试 / 模型发现验收"收口。

## 旧实现保留边界（2026-09-26 盘点）

genai 已承接全部四条 native 聊天格式的纯文本请求（含图片输入）后，旧 native HTTP adapter（`providers/` 四文件与流式 `build_request` 分支）仍承接以下流量，删除前需逐项裁决：

1. **pet action 工具请求**（仅非流式 `ai_complete_text_chat`；流式 legacy 分支从不发送工具 schema）：`suggest_pet_action` 为默认关闭的高级能力，从未真实服务验证；迁移到 genai 需实现工具 schema 注入、`ToolCallChunk` 解析与"endpoint 拒绝工具后无工具重试"，且需真实服务验证后才能删除旧实现。属产品/架构取舍，见 ADR 0001。
2. **SDK 改写形状**：`::` 命名空间模型（genai 会拆掉命名空间）、Go 根地址 `minimax-` 前缀（上游自动改走 Anthropic 协议）、OpenAI/Gemini/Responses 的 `-<effort>` / Gemini `-zero` 后缀模型（上游裁剪模型名并注入 reasoning 选项）。这些形状按定义无法用 genai 忠实发送，删除旧实现即放弃对它们的支持（或接受 genai 改写行为）。
3. **隐式默认 endpoint**（未配置根地址时的 wecodemaster 兜底）：本机凭据失效，无验证途径。
4. **连接测试与模型发现**：自有最小请求实现（非聊天 transport），已随本任务验收，不随聊天旧实现删除。

流式 legacy 分支与 genai 分支现已等价覆盖纯文本（streaming `build_request` 从不发送工具），其删除仅受第 2、3 项约束；非流式另受第 1 项约束。

原定下一阶段顺序：先与 ZP-2026-0017 统一响应体读取预算，再扩展通用 Chat Completions（包括无密钥本地服务）；随后迁移 Anthropic / Gemini；最后迁移有特殊 reasoning、模型名重试和终态行为的 Responses。2026-09-13 用户追加了 [Pi 接入实验](../done/ZP-2026-0020-pi-chat-experiment.md)，当前先完成对照，不因为上游支持众多供应商就全面扩展。最终保留哪些底层实现，应在实验后重新确认。连接测试和模型发现应随对应 provider 一并验收；旧实现只有在对应能力和错误样本通过后才删除。

## 非目标与边界

- 不引入 DeepSeek Harness、Pi Harness 或新的 sidecar 进程。
- 不把会话、记忆、工具权限、桌宠动作和 UI 状态机交给 `rust-genai`。
- 不在首轮重写 provider 设置、凭据文件或前端 gateway contract。
- 不声称 `rust-genai` 自动兼容 OpenCode Go 的全部私有约定；这些约定必须由测试固定。

## 风险与回退

主要风险是消息投影差异、SSE 终态差异、错误分类变化和依赖体积增加。新 transport 通过窄 route 开关接入；发生回归时可移除该分支，立即回到现有 OpenAI-compatible 实现，不涉及用户数据迁移。

已确认的剩余限制：`genai` 使用 `reqwest 0.13`，当前旧实现是 `0.12`，两版本暂时共存。2026-09-26 起 z-pet 自有的全部 native HTTP 读取（主请求、错误响应、连接测试、模型发现、Responses SSE 累积）已由 `response_budget.rs` 统一限制为 4 MiB（见 ZP-2026-0017）；但 `genai` SDK 内部的原始 HTTP / 错误正文读取仍没有前置字节上限，扩大到任意 endpoint 前应继续评估该边界。尚未执行 Windows 打包或桌面窗口关闭的人工验收。

## 验证记录

### 2026-09-26 第五切片（连接测试 / 模型发现验收与保留边界盘点）

- 连接测试（chat-completions / responses / anthropic / gemini）与模型发现的既有回归在 352 项 Rust 全量中全部通过；全部读取路径自第一切片起有界。
- wecodemaster 遗留凭据经 `/v1/models` 探测返回 401（失效），默认 endpoint 无法真实验证，保留旧路线。
- 形成上文"旧实现保留边界"：删除旧实现需要（a）裁决 pet action 工具路线迁移或放弃、（b）接受 SDK 改写形状的行为变化或保留排除、（c）默认 endpoint 凭据恢复验证。在此之前旧实现按任务门禁继续保留。

### 2026-09-26 第四切片（Responses）

- `cargo test --manifest-path src-tauri/Cargo.toml`：352 通过 / 9 个 live 用例默认忽略；新增 Responses 路由矩阵、instructions / input_text / input_image / reasoning.effort 映射、WeCode 模型名 404 重试、SSE 流式与默认指令回填回归；测试夹具支持顺序多请求。
- 真实验证：ICU（`rehdasu.cn/v1`，openai-responses）当前上游限流，直连同形状请求同样返回 429（"Upstream rate limit exceeded"），服务侧状态而非本切片代码问题；`live_openai_responses_chat` 入口与凭据 ref 已备，待限流解除后补跑。OpenCode Go 订阅同日持续 429。

### 2026-09-26 第三切片（Anthropic / Gemini）

- `cargo test --manifest-path src-tauri/Cargo.toml`：348 通过 / 8 个 live 用例默认忽略；新增路由矩阵（含 `claude-haiku-max` 不裁剪、`gemini-*-high/-zero` 保留旧路线）、Anthropic system / image / max_tokens / header 请求映射、Anthropic SSE（`event:` 名匹配）、Gemini systemInstruction / inline_data / maxOutputTokens / `?alt=sse` 流式、无凭据前置拒绝等回归。
- 真实服务验证：本机凭据库无 Anthropic / Gemini 条目，本轮未执行真实调用；错误分类复用既有 `map_ai_http_status` 映射并有 loopback 覆盖。待用户提供凭据后按 `live_opencode_go_chat` 同样的边界补真实流式验证。

### 2026-09-26 第二切片（通用 Chat Completions）

- `cargo test --manifest-path src-tauri/Cargo.toml`：342 通过 / 8 个 live 用例默认忽略；genai transport 新增通用根地址、无密钥 header、session header 作用域与模型名保持回归。
- `npm test -- --maxWorkers=2`：268 文件 / 2,922 测试通过；`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。首次全量在本机高负载（load 100+）下出现 ops/pi 重测试偶发超时，单测复跑通过，限流并发后全量稳定通过，与本次改动无关。
- 真实验证：OpenCode Go 订阅当前持续返回 429（新代码正确映射为 `rate-limited` / 401 类分类），本轮未能完成 Go live 聊天复核，待服务恢复后补跑 `live_opencode_go_chat`。无密钥路径新增 `live_local_keyless_chat` 真实入口（`ZPET_GENAI_LIVE_LOCAL_BASE_URL` / `ZPET_GENAI_LIVE_LOCAL_MODEL`），本机未安装 Ollama / LM Studio，留待有本地服务时执行；loopback 回归已覆盖真实 SDK HTTP 栈的 URL、header 与流式行为。

2026-09-13，在当前工作区完成第一切片：

- `cargo test --manifest-path src-tauri/Cargo.toml`：168 通过；真实服务用例默认忽略，以免常规回归消耗订阅额度。
- 新增 10 项自动回归，覆盖 endpoint / header、历史和图片投影、中文和重复增量、首段早于服务端完成、reasoning 过滤和内容预算、空流 / 截断 / 无效 JSON、嵌套 HTTP 错误脱敏、既有 Channel 终态、首包前和增量间取消关闭 socket。
- 单独运行 `live_opencode_go_chat`：使用本机已有凭据引用，`deepseek-flash`、`kimi-k3` 均通过流式和非流式请求。短提示词为 `Reply with exactly OK.`；首段分别约 2.23 秒、8.08 秒，流式总时间约 2.23 秒、8.26 秒。这是单次功能验收，不是延迟基准；图片仅做协议转换回归，未声称实际模型已通过图片理解验收。
- 真实验收入口：设置非敏感 `ZPET_GENAI_LIVE_CREDENTIAL_REF` 后运行 `cargo test --manifest-path src-tauri/Cargo.toml --lib live_opencode_go_chat -- --ignored --nocapture`。测试自行通过现有本机凭据边界读取 key，不把 key 放入命令行或测试输出。
- `npm test`：197 个文件、1,947 项测试通过。
- `npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。

## 长期结论回填

已回填 `ai-provider-integration.done.md`、`ai-gateway.done.md`、`companion-chat-framework.doing.md`，并在 ADR 0001 中补充底层 SDK 复用的落实记录。2026-09-26 第二至五切片后再次回填 Provider Integration（四格式路由、无密钥 override、模型排除、旧实现保留边界、响应体预算）与 companion-chat-framework（genai 现状、预算合并）；旧实现退场裁决由 ZP-2026-0080 承接。

## 收尾记录（2026-09-26）

验收证据：分支 `zp-2026-0019-genai-followup`（5 个阶段提交，28c64ca6 → 34f95a92，已推送 origin）完成迁移主体——

- genai（0.6.5）承接全部四条 native 聊天格式的纯文本请求（含图片输入）：任意显式根地址 Chat Completions（含无密钥本地服务；Go 根地址用上游 Go adapter + `x-opencode-session`）、显式根地址 Responses（instructions 提升、`reasoning.effort: high`、WeCode 模型名重试）、Anthropic Messages（含 openai-compatible 单模型覆盖）、Gemini GenerateContent；沿用原生取消、120 秒总超时、错误分类、脱敏与 4 MiB 内容预算。
- 前置统一响应体读取预算并归档 [ZP-2026-0017](./ZP-2026-0017-native-ai-response-budget.md)；连接测试与模型发现随任务验收（全量回归通过，独立于聊天 transport）。
- 全量门禁：`cargo test` 352 通过（9 个 live 用例默认忽略）、`npm test` 268 文件 / 2,922 测试、`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 均通过。
- 真实服务验证：第一切片 OpenCode Go 流式 / 非流式已于 2026-09-13 真实验收；2026-09-26 复核期间 OpenCode Go 与 ICU 均持续上游 429（直连同形状请求同 429，服务侧状态，错误分类正确映射），Anthropic / Gemini 无本机凭据——本轮 live 复核由 qzq 按已记录入口自行补验，不阻塞收尾。
- 收尾裁决（qzq 确认）：旧 native adapter 按"旧实现保留边界"暂留，三类残余流量分流 [ZP-2026-0080](../done/ZP-2026-0080-native-ai-legacy-adapter-retirement.md) 裁决后删除。

2026-09-28 后续裁决：ZP-2026-0080 确认迁移期兼容层暂留并收紧分流；补齐 compatible Gemini 的 command resolver、非流式 fallback 与连接测试，纠正本任务早期“Anthropic 不裁剪模型名”的判断，同时解除 Responses effort 后缀与非 Go MiniMax 的过宽排除。当前模型保真矩阵以 [Provider Integration](../../architecture/ai/ai-provider-integration.done.md#rust-genai-native-transport) 为准，以上保留为历史迁移验收记录。
