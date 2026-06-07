# Hatch Tasks Command Decomposition Roadmap

> 类型：development task plan
> 创建日期：2026-06-06
> 状态：done for current scope
> 长期事实源：`docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md`、`docs/product/Hatch一键生成桌宠产品说明.md`、`docs/design/hatch-generation-ui-design.md`、`docs/architecture/codebase-organization.done.md`
> 目标代码：`src-tauri/src/commands/hatch_tasks.rs`、`src-tauri/src/commands/hatch_tasks/`

## 完成摘要

当前 scope 已在 `codex/hatch-tasks-command-decomposition` 中完成：

- `hatch_tasks.rs` 已收窄为 Tauri command facade、native task service 入口和少量共享 run JSON 读写 helper。
- `src-tauri/src/commands/hatch_tasks/` 已拆出 constants、diagnostics、snapshot、task_root、reference、executor、pipeline、markers、package、cleanup 和 tests 模块。
- 测试已迁移到 `src-tauri/src/commands/hatch_tasks/tests.rs`，按 reference staging、executor / pipeline、snapshot / path safety、cleanup / package 和 diagnostics contract 分组。
- command 名称、参数、renderer-facing snapshot v1 JSON shape、低敏策略、路径安全、cleanup policy、package opaque id 和 CLI executor 边界保持不变。
- 长期架构落点已回填到 `docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md` 与 `docs/architecture/codebase-organization.done.md`。

## 背景

`src-tauri/src/commands/hatch_tasks.rs` 当前约 3470 行，其中生产实现约 2082 行、内联测试约 1388 行。它是 App 内 Hatch authoring pipeline 的 native command 边界，负责 App 私有 task root、queued run 准备、CLI executor、后台 pipeline、cancel / progress marker、package review bytes、cleanup 和路径安全。

该文件的长期职责在 `docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md` 中已经清楚：renderer 只消费低敏 task snapshot 和 package review bytes，不能直接读取 run folder、provider payload、prompt 原文、明文凭据或 `.zpet` 本机路径。

当前代码问题不是边界不清，而是边界内的实现已经集中到一个 native command 文件中。继续增长会让后续 sidecar 替换、cancel/progress marker 调整、cleanup policy 或 package review 行为都牵连整份文件。

## 目标

- 把 `hatch_tasks.rs` 收窄为 Tauri command facade 和 Hatch task native boundary 的组合入口。
- 将 task snapshot、task root / path safety、run preparation、CLI executor、pipeline state / progress / cancel marker、cleanup、package opening 和 diagnostics 拆成可命名模块。
- 保持 renderer-facing `z-pet-hatch-task-snapshot` v1 contract 不变。
- 保持 command 名称、参数、返回 JSON shape、低敏策略和安全限制不变。
- 为后续可能的 sidecar executor 留出清晰替换点，但本任务不接入 sidecar。

## 非目标

- 不改变 Hatch 产品流程、Lab UI、任务状态、retry action、cleanup policy 或 package review 行为。
- 不改变 `zpet-hatch` CLI 参数、执行顺序、环境变量或 provider credential refs。
- 不新增 sidecar 服务、端口、本地 daemon 或 provider 原始事件流。
- 不改变 snapshot format / version、低敏字段、package opaque id 或 taskId 语义。
- 不让 renderer 读取 run dir、prompt、provider payload、明文凭据、package 本机路径或 App 私有文件路径。
- 不修改 `tools/z-pet-tool` 子模块。

## 目标模块形态

建议形成下面的局部模块：

```text
src-tauri/src/commands/hatch_tasks.rs
src-tauri/src/commands/hatch_tasks/
  mod.rs
  executor.rs
  pipeline.rs
  snapshot.rs
  task_root.rs
  reference.rs
  package.rs
  cleanup.rs
  markers.rs
  diagnostics.rs
  tests.rs
```

说明：

- `hatch_tasks.rs` 或 `hatch_tasks/mod.rs` 保留 `#[tauri::command]` 表面。
- `executor.rs` 承接 `HatchTaskExecutor` trait、`CommandHatchTaskExecutor` 和 CLI child wait / cancel polling。
- `pipeline.rs` 承接 start pipeline、background thread、stage order 和 in-flight guard。
- `snapshot.rs` 承接 task snapshot、status phase、progress、failure、retry action 和 artifact projection。
- `task_root.rs` 承接 App data task root、taskId、safe path、run dir / package output resolve。
- `reference.rs` 承接 create request、reference image staging、mime / sha256 / symlink / size guard。
- `package.rs` 承接 open package、package artifact id、package output resolve。
- `cleanup.rs` 承接 cleanup whitelist、retry cleanup 和 transient file removal。
- `markers.rs` 承接 cancel / progress / pipeline-state marker read/write。
- `diagnostics.rs` 承接 low-sensitivity command diagnostics。

