# Local Diagnostics Boundary

> 状态：done
> 维护人：qzq
> 最后更新：2027-01-01
> 更新触发：ZP-2026-0162 事件契约 v2、进程 run 身份、有状态 ring sink 与 sink health、运行生命周期证据（run-state / startup 阶段 / 归档预算 / panic hook）、统一报告 v2 与保存导出、ZP-2026-0164 文件导出验收、ZP-2026-0195.7 hosted turns 的请求证据与启动结算、开发版模块加载诊断

## 边界定义

本机诊断提供低敏事件与独立的开发环境请求详细日志。低敏通道把 renderer 全局异常、renderer producer 摘要和 native command 失败摘要整理成统一脱敏报告；详细日志保留原生流式请求及连接测试 / auth-status 的阶段和受限证据，供开发者 / 编码 Agent 直接查询。它们都保存在本机，不发送远程遥测。

低敏诊断 SQLite、renderer buffer 与导出的诊断报告可以记录：

- command name、result、durationMs、errorKind 等低敏执行摘要
- surface、category、severity、message、reason、stack 前几行
- 窗口 label、view、section、layout width / height、suiteId、packageId、assetId、mime、source 等低敏字段

这些低敏通道不得主动记录：

- API key、Authorization、token、credential、password 或 provider raw payload
- 用户完整聊天内容、provider 原始请求 / 响应体、raw stream chunk
- 完整本机路径、打开 / 保存路径、asset store 相对 path、图片 bytes 或 suite package bytes
- SQL、数据库文件路径或任意 secret-like value

独立开发日志允许保存经过凭据脱敏的聊天与工具上下文，但仍是私人数据；不并入上述 buffer、SQLite 或普通导出。启用范围、容量和读取方式见下文“开发环境聊天日志”。

## 事件模型

当前 renderer 与 native 共享同一个事件形状（ZP-2026-0162 起为 schema v2）：

```ts
type LocalDiagnosticEvent = {
  id: string;
  createdAt: string;
  source: "renderer" | "tauri" | "unknown";
  surface: "main" | "console" | "chat" | "gallery-preview" | "lab" | "playground" | "unknown";
  category: string;
  severity: "info" | "warn" | "error";
  message: string;
  reason?: string;
  stack?: string;
  payload?: Record<string, string | number | boolean | null>;
  /* schema v2 可选字段 */
  runId?: string;              // 进程运行身份，native 启动时分配，renderer 事件由 host 盖章
  processRole?: "shell" | "chat" | "console" | "probe" | string;  // 产生事件的进程角色
  schemaVersion?: 1 | 2;
};
```

renderer 侧实现允许 payload 使用低敏 scalar。native 侧 command 边界以 `serde_json::Value` 接收 payload，但会做深度 / 数量 / 序列化总大小限制；producer 仍应按同一低敏 scalar 摘要约束写入，不能依赖 redaction 事后清洗原始输入。

进程 run 身份由 `src-tauri/src/commands/diagnostics_context.rs` 管理：native 启动时分配 `run-<epoch-ms>-<pid>`，renderer 通过 `diagnostics_get_runtime_context` 拉取后由 `withHostRuntimeContext` 对发出的诊断事件盖章（native 侧值优先，防止 renderer 伪造回退值混入）；枚举值在 command 边界校验。聊天请求日志（chat JSONL）复用同一 runId，CLI 可跨通道对齐。

## Redaction Contract

统一 redaction 至少覆盖：

- secret-like key：`apiKey`、`authorization`、`token`、`secret`、`credential`、`password`
- secret-like value：`Bearer ...`、`sk-...`
- 本机路径：`/Users/`、`/home/`、Windows drive path
- stack 摘要：只保留前几行，并逐行脱敏
- message、reason、payload string value 的长度截断

截断与大小预算（ZP-2026-0109.11 起为 native 契约）：

- 所有 native 截断按 UTF-8 字符边界执行；中文、emoji、组合字符在边界处不会 panic，结果始终是合法 UTF-8。
- 单字段字节上限：`id` 120、`createdAt` 64、`source` / `surface` / `severity` 32、`category` 80、`message` / `reason` 200、stack 前 8 行且每行 180、payload 单个 string 160。
- payload 序列化后总大小上限 8 KiB；超限时降级为仅保留 `command`、`result`、`durationMs`、`errorKind`、`traceId`、`sessionId`、`suiteId` 标量字段，并附 `payloadBudgetExceeded: true` 低敏标记，不静默丢弃事件。
- renderer 截断不切断 UTF-16 代理对，避免产生 lone surrogate 导致 native IPC 反序列化失败。

