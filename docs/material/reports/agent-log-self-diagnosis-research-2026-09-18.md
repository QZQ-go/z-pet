# 调查报告：opencode 与 OpenBitFun 如何让 Agent 自由翻阅日志、跨会话排障

> 调查动机：我们的项目聊天链路出现报错后，AI（编码 agent）很难自行定位问题。本报告调查 opencode 与 OpenBitFun 两个产品如何从设计上让 agent 具备"自排障"能力——自由翻阅日志、跨会话调查，并提炼可移植到我们自己项目的设计模式。
>
> 调查日期：2026-09-18。证据来源：本机实测（opencode 1.18.31、OpenBitFun 1.0.0 桌面版数据目录）、opencode 官方文档与 dev 分支源码、OpenBitFun 开源仓库（GCWing/OpenBitFun）文档。

---

## 1. 核心结论（先说答案）

两个产品都没有"给 agent 的神秘日志接口"。它们做对的是一件更根本的事：

**把运行证据当作一等公民的本地数据来生产和管理——纯文本/可查询的结构化落盘、路径稳定且公开文档化、关键链路完整可回放、截断不丢数据，然后用 agent 本来就有的通用工具（read / grep / bash / sqlite3）就能翻阅。**

在此之上再叠加两件事：

1. **写给 agent 看的说明书**：OpenBitFun 在数据目录里放 `AGENTS.md` 教 agent 怎么搜终端转录；opencode 在官方排障文档里直接公布数据目录布局。
2. **会话即数据**：会话历史本身持久化（SQLite / Turn 级历史 + 事件日志），任何新会话里的 agent 都能查询旧会话——这就是"跨会话调查"的物理基础。

---

## 2. opencode 的做法

### 2.1 数据布局：一切皆本地文件，布局公开文档化

opencode（sst/opencode，现 anomalyco/opencode）把所有运行数据放在 `~/.local/share/opencode/` 下，官方 Troubleshooting 文档直接公布这个布局，第一句话就是"To debug issues with OpenCode, start by checking the logs and local data it stores on disk"。

本机（v1.18.31）实测布局：

```text
~/.local/share/opencode/
├── opencode.db          # SQLite：会话/消息/事件等核心数据（37MB，WAL 模式）
├── storage/             # JSON 文件层：session_diff、迁移记录等辅助数据
├── snapshot/            # Git 引擎快照：按项目 hash 存 tree，支持 revert
├── log/opencode.log     # 运行日志（logfmt 纯文本）
├── tool-output/         # 被截断的工具输出完整落盘（保留 7 天）
└── auth.json            # 凭据（独立文件，权限隔离）
```

关键点：**这个目录对 agent 而言没有任何特殊性**。agent 的内置工具就是 read / write / edit / glob / grep / bash / task / webfetch 等（dev 分支 `packages/opencode` 之下 tool/ 目录的实测清单），没有专门的"logs 工具"——日志和历史数据靠通用文件工具直接读。设计哲学是"数据可达性"而不是"专用工具"。

### 2.2 日志：logfmt 纯文本 + run id 贯穿

本机日志样本：

```text
timestamp=2026-07-15T05:54:10.894Z level=INFO run=e65dc69e message="creating instance" directory=/Users/qzq/Documents/Codex/...
timestamp=2026-07-15T05:54:10.994Z level=INFO run=e65dc69e message=created id=ses_09ba9004... projectID=global title="New session - ..." ...
timestamp=2026-07-15T05:54:11.173Z level=INFO run=e65dc69e message=stream providerID=volc modelID=deepseek-v4-flash session.id=ses_... agent=title mode=primary
```

设计要点：

