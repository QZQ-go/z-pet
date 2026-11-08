# Agent 自维护记忆调查：OpenClaw、Hermes、OpenBitFun 与 z-pet

- 调查日期：2026-10-18（Asia/Shanghai）。
- 问题：桌宠是否只能读取用户手工编辑的记忆；三个参考项目如何由 Agent 维护记忆；哪些机制适合以桌宠为主的轻量应用。
- 状态：2026-10-18 固定版本源码调查与建议，保留当时的实现观察；当前开发范围与代码复核以 [ZP-2026-0130](../../tasks/doing/ZP-2026-0130-companion-memory-markdown-context.md) 为准。2026-11-02 任务按用户要求进入 ready，范围为前台长期记忆闭环，不含人格全文合并，尚未实施，也不恢复后台自动记忆规划。
- 方法：官方仓库固定提交的文档和源码静态核对，加 z-pet 当前代码/历史核对。没有启动三个上游应用或运行真实模型，不能据此保证记忆捕获率、成本、交互表现或每次调用成功。

## 1. 调查结论

用户对当前产品缺口的判断成立：**z-pet 能读取手写记忆、按需查询旧聊天，却没有让 Agent 把新事实、纠正或遗忘写回长期记忆的受支持入口。** 不是模型不愿意记，而是应用没有交付这项能力。

三个参考项目都有 Agent 参与维护的机制，但不是同一套设计：

| 项目/层次 | 谁维护、如何维护 | 长期事实如何读回 | 对 z-pet 的价值 |
| --- | --- | --- | --- |
| OpenClaw 基础文件层 | Agent 用文件工具更新用户资料、精炼记忆及日记；接近压缩时可做受限记忆落盘 | 小体积用户资料/精炼记忆进入上下文，细节另查 | 借鉴记忆闭环和写前检查；不照搬完整系统 |
| Hermes 内置记忆 | 主对话 Agent 调有界 `memory` 工具新增、局部更新、删除 | 两份限容量文本进入 system prompt；普通回合使用快照，压缩边界刷新 | **最适合作为轻量实现机制的参考** |
| OpenBitFun 助理本地资料 | 助理按提示词持续更新自己的 `USER.md` 等文件，使用普通文件工具 | 构造 Claw persona prompt 时直接读入文件 | **最适合作为陪伴体验和每助理隔离的参考** |
| OpenBitFun 全局工作记忆 | 后台第一阶段提取、第二阶段 Agent 整理；用户明确更新先写 ad-hoc note | 注入摘要、按需搜索索引及会话证据 | 对本需求过重，不建议移植 |

建议组合：**学 Hermes 的受限记忆工具，学 OpenBitFun 助理的边聊边维护，保留 z-pet 的每桌宠隔离与描述性数据边界。** 不需要新增向量库、知识图谱、记忆数据库或后台多阶段 Agent。已有聊天 SQLite 继续负责原来的历史能力，不必为了记忆改造它。

## 2. 版本与证据边界

| 对象 | 本次固定基线 | 说明 |
| --- | --- | --- |
| z-pet | `d31cf0795cc8b24e53cb01a96345c77970e72a2f` | 本次开始时 HEAD；工作区已有其他供应商目录调查的文档修改，本调查保留其内容 |
| OpenClaw | `e1e4a0dffa2bdb930f8fa2ea65e425ba0fd9c354` | 官方 main，2026-10-18 22:56:03 +08:00；不是声称已发行版本 |
| Hermes | `9e01b44dd23978f9ff40b7837467f3a9f1582130` | 官方 HEAD，2026-10-18 18:40:56 +08:00；不是声称已发行版本 |
| OpenBitFun | `18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a` | 官方 HEAD，2026-10-18 18:25:23 +08:00 |

OpenBitFun 当日 `releases/latest` 返回 v1.0.6（2026-10-15 19:22:37 +08:00，tag 对应 `6025842531d6240afdf97b2a53728be048293968`）。逐字节比对后，当前 `memories/read_path.rs`、`workspace.rs`、`service.rs`、`phase2_agent.rs`、`startup.rs` 五份文件与该发行版相同；该核对不扩张为整个仓库或全部助理文件都无变化。

