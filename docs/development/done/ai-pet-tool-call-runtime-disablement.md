# AI Pet Tool Call Runtime Disablement Roadmap

> 类型：development task plan
> 创建日期：2026-05-27
> 状态：done
> 关联路线：`docs/development/done/ai-chat-emoji-emotion-routing.md`、`docs/development/done/ai-pet-action-tool-call-capability-expansion.md`
> 前置文档：`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-provider-integration.done.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-pet-action-intents.done.md`

## 背景

`AI 桌宠动作 Tool Call 能力扩展路线` 已经把 `suggest_pet_action` 接入了多条 provider 路线。当前代码中，只要 route-level `toolCalls` 为 true，运行时就可能把 `suggest_pet_action` 暴露给模型：

- SDK fallback：`src/ai/ai-sdk-text-stream-runner.ts` 会向 AI SDK `streamText` 注入 `tools.suggest_pet_action`；
- Tauri native：`src-tauri/src/commands/ai.rs` 会在 OpenAI Responses、OpenAI chat-completions、Anthropic Messages 和 Gemini GenerateContent 请求中默认携带对应 tool / function declaration；
- AI Gateway：收到 provider / runner 产出的 `pet-action-suggestion` chunk 后，会转成 `pet-action-suggested` 事件，再交给主桌宠窗口 dispatcher / runtime adapter。

产品路线已经调整：MVP 前普通聊天中的桌宠表情不再依赖模型主动 tool-call，而是优先走 assistant emoji 情绪路由。为了让这个切换干净成立，后续需要单独一期把“产品运行时不触发 tool-call”做成明确代码事实，而不是只停留在文档或 UI 文案层。

## 核心决策

MVP 前默认策略：

- **不删除** 已落地的 tool-call adapter、parser、schema、dispatcher 和 runtime adapter；
- **不搬目录** 冷冻 tool-call 代码；
- **默认不向模型发送** `suggest_pet_action` tools / function declarations；
- **默认不消费** provider 返回的 pet action tool-call suggestion；
- 保留一个清晰的内部开关或策略入口，未来 advanced mode / external agent / structured action control 需要时再显式打开。

一句话：**能力保留，运行时默认关闭。**

## 目标

- 确保普通产品运行时不会把 `suggest_pet_action` 暴露给任何 provider；
- 确保 SDK fallback 和 Tauri native 两条请求路径都不发送 pet action tool schema；
- 确保即使 provider 或测试 fixture 返回了 pet action tool-call payload，默认 AI Gateway 也不会派发 `pet-action-suggested`；
- 保持基础文本聊天不受影响；
- 为 emoji 情绪路由保留 `PetActionIntent`、dispatcher、trigger binding 和 runtime command 这些可复用边界；
- 让设置页和连接诊断能区分“结构化动作建议已禁用”和“基础表情反馈可用”。

## 非目标

- 不删除 Rust / TypeScript 中已经落地的 tool schema、parser 或测试 fixture；
- 不移除 `PetActionIntent`、`pet-action-suggested`、dispatcher 或 runtime adapter；
- 不改变 provider / credential / model route 的基本选择逻辑；
- 不在这一期实现 emoji 情绪路由；
- 不新增 MCP / OpenClaw / external agent adapter。

## 运行时策略

建议新增一个明确策略常量或配置模块，例如：

```ts
export const AI_PET_ACTION_TOOL_CALLS_ENABLED = false
```

命名重点是表达“provider tool-call 是否启用”，不要命名成“pet actions enabled”，因为 emoji、本地错误状态和未来本地规则仍可以触发表情。

长期上可以扩展为：

```ts
type AiPetActionToolCallPolicy = "disabled" | "advanced-enabled"
```

但第一期不需要 UI 开关。MVP 前默认固定为 disabled。

## 必须覆盖的代码路径

### 1. Route 能力不等于运行时启用

当前 `resolveAiModelRoute(...).toolCalls` 表示这条 route 是否具备结构化工具调用能力。禁用期不要简单把所有 route 的 `toolCalls` 改成 false，原因是：

- route capability 对诊断和未来 advanced mode 仍有价值；
- provider catalog 与 route resolver 的能力矩阵可以继续说明“如果启用 advanced tool-call，这条路线是否支持”；
- UI 可以把它表达为高级诊断字段，而不是普通聊天表情反馈来源。

推荐新增派生判断：

```ts
const petActionToolCallsEnabled =
  route.toolCalls && AI_PET_ACTION_TOOL_CALLS_ENABLED
```

所有请求注入和解析行为使用派生值，而不是直接使用 `route.toolCalls`。

