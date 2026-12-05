# Pi 会话历史与中断恢复验收

2026-12-05 在 macOS arm64 上运行 Pi SDK 1.5.2 与随包 worker。测试在临时目录建立真实的 `chat.sqlite`、`hosted-turns.sqlite` 与 Pi JSONL，模型由本机回环服务器合成，工具经原生 broker 执行；不需要用户配置、凭据或网络。 [轮次服务测试](../../../src-tauri/src/commands/chat_turns/tests.rs) · [轮次存储测试](../../../src-tauri/src/commands/chat_turns/store.rs) · [审批撤销测试](../../../src-tauri/src/commands/assistant/hosted.rs)

```sh
npm run build:pi
cargo test --locked --lib commands::chat_turns::
cargo test --locked --lib commands::assistant::hosted
```

## 存储归属

| 事实 | 唯一写入方 | 位置 | 重建来源 |
| --- | --- | --- | --- |
| 送给模型的有效历史与当前分支 | `session-worker.mjs` 内的 Pi `SessionManager` | `data/conversations/pi-sessions/<时间>_<piSessionId>.jsonl`，append-only | 不可重建，是事实源 |
| 受理、提交去重、原用户消息、尝试、重试与编辑引用、Pi 游标 | 宿主 `TurnStore` | `hosted-turns.sqlite` | 不可重建，是事实源 |
| 已收到的部分正文、占位与终态 | 宿主投影器 | `chat.sqlite` 用户行、助手行、附件行 | 可由上两行重建，已流式但未提交的正文除外 |
| 工具副作用与审批 | 原生 broker | suite 私有 `state.json` | 不可重建，是事实源 |

稳定关联：Pi 的尝试标记条目 `customType: zpet-attempt` 记录 `attemptId`、`submissionId`、`messageId`、`retryOf`；`turn_attempts` 以 `pi_branch_from`（起点）、`pi_marker`、`pi_leaf`（恢复游标）和 `turn_sessions.pi_session_file` 指回文件内的条目；工具审计经尝试上的 `task_id` 关联到 broker 任务。写入顺序为：受理事务 → 投影用户消息与空 `streaming` 占位 → worker 从边界分支并写入标记 → 逐条提交并上报游标 → 正文合并落盘 → 宿主只读核对 Pi 段末是完整助手消息 → 投影终态 → 尝试终态。投影先于尝试终态，崩溃在两者之间只会留下待补投影，不会留下已成功却仍显示流式的记录。

## 崩溃点对照表

“丢失宿主”指流、worker 与原生任务同时消失且尝试未被结算，等价于进程在该点退出；随后以新的 `TurnHost` 打开同一目录。

| 注入位置 | Pi 文件与记录 | 冷启动后的尝试 | 展示索引 | 重连后模型请求 | 证据 |
| --- | --- | --- | --- | --- | --- |
| 受理后未派发 | 无该尝试的标记 | `interrupted / host-exited` | 用户行 + 空的 `interrupted` 助手行 | 无 | 单测 `unsent` |
| 工具启动前（模型已请求工具，审批未决） | 标记、用户、助手工具调用，无结果 | `interrupted / result-unconfirmed` | `interrupted`，`interruptionReason: unknown`，`errorCode: result-unconfirmed` | 无；旧审批无法再被批准，工具未执行 | 集成第三轮、broker 重载测试、单测 `unconfirmed` |
| 工具生效后无确定回执 | 与上一行相同的文件状态 | `interrupted / result-unconfirmed` | 同上 | 无；副作用保持未知，不自动重做 | 单测 `unconfirmed`（等价文件状态） |
| 工具结果已提交、回复未完成 | 标记、用户、工具调用、工具结果 | `interrupted / host-exited`，无未知结果 | 空的 `interrupted` 助手行 | 无；工具不重放 | 集成第二轮、单测 `resolved` |
| 正文部分已存 | 同上，助手正文只有已流式的增量 | `interrupted / host-exited` | 保留已保存正文 | 无；重试的输入不含该半稿 | 集成第二轮、单测 `partial` |
| Pi 已提交但产品未记终态 | 段末为完整助手消息 | `succeeded / recovered-committed` | 由 Pi 文本补成 `completed` | 无，只补投影 | 集成第四轮、单测 `committed` |
| 标记指向别的提交 | 文件内有完整回复，但标记不是本尝试的 | `interrupted / host-exited` | 空的 `interrupted` 助手行 | 无 | 单测 `foreign` |
| worker 报告完成但文件不含该回复 | 段末不是已提交的完整助手消息 | `failed / session-unverified`（在线路径） | `failed` | — | 投影测试 |
| 展示索引写入失败 | 尝试正常结算 | 原终态，`projectionPending: true` | 下次启动或读取该会话时补齐 | 无 | 投影重建测试 |

“工具生效后无确定回执”没有做端到端注入：原生工具执行与 Pi 提交之间的窗口在进程内无法可靠截断，因此以等价的文件状态验证。此时宿主无法区分“工具从未启动”与“已生效但没有回执”，一律保留不确定性；broker 的 `state.json` 操作记录仍可供人工判断工具是否真的执行。