## 建议波次

### Wave 0：Module Skeleton 与 Public Facade

目标：

- 新建 `src-tauri/src/commands/hatch_tasks/` 模块目录。
- 移动最小共享常量、类型和纯 helper。
- 保持 command registration 和 `cargo test commands::hatch_tasks` 稳定。

验收：

```text
cd src-tauri && cargo test commands::hatch_tasks
cd src-tauri && cargo check
```

### Wave 1：Snapshot Contract

优先拆出：

- `TASK_SNAPSHOT_FORMAT` / version；
- `build_task_snapshot_with_status_override()`；
- `artifact_snapshot()`；
- status phase / progress / failure / retry action helpers；
- completed jobs、missing required slot、failed required slot helper。

边界：

- 不改变 snapshot v1 JSON shape。
- 不改变 failed、needs-review、cancelled、completed 和 retry action 推导。

### Wave 2：Task Root、Run Dir 与 Path Safety

优先拆出：

- App local data task root；
- task id create / validate / safe segment；
- run dir / status run dir / task dir resolve；
- package output resolve；
- symlink rejection 和 path-inside-root guard。

边界：

- 不扩大 `runDir` debug 参数能力。
- 不返回 App 私有绝对路径。
- 不允许相对路径、路径逃逸、symlink run file 或非 `.zpet` package path。

### Wave 3：Create Request 与 Reference Staging

优先拆出：

- create request parsing；
- pet name / profile id / reference snapshot；
- local reference source resolution；
- file MIME、size、SHA-256 和 staging copy；
- queued run manifest / jobs / placeholder write。

边界：

- 不改变 reference max bytes、allowed MIME、hash shape 或 source path redaction。
- 不启动 provider、不读取凭据、不执行 CLI。

### Wave 4：Executor 与 Pipeline

优先拆出：

- `HatchTaskExecutor` trait；
- command executor environment / credential env injection；
- stage runner；
- child wait loop 和 cancel marker polling；
- background pipeline thread、stage order、in-flight task guard。

边界：

- 不改变 `generate -> bgremove -> qa -> package` 顺序。
- 不改变 Hatch credential refs 或 env var names。
- 不改变 cancellation best-effort kill 和后续 stage 阻断语义。

### Wave 5：Markers、Retry、Cleanup 与 Package Open

优先拆出：

- pipeline-state / progress / cancel marker read/write；
- retry slot / rerun QA / repackage cleanup；
- cleanup whitelist；
- package bytes open 和 artifact id。

边界：

- 不改变 cleanup 保留 / 删除列表。
- 不改变 package max bytes、opaque id 或 package bytes response。
- 不改变 retry 不启动 provider 的限制。

### Wave 6：测试迁移

目标：

- 生产模块稳定后，把测试按 snapshot、path safety、reference staging、executor/pipeline、cleanup/package 拆分。
- 保留 command facade smoke。

边界：

- 不删除覆盖。
- 不把测试迁移和 Hatch 行为变化混在同一提交。

## 验证

每个波次至少运行：

```text
cd src-tauri && cargo test commands::hatch_tasks
cd src-tauri && cargo check
```

涉及 renderer runner 或 Lab UI contract 时额外运行：

```text
npx vitest run src/hatch/hatch-generation-task.test.ts src/hatch/hatch-tauri-task-runner.test.ts src/lab/app.test.ts
npm run build
```

如果触及 `zpet-hatch` CLI 参数或 task snapshot 与工具链约定，应额外在子模块内验证对应工具链测试，但本路线默认不修改 `tools/z-pet-tool`。

## 完成标准

- `hatch_tasks.rs` 不再承接 snapshot、path safety、executor、pipeline、cleanup 和 package open 的完整实现。
- Native Hatch command facade 可以用一段话说明为“解析 command 参数、解析 opaque taskId、调用 Hatch task service 并返回低敏 snapshot / package bytes”。
- 后续 sidecar 只需要替换 executor / pipeline 后端，不需要改 renderer-facing snapshot contract。
- 长期代码地图稳定后，回填 `docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md` 和 `docs/architecture/codebase-organization.done.md`。