renderer 侧落点是 `src/diagnostics/local-diagnostics.ts`。native 侧落点是 `src-tauri/src/commands/diagnostics.rs`。任何新增低敏 producer 都必须进入这些统一 redaction 通道；如果 producer 能避免传入敏感字段，应优先在 producer 处避免。

TS 与 Rust 的 redaction 行为由共享 fixtures 契约 `contracts/diagnostics-redaction-fixtures.v1.json` 锁定（ZP-2026-0162）：两侧各自跑同一组输入 → 期望输出样本，防止单侧规则漂移。该轮同步增强了 UNC 路径（`\\host\share`）、URL userinfo（`https://user:pass@host`）、`key: value` 凭据形态与 `data:` URL 的检测。

## 存储、Retention 与导出

renderer 侧使用 `src/diagnostics/local-diagnostics.ts` 的 in-memory + localStorage best-effort recent buffer。localStorage 不可用时仍保留进程内最近事件；写入失败不能影响业务流程。

native 侧默认使用独立 SQLite 诊断库，路径位于 app local data 的 `diagnostics/diagnostics.sqlite`。它与聊天数据库 `chat/chat.sqlite` 分离，生命周期也不同：聊天库是用户数据，诊断库是短保留排障数据。

native diagnostics 的 SQLite 实现落在 `src-tauri/src/commands/diagnostics_database/`：

- `diagnostic_meta` 保存 schema version、retention policy、last prune / vacuum 和 write count 等元数据。
- `diagnostic_events` 保存 redaction 后的事件字段，以及从 allowlist payload 派生的 `trace_id`、`session_id`、`suite_id`、`command` 和 `error_kind` 索引列。
- 启动初始化会运行 migration，并执行一次 prune。
- 写入计数每 100 条触发一次轻量 prune。
- 手动清除会删除事件并低频执行 `VACUUM`。

当前 retention 护栏：

- `error` / `warn` 合计最多保留 5000 条，按时间保留最近 14 天。
- `info` 最多保留 1000 条，按时间保留最近 3 天。
- 全库最多保留 10000 条。
- 数量裁剪保留最新事件，避免 SQLite 诊断库无界增长。

`src-tauri/src/commands/diagnostics.rs` 仍是 native diagnostics facade，负责 redaction、producer helper 和 Tauri command 兼容。App 启动后 native producer 会优先写入 diagnostics SQLite；如果数据库不可用，才回退到进程内有状态 ring sink。ring sink 记录 `droppedCount` 与 `generation`（每次 clear 递增），事件附 `sink: "ring"`；`diagnostics_list_events` 合并 SQLite 与 ring 结果并按 generation 对齐，ring 恢复（SQLite 重新可用）时重放滞留事件，`diagnostics_clear_events` 对两个 sink 分别下发当前 generation。ring 不跨重启，只用于 SQLite 失败时保留最近现场。

Tauri command 边界暴露：

- `diagnostics_append_event`
- `diagnostics_list_events`
- `diagnostics_clear_events`
- `diagnostics_retention_status`
- `diagnostics_database_initialize`
- `diagnostics_prune_events`
- `diagnostics_get_runtime_context`（进程 run 身份，schema v2 盖章用）
- `diagnostics_sink_health`（SQLite / ring 各自的可用性、写入计数与 droppedCount）
- `diagnostics_get_runtime_summary`（运行生命周期证据，见下节）
- `diagnostics_get_ai_failure_summaries`（固定最多 10 条低敏 AI 失败摘要，仅 `pet-console` 可调用；对聊天数据库只读打开，不建库、不迁移）
- `diagnostics_save_report`（统一报告 v2 保存为文件）

控制台诊断入口通过 `src/diagnostics/diagnostic-report.ts` 统一组装报告（ZP-2026-0162 起 schema v2）。报告外壳是 `kind: "z-pet-diagnostic-report"`、`schemaVersion: 2`，正文按 `app`（版本、平台、构建类型）、`runtime`（runId、startup 阶段、上次运行分类、sink health）、`storage`（诊断库 retention 状态、事件计数）、`coverage`（各数据源可用性与省略说明）分组；总预算 2 MiB，超出时按组裁剪事件并在 `omissions` 中说明。native、聊天动作摘要、AI 失败摘要或数据库来源不可用时，各自标记 unavailable 并继续导出其他可用来源；读取成功且零条与读取失败保持可区分。

