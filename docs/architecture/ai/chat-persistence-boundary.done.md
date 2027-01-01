# Chat Persistence Boundary

> 状态：done
> Verified: 2026-12-25
> Code-Anchor: src/chat/conversation-persistence-bootstrap.ts#resolveConversationPersistence
> Code-Anchor: src/chat/pet-chat-bootstrap.ts#mountDefaultPetChatApp
> Code-Anchor: src/chat/pet-chat-persistence-controller.ts#createPetChatPersistenceController
> Code-Anchor: src/chat/pet-chat-session-search.ts#createPetChatSessionSearchController
> Code-Anchor: src/chat/pet-chat-history-store.ts#createStoragePetChatHistoryStore
> Code-Anchor: src-tauri/src/commands/chat_database/connection.rs#initialize_chat_database_at_path
> Code-Anchor: src-tauri/src/commands/chat_database/messages.rs#append_chat_message
> Code-Anchor: src-tauri/src/commands/chat_database/history_view.rs#execute
> Code-Anchor: src-tauri/src/commands/chat_turns/projection.rs#repair
> Code-Anchor: src-tauri/src/commands/chat_turns/store.rs#record_commit_with

## 存储所有权

`ConversationSessionStore` 定义桌面窗口可用的会话元数据、消息读取、搜索和受控动作摘要。浏览器和测试的 `ConversationStore` 在此基础上提供追加消息、更新正文、替换尾部和创建分支。聊天 bootstrap 一次解析存储后端。

| 场景 | 事实源 | 失败策略 |
| --- | --- | --- |
| Tauri 正常聊天 | 用户 profile 的 `~/.zpet/data/conversations/chat.sqlite`，由 native commands 访问 | 初始化失败阻断发送、重试回复和重生成；保留草稿，显式重试同一 SQLite |
| browser-only 开发 / 预览 | 当前 origin 的 `z-pet.chat-history.v2`，通过 history adapter | 初始化或读取 I/O 失败显式不可用；写失败拒绝提交并显示未保存状态 |
| 离线演示 | 单窗口内存消息 | 明确演示模式，退出演示不迁移消息到真实 store |
| 测试 / 宿主明确注入 | 调用者提供的 `ConversationStore` | 由调用者决定持久性；`injected` 不代表已落盘 |

Tauri 初始化无论成功或失败，均不构造 browser history store、不读写或清除 browser history key。`__TAURI_INTERNALS__` 和 `__TAURI__` 两种宿主标识都守住这条边界。仅注入 `chatHistoryStore` 不能覆盖桌面默认后端；显式注入 `conversationStore` 时由调用者负责存储。

`conversation-memory-store.ts` 是测试实现；正常桌面失败不自动切换到它。history adapter 仅用于 browser-only 或明确的测试适配，不能成为桌面的另一份长期历史。

## 主聊天与独立对话绑定

按 [ADR 0018](../../KB/decisions/0018-companion-and-work-chat.md)，宿主按 profile 内的 `suiteId` 为每只桌宠绑定唯一一条主聊天。`companion_day` 不再是分片键：非空只表示「本套组的主聊天」，值是主聊天首次受理新消息时的本地日期（来自宿主时钟）。跨日完成的轮次、工具事件和停止操作仍跟随同一会话，日期变化不会运行后台任务、另起 Pi 历史或生成摘要。

