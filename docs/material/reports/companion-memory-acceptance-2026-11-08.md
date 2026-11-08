# 私人长期记忆 MVP 验收（2026-11-08）

关联：[ZP-2026-0130](../../tasks/done/ZP-2026-0130-companion-memory-markdown-context.md)。本报告只使用隔离配置和合成事实，未迁移真实在用数据，未修改正式发行设置。生产实现与 Windows 原生验收基线为 `a442e9b9`；后续 `175a3a3f`/`c70eae40` 只补验收入口、组合预算测试和临时目录真实路径处理，UI 复核与最终文档同属最终分支 `codex/companion-memory-complete`。

## 方法与证据边界

原生验收使用 debug、WebView、独立 identifier/HOME/AppData，最小生产 IPC 权限；在真实 `pet-console`、`pet-chat` 窗口调用宿主服务。原生文件、审计版本/计数、消息终态、冷进程和备份恢复的读回共同判定成功，不以模型的“已记住”话术代替落盘。

真实模型采样关闭 debug 聊天正文诊断；普通审计仅含操作、revision、计数和结果。凭据仅从验收机既有安全存储临时取用，不进入报告或 Git。模型效果仅代表本次单模型合成样本，不推论所有模型都能可靠提炼偏好。memory 模式直接验证对话，不执行无关的固定 16-token 连接 probe；既有基线 probe 行为未改变。

原始 JSON 与日志留在被忽略的本机 `local/e2e/`，供本次 PR 复核，合入后可清理。本报告持久保留脱敏方法、版本、检查结果和已知限制；临时截图及原始输出不保证长期可用。

## 工程与确定性边界

- `npm test`：407 个文件通过，5,789 项通过、2 项跳过。
- `npm run build`：类型检查与构建通过，只有既有 chunk 大小提示。
- `npm run docs:check`、`git diff --check` 通过。
- macOS 本机定向原生测试：memory/backup 28/28、app-tools 45/45、preferences 49/49 通过。
- 宿主测试覆盖 Unicode/4,000 code points、换行、空状态、secret/超限拒绝、单调版本/CAS/ABA、一次撤销、每个写入提交阶段的恢复、旧摘要迁移与清理重试、缺失旧值的持久 tombstone、suite 归属及固定目录 IO。
- 恢复测试覆盖无效归属与 hash/编码/容量、正文已写但套组未发布、已发布后 finalize 失败、启动对账、后续用户修改不可回收、损坏/不可读 journal 明确报错、未发布不能报告成功。
- 工具测试覆盖 read/add/patch/remove、只读可读不可写、唯一匹配、取消/切宠/删除、调用预算、正文不入普通审计；持久写入后迟到的取消仍记实际成功审计，对模型返回取消。
- 前端测试覆盖发送边界新快照/错误阻止发送、旧摘要不注入、内部与故事请求不读取私人记忆、必要块预算、UI 串行自动保存/IME/冲突/失败草稿/撤销/切宠迟到结果、模板与复制/分享边界。

首轮 PR CI（run 188）在 Linux/root 下发现 5 个测试的环境假设错误：两项真实 chmod 故障注入在 root 下仍可访问，两项桌面 launch dry-run 未断言不支持平台，资源路径测试把 Linux 归为 macOS。后续只修测试：原始 fs 能力探测证实权限拒绝有效才运行两项真实用例（无效明确 skip，原 effective=true 断言保留），Linux 启动验证明确拒绝，资源路径仅 macOS 按 bundle 解析，并补验收入口在不支持宿主上先拒绝而不读取凭据。没有扩大 Linux 产品支持或修改 CI/权限配置。macOS 本机仍执行两项真实 chmod 检查，新增 unsupported-host 用例在受支持桌面上明确跳过。

## UI 验收

2026-11-08 以当前控制台 AI 设置页为真实参考，检查生产属性页渲染器：`?view=console-smoke&scenario=ai-list&section=traits&memory=fixture`。该 fixture 只为浏览器视觉检查注入独立内存客户端，普通 browser-only 仍明确不可使用宿主记忆；原生闭环另行验证。