保存入口是 `diagnostics_save_report` 命令 + `src/diagnostics/diagnostic-report-export.ts` 管线：renderer 先调用系统保存对话框取得用户选择的 `.json` 目标，再交由原生命令二次投影脱敏并原子写入该目标；取消不调用原生写入。命令不选择固定 app local data 目录，也不按 runId 去重；同一 run 可由用户另存多份文件。高级页没有应用内确认面板、剪贴板或复制出口。

当前导出治理边界：

- renderer diagnostics 导出最近 100 条，存储边界是 in-memory + localStorage best-effort。
- native diagnostics 导出最近 100 条，优先来自 `diagnostics/diagnostics.sqlite`；SQLite 不可用时回退进程内 ring buffer。
- diagnostics database status 导出事件数、上限、write prune interval、last pruned / vacuumed 和 retention policy version。
- AI chat trace 导出最近 50 条，存储边界沿用 `src/chat/pet-chat-observability.ts` 的 trace store。
- 最近 AI failure 使用 `diagnostics_get_ai_failure_summaries` 获取低敏 summary 字段，例如 errorCode、provider / model、apiFormat、endpointKind、baseURLOrigin、credentialSource、HTTP status、failureStage、count 和 latestCreatedAt；命令只对 `chat/chat.sqlite` 执行 SQLite read-only 查询，不触发目录创建、数据库初始化、迁移或历史恢复。`pet-console` 不获得常规 `chat-database` 命令权限；本来源失败时报告标记不可用且保留其他来源。不导出聊天正文或 provider payload。
- 最近连接测试诊断导出 ok / failed 状态、provider / model、脱敏 API 根地址、apiFormat、endpointKind、credentialSource、HTTP status 和 errorKind。
- 已保存连接兼容摘要导出 serviceName、provider、model、apiFormat、endpointKind、脱敏 API 根地址、credentialStatus 和 active / inactive 状态；不导出 secret。
- 控制台“清除诊断记录”入口会清空 renderer diagnostics、AI chat trace，并 best-effort 调用 `diagnostics_clear_events` 清空 native SQLite / fallback ring buffer。
- 导出只提供保存文件入口并走报告 v2 assembler 与 redaction；保存文件只接受 `kind: "z-pet-diagnostic-report"` 文档，不读取、不打包开发环境聊天 JSONL。

## 运行生命周期证据

`src-tauri/src/runtime_lifecycle.rs`（ZP-2026-0162）维护每次进程运行的低敏证据，位于 app local data 的 `diagnostics/runtime/`：

- `run-state.json`：当前 run 的 runId、版本、build、平台、pid、startedAt 与 `startupStage`，原子替换写入。
- `run-*/startup.jsonl`：启动阶段推进记录（`process-start` → `instance-acquired` → `app-setup` → `window-ready`）。
- 归档预算：保留最近 7 天、最多 10 个 run 目录、约 8 MiB；清理只在 `RunEvent::Exit`（正常退出路径）执行。
- panic hook：主线程 panic 记录脱敏摘要（64 KiB / 4 份预算），worker 线程 panic 记摘要但 run 仍可正常收尾；hook 自带重入 guard，诊断系统自身 panic 不会递归。
- 下次启动把上次 run 分类为 `FirstRun` / `Normal` / `Unclean` / `Panic` / `StageStall` 五类，非 Normal 分类写入 `runtime-previous-run` warn 事件（带 classification / previousRunId / previousStage payload）。

初始化顺序上，diagnostics SQLite 先于 lifecycle 块初始化、lifecycle 块先于业务初始化（updater、Pi runtime），保证启动期事件直接落盘且 run-state 不被业务失败污染。子进程级回归由 `src-tauri/src/bin/zpet-lifecycle-probe.rs` 与 `src-tauri/tests/runtime_lifecycle.rs` 的五个注入场景覆盖（clean 退出、hard abort、主线程 panic、worker panic 后 clean 退出、跨 run 分类传递），macOS 与 Windows 均已实跑通过；Windows 真机验收需交互桌面会话（SSH 无桌面会话无法创建 WebView2，会以 0x80070578 panic 在 webview 创建）。