- [宿主存储](../../../src-tauri/src/commands/chat_turns/store/companion.rs)用 `hosted-turns.sqlite` 的 `turn_sessions.companion_day` 记录绑定，`user_version` 2 以 `one_companion_session_per_suite` 唯一索引（`suite_id`，`WHERE companion_day IS NOT NULL`）取代原按日唯一索引。打开、定位或选择模型只需要套组：尚未绑定时宿主返回临时候选 ID 和今天的日期，首次受理在同一事务中持久化会话（写入打开日）、Pi 绑定、尝试和默认模型。模型引用与版本保存在 `companion_models`，每宠一条，允许先手选再发消息。手选需要匹配预期版本。删除主聊天记录保留该模型和独立的私人记忆。
- 主聊天尚未绑定时，候选 ID 只由当前宿主进程按套组保存在内存中。桌面互动可用空历史运行触摸短答和记录短期活动观察。已有陪伴模型时沿用该选择，尚未选择时暂用模型池首个可用互动路线。候选不会创建展示索引行、消息、未读记录或 Pi 历史。首条正式主聊天消息受理时沿用同一候选 ID，在上述事务中完成正式绑定。
- [展示索引](../../../src-tauri/src/commands/chat_database/schema.rs)在 `chat.sqlite` v11 增加可空的 `chat_sessions.companion_day`，v12 改为按套组唯一（`idx_chat_main_chat_per_suite`）。非空表示主聊天，标题为「主聊天」，日期由宿主投影和修复，跨日不设置 `archived_at`。普通会话写入接口无权分配该标记、覆盖宿主的主聊天 ID、给主聊天改名或替换主聊天模型。
- 标记为空的旧会话（含被降级的按日陪伴片段）整体保留在列表中作为独立对话，既有可写性和套组归属不变。`chat_meta` 中的 `work_session_id:<suiteId>`（v11 升级时从有效的 `active_session_id` 初始化）仍由 `chat_set_active_session` 维护，含义是本宠最近选中的独立对话：主聊天被排除也不能写入该键，`chat_get_active_session_id(suiteId)` 供连接意图入口核对当前选择。0225 起它不再决定任何入口的消息去向，普通打开默认进入主聊天。按宠读取时验证归属和可见性。快捷输入和只读工具都不以列表选择为发送依据。
- 宿主删除已受理会话时先登记 `turn_sessions.deleting`，再清理 Pi 文件、展示行、附件和轮次。失败时保留待处理标志，冷启动先继续删除，再恢复其余记录。删除主聊天后再次发送将获得新 ID 并重新成为主聊天，原定位不会转向新记录。

## 故障与恢复

`MountDefaultPetChatAppResult.conversationPersistence` 暴露 `ready / unavailable` 与 `sqlite / browser-local / injected`，演示模式不宣称真实 store ready。初始化不可用时，现有 composer 显示聊天记录存储错误与重试，模型可配置也不能发送；重试成功重新读取 canonical 历史并保留当前输入草稿。重试期间不导入其他后端的会话。

异步写入失败按 session 保留“部分消息尚未保存”提示。切换会话或重新加载另一段会话不能清除失败会话的提示；显式重新加载该会话只恢复已保存记录，并清除该会话的提示。用户消息提交失败时保留草稿且不调用 responder。窗口内消息是可见投影，不能因为仍显示在屏幕上就视为持久化成功。

普通发送先自动重试一次当前会话此前失败的本地写入，按原顺序处理该会话的待保存操作。其他会话的待保存操作留在队列中。保存恢复后提交本次草稿。持续失败时保留草稿和「重试保存」，宿主不受理轮次，浏览器不启动 responder。被拒绝的用户消息留在 composer，需要通过普通发送重新提交。回复重试和编辑等操作仍需先保存或重新加载。

低敏诊断类别为 `chat-persistence-initialize` 和 `chat-persistence-write`。初始化只记录后端和 `fallback: false`，不记录原始异常、路径、SQL、消息正文、凭据或 provider payload。原生详细证据和聊天请求诊断仍按各自保留规则管理。

重建实例前释放旧偏好订阅并 dispose 旧 controller；异步历史读取与 AI 恢复结果不能在 dispose 后重绘。`flush()` 汇总写入失败；页面退出的异步 flush 属于尽力提交，不能证明进程终止前完成落盘。

## 未完成回复与重试

