# Diagnostics SQLite Roadmap

> 类型：development task plan
> 创建日期：2026-06-13
> 状态：done（2026-06-13；Wave 1-5 已完成，长期架构 / 设计文档已回填）
> 关联背景：控制台 `高级` 入口当前集中承接本机诊断、AI 失败摘要和排障复制入口；用户讨论后决定把日志能力下沉为开发 / Agent 排障基础设施，而不是继续把日志墙作为显眼产品入口。
> 关联长期文档：`docs/architecture/local-diagnostics.done.md`、`docs/design/control-console-ui-design.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`

## 背景

当前项目已经有两套本机记录能力：

- 聊天 SQLite：`src-tauri/src/commands/chat_database.rs` 及 `src-tauri/src/commands/chat_database/`，数据库位于 app local data 的 `chat/chat.sqlite`，用于保存聊天会话、消息、附件 metadata、动作事件和低敏 AI failure diagnostics。
- 本机诊断 recent buffer：`src/diagnostics/local-diagnostics.ts` 与 `src-tauri/src/commands/diagnostics.rs`，用于保存 renderer / native 的低敏近期诊断；renderer 侧是 in-memory + localStorage best-effort，native 侧是进程内 ring buffer。

这两套能力的生命周期不同。聊天历史是用户数据，应长期保留、可按会话删除、可搜索；诊断日志是开发 / Agent 排障数据，应低敏、短保留、可一键清空、可按数量和时间自动裁剪。后续不应把诊断事件直接塞进 `chat.sqlite`，也不应继续让控制台主导航显著承接“日志墙”心智。

本路线目标是把本机诊断从 recent buffer 升级为独立 SQLite 诊断库，同时保留低噪音 UI：控制台只提供摘要、复制脱敏诊断和清除入口；完整日志查询主要服务开发和 Agent 排障。

## 目标

- 新增独立 diagnostics SQLite 数据库，例如 app local data 的 `diagnostics/diagnostics.sqlite`。
- 复用现有 Tauri / Rust SQLite migration 风格，但不复用聊天数据库文件或聊天 domain command。
- 建立结构化 `diagnostic_events` 表，保存低敏事件、时间、来源、surface、category、severity、message、reason、stack 摘要和 payload 摘要。
- 支持按时间和按数量自动裁剪，避免日志无限增长。
- 支持手动清除和低频数据库压缩。
- 保持诊断写入 best-effort，不能影响业务路径。
- 控制台弱化 `高级` / 日志入口，只展示排障摘要与脱敏复制能力，不展示常驻日志墙。

## 非目标

- 不做远程遥测、自动上传、用户行为分析或云同步。
- 不把聊天消息正文、provider 原始请求 / 响应、raw stream chunk、API key、Authorization、token、完整本机路径、SQL 或 bytes 写入诊断库。
- 不把 `chat.sqlite` 扩展成通用日志库。
- 不让普通用户设置页展示原始技术字段、日志列表或 SQL 查询能力。
- 不要求第一阶段实现复杂查询语言、全文检索、图表分析或外部导出文件。
- 不把所有 `console.log` 机械迁移为持久日志；只接入能帮助定位真实故障的低敏 producer。

## 设计原则

### 独立数据库

诊断库与聊天库分离：

| 数据 | 路径 | 生命周期 |
| --- | --- | --- |
| 聊天会话、消息、附件 metadata、聊天动作事件 | `chat/chat.sqlite` | 用户数据，长期保留，按会话管理 |
| 本机诊断、native command 失败摘要、renderer 异常摘要 | `diagnostics/diagnostics.sqlite` | 排障数据，短保留，按时间 / 数量自动裁剪 |

诊断库可以复用聊天数据库已经证明可行的模式：native 层创建目录、打开 SQLite、开启 `foreign_keys`、运行 migration registry、暴露 Tauri command，renderer 只调用 typed adapter。

### 低敏优先

诊断写入前仍必须经过现有 redaction contract。SQLite 持久化不是事后补救，producer 应先避免提交敏感字段：

- `payload` 只允许低敏 scalar / 小对象摘要。
- `stack` 只保存截断后的前几行。
- `message` / `reason` / `payload` string value 继续长度截断。
- 本机路径、secret-like key/value、Bearer token、`sk-...` 等仍必须被 redaction。