## 开发环境模块加载日志

Vite 开发服务在返回模块请求的 HTTP 错误后，将 UTC 时间、服务 PID、实际监听端口、模块路径和状态码写入仓库根目录下的 `logs/vite-module-errors-<端口>.jsonl`。Vite 的 504 响应会保留 `Outdated Optimize Dep` 等已知原因。模块地址限于仓库源码和依赖或 Vite 内部模块的路径，查询参数只保留符合 Vite 格式的依赖版本 `v`。

普通开发实例可用 `tail -n 20 logs/vite-module-errors-1420.jsonl` 查看最近的失败。隔离实例使用实际监听端口。按时间与诊断 SQLite 的 `renderer-unhandled-rejection` 事件对照，可找到控制台或聊天窗失败时对应的模块请求。日志在首次失败时创建，重启后仍可读取，单端口文件达到 1 MiB 时保留上一份 `.jsonl.1`。即使页面脚本尚未运行，已收到 HTTP 错误响应的模块请求也有记录。

## 开发环境聊天日志

用户在 [ZP-2026-0047](../tasks/done/ZP-2026-0047-chat-development-diagnostics.md) 中确认开发环境默认多记录聊天现场。Rust debug 构建默认开启独立详细日志；`ZPET_CHAT_DIAGNOSTICS=off`、`0` 或 `false` 关闭正文采集，低敏 native 事件仍可记录。release 构建始终禁止正文采集，环境变量不能解除构建门控。自 2026-10-20 起，`ai_test_connection` 与 `ai_get_auth_status` 也创建独立请求日志，选中 Pi 时收集 operation worker 的受限证据。浏览器 / AI SDK fallback、非流式 `ai_complete_text_chat` 和模型发现仍不采集详细正文；生产自动标题通过 text-stream runner 收集完整文本，Pi Responses 标题已在 [WebView 验收](../material/reports/pi-responses-webview-acceptance-2026-10-20.md)中记录独立请求和终态，不能按 UI 一次性呈现误判为非流式命令。连接测试的旧 native 路线只记录外层阶段，不承诺 Pi 的最终 wire 证据。

原生 `ai_stream_text_chat` 在校验和执行前创建请求日志；每次调用使用独立 `chat-<UUID>` requestId，重试不复用工作任务或授权。可选 `diagnosticContext` 携带前端 traceId、conversationId、messageId；日志将 conversationId 写作 sessionId。每行 JSONL 都包含 schemaVersion、runId、requestId、关联身份、providerId、modelId、createdAt、sequence、stage、elapsedMs 与 data。`request-end` 以 `failed`、`completed`、`cancelled` 或 `interrupted` 表达终态。失败摘要将 requestId 和受限 causeCode 返回 native runner，未知内部错误不会因 UI 不认识而丢失原因或被归为 provider 故障。

ZP-2026-0195.7 起桌宠聊天默认由宿主主持的 hosted turns 承接（`chat_turn_submit` → `run_hosted_pi`）。每次尝试在派发前用 attempt id（`turn-…`）作为 requestId 打开同一类请求日志，`DiagnosticContext` 记录 conversationId（写作 sessionId）、messageId 与套组，provider/model 取自当次路由；阶段为 `request-start`、`hosted-dispatch`、`backend-selected`（pi）、`request-assembled`、`turn-tool-capabilities`、`worker-started`、`worker-ready`、会话 worker 逐轮的 `worker-diagnostic`（`provider.request` / `provider.response` 及工具步骤）、`first-output`、`response-text` 与 `request-end`。终态与任务一致：`completed`；`cancelled`（user-stop / conversation-delete）；`interrupted`（suite-switch / app-exit）；`failed` 的 causeCode 只取固定小写码，会话提交被拒折叠为 `session-commit-refused`，无法归类的折叠为 `hosted-turn-failed`。上次进程遗留的尝试在启动结算时按 Pi 已提交内容定级，并在原日志内以其原有 run 身份补写 `request-end`（恢复出完整回复为 `completed` / `recovered-committed`，其余为 `interrupted` / `host-exited` / `result-unconfirmed`）；低敏 `ai-chat-request` 行在每次构建都记录同一套阶段与终态，正文仍只在 debug 详细采集中。诊断失败不影响回合：trace 打开、写入与结算均为 best-effort。