下文链接均为固定提交的一手证据。临时下载副本不作为永久证据，长期复查应使用固定源码链接。

## 3. z-pet 现状与缺口

### 3.1 有长期字段，没有 Agent 维护接口

`PetAiPersona.memorySummary` 是可选字符串。保存时空白折叠，最多 600 个 JavaScript UTF-16 code units；不能把该限制等同于 600 tokens，也不总是 600 个 Unicode 字符。它随套组 persona 存入 `state/preferences.json`，不是独立记忆条目库。已有 preferences 层提供 revision、锁、备份副本与原子写入。

实际写入来自控制台“记忆 / 偏好”文本框，经 `setActiveSuitePersona` 保存。聊天创建 responder 时复制 persona，并将该字段放进 `Non-sensitive Memory Summary`。JS worker 与 Rust 应用工具 allowlist 都没有记忆工具；未知工具被拒绝。通用文件工具不能直接修改 App 私有 preferences。往助理 workspace 写普通笔记也没有自动注入、固定召回约定，不能视为产品已支持长期记忆。

本地定位：

- [字段、清洗与注入](../../../src/ai/pet-ai-persona.ts)：L27、L31、L122、L213、L240。
- [用户编辑表面](../../../src/console/persona.ts)：L308；[编辑事件](../../../src/console/traits-panel.ts)：L274、L293。
- [受控保存操作](../../../src/state/pet-preferences-service-operations.ts)：L821；[preferences 存储](../../../src-tauri/src/commands/preferences/store.rs)：L20、L540。
- [发送时的 persona 快照](../../../src/chat/pet-chat-ai-responder.ts)：L98、L199。
- [worker 应用工具表](../../../ops/pi/app-tools.mjs)：L5；[Rust broker 工具表与拒绝逻辑](../../../src-tauri/src/commands/assistant/app_tools.rs)：L20、L151；[App 私有数据边界](../../../src-tauri/src/commands/assistant/mod.rs)：L318。

### 3.2 临时上下文摘要与旧聊天检索不是长期记忆写入

- 请求上下文使用 40 条 / 24,000 字符预算，临时摘要最多 1,200 字符。摘要是旧消息的归一化与截断摘录，不是 LLM 长期提炼，不写回 `memorySummary`。[消息投影实现](../../../src/chat/pet-chat-ai-message-projection.ts)：L11、L215。
- `zpet-history:/` 已有同桌宠、只读的 `ls/read/grep`，复用 `chat/chat.sqlite`；每轮最多 8 次 / 12,000 Unicode 字符，单次结果最多 3,000 字符。它提供回查证据，不自动生成长期偏好。[历史视图](../../../src-tauri/src/commands/chat_database/history_view.rs)：L1；[当前持久化边界](../../architecture/ai/chat-persistence-boundary.done.md)。
- Pi 每轮新建 Agent，仍消费应用传入的 system messages；采用 Pi SDK 不等于继承其完整产品的记忆能力。[Pi 初始化](../../../ops/pi/agent.mjs)：L182。

### 3.3 2026-10-08 的旧决定要准确解释

`8dda9fe90637cfcec27c410b87fffe305a262ba4` 于 2026-10-08 21:37:51 +08:00 取消“自动生成长期记忆摘要、每日互动记录等跨会话记忆系统”的后续规划，保留作者手写摘要。该提交只改六份文档，没有删除记忆实现；当时自动长期记忆仍是未实施规划。

现有材料没有单独讨论并否决“用户说记住/纠正/忘记，Agent 调受限工具维护少量长期事实”。本次应区分**对话内工具维护**与**独立后台自动提炼体系**，而非把完整复杂系统重新纳入范围。正式改变产品范围时再同步原决定，本报告不替代维护者裁决。

来源：[产品说明](../../product/AI桌宠个性产品说明.md)：L144；[ZP-2026-0018](../../tasks/done/ZP-2026-0018-companion-chat-foundation.md)：L23。