### 写入不阻断

诊断写入失败只能进入 best-effort fallback：

- renderer producer 业务逻辑继续执行。
- native command wrapper 不因为诊断写入失败改变原 command 结果。
- 如果 SQLite 不可用，可以临时回退到现有 in-memory ring buffer，并在复制诊断时标记 `diagnosticsDatabase: "unavailable"`。

### UI 摘要优先

控制台不展示原始日志墙。推荐形态：

- 默认主导航不把 `高级` 作为显眼产品入口。
- 相关设置页在出现错误时展示“查看诊断摘要”或“复制脱敏诊断”。
- 开发模式、隐藏入口或低频诊断页面可以显示最近错误 / 警告摘要。
- 清除诊断保留为明确动作。

## 初始 schema 建议

第一版 schema 应保持小而稳定：

```sql
CREATE TABLE diagnostic_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE diagnostic_events (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  source TEXT NOT NULL,
  surface TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  message TEXT NOT NULL,
  reason TEXT,
  stack TEXT,
  payload_json TEXT,
  trace_id TEXT,
  session_id TEXT,
  suite_id TEXT,
  command TEXT,
  error_kind TEXT
);

CREATE INDEX idx_diagnostic_events_created_at
  ON diagnostic_events(created_at);

CREATE INDEX idx_diagnostic_events_severity_created_at
  ON diagnostic_events(severity, created_at);

CREATE INDEX idx_diagnostic_events_category_created_at
  ON diagnostic_events(category, created_at);

CREATE INDEX idx_diagnostic_events_trace_id
  ON diagnostic_events(trace_id);
```

字段说明：

- `payload_json` 保存 redacted 后的小型 JSON 字符串，不保存原始 payload。
- `trace_id` 用于串起 AI chat trace、command failure 或一次用户动作链路；没有则为空。
- `session_id` / `suite_id` 只能保存应用内低敏 id；不得反向暴露聊天正文或套组包路径。
- `command` / `error_kind` 是 native command failure 的常用筛选字段，避免每次都解析 payload。
- `trace_id` / `session_id` / `suite_id` / `command` / `error_kind` 只能从 redaction 后的 allowlist payload key 派生；不得把任意 payload key 自动提升为索引列。第一版 allowlist 建议只接受 `traceId`、`sessionId`、`suiteId`、`command`、`errorKind`，并继续对 string 长度做截断。

后续如果日志量增长，再评估 `event_tags`、FTS 或分表；第一阶段不需要。

## Retention 策略

建议第一版使用保守默认：

| 类型 | 保留策略 |
| --- | --- |
| `error` / `warn` | 保留最近 14 天，最多 5000 条 |
| `info` | 保留最近 3 天，最多 1000 条 |
| 全库总量 | 最多 10000 条 |
| 启动 prune | 每次 app 启动 / diagnostics 初始化时执行一次 |
| 写入 prune | 每写入 100 条后执行轻量 prune |
| `VACUUM` | 只在手动清除、migration 后或检测到明显膨胀时低频执行 |

示例 SQL：

```sql
DELETE FROM diagnostic_events
WHERE severity IN ('error', 'warn')
  AND created_at < datetime('now', '-14 days');

DELETE FROM diagnostic_events
WHERE severity = 'info'
  AND created_at < datetime('now', '-3 days');

DELETE FROM diagnostic_events
WHERE id NOT IN (
  SELECT id FROM diagnostic_events
  ORDER BY created_at DESC
  LIMIT 10000
);
```

分 severity 数量裁剪必须按最新事件保留，而不是只依赖全库总量。例如第一版可以用窗口查询保留每组最新 N 条：

```sql
DELETE FROM diagnostic_events
WHERE id IN (
  SELECT id FROM (
    SELECT
      id,
      ROW_NUMBER() OVER (
        PARTITION BY
          CASE WHEN severity IN ('error', 'warn') THEN 'problem' ELSE severity END
        ORDER BY created_at DESC
      ) AS severity_rank,
      CASE
        WHEN severity IN ('error', 'warn') THEN 5000
        WHEN severity = 'info' THEN 1000
        ELSE 1000
      END AS severity_limit
    FROM diagnostic_events
  )
  WHERE severity_rank > severity_limit
);
```

