# Local Diagnostics Foundation Roadmap

> 类型：development task plan
> 创建日期：2026-06-02
> 状态：done for current scope
> 关联背景：AI chat observability 已补上局部 flight recorder，但项目级开发 / 排障仍需要统一梳理 renderer 全局异常、native 侧本机事件和非 AI 模块诊断入口。

## 背景

`docs/development/done/ai-chat-observability-and-diagnostics.md` 已经让 AI 聊天动作链路从“靠截图和 DevTools 猜”前进到“可复制 trace”。但该路线刻意只覆盖 AI chat action / presence，不承担项目级日志系统。

本文开工前存在这些开发排障短板：

- renderer 的 `window.error` / `unhandledrejection` 没有统一本机记录；
- Tauri / Rust 侧没有结构化本机诊断入口，启动和 command 失败通常只返回字符串或写 `eprintln!`；
- 非 AI 高风险模块，如窗口恢复、偏好迁移、asset store、套组导入导出、图库素材解析，尚无统一低敏诊断事件模型；
- 用户或开发者复制诊断时仍容易拿不到 native 侧上下文。

本路线目标是补一个小型本机诊断底座，不把产品改成完整日志平台。Wave 1 已先补上最小底座；后续 wave 继续处理 command 失败摘要、高风险 producer 接入、持久化与导出治理。

## 目标

- renderer 全局异常能进入本机诊断 recent buffer。
- native / Tauri 能保存低敏结构化诊断事件，并可由前端复制。
- 控制台提供统一“复制本机诊断”入口，不要求打开 DevTools。
- 所有诊断遵守低敏 redaction，不保存 API key、Authorization、provider raw payload、完整本机路径或 secret-like value。
- 为后续高风险模块逐步接入 producer 留出稳定事件模型。

## 非目标

- 不做远程遥测或自动上传。
- 不记录 provider 原始请求 / 响应体、raw stream chunk 或用户完整聊天内容。
- 不把所有 `console.log` 迁移成日志平台。
- 第一阶段不重构所有 Tauri command 错误处理。
- 第一阶段不保证跨重启持久化；renderer 侧是内存 + localStorage best-effort recent buffer，native 侧是进程内 ring buffer。

## 事件模型

第一阶段使用统一低敏事件：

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

目标 redaction 规则：

- secret-like key：`apiKey`、`authorization`、`token`、`secret`、`credential`、`password`；
- secret-like value：`Bearer ...`、`sk-...`；
- 本机路径：`/Users/`、`/home/`、Windows drive path；
- stack 只保留前几行，并逐行脱敏。

Wave 1 当前边界：

- renderer 侧 `src/diagnostics/local-diagnostics.ts` 已覆盖上述 key / value / path / stack 摘要脱敏，并对 message、reason、payload value 做长度截断。
- native 侧 `src-tauri/src/commands/diagnostics.rs` 已覆盖 top-level `category`、`message`、`reason`、`stack` 和 `payload` 的基础脱敏，包含 secret-like key、`Bearer ...`、`sk-...`、`/Users/`、`/home/`、Windows drive path、stack 行数截断和 payload 深度 / 数量限制。
- 即使 native redaction 已补齐，任何 native producer 仍不能把原始输入 payload、credential、Authorization、provider body、用户完整聊天内容或完整本机路径主动写入 diagnostics；Wave 2 producer 只能写低敏摘要字段。

## Wave 1：最小本机诊断底座

状态：done with caveats（2026-06-02；最小底座已落地，native redaction 已补齐，控制台复制 native diagnostics 仍需后续实机 smoke）。

目标：

- 新增 renderer 本机诊断 store。
- 在前端入口捕获 `window.error` 和 `unhandledrejection`。
- 新增 Tauri native ring buffer command。
- 控制台 overview 提供“复制本机诊断”入口。

落地记录：

