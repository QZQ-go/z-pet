# 自有桌宠聊天框架

> 状态：doing（最小轮次边界已接入；完整 Chat Runtime 建设中）
> 维护人：qzq
> 最后更新：2026-09-12

## 方向与事实源

z-pet 拥有聊天产品框架，底层执行组件可以复用或替换。方向见 [ADR 0001](../../KB/decisions/0001-own-companion-chat-framework.md)，代码基线、调研映射和分阶段验收见 [ZP-2026-0018](../../tasks/doing/ZP-2026-0018-companion-chat-foundation.md)。

本文件描述正在形成的技术边界。当前只有下面的最小调用链落地；Supervisor、持久化 run、网络取消、Tool Broker 和外部 Harness adapter 仍是后续能力。

## 当前调用链

```mermaid
flowchart TD
    UI[聊天 UI / Reply Controller] --> Context[分支消息投影 + Persona Prompt]
    Context --> Bridge[CompanionAgentBridge：本轮事件归属与终态]
    Bridge --> Adapter[现有 Gateway Adapter]
    Adapter --> Gateway[AI Gateway：Route / 凭据边界 / Provider 归一化]
    Gateway --> Native[Tauri native 请求]
    Gateway --> SDK[AI SDK fallback]
    Bridge --> Events[AiChatEvent]
    Events --> History[消息展示与 ConversationStore]
    Events --> Presence[Presence / PetActionIntent]
    Presence --> Runtime[受控 Dispatcher / Scheduler / Orchestrator / Runtime]
```

图中的 Bridge -> Events 是返回事件流。Native 当前返回完整结果，不能把此调用图理解为已实现 native 流式 IPC。

## 代码职责

| 模块 | 当前职责 |
| --- | --- |
| `src/chat/pet-chat-ai-message-projection.ts` | 从可见分支提取 AI 历史，排除不进入上下文的提示；仅本轮图片进入请求 |
| `src/ai/pet-ai-persona.ts` | 清洗 suite persona、编译系统提示；作者提供的 persona 是描述性数据 |
| `src/chat/pet-chat-ai-responder.ts` | 装配人格与完整消息，保持原 lifecycle / trace ID，分配每次调用的 turn ID，进入 bridge |
| `src/ai/companion-agent-bridge.ts` | 进程内请求与事件 envelope；过滤身份不匹配、空 delta、重复 start；首个终态后停止，异常 / 无终态转失败 |
| `src/ai/companion-gateway-adapter.ts` | 当前唯一 adapter；将完整消息、suite、route、凭据引用和 trace 交给现有 Gateway，回传本轮事件 |
| `src/ai/ai-gateway-service.ts`、`src/ai/ai-gateway.ts` | 保留 provider / credential / route、图片 capability gate、provider stream 与 emoji 的归一化责任 |
| `src/chat/pet-chat-reply-controller.ts` | 把事件转为 UI、持久化、presence 和标题任务效果；完整可取消的 run controller 尚未落地 |
| `src/chat/conversation-store.ts` | 会话、可见消息、分支、附件、标题和脱敏动作建议摘要的 typed 存储边界 |

## 最小 Contract

- `CompanionAgentTurn`：`turnId`、`conversationId`、`messageId`、`suiteId`。
- `CompanionAgentRequest`：turn、完整 `AiChatStreamMessage[]` 与现有 trace hook。它是进程内对象，包含函数和临时图片数据，不是可直接序列化的 IPC 协议。
- `CompanionAgentEvent`：`{ turnId, event: AiChatEvent }`。复用现有事件正文，后端私有事件只在 adapter 内转换。
- `CompanionAgentAdapter`：`backendId` 与 `streamTurn(request)`；当前 backend 为 `z-pet-gateway`。

`turnId` 表示本次调用；当前 `messageId` 仍与原 UI lifecycle 相同，通常为触发本轮的用户消息 ID。UI 另外分配 assistant 消息 ID。本次未迁移存储或改变 trace ID，也没有把重试的 run ID 持久化。

## 事件处理规则

1. 请求标识不能为空，消费开始时固定 turn 身份；后端收到的是单独的身份对象。
2. envelope 的 turn ID、事件的 conversation ID 和有值的 message ID 必须匹配当前请求；start 的 suite ID、动作 intent 的 schema / conversation / suite 也必须匹配。
3. 丢弃空 delta 和重复 start；同样内容的两个 delta 可能是合法文本，不能按内容去重。
4. 首个 completed / failed 是终态，此后停止读取并释放 iterator；不继续消费晚到动作。
5. adapter 同步抛错、异步抛错或无终态结束，统一为一次脱敏 `provider-unavailable`，保留已收到的文本。它不触发成功标题任务。
6. 已完成后 iterator 清理异常不会再次产生失败。消费者主动停止读取会触发 iterator 清理，但这不等价于网络请求已经取消。
7. 只重建 contract 中的事件字段，保留既有低敏 `diagnosticSummary`；动作建议仍须通过 dispatcher 校验和 runtime 裁决。

这是同进程代码之间的 typed 边界。字段挑选不等于不可信 JSON 的 schema 校验或完整脱敏；未来外部 adapter 必须自行校验 wire schema、枚举、长度、预算和授权，不可通过 TypeScript 类型断言绕过。

## 状态与数据所有权

- **ConversationStore**：用户可见的会话和消息事实，不保存 provider raw body、secret 或任意工具 payload。
- **Suite persona**：可分享的人格事实；后端只消费当前请求的投影。当前会话 suite 绑定尚未贯通，需要补齐 UI state、创建写入和恢复路径。
- **当前 bridge**：只约束一次被消费的事件流，不维护全局 active turn、不停止其他同时存在的 iterator。
- **未来 Chat Runtime**：应拥有取消、重试、suite 切换失效、运行中状态和恢复策略。
- **Gateway / Credential Boundary**：provider 协议和凭据访问；bridge 请求不新增明文 API key 字段。
- **未来 Tool Broker**：工作区 / 工具策略与调用结果；不归 Pet Runtime 管理。

## 尚待实现的能力

1. Native 响应通过 Channel / event 等明确协议逐块推送；请求 registry、取消和输出预算需要一起设计。目前 native runner 等 `invoke` 返回完整结果。
2. 独立取消终态与 controller 接线，包括关闭、删除会话、重试和 suite 切换后的失效处理。不得用空实现的 `cancelTurn()` 宣称完成。
3. `ConversationSession.suiteId` 贯穿 UI state、持久化和历史恢复；旧记录的归属与迁移需独立评审。
4. 上下文预算、消息 / 附件选择策略、persona 快照与自动记忆分层。
5. 若进入工具阶段，新增工具事件和存储模型；当前 `AiChatEvent` / `chat_action_events` 不能充当完整 Agent 工具记录。
6. 只有确定需要外部进程时，才增加版本协商、远端 session ID、重连 cursor 和 schema 验证。DeepSeek / Pi 不列为当前框架落地的必选 adapter。

## 验证边界

本次自动验证覆盖进程内边界和已接线的默认 responder。真实网络、native IPC 增量 / 取消、跨套组历史隔离和外部 Harness 没有被这些测试证明；它们按任务的后续阶段独立验收。