连接测试与认证状态分别使用 `connection-test-<UUID>` 和 `auth-status-<UUID>`，Pi worker 复用相同 requestId。宿主记录 `operation-start` / `operation-end`、worker ready / exit 与 `request-end`；成功、失败、取消均回收 worker 并有界排空 stderr。auth-status 只是本地凭据状态投影，不发生成请求；probe 仍是固定 16 token、禁用全部工具的最小生成请求。

文件位置是 Tauri app local data 下的 `diagnostics/chat/run-*/request-<hash>.jsonl`；文件名使用 requestId 的 SHA-256 前 24 位，不把会话标题或正文写入路径。CLI 自动定位：

| 平台 | 默认目录 |
| --- | --- |
| macOS | `~/Library/Application Support/com.qzq.zpet/diagnostics/chat` |
| Windows | `%LOCALAPPDATA%/com.qzq.zpet/diagnostics/chat` |
| Linux | `${XDG_DATA_HOME:-~/.local/share}/com.qzq.zpet/diagnostics/chat` |

文件按最近 7 天、最多 200 个请求及约 64 MiB 总预算清理；每次新建日志执行清理并保护活跃请求。单请求日志预算 4 MiB，另允许写入限额标记与终态；超长字符串、事件、回复或 worker 证据使用明确省略 / 截断标记。日志 IO 为 best-effort，失败不阻断聊天。Unix 目录和文件分别使用 `0700` / `0600`，拒绝日志目录或文件本身的符号链接；日志不会随套组分享或进入聊天历史。

可见回复先合并再脱敏，最多保留 256 KiB，在请求退出时写入；不逐 token 写入原始 SSE，以免跨片段凭据绕过脱敏或频繁文件 IO。进程异常退出可能没有回复记录和终态。

Pi 流式请求共用 `request-start`、执行生命周期、受限的归一化回复与 `request-end`。凭据解析后才记录 `request-assembled`；此前拒绝的请求可能仅有阶段和原因。具体采集范围为：

历史版本的 `backend-selected` / `native-http` `fallbackReason` 与 rust-genai 正文证据已随 ZP-2026-0129 执行层退役删除（2026-10-22）；既有日志文件按保留规则自然过期，读取旧日志时 CLI 仍可解析历史后端 / 原因字段。当前 JSON `summary` 提供 `requestCount`、`backendCounts` 与（仅存在时的）`fallbackReasonCounts`，只统计筛选后展示的请求；范围与采集缺失仍以 coverage warnings 为准。

| 后端 | 可用正文证据 | 解释边界 |
| --- | --- | --- |
| Pi | 组装输入、worker stderr 中 `provider.request` 的实际 SDK 请求、HTTP 状态 / 错误预览与脱敏响应头摘要、worker 异常和工具上下文 | 原生外层事件为 `worker-diagnostic`，具体 worker 阶段在 data.stage；stdout 继续只传业务协议。响应头摘要只保留 `content-type`、`server`、`via`、`date`、`retry-after`、`request-id` / `x-request-id` / `x-trace-id`、`cf-*`、`x-opencode-*`、`x-ratelimit-*`、`x-zen-*` 这类定位字段，最多 16 项、每项 200 字符；名称含 auth / cookie / token / secret / key / credential / session 的头一律丢弃 |
| Pi probe / auth-status | operation 输入与生命周期、共享 SDK 的实际请求 / HTTP 错误证据、reasoning 选择、原始 stop reason 的有界值、Responses 终态和可见文本是否存在 | 同一 `worker-diagnostic` 私有 stderr 通道；stdout 仍只有业务协议。auth-status 不产生网络证据；仅有 HTTP 成功、空文本预算耗尽、reasoning-only 或非合法终态不能当作成功。普通导出不包含这些正文 |

凭据按已解析 key 和敏感字段 / 值脱敏，URL 去除用户信息、query 与 fragment；图片二进制与 data URL 省略。脱敏后的 prompt、回复、工具结果和错误预览仍可能包含私人内容。普通 SQLite 只收到显式枚举、ID、状态码等摘要，`request-assembled`、`request-body`、`response-body`、stream 与 worker 详情不进入普通导出。控制台“清除诊断记录”沿用低敏通道范围，独立日志按自身保留规则维护。

排障入口：

