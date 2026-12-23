ID: ZP-2026-0217
Kind: feature
Priority: P1
Title: 让桌宠工作过程按轮次顺序持久呈现
Created: 2026-12-19
Updated: 2026-12-23
Depends-On: ZP-2026-0216, ZP-2026-0018, ZP-2026-0193, ZP-2026-0195
Related: ZP-2026-0132, ZP-2026-0195.5

# 让桌宠工作过程按轮次顺序持久呈现

## 当前交接摘要

最小可持久事件路径已在分支 `zcode/zp-2026-0217-chat-event-stream` 实现并通过自动化门禁与浏览器视觉检查。宿主在推进 Pi 游标的同一事务里，把每次尝试的工作过程写入 `hosted-turns.sqlite` 的 `turn_events`：工具调用之前已提交的回复片段记为 `reply`，每次工具或应用操作记为 `tool`，由宿主按抵达顺序编号。`pet-chat` 的快照为每个尝试附带事件；完整聊天按宿主顺序把每次尝试的过程排在它自己的回复之前，回复气泡只保留最后一段回复。普通陪伴聊天没有事件，也没有工作元素。没有已提交结果的步骤随尝试终态显示为已停止或结果未确认，不显示为执行中。

2026-12-23 维护者完成真实聊天隔离验收，GPT-6.3 Astra 完成跨 Pi history、SQLite 与 Tauri snapshot 的复核，指出三项契约边界；同日已按下文[复核项修正](#复核项修正2026-12-23)补丁并补齐回归证据：冷启动结算按 Pi 顺序执行规则配对别名结果，宿主未确认的 Pi 尾部条目在结算前补记为事件，`note_tool_call` 对已提交结果的步骤与操作、执行通知同样不改写。维护者同日确认三项修正并决定完结，任务进入 `done`。范围边界：崩溃点注入与别名结果的真实 Pi 会话文件只有 Rust 夹具证据，没有在真实 Tauri WebView 下重放；这是维护者接受的收尾范围，不是遗留验收项，需要时另立任务。

事实入口：[实施设计](#实施设计2026-12-19-冻结按最终代码校正)、[验证证据](#验证证据)、[诊断路径与易读样例](#诊断路径与易读样例)。[复核报告](../../material/reports/ai-chat-gap-reassessment-2026-12-19.md)与 [0216](../done/ZP-2026-0216-chat-gap-refresh.md) 保留为改动前的缺口依据。

## 实施设计（2026-12-19 冻结，按最终代码校正）

设计只复用既有轮次 owner、轮次存储、全局版本快照和窗口订阅，不新增 supervisor、队列或第二份任务记录。

已持久化的事实与处理：

| 事实 | 原有落点 | 本任务的处理 |
| --- | --- | --- |
| 文本、工具调用与结果交错 | Pi 会话文件，每次尝试一个 marker 段，append-only | 仍是有效历史的唯一写入方；宿主推进游标时把其中用户可见的部分另记为事件，快照读取不再需要整文件解析 |
| 每条落盘条目的形状与抵达顺序 | worker `session-commit` 帧，`record_commit` 只推进 `pi_marker` / `pi_leaf` | 同一事务写入 `turn_events`，宿主分配尝试内递增的 `seq`（`turn_attempts.event_seq`） |
| 工具执行开始 / 结束 | `chat-execution-started` / `ended`，只带执行 ID 与结果 | 开始时把执行 ID 记到当前步骤；宿主看到的结束不是结果，不落盘 |
| 可读操作记录（路径、命令、退出码、输出文件） | 助理 broker 的任务记录 | 不复制；流式边界把本次调用新增的操作 ID 交给事件 |
| 流式正文 | `LiveTurn.reply`（内存）与 `chat.sqlite` 回复行 | 工具调用之前的片段单独落盘；成功后回复行仍只保留最后一条助手消息 |
| 终态 | `turn_attempts.state / detail` | 不变；没有已提交结果的步骤按终态显示 |

约定：

- **最小事件种类**只有 `reply` 与 `tool`。`reply` 是工具调用之前已提交的回复片段，带文本和分隔符前缀长度；`tool` 是一次工具或应用操作，带工具名、broker 操作 ID、执行 ID 和结果。尝试标记、用户消息提交、最终回复和桌宠动作建议不记事件：最终回复继续由展示索引的回复行承载，普通陪伴聊天因此没有任何事件、也没有任何工作元素。
- **排序源**是宿主的抵达顺序。一次尝试的 `session-commit`、文本增量和执行事件经过同一条有序流到达 `TurnHost`，宿主为每条事件分配尝试内单调递增的 `seq`，连同套组、会话与尝试身份一起落盘。界面不排序、不推断，只按 `seq` 投影。
- **持久性责任**在轮次存储：`hosted-turns.sqlite` 新增 `turn_events`，与游标同事务写入，事件存在当且仅当对应条目已记录。Pi 会话文件仍是有效历史的唯一写入方；`chat.sqlite` 仍是消息展示与检索索引；可读操作记录仍在 broker。事件只携带工具名、结果和操作 ID，不复制路径、参数或工具结果正文。创建分支把原尝试的事件连同顺序复制给分支的尝试。
- **调用与结果的配对**不能只靠 ID：Pi 在助手条目里声明调用（如 `tool-1`），在工具结果里可能用另一个名字（如 `call_read|fc_read`）。Pi 顺序执行已声明的调用，所以一条结果依次归给：宿主最后看到被请求的调用，ID 或别名命中的步骤，最早的尚无结果的步骤；都没有时按结果新增一步。冷启动没有宿主看到过的调用，只按后两条配对，与实时一致。结果只由 Pi 提交的条目写入；已提交结果的步骤（`result_id`）不再被迟到的调用、执行或操作通知改写，迟到的调用通知也不会为该尝试已知的调用另增步骤。
- **与操作记录的对应**由流式边界给出确切键：授权前发出调用通知（工具名），回复 worker 之前发出操作通知（授权前后 broker 操作数之差给出的操作 ID）。界面只在该尝试绑定的任务内按 `operationId` 取详情，沿用既有身份与访问校验，不按名称或顺序猜测。桌宠动作建议是内部调用：它占一个隐藏步骤，结果落回该步骤，不会带回可见过程。
- **恢复界面**：事件随尝试持久，重启后由既有的启动结算与索引补齐恢复，不派发模型或工具。worker 先写 Pi 会话文件再报告条目，宿主退出落在两者之间时，冷启动把已确认叶子之后 Pi 已写入的尾部条目按实时相同的游标与配对补记为事件，再结算该尝试；补记的步骤没有宿主未确认过的工具名、操作或执行 ID，结果取 Pi 提交的形状；尾部无法衔接时保留现状，不阻断启动。没有已提交结果的步骤随尝试终态显示为已停止或结果未确认，不显示为执行中。迟到或重复的通知只落在 `(suiteId, conversationId, attemptId, seq)` 上，已结算的尝试或别的套组不接收写入。
- **投影**：窗口继续用带版本的 `chat_turn_list` 快照和既有订阅，`pet-chat` 的会话快照与套组快照为列出的尝试附带事件，其他窗口标签不附带。每次尝试的回复片段与工具步骤按抵达顺序排在它自己的回复气泡之前，气泡只显示最后一段回复；工具调用的活动不再汇总到用户消息之后，也不靠 CSS 重排。进行中和失败的过程默认展开；已结束但气泡没有自己正文的尝试同样默认展开，其余默认折叠。窗口隐藏、销毁、重开和切换会话都从同一快照重建。

## 目标与验收

- 以稳定会话、轮次、尝试和顺序标识记录用户可见的工作过程事实。至少覆盖桌宠回复片段、工具或应用操作开始、可读结果、失败 / 取消与终态。
- 消息文本片段和工作过程按实际抵达顺序投影。不能把工具活动汇总到最终回复之后，再以 CSS 重排来模拟顺序。
- 状态与顺序在聊天窗口隐藏、销毁、重开、切换会话和进程恢复时保持。迟到或重复事件不得修改其他尝试或新套组状态。
- 对没有工作过程的普通陪伴聊天继续采用简洁消息呈现。拒绝显示思维链、秘密上下文、原始 provider payload 和无关内部事件。
- 任务、应用请求和可打开成果继续由已有身份与访问边界校验。事件展示不能引入新的文件权限或工具权限。
- 补充事件乱序 / 重放、轮次取消、失败恢复、窗口重建和隐私过滤测试。留下易读样例和诊断路径。

## 实施顺序

先从宿主 Pi 历史和活动快照梳理已经持久化的事实。确定最小事件种类、排序源、持久性责任和恢复界面，区分可投影的 Agent 事件与隐藏内部推理。实施时复用既有轮次 owner、SQLite、投影版本与窗口订阅，避免并列新增一套任务 supervisor。

完成最小可持久事件路径后，让用户在真实聊天中检查普通对话、连续工具调用、失败、取消和重开恢复，再扩展事件样式。

## 验证证据

2026-12-19，分支 `zcode/zp-2026-0217-chat-event-stream`，变基到 `dev` 的 `d4cff385` 之后复验：`dev` 新增的提交只改任务文档，`src/`、`src-tauri/` 与 `ops/` 与首次通过门禁时逐字节相同。

自动化（全部通过）：

- Rust `commands::chat_turns` 32 项，其中 `event_tests.rs` 覆盖：抵达顺序与只携带可见事实（文本、连续工具调用、被拒绝的调用、无工具的聊天、其他窗口标签不附带事件）；迟到、外部套组和内部调用的隔离；执行中停止后步骤保持未完成；宿主丢失后保持记录顺序并由后续宿主结算未完成步骤；用真实随包 worker 和回环 Responses 夹具跑通“文本 → 读文件 → 最终回复”，断言 2 条事件、工具名、执行 ID 以及与 broker 记录一致的操作 ID。
- Rust `commands::ai::streaming` 35 项，其中新增用例断言每个工具调用的调用通知与操作通知成对，操作 ID 等于 broker 任务记录里的操作 ID；`commands::assistant` 237 项。
- 完整 `cargo test --lib`：892 通过、0 失败、20 忽略。
- vitest：`pet-chat-hosted-work-events.test.ts` 5 项（宿主顺序、畸形与重复序号被丢弃、气泡只留最后一段、无工具调用时不动回复、停止态不显示执行中）；`pet-chat-hosted-turns.test.ts` 的 `hosted work process` 5 项（DOM 顺序为“请求 → 工作过程 → 回复”且气泡只含尾段、停止态与窗口重建后顺序不变、重试时每次尝试各看各的过程、普通聊天零工作元素、快照只报告某一步被命名或拿到结果时不等轮询立即重绘）。
- 完整 `npm test`：453 个文件、6537 通过、2 跳过。`npm run build` 与 `npm run docs:check`：通过。

浏览器视觉验收（ego-browser，DPR 1，Vite dev `http://127.0.0.1:1420`，生产聊天 renderer 加隔离内存数据，不执行模型、文件或原生操作；截图只在 `/tmp` 临时保留，不入库）：

- 入口 `?view=chat&assistantFixture=hosted-work`，1100×760、820×620、560×420，布局 `rail-stage`。文档 `clientWidth/scrollWidth` 为 1100/1100、820/820、560/560；消息区为 749/749、493/493、536/536；有序轨迹内没有被裁切的元素，与既有 `completed` 夹具相比没有新增裁切项。停止按钮 32×32，三档都在视口内（底边 731、591、405）。观察：轨迹为“回复片段 → 查看目录（完成）→ 回复片段 → 执行命令（执行中）”，命令详情随运行中步骤默认展开，气泡只显示最后一句；560×420 首次加载时消息区贴底，运行中的步骤整行可见于输入区之上。
- `assistantFixture=hosted-stopped`：过程标“已中断”，未等到结果的一步显示“已停止”，带有“已完成的修改与成果保留；不会自动继续。”和“有一步没有留下结果，继续之前请先核实。”两条说明；因为气泡没有自己的正文，过程默认展开。三档均无横向溢出。
- `assistantFixture=hosted-retry`：失败的一次尝试显示它自己的片段与失败步骤，其后是失败气泡；重试的尝试显示它自己的读取步骤和回复。三档顺序一致。
- `assistantFixture=hosted-plain`：只有一问一答两个气泡，`[data-assistant-task]` 与 `[data-assistant-step]` 均为 0。
- 键盘（820×620）：聚焦过程摘要后 Enter 收起、Space 展开，焦点留在摘要上并显示 2px 焦点轮廓，重绘后顺序不变；在“查看目录”行按 Enter 展开路径详情，焦点不丢。
- 未覆盖：真实 Tauri WebView、DComp 渲染和真实会话。从较大尺寸缩小视口后消息区不会重新贴底，既有 `running` 夹具同样如此，与本次改动无关。

### 真实聊天隔离验收与 GPT-6.3 Astra 复核（2026-12-23）

在 macOS 27.2.1 Apple Silicon 上，以独立 identifier `com.qzq.zpet.zp0217-acceptance.*`、Vite `1421`、Tauri WebView、Pi 1.5.2 与随包 Node 24.22.3 启动隔离实例。profile 与凭据文件均位于该实例的 application support 隔离根，凭据文件权限为 `0600`。只录入智谱 GLM Coding Plan（BigModel）一条连接凭据，没有启用日常凭据共享；使用模型 `glm-5.3-flash`。文件工具只读本次建立于隔离工作区的 `work/one.txt`、`work/two.txt` 和 `work/pause.txt`。

- 普通对话成功。`glm-5.3-flash` 返回「好」，助手轮次没有工作事件。
- 连续工具调用成功。模型先后读取 `work/one.txt` 与 `work/two.txt`，界面显示「读取文件 · 2 次」，顺序与回复中复述的两份内容一致。`hosted-turns.sqlite` 中该尝试的 `event_seq` 为 4，四条事件按 `reply → tool(read) → reply → tool(read)` 保存。
- 失败路径成功。临时选择隔离连接中不存在的模型 ID，provider 请求按 `provider-unavailable` 结束，界面保留失败气泡与重试入口，没有工作事件。
- 取消路径成功。模型读取 `work/pause.txt` 后仍在生成长回复时点击「停止回复」。界面显示已完成的读取步骤和「已停止」，没有成功回复。该尝试在轮次库中为 `cancelled / user-stop`，保留一条成功读取事件。
- 进程退出并重启后，当前取消轮次恢复为已停止并保留读取步骤；从会话历史重新打开已完成双工具轮次后，四步顺序和回复仍在。重开没有重新派发模型或工具。
- 三次临时外壳启动产生了 `pi-runtime-invalid` 的失败尝试，原因是最初的临时 `.app` 缺少宿主要求的 Pi Node 运行时位置。按运行时边界补齐同一随包 Node 并从用户 Application Support 下启动后，`--check-pi-runtime` 通过，后续有效模型、工具、失败和取消验收均由正常 Pi worker 完成。上述初始失败只留在隔离 profile，未混入日常 profile。
- 隔离 UI 接入前的应用名探测曾短暂连接日常安装版，只检查主窗口和菜单，没有发起聊天或 AI 请求。该次启动更新了日常 application support 的 `pet-window-state.json`；检查时日常 profile 的 AI 设置、偏好和聊天数据库没有本轮写入时间。随后退出日常进程，全部真实聊天请求只在上述唯一隔离 profile 中执行。

GPT-6.3 Astra 对 Pi history、SQLite 与 Tauri snapshot 的实现复核认为主事件链、普通隔离、窗口投影和常规冷启动结算成立，指出三项仍需修正或明确的契约边界：

1. `src-tauri/src/commands/chat_turns/store.rs` 的实时工具结果配对支持调用 ID 别名，`src-tauri/src/commands/chat_turns/pi_history.rs` 的冷启动结算只按完全相同的 ID 配对。别名结果在重开后可能被误判为 `result-unconfirmed`，现有恢复用例没有覆盖该形状。
2. Pi worker 先写会话文件，再由宿主把游标和事件写入 SQLite。两者之间崩溃时，冷启动可按 Pi history 结算轮次，却不会重建宿主未确认的尾部事件。因此目前证据支持恢复已在 SQLite 提交的事件，不能证明恢复 Pi 文件里所有已写入过程事实。
3. `note_tool_call` 对已提交 `result_id` 的保护弱于 `note_tool_operation` 与 `note_execution`。若调用通知晚于 Pi 结果，工具名和调用 ID 仍可能写回已完成步骤，与「已提交结果不被迟到通知改写」的冻结约定不完全一致。

该复核未提出新的执行架构。

### 复核项修正（2026-12-23）

三项均在 `dev` 上以补丁修正，不改变冻结设计的事件种类、排序源与持久性责任，只让实现与冻结约定完全一致：

1. **冷启动配对别名结果**。`pi_history::classify_segment` 把未回答的声明调用从集合改为按声明顺序的队列：结果先归给其 ID 命中的调用，否则归给最早尚无结果的调用，与 `record_commit_with` 的实时配对去掉"宿主最后看到的调用"后一致；结果 ID 缺失时不关闭任何调用，与实时一致。`fork.rs` 的 `finished_leaf` 复用同一分类，别名结果的已完成尝试因此不再被误判为不可分支。回归：`pi_history::tests::an_aliased_result_answers_the_earliest_call_still_without_a_result`（两条声明一条别名结果 → 0 未解决；两条声明只答一条 → 1 未解决），`tests::cold_start_pairs_an_aliased_tool_result_with_the_call_it_answers`（`tool-1` 由 `call_read|fc_read` 回答：无最终回复的尝试结算为 `host-exited` 而非 `result-unconfirmed`，有最终回复的结算为 `recovered-committed` 并投影回复行，回执 `resultUnconfirmed: 0`）。
2. **重建宿主未确认的尾部事件**。`recover` 在结算前调用 `replay_tail`：以尝试已记录的 `pi_leaf` 在 Pi 段内定位，之后的条目经 `pi_history::Entry::commit` 还原为 worker 会报告的 `TurnCommit`（新增解析 `toolResult.isError`），再走与实时相同的 `record_commit_with` 写入游标与事件；回复片段的 `prefix` 按该尝试此前是否已有回复文本取 2 或 0，对应 worker 在 text-delta 通道而非会话文件里插入的空行分隔。补记的步骤没有宿主未确认过的工具名、操作或执行 ID，结果取 Pi 提交的形状；`pi_leaf` 不在段内或链无法衔接时记 `chat-turn-event` / `event-write-failed`（阶段 `recovery`）并保留现状，尝试仍按分类结算，不阻断启动。回归：`event_tests::a_lost_host_rebuilds_what_pi_wrote_past_the_confirmed_cursor`（宿主确认到第一步的调用但未收到结果，Pi 已写入其结果、第二步及其失败结果和最终回复；重开后第一步补上 `succeeded`，新增 `reply`（`prefix` 2）与 `name: null / failed` 的步骤，`pi_leaf` 指向最终回复，回复行显示「读完了。」，事件不含 `secret` / `arguments`，再次重启不再重建），`pi_history::tests::entries_report_themselves_as_the_worker_commits_them`（marker / user / assistant / toolResult / compaction / other 还原出的 `kind`、`role`、`tool_call_ids`、`tool_call_id`、`is_error`、`custom_type` 与 worker 的 `commitEntry` 一致）。
3. **迟到的调用通知不改写已提交结果的步骤**。`store::note_tool_call` 的候选步骤与 UPDATE 都加上 `result_id IS NULL`，与 `note_tool_operation` / `note_execution` 对齐；未命中候选时先按 `tool_call_id` / `call_id` 查该尝试是否已知此调用，已知则只返回声明 ID、不插入步骤，因此迟到的内部调用通知也不会为已完成步骤另增隐藏步骤或推进 `event_seq`。回归：`event_tests::a_late_call_note_does_not_rewrite_a_step_that_holds_its_result`（对已失败且未命名的步骤迟到 `write`、对已成功的步骤迟到 `None` 名称，快照不变；随后未知调用取 `seq` 3，证明序号未推进）。

门禁（`dev` 变基后同日复验）：Rust `commands::chat_turns` 38 项（原 33 + 新增 5），完整 `cargo test --lib` 899 通过、0 失败、20 忽略；`npm test` 453 个文件、6545 通过、2 跳过；`npm run build` 与 `npm run docs:check` 通过。前端无改动。长期结论已同步到[聊天持久化](../../architecture/ai/chat-persistence-boundary.done.md#宿主轮次的-pi-历史与展示索引)与[会话执行生命周期](../../architecture/ai/conversation-execution-lifecycle.done.md#宿主轮次默认聊天路径)。未覆盖：真实 Tauri WebView 下的崩溃点注入与别名结果的真实 Pi 会话文件；两项仍只有 Rust 夹具证据。

## 诊断路径与易读样例

- 调用、操作和执行通知写入失败时记录低敏原生诊断事件：类别 `chat-turn-event`，代码 `event-write-failed`，负载只有阶段（`tool-call` / `tool-operation` / `execution` / `recovery`）和存储返回的错误码，不含消息正文、工具参数或结果。它进入 app local data 下的低敏诊断库 `diagnostics/diagnostics.sqlite`，可由控制台诊断报告导出查看。尝试结算之后到达的通知属于预期，不记录；与游标同事务的事件写入失败会连同游标一起回滚，按既有路径让该轮失败，不另记诊断。冷启动补记尾部条目失败（阶段 `recovery`）只停止该尝试的补记，尝试仍按分类结算。
- 可读样例是 DEV 专用夹具，生产包不包含：`http://127.0.0.1:1420/?view=chat&assistantFixture=` 后接 `hosted-work`（进行中）、`hosted-stopped`（有一步没等到结果）、`hosted-retry`（失败后重试）、`hosted-plain`（没有工作过程的陪伴聊天）。它们使用隔离内存数据，不读日常 profile。
- 落点：[轮次存储](../../../src-tauri/src/commands/chat_turns/store.rs)（`record_commit_with`、`note_tool_call`、`note_tool_operation`、`note_execution`）、[轮次宿主](../../../src-tauri/src/commands/chat_turns.rs)（`commit_events`、`note_tool`、`recover`、`replay_tail`）、[Pi 历史视图](../../../src-tauri/src/commands/chat_turns/pi_history.rs)（`classify_segment`、`Entry::commit`）、[流式边界](../../../src-tauri/src/commands/ai/streaming/pi.rs)、[快照](../../../src-tauri/src/commands/chat_turns/updates.rs)、[界面投影](../../../src/chat/pet-chat-hosted-work-events.ts) 与 [助理控制器](../../../src/chat/pet-chat-assistant-controller.ts)。长期结论已回填到[会话执行生命周期](../../architecture/ai/conversation-execution-lifecycle.done.md#宿主轮次默认聊天路径)、[聊天持久化](../../architecture/ai/chat-persistence-boundary.done.md#宿主轮次的-pi-历史与展示索引)与[聊天窗口设计规范](../../design/chat-window-ui-design.md#工作过程时间线)。

## 资源建议

低成本 Agent 可在冻结后的边界内实施持久模型、宿主投影、UI 和回归测试。GPT-6.3 Astra 应在实施前审阅跨 Pi history、SQLite 和 Tauri snapshot 的事件归属，并在落地前复核恢复与顺序契约。不要让廉价模型从零自行重定义执行架构。

## 依赖与边界

依赖 [0216](../done/ZP-2026-0216-chat-gap-refresh.md) 的缺口复核。该任务不做全聊天窗口视觉改版，不引入队列、打断策略、工作模式开关或共享工作区锁。事件样式沿用既有工作过程时间线的 tokens 与 disclosure，逐行终端输出仍不在本任务范围内。

## 收尾记录

- 实现：`3d9214e6`（宿主按抵达顺序记录每次尝试的工作过程）、`6f81659a`（界面把过程排在每次尝试自己的回复之前）、`51f03ea6`（移入 verifying 并回填聊天生命周期事实）。
- 复核项修正：`90052037`（别名结果冷启动配对、Pi 未确认尾部补记、迟到调用通知不改写已提交结果的步骤，附 5 个回归用例）。
- 2026-12-23 维护者确认三项修正并决定完结，文件由 `verifying/` 移入 `done/`。长期结论已在 [会话执行生命周期](../../architecture/ai/conversation-execution-lifecycle.done.md#宿主轮次默认聊天路径)、[聊天持久化](../../architecture/ai/chat-persistence-boundary.done.md#宿主轮次的-pi-历史与展示索引)与[聊天窗口设计规范](../../design/chat-window-ui-design.md#工作过程时间线)。
