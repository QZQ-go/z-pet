# Local Diagnostics Boundary

> 状态：done
> 维护人：qzq
> 最后更新：2026-06-18
> 更新触发：补充系统级全局快捷键 native diagnostics producer

## 边界定义

本机诊断是开发 / Agent 排障用的低敏本机记录能力。它负责把 renderer 全局异常、renderer producer 摘要和 native command 失败摘要整理成统一脱敏诊断报告，帮助定位最近现场；它不是远程遥测、用户行为分析或完整日志平台。

本机诊断可以记录：

- command name、result、durationMs、errorKind 等低敏执行摘要
- surface、category、severity、message、reason、stack 前几行
- 窗口 label、view、section、layout width / height、suiteId、packageId、assetId、mime、source 等低敏字段

本机诊断不得主动记录：

- API key、Authorization、token、credential、password 或 provider raw payload
- 用户完整聊天内容、provider 原始请求 / 响应体、raw stream chunk
- 完整本机路径、打开 / 保存路径、asset store 相对 path、图片 bytes 或 suite package bytes
- SQL、数据库文件路径或任意 secret-like value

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

renderer 侧实现允许 payload 使用低敏 scalar。native 侧 command 边界以 `serde_json::Value` 接收 payload，但会做深度 / 数量限制；producer 仍应按同一低敏 scalar 摘要约束写入，不能依赖 redaction 事后清洗原始输入。

## Redaction Contract

统一 redaction 至少覆盖：

- secret-like key：`apiKey`、`authorization`、`token`、`secret`、`credential`、`password`
- secret-like value：`Bearer ...`、`sk-...`
- 本机路径：`/Users/`、`/home/`、Windows drive path
- stack 摘要：只保留前几行，并逐行脱敏
- message、reason、payload string value 的长度截断

renderer 侧落点是 `src/diagnostics/local-diagnostics.ts`。native 侧落点是 `src-tauri/src/commands/diagnostics.rs`。任何新增 producer 都必须进入这些统一 redaction 通道；如果 producer 能避免传入敏感字段，应优先在 producer 处避免。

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
- `src-tauri/src/commands/window.rs`：cursor、native activate、窗口状态读写与主窗口 frame sync 命令失败摘要
- `src-tauri/src/platform/shortcuts.rs` 与 `src-tauri/src/lib.rs`：系统级全局快捷键注册失败和快捷键 action 失败摘要，当前类别为 `system-presence-shortcut-register` 与 `system-presence-shortcut-action`

后续新增 native producer 时，必须只写 command、result、durationMs、errorKind、低敏 reason 和明确低敏的枚举 / 数字字段；不能把原始 input payload、path、credential、provider body、SQL、聊天正文、storageRef、data URL 或 bytes 写入 diagnostics。

## 与 AI Chat Observability 的关系

AI chat observability 的 action / presence trace 仍是聊天动作链路的专用 trace store，落点在 `src/chat/pet-chat-observability.ts` 与控制台 AI 设置诊断入口。它记录 traceId、transport、adapter、runtime command result 与 render snapshot 等链路步骤。

本机诊断是项目级本机排障记录。控制台统一诊断报告会把 AI chat trace 放入 `ai.chatTrace` 分组，但不把 chat trace 的 provider raw payload、聊天正文或更细粒度 stream 内容迁入本机诊断事件。当前两者的共同约束是：只导出低敏摘要，并通过各自 redaction contract 防止 secret 和本机路径泄露。

## 代码位置

- `src/diagnostics/local-diagnostics.ts`：renderer event store、redaction、global error capture、native append/list/clear/status adapter、合并导出
- `src/diagnostics/local-diagnostic-producer.ts`：renderer producer helper
- `src/diagnostics/local-diagnostics-copy.ts`：控制台复制入口适配
- `src/main.ts`：按 view 安装 renderer diagnostics
- `src/pet-app/window-listeners.ts`：resize 纠偏失败 producer
- `src/console/app.ts`、`src/console/app-render-model.ts`、`src/console/app-rendering.ts`：控制台统一诊断摘要、导出按钮与清除按钮
- `src/state/pet-preferences.ts`、`src/state/pet-preferences-storage.ts`、`src/state/pet-preferences-service.ts`：偏好 storage 失败 diagnostics hook
- `src-tauri/src/commands/diagnostics.rs`：native diagnostics facade、redaction、producer helper、SQLite 优先写入与 ring buffer fallback
- `src-tauri/src/commands/diagnostics_database/`：native diagnostics SQLite path、schema migration、event CRUD、retention、status 与测试
- `src-tauri/src/lib.rs`：diagnostics command 注册、启动期 diagnostics database 初始化 / prune 与 native producer
- `src-tauri/src/commands/app_data_assets.rs`、`src-tauri/src/commands/chat_database.rs`、`src-tauri/src/commands/ai.rs`、`src-tauri/src/commands/window.rs`、`src-tauri/src/commands/suite_package.rs`：native command 失败摘要 producer
- `src-tauri/src/platform/shortcuts.rs`：系统级全局快捷键 action 失败摘要 producer
