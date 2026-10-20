# Local Diagnostics Boundary

> 状态：done
> 维护人：qzq
> 最后更新：2026-10-20
> 更新触发：ZP-2026-0129 将 Pi auth-status / probe 接入独立请求日志；保留低敏导出、构建门控、脱敏与容量边界

## 边界定义

本机诊断提供低敏事件与独立的开发环境请求详细日志。低敏通道把 renderer 全局异常、renderer producer 摘要和 native command 失败摘要整理成统一脱敏报告；详细日志保留原生流式请求及连接测试 / auth-status 的阶段和受限证据，供开发者 / 编码 Agent 直接查询。它们都保存在本机，不发送远程遥测。

低敏诊断 SQLite、renderer buffer 与普通剪贴板报告可以记录：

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

当前 renderer 与 native 共享同一个事件形状：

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
};
```

renderer 侧实现允许 payload 使用低敏 scalar。native 侧 command 边界以 `serde_json::Value` 接收 payload，但会做深度 / 数量 / 序列化总大小限制；producer 仍应按同一低敏 scalar 摘要约束写入，不能依赖 redaction 事后清洗原始输入。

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

`src-tauri/src/commands/diagnostics.rs` 仍是 native diagnostics facade，负责 redaction、producer helper 和 Tauri command 兼容。App 启动后 native producer 会优先写入 diagnostics SQLite；如果数据库不可用，才回退到进程内 ring buffer。fallback ring buffer 不跨重启，只用于 SQLite 失败时保留最近现场。

Tauri command 边界暴露：

- `diagnostics_append_event`
- `diagnostics_list_events`
- `diagnostics_clear_events`
- `diagnostics_retention_status`
- `diagnostics_database_initialize`
- `diagnostics_prune_events`

控制台诊断入口通过 `src/diagnostics/local-diagnostics-copy.ts` 和 `src/console/app.ts` 生成剪贴板 JSON 诊断报告。报告的稳定外壳是 `kind: "z-pet-diagnostic-report"`、`schemaVersion: 1`、`summary`、`events`、`ai`、`diagnosticsDatabase` 和 `notes`，合并 renderer recent buffer、native diagnostics SQLite 最近事件 / fallback ring buffer、diagnostics database retention status、AI chat trace、最近 AI failure、最近连接测试诊断和已保存连接兼容摘要。native 或数据库不可用时导出应标明 unavailable，而不是阻断导出。

当前导出治理边界：

- renderer diagnostics 导出最近 100 条，存储边界是 in-memory + localStorage best-effort。
- native diagnostics 导出最近 100 条，优先来自 `diagnostics/diagnostics.sqlite`；SQLite 不可用时回退进程内 ring buffer。
- diagnostics database status 导出事件数、上限、write prune interval、last pruned / vacuumed 和 retention policy version。
- AI chat trace 导出最近 50 条，存储边界沿用 `src/chat/pet-chat-observability.ts` 的 trace store。
- 最近 AI failure 导出低敏 summary 字段，例如 errorCode、provider / model、apiFormat、endpointKind、baseURLOrigin、credentialSource、HTTP status、failureStage、count 和 latestCreatedAt；不导出聊天正文或 provider payload。
- 最近连接测试诊断导出 ok / failed 状态、provider / model、脱敏 API 根地址、apiFormat、endpointKind、credentialSource、HTTP status 和 errorKind。
- 已保存连接兼容摘要导出 serviceName、provider、model、apiFormat、endpointKind、脱敏 API 根地址、credentialStatus 和 active / inactive 状态；不导出 secret。
- 控制台“清除诊断记录”入口会清空 renderer diagnostics、AI chat trace，并 best-effort 调用 `diagnostics_clear_events` 清空 native SQLite / fallback ring buffer。
- 当前导出能力只落在剪贴板 JSON；`.json` 文件或 `.zip` 诊断包属于后续候选能力，不是已落地事实。

## 开发环境聊天日志

用户在 [ZP-2026-0047](../tasks/done/ZP-2026-0047-chat-development-diagnostics.md) 中确认开发环境默认多记录聊天现场。Rust debug 构建默认开启独立详细日志；`ZPET_CHAT_DIAGNOSTICS=off`、`0` 或 `false` 关闭正文采集，低敏 native 事件仍可记录。release 构建始终禁止正文采集，环境变量不能解除构建门控。自 2026-10-20 起，`ai_test_connection` 与 `ai_get_auth_status` 也创建独立请求日志，选中 Pi 时收集 operation worker 的受限证据。浏览器 / AI SDK fallback、非流式 `ai_complete_text_chat` 和模型发现仍不采集详细正文；生产自动标题通过 text-stream runner 收集完整文本，Pi Responses 标题已在 [WebView 验收](../material/reports/pi-responses-webview-acceptance-2026-10-20.md)中记录独立请求和终态，不能按 UI 一次性呈现误判为非流式命令。连接测试的旧 native 路线只记录外层阶段，不承诺 Pi 的最终 wire 证据。

原生 `ai_stream_text_chat` 在校验和执行前创建请求日志；每次调用使用独立 `chat-<UUID>` requestId，重试不复用工作任务或授权。可选 `diagnosticContext` 携带前端 traceId、conversationId、messageId；日志将 conversationId 写作 sessionId。每行 JSONL 都包含 schemaVersion、runId、requestId、关联身份、providerId、modelId、createdAt、sequence、stage、elapsedMs 与 data。`request-end` 以 `failed`、`completed`、`cancelled` 或 `interrupted` 表达终态。失败摘要将 requestId 和受限 causeCode 返回 native runner，未知内部错误不会因 UI 不认识而丢失原因或被归为 provider 故障。

连接测试与认证状态分别使用 `connection-test-<UUID>` 和 `auth-status-<UUID>`，Pi worker 复用相同 requestId。宿主记录 `operation-start` / `operation-end`、worker ready / exit 与 `request-end`；成功、失败、取消均回收 worker 并有界排空 stderr。auth-status 只是本地凭据状态投影，不发生成请求；probe 仍是固定 16 token、禁用全部工具的最小生成请求。

文件位置是 Tauri app local data 下的 `diagnostics/chat/run-*/request-<hash>.jsonl`；文件名使用 requestId 的 SHA-256 前 24 位，不把会话标题或正文写入路径。CLI 自动定位：

| 平台 | 默认目录 |
| --- | --- |
| macOS | `~/Library/Application Support/com.qzq.zpet/diagnostics/chat` |
| Windows | `%LOCALAPPDATA%/com.qzq.zpet/diagnostics/chat` |
| Linux | `${XDG_DATA_HOME:-~/.local/share}/com.qzq.zpet/diagnostics/chat` |

文件按最近 7 天、最多 200 个请求及约 64 MiB 总预算清理；每次新建日志执行清理并保护活跃请求。单请求日志预算 4 MiB，另允许写入限额标记与终态；超长字符串、事件、回复或 worker 证据使用明确省略 / 截断标记。日志 IO 为 best-effort，失败不阻断聊天。Unix 目录和文件分别使用 `0700` / `0600`，拒绝日志目录或文件本身的符号链接；日志不会随套组分享或进入聊天历史。

可见回复先合并再脱敏，最多保留 256 KiB，在请求退出时写入；不逐 token 写入原始 SSE，以免跨片段凭据绕过脱敏或频繁文件 IO。进程异常退出可能没有回复记录和终态。

三条 native 流式路线共用 `request-start`、后端选择、执行生命周期、受限的归一化回复与 `request-end`。凭据解析后才记录 `request-assembled`；此前拒绝的请求可能仅有阶段和原因。具体采集范围为：

自 2026-09-28 起，`backend-selected` 的 `native-http` 选择附带固定 `fallbackReason`：`pet-action-tools`、`model-namespace`、`opencode-go-minimax`、`model-reasoning-suffix`、`format-unsupported`、`missing-base-url`。它描述请求发出前 genai 不适用的原因，不是网络失败后的重放；最后两项是 eligibility 防御分类，正常 command 会更早拒绝无效输入。原因仅在上述 stage / backend 组合中按枚举接收，未知值丢弃；低敏 SQLite 也可记录，不包含模型、endpoint 或 provider 错误文本。CLI 默认显示请求后端及原因，JSON `summary` 提供 `requestCount`、`backendCounts`、`fallbackReasonCounts`，只统计筛选后展示的请求；旧日志缺少后端或原因计入 `unrecorded`，不能推断为零流量。范围与采集缺失仍以 coverage warnings 为准。

| 后端 | 可用正文证据 | 解释边界 |
| --- | --- | --- |
| legacy native HTTP | 组装输入、实际 `request-body`、HTTP 失败正文、归一化回复 / 响应正文 | JSON 经过脱敏与限额处理，不保存原始网络字节 |
| Pi | 组装输入、worker stderr 中 `provider.request` 的实际 SDK 请求、HTTP 状态 / 错误预览与脱敏响应头摘要、worker 异常和工具上下文 | 原生外层事件为 `worker-diagnostic`，具体 worker 阶段在 data.stage；stdout 继续只传业务协议。响应头摘要只保留 `content-type`、`server`、`via`、`date`、`retry-after`、`request-id` / `x-request-id` / `x-trace-id`、`cf-*`、`x-opencode-*`、`x-ratelimit-*`、`x-zen-*` 这类定位字段，最多 16 项、每项 200 字符；名称含 auth / cookie / token / secret / key / credential / session 的头一律丢弃 |
| rust-genai | 组装输入、可提取的 HTTP 错误正文、归一化回复及 SDK 错误详情 | 不承诺 SDK 内部最终 wire request 或原始 SSE，可见组装输入不等于实际网络请求 |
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
- `src-tauri/src/commands/ai/chat_diagnostics.rs`：流式和 operation 请求身份、后端、阶段、HTTP 状态与终态摘要；正文只进入独立开发日志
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
- `src/diagnostics/local-diagnostics-copy.ts`：控制台复制入口适配
- `src/main.ts`：按 view 安装 renderer diagnostics
- `src/pet-app/window-listeners.ts`：resize 纠偏失败 producer
- `src/console/app.ts`、`src/console/app-render-model.ts`、`src/console/app-rendering.ts`：控制台统一诊断摘要、导出按钮与清除按钮
- `src/state/pet-preferences.ts`、`src/state/pet-preferences-storage.ts`、`src/state/pet-preferences-service.ts`：偏好 storage 失败 diagnostics hook
- `src-tauri/src/commands/diagnostics.rs`：native diagnostics facade、redaction、producer helper、SQLite 优先写入与 ring buffer fallback
- `src-tauri/src/commands/ai/chat_diagnostics.rs`、`chat_diagnostics/tests.rs`：开发日志、凭据脱敏、限额、保留策略和低敏摘要；`chat_diagnostics_guide.md` 写入日志根目录作为读取指引
- `ops/read-chat-diagnostics.mjs`、`ops/read-chat-diagnostics.test.mjs`：只读日志查询、覆盖范围报告与回归
- `ops/pi/diagnostics.mjs`、`operation-worker.mjs`、`probe-worker.mjs`：Pi chat / operation worker stderr 的受限诊断、SDK console 捕获与 HTTP 预览脱敏
- `src-tauri/src/commands/diagnostics_database/`：native diagnostics SQLite path、schema migration、event CRUD、retention、status 与测试
- `src-tauri/src/lib.rs`：diagnostics command 注册、启动期 diagnostics database 初始化 / prune 与 native producer
- `src-tauri/src/commands/app_data_assets.rs`、`src-tauri/src/commands/chat_database.rs`、`src-tauri/src/commands/ai.rs`、`src-tauri/src/commands/window.rs`、`src-tauri/src/commands/suite_package.rs`：native command 失败摘要 producer
- `src-tauri/src/platform/shortcuts.rs`：系统级全局快捷键 action 失败摘要 producer
