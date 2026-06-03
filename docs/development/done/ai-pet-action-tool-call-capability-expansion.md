# AI 桌宠动作 Tool Call 能力扩展路线

> 类型：development task plan
> 创建日期：2026-05-15
> 状态：wave 1 done; wave 2 done; wave 3 done; wave 4 done; wave 5 done; SDK fallback tool-call route done; MVP 前后续扩展暂缓
> 前置文档：`docs/development/deferred/ai-api-format-expansion.md`

## 2026-05-27 路线调整

当前产品判断是：MVP 前普通聊天中的桌宠情绪表现不再以 provider-native / SDK fallback tool-call 作为主路径，而是优先推进 `docs/development/done/ai-chat-emoji-emotion-routing.md` 中定义的 emoji -> emotion -> pet expression 路由。

本路线已经落地的 tool-call 切片继续保留，作为 provider structured output / future advanced action control / external agent adapter 的基础能力；但后续不再为了普通聊天表情继续扩展新的 provider 方言、动作 token 或 UI 产品化文案。除非 tool-call 代码阻塞基础聊天、emoji 路由或已支持 provider 的可用性修复，否则不要在 MVP 前继续扩大这条路线。

代码处理原则：

- 不立即删除已落地且通过测试的 tool-call adapter / parser / dispatcher 链路；
- 不单独拆出一个被运行时代码继续引用的“冷冻目录”；
- 保留 `PetActionIntent`、dispatcher、trigger binding 和 runtime command 作为 emoji 路由与未来高级工具调用的共同受控边界；
- 用户可见文案应弱化 tool-call 术语，避免把“不会调工具”表达成“桌宠不会有表情”。

## 背景

`AI API 格式扩展路线` 已经把主流请求格式接入到运行时路由中。当前稳定覆盖包括：

- `openai-responses`
- `openai-chat-completions`
- `anthropic-messages`
- `gemini-generate-content`
- `ai-sdk-adapter-fallback`

但是“格式可用”和“AI 能稳定调用桌宠表情 / 动作”不是同一件事。

本路线创建时的动作调用规则是：AI 不能通过普通 assistant 文本触发表情，也不能把 provider 原始 tool payload 透传给 runtime。模型必须通过结构化 `suggest_pet_action` tool/function call 产生动作建议，再由 AI Gateway 规范化为 `PetActionIntent`，最后经过 dispatcher、trigger binding 和 runtime command 才能落地。2026-05-27 后，普通聊天表情反馈的主路径调整为 emoji 情绪路由；但 tool-call 产生的动作建议仍必须遵守这条 provider-neutral 规范化链路。

因此，多 API 格式接入完成后，还需要单独收口以下问题：

- 每个支持 native tool/function calling 的 `apiFormat` 是否都携带了等价的 `suggest_pet_action` schema；
- 每个格式的 provider-specific tool result 是否都能转成统一动作建议；
- AI tool schema 暴露的 `actionToken` 是否和 TypeScript dispatcher / runtime / action editor 已落地能力一致；
- 不支持 tools 的 endpoint / model 是否只降级为纯文本聊天，而不是误以为动作也可用；
- `ai-sdk-adapter-fallback` 是否继续保持文本兼容路线，还是补齐 AI SDK tools 以支持动作调用。

## 当前事实

### 已接通的 native tool-call 路线

当前 `src-tauri/src/commands/ai.rs` 已经为下列 native 格式生成并解析 `suggest_pet_action`：

- OpenAI Responses：请求使用 `tools[].type/name/parameters`，响应从 Responses output / stream 中提取 `function_call.arguments`
- OpenAI chat-completions：请求使用 `tools[].function`，响应从 `message.tool_calls[].function.arguments` 提取
- Anthropic Messages：请求使用 `tools[].input_schema`，响应从 `tool_use.input` 或 stream `input_json_delta` 提取
- Gemini GenerateContent：请求使用 `tools[].functionDeclarations`，响应从 `functionCall.args` 提取