数量裁剪需要避免一次性大事务阻塞 UI。可以在 native command 中使用小批量删除，或只在启动 / 空闲时执行全量 prune。持久写入一旦启用，至少必须同步启用全库总量上限和分 severity 数量上限；不能出现 diagnostics SQLite 已经落库但没有自动裁剪的可交付状态。

## Wave 0：边界确认与文档入轨

状态：done（2026-06-13；本文档创建并进入 active development 列表）。

目标：

- 明确诊断 SQLite 与聊天 SQLite 分离。
- 明确日志能力服务开发 / Agent 排障，不作为普通用户主功能入口。
- 固定第一版 retention、schema 和 UI 降噪原则。

验收：

- [x] 本文进入 `docs/development/README.md` Active 列表。
- [x] 文档明确不把诊断事件写入 `chat.sqlite`。
- [x] 文档明确自动裁剪和手动清除策略。

## Wave 1：Native diagnostics database foundation

状态：done（2026-06-13；新增 `src-tauri/src/commands/diagnostics_database/`，注册独立 diagnostics SQLite command，并覆盖 schema / retention / derived column 测试）。

目标：

- 新增 native diagnostics database module。
- 创建 app local data `diagnostics/diagnostics.sqlite`。
- 建立 migration registry 和 `diagnostic_meta.schema_version`。
- 在 append path 启用最小 retention 护栏：全库最多 10000 条，`error` / `warn` 合计最多 5000 条，`info` 最多 1000 条。
- 提供最小 Tauri command：
  - `diagnostics_database_initialize`
  - `diagnostics_append_event`
  - `diagnostics_list_events`
  - `diagnostics_clear_events`
  - `diagnostics_prune_events`

建议代码位置：

- `src-tauri/src/commands/diagnostics_database.rs` 或 `src-tauri/src/commands/diagnostics_database/`
- 保留 `src-tauri/src/commands/diagnostics.rs` 作为 facade / compatibility layer，逐步把持久化实现下沉到新模块。
- `src/diagnostics/local-diagnostics.ts` 增加 database-backed native adapter，保持现有 renderer API 不大改。

验收：

- `cargo test diagnostics --manifest-path src-tauri/Cargo.toml`
- native schema migration 测试覆盖 fresh database、旧 version 升级、newer version 拒绝。
- 写入、读取、清除 command 均通过 redaction 测试。
- append path 测试覆盖总量上限和 per-severity 数量上限，确保第一波持久化不会产生无界日志库。
- 派生列测试覆盖 `traceId`、`sessionId`、`suiteId`、`command`、`errorKind` 只从 redaction 后 allowlist payload 提取。

## Wave 2：现有 producer 切换到持久诊断写入

状态：done（2026-06-13；renderer command 和 native producer facade 均优先写入 diagnostics SQLite，SQLite 不可用时回退进程内 ring buffer）。

目标：

- 让 renderer producer 和 native command failure producer 继续使用同一事件模型，但 native 端落库。
- 保留现有 in-memory ring buffer 作为 SQLite 不可用时 fallback。
- AI chat trace 暂不直接迁入 `diagnostic_events` 全量流水；先只把关键失败摘要和 trace id 写入诊断库。

建议接入范围：

- `src/diagnostics/local-diagnostic-producer.ts`
- `src-tauri/src/commands/diagnostics.rs`
- 所有调用 `append_native_diagnostic_event`、`append_native_diagnostic_event_with_payload` 或 `append_native_command_failure_diagnostic` 的 native producer，包括但不限于：
  - `src-tauri/src/commands/chat_database.rs`
  - `src-tauri/src/commands/ai.rs`
  - `src-tauri/src/commands/window.rs`
  - `src-tauri/src/commands/app_data_assets.rs`
  - `src-tauri/src/commands/suite_package.rs`
  - `src-tauri/src/commands/hatch_tasks/diagnostics.rs`
  - `src-tauri/src/platform/windowing.rs`
  - `src-tauri/src/platform/tray.rs`

验收：

- 现有 local diagnostics 测试继续通过。
- native command 失败后能在 diagnostics SQLite 查询到低敏摘要。
- SQLite 写入失败时，业务 command 返回行为不变。
- 现有 native producer 全部仍通过 facade 写入；不允许新增绕过 redaction / fallback 的直接 SQLite 写入路径。