| 视口（CSS px） | DPR | document client/scroll | main client/scroll | 结果 |
| --- | --- | --- | --- | --- |
| 1100×760 | 1 | 1100/1100 | 880/880 | 无横向溢出 |
| 820×620 | 1 | 820/820 | 706/706 | 无横向溢出 |
| 560×420 | 1 | 560/560 | 513/513 | 无横向溢出 |

原「记忆 / 偏好」行保留；正文、轻量容量反馈、清空/撤销和底部私人数据说明均可用。验证 Markdown/emoji 输入、保存→清空→撤销、Cmd/Ctrl+Enter 收起与焦点回读值按钮；消费撤销槽后禁用撤销，无用的冲突按钮正确隐藏。加载、失败和冲突草稿由确定性控制器测试补充。普通 QA 截图仅为当时本机临时产物，不入 Git。

## Windows x64 原生闭环

基线 `a442e9b9`，Windows `10.0.26300.0` x64，通过 `ops/run-companion-memory-storage-e2e.mjs`，provider 请求数为 0。使用当前已登录用户的临时交互任务启动 WebView；任务结束后删除任务并恢复验收机仓库。

- `memory-storage-save`：通过真实 console IPC 保存合成正文并读回。
- `memory-storage-reopen`：关闭进程后重开，正文仍在；随后非空与明确空状态各完成 export→parse→stage→preferences CAS→新 suiteId 读回。
- 恢复产生 revision 1、无撤销前像，普通包不含旧摘要；未修改公开配置、只有记忆的默认宠也被备份保留。
- 源 `MEMORY.md` 读盘、日常生产/开发 profile 未修改检查通过。
- 13 项 observer、8 项结果载体、2 项全局检查，共 23/23 通过；同一 SHA 原生 memory/backup 26/26、preferences 36/36 通过。
- 验收 binary SHA-256：`bb5959e54dc7c3044efc78bd111e10f6c44b4ff17fcf452434b9c95a1bcd7ae3`。报告保存在本机 `local/e2e/companion-memory-windows-2026-11-08.json`；临时交互任务、脚本、精确隔离 profile 已清理，验收机回到 `dev` 且工作树干净。

首次从 SSH 非交互子进程启动 WebView2 得到 `0x80070578`（无效窗口句柄），发生在观察器运行前，不计作功能结果；改为登录会话内的临时交互任务后完整通过。该失败没有调用 provider 或处理真实用户数据。

## macOS Apple Silicon 与真实模型

macOS 27.2（26B123）、Apple Silicon，`c70eae40` 的无 provider WebView 存储闭环 23/23 通过，过程与 Windows 相同：保存→冷进程→读回→现行/明确空备份恢复。生产 profile 未变，验收 binary SHA-256 为 `98fc4cd10abb14050a55c9d7e6d8d8e0ff0161b3265d35c838c37a300aaf902f`。脱敏报告在本机 `local/e2e/companion-memory/mac1-storage-c70.json`。

真实模型使用既有个人 ICU 路线、`gpt-5.6-sol`、OpenAI Chat Completions、Pi backend；endpoint 与模型均为显式验收参数，不进入共享默认值。`597c7879` 的 7 轮聊天、2 次自动标题请求均有唯一 completed 终态，7 轮相关记忆断言全部通过，最终修订 5、109 code points、2 个会话。合成事实依次覆盖明确记住、自然偏好、更正、遗忘、新会话只读注入、图片轮写记忆和历史证据只读查证，遗忘事实未复活。