这些路线解析出的结果不会携带 provider tool id、raw payload、credentials、DOM selector、本机路径或 Tauri command 名称，下游只看到应用级动作建议。

### SDK fallback 动作能力边界

`ai-sdk-adapter-fallback` 已在后续路线中补齐受控 SDK tools 接入，但仍按 route 分批开放。当前 OpenAI 官方 provider 与 OpenRouter fallback 会向 AI SDK `streamText` 传入 `suggest_pet_action`，并把合法 SDK `tool-call.input` 转换成 `pet-action-suggestion`；provider / model 拒绝 tools 时会重试一次无工具纯文本请求。

以下场景当前仍只能文本聊天，不能按项目规则触发表情：

- 用户把 Anthropic / Gemini 显式切回 `ai-sdk-adapter-fallback` 的路线；
- Anthropic / Gemini 中被显式切到 SDK fallback 的模型。

### 历史能力不一致点（波次 1 已修正）

波次 1 前，Rust 侧 `suggest_pet_action` schema 暴露的 `actionToken` enum 少于 TypeScript dispatcher / runtime 已支持的动作。

当时 Rust tool schema 只开放：

- `feedback-head-pat`
- `feedback-shy`
- `rest-phone`
- `rest-tiptoe`
- `rest-popsicle`
- `rest-looking`
- `expression`
- `expression-singing`
- `expression-crying`
- `expression-angry`

TypeScript dispatcher / runtime 还支持：

- `expression-happy`
- `expression-sleepy`
- `expression-smug`
- `expression-confused`

这曾导致模型无法通过明确 `actionToken` 调用这些已经落地的表情。部分表情可以通过 emotion fallback 间接触发，例如 `happy`、`sleepy`、`confused`，但 `expression-smug` 没有当前 emotion fallback 等价项，基本无法从 AI tool-call 路线触达。2026-05-15 的波次 1 已把 Rust schema 补齐到和 dispatcher / runtime 的低风险表情 token 对齐。

## 目标

- 让已落地的低风险桌宠动作能力在 AI tool schema、dispatcher、runtime 和 action editor 之间保持一致；
- 让每个 native API format 使用等价的 `suggest_pet_action` 业务 schema，只在外层适配 provider 方言；
- 防止 Rust tool enum、TS dispatcher allowlist、runtime action mode、trigger binding 再次漂移；
- 明确 `ai-sdk-adapter-fallback` 的动作能力边界；
- 保持 Chat UI、Pet Runtime 和 Pet Suite 只消费 provider-neutral `PetActionIntent`，不依赖 provider 原始 tool payload。

## 非目标

- 不引入任意本机命令执行、文件读写、窗口控制或素材配置修改能力；
- 不让 LLM 直接新增、删除、重命名或修改动作组；
- 不把 MCP / OpenClaw 作为基础聊天动作调用的前置依赖；
- 不把 provider raw tool payload、tool call id、API key 或完整请求体暴露给 TypeScript runtime；
- 不要求所有 fallback provider 在第一波都支持动作调用。

## 推荐概念

- `petActionToolSchema`：内部业务 schema，描述 `suggest_pet_action` 可接受字段和 token；
- `toolSchemaAdapter`：把内部 schema 转成 OpenAI Responses、chat-completions、Anthropic、Gemini 或 AI SDK 格式；
- `actionCapabilityRegistry`：桌宠当前允许 AI 建议的低风险动作 token 来源，至少应和 dispatcher / runtime 可执行能力对齐；
- `actionToolCapability`：路由层标记某条 provider/model/apiFormat 是否请求 tools，以及 tools 被拒绝后如何降级；
- `toollessTextFallback`：endpoint / model 拒绝 tools 时的纯文本降级路线。

这些概念不要求一次性全部新增成独立模块，但实现时应避免继续把 token enum 手写散落在 Rust schema、TypeScript dispatcher 和测试 fixture 中。

## 波次 0：现状固化与能力矩阵

状态：planned。

目标：