### 2. SDK fallback 请求不注入 tools

位置：`src/ai/ai-sdk-text-stream-runner.ts`

当前行为：

- `route.toolCalls` 为 true 时注入 `tools.suggest_pet_action`；
- `streamAiSdkTextResult(..., { parsePetActionTools: route.toolCalls })` 会解析 SDK `tool-call` part。

目标行为：

- 只有 `route.toolCalls && AI_PET_ACTION_TOOL_CALLS_ENABLED` 时才注入 tools；
- 默认 `{ parsePetActionTools: false }`；
- 默认不因 tool unsupported 做“带 tools -> 无 tools”的重试，因为默认第一请求就不带 tools；
- 既有文本流行为保持不变。

### 3. Tauri native 请求不携带 tools

位置：`src/ai/ai-tauri-text-chat-runner.ts` 与 `src-tauri/src/commands/ai.rs`

建议在 Tauri command args 中新增字段：

```ts
enablePetActionTools?: boolean
```

TypeScript 默认传：

```ts
enablePetActionTools: route.toolCalls && AI_PET_ACTION_TOOL_CALLS_ENABLED
```

Rust command `ai_complete_text_chat` 接收该字段后向各 provider completion 函数下传：

- OpenAI Responses；
- OpenAI chat-completions；
- Anthropic Messages；
- Gemini GenerateContent。

Rust provider 函数里的 `include_tools` 初始值改为 `enable_pet_action_tools`，默认 false。

验收点：

- 默认请求 body 没有 `tools` / `functionDeclarations`；
- 默认不会解析出 `pet_action_suggestions`；
- 如果未来测试显式传 `enablePetActionTools: true`，旧 tool-call 路径仍可被覆盖测试证明没有坏掉。

### 4. AI Gateway 默认丢弃 tool-call suggestion

位置：`src/ai/ai-gateway.ts`

即使上游 runner 默认不产生 `pet-action-suggestion`，gateway 层也应有防线。推荐在处理 chunk 时用同一策略拦截：

```ts
if (chunk.type === "pet-action-suggestion" && !AI_PET_ACTION_TOOL_CALLS_ENABLED) {
  continue
}
```

这样可以避免：

- 旧测试 runner / 插件 runner 仍产出 action suggestion；
- provider 在不带 tools 的情况下返回了某种兼容 tool payload；
- 后续有人绕过 runner 直接喂 `pet-action-suggestion`。

注意：这个拦截只针对 provider tool-call suggestion。未来 emoji route 产生的 `assistant-emoji` intent 不应走这个禁用开关。

## UI 与诊断文案

后续 UI 不应再把 route-level `toolCalls: false` 翻译成“不会触发表情”。建议拆成两类信息：

- 基础反馈：`基础表情反馈可用`，来自 emoji / 本地状态 / 错误事件；
- 高级能力：`结构化动作建议暂未启用` 或 `支持结构化动作建议（高级）`。

连接诊断可以保留 route capability，但要注明当前 product runtime policy：

```text
结构化动作能力：当前路线支持，运行时暂未启用
```

或：

```text
结构化动作能力：当前路线不支持
```

普通连接卡片优先显示“基础表情反馈可用”，不要让用户觉得桌宠失去生命感。

## 分波次实现

### Wave 0：文档入轨

状态：done。

目标：

- 新增本路线；
- 在 `docs/development/README.md` 中列为 active；
- 明确本期和 emoji route 的关系：先关 provider tool-call 默认运行时，再做 emoji 情绪路由。

验收：

- 文档能解释为什么“不删代码，但默认禁用运行时 tool-call”；
- 文档覆盖 SDK、Tauri native、AI Gateway 和 UI 诊断四个层面。

### Wave 1：TypeScript 策略与 SDK fallback

状态：done。

建议改动：

- 新增 `src/ai/ai-pet-action-tool-call-policy.ts`；
- 在 `ai-sdk-text-stream-runner.ts` 中用派生值控制 tools 注入和解析；
- 在 `ai-gateway.ts` 中默认丢弃 `pet-action-suggestion` chunk；
- 更新相关测试：
  - SDK 默认不传 `tools.suggest_pet_action`；
  - SDK 即使收到 `tool-call` part 默认也不输出 `pet-action-suggestion`；
  - AI Gateway 默认忽略 runner 产出的 `pet-action-suggestion`。

验收：

- `npx vitest run src/ai/ai-sdk-text-stream-runner.test.ts src/ai/ai-gateway.test.ts`
- `npm run build`

