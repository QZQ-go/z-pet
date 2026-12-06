# AI Gateway

> 状态：done
> 维护人：qzq
> 最后更新：2026-11-02（ZP-2026-0159：图像理解路线快照、附件受控引用与 worker v7）
> 更新触发：新增 AI 接入代码、引入外部 Agent/Provider、定义应用级 AI 事件或命令、图片输入与委托分析路线、桌宠套组中的 AI 个性配置或本机凭据边界变化

## 职责

`AI Gateway` 是 AI 能力接入 `z-pet` 的唯一边界。

它的职责不是直接控制 UI，而是把外部 AI 系统的状态、事件和结果规范化成应用内部能消费的高层信号，再交给运行时或控制面处理。

## 当前状态

当前仓库已经落地第一阶段 AI Gateway：

- `src/ai/ai-provider-registry.ts`：provider 列表、展示名、env var 提示与第一阶段能力声明
- `src/ai/ai-chat-events.ts`：应用级聊天事件、情绪建议事件与最小 `PetActionIntent` / `pet-action-suggested` contract
- `src/ai/ai-gateway.ts`：应用级聊天 executor，接收 provider-neutral text / image parts，把 provider stream 转成 `AiChatEvent`
- `src/ai/ai-gateway-service.ts`：credential 解析、provider 校验与 Gateway service 入口
- `src/ai/ai-tauri-text-chat-runner.ts`：Tauri 原生聊天 runner，把聊天请求交给 Rust 命令并路由到 Pi 执行层
- `src/ai/ai-credential-store.ts`：前端侧 credential store 抽象与持久化驱动接口
- `src/ai/ai-tauri-credential-persistence.ts`：通过 Tauri command 调用默认本机 `~/.zpet/credentials.json` 凭据文件的持久化驱动；legacy keychain 驱动保留为兼容能力
- `src-tauri/src/commands/ai.rs`：Tauri 侧 AI command 入口，保留 `ai_complete_text_chat`、`ai_test_connection`、`ai_discover_models` 与凭据命令的对外路径
- `src-tauri/src/commands/ai/`：Tauri 侧 AI native implementation，按 credentials、routing、messages、discovery 和 connection tests 拆分；从 `~/.zpet/credentials.json` 读取 key，所有受支持 API format 的模型 HTTP / SSE 调用统一经 Pi worker 执行，Rust 侧不再保留自有 wire adapter
- `src-tauri/src/commands/ai/pi_transport.rs`、`pi_runtime.rs`、`ops/pi/`：macOS Apple Silicon / Windows x64 的 Pi AI / Agent Core 请求进程，复用凭据与事件边界；安装包自带执行资源与私有 Node，文件助理在受支持路线自动启用。见 [Pi 执行层](./pi-execution-layer.done.md)
- `src/ai/pet-action-dispatcher.ts`：provider-neutral `PetActionIntent` 进入运行时前的最小 allowlist / fallback / reject 裁决层；当前不直接执行 Runtime 动作
- `src/chat/pet-chat-ai-responder.ts`：Chat UI 的 responder，组装 persona / 消息并进入自有轮次边界
- `src/ai/companion-agent-bridge.ts`、`src/ai/companion-gateway-adapter.ts`：请求内的事件归属与终态过滤，再调用现有 Gateway service；完整框架建设状态见 [companion-chat-framework.done.md](./companion-chat-framework.done.md)
- ZP-2026-0159（2026-11-02）：`StreamAiTextChatInput.imageAnalysisRoute` 携带发送边界解析的可选图像理解用途路线快照（`AiImageAnalysisRouteSnapshot`），经 runner 的 `imageAnalysis` 参数冻结到原生 assistant 任务供 `analyze_image` 委托子请求使用；显式支持视觉的主聊天路线可声明 `view_image`，非视觉主聊天路线仅在图像理解用途就绪时声明 `analyze_image`。聊天附件投影（`pet-chat-ai-message-projection` + reply-controller）按同一快照在 pixels 与受控 `zpet-attachment:` 引用间选择，图片字节不进入文本主模型的请求。

这篇文档的作用是继续约束 AI 逻辑不要散落到：

- `src/pet-app.ts`
- `src/runtime/pet-runtime.ts`
- `src/shell/pet-window.ts`
- 普通偏好设置、套组导入导出或窗口控制代码

