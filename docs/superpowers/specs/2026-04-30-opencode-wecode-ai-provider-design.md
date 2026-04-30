# OpenCode / WeCode AI Provider Default Design

> 状态：implementation-ready draft  
> 日期：2026-04-30  
> 范围：把已验证可用的本机 OpenCode / WeCode OpenAI 兼容配置作为 z-pet 的默认 AI provider 配置；不写入真实 API key，不读取或修改用户本机 OpenCode 配置文件。

## Context

z-pet 已经完成 AI 设置、provider registry、credential store、gateway service、AI SDK text stream runner 和控制台 AI 设置 UI。当前 AI 链路的关键文件包括：

- `src/ai/ai-provider-registry.ts`：定义 provider id、展示名称、默认模型、env key 名称与 SDK 类型。
- `src/ai/ai-settings-store.ts`：保存 app-scoped provider/model/baseURL 设置，并清理不合法快照。
- `src/ai/ai-credential-store.ts` 与 `src/ai/ai-credential-boundary.ts`：隔离本机凭据，并允许 stored credential 优先、环境变量兜底。
- `src/ai/ai-gateway-service.ts`、`src/ai/ai-gateway.ts`、`src/ai/ai-sdk-text-stream-runner.ts`：从设置和凭据解析到 provider runner，再输出规范化聊天事件。
- `src/pet-console-app.ts`：AI 设置表面，负责展示 provider/model/baseURL/key 输入状态。

架构文档已经明确：AI Gateway 是唯一接入层，provider 私有细节只能留在 gateway / provider adapter 内；凭据只属于本机，不进入套组、日志、导出或 UI 运行时事件。用户提供的本机 OpenCode 复现指南也已经验证：当前稳定方式不是新增一个自定义 `wecode` provider，而是沿用 OpenAI 兼容链路，将 base URL 指向 `https://api.wecodemaster.com/v1`，模型名继续使用 `openai/*`。

## Goals

- z-pet 新安装或无已保存 AI 设置时，默认使用 WeCode/OpenCode 已验证的 OpenAI 兼容配置。
- 默认 base URL 为 `https://api.wecodemaster.com/v1`。
- 默认主模型为 `openai/gpt-5.5`。
- 凭据优先走本机 keychain 中保存的 provider credential；未保存时允许从 `WECODE_API_KEY` 环境变量兜底。
- 控制台 AI 设置页清楚提示当前默认配置来自 WeCode/OpenCode 兼容链路，并提示不要把真实 key 写进代码或套组。
- 保持现有 provider registry、settings store、credential store、gateway service 和 normalized events 边界。

## Non-goals

- 不新增一个名为 `wecode` 的 provider id，除非后续有新的实测证据证明该路径稳定。
- 不从 `~/.config/opencode/opencode.json`、`auth.json` 或其他本机 OpenCode 文件读取配置或凭据。
- 不把真实 `WECODE_API_KEY` 写入源码、测试 fixture、文档示例或套组数据。
- 不改变聊天 UI、桌宠运行时动作、MCP / OpenClaw 集成或多模态能力。
- 不支持多个模型档位的自动路由；本次只定义 z-pet AI 聊天默认模型。

## Recommended Approach

采用“默认 OpenAI 兼容 provider + WeCode base URL + WeCode env fallback”的方式。

具体含义是：z-pet 的默认 provider 继续走当前已有的 OpenAI 兼容 SDK adapter，而不是创建独立 `wecode` provider。默认 settings snapshot 在没有用户保存设置时生成：

- provider id：沿用现有 OpenAI 兼容 provider id；如果当前 registry 已有 `openai-compatible`，则优先使用它。
- model id：`openai/gpt-5.5`。
- base URL：`https://api.wecodemaster.com/v1`。
- credential env fallback：`WECODE_API_KEY`。

这样可以最大程度复用当前架构：settings store 仍只保存非敏感设置，credential store 仍只保存本机凭据，gateway service 仍只依赖 provider descriptor 和 credential boundary，runner 仍通过 AI SDK provider factory 发起请求。

备选方案已排除：

1. 新增 `wecode` provider id：与已验证 OpenCode 复现指南相冲突，且会迫使 z-pet 维护一套未被外部文档正式确认的 provider 分支。
2. 读取本机 OpenCode 配置：会引入 Tauri 文件权限、跨平台路径、OpenCode 私有文件格式和凭据读取边界问题，不适合作为 z-pet 默认配置。

## Data Flow