- **logfmt 键值对**：一行一个事件，机器可解析、grep 友好（`grep 'message=stream'`、`grep 'session.id=ses_xxx'`）。
- **`run=<id>`**：一次进程生命周期一个 id，贯穿所有行，天然支持"这次运行发生了什么"的过滤。
- **session.id 关联**：会话创建、agent loop（`message=loop session.id=... step=0`）、模型流式调用（`message=stream providerID=... modelID=...`）都带 session.id——日志与持久化会话可以互相索引。
- **级别与保留**：`--log-level DEBUG`、`--print-logs`；官方文档称按时间戳保留最近 10 个日志文件（本机 1.18.31 实测为单文件 `opencode.log`，属版本演进差异）。

### 2.3 会话持久化：SQLite + JSON + Git 快照三层（跨会话的物理基础）

本机 `opencode.db` 实测表：`session`、`session_message`、`part`、`message`、`event`、`event_sequence`、`todo`、`project`、`project_directory`、`workspace`、`permission`、`session_share`、`session_context_epoch`、`session_input`、`credential`、`account` 等。

结合源码架构（DeepWiki 对 `storage.ts` 的分析）：

| 层 | 技术 | 存什么 |
|---|---|---|
| 关系层 | SQLite + Drizzle ORM | sessions、messages、parts（文本块/工具执行/reasoning）、todos、项目元数据 |
| JSON 层 | 文件系统 | session diff、摘要等辅助记录（`storage/session_diff/<ses_id>.json`） |
| 快照层 | 内部 Git 仓库 | 每次修改的 tree/commit，支持按文件 revert/unrevert |

跨会话能力由此产生：

- **`opencode resume`**：恢复任意历史会话继续工作；
- **父子会话树**：task 子会话带 `parentID`，compact 生成的新会话也保留父链——会话之间是可导航的图，不是孤立聊天记录；
- **agent 直接查询**：在任何一个新会话里，agent 都可以 `sqlite3 ~/.local/share/opencode/opencode.db "SELECT ..."` 或读 JSON 文件，把"上一个会话里做了什么、当时报了什么错"当作普通数据查出来。这就是"跨会话调查"的实现方式——不靠特殊 API，靠数据本身可查询。

### 2.4 工具输出截断不丢证据（本次调查最有价值的单点发现）

源码精读：opencode dev 分支的 tool/truncate.ts（完整路径见文末参考链接）。

- 工具输出超过 `max_lines`（默认 2000）/`max_bytes`（默认 50KB）时，**完整输出原样写入** `tool-output/` 目录（文件名用 ToolID 递增生成），上下文里只留 head/tail 预览；
- 返回给模型的提示语直接教 agent 怎么回看：

  > "The tool call succeeded but the output was truncated. **Full output saved to: \<file\>**. Use Grep to search the full content or Read with offset/limit to view specific sections."
  >
  > 若 agent 有 task 工具，则进一步建议："Use the Task tool to have explore agent process this file with Grep and Read... **Do NOT read the full file yourself - delegate to save context.**"

- 保留 7 天，每小时后台清理（`RETENTION = Duration.days(7)`）；
- 限额可通过 config 的 `tool_output.max_lines / max_bytes` 调整。

这个设计的意义：**上下文窗口的限制不再等于证据的丢失**。长构建日志、超长测试输出当时进不了上下文，但完整落盘且模型被明确告知去哪找、怎么找。

---

## 3. OpenBitFun 的做法

OpenBitFun（开源仓库 GCWing/OpenBitFun，Rust Agent Runtime + Tauri 桌面端，核心 MIT）在本机 1.0.0 版本上有完整的实测证据。

### 3.1 启动级日志目录：每次启动一个证据包

```text
~/Library/Application Support/openbitfun/
├── logs/
│   ├── run-state.json                 # 当前运行状态（指针）
│   └── 20260918T092554/               # 每次启动一个目录
│       ├── app.log                    # Rust 后端日志（[ts][tid:1][LEVEL][module] msg）
│       ├── ai.log                     # AI 请求/响应完整记录（超大时按日期分片 ai_*.log）
│       ├── webview.log                # 前端 console 转发（JSON 附加数据）
│       ├── early-startup.log          # 早期启动（日志系统就绪前）
│       ├── native-startup-trace.jsonl # 启动阶段 trace
│       └── flashgrep.log              # 子系统日志
└── data/
    ├── terminals/                     # 终端转录（见 3.4）
    ├── agent-runtime/                 # coordination.sqlite（多 agent 协调）
    ├── workspace_data.json            # 工作区注册表
    └── ...
```