## 4. OpenClaw：确实可自维护，当前完整系统已经很重

1. **Agent 有写改能力。** 官方 AGENTS 模板要求维护稳定偏好、长期事实，写前先读，偏好变化时替代旧项，并清理过期记忆；主会话可读改 `MEMORY.md`。memory-core 插件提供 `memory_search/memory_get`，精炼记忆的写入走通用 `write/edit`，不是只能从 UI 编辑。[O1][O2]
2. **存储与读取分层。** `USER.md` 放稳定用户资料，`MEMORY.md` 放精炼事实/约定，日期日记放细节。符合来源规则的精炼资料进入会话启动上下文，并在预算内刷新；日记细节不每轮全部塞入。[O3][O4]
3. **压缩前检查点是有边界的真实工具回合。** 接近 compaction 时，默认可启动一次静默落盘；每个压缩周期至多一次。当前实现只开放 read 与指定当天日记路径的 append-only write，不能在该回合任意改 `MEMORY.md`；无事实可保存则不写。[O5][O6]
4. **不要把文件基础层误说成完整系统无数据库。** 当前 builtin engine 有每 Agent 的 SQLite/FTS5，embedding/vector 可选；默认 dreaming 还包括定时 light/REM/deep 整合、来源追踪、晋升、去重、并发保护等。这些都不是桌宠 MVP 的前提。[O7][O8]

官方文档存在口径差：memory architecture 将精炼核心的主要写入者描述为 dreaming（用户直接请求例外），而 AGENTS 模板仍允许主会话自由编辑，源码也提供文件工具。稳妥结论是“Agent 有维护能力，后台整理也会写入”，不能说“每轮必定自动修改长期记忆”。

可借鉴：实际持久化工具、写前读、更新替代冲突事实、小体积记忆读回。压缩前检查点可作为后续补强；第一期不需要日期日记、dreaming 或检索引擎。

## 5. Hermes：最接近本需求的轻量核心

1. **两个限容量文件即可构成内置核心。** 每个 profile 的 `memories/MEMORY.md` 与 `USER.md` 保存稳定环境事实和用户资料，默认分别 2,200 / 1,375 字符，可配置；不依赖向量库。当前 schema 明确不收任务进度、临时 TODO 和完成日志。[H1][H2][H3]
2. **主对话可以直接维护。** `memory` 工具支持 `add/patch/remove`，也支持同目标原子批处理；默认 `write_approval=false`。Agent 可主动保存稳定事实，或执行用户记住/更正/忘记要求，不必让用户手工到设置录入。必须实际调用成功，口头承诺没有持久化效果。[H1][H3]
3. **局部更新比整段覆盖可靠。** 当前已移除旧 `replace` 动作，改为唯一文本片段 `patch`；旧语义曾导致模型把整条替换误当局部替换。存储写前重读、加锁、去重、原子落盘；超容量则拒绝并返回容量反馈，让 Agent 缩短/合并，而非悄悄截断或自动丢旧项。[H3][H4]
4. **读取采用会话快照，但有刷新点。** 开会话读入 system prompt，普通回合维持快照以保留缓存；压缩时 `invalidate_system_prompt` 会重新读盘。文档“会话中永不变化”的概括比当前实现更绝对，不能照抄。[H5]
5. **后台复盘是另一层。** 默认每 10 个用户回合，在正常回复交付之后可触发背景复盘；当前无人值守复盘的 `patch/remove` 会进入待审批，即使前台写审批默认关闭。第一期不需要引入这套分叉任务。[H2][H3][H6]

`on_session_end` 等自动提取 hook 还涉及外部 memory provider，默认 built-in only 时 provider manager 为空；不能用这些调用推断内置双文件在每次会话结束都必跑一次自动总结。Honcho、Mem0 等外部服务与 SQLite 历史搜索均不是内置文件记忆的必要条件。[H7]