本节描述浏览器与测试使用的窗口内回复。桌面宿主的中断结算见 [Pi 历史与展示索引](#宿主轮次的-pi-历史与展示索引)。

[ZP-2026-0118.4](../../tasks/done/ZP-2026-0118.4-interrupted-chat-recovery.md) 复用 v10 的 `status / interruptionReason`，不增加 schema 或迁移。真实请求前先写入空的 assistant `streaming` 占位并等待同会话 flush；保存失败不调用 responder。正文 delta 按既有 300ms 合并策略保存，终态立即入队，并把 `includeInAiHistory` 和 metadata 同事务更新。空正文仅允许 assistant 的未完成状态，空 user 和空 completed 仍拒绝。

用户主动停止为 `cancelled / user-stop`；已知 provider、网络和空结果失败为 `failed`；controller 销毁、切换取消及未知终态为 `interrupted`。重开时遗留 `streaming` 只在可见投影中归一为 `interrupted / unknown`，保留已保存正文，不推断成功或重新发起请求。退出后的最后一次写入仍为尽力提交；强杀只恢复成功落盘部分。

重试引用原 user ID、附件和截至该用户消息的上下文，创建新的 turn 和 assistant ID，在同一用户回合追加尝试，保留旧失败 / 停止 / 中断记录。已有后续用户消息时须确认移除后续路线；已有成功回复时旧失败入口禁用。未完成回复不进入初始 AI 投影或原生只读历史工具，即便旧数据的 `includeInAiHistory` 为 true；停止 / 失败 / 中断只清理 thinking，不触发完成动作。

## 宿主轮次的 Pi 历史与展示索引

[ZP-2026-0195.4](../../tasks/done/ZP-2026-0195.4-session-persistence-and-recovery.md) 起，宿主轮次把跨轮有效历史交给 Pi 会话文件；ZP-2026-0195.7 起它是 macOS Apple Silicon 与 Windows x64 的默认聊天路径。`data/conversations/pi-sessions/<时间>_<piSessionId>.jsonl` 只由宿主派发的尝试经随包 `session-worker.mjs` 写入，是 append-only 树，不原地改写。`hosted-turns.sqlite` 保存受理、原用户消息、尝试、重试与编辑引用，以及指回文件内条目的恢复游标（会话文件、分支起点、标记与叶子）。[ZP-2026-0217](../../tasks/done/ZP-2026-0217-chat-event-stream-and-recovery.md) 起它还在 `turn_events` 保存每次尝试的工作过程事件：工具调用之前已提交的回复片段（`reply`）与每次工具或应用操作（`tool`，带工具名、broker 操作 ID、执行 ID 与结果），`seq` 是宿主的抵达顺序，在尝试内递增。事件与游标同事务写入，只含工具名与结果，不复制路径、参数或工具结果正文；可读操作记录仍只在助理 broker 的任务记录里。创建分支把原尝试的事件复制给分支的尝试。`chat.sqlite` 在这条路径上是展示与检索索引，由宿主投影器写入：每条消息一行用户行，身份是受理时生成的消息 ID；每次尝试一行助手行，身份是尝试 ID。成功的尝试在助手行里只保留 Pi 提交的最后一条助手消息，工具调用之前的回复片段只在 `turn_events` 与 Pi 会话文件里；其他状态的尝试在助手行里保留已收到的整段正文。

旧 `chat.sqlite` 的一次性转换入口为 [`ops/migrate-legacy-conversations.mjs`](../../../ops/migrate-legacy-conversations.mjs)。命令接受 `<export>/data/data/conversations` 与独立 staging 目标。输入必须是 manifest、回执、文件哈希和 SQLite 检查均通过的 profile export，且 schema 为 v10；命令只写 staging 目录，锁与临时复制目录是 staging 上级目录中带同名前缀的临时项，成功运行后清除。只有套组绑定明确、完整线性、无分支且成功的纯文本 user/assistant 对进入 Pi 历史和 `hosted-turns.sqlite`，会话文件命名为 `legacy_<piSessionId>.jsonl`；宿主按 `_<piSessionId>.jsonl` 后缀识别绑定文件，不依赖时间戳前缀。原 `chat.sqlite` 作为展示索引保留在 staging 副本中。附件、动作审计关联、分支、半稿、缺套组和无法映射的消息身份留在旧索引中，回执给出原因。迁入轮次的 usage 保持未知，不补零；迁移不按模型上下文窗口裁剪，过长的迁入历史在宿主路径的下一轮以 `context-over-limit` 失败。切换真实 profile 仍须先停机、保留迁前备份并经迁移维护者审阅，入口不会自行改写日常 profile。[ZP-2026-0195.6 验收](../../tasks/done/ZP-2026-0195.6-conversation-migration.md) · [脱敏演练回执](../../material/reports/conversation-migration-acceptance-2026-12-05.md)

派发前先投影用户消息与空 `streaming` 占位，投影被拒绝时不调用模型。worker 从宿主指定的边界条目分支，先写一条不进模型上下文的尝试标记，再逐条提交消息；每个提交帧推进游标，不衔接该尝试链的帧立即终止流。正文沿用 300 毫秒合并写入。收到最终事件后宿主只读核对 Pi 段末是完整助手消息，核对不通过记 `failed / session-unverified`。投影终态先于尝试终态写入：投影失败留下待补标记，在下次启动或读取该会话时补齐，不会留下已成功却仍显示流式的记录。

冷启动只按 Pi 文件实际留下的内容结算，不重新派发。worker 先写文件再报告条目，宿主把游标越过已确认叶子之后、Pi 已写入的尾部条目按实时相同的配对补记成事件后，才结算该尝试（2026-12-23 起）：补记的步骤没有宿主未确认过的工具名、操作或执行 ID，结果取 Pi 提交的形状；尾部无法衔接时保留现状，不阻断启动。段末是完整助手消息的尝试补投影为 `succeeded`；助手工具调用没有已提交结果的尝试记 `interrupted`，并在行上写 `errorCode: result-unconfirmed`；其余记 `interrupted`。工具结果与助手条目声明的调用 ID 不同时，按 Pi 顺序执行的规则归给结果 ID 命中的调用，否则归给最早尚无结果的调用，与实时宿主的配对一致，别名结果不算结果未确认。标记必须指名该尝试自己的提交与消息，别的尝试的回复不算数。已保存的半稿保留在助手行，从不进入下一轮模型历史。重试只接受会话的最新尝试，复用原用户消息并从原尝试的边界新建分支；`editsMessageId` 让新消息从被编辑消息首次尝试的边界分支。两者都保留旧记录。会话文件不再含边界条目时，后续派发以 `session-boundary-missing` 失败关闭。

索引可重建：已完成回复的正文取自 Pi，未完成正文只存在于 `chat.sqlite`，附件行与时间取自轮次存储；重建在单个事务内替换整会话并逐行读回核对。ZP-2026-0195.7 起 WebView 写消息历史的四个命令（append、update、replace-tail、fork）已从 IPC 面删除，任何窗口对它们都落到 `command-not-allowed`；消息正文只由宿主轮次写入，工作会话重命名与选模仍由窗口负责。没有受理记录的旧会话是窗口路径留下的只读历史：桌面端不再向它写入消息，发送落入新的宿主会话。工作会话标题由窗口维护。首条用户消息受理后以 `first-user-message` 为条件存为回退标题，生成的标题只按这一来源替换；宿主投影不改写标题字段。崩溃点对照表、冷启动后的模型输入与重建清单见[验收回执](../../material/reports/pi-session-recovery-acceptance-2026-12-05.md)。


### 窗口写历史路径的退役

ZP-2026-0195.7 把桌面聊天切到宿主轮次后逐项核对了旧路径的调用者。原则：消息正文只有宿主一个写入者，窗口保留工作会话元数据（新建会话行、重命名、模型选择、活动会话、当前消息）与附件文件的写入。

| 退役项 | 原调用者 | 现状 |
| --- | --- | --- |
| `chat_append_message`、`chat_update_message_content` | 窗口路径持久化 controller（用户消息、流式 delta、终态）；`ops:chat-history-e2e` 造数 | 宿主投影写入展示索引，聊天窗经宿主快照刷新。造数改用 `ZPET_E2E_HISTORY_SEED=1` 才生效、仅 `pet-chat` 可调的 `e2e_seed_chat_history`，拒绝已有 Pi 会话的会话。 |
| `chat_replace_tail`、`chat_fork_session` 及原生 `replace_chat_tail` / `fork_chat_session` | 完整聊天的编辑、重生成、重试与分支 | 编辑与重试经 `chat_turn_submit` 由宿主从原尝试边界分支，分支经 `fork_hosted_chat_session`；窗口路径留下的旧会话只读，不提供这些入口。 |
| `guard_window_write` 与 `hosted-conversation-write-required` | 四个命令对宿主会话的保护 | 随命令删除；未知命令由命令策略统一拒绝。 |
| 快捷输入写入后的 `quick-history-changed` 通知 | 完整聊天窗据此重读快捷输入轮次的历史 | 删除；完整聊天窗改由宿主快照获知其他入口的轮次。 |
| Web Locks（`z-pet-full-chat-turn`、`z-pet-quick-input-turn`） | 窗口路径在轮次期间为隐藏 WebView 保活 | 删除；桌面没有窗口执行的轮次。 |
| 快捷输入与聊天 bootstrap 的默认窗口 responder | 无宿主 client 时在窗口内执行模型轮次 | 删除；桌面只走宿主，宿主 client 不可用时按未连接处理。只有注入 responder 的浏览器演示与测试仍在窗口内执行。 |
| TS `ConversationTauriSqliteDriver` 的四个写方法 | 退役 IPC 后为兼容完整 `ConversationStore` 保留拒绝桩 | 拒绝桩已移除，Tauri driver 与 store 通过 `ConversationSessionStore` 暴露会话元数据与消息读取。 |
| `ops/run-chat-recovery-e2e.mjs` | 窗口路径的中断恢复验收 | 随窗口路径删除；宿主路径的中断结算见本节与 `chat_turns` 测试。 |

[ZP-2026-0197](../../tasks/done/ZP-2026-0197-window-execution-path-cleanup.md) 移除了快捷输入的旧轮次协调器、窗口完成通知和桌面聊天对窗口回复 controller 的接线。桌宠气泡订阅宿主快照。窗口内回复由桌面离线演示、浏览器和注入 responder 的测试使用。

### 宿主会话创建分支

完整聊天对已完成的桌宠回复提供分支入口。窗口在调用 `fork_hosted_chat_session` 前保存创建请求 ID。该命令要求完整聊天窗口和当前套组，检查来源会话没有活动轮次，并验证所选成功尝试的 Pi 段末。轮次宿主持有写入锁，与新轮次受理和删除串行。浏览器通过自己的会话存储建立本地分支。桌面的分支由宿主命令创建。

宿主在 `hosted-turns.sqlite` 的 `hosted_forks` 先保存请求、直接来源、目标会话与 Pi 身份、标题和模型选择。随包会话 worker 沿所选助手条目的父链复制，保留原始时间、模型消息及工具调用与结果的对应关系，重写尝试标记和受控图片引用。文件暂存使用每次执行独有的名字，由宿主发布。分支附件拥有独立文件。创建和恢复均无需派发模型或工具。

恢复分为三个持久阶段。

- `prepared` 已写身份。宿主启动时清理该请求未绑定的 Pi 文件和附件。窗口重试时沿用原目标身份。
- `bound` 已原子写入宿主绑定和复制的轮次。启动或重试时从分支 Pi 文件及轮次存储完成展示会话。
- `complete` 展示会话与消息已在 `chat.sqlite` 提交。同一个请求返回原分支，再次主动创建使用新的请求 ID。

轮次保存逐条消息的最初来源及回复对应的工作记录 ID。展示索引重建时恢复来源和附件行，连续分支仍定位到最初消息。跨会话消息搜索按原始消息命中。`ZPET_HOSTED_CHAT_FORK=0` 关闭新建入口，已有分支仍支持读取、重建、恢复及续聊。[宿主会话分支任务](../../tasks/done/ZP-2026-0195.8-hosted-session-fork.md)

## 并发与套组

多窗口读写同一 SQLite。native 消息变更通过 `IMMEDIATE` 事务和 parent / history revision 条件串行裁决，冲突要求重新加载，不覆盖另一窗口的成功写入。会话自己的 `suiteId`、模型与 revision 保留在 canonical store；套组切换取消当前轮次并拒绝迟到回复，异套组历史不能成为新轮次的模型上下文。

UI 会话列表和消息搜索由 `chat_list_sessions` / `chat_search_messages` 先按 `suiteId`、`kind` 过滤再分页，按 `updated_at DESC, id` 排序。`kind=companion` 只选中本宠的主聊天（每宠一行），`kind=work` 选中独立对话（也可列出无主遗留会话），缺省查两类，因此窗口搜索同时覆盖主聊天与独立对话；窗口把主聊天固定在侧栏第一行。先选中摘要页，再查询所选会话的条数和预览。消息以 `messageLimit` / `beforeSequence` 限定一次读出的尾部，返回顺序从早到晚，附件元数据只读本页。消息搜索结果带会话 ID、主聊天标记和消息序号，深处命中可继续加载对应历史。memory store 和 browser adapter 共享上述查询接口。

列表加载、分页、搜索结果和合并都绑定发起时的 suite generation；套组 A→B→A 即使 suiteId 再次相同，A 的旧请求也不能写回新 generation。已经提交的 A 消息仍归 A；切换后旧 continuation 不得启动回复或清理 B 的草稿与操作状态。

browser adapter 在同一 backing history store 上串行提交完整快照，并在 strict 写失败时拒绝成功结果；这不是跨浏览器窗口的事务保证，browser-only 不承诺 SQLite 的多窗口一致性。动作摘要在 browser adapter 中仅保留于 adapter 内存，桌面 SQLite 才持久化动作摘要。

## 只读历史查询

ZP-2026-0115 的 `zpet-history:/` 视图即时读取上述同一个 profile `data/conversations/chat.sqlite`，不是第二份存储，也不把完整历史导出到工作空间。`pet-chat` 与 `pet-quick-input` 的受支持 Pi 助理路线共用现有 `ls/read/grep` 查询（[双入口集成测试](../../../src-tauri/src/commands/assistant/history_integration_tests.rs)），图片附件与图片工具不再排除同轮历史查询；宿主任务固定当前 suite、本地日期 / 时区与 canonical 库位置，普通文件路径仍不能访问原始数据库。

`chat_database/history_view` 用独立的 read-only connection 与纯 SELECT，只接受已就绪 schema，不调用 `connection.rs` 的目录创建、初始化、迁移或恢复 helper。缺库和不可用直接失败，不新建空库或降级 browser / memory；查询前后聊天历史、activeSession 与聊天附件均不改变，助理仍记录有限调用审计。

视图只读取当前 suite 的 canonical 有效线性历史和 `includeInAiHistory=true` 的消息，排除无 suiteId、其他桌宠、删除 / 替换旧尾、归档、非历史提示、附件内容 / 路径和诊断。分支复制内容带来源标识，不作为分支日期内新对话参与检索；`from/to` 按有效原始消息时间计算，跨日的主聊天可在今天出现。`kind=companion&day=YYYY-MM-DD` 自 0225 起表示按消息本地日期筛选主聊天内的消息：宿主把 `day` 换算成单日 `from/to`，不能与 `from`、`to` 混用；结果只带 `kind`，不再带 `day`，返回的定位路径保留 `day` 而不展开成 `from/to`。列表、摘录和正文均有原生项数、字符与任务累计预算，片段只在模型按需选中后进入本轮工具结果，初始模型历史投影没有扩大。

定位 revision 检查绑定会话与消息的当前有效状态，编辑、重生成、删除、内容更新或标题变化后旧定位返回 `history-expired`。普通 append / update 在同一事务更新独立 `chat_meta` 的 history-view revision，不增加 schema 版本，也不改变 UI `history_revision` 的 destructive-generation 语义。切宠或取消后拒绝迟到查询结果。具体逻辑路径、分页与预算见 [助理工作空间架构](./companion-assistant-workspace.done.md#跨会话只读历史视图-zp-2026-0115)；这是有界历史检索，不包含自动长期记忆、persona 摘要更新或后台提炼。

## 历史与导入

ZP-2026-0224 由宿主依次打开 `hosted-turns.sqlite`（`user_version` 0 → 1）和 `chat.sqlite`（`chat_meta.schema_version` 10 → 11）。ZP-2026-0225 再次依次升级：`hosted-turns.sqlite` `user_version` 1 → 2 先把每套组 `companion_day` 最新的一天保留为主聊天，更早的片段清空 `companion_day` 与尝试上的 `companion_json`，再建按套组唯一索引；`chat.sqlite` schema 11 → 12 同样只保留最新一天那行为主聊天，更早的片段清空标记并把 `YYYY-MM-DD` 形式的标题改为「YYYY-MM-DD 的聊天」，保留的那行标题改为「主聊天」，最后以 `idx_chat_main_chat_per_suite` 取代 `idx_chat_companion_day`。被降级的片段作为普通独立对话保留，消息、附件和分支来源不重分配；宿主投影主聊天时还会把迁移时因尚未投影而漏降级的行一并降级。维护者已于 2026-12-25 确认该迁移可以进入日常 profile（0224 的按日数据只存在于开发 profile，v0.3.0 不含）。各库使用自己的事务，已完成的一侧重开时复用，另一侧可继续升级。两库都就绪后才受理轮次。高于当前版本的库会阻止打开。现有会话的模型、标题、消息、附件及分支来源不重分配。

升级在用数据前按[停机导出和恢复](../state/user-profile-storage.done.md#导出与恢复)在隔离 profile 读回备份。旧客户端不能读取 v11 / v12。若两库不一致、错投或历史缺失，先停机保存升级后的导出，再用支持该备份的版本整体恢复迁前 `conversations`（两库、Pi 文件与附件）。禁止手改版本或混用不同时间的文件。回滚会使迁后消息暂不可见，已完成的外部操作仍有效。

2026-09-19 的 [ZP-2026-0055](../../tasks/done/ZP-2026-0055-chat-development-history-reset.md) 已确认 schema v8 开发期重置，关闭旧树转换、归档恢复和 localStorage 导入 API。该重置仅对应 v8，不表示后续每次 schema 更新都清空聊天。

[ZP-2026-0118.5](../../tasks/done/ZP-2026-0118.5-context-budget-user-feedback.md) 的 v9 只给 `chat_messages` 添加可空 `context_budget` 列，保留 v8 会话、消息、附件、活动会话和 revision。metadata 只接受 `full | summarized | trimmed`；browser schema 2 与 memory store 同样保留这枚可选字段，不保存摘要正文或完整请求。用户消息上的标记表示本轮实际装配结果，分支复制时保留；无标记旧消息不补算提示。预算标记在 responder 事件消费前立即入写队列，普通文本 delta 仍合并延迟写入，避免旧 user 更新时间晚于 assistant 写入。正式集成应明确此增量迁移，旧 v8 程序不能直接读取 v9 库；回退须使用迁移前备份或支持 v9 的版本。

browser-only store 仅接受 schema 2，构造时按既有开发期规则清除旧 v1 key；v1 数据放入 v2 key 也不视为当前会话。桌面保留 browser key 原值，不消费它们。历史清理脚本和 native v8 pending cleanup 的边界见 [聊天事件架构](./ai-chat-runtime-events.done.md)，不因初始化失败自行清空 SQLite。

## 验证入口

- [主聊天与独立对话测试](../../../src-tauri/src/commands/chat_database/companion_tests.rs)覆盖 v10 升级、v11 按日片段收敛为每套组一条主聊天、更早日期保留为独立对话、普通会话命令不能改写主聊天、跨宠指针与长消息页。[两库恢复测试](../../../src-tauri/src/commands/chat_turns/tests/companion/backup.rs)覆盖两次升级间退出、Pi 提交后重启、完整和仅对话恢复、回退至迁前快照。
- `npm run ops:chat-history-e2e -- --loopback` 在隔离 WebView 中使用本地模拟服务验证模型按需读取工作记录，无需真实服务配置或凭据。
- `src/chat/conversation-persistence-bootstrap.test.ts`：桌面标识、禁止 fallback、browser-only 与读失败边界。
- `src/chat/pet-chat-bootstrap.test.ts`：初始化失败、重试与草稿、实际 dispose / remount、旧历史不导入。
- `src/chat/pet-chat-linear-history.test.ts`：写失败即时提示、冲突保留草稿、显式重新加载。
- `src/chat/pet-chat-persistence-boundary.test.ts`：实例释放、套组往返与会话级故障隔离。
- `src/chat/pet-chat-hosted-turns.test.ts`、`src/chat/pet-chat-app-composer.test.ts`：普通发送按当前会话重试保存，故障时保留草稿，恢复后仅发送当前稿。
- `src/chat/pet-chat-recovery.test.ts`：空占位、保存先于请求、停止 / 失败 / 销毁 / 重开、连续重试、图片与上下文保留、重复点击、迟到事件和后续路线确认。
- `src/chat/pet-chat-context-budget-feedback.test.ts` 与 `src/chat/pet-chat-persistence-controller.test.ts`：预算边界、最终装配结果重开、delta / 焦点 / 滚动稳定、快速回复的写入顺序。
- `src-tauri/src/commands/chat_database/context_budget_tests.rs`：v8→v9 保留数据、metadata 白名单、CRUD / 搜索 / 分支和 SQLite 重开。
- `src-tauri/src/commands/chat_database/linear_history/tests.rs`：双连接同时竞争写与重新打开保留赢家。
- `src-tauri/src/commands/chat_database/reset_history/tests.rs`：v8 一次性重置、清理重试、新会话重启保留。
- `src-tauri/src/commands/chat_database/history_view/tests.rs` 与 `src-tauri/src/commands/assistant/history.rs` 的测试：合成会话只读查询、有效历史 / suite 隔离、日期与稳定排序、分页 / 超长消息、过期定位、取消和累计预算。
- `src-tauri/src/commands/chat_turns/store.rs`、`tests.rs` 与 `chat_database/hosted.rs`：列迁移、提交链、重试与编辑边界、冷启动分类、投影重建、套组过滤，以及随包 `session-worker` 的丢失宿主集成。
- `src-tauri/src/commands/assistant/hosted.rs`：broker 重载结算留在磁盘上的中断任务。

## 私人记忆与聊天历史分离（ZP-2026-0130）

MEMORY.md 是宿主独立小体积长期事实，不改 SQLite schema 或 ConversationStore。发送边界按回合 suiteId 读取，完整聊天/快捷输入共用；内部标题/probe 不读。历史搜索仍只读按需，结果不自行成为持久记忆；当前纠正优先。删除消息/会话不等同于忘记已保存事实，记忆清空不擦除聊天/撤销副本/备份。服务、预算与工具契约见 [persona 记忆边界](./ai-pet-persona.done.md#私人长期记忆zp-2026-0130)。