- 不改变运行时行为；
- 用测试和文档固定当前每条 `apiFormat` 的动作能力状态；
- 明确哪些 token 已在 runtime 落地但没有暴露给 AI tool schema。

建议改动：

- 补一份能力矩阵测试或快照，覆盖：
  - `resolveAiModelRoute(...).toolCalls`
  - native command 是否带 `suggest_pet_action`
  - SDK fallback 是否不带 tools
  - endpoint 拒绝 tools 后是否重试无工具请求
- 在 Rust 测试中显式断言当前 tool enum；
- 在 TS 测试中显式断言 dispatcher token 与 runtime action group mode 的关系；
- 标注当前不一致项，作为后续波次修复依据。

验收：

- `npm test` 通过；
- `cargo test` 通过；
- 文档中的能力矩阵能解释当前用户可见行为。

## 波次 1：统一 AI 可调用动作 token

状态：已完成（2026-05-15）。

目标：

- 让 `suggest_pet_action` schema 暴露的 `actionToken` 和已落地低风险动作能力对齐；
- 优先补齐当前已在 runtime / dispatcher 存在但未暴露给模型的表情 token。

建议改动：

- 把 Rust `create_suggest_pet_action_parameters()` 的 `actionToken.enum` 补齐：
  - `expression-happy`
  - `expression-sleepy`
  - `expression-smug`
  - `expression-confused`
- 检查是否需要同时加入未来已稳定的低风险 token，例如后续新增表情动作组；
- 为 Rust tool schema 增加测试，确保上述 token 出现在所有格式共享的 schema 中；
- 为 TS dispatcher 增加测试，确保 Rust schema 所列 token 都能被 dispatcher canonicalize 或被明确拒绝。

验收：

- OpenAI Responses、chat-completions、Anthropic、Gemini 的请求 schema 都包含新增表情 token；
- 模型返回 `expression-happy`、`expression-sleepy`、`expression-smug`、`expression-confused` 时，native parser 能输出动作建议；
- dispatcher 不再把这些 token 当作 unknown action；
- runtime adapter 能把 accepted token 转成 `play-action-group` command。

落地结果：

- `src-tauri/src/commands/ai.rs` 已新增 `PET_ACTION_TOOL_ACTION_TOKENS`，`create_suggest_pet_action_parameters()` 由该常量生成 `actionToken.enum`，避免 Rust schema 内继续散落手写 token 列表；
- Rust schema 已补齐 `expression-happy`、`expression-sleepy`、`expression-smug`、`expression-confused`；
- OpenAI Responses、OpenAI chat-completions、Anthropic Messages、Gemini GenerateContent 四种 native tool schema adapter 已通过同一组 enum 测试固定；
- 四种 native parser 已覆盖新增表情 token fixture，并继续只输出应用级 `OpenAiPetActionSuggestion`；
- TS dispatcher 与 runtime adapter 现有测试已确认上述 token 能被 canonicalize，并能转成 `play-action-group` runtime command。

验收记录：

- `npx vitest run src/ai/pet-action-dispatcher.test.ts src/chat/pet-chat-action-runtime-adapter.test.ts src/ai/ai-model-routing.test.ts` 已通过（2026-05-15）；
- `cargo test --manifest-path src-tauri/Cargo.toml commands::ai` 已通过（2026-05-15）；
- `cargo fmt --manifest-path src-tauri/Cargo.toml --check` 已通过（2026-05-15）；
- `npm test` 已通过（2026-05-15）；
- `npm run build` 已通过（2026-05-15）；
- `cargo test --manifest-path src-tauri/Cargo.toml` 已通过（2026-05-15）。

## 波次 2：补齐 trigger binding 与 fallback 语义

状态：已完成（2026-05-15）。

目标：

- 让 AI 明确动作 token、emotion fallback 和 suite trigger binding 的优先级清晰；
- 避免“可解析但用户自定义绑定后不符合预期”的情况。

建议改动：