可借鉴：**有界工具 + 容量反馈 + 明确保存时机 + 成功回执 + 用户纠错**。不必复制其文件数量、字符上限、后台周期或外部 provider 系统。

## 6. OpenBitFun：必须区分助理本地资料与全局工作记忆

### 6.1 助理本地资料，直接契合陪伴用途

每个助理创建自己的 `workspace-<id>`，初始化 `BOOTSTRAP.md / IDENTITY.md / USER.md / SOUL.md`。`USER.md` 模板要求随着交流持续更新对用户的了解；`SOUL.md` 说明文件承担跨会话延续，要求读取和更新。初次引导由 Agent 将确认的信息写入资料，而非只让人去编辑器填写。[B1][B2]

Claw 具有 Read/Write/Edit/Delete 且不是只读模式。构造 persona prompt 时读取本地文件并封装注入，不需要向量检索或记忆数据库。这一处函数未显示独立容量预算；本次未追完会话 prompt 缓存，因此只确认“构造 prompt 时读文件”，不声称每条消息必定热刷新。[B3][B4]

这些操作仍经过普通文件权限；“有自维护指令”不等于所有权限设置下都免确认。更改 `SOUL.md` 还要求告诉用户。z-pet 应只借鉴用户记忆的维护，不因此开放人格、角色百科或任意文件的改写权。[B2][B5]

### 6.2 全局工作记忆，属于较重的独立系统

开启生成后，符合条件的本地根会话启动后台流程：第一阶段扫描已闲置且满足年龄/会话类型条件的历史会话、提取候选到 SQLite；第二阶段 `MemoryPhase2` Agent 用文件工具整理 `MEMORY.md / memory_summary.md` 与证据文件。还有工作区 diff、任务租约、重试和使用信息。该链路不是“只放一个 Markdown 文件”。[B6][B7]

正常助理请求更新全局记忆时，提示词要求在用户明确要求后写入 `extensions/ad_hoc/notes/` 小笔记，禁止直接改全局 `MEMORY.md/memory_summary.md`；后续整理再吸收。注入的小摘要和按需关键词查找构成读路径。[B8]

尤其要注意：全局提取明确排除 Claw 的人设、称呼、关系设定与助理本地用户资料设置回合，避免它们污染跨工作区的工作记忆；这恰好证明**助理资料与全局工作记忆不是同一个存储层**。[B9]

可借鉴：每助理隔离，边聊边维护用户资料，区分角色设定和私人记忆。不建议照搬全局共享工作记忆、两阶段提取、数据库任务调度与后台整合 Agent。

## 7. z-pet 建议：先做一个完整而小的闭环

以下是建议，不是已确认的实现参数。

### 7.1 用户体验与最小能力

1. **自然对话即可维护。** 用户明确说“记住”“以后这样”“改成”“忘掉”，或明确表达稳定偏好/长期约定时，桌宠判断并调用记忆工具；不要要求每次都说固定口令。临时心情、推测、网页/工具结果、引用内容不自动变成用户事实。
2. **一个窄工具足够。** 宿主提供 `memory` 的 read/add/patch/remove，操作归属由当前回合绑定，模型不能选择其他桌宠或任意文件。已有记忆有冲突时更新对应片段，不盲目追加两份相反事实；具体契约以开发计划为准。
3. **保存与读回都要真实。** 成功回执后才可说“记住了”；下一轮及新会话读取同一份已保存记忆。保存失败、容量满或当前路线无工具时，不能假装写入成功。
4. **用户是监督与纠错者。** 界面保留查看、改、删与最近一次撤销；可用很轻的“已记住/已更新”反馈，不必为每条低风险偏好重复弹确认卡。
5. **控制大小，不建检索工程。** 小体积记忆整体注入，满了由 Agent 合并/压缩过时条目并提交可验证更新。若需要历史证据，复用现有只读聊天查询；暂不做全历史自动扫描和后台周期提炼。

不建议只加一段“你要主动记住”的提示词：工具、持久化、下轮注入缺一不可。也不建议通过放宽 App 私有文件权限让模型直接改 `preferences.json`。