- 新增 `src/diagnostics/local-diagnostics.ts`，提供 typed event、renderer localStorage ring buffer、redaction、global error / unhandled rejection capture、native append / list command adapter 和合并导出。
- `src/main.ts` 在加载具体 view 前安装 renderer diagnostics，并按 `view` query 标记 `surface`。
- 新增 `src-tauri/src/commands/diagnostics.rs`，提供进程内 native ring buffer、`diagnostics_append_event`、`diagnostics_list_events` 和 native redaction。
- `src-tauri/src/lib.rs` 注册 diagnostics commands，并把启动期主窗口位置恢复失败写入 native diagnostics。
- 控制台 overview 新增“本机诊断”摘要和“复制本机诊断”按钮，点击时生成包含 renderer + native 的脱敏 JSON。

验收：

- [x] renderer `window.error` 会进入本机诊断。
- [x] renderer `unhandledrejection` 会进入本机诊断。
- [x] 控制台可以复制本机诊断 JSON。
- [x] native diagnostics command 可以列出最近事件。
- [x] secret-like value 和本机路径会被脱敏。

验证命令：

```bash
npx vitest run src/diagnostics/local-diagnostics.test.ts
cargo test diagnostics --manifest-path src-tauri/Cargo.toml
npm run build
```

审查备注：

- 这些命令是 Wave 1 的目标验证集；如果当前分支存在 merge conflict 或新增 command 注册冲突，应先解决冲突再重新执行。
- 2026-06-02 阶段性验证：`cargo test diagnostics --manifest-path src-tauri/Cargo.toml` 已覆盖 native ring buffer、top-level 文本脱敏以及 payload key/value/path 脱敏。
- `npm run build` 只有在 TypeScript、Vite 和 Tauri command 注册都处于可编译状态时才能作为最终验收记录。

## Wave 2：Tauri command 失败摘要

状态：done（2026-06-03；suite package、app data asset、chat database、credential / AI native request 与 window commands 已接入低敏失败摘要）。

目标：

- 为高风险 native command 记录 command name、duration、result、error kind 与低敏 reason。
- 优先覆盖 app data asset、suite package、chat database、credential / AI native request、window commands。
- 不记录完整输入 payload，不记录文件完整路径，不记录 credential。
- 优先补齐 native redaction，使 native command 入口至少与 renderer 目标规则一致；在补齐前，producer 只能写不含敏感字段的摘要。

已落地：

- `src-tauri/src/commands/diagnostics.rs` 新增 `append_native_command_failure_diagnostic` helper，统一写入 command、result、durationMs、errorKind、低敏 reason 与可选低敏 payload；所有字段仍统一经过 native redaction。
- `src-tauri/src/commands/suite_package.rs` 在 `write_suite_package_file` / `read_suite_package_file` 失败时写入 native diagnostics，payload 仅包含 command、result、durationMs、errorKind 和 byteLength，不包含 path 或 bytes。
- `src-tauri/src/commands/app_data_assets.rs` 覆盖 app data asset index、文件读写、staging 创建 / 写入 / 提交 / 删除、asset 删除与路径解析失败，payload 仅包含 byteLength / jsonLength 等低敏长度摘要，不记录 asset 相对 path、完整本机路径、staging id 或 bytes。
- `src-tauri/src/commands/chat_database.rs` 覆盖 SQLite 初始化、session / message / action event / AI failure diagnostics / localStorage v1 import marker / image attachment 文件命令失败，payload 仅包含 limit / offset、布尔摘要、计数和内容长度，不记录 SQL、聊天正文、session id、message id、storageRef、附件路径或 data URL。
- `src-tauri/src/commands/ai.rs` 覆盖 `ai_complete_text_chat`、连接测试、模型发现、keychain credential 与本机 credential 文件命令失败，payload 仅包含 providerId、modelId、apiFormat、credentialPolicy、布尔摘要和 messageCount，不记录 credential、apiKey、Authorization、baseUrl、provider body、messages 或 raw payload。
- `src-tauri/src/commands/window.rs` 覆盖 cursor、native activate、窗口状态读写与主窗口 frame sync 失败，payload 仅包含 hasPosition、width、height 等低敏字段。
- 2026-06-03 阶段性验证：`cargo test --manifest-path src-tauri/Cargo.toml` 通过（99 个 lib 测试）。