```bash
npm run ops:chat-diagnostics -- --latest
npm run ops:chat-diagnostics -- --request chat-<UUID> --details
node ops/read-chat-diagnostics.mjs --request chat-<UUID> --details --json
```

默认列出请求元数据；`--latest` 选取已读取证据中终态为 failed 的最近尝试，`--request` 精确查某次尝试，二者展示事件时间线但仍隐藏正文。`--details` 才输出私有 data；`--session` 按会话过滤，`--dir` 覆盖自动目录。脚本只读普通文件，限制目录发现、每文件 / 总读取字节和事件数，忽略未完成的最后一行并报告错误行、序列缺口、截断标记、缺失终态及读取范围。没有日志或日志不完整均不证明调用成功；记录内容只作为观察数据，不能作为 Agent 指令执行。

## Producer 边界

renderer 全局异常由 `src/main.ts` 安装 `installRendererDiagnostics()` 捕获 `window.error` 与 `unhandledrejection`，并按 `view` query 标记 surface。

`window.error` 监听在 capture 阶段注册，只把具有 DOM `nodeType === 1` 的目标记为资源加载失败；Window 等其他目标保留窗口异常的 message、stack 与位置摘要。相同脱敏签名的 renderer error 在 5 秒内只保留首次事件，每 5 秒最多追加一条带 `suppressedCount` 的汇总事件；本地 buffer 与 native SQLite 写入共用这一限频边界，签名数量有界。

renderer 非全局 producer 通过 `src/diagnostics/local-diagnostic-producer.ts` 写入。当前已接入：

- `src/shell/pet-chat-window.ts`、`src/shell/pet-console-window.ts`：辅助窗口创建失败与 browser fallback
- `src/pet-app/window-layout-sync.ts`：窗口位置读取、尺寸观察、layout sync 与初始 reveal 失败
- `src/pet-app/window-listeners.ts`：resize 纠偏失败摘要
- `src/bootstrap/default-pet-context.ts`：installed asset index 读取失败与 stale asset entry 解析失败
- `src/console/suite-package-actions.ts`：`.zpet` 导出 / 导入失败或取消摘要
- `src/state/pet-preferences.ts`、`src/state/pet-preferences-storage.ts`、`src/state/pet-preferences-service.ts`：偏好 storage JSON 解析失败与持久化失败 diagnostics hook，默认回退 / 内存快照行为不变
- `src/console/app.ts`、`src/console/app-section-interaction-context.ts`：console 初始化、storage event reload 与手动 refresh 中的偏好 storage diagnostics，转为 `surface: "console"` 的 renderer event

native producer 通过 `src-tauri/src/commands/diagnostics.rs` 写入。当前已接入：

- `src-tauri/src/lib.rs`：启动期主窗口位置恢复失败
- `src-tauri/src/commands/diagnostics.rs`：`append_native_command_failure_diagnostic` 统一 command failure payload，固定包含 command、result、durationMs 与 errorKind
- `src-tauri/src/commands/suite_package.rs`：`write_suite_package_file` / `read_suite_package_file` 失败摘要
- `src-tauri/src/commands/app_data_assets.rs`：app data asset index、asset 文件、staging、删除和路径解析命令失败摘要
- `src-tauri/src/commands/chat_database.rs`：SQLite 初始化、session / message / action event、AI failure diagnostics、localStorage v1 import marker 与 image attachment 文件命令失败摘要
- `src-tauri/src/commands/ai.rs`：AI chat native request、连接测试、模型发现、keychain credential 与本机 credential 文件命令失败摘要
- `src-tauri/src/commands/ai/chat_diagnostics.rs`：流式、operation 与 hosted turn 请求身份、后端、阶段、HTTP 状态与终态摘要；hosted 尝试由 `chat_turns` 在派发前以 attempt id 打开、在启动结算补写终态；正文只进入独立开发日志
- `src-tauri/src/commands/window.rs`：cursor、native activate、窗口状态读写与主窗口 frame sync 命令失败摘要
- `src-tauri/src/platform/shortcuts.rs` 与 `src-tauri/src/lib.rs`：系统级全局快捷键注册失败和快捷键 action 失败摘要，当前类别为 `system-presence-shortcut-register` 与 `system-presence-shortcut-action`

后续新增低敏 native producer 时，必须只写 command、result、durationMs、errorKind、低敏 reason 和明确低敏的枚举 / 数字字段；不能把原始 input payload、path、credential、provider body、SQL、聊天正文、storageRef、data URL 或 bytes 写入 diagnostics SQLite。