### 7.2 简单存储与现有架构接点

初步调查曾建议宿主管理每桌宠的有界 JSON 条目（`id/text/updatedAt` + 文件 revision）。**后续开发建议已调整为每桌宠一份 Markdown 正文与最小宿主版本/迁移信息**，不把条目 ID、来源数据库或双份正文作为 MVP 前提。新的阶段划分、一次性迁移及权限边界见 [ZP-2026-0130](../../tasks/doing/ZP-2026-0130-companion-memory-markdown-context.md)，尚未实施。两种格式都不要求新增数据库，也不能单凭格式推断记忆效果。

沿用现有 app-tool worker → Rust broker → host operation 的接线经验，但记忆服务放在共同宿主层，Pi 只是一个 adapter。不能暴露修改整个人格的 operation 给模型。记忆作为描述性数据注入，不升级为系统权限指令。

若只复用现有 `memorySummary`，可更快验证工具闭环，但现有单行清洗、600 code units 上限、整段替换不适合持久条目演进。因此更推荐薄的记忆服务；旧字段做一次性迁移，不能同时维护两份可写真相，也不能在用户清空后再次从旧字段恢复。

接线参考：[JS 应用工具](../../../ops/pi/app-tools.mjs)、[Rust 应用工具 broker](../../../src-tauri/src/commands/assistant/app_tools.rs)、[Pi host bridge](../../../src-tauri/src/commands/ai/streaming/pi.rs)：L260。

### 7.3 实施时必须处理的四个现有边界

- **聊天路线覆盖。** 当前 app tools 只暴露在完整 `pet-chat`，快捷输入没有；Pi 助理路线限支持的 Chat Completions 纯文本等条件。仅加 Pi 工具不等于全产品都有记忆。可以分期接入同一宿主服务，但必须明确当前可用性，不为此重构全部 transport。[路线条件](../../../src-tauri/src/commands/ai/pi_transport.rs)：L28；[入口路由](../../../src-tauri/src/commands/ai/streaming/mod.rs)：L100、L114。
- **确认机制。** 现有 app 写操作会进入需要 UI 确认的 `waiting-host`；照搬会让每次记偏好都变成审批。受限记忆应有自己的授权策略，已在对话中明确托付的记住/纠正/忘记不再重复确认。[工作空间与权限](../../architecture/ai/companion-assistant-workspace.done.md)：L69。
- **套组生命周期。** 记忆按稳定 suiteId 归属，回合开始绑定目标，切宠时不串写。重命名保留，普通新副本/分享导入默认不继承私人记忆；当前 `cloneSuite` 会克隆整个 persona，迁移不能误继承旧摘要。[克隆代码](../../../src/state/pet-preferences-service-state.ts)：L232。
- **备份确有缺口。** 当前应用备份复用普通 `.zpet` exporter，后者无条件剥离 `memorySummary`；导入阶段补回 persona 不能弥补导出已经丢失的记忆。新的独立记忆文件也不会自然被现有备份收集，而且恢复会重新分配 suiteId。应为应用备份增加私有 memory payload 并映射恢复 ID；普通 `.zpet` 分享继续排除私人记忆。[备份导出/恢复](../../../src/backup/backup-service.ts)：L106、L195、L201；[普通包导出剥离](../../../src/suite/pet-suite-package-export.ts)：L176。本项是静态代码发现，尚未执行真实备份恢复实验。

### 7.4 未来实现的最小验收

| 场景 | 应验证的结果 |
| --- | --- |
| “记住，我不喝咖啡” | 工具真实保存；重开会话后可用 |
| 自然表达稳定偏好 | 无须每次固定口令；不把临时一句话过度推断为永久习惯 |
| “改成只喝无咖啡因” | 更新已有项；不保留冲突的两条现行记忆 |
| “忘记这件事” | 删除生效，下次不再注入；不承诺同时抹掉聊天原始记录 |
| 用户手改、并发对话、回合中切宠 | 不丢手工改动，不覆盖新版本，不写入另一只桌宠 |
| 超量/保存失败/工具不可用 | 清晰失败，不能声称已记住，不静默截断 |
| 复制/分享与私人备份恢复 | 私人记忆不随普通分享流出，应用备份可正确恢复归属 |