## 冷启动后的模型输入

集成测试让同一对话经历三次丢失宿主，共发出 8 次模型请求。第四次发送时模型收到的输入（去掉每轮固定的 system 提示）逐项为：

```text
user      First
assistant First reply
user      Second
assistant Second reply
user      Third
assistant Third reply
user      Fourth
```

每个已完成轮次恰好出现一次；两次被中断的尝试、它们之后的重试之前的工具交换，以及已流式但未提交的半稿都不在其中。第二轮的重试在第一次重启后发出，输入是 `assistant First reply` 与 `user Second`，不含 `function_call`、`function_call_output` 或工具读到的文件内容。整份会话只有一个 Pi 文件，8 个尝试里 2 个被中断的段不在叶子到根的路径上，其余全部在路径上。

## 工具次数

全部尝试合计只执行了 1 次工具：第二轮首次尝试中经批准的 `read`。它的重试、第三轮的重试、第四与第五轮都是 0 次；第三轮首次尝试的 `read` 从未执行，文件内容全程未变。broker 重载测试另证明：进程退出时留在磁盘上的待决审批，在新的进程加载后被标为 `interrupted` 且审批为空，用原审批 ID 解析会被拒绝。

## 可从 Pi 重建的索引清单

| 展示行 | 重建来源 | 说明 |
| --- | --- | --- |
| 用户行身份与时间 | `turn_user_messages` | 幂等追加，重试与编辑沿用各自的消息行 |
| 用户行正文 | `turn_user_messages.body` | 纯附件消息显示附件名 |
| 附件行 | `turn_user_messages.attachments_json` | 受理时校验引用必须指向本会话自己的附件文件 |
| 已完成助手行正文 | Pi 段末完整助手消息 | 与在线写入使用同一取文函数，在线与重建结果一致 |
| 未完成助手行正文 | 仅 `chat.sqlite` | Pi 没有半稿；行丢失后无法恢复，显示为空 |
| 状态、中断原因与错误码 | 尝试状态与 detail | `result-unconfirmed` 写入 `errorCode` |

重建在单个事务内整会话替换，再读回逐行比较；不一致时保留待补标记。测试覆盖把已完成回复改成 `streaming`、把失败正文改写以及整会话删行三种损坏：已完成回复回到 Pi 文本，已保存的失败正文原样保留，附件行随用户行恢复。只读历史工具按套组过滤后只看到本套组已完成且计入历史的行，跨套组读取被拒绝。

## 脱敏回执

每次冷启动把 `RecoveryReceipt` 写入本机诊断的 `chat-turn-recovery` 类别，只含计数：`settled`、`committed`（已确认完成）、`interrupted`（中断）、`resultUnconfirmed`（结果未知）。集成测试的三次重启分别为 `1/0/1/0`、`1/0/0/1`、`1/1/0/0`；单测的六种状态合计 `6/1/4/1`。展示索引写失败记入 `chat-turn-projection`，路径由诊断 sink 统一脱敏。

## 自动化证据与门禁

- `cargo test --lib`：865 通过、0 失败、20 忽略，其中轮次服务 18 项（存储 9、宿主 9）与 broker 审批 3 项。
- `npm test`：439 个文件、6336 项通过、2 项跳过；含随包 `session-worker` 的三进程续聊测试（工具结果落盘后 `SIGKILL`，再从原边界重试，模型输入不含中断段）。
- `npm run build`、`npm run docs:check` 通过。

## 分发面与安全公告

会话 worker 经只再导出两个内部模块的窄入口打包，新增 7 个随包第三方包：`@earendil-works/pi-coding-agent`、`cross-spawn`、`isexe`、`path-key`、`shebang-command`、`shebang-regex`、`which`。运行时清单从 37 增至 44 个包；`session-worker.mjs` 为 4,095,362 字节，主 `worker.mjs` 为 4,020,238 字节，两者各自独立打包。

`cross-spawn` 7.0.0–7.0.6 有命令注入公告，其代码随 bundle 分发；z-pet 不调用该路径，未执行 `npm audit fix`。`minimatch` 的高危公告只存在于包根入口路径，不进入分发物。既有 `ws` 公告未变。依赖 SDK 内部模块路径不是上游支持接口：版本精确锁定，清单记录逐文件哈希，分发测试守护入口范围。 [第三方清单](../../../ops/pi/third-party/README.md)

## 限制与未覆盖

- Pi 追加不 `fsync`，崩溃模型是“写入返回后进程丢失”，不含掉电耐久性。
- 流式正文最多每 300 毫秒落盘一次，丢失宿主时最后的增量可能未保存。
- 会话文件丢失或缺少边界条目的对话以 `session-boundary-missing` 失败关闭，目前没有重置入口。
- .4 之前的宿主对话保留展示行，Pi 历史从下一条消息开始；这些对话此前也没有跨轮历史。
- Pi 工具调用 ID 与 broker 操作记录未跨存储对齐，审计经尝试与 `task_id` 关联。
- `chat_turn_submit` 的真实命令路径依赖 `AppHandle`，测试以相同步骤驱动各环节；窗口端到端接线与 Windows 实机随 .5 与 .7 验收。