- 复查 `src/chat/pet-chat-action-runtime-adapter.ts` 中：
  - explicit `actionToken` 的 trigger binding 映射；
  - emotion-only fallback 的动作选择；
  - happy / shy 以外 emotion 是否需要套组级 trigger binding；
- 明确 `expression-smug` 是否需要 emotion 语义。如果需要，评估新增 `smug` emotion 是否值得；如果不需要，保持只能通过 explicit `actionToken` 触发；
- 确认用户在动作编辑中替换某个表情动作组后，AI trigger 仍能通过 action group id / actionToken 找到正确目标；
- 对 “binding 为 null 表示禁用” 的行为补齐测试，避免 AI fallback 绕过用户禁用。

验收：

- explicit action token 优先触发同名 action group，除非 trigger binding 明确改写或禁用；
- emotion-only intent 只使用允许的 fallback token；
- 用户禁用某个 AI trigger 后，不会通过 fallback 绕回同一个动作；
- 表情动作结束后仍回到主线 idle。

落地结果：

- `src/state/pet-trigger-bindings.ts` 已新增 `ai.action.expression-happy`、`ai.action.expression-sleepy`、`ai.action.expression-smug`、`ai.action.expression-confused`，默认分别绑定到同名表情动作组；
- `src/chat/pet-chat-action-runtime-adapter.ts` 已把 explicit `expression-happy` / `expression-sleepy` / `expression-smug` / `expression-confused` 映射到 dedicated `ai.action.*` trigger binding；binding 为 `null` 时不再继续派发 runtime command；
- emotion-only fallback 仍只把 `happy` / `shy` 作为 suite-scoped emotion trigger；`sleepy`、`confused`、`sad`、`neutral` 暂不新增长期 emotion trigger，仍使用受控本地 fallback token 顺序；`expression-smug` 暂不新增 `smug` emotion，只通过 explicit `actionToken` 触发；
- runtime projection、runtime command contract、action editor 触发方式 UI 已同步新增 explicit expression trigger token，用户可以在动作编辑中重定向或禁用这些 AI 动作入口；
- 长期架构文档 `docs/architecture/runtime/pet-action-authoring-freedom.done.md` 与 `docs/architecture/ai/ai-pet-action-intents.done.md` 已回填。

验收记录：

- `npx vitest run src/chat/pet-chat-action-runtime-adapter.test.ts src/pet-app/runtime-projection.test.ts src/runtime/pet-runtime.test.ts src/console/action-editor-panel.test.ts src/console/action-editor-card.test.ts src/state/pet-preferences.test.ts src/suite/pet-suite-package-manifest.test.ts` 已通过（2026-05-15）；
- `npm run build` 已通过（2026-05-15）；
- `npm test` 已通过（2026-05-15）；
- `cargo test --manifest-path src-tauri/Cargo.toml` 已通过（2026-05-15）。

## 波次 3：Native 格式一致性测试

状态：已完成（2026-05-15）。

目标：

- 确认四条 native tool-call 格式在业务能力上等价；
- provider 方言只影响外层 schema 形状和 parser，不影响内部 `PetActionIntent`。

建议改动：

- 为每个 native 格式增加同一组动作 token fixture：
  - `expression-happy`
  - `expression-sleepy`
  - `expression-smug`
  - `expression-confused`
- 分别测试：
  - 请求 schema 携带 token enum；
  - response / stream 中的 tool call 能解析；
  - provider raw 字段不会进入 `OpenAiPetActionSuggestion` 序列化结果；
  - malformed tool arguments 被忽略，文本聊天仍可完成。
- 保留 endpoint / model 拒绝 tools 时的纯文本降级测试。

验收：

- `cargo test` 覆盖 OpenAI Responses、OpenAI chat-completions、Anthropic Messages、Gemini GenerateContent 的新增 token；
- `npm test` 覆盖 native result 到 `PetActionIntent` 再到 runtime command 的转换；
- 不支持 tools 的 endpoint 不会触发动作，也不会导致基础聊天失败。

落地结果：