原完整 runner 的 outcome 仍为 fail：23 项 memory/turn 断言全部通过，其完整 32 项 observer 检查中 31 项通过，唯一失败是 memory observer 额外等待自动标题 UI 状态超时。标题请求虽 completed，快速后续消息改变 historyRevision/updatedAt，既有 `pet-chat-title-task` 过期结果保护丢弃回写。此问题不属于 memory 验收，不声称标题 UI 成功。`eb07e202` 移除该无关等待，保留原失败报告，仅在同一隔离 HOME 继续 cold-reopen/quick-input/backup 尾段，不重复 7 轮真实调用。原报告在本机 `local/e2e/companion-memory/mac1-seven-chat-597.json`，binary SHA-256 为 `19bc0276e2670d02a8d2338e10bbf16356cae7174d49df4c4dd3bb119e9d3966`。

`eb07e202` 在同一 HOME 的尾段 27 项 observer、20 项编排检查全部通过：冷启动保留已更正/图片事实且排除已遗忘/旧事实；真实 `pet-quick-input` 能读到最新事实，明确说明不能保存新长期事实，revision 仍为 5、正文不变，原生 task 没有 memory 工具操作；随后现行与明确空状态的备份恢复均通过。最终低敏数据库恰有 **8 次 chat + 2 次 title，0 probe**，全部 Pi、每个请求唯一 completed 终态；没有自动重试或跨后端重放。生产 profile 未变，凭据扫描完整且正文/报告零命中。最终实际读盘为 109 code points，备份还原源内容后 revision 8，SHA-256 `30e2cee27bc0578ec4803cc5c947cf35bec4b1f27b57c39bbe283cea8a6db787`；更正/图片事实存在，旧值/已遗忘/快捷输入新托付均不存在。所有临时 key、隔离 profile 已删除，验收机恢复 `dev` 且工作树干净，无遗留应用或 runner。

尾段报告在本机 `local/e2e/companion-memory/mac1-reopen-quick-backup-eb07.json`；binary SHA-256 为 `97f1c3dcf33d87453bc7f6d2be9b95fe9ebda3439866ed4a095369dc227c3b35`。验收结论为本任务 memory 范围通过；原整轮标题 UI 等待失败报告继续保留，不能将两段组合描述为原 runner 从头到尾全绿。可重放完整样本：准备只含本人有效 key 的 0600 文件，以隔离 CI debug 构建执行 `node ops/run-pi-live-webview-e2e.mjs --exe <isolated-debug-executable> --memory --base-url <explicit-https-base> --model <vision-and-tools-model> --key-file <0600-file>`；无工具/版本/副作用断言仍由生产服务与原生审计判定。

首次运行遇到验收 main 窗口缺少现有 AI 设置加载所需的 `store:reload`，以及 macOS 临时 HOME 的 `/var`→`/private/var` 别名被严格文件 IO 拒绝；均在真实模型请求前终止（0 请求），修复仅限验收 capability overlay 与验收目录 canonicalization，未放宽生产存储保护。另一次凭据文件定位失败也未发出请求。随后旧保存凭据出现 HTTP 401：仅 1 个 chat 请求、唯一 failed 终态、无 first-output/标题；没有自动重试或跨后端重放。个人凭据库现有 Go 种子随后返回 HTTP 403，同样 1 个 chat/唯一 failed/无输出；两次合计 2 个失败 chat、0 成功、0 标题。随后明确切换到已有个人 ICU 路线的新鲜隔离采样，不自动重放失败请求，失败报告保留在本机 `local/e2e/companion-memory/mac1-attempts/`。

## 风险与合入边界

MEMORY.md、一次撤销前像、迁移备份与应用备份正文均是私人明文；应用备份只有显式选择的凭据 payload 加密。遗忘只删除现行常驻记忆，不清除聊天、当前回合、撤销副本或既有备份。快捷输入只读已有记忆，不提供 memory 写工具。

旧摘要先验证 canonical preferences 备份、再单向迁移与退役；旧客户端不能读取新记忆或新备份。回退前必须保全私有 context 与验证过的备份，不能把新正文截断回灌旧摘要。PR 涉及最小 IPC 权限、工具契约与数据迁移，按仓库规则由维护者人工审阅后合入；本次不自动合并或发布。