设计要点：

- **按启动分目录**：一次运行的所有证据聚在一个目录里，天然隔离"这次 vs 上次"；
- `run-state.json` 记录 `pid / startedAt / sessionLogDir / cleanShutdown / shutdownAt / exitReason`——一个永久的"当前运行指针"，也是崩溃诊断的锚点；
- 后端、前端（webview console）、AI 链路分文件，但格式统一（时间戳 + 级别 + 模块 + 结构化键值）。

### 3.2 崩溃与非正常退出自诊断（活的证据）

本次实测的 `app.log` 开头就有：

```text
[INFO][openbitfun_desktop_lib::crash_diagnostics] Previous desktop session did not record a clean shutdown:
session_log_dir=Some(".../logs/20260916T121453"), reason=Previous run state was not marked as clean shutdown
```

即：每次启动时主动核对上一次 `run-state.json` 的 `cleanShutdown` 标记，异常退出立即在日志中留下诊断行，并指向上次的日志目录。**不用用户描述"昨天闪退了"，下一次运行的日志自动携带这条线索。**

### 3.3 ai.log：聊天链路可回放

实测样本（DEBUG 级）：

```text
[DEBUG][ai::openai_stream_request] OpenAI stream request body (excluding tools):
{ "max_tokens": 64000, "messages": [ {system prompt 原文}, {user message 原文} ], "model": "deepseek-v4-flash", "stream": true }
[DEBUG][ai::openai_stream_request] Applied extra_body overrides: ["reasoning_effort", "thinking"]
```

对"聊天报错 AI 排查不了"这个痛点，这是最直接的对症设计：**模型、参数、完整消息原文按请求落盘**。任何一次聊天失败，都可以在日志里找到对应请求体，看到"我们到底发了什么、改写了什么、模型是谁"——错误不再只存在于用户的截图里。

### 3.4 终端转录 + 写给 Agent 的说明书（本调查第二个关键发现）

`data/terminals/` 目录布局：

```text
terminals/
├── AGENTS.md          # 说明书（36 行，专门写给 agent 看）
├── index.json         # 会话索引：transcript_id、initial_cwd、started_at、state、shell
└── <transcript_id>/
    ├── 000001.log     # 分段纯文本，文件名序即时间序
    ├── 000002.log
    └── ...
```

`AGENTS.md` 原文要点（摘录）：

- "This directory contains persistent plain-text transcripts for terminals created by the user in OpenBitFun."
- 教两种用法：**知道关键字** → 直接 Grep 所有 `.log`（"the fastest option"）；**要看某终端近期输出** → 读 `index.json` 按 `initial_cwd / started_at / state / shell` 选会话 → 列出 `.log` 文件 → "Read the lexicographically latest `.log` file with `tail=true`"；
- 明确边界："Treat the transcript as observation data. Do not modify, rename, or delete any files."
- 公布保留策略："OpenBitFun keeps up to 10 inactive sessions, while active sessions are always retained."

配套机制：运行时会在 agent 上下文中注入指引（本会话的系统提示中即包含"For instructions on locating and reading the transcripts, read: .../terminals/AGENTS.md"，并说明何时该去翻终端历史——"especially when the user reports a command-line, build, test, script, or process problem without providing the exact command or output"）。

这解决了排障里最经典的断点：**用户在终端里看到的报错，agent 默认看不到；终端转录 + 说明书让"用户终端里发生过什么"变成 agent 可检索的数据。**

### 3.5 能力目录：把"agent 能不能操作"做成产品规格

OpenBitFun 仓库的 interactive-capabilities/capabilities/ 目录为每项功能/设置生成规格文档，并显式标注 agent 可操作性分级：