- `src-tauri/src/commands/ai.rs` 已新增同一组 expanded expression token fixture，OpenAI Responses、OpenAI chat-completions、Anthropic Messages、Gemini GenerateContent 四条 native parser 都覆盖 `expression-happy`、`expression-sleepy`、`expression-smug`、`expression-confused`；
- Rust parser 测试已补齐 malformed tool arguments 忽略行为，坏参数不会产生 `OpenAiPetActionSuggestion`；
- 既有 native schema adapter enum 测试继续固定四种 provider 方言共享同一组业务 token；
- `src/ai/ai-tauri-text-chat-runner.test.ts` 已覆盖 native structured result 到前端 `pet-action-suggestion` chunk 的新增表情 token，并确认 provider raw payload 不进入前端 chunk；
- TS dispatcher 与 chat runtime adapter 既有矩阵继续覆盖新增 token 到 `PetActionIntent` / runtime command 边界；
- 现有 endpoint / model 拒绝 tools 后重试无工具请求测试继续固定纯文本降级行为。

验收记录：

- `cargo fmt --manifest-path src-tauri/Cargo.toml --check` 已通过（2026-05-15）；
- `cargo test --manifest-path src-tauri/Cargo.toml commands::ai` 已通过（2026-05-15）；
- `npx vitest run src/ai/ai-tauri-text-chat-runner.test.ts src/chat/pet-chat-action-runtime-adapter.test.ts src/ai/pet-action-dispatcher.test.ts src/ai/ai-gateway.test.ts src/ai/ai-model-routing.test.ts` 已通过（2026-05-15）。

## 波次 4：评估 AI SDK fallback 的动作能力

状态：已完成（2026-05-15，选择方案 A）。

目标：

- 决定 `ai-sdk-adapter-fallback` 是否继续作为纯文本兼容路线，还是补齐 tool calling；
- 如果补齐，确保不同 SDK provider 的 tool events 仍转换成同一套 `PetActionIntent`。

方案 A：保持 fallback 纯文本

- 优点：实现简单，风险低，和当前文档事实一致；
- 缺点：OpenAI 官方 provider、OpenRouter 等 fallback 路线不能调用桌宠动作；
- 需要 UI / 诊断明确提示：该格式不支持 AI 动作 tool-call。

方案 B：为 AI SDK fallback 接入 tools

- 优点：OpenAI / OpenRouter / SDK provider 也能调用桌宠表情；
- 缺点：需要处理 AI SDK tool call event、provider 差异、stream result 和错误诊断；复杂度高于 native schema enum 对齐；
- 需要保证 SDK tool result 不把 provider raw payload 泄漏给 runtime。

建议：

- MVP 优先选择方案 A，并把能力限制在设置 / 诊断 / 文档中表达清楚；
- 只有当 OpenAI 官方 provider 或 OpenRouter 动作调用成为明确产品需求时，再单独开方案 B。

验收：

- 如果选择方案 A：`ai-sdk-adapter-fallback` 的 `toolCalls` 保持 false，UI 或诊断能解释“文本可用、动作不可用”；
- 如果选择方案 B：AI SDK runner 必须输出 `pet-action-suggestion` chunk，并新增 provider 覆盖测试。

决策：

- 当时选择方案 A：`ai-sdk-adapter-fallback` 继续作为纯文本兼容路线，不在本波次向 AI SDK `streamText` 注入 tools，也不把 SDK provider events 转成 `pet-action-suggestion`；
- 动作 tool-call 能力继续限定在已接入的 native API format：OpenAI Responses、OpenAI chat-completions、Anthropic Messages、Gemini GenerateContent；
- 如果后续 OpenAI 官方 provider 或 OpenRouter 的动作调用成为明确产品需求，再单独设计方案 B。

说明：该决策已经被后续“AI SDK fallback tool-call 接入”部分取代；当前 OpenAI 官方 provider 与 OpenRouter SDK fallback 已开放动作 tool-call，其他未验证 fallback 仍沿用方案 A 的纯文本边界。

落地结果：