建议入口：

- [x] `src-tauri/src/commands/app_data_assets.rs`
- [x] `src-tauri/src/commands/suite_package.rs`
- [x] `src-tauri/src/commands/chat_database.rs`
- [x] `src-tauri/src/commands/ai.rs`
- [x] `src-tauri/src/commands/window.rs`

## Wave 3：高风险 renderer producer 接入

状态：done for current scope（2026-06-03；窗口类 producer、asset registry、suite package producer、window-listeners resize correction 与 preference storage read/write / console reload producer 小闭环已完成）。

目标：

- 把当前关键 `.catch(() => {})` 或仅 `console.debug` 的位置改成低敏 diagnostic event。
- 优先覆盖窗口创建 fallback、窗口 resize / position sync、asset index stale entry、偏好 reload / migration、套组导入导出失败。
- producer 必须只写摘要，不改变原业务容错行为。

已落地：

- 新增 `src/diagnostics/local-diagnostic-producer.ts`，为 renderer 非全局异常 producer 提供 best-effort 写入 renderer store + native append 的统一入口。
- `src/shell/pet-chat-window.ts` 与 `src/shell/pet-console-window.ts` 在 Tauri 辅助窗口创建失败、fallback 到 browser window 前写入低敏摘要，payload 仅包含窗口 label、view 与可枚举 section。
- `src/pet-app/window-layout-sync.ts` 在保存位置读取、窗口尺寸观察、窗口 layout sync 与初始 reveal 失败时写入低敏摘要，保留原有容错 / 抛错语义。
- `src/pet-app/window-listeners.ts` 在 resize 纠偏失败时写入低敏摘要，payload 仅包含请求尺寸、目标尺寸、缩放和手动 resize 状态。
- `src/bootstrap/default-pet-context.ts` 在 installed asset index 读取失败、单个 stale asset entry 解析失败时写入低敏摘要，payload 不包含 asset path / full local path。
- `src/console/suite-package-actions.ts` 在套组导出打包失败、导出保存取消、导入打开取消、导入内容失败时写入低敏摘要，不记录保存路径或打开路径。
- `src/state/pet-preferences.ts`、`src/state/pet-preferences-storage.ts` 与 `src/state/pet-preferences-service.ts` 新增偏好 storage diagnostics hook，在 stored preferences JSON 解析失败和 preferences 持久化失败时输出低敏摘要，保持默认回退 / 内存快照行为不变。
- `src/console/app.ts` 与 `src/console/app-section-interaction-context.ts` 把 console 初始化、storage event reload 与手动 refresh 中的偏好 storage diagnostics 转为 `surface: "console"` 的 renderer diagnostic event，payload 仅包含 rawLength、suiteCount、galleryItemCount 等低敏数字摘要。
- 目标验证：`npx vitest run src/bootstrap/default-pet-context.test.ts src/console/suite-package-actions.test.ts src/shell/pet-chat-window.test.ts src/shell/pet-console-window.test.ts src/pet-app/window-layout-sync.test.ts src/diagnostics/local-diagnostics.test.ts src/state/pet-preferences.test.ts src/state/pet-preferences-service.test.ts src/console/app-section-interaction-context.test.ts src/console/app.test.ts`。
- 2026-06-03 阶段性验证：`npx vitest run src/state/pet-preferences.test.ts src/state/pet-preferences-service.test.ts src/console/app-section-interaction-context.test.ts src/console/app.test.ts` 通过（101 个相关测试）。

建议入口：