## 第一阶段技术路线

第一阶段 AI Gateway 采用 OpenCode 风格路线：provider registry + API format route + provider adapter / transform。

也就是说，`z-pet` 不让 UI、Runtime 或套组直接拼 provider HTTP payload；自 ZP-2026-0129 完成收敛后，全部受支持 API format 的模型调用都由 Pi 私有 Node worker 拥有，自有 native wire adapter 与 WebView AI SDK fallback 已删除。Gateway 内部把 provider 私有 stream 规范化为应用级聊天事件。

截至 2026-12-06，新建 AI 配置默认使用 OpenAI 官方 provider 与 `gpt-6.2-sol`。`openai-compatible` 仍作为高级用户手动填写兼容 endpoint 的通用入口；OpenCode Go 作为用户可见 service preset 提供固定的 API 根路径、模型推荐和 `x-opencode-session` 协议兼容头，但不新增 provider id，也不读取用户本机 OpenCode 配置文件或 auth store。Gateway 不引入新的 `wecode` provider id；z-pet 的 provider settings、credential store、连接测试和诊断都由 z-pet 自己拥有。当前内置推荐的核对与维护证据见 [AI 模型推荐目录审计](../../material/reports/ai-model-recommendation-catalog-audit-2026-12-06.md)。

已原生拥有的聊天请求由 Tauri-side `ai_stream_text_chat` 流式命令执行，`ai_complete_text_chat` 保留非流式调用。TypeScript AI Gateway 仍负责 provider 校验、credential 状态判断、vision capability gate 和应用级事件输出。Gateway 输入已经从纯文本扩展为 provider-neutral message parts：`text` part 用于普通聊天，`image` part 用于本轮用户图片附件。Rust 命令从本机 `~/.zpet/credentials.json` 读取 key，并按 `apiFormat` 把聊天、标题、图片、连接 probe 与 auth-status 路由到共享 Pi worker（OpenAI Responses、Chat Completions、Anthropic Messages、Gemini GenerateContent 均由 Pi SDK 转换 wire）；图片 parts 经 v7 worker 契约传入，`imageTools` / `imageAnalysis` 能力位及独立图片 tool-result 通道承载 `view_image` 和受控附件引用读取。`view_image` 交付图片像素供主模型继续看图；`analyze_image` 由原生 broker 通过凭据边界启动关闭工具的受限视觉子请求，返回有界分析文本。命令只返回规范化文本、动作建议或脱敏错误对象；错误对象包含 provider-neutral diagnostic summary，例如 provider、model、apiFormat、endpoint kind、redacted baseURL origin、credential source、HTTP status、error kind、failure stage，以及可选 requestId 和 causeCode。Chat UI、Control Surface、Pet Runtime 和桌宠套组都不能读取明文凭据或 provider 原始响应。provider / model / baseURL / apiFormat 这类非敏感设置由 app-scoped AI settings store 保存。后续如迁移到其他隔离执行边界，对外仍应保持同一套应用级事件契约。

native runner 对未知内部错误码保留受限 causeCode 与合法阶段，UI 类别归为 `unknown`；未分类异常不再自动归为 provider 不可用。每次流式请求尝试的 requestId 同时进入 dispatch trace、native summary 和独立开发日志；重试分配新编号。debug 默认详细采集、release 禁止正文的边界，以及 `ops:chat-diagnostics` 查询入口见 [本机诊断架构](../local-diagnostics.done.md)。这些私有正文不进入 Gateway 对外事件或普通诊断导出。

这个路线拆成六篇长期子文档：

- `docs/architecture/ai/ai-provider-integration.done.md`：provider / model / SDK adapter / transform 边界
- `docs/architecture/ai/ai-provider-configuration.done.md`：z-pet 独立 provider 设置、连接测试和脱敏诊断边界
- `docs/architecture/ai/ai-pet-persona.done.md`：suite-scoped 桌宠个性、prompt assembly 和 OpenClaw persona 借鉴边界
- `docs/architecture/ai/ai-credential-boundary.done.md`：API key、token 和本机连接凭据边界
- `docs/architecture/ai/ai-chat-runtime-events.done.md`：流式文本、情绪建议、动作建议和错误状态如何输出给 UI / runtime
- `docs/architecture/ai/ai-pet-action-intents.done.md`：LLM tool/function calling、结构化动作建议、MCP / OpenClaw 外部适配如何统一收口成受控桌宠动作意图