- `src/ai/ai-model-routing.test.ts` 当时已固定 OpenAI、OpenRouter、Anthropic/Gemini 显式 SDK fallback 的 `toolCalls: false`；后续 SDK fallback tool-call 接入已把 OpenAI / OpenRouter 调整为 `toolCalls: true`；
- `src/console/ai-settings.ts` 已在默认连接摘要、配置卡片、连接诊断和请求格式说明中展示当前路线是“文本与 AI 动作”还是“仅文本聊天”；
- `src/console/ai-settings-panel.test.ts` 已覆盖 native route 显示支持 AI 动作、SDK fallback 显示仅文本，以及连接诊断展示动作能力状态；
- `src/ai/ai-sdk-text-stream-runner.test.ts` 当时已显式确认 SDK fallback 不向 AI SDK `streamText` 传入 tools，并会忽略 SDK tool events，只产出文本兼容 chunk；后续测试已改为覆盖启用 route 注入 tools、未启用 route 继续忽略 SDK tool events；
- `src/ai/ai-tauri-text-chat-runner.test.ts` 与 `src/ai/ai-default-connection-test-runner.test.ts` 继续确认 SDK fallback 不走 native tool-call 路线。

验收记录：

- `npx vitest run src/console/ai-settings-panel.test.ts src/ai/ai-model-routing.test.ts src/ai/ai-tauri-text-chat-runner.test.ts src/ai/ai-default-connection-test-runner.test.ts src/ai/ai-sdk-text-stream-runner.test.ts` 已通过（2026-05-15）；
- `npm run build` 已通过（2026-05-15）。

## 波次 5：长期文档回填

状态：已完成（2026-05-15）。

目标：

- 当波次 1 到 3 稳定落地后，把长期事实同步到 architecture / product 文档；
- 保留本文为开发路线和历史追溯。

需要回填：

- `docs/architecture/ai/ai-provider-integration.done.md`
  - 更新各 apiFormat 的 tool schema adapter 状态；
  - 明确 fallback 格式的动作能力边界。
- `docs/architecture/ai/ai-pet-action-intents.done.md`
  - 更新当前可由 AI tool-call 建议的 action token 范围；
  - 记录 explicit action token、emotion fallback、trigger binding 的关系。
- `docs/architecture/ai/ai-chat-runtime-events.done.md`
  - 确认新增 token 不改变 `pet-action-suggested` 事件 shape。
- `docs/architecture/runtime/pet-action-authoring-freedom.done.md`
  - 如动作编辑中的 AI trigger binding 语义变化，需要同步。
- `docs/product/AI桌宠聊天产品说明.md`
  - 如果 UI 明确展示某些 provider 支持 / 不支持动作调用，应同步用户可理解的产品行为。

验收：

- development 文档中的已落地波次标注完成；
- architecture 文档不再和代码事实冲突；
- 新增 token 的用户可见行为和设置说明一致。

落地结果：

- `docs/architecture/ai/ai-provider-integration.done.md` 已补齐各 `apiFormat` 的 tool schema adapter / action chunk 能力矩阵，并明确 `ai-sdk-adapter-fallback` 的 route-level 动作能力边界；
- `docs/architecture/ai/ai-pet-action-intents.done.md` 已补齐当前 native tool-call 可建议的 `actionToken` 范围，并记录 explicit action token、emotion-only fallback 与 suite-scoped trigger binding 的关系；
- `docs/architecture/ai/ai-chat-runtime-events.done.md` 已更新 native tool-call / SDK fallback 的事件边界，并确认新增 token 不改变 `pet-action-suggested` 事件 shape；
- `docs/architecture/runtime/pet-action-authoring-freedom.done.md` 已同步 AI explicit action trigger binding 的 runtime adapter 落点；
- `docs/product/AI桌宠聊天产品说明.md` 与 `docs/product/INDEX.md` 已同步用户可见的“文本与 AI 动作”/“仅文本聊天”能力说明。
- `src/ai/ai-provider-catalog.ts` 已同步 Anthropic / Gemini 默认 native route 的 provider-level `phaseOne.toolCalls`，并在长期文档中明确最终动作能力以 route-level `resolveAiModelRoute(...).toolCalls` 为准。

