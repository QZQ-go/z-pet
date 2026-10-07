# Chat Persistence Boundary

> 状态：done
> Verified: 2026-10-07
> Code-Anchor: src/chat/conversation-persistence-bootstrap.ts#resolveConversationPersistence
> Code-Anchor: src/chat/pet-chat-bootstrap.ts#mountDefaultPetChatApp
> Code-Anchor: src/chat/pet-chat-persistence-controller.ts#createPetChatPersistenceController
> Code-Anchor: src/chat/pet-chat-history-store.ts#createStoragePetChatHistoryStore
> Code-Anchor: src-tauri/src/commands/chat_database/connection.rs#initialize_chat_database_at_path
> Code-Anchor: src-tauri/src/commands/chat_database/messages.rs#append_chat_message

## 存储所有权

`ConversationStore` 是会话、消息、标题、附件 metadata 和受控动作摘要的 typed 边界。存储由聊天 bootstrap 一次解析，业务操作不重新选择后端，也不双写。

| 场景 | 事实源 | 失败策略 |
| --- | --- | --- |
| Tauri 正常聊天 | AppLocalData 下 `chat/chat.sqlite`，由 native commands 访问 | 初始化失败阻断发送、重试回复和重生成；保留草稿，显式重试同一 SQLite |
| browser-only 开发 / 预览 | 当前 origin 的 `z-pet.chat-history.v2`，通过 history adapter | 初始化或读取 I/O 失败显式不可用；写失败拒绝提交并显示未保存状态 |
| 离线演示 | 单窗口内存消息 | 明确演示模式，退出演示不迁移消息到真实 store |
| 测试 / 宿主明确注入 | 调用者提供的 `ConversationStore` | 由调用者决定持久性；`injected` 不代表已落盘 |

Tauri 初始化无论成功或失败，均不构造 browser history store、不读写或清除 browser history key。`__TAURI_INTERNALS__` 和 `__TAURI__` 两种宿主标识都守住这条边界。仅注入 `chatHistoryStore` 不能覆盖桌面默认后端；明确注入完整 `conversationStore` 才交由宿主负责。

`conversation-memory-store.ts` 是测试实现；正常桌面失败不自动切换到它。history adapter 仅用于 browser-only 或明确的测试适配，不能成为桌面的另一份长期历史。

## 故障与恢复

`MountDefaultPetChatAppResult.conversationPersistence` 暴露 `ready / unavailable` 与 `sqlite / browser-local / injected`，演示模式不宣称真实 store ready。初始化不可用时，现有 composer 显示聊天记录存储错误与重试，模型可配置也不能发送；重试成功重新读取 canonical 历史并保留当前输入草稿。重试期间不导入其他后端的会话。

异步写入失败按 session 保留“部分消息尚未保存”提示。切换会话或重新加载另一段会话不能清除失败会话的提示；显式重新加载该会话只恢复已保存记录，并清除该会话的提示。用户消息提交失败时保留草稿且不调用 responder。窗口内消息是可见投影，不能因为仍显示在屏幕上就视为持久化成功。

低敏诊断类别为 `chat-persistence-initialize` 和 `chat-persistence-write`。初始化只记录后端和 `fallback: false`，不记录原始异常、路径、SQL、消息正文、凭据或 provider payload。原生详细证据和聊天请求诊断仍按各自保留规则管理。

重建实例前释放旧偏好订阅并 dispose 旧 controller；异步历史读取与 AI 恢复结果不能在 dispose 后重绘。`flush()` 汇总写入失败；页面退出的异步 flush 属于尽力提交，不能证明进程终止前完成落盘。

## 并发与套组

多窗口读写同一 SQLite。native 消息变更通过 `IMMEDIATE` 事务和 parent / history revision 条件串行裁决，冲突要求重新加载，不覆盖另一窗口的成功写入。会话自己的 `suiteId`、模型与 revision 保留在 canonical store；套组切换取消当前轮次并拒绝迟到回复，异套组历史不能成为新轮次的模型上下文。

browser adapter 在同一 backing history store 上串行提交完整快照，并在 strict 写失败时拒绝成功结果；这不是跨浏览器窗口的事务保证，browser-only 不承诺 SQLite 的多窗口一致性。动作摘要在 browser adapter 中仅保留于 adapter 内存，桌面 SQLite 才持久化动作摘要。

## 历史与导入

2026-09-19 的 [ZP-2026-0055](../../tasks/done/ZP-2026-0055-chat-development-history-reset.md) 已确认 schema v8 开发期重置，关闭旧树转换、归档恢复和 localStorage 导入 API。该决定继续生效；本次不新增只读导入或自动迁移生产路径。

browser-only store 仅接受 schema 2，构造时按既有开发期规则清除旧 v1 key；v1 数据放入 v2 key 也不视为当前会话。桌面保留 browser key 原值，不消费它们。历史清理脚本和 native v8 pending cleanup 的边界见 [聊天事件架构](./ai-chat-runtime-events.done.md)，不因初始化失败自行清空 SQLite。

## 验证入口

- `src/chat/conversation-persistence-bootstrap.test.ts`：桌面标识、禁止 fallback、browser-only 与读失败边界。
- `src/chat/pet-chat-bootstrap.test.ts`：初始化失败、重试与草稿、实际 dispose / remount、旧历史不导入。
- `src/chat/pet-chat-linear-history.test.ts`：写失败即时提示、冲突保留草稿、显式重新加载。
- `src/chat/pet-chat-persistence-boundary.test.ts`：实例释放、套组往返与会话级故障隔离。
- `src-tauri/src/commands/chat_database/linear_history/tests.rs`：双连接同时竞争写与重新打开保留赢家。
- `src-tauri/src/commands/chat_database/reset_history/tests.rs`：v8 一次性重置、清理重试、新会话重启保留。
