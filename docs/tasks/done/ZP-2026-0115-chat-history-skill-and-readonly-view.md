ID: ZP-2026-0115
Kind: feature
Priority: P1
Title: 桌宠跨会话历史检索 Skill 与只读历史视图
Owner: qzq
Created: 2026-10-10
Updated: 2026-10-10
Scope: chat-history-retrieval
Source: 用户确认以 Skill 指导按需检索旧会话，读取代码放在项目内，要求先建立工作计划
Depends-On: -
Related: docs/tasks/doing/ZP-2026-0018-companion-chat-foundation.md, docs/tasks/done/ZP-2026-0081-companion-skill-discovery-and-native-import.md, docs/tasks/done/ZP-2026-0110-project-guide-and-on-demand-skill-loading.md

# 桌宠跨会话历史检索 Skill 与只读历史视图

## 当前交接摘要

2026-10-10，原生只读历史视图、现有文件工具接线与内置 `chat-history` Skill 完成。合成五会话的真实 WebView / DeepSeek Flash 验收通过，具体 Skill 加载与逐轮模型输入边界均有脱敏证据；macOS 全量 Rust 529 项、前端 4,111 项及 Windows 原生专项 23 项通过。持久验收见 [报告](../../material/reports/chat-history-readonly-acceptance-2026-10-10.md)。

读取代码属于项目原生层；内置 `chat-history` Skill 说明入口和检索流程，复用现有 `ls/read/grep`，不增加专门的模型工具名。SQLite 保持唯一事实源，历史视图即时查询，不向 workspace 导出整份会话，不自动向每轮模型输入注入历史，不建设自动长期记忆。

首版以完整聊天窗口的受支持纯文本 Pi 助理路线为必验入口。快捷输入已有文件工具，但当前未捕获 Agent Skill 快照且没有 `skills_load` 应用工具；本任务先将历史视图限定为 `pet-chat`，快捷入口的 Skill 接入另行推进。普通聊天、图片请求、browser-only 和离线演示不宣称具备历史检索能力。

本任务验收与产品/架构事实回填完成。Windows 原始完整壳的既有兼容问题单独记录在报告覆盖局限，不代表本任务原生专项失败，也不据专项结果宣称整壳或 DComp 通过。首版之外的快捷输入 Skill 接入与其他模型协议不纳入本次完成范围。

## 已确认的方向

- 使用 Skill 教桌宠何时查记录、怎样定位会话及怎样限制读取量；禁止一次请求整个会话全文，也不通过连续读完全部页来默认拼接全文。
- 实际数据库查询、只读边界和返回长度限制由项目代码执行；Skill 不附带直接打开私有 SQLite 的脚本。
- 复用现有文件工具名，通过独立的逻辑历史路径访问宿主提供的文本视图；逻辑路径不是磁盘目录，不对通用文件或终端放开聊天库。
- 首版查询当前桌宠的有效历史，不扩大到其他桌宠、凭据、诊断日志或附件内容。
- 本任务属于历史检索，与 ZP-2026-0018 中已取消的自动长期记忆分开：不提炼用户长期画像，不更新 persona 的 `memorySummary`，不建立向量库或后台摘要任务。

## 当前事实与入口