验收记录：

- 文档回填与代码事实核对完成（2026-05-15）；
- 针对 provider catalog 元数据同步补充了测试，并通过前端构建验证。

## 后续路线：AI SDK fallback tool-call 接入

状态：已完成（2026-05-15，OpenAI / OpenRouter SDK fallback 先行开放）。

背景：

`ai-sdk-adapter-fallback` 在 wave 4 中曾明确保持纯文本兼容路线，因此当时 OpenAI 官方 provider、OpenRouter、Anthropic / Gemini 显式 SDK fallback 都不能触发桌宠表情 / 动作。AI SDK 本身支持 `streamText({ tools })`、`fullStream` 中的 `tool-call` part、`onStepFinish.toolCalls`，以及 `experimental_onToolCallStart` / `experimental_onToolCallFinish` 这类 tool lifecycle callback；本轮已在 SDK fallback 内补齐 `suggest_pet_action` adapter，并先开放 OpenAI 官方 provider 与 OpenRouter route。

目标：

- 让 SDK fallback provider 在支持 tools 时也能产生同一套 `pet-action-suggestion` chunk；
- 保持 SDK provider tool event 只在 AI Gateway / runner 内被解析，不能把 raw SDK chunk、tool call id、provider payload 或 credentials 暴露给 runtime；
- 保持“动作能力失败不破坏基础文本聊天”的降级能力；
- 让设置页和连接诊断只在当前 route 真正支持 SDK tools 时显示“文本与 AI 动作”。

建议拆分：

1. **SDK tool 行为固化**
   - 为 `src/ai/ai-sdk-text-stream-runner.test.ts` 增加当前 SDK `fullStream` tool part fixture，覆盖 `tool-call`、`tool-input-*`、`tool-result`、error 和纯文本混合流；
   - 明确只接受 `toolName === "suggest_pet_action"`，其他 SDK tool event 必须忽略；
   - 明确 malformed input 不产生动作建议，文本 delta 仍可输出。
2. **共享业务 schema / adapter**
   - 抽出或复用 `suggest_pet_action` 的字段定义、action token enum 和校验逻辑；
   - 新增 AI SDK tool adapter，把内部业务 schema 转成 AI SDK `tools` 输入；
   - 不把 SDK tool 的 `execute` 设计为直接操作 runtime；SDK tool 只能产生应用级动作建议。
3. **SDK runner 输出动作 chunk**
   - 扩展 `AiSdkStreamTextInput`，允许在受控 route 下向 `streamText` 传 `tools`；
   - 从 SDK `fullStream` 或 `onStepFinish.toolCalls` 提取 `suggest_pet_action` input，规范化成 `AiTextStreamPetActionSuggestion`；
   - 确保输出仍是 `string | { type: "pet-action-suggestion"; intent: ... }`，由现有 `AI Gateway -> PetActionIntent -> dispatcher -> trigger binding -> runtime command` 链路执行。
4. **无工具降级**
   - 当 SDK provider / model 拒绝 tools 或返回 unsupported capability 时，重试一次无 tools 文本请求；
   - 降级后 route / 诊断应能解释“文本可用、AI 动作不可用”，不能把它误报为 provider 完全不可用。
5. **route 能力开放**
   - 在 SDK fallback tool-call 稳定后，再把 OpenAI 官方 provider、OpenRouter 或其他已验证 SDK provider 的 `resolveAiModelRoute(...).toolCalls` 从 `false` 调整为有条件 `true`；当前已先开放 OpenAI 官方 provider 与 OpenRouter；
   - Anthropic / Gemini 显式 `ai-sdk-adapter-fallback` 是否开放动作，应按 SDK provider fixture 单独验证，不应自动继承 native route 能力；
   - 更新 AI 设置页、连接诊断、provider catalog、architecture / product 文档和能力矩阵测试。