### Wave 2：Tauri native 请求禁用 tools

状态：done。

建议改动：

- 扩展 `TauriTextChatCommandArgs`，新增 `enablePetActionTools?: boolean`；
- `createTauriTextChatCommandArgs` 默认传 false；
- Rust `ai_complete_text_chat` 增加 `enable_pet_action_tools: Option<bool>` 参数；
- OpenAI Responses、OpenAI chat-completions、Anthropic Messages、Gemini GenerateContent provider 函数的 `include_tools` 初始值由该参数控制；
- 默认不解析 `pet_action_suggestions`。

验收：

- TS 测试确认 Tauri command args 默认包含 `enablePetActionTools: false` 或等价缺省 false；
- Rust 测试确认默认请求 body 不包含 tools / function declarations；
- 显式启用测试仍能覆盖旧 tool-call path，避免代码悄悄腐烂。

建议验证：

- `npx vitest run src/ai/ai-tauri-text-chat-runner.test.ts`
- `cargo test --manifest-path src-tauri/Cargo.toml commands::ai`
- `npm run build`

### Wave 3：设置页与诊断文案收口

状态：done。

建议改动：

- 更新 `src/console/ai-settings.ts` 中 route capability 文案；
- 把 “文本与 AI 动作 / 仅文本聊天” 改成更准确的“基础表情反馈 / 结构化动作建议暂未启用”；
- 诊断详情保留 route tool-call capability，但显示 product runtime policy；
- 更新 `src/console/ai-settings-panel.test.ts`。

验收：

- 用户不会再看到“当前连接不会触发桌宠表情或动作”这类误导；
- 诊断仍能解释 advanced structured action 为什么当前没有启用。

### Wave 4：长期文档回填

状态：done。

需要同步：

- `docs/architecture/ai/ai-provider-integration.done.md`；
- `docs/architecture/ai/ai-provider-configuration.done.md`；
- `docs/architecture/ai/ai-chat-runtime-events.done.md`；
- `docs/architecture/ai/ai-pet-action-intents.done.md`；
- `docs/product/AI桌宠聊天产品说明.md`。

## 完成记录

- 新增 `src/ai/ai-pet-action-tool-call-policy.ts`，固定 `AI_PET_ACTION_TOOL_CALLS_ENABLED = false`，并用派生判断区分 route capability 与运行时启用状态；
- SDK fallback 默认不再注入 `tools.suggest_pet_action`，也不解析 SDK `tool-call` part；
- Tauri native chat command 新增 `enablePetActionTools?: boolean`，TypeScript 默认传 false，Rust OpenAI Responses、OpenAI chat-completions、Anthropic Messages 与 Gemini GenerateContent 请求默认不携带 tools / function declarations；
- AI Gateway 默认丢弃上游 runner 产出的 `pet-action-suggestion` chunk；
- 设置页与连接诊断改为展示“基础表情反馈”和“结构化动作建议暂未启用 / 不支持”的拆分文案；
- 长期产品与架构文档已同步默认关闭策略。

验收：

- 长期文档不再把 provider tool-call 描述为 MVP 普通聊天表情路径；
- 文档明确区分 route capability、runtime policy 和 emoji 表情反馈。

## 测试清单

最小测试：

- `npx vitest run src/ai/ai-sdk-text-stream-runner.test.ts src/ai/ai-gateway.test.ts src/ai/ai-tauri-text-chat-runner.test.ts`
- `cargo test --manifest-path src-tauri/Cargo.toml commands::ai`
- `npm run build`

可选完整验证：

- `npm test`
- `cargo test --manifest-path src-tauri/Cargo.toml`

## 风险

- 只改 TS SDK 路线，忘记 Rust native 路线，导致 OpenAI-compatible / Anthropic / Gemini 仍发送 tools；
- 只禁止发送 tools，但 gateway 仍消费测试 runner 或未来 adapter 产出的 `pet-action-suggestion`；
- 直接把 route `toolCalls` 改成 false，导致诊断和 advanced capability 事实丢失；
- UI 继续用“仅文本聊天”暗示桌宠不会有表情，和 emoji 路由产品心智冲突；
- 未来恢复 advanced tool-call 时没有显式开关，只能重新翻代码。

## 与 emoji 路由的关系

推荐顺序：

1. 先完成本路线，让产品运行时默认不触发 provider tool-call；
2. 再实现 emoji 情绪路由，让基础表情反馈重新以更自然的方式出现；
3. 保留 `PetActionIntent` / dispatcher / runtime adapter，作为 emoji route 和未来 advanced action control 的共同受控执行边界。