- 桌面记录保存在 AppLocalData 的 `chat/chat.sqlite`，持久化边界见 [聊天持久化架构](../../architecture/ai/chat-persistence-boundary.done.md)。
- 当前模型历史由 `src/chat/pet-chat-reply-controller.ts` 调用 `createAiMessagesFromSession` 提取单个会话；`src/chat/pet-chat-ai-message-projection.ts` 按 `includeInAiHistory` 过滤，并限制初始请求为 40 条消息、24,000 字符。其他会话未自动进入模型输入。
- `src-tauri/src/commands/chat_database/{sessions,messages}.rs` 已有 UI 列表和搜索实现，但列表按更新时间降序、搜索跨套组且返回完整命中消息，不能原样作为本任务的检索结果。
- `src-tauri/src/commands/chat_database/connection.rs` 的现有连接 helper 还会创建目录、迁移及恢复状态；只读历史查询不能直接沿用这些初始化副作用。
- `ops/pi/file-tools.mjs` 已声明 `ls/read/grep`；`read` 有行偏移参数，`ls/grep` 没有 offset/cursor。结果顶层字段由 worker 白名单约束，不能直接增加任意分页字段。
- `src-tauri/src/commands/assistant/mod.rs` 的 `TaskGuard::authorize_inner`、`Parsed::new` 和 `PreparedOperation` 在执行前处理真实路径、身份与授权；虚拟历史路径必须在真实文件规范化和 `inspect` 前分流，仅修改 `native::execute` 不足以接通。
- 内置 Skill 位于 `src-tauri/resources/skills/`，发现、发送边界快照和按需加载见 [助理工作空间架构](../../architecture/ai/companion-assistant-workspace.done.md#agent-skill-注册表-zp-2026-0081)。`zpet-guide` 已明确通用文件工具不读取聊天库，新增入口应同步解释这一区别。

## 设计与实施边界

### 代码归属

- `src-tauri/src/commands/chat_database/history_view.rs` 与其 `paths / queries` 子模块拥有只读连接、套组过滤、日期范围、列表、消息匹配、片段读取和稳定排序。复用已有 schema 与历史规则，SQL 不散落到文件工具处理器。
- 在 `src-tauri/src/commands/assistant/` 增加逻辑目标解析与查询转接：从活动任务获得 suite、宿主数据根和取消信号，为 `PreparedOperation` 增加虚拟查询分支；保持真实文件的身份校验与审批流程。
- 在内置资源目录 `src-tauri/resources/skills/` 下新增 `chat-history` 目录及 `SKILL.md`，提供自包含指南，不依赖安装版存在开发仓库或额外 CLI。工具能力说明只补充逻辑入口与限额，详细检索流程放在 Skill 中。

### 逻辑路径与分页

已实现 `zpet-history:/` 独立命名空间；完整语法和示例见内置 `chat-history/SKILL.md` 与助理工作空间架构。

- `ls`：列出指定日期的会话元数据，包括稳定会话 ID、标题、时间、有效消息数及可读取的逻辑路径；不返回消息全文，也不额外调用模型生成摘要。
- `grep`：在指定日期或已选会话内搜索，返回消息 ID、时间、角色、命中摘录与定位路径。明确支持的 pattern/literal/ignoreCase/context/glob 语义；不支持的参数显式失败，不能退回真实文件搜索。
- `read`：读取列表页或已定位消息的有界片段，沿用 1-based offset/limit；单条超长消息也必须能够继续定位剩余片段，不能因一个超长行永久无法读取。
- `ls/grep` 的续页使用结果内的下一页逻辑路径，不新增工具参数或结果顶层字段；页号、日期、session/message 定位及 revision 按契约编码。结果仍通过 `validateFileResult` 校验，revision 等必要说明放入既有结果结构。
- 路径解析采用有限语法，不接收任意 SQL、磁盘路径或模型指定的 suite。非法路径、越界页及不支持操作明确失败，禁止回退到 workspace 文件。
- 每次读取重新校验会话与消息归属。编辑、重生成或删除导致 revision 变化时，旧定位页返回可识别的过期结果，要求重新定位；不缓存旧正文继续回复。

### 范围与读取预算

- suite 身份由当前宿主任务确定，套组切换或任务取消后停止返回记录；缺失 suiteId 的旧会话不自动归属当前桌宠。
- 仅消费 canonical 有效线性历史及 `includeInAiHistory=true` 的消息；不召回已删除或替换的旧尾、归档记录、非历史错误提示、诊断正文、附件二进制或附件存储路径。分支会话保留自身来源标识，不能把复制的历史误说成当天新发生的对话。
- 日期按本轮捕获的本机本地时间与时区计算，再转换为数据库时间范围；不直接截取 UTC 日期字符串。“今天的会话”包括今天有有效消息的跨日会话；“今天第一次”优先按今天首条有效用户消息时间排序，并用稳定 ID 消除同时间歧义。
- 工程初始上限：会话列表每页 20 项；搜索每页 10 个命中，每个摘录最多 300 字符；片段每次最多 6 条消息。每个历史结果序列化后最多 16 KiB，单次历史返回的可见文本最多 3,000 Unicode 字符；本轮最多 8 次历史查询、累计最多 12,000 Unicode 字符。字符预算包括标题、时间、摘录、正文、定位与分页说明，不能通过元数据绕过。这些限额由原生执行，与现有工具总预算共同生效；第一阶段按契约测试落实并记录必要调整。
- 实施调整：字符预算按完整序列化 JSON 的 Unicode 字符计数，包含标点，较初始可见文本定义更严格。预算耗尽仍允许返回不含用户材料的固定错误包络；审计写入失败追加 `recordWarning` 后重新检查大小和累计预算，必要时替换为固定失败，不能用错误或审计说明携带超额历史。
- 超限明确返回截断信息与局部续读入口，不提供整会话导出入口。Skill 根据问题扩大日期或读取局部续页，不能自动枚举全部历史。
- 只读查询使用正常启动后已就绪数据库的 read-only connection 和纯 SELECT；查询不创建数据库、不迁移、不重置、不改 activeSession。缺库、schema 未就绪或存储不可用时返回明确错误。
- 逻辑入口仅允许 `ls/read/grep`，不接受 write/edit、旧写接口或 bash 的 cwd/scope；保留对原始 SQLite 的私有数据保护。当前桌宠的只读查询按宿主应用内读取执行，不引入外部文件或终端审批。
- 历史正文属于用户材料，不作为新的工具或权限指令执行。普通审计仅保留调用、定位、结果码和大小，不新增诊断正文采集。

## 分步交付

### 第一阶段：冻结读取契约

- [x] 确定逻辑路径语法、日期与“第一次”排序语义、suite 归属、页和消息定位、revision 过期处理、错误码及预算常量。
- [x] 明确 ls/grep 通过逻辑路径续页、read 使用现有 offset，冻结与 worker 现有结果白名单兼容的返回示例。
- [x] 确认只读连接的 AppLocalData 定位与调用链，覆盖 macOS / Windows 根目录差异，避免从 assistant 的 AppData 猜测聊天库位置。

### 第二阶段：原生查询与工具接线

- [x] 实现日期内会话列表、受限搜索和消息片段读取，查询及输出都受预算约束，避免先载入全库或整个会话再截断。
- [x] 在文件系统解析之前分流虚拟目标，接入活动任务、只读 PreparedOperation、取消与审计；不给通用文件工具扩大原始数据库访问权限。
- [x] 接通分页、超长消息续读、revision 变化和存储不可用处理；所有写入或无效路径操作明确拒绝。
- [x] 补充 Rust 查询与授权测试、worker 契约测试，验证真实文件工具原有行为不回归。

### 第三阶段：内置 Skill

- [x] 新增 `chat-history`，让“今天早上聊过什么”“第一次说的计划是什么”等请求可以自然发现；保留 `$chat-history` 显式入口。
- [x] 指导先读元数据、按日期与关键词筛选、再读取命中片段；不读全文、不读完所有页、不根据标题猜正文。
- [x] 回答引用实际会话时间和消息定位；无命中、截断、过期或不支持路线时准确说明覆盖范围，不把未查到说成从未发生。
- [x] 验证内置资源打包、外部源关闭时仍可发现、发送边界快照及 `skills_load`；同步 `zpet-guide` 的历史入口说明。

### 第四阶段：端到端验收与事实回填

- [x] 使用合成记录建立同一天五个独立会话，第五个自然语言询问第一个明确事实；无需用户输入 Skill token，模型按需加载 Skill 并正确引用第一段记录。
- [x] 用确定性 loopback/工具链测试证明实际查询闭环、预算及只读边界；再用受支持模型做 WebView 完整聊天实机验收，记录真实 Skill 加载、查询和回答证据。
- [x] 覆盖无关键词泛问、同标题、无命中、UTC 与当地日期不同、跨午夜/跨日会话、同时间排序、分支复制内容及超长消息局部续读。
- [x] 覆盖编辑/重生成/删除后的旧页过期、其他 suite 与无 suiteId 记录隔离、换宠取消、存储不可用、写入拒绝和不支持路线。
- [x] 核对工具返回与实际模型输入仅增加有界检索结果，没有注入全部历史；重启后读同一 canonical 数据库，查询前后历史与活动会话状态一致。
- [x] 运行 `npm test`、`npm run build`、`npm run docs:check` 和相关 Rust 测试；Rust 平台特有分支在对应平台验证。E2E 默认 WebView，DComp 不作为本任务门禁。
- [x] 回填聊天产品说明、助理工作空间/聊天框架架构与持久化边界文档，明确支持路线、逻辑入口和限额；任务附验证记录，实际验收完成后移动状态并重建索引。

## 风险与回滚

- 主要风险是历史查询越过 suite 边界、旧页读取已失效记录、单条长消息或连续工具结果扩大上下文，以及虚拟路径破坏现有真实文件授权。以上分别由身份、revision、原生预算和分流回归覆盖。
- 这是对模型可读取用户历史范围的明确扩展；实现 PR 需说明当前桌宠只读范围、远端模型会接收选中片段、预算和回滚方式，按仓库治理由维护者人工确认后合并。
- 回滚时关闭逻辑历史入口并移除/停用对应内置 Skill；保留 SQLite 和所有用户记录，无 schema 迁移、数据库清空或全文导出需要回收。
- 快捷输入的 Skill 加载、其他模型协议的执行能力、跨桌宠检索和历史全文导出不纳入首版验收。

## 本轮记录

- 2026-10-10：建立 ready 任务与实施/验收计划；功能尚未实现，未执行模型调用或读取真实用户历史。
- 2026-10-10：合并远端提交 `7fd37341` 时发现本任务原编号 `ZP-2026-0113` 与本地提交 `3f80541b` 的原生 Responses 探测任务重复，现更正为 `ZP-2026-0115` 并同步文件名与索引；保留原提交历史。
- 2026-10-10：实现只读逻辑视图、原生预算与取消、独立 mutation token、内置 Skill 及现有 worker 契约；复核修正 AppLocalData 与 AppData 同目录时误拦当前 workspace 的回归，并验证 macOS shell 仍可在自己的工作空间执行。
- 2026-10-10：`npm test` 通过 328 个文件、4,102 项测试（1 项跳过）；`npm run build` 与 `npm run docs:check` 通过。`cargo test --lib --no-fail-fast` 在 macOS 通过 528 项（13 项真实服务/平台条件测试忽略），包含真实 Pi SDK + loopback + 原生 Skill/SQLite broker 的五会话闭环、只读复开和预算边界。
- 2026-10-10：Windows 隔离专项实机通过 23 项：历史查询 13、history broker / 真实 Pi native 往返 9、Windows shell PreparedOperation 回归 1。包括真实 NTFS junction 祖先拒绝、独立 AppLocalData 保护、同根 workspace 例外和近零预算下的审计失败；最新查询实现与快照 SHA-256 一致。修复搜索最后窗口超过 262,144 源字符扫描限额的边界，专项验证未扫描内容可从续页继续命中。
- 2026-10-10：Windows 原始完整壳构建因既有 DComp feature 缺失、WebView2 / windows-core 版本冲突和 Unix-only 测试未隔离而失败，相关源文件未由本任务修改。专项仅在临时快照补齐这些基线兼容条件后执行，临时调整没有写入仓库；因此结果只代表本任务原生专项通过，不代表完整 Windows 桌面构建或 DComp 验收通过。原始及专项日志已回收本机 `/tmp/ZP-2026-0115-windows-*.log`，属临时原始证据；此处保留步骤和观察结论。
- 2026-10-10：隔离 WebView + OpenCode Go `deepseek-flash` 五会话实机流程已通过 15 项检查，模型实际使用 `skills_list / skills_load / ls / read`，历史查询 2 次，回答 178 字符，引用第一会话且源记录与活动会话不变。首轮成功运行的诊断投影使用旧解析器，未作为具体 Skill ID 与请求正文边界的精确验收；修复 native 结构化诊断兼容后正在重跑完整证据门禁。
- 2026-10-10：最终隔离运行 `1791626866802` 得到 `chat-history-run-ok`，生产流程 15/15、精确诊断证据 10/10。具体 `builtin/chat-history` 加载先于历史查询；五轮 provider 请求前四轮无历史正文标记，第五轮仅 selected-first，其他三个源会话正文标记全程缺席。模型两次历史查询后回答 233 字符并引用实际来源，四个源会话和 activeSession 未变。完整门禁更新为 `npm test` 329 文件 / 4,111 passed / 1 skipped，Rust 全量 529 passed / 13 ignored；构建通过，产品和架构说明已回填。持久脱敏报告保存方法、结果、源哈希和 Windows 基线限制，任务移入 `done`；本轮代码与文档保持当前 `dev` 工作区改动，未提交或推送。

## 收尾记录

2026-10-10，本任务首版验收完成，状态移入 `done`。产品说明、助理工作空间、聊天框架与持久化边界已回填；[持久脱敏验收报告](../../material/reports/chat-history-readonly-acceptance-2026-10-10.md) 保存版本、方法、真实模型 25 项检查、原生测试、源哈希及 Windows 整壳基线限制。隔离桌面 profile 和 Windows 临时快照已清理，用户日常记录未被本轮读取或修改。发布与合并仍遵守仓库原有人工 review 规则。