验收：

- `ai-sdk-adapter-fallback` 在启用 tools 的 route 中会向 AI SDK `streamText` 传入 `suggest_pet_action`；
- SDK tool-call 能输出 `pet-action-suggestion` chunk，并且 provider raw payload / tool call id 不进入 `PetActionIntent`；
- SDK provider / model 拒绝 tools 时会降级到纯文本聊天；
- SDK fallback 的 `toolCalls` route 矩阵、设置页文案和连接诊断一致；
- 既有 native `apiFormat` 行为不回退。

落地结果：

- `src/ai/pet-action-tool-schema.ts` 已新增 TypeScript 侧 `suggest_pet_action` 业务 schema，复用 dispatcher 已允许的动作 token，并提供 SDK tool-call input 到 `AiTextStreamPetActionSuggestion` 的安全字段复制；
- `src/ai/ai-sdk-text-stream-runner.ts` 会在 route-level `toolCalls: true` 时向 AI SDK `streamText` 注入 `tools.suggest_pet_action`，解析 `fullStream` 中 `toolName === "suggest_pet_action"` 的 `tool-call.input` 为 `pet-action-suggestion` chunk；
- SDK runner 会忽略非 pet tool、`tool-input-*`、`tool-result` 和 malformed input；输出 chunk 不包含 SDK `toolCallId`、`providerMetadata`、tool result、provider raw payload 或本机命令名；
- SDK provider / model 拒绝 tools 时会重试一次无工具文本请求，避免动作能力失败破坏基础聊天；
- `src/ai/ai-model-routing.ts` 已把 OpenAI 官方 provider 与 OpenRouter 的 `ai-sdk-adapter-fallback` route 开放为 `toolCalls: true`；Anthropic / Gemini 显式 fallback 仍保持 `toolCalls: false`；
- `src/console/ai-settings.ts` 继续以 route-level `toolCalls` 显示“文本与 AI 动作”或“仅文本聊天”，设置页测试已覆盖启用和未启用 SDK fallback 两类文案；
- 长期 architecture / product 文档已同步 SDK fallback 的 route-level 动作能力边界。

验收记录：

- `npx vitest run src/ai/ai-sdk-text-stream-runner.test.ts src/ai/ai-model-routing.test.ts src/ai/ai-provider-registry.test.ts src/ai/ai-tauri-text-chat-runner.test.ts src/console/ai-settings-panel.test.ts` 已通过（2026-05-15）；
- `npm run build` 已通过（2026-05-15）。

## 风险

- Rust schema、TS dispatcher、runtime action mode、action editor model 继续漂移；
- AI tool schema 暴露了 runtime 不能执行或当前套组不可用的 token；
- emotion fallback 绕过用户通过 trigger binding 做出的禁用选择；
- SDK fallback 补 tools 后把 provider raw payload 泄漏到 TypeScript runtime；
- endpoint 不支持 tools 时误判为模型不可用，破坏基础文本聊天；
- action token 增多后模型过度调用表情，需要后续冷却 / 频率限制补上。

## 历史建议优先级

本节保留最初拆分时的建议顺序，用于解释当时为什么先补 native tool schema。实际落地中 wave 4 曾在 wave 5 前完成，并先选择 `ai-sdk-adapter-fallback` 继续保持纯文本路线；随后又单独完成 SDK fallback tool-call 接入，先开放 OpenAI 官方 provider 与 OpenRouter。

原建议优先顺序：

1. 波次 0：先用测试和矩阵固定当前差异；
2. 波次 1：补齐已落地表情 token 的 tool schema；
3. 波次 3：确保四条 native 格式一致；
4. 波次 2：补齐 trigger binding 与 fallback 语义；
5. 波次 5：回填长期文档；
6. 波次 4：按产品需求决定是否扩展 SDK fallback。

原因是当前最直接的用户可见问题来自 native tool schema token 不完整；SDK fallback 的动作能力属于更大的兼容扩展，不应阻塞已落地 native 路线的能力对齐。