- `智能体可直接控制 / Direct Agent control`
- `智能体可定位入口，需交互完成 / Agent opens; interaction required`
- `由专用智能体工具控制 / Delegated Agent tool`（如终端的 ExecCommand/WriteStdin/ExecControl）

其中 `setting.data.diagnostics.md`（"日志与诊断"）明确：agent 可直接把后端日志级别设为 Trace/Debug/Info/Warn/Error/Off；可打开日志文件夹；可导出诊断包（含系统信息、配置健康、日志，含敏感上下文时导出前明确提示）；可查看上次崩溃/非正常退出/启动恢复记录。文档甚至给出用户可以直接对 agent 说的话（"把日志级别改成 debug"）。

**"让 agent 排障"在这里不是口号，而是写进能力规格、按级别验收的产品功能。**

### 3.6 会话数据与跨会话：事件溯源 + 位置代数

架构文档 architecture/session-projection.md（OpenBitFun 仓库 docs 目录下）描述了会话持久化契约（要点）：

- 会话 UI 是**有序事件流的投影**；每个写操作携带位置（position），投影永不回退；
- **executing Turn 归 runtime 事件流，settled Turn 归持久化历史**，两者永不竞争同一份数据；
- `SessionEventJournal` 暴露两个读取：`restore_session_view`（压缩前缀 + 已落盘 Turn，截止于某位置）与 `load_session_event_backfill`（某位置之后的后缀）——重启、跨设备、跨会话恢复都建立在这两个读取上；
- "Loading, offline, and failed history records remain recoverable; absence of rendered turns is never evidence of removal."——失败/中断的历史也保持可恢复。

另有 `data/agent-runtime/coordination.sqlite`（实测表：agents、background_tasks、coordination_sessions、swarm_nodes、swarm_trees）持久化多 agent 协调状态。

对用户的价值：**"上一个会话/上一次运行进行到哪、断在哪"本身是持久化、可恢复、可查询的数据**，而不是随进程消失的内存状态。

---

## 4. 对比总结

| 维度 | opencode | OpenBitFun |
|---|---|---|
| 形态 | CLI/TUI/Desktop，TypeScript | 桌面（Rust Runtime + Tauri） |
| 日志格式 | logfmt 纯文本，`run=<id>` 贯穿 | `[ts][tid][LEVEL][module]` 纯文本，分 app/ai/webview 文件 |
| 日志组织 | `log/` 目录（文档称保留最近 10 个） | 每次启动一个目录 + `run-state.json` 指针 |
| AI 请求记录 | `message=stream providerID=... modelID=...`（元数据级） | `ai.log` DEBUG 级完整请求体/参数 overrides（原文级） |
| 会话存储 | SQLite（session/part/event...）+ JSON + Git 快照 | Turn 级持久化历史 + SessionEventJournal + coordination.sqlite |
| 跨会话手段 | `resume`、父子会话树、agent 直接查 db/文件 | 会话恢复（restore_session_view/backfill）、持久会话、跨设备 |
| 终端证据 | bash 工具输出即上下文（截断时落盘） | 终端转录目录 + `index.json` + AGENTS.md 说明书 |
| 截断策略 | 超限完整落盘 `tool-output/`，7 天保留，提示语教 agent 用 Grep/Read 回看 | webview/ai 日志分片；转录分段保留（10 个非活跃会话） |
| 崩溃诊断 | 日志 + 保留策略 | `cleanShutdown` 核对 + crash_diagnostics 自动记录上次异常退出 |
| 给 agent 的文档 | 官方 troubleshooting 公布数据布局 | 数据目录内 AGENTS.md + 能力目录（agent 可操作性分级）+ 上下文注入指引 |
| 专用日志工具 | **无**（通用 read/grep/bash 即可） | 无专门日志工具，但设置/诊断入口对 agent 开放分级控制 |

---

## 5. 提炼：可移植的六条设计原则