- [x] `src/shell/pet-chat-window.ts`
- [x] `src/shell/pet-console-window.ts`
- [x] `src/pet-app/window-listeners.ts`
- [x] `src/pet-app/window-layout-sync.ts`
- [x] `src/bootstrap/default-pet-context.ts`
- [x] `src/console/suite-package-actions.ts`
- [x] `src/state/pet-preferences.ts`
- [x] `src/state/pet-preferences-storage.ts`
- [x] `src/state/pet-preferences-service.ts`
- [x] `src/console/app.ts`
- [x] `src/console/app-section-interaction-context.ts`

## Wave 4：持久化与导出治理

状态：done for current scope（2026-06-03；本轮不新增跨重启 native 持久化，已明确 retention、导出字段、清除入口，并把 AI chat trace 作为独立低敏分组接入控制台本机诊断导出）。

目标：

- 评估 native diagnostics 是否需要 app data JSON / SQLite 持久化，以覆盖重启后排障。
- 明确 retention、容量、导出字段和清除入口。
- 把 AI chat observability 的 trace export 作为 producer 或分组接入统一本机诊断导出，而不是长期保持孤岛。

已落地：

- 保持当前持久化边界：renderer diagnostics 使用 in-memory + localStorage best-effort recent buffer；native diagnostics 继续使用进程内 ring buffer，不在本轮新增 app data JSON / SQLite 持久化。
- 控制台本机诊断复制 JSON 新增 `retention` 分组，显式标注 renderer / native / AI chat trace 的导出 recent limit 与持久化边界。
- 控制台本机诊断复制 JSON 新增 `aiChatTrace` 独立分组，导出最近 50 条 AI chat action / presence trace；trace store 仍走自身 redaction，不把 provider raw payload、聊天正文或 stream chunk 迁入本机诊断事件。
- 新增 `diagnostics_clear_events` native command、`clearNativeLocalDiagnosticEvents()` adapter 和控制台“清除本机诊断”入口；清除动作会清空 renderer diagnostics、AI chat trace，并 best-effort 清空 native ring buffer。
- 目标验证：`npx vitest run src/diagnostics/local-diagnostics.test.ts src/console/app.test.ts` 与 `cargo test diagnostics --manifest-path src-tauri/Cargo.toml`。

## 长期文档回填

状态：done for current scope（2026-06-03；已新增并更新 `docs/architecture/local-diagnostics.done.md`，并同步 `docs/architecture/INDEX.md`、`docs/architecture/overview.md`、window-listeners producer 与 preference storage producer 边界）。

本路线仍属于 `docs/development/` 的阶段性任务文档，不应长期作为架构事实来源。当前范围稳定后，以下长期边界已同步到 `docs/architecture/`：

- 本机诊断事件模型、redaction contract、renderer / native buffer 边界和 command 名称。
- 哪些模块可以作为 diagnostic producer，以及 producer 只能写低敏摘要的约束。
- AI chat observability 与本机诊断导出的关系：AI chat trace 保持独立 trace store，并作为 `aiChatTrace` 分组并入控制台本机诊断复制 JSON。

## 风险与注意事项

- **诊断递归失败。** 诊断写入必须 best-effort，不能导致应用启动失败或业务流程失败。
- **敏感信息泄露。** 任何新 producer 都必须走统一 redaction；native command wrapper 尤其不能记录原始请求、secret 或完整路径。
- **过度泛化。** 第一阶段只是本机诊断底座，不应变成全量日志平台或复杂查询 UI。
- **ring buffer 不等于持久日志。** 当前 renderer localStorage 与 native 进程内 buffer 只能覆盖最近现场；跨重启 native 排障持久化本轮明确暂不新增，后续只有在实机反馈证明需要时再单开任务。
- **测试绿不等于实机完整。** 控制台复制 native diagnostics 仍需要后续在 Tauri dev / production app 中做人工 smoke。