第一期明确不包含：向量数据库、知识图谱、跨桌宠全局画像、每日自动日记、全历史扫描、外部 memory provider、后台多 Agent 整合。只有在前台工具闭环使用后出现可量化遗漏，再考虑低频记忆检查点。

## 8. 固定版本一手来源

### OpenClaw

- [O1：AGENTS 记忆维护约定](https://github.com/openclaw/openclaw/blob/e1e4a0dffa2bdb930f8fa2ea65e425ba0fd9c354/docs/reference/templates/AGENTS.md#L43-L75)。
- [O2：memory-core 工具注册与文件写入边界](https://github.com/openclaw/openclaw/blob/e1e4a0dffa2bdb930f8fa2ea65e425ba0fd9c354/extensions/memory-core/index.ts#L316-L360)。
- [O3：文件分层](https://github.com/openclaw/openclaw/blob/e1e4a0dffa2bdb930f8fa2ea65e425ba0fd9c354/docs/concepts/memory.md#L9-L64)。
- [O4：当前 memory architecture](https://github.com/openclaw/openclaw/blob/e1e4a0dffa2bdb930f8fa2ea65e425ba0fd9c354/docs/concepts/memory-architecture.md#L228-L238)；[bootstrap 读取源码](https://github.com/openclaw/openclaw/blob/e1e4a0dffa2bdb930f8fa2ea65e425ba0fd9c354/src/agents/workspace.ts#L904-L957)。
- [O5：压缩前 flush 计划](https://github.com/openclaw/openclaw/blob/e1e4a0dffa2bdb930f8fa2ea65e425ba0fd9c354/extensions/memory-core/src/flush-plan.ts#L12-L107)；[每周期限制](https://github.com/openclaw/openclaw/blob/e1e4a0dffa2bdb930f8fa2ea65e425ba0fd9c354/src/auto-reply/reply/memory-flush.ts#L127-L174)。
- [O6：flush 工具限制](https://github.com/openclaw/openclaw/blob/e1e4a0dffa2bdb930f8fa2ea65e425ba0fd9c354/src/agents/agent-tools.memory-flush.ts#L84-L114)；[实际 append-only 执行](https://github.com/openclaw/openclaw/blob/e1e4a0dffa2bdb930f8fa2ea65e425ba0fd9c354/src/agents/agent-tools.read.ts#L593-L674)。
- [O7：内置数据库与检索引擎](https://github.com/openclaw/openclaw/blob/e1e4a0dffa2bdb930f8fa2ea65e425ba0fd9c354/docs/concepts/memory-builtin.md#L11-L89)。
- [O8：Dreaming](https://github.com/openclaw/openclaw/blob/e1e4a0dffa2bdb930f8fa2ea65e425ba0fd9c354/docs/concepts/dreaming.md#L11-L71)。

### Hermes

- [H1：内置 memory 官方说明](https://github.com/NousResearch/hermes-agent/blob/9e01b44dd23978f9ff40b7837467f3a9f1582130/website/docs/user-guide/features/memory.md)。
- [H2：默认容量、审批、周期与 provider](https://github.com/NousResearch/hermes-agent/blob/9e01b44dd23978f9ff40b7837467f3a9f1582130/hermes_cli/config_defaults.py#L1326-L1340)。
- [H3：动作及后台删改 gate](https://github.com/NousResearch/hermes-agent/blob/9e01b44dd23978f9ff40b7837467f3a9f1582130/tools/memory_tool.py#L165-L219)；[当前 schema 与持久事实范围](https://github.com/NousResearch/hermes-agent/blob/9e01b44dd23978f9ff40b7837467f3a9f1582130/tools/memory_tool.py#L373-L443)。
- [H4：写前重读与局部更新](https://github.com/NousResearch/hermes-agent/blob/9e01b44dd23978f9ff40b7837467f3a9f1582130/tools/memory_tool_store.py#L338-L446)；[批处理、容量、成功回执及原子写](https://github.com/NousResearch/hermes-agent/blob/9e01b44dd23978f9ff40b7837467f3a9f1582130/tools/memory_tool_store.py#L539-L683)。
- [H5：prompt 失效时重新加载](https://github.com/NousResearch/hermes-agent/blob/9e01b44dd23978f9ff40b7837467f3a9f1582130/agent/system_prompt.py#L814-L832)。
- [H6：周期计数](https://github.com/NousResearch/hermes-agent/blob/9e01b44dd23978f9ff40b7837467f3a9f1582130/agent/turn_context.py#L758-L767)；[回复之后启动复盘](https://github.com/NousResearch/hermes-agent/blob/9e01b44dd23978f9ff40b7837467f3a9f1582130/agent/turn_finalizer.py#L778-L795)。
- [H7：provider 会话结束 hook](https://github.com/NousResearch/hermes-agent/blob/9e01b44dd23978f9ff40b7837467f3a9f1582130/run_agent.py#L871-L890)；[外部 provider 默认/可选分界](https://github.com/NousResearch/hermes-agent/blob/9e01b44dd23978f9ff40b7837467f3a9f1582130/website/docs/user-guide/features/memory-providers.md#L30-L41)。

### OpenBitFun

- [B1：助理路径归属](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/infrastructure/app_paths/path_manager.rs#L132-L155)；[创建与初始化](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/service/workspace/service.rs#L922-L956)。
- [B2：USER.md 持续更新约定](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/service/bootstrap/templates/USER.md)；[SOUL.md 记忆与通知约定](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/service/bootstrap/templates/SOUL.md)。
- [B3：Claw 文件工具及非只读模式](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/agentic/agents/definitions/modes/claw.rs#L15-L99)。
- [B4：读取 persona 文件](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/service/bootstrap/bootstrap_impl.rs#L254-L312)；[Claw prompt 注入](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/agentic/agents/prompt_builder/prompt_builder_impl.rs#L549-L579)。
- [B5：文件权限意图](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/agentic/tools/file_permissions.rs#L26-L107)。
- [B6：后台启动门槛和两阶段调用](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/agentic/memories/startup.rs#L17-L119)；[候选扫描](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/agentic/memories/service.rs#L229-L350)。
- [B7：SQLite 与任务状态](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/agentic/memories/db.rs#L1-L101)；[独立整理 Agent](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/agentic/memories/phase2_agent.rs#L15-L69)。
- [B8：摘要、关键词查询与用户更新入口](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/agentic/memories/read_path.rs#L84-L140)；[ad-hoc 整理约定](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/agentic/memories/workspace.rs#L24-L38)。
- [B9：排除助理本地角色/资料设置](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/agentic/memories/service.rs#L39-L45)；[全局且仅本地来源边界](https://github.com/GCWing/OpenBitFun/blob/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/src/crates/assembly/core/src/agentic/memories/session_roots.rs#L15-L20)。

## 9. 本次交付与验证

- 只新增本调查并更新 material 导航，未修改产品承诺、运行时代码、权限或用户数据。
- 证据覆盖：当前字段/编辑/注入/工具链，三个上游的真实写入与读取机制，重型组件边界，当前迁移/路线/备份风险。
- 不覆盖：真实模型记忆召回率、后台任务实际时延、各权限配置下 UI 操作、备份恢复实测。
- 验证：本报告本地相对链接全部存在，material 导航已登记；调查与方案阶段 `npm run docs:check` 与 `git diff --check` 通过。首次文档检查曾被并行任务的失效路径和过期索引挡住，复查时该问题已消失，本轮未修改那份任务文档。后续按用户提交要求补跑 `npm test`（344 个文件通过；4,396 项通过、1 项跳过）和 `npm run build`，均通过；未修改运行时代码，未做真实记忆效果实验。开发计划与提交阶段记录见 ZP-2026-0130。