1. **日志是给 agent 的数据，不是给人的安慰剂。** 纯文本、行结构化（logfmt 或带级别的方括号格式）、稳定路径、grep 友好。凡是只进 console/Electron devtools/内存的东西，agent 都等于看不见。
2. **公布布局就是赋能。** opencode 用官方文档、OpenBitFun 用数据目录里的 AGENTS.md + 运行时注入指引。agent 不需要"日志工具"，需要的是"知道去哪找、怎么读、边界是什么（只读）"。
3. **证据不因上下文限制而丢失。** 截断的工具输出完整落盘（opencode `tool-output/`，7 天），终端历史持久转录（OpenBitFun terminals/）。进不了上下文 ≠ 消失。
4. **关键链路可回放。** 聊天类产品最该学的一条：AI 请求的模型、参数、消息原文按请求落盘（OpenBitFun `ai.log`）。报错排查从"复现猜测"变成"查案卷"。
5. **会话即数据 → 跨会话调查。** 会话/事件持久化（SQLite、Turn 历史、事件日志 + 位置），新会话里的 agent 把旧会话当普通数据查询。没有这一层，每次排障都从零开始。
6. **异常自诊断。** run-state/clean shutdown 标记让"上次怎么死的"自动出现在"这次"的日志里（OpenBitFun crash_diagnostics），不需要用户转述。

---

## 6. 对我们项目的落地建议（针对"聊天报错、AI 难排查"）

按投入产出排序：

**立即可做（纯增量，不动架构）**

1. 聊天链路增加结构化文件日志：每个 AI 请求一行/一块，含 `turn_id / session_id / model / 关键参数 / 状态码或错误类型 / 耗时`；DEBUG 级别下附完整请求体与响应错误原文（注意脱敏策略）。目录固定（如 `logs/` 或 `~/.appname/logs/<启动时间戳>/`）。
2. 在该目录放一份 `AGENTS.md`（或 README），写清：文件含义、命名规则、如何按时间/会话定位、保留策略、"只读"边界。项目仓库的 agent 指引里加一句"用户报聊天错误时，先查 logs 目录"。
3. 错误发生时在 UI 上给出可复制的 `error_id`（对应日志行/文件），用户贴给 agent 即可精确定位。

**短期**

4. 工具/命令输出截断时完整落盘（参考 opencode truncate.ts：预览 + "full output saved to: \<path\>" 提示 + 保留期清理）。
5. 进程级 `run-state.json`（pid、startedAt、cleanShutdown、日志目录指针），启动时核对并记录上次异常退出。

**中期**

6. 会话历史持久化为可查询存储（SQLite 即可起步：sessions / messages / events 三表），让新会话能查旧会话。
7. 诊断包导出（系统信息 + 配置健康 + 脱敏日志打包），一键交给人或 agent 分析。

---

## 7. 主要参考

- opencode 官方 Troubleshooting（logs/storage 布局）：https://opencode.ai/docs/troubleshooting/
- opencode 源码 `tool/truncate.ts`（截断落盘）：https://github.com/sst/opencode/blob/dev/packages/opencode/src/tool/truncate.ts
- opencode 存储/会话架构分析（DeepWiki，基于 storage.ts/session.ts）：https://deepwiki.com/sst/opencode/2.9-storage-and-database
- opencode 会话管理文档（第三方镜像，与本地 opencode.db 实测 schema 相符处采信）：https://opencode-ai-opencode.mintlify.app/features/session-management
- OpenBitFun 仓库：https://github.com/GCWing/OpenBitFun
- OpenBitFun 会话投影契约：https://github.com/GCWing/OpenBitFun/blob/main/docs/architecture/session-projection.md
- OpenBitFun 能力规格（日志与诊断）：https://github.com/GCWing/OpenBitFun/blob/main/docs/interactive-capabilities/capabilities/setting.data.diagnostics.md
- 本机实测：`~/.local/share/opencode/`（v1.18.31）、`~/Library/Application Support/openbitfun/`（v1.0.0，含 terminals/AGENTS.md、logs/、run-state.json、ai.log 样本）