1. 用户首次打开 z-pet，或没有已有 AI settings snapshot。
2. `AiSettingsStore` 返回默认 snapshot：OpenAI 兼容 provider、`openai/gpt-5.5`、WeCode base URL。
3. 控制台 AI 设置页展示该 provider/model/baseURL，并允许用户覆盖保存。
4. 用户输入 API key 时，只写入 `AiCredentialStore`；settings snapshot 不包含 API key。
5. 聊天请求触发 `createDefaultPetChatAiResponder`。
6. responder 读取 settings snapshot，创建 `AiGatewayService`。
7. `AiGatewayService` 通过 `resolveAiCredential` 解析凭据：stored credential 优先，`WECODE_API_KEY` 环境变量兜底。
8. 凭据可用时，gateway 调用 AI SDK text stream runner；凭据缺失时，输出可恢复的 `chat-failed` 事件，不泄漏 secret。

## Code Boundaries

预计修改：

- `src/ai/ai-provider-registry.ts`：为默认 OpenAI 兼容 provider 明确 WeCode/OpenCode 展示文案、默认模型、默认 base URL 与 `WECODE_API_KEY` env fallback。
- `src/ai/ai-settings-store.ts`：确保默认 snapshot 和 sanitize 逻辑保留 WeCode base URL 与 `openai/gpt-5.5`。
- `src/ai/ai-credential-boundary.ts`：确认 env fallback 支持 `WECODE_API_KEY`，并保持 stored credential 优先。
- `src/ai/ai-sdk-text-stream-runner.ts`：确认对应 provider 使用正确的 OpenAI 兼容 SDK factory，并把 baseURL 传入 SDK。
- `src/pet-console-app.ts`：更新 AI 设置页 provider 文案、默认说明和 key 提示。

对应测试：

- `src/ai/ai-provider-registry.test.ts`：覆盖默认 provider 描述、模型、base URL 与 env key。
- `src/ai/ai-settings-store.test.ts`：覆盖空设置时的 WeCode 默认值、sanitize 后仍保留合法 base URL。
- `src/ai/ai-credential-boundary.test.ts`：覆盖 `WECODE_API_KEY` 兜底与 stored credential 优先级。
- `src/ai/ai-sdk-text-stream-runner.test.ts`：覆盖 baseURL 透传到 SDK provider factory。
- `src/ai/ai-gateway-service.test.ts`：覆盖默认设置进入 gateway 后使用 WeCode base URL。
- `src/pet-console-app.test.ts`：覆盖设置页显示 WeCode/OpenCode 默认配置说明，保存 key 仍只进 credential store。

预计文档同步：

- `docs/architecture/ai/ai-provider-integration.md`
- `docs/architecture/ai/ai-gateway.md`
- `docs/architecture/ai/ai-credential-boundary.md`
- `docs/product/AI桌宠聊天产品说明.md`

## Error Handling

- 缺少 API key：保持现有可恢复错误，不把 provider 视为损坏，也不修改套组状态。
- 用户保存空 base URL：sanitize 应恢复默认 WeCode base URL，或按现有规则回退到 provider 默认值。
- 用户保存不支持的 model id：sanitize 应回退到 `openai/gpt-5.5`。
- 网络、鉴权或 provider 错误：gateway 只输出规范化失败事件，错误文案不得包含 API key、Authorization header 或完整请求配置。

## Acceptance Criteria

- 无已保存 AI 设置时，z-pet 默认 AI 设置为 WeCode/OpenCode 兼容链路：OpenAI 兼容 provider、`https://api.wecodemaster.com/v1`、`openai/gpt-5.5`。
- `WECODE_API_KEY` 可作为环境变量兜底；本机 keychain 保存的凭据优先级更高。
- AI 设置页能展示当前默认配置，并明确 API key 只保存在本机 credential store。
- 真实 API key 不出现在源码、测试、文档、日志或套组导出中。
- provider 私有实现仍留在 AI Gateway / provider adapter 内，聊天 UI 只消费 normalized events。
- 相关单元测试、`npm test`、`npm run build` 通过。

## Self-review

- Placeholder scan：无 TBD/TODO/占位实现要求；默认 provider、base URL、模型和 env fallback 均已明确。
- Consistency check：设计遵守 AI Gateway 单一入口、provider 细节内聚和凭据本机隔离边界。
- Scope check：本 spec 只覆盖默认 provider 配置、凭据 fallback、设置 UI 文案和对应测试，适合作为单个实现计划。
- Ambiguity check：明确不新增 `wecode` provider id，不读取本机 OpenCode 配置文件，不写入真实 API key。