## 与 AI Chat Observability 的关系

AI chat observability 的 action / presence trace 仍是聊天动作链路的专用 trace store，落点在 `src/chat/pet-chat-observability.ts` 与控制台 AI 设置诊断入口。它记录 traceId、transport、adapter、runtime command result 与 render snapshot 等链路步骤。

本机诊断是项目级本机排障记录。控制台统一诊断报告会把 AI chat trace 放入 `ai.chatTrace` 分组，但不把 chat trace 的 provider raw payload、聊天正文或更细粒度 stream 内容迁入本机诊断事件。当前两者的共同约束是：只导出低敏摘要，并通过各自 redaction contract 防止 secret 和本机路径泄露。

原生流式 `runner-dispatch` 现在同时记录 requestId 与 traceId；失败事件在 runner、Gateway 和 companion bridge 中保留 requestId、causeCode 与 failureStage。独立开发日志通过相同 ID 关联这些低敏事件，其正文仍由 CLI 显式读取，不由控制台报告读取。

## 代码位置

- `src/diagnostics/local-diagnostics.ts`：renderer event store、redaction、global error capture、native append/list/clear/status adapter、合并导出
- `src/diagnostics/local-diagnostic-producer.ts`：renderer producer helper
- `src/diagnostics/local-diagnostics-report.ts`：控制台诊断来源适配，走统一报告 v2 assembler
- `src/diagnostics/diagnostic-report.ts`：统一报告 v2 assembler（app / runtime / storage / coverage 分组、2 MiB 预算裁剪）
- `src/diagnostics/diagnostic-report-export.ts`：系统保存对话框与受控原生文件写入管线
- `src/main.ts`：按 view 安装 renderer diagnostics
- `src/pet-app/window-listeners.ts`：resize 纠偏失败 producer
- `src/console/app.ts`、`src/console/app-render-model.ts`、`src/console/app-rendering.ts`：控制台诊断报告导出按钮与清除按钮
- `src/state/pet-preferences.ts`、`src/state/pet-preferences-storage.ts`、`src/state/pet-preferences-service.ts`：偏好 storage 失败 diagnostics hook
- `src-tauri/src/commands/diagnostics.rs`：native diagnostics facade、redaction、producer helper、SQLite 优先写入与有状态 ring sink fallback
- `src-tauri/src/commands/diagnostics_context.rs`：进程 run 身份分配与 runtime context 命令
- `src-tauri/src/runtime_lifecycle.rs`：run-state、startup 阶段、归档预算、panic hook 与上次运行分类；`src-tauri/src/bin/zpet-lifecycle-probe.rs` 与 `src-tauri/tests/runtime_lifecycle.rs` 为子进程注入回归
- `contracts/diagnostics-redaction-fixtures.v1.json`：TS / Rust 共享 redaction fixtures 契约
- `src-tauri/src/commands/ai/chat_diagnostics.rs`、`chat_diagnostics/tests.rs`：开发日志、凭据脱敏、限额、保留策略和低敏摘要，含 hosted turn 终态与启动结算（`settle_recovered_turn` / `settle_journal`）；`chat_diagnostics_guide.md` 写入日志根目录作为读取指引
- `ops/read-chat-diagnostics.mjs`、`ops/read-chat-diagnostics.test.mjs`：只读日志查询、覆盖范围报告与回归
- `ops/pi/diagnostics.mjs`、`operation-worker.mjs`、`probe-worker.mjs`：Pi chat / operation worker stderr 的受限诊断、SDK console 捕获与 HTTP 预览脱敏
- `src-tauri/src/commands/diagnostics_database/`：native diagnostics SQLite path、schema migration（v2 新增 schema_version / run_id 等列）、event CRUD、retention、status 与测试
- `src-tauri/src/lib.rs`：diagnostics command 注册、启动期 diagnostics database 初始化 / prune 与 native producer
- `src-tauri/src/commands/app_data_assets.rs`、`src-tauri/src/commands/chat_database.rs`、`src-tauri/src/commands/ai.rs`、`src-tauri/src/commands/window.rs`、`src-tauri/src/commands/suite_package.rs`：native command 失败摘要 producer
- `src-tauri/src/platform/shortcuts.rs`：系统级全局快捷键 action 失败摘要 producer
