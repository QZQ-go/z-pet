# Local Diagnostics Foundation Roadmap

> 类型：development task plan
> 创建日期：2026-06-02
> 状态：active
> 关联背景：AI chat observability 已补上局部 flight recorder，但项目级开发 / 排障仍缺 renderer 全局异常、native 侧本机事件和非 AI 模块诊断入口。

## 背景

`docs/development/ai-chat-observability-and-diagnostics.md` 已经让 AI 聊天动作链路从“靠截图和 DevTools 猜”前进到“可复制 trace”。但该路线刻意只覆盖 AI chat action / presence，不承担项目级日志系统。

当前仍存在这些开发排障短板：

- renderer 的 `window.error` / `unhandledrejection` 没有统一本机记录；
- Tauri / Rust 侧没有结构化本机诊断入口，启动和 command 失败通常只返回字符串或写 `eprintln!`；
- 非 AI 高风险模块，如窗口恢复、偏好迁移、asset store、套组导入导出、图库素材解析，尚无统一低敏诊断事件模型；
- 用户或开发者复制诊断时仍容易拿不到 native 侧上下文。

本路线目标是补一个小型本机诊断底座，不把产品改成完整日志平台。

## 目标

- renderer 全局异常能进入本机诊断 ring buffer。
- native / Tauri 能保存低敏结构化诊断事件，并可由前端复制。
- 控制台提供统一“复制本机诊断”入口，不要求打开 DevTools。
- 所有诊断遵守低敏 redaction，不保存 API key、Authorization、provider raw payload、完整本机路径或 secret-like value。
- 为后续高风险模块逐步接入 producer 留出稳定事件模型。

## 非目标

- 不做远程遥测或自动上传。
- 不记录 provider 原始请求 / 响应体、raw stream chunk 或用户完整聊天内容。
- 不把所有 `console.log` 迁移成日志平台。
- 第一阶段不重构所有 Tauri command 错误处理。
- 第一阶段不保证跨重启持久化；renderer 侧仍是 localStorage best-effort，native 侧仍是进程内 ring buffer。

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

redaction 规则：

- secret-like key：`apiKey`、`authorization`、`token`、`secret`、`credential`、`password`；
- secret-like value：`Bearer ...`、`sk-...`；
- 本机路径：`/Users/`、`/home/`、Windows drive path；
- stack 只保留前几行，并逐行脱敏。

## Wave 1：最小本机诊断底座

状态：done（2026-06-02）。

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

验证：

```bash
npx vitest run src/diagnostics/local-diagnostics.test.ts
cargo test diagnostics --manifest-path src-tauri/Cargo.toml
npm run build
```

## Wave 2：Tauri command 失败摘要

状态：planned。

目标：

- 为高风险 native command 记录 command name、duration、result、error kind 与低敏 reason。
- 优先覆盖 app data asset、suite package、chat database、credential / AI native request、window commands。
- 不记录完整输入 payload，不记录文件完整路径，不记录 credential。

建议入口：

- `src-tauri/src/commands/app_data_assets.rs`
- `src-tauri/src/commands/suite_package.rs`
- `src-tauri/src/commands/chat_database.rs`
- `src-tauri/src/commands/ai.rs`
- `src-tauri/src/commands/window.rs`

## Wave 3：高风险 renderer producer 接入

状态：planned。

目标：

- 把当前关键 `.catch(() => {})` 或仅 `console.debug` 的位置改成低敏 diagnostic event。
- 优先覆盖窗口创建 fallback、窗口 resize / position sync、asset index stale entry、偏好 reload / migration、套组导入导出失败。
- producer 必须只写摘要，不改变原业务容错行为。

建议入口：

- `src/shell/pet-chat-window.ts`
- `src/shell/pet-console-window.ts`
- `src/pet-app/window-listeners.ts`
- `src/pet-app/window-layout-sync.ts`
- `src/bootstrap/default-pet-context.ts`
- `src/console/suite-package-actions.ts`

## Wave 4：持久化与导出治理

状态：planned。

目标：

- 评估 native diagnostics 是否需要 app data JSON / SQLite 持久化，以覆盖重启后排障。
- 明确 retention、容量、导出字段和清除入口。
- 把 AI chat observability 的 trace export 作为 producer 或分组接入统一本机诊断导出，而不是长期保持孤岛。

## 风险与注意事项

- **诊断递归失败。** 诊断写入必须 best-effort，不能导致应用启动失败或业务流程失败。
- **敏感信息泄露。** 任何新 producer 都必须走统一 redaction；native command wrapper 尤其不能记录原始请求、secret 或完整路径。
- **过度泛化。** 第一阶段只是本机诊断底座，不应变成全量日志平台或复杂查询 UI。
- **ring buffer 不等于持久日志。** 当前 renderer localStorage 与 native 进程内 buffer 只能覆盖最近现场；跨重启排障需 Wave 4 再做。
- **测试绿不等于实机完整。** 控制台复制 native diagnostics 仍需要后续在 Tauri dev / production app 中做人工 smoke。