## Wave 3：Retention、prune 与清理治理

状态：done（2026-06-13；启动初始化 prune、写入计数 prune、手动 clear vacuum 和 copy JSON retention status 已落地）。

目标：

- 实现启动 prune。
- 实现写入计数触发轻量 prune。
- 实现手动清除时的低频 `VACUUM`。
- 在复制诊断 JSON 中展示 retention 状态、数据库可用状态、最近 prune 时间和事件计数。

建议 metadata：

- `last_pruned_at`
- `write_count_since_prune`
- `last_vacuumed_at`
- `retention_policy_version`

验收：

- 单测覆盖按时间裁剪。
- 单测覆盖按总量裁剪。
- 单测覆盖 `info` 与 `warn/error` 不同保留期。
- 单测覆盖 `error` / `warn` 合计最多 5000 条、`info` 最多 1000 条，且被保留的是最新事件。
- 手动清除后事件数归零，数据库仍可继续写入。

## Wave 4：控制台降噪与诊断入口重排

状态：done（2026-06-13；控制台用户可见入口降噪为 `诊断`，保留 `advanced` section id 兼容 URL，只展示摘要 / 复制 / 清除，不展示常驻日志墙）。

目标：

- 弱化或隐藏显眼的 `高级` 入口。
- 将“日志”从主导航心智改成低频诊断能力。
- 控制台只显示最近错误 / 警告摘要、复制脱敏诊断、清除诊断和数据库保留状态。
- AI 设置、聊天失败和导入导出失败等页面，只在相关错误附近提供诊断摘要入口。

需要遵守：

- `docs/design/control-console-ui-design.md` 的 summary-first、低噪音设置表面原则。
- 不把 `providerId`、`apiFormat`、HTTP status、credential source、endpoint path 等技术字段重新平铺到普通设置主层。
- 不做常驻日志列表，不做 SQL 查询 UI。

验收：

- 控制台主导航不再让普通用户把 `高级` 理解成核心功能区。
- 出错场景仍能复制脱敏诊断。
- 清除诊断入口仍可被开发者找到。
- 相关 UI 测试覆盖入口文案和隐藏 / 展示条件。

## Wave 5：长期文档回填与旧 recent buffer 收口

状态：done（2026-06-13；`local-diagnostics.done.md`、`architecture/INDEX.md`、`architecture/overview.md` 和 `control-console-ui-design.md` 已回填，本文移入 `docs/development/done/`）。

目标：

- 更新 `docs/architecture/local-diagnostics.done.md`，把 native 进程内 ring buffer 边界改为 diagnostics SQLite + fallback ring buffer。
- 更新 `docs/architecture/INDEX.md` 和 `docs/architecture/overview.md` 中本机诊断代码位置。
- 更新 `docs/design/control-console-ui-design.md`，确认 `高级` / diagnostics 入口降噪后的长期 UI 规则。
- 若实现稳定，将本文移入 `docs/development/done/` 并更新 `docs/development/README.md`。

验收：

- 长期文档不再声称 native diagnostics 只是不跨重启的进程内 ring buffer。
- development README active / done 列表准确。
- `npm run build` 通过。

## 风险与注意事项

- **敏感信息持久化风险。** SQLite 持久化会放大误写敏感字段的后果；producer 必须先避免敏感字段，redaction 只是第二道防线。
- **诊断递归失败。** diagnostics SQLite 自己失败时不能无限递归记录自身失败；最多写一次内存 fallback 摘要。
- **数据库膨胀。** 没有 retention 的日志库会默默变成负担；Wave 3 必须作为落地门槛，而不是后续可选 polish。
- **UI 反向膨胀。** 诊断持久化不是把控制台变成后台日志平台的理由；普通用户只需要摘要和可恢复动作。
- **聊天数据边界污染。** 不要为了复用已有 SQLite command，把诊断事件混入 `chat.sqlite` 或 `ConversationStore`。
- **测试覆盖不等于实机验证。** Tauri dev / production app 中需要 smoke：重启后事件可查、清除后数据库可继续写、复制诊断不暴露路径或 secret。