## 当前承担的内容

- Provider / model / baseURL / apiFormat 到共享 Pi worker 路线的映射
- Suite-scoped persona 到 system-level chat context 的组装边界
- API key / token 的本机凭据边界和缺失凭据错误
- 请求与流式响应的规范化
- provider-neutral text / image message parts 到 native provider payload 的内部转换；不支持 vision 的 route transport / model 在 provider 调用前返回脱敏 `unsupported-capability`
- AI 状态到应用级聊天事件的映射
- 错误状态与 recoverable setup 状态；native registry 与 Channel 承接取消，Pi worker 子进程在等待 HTTP 首包或后续正文时可直接终止回收
- 模型原生 tool/function calling、assistant emoji 情绪标记、structured JSON 或外部 agent payload 到内部 `PetActionIntent` 的规范化边界；当前不从 assistant 普通文本关键词推断情绪或动作，普通聊天的基础表情反馈可由 assistant 自愿输出的 emoji 情绪标记触发，provider-native `suggest_pet_action` 切片作为 post-MVP / advanced 能力保留

典型输出应是类似下面的高层信号：

- 开始忙碌
- 返回到空闲
- 建议切换到某个行为态
- 产生可供桌宠表达的情绪或动作提示

## 与桌宠套组的关系

未来桌宠套组可以携带非敏感 AI 个性配置，例如桌宠名字、性格设定、偏好描述、角色提示词、非 provider 绑定的回复能力倾向。这些内容用于定义“这只桌宠是谁、如何回应用户”，可以随套组切换、复制和导出。

当前已经落地的是 app-scoped provider 设置：provider、model 和 OpenAI-compatible `baseURL`。这些设置不属于桌宠套组，也不会随套组包导出。

默认 OpenAI 设置和用户手动保存的 OpenAI-compatible 设置同样属于 app-scoped provider 设置，不能把 endpoint、model 或凭据混入桌宠套组导出。

但 provider API key、access token、账号凭据、本机路径和其他敏感连接信息必须留在本机凭据边界。导入别人分享的套组后，如果缺少本机凭据，AI Gateway 应把它表达为需要本机补充连接设置，而不是要求套组包携带原作者密钥。

## 不应承担的职责

AI Gateway 不应直接负责：

- DOM 更新
- 桌宠素材切换
- 上下文菜单或控制台 UI
- Tauri 窗口操作
- 把 provider 私有协议泄漏给其他模块
- 绕过 `Pet Action Dispatcher`、`Pet Scheduler` 或 `Pet Orchestrator` 直接执行桌宠动作

## 落地约束

继续实现 AI 时，优先遵守以下约束：

- 新代码应集中到独立目录或独立前缀文件中
- 运行时只接收已经规范化的应用级信号
- 控制面只展示 AI 状态，不解析 provider 原始响应
- 可分享的 persona / prompt 与本机 provider / model / baseURL / API key / token / credential 必须分离
- AI Gateway 不应把 provider 私有协议或敏感凭据泄漏给桌宠套组、运行时或控制面
- MCP / OpenClaw 等外部 agent 集成只能作为 adapter 进入内部动作意图链路，不能成为 `Pet Runtime` 的内部协议

## Related Docs

- `docs/architecture/ai/ai-provider-integration.done.md`
- `docs/architecture/ai/ai-provider-configuration.done.md`
- `docs/architecture/ai/ai-pet-persona.done.md`
- `docs/architecture/ai/ai-credential-boundary.done.md`
- `docs/architecture/ai/ai-chat-runtime-events.done.md`
- `docs/architecture/ai/ai-pet-action-intents.done.md`
- `docs/architecture/state/pet-suite-profile-boundary.done.md`
- `docs/product/AI桌宠聊天产品说明.md`

## 维护检查点

后续改动 AI 代码时，必须同步维护：

- 代码位置
- 对外契约
- 与 `Pet Runtime`、`Control Surface` 的边界
- 与 `Pet Suite / Profile Boundary` 的非敏感配置和本机凭据边界
- 当前已接入和未接入的能力范围
