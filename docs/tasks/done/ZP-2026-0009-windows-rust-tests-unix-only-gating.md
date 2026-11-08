ID: ZP-2026-0009
Kind: bug
Priority: P3
Title: Windows Rust 测试套件使用未门控的 Unix 专属 API
Owner: qzq
Created: 2026-09-01
Updated: 2026-10-25
Scope: ci-rust-tests
Source: issue-migration
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/development/done/2026-09-01-dcomp-gate-pr-review-fixes-and-windows-validation.md, docs/material/reports/pi-windows-x64-webview-e2e-acceptance-2026-10-21.md

# Windows Rust 测试套件使用未门控的 Unix 专属 API

## 收尾记录与当前结论（2026-10-25）

本任务记录的 Windows Rust 测试目标因未门控 Unix API 而无法编译的问题已修复，移入 `done/`。

- 修复提交 `ce118239`（2026-10-11）将 AI 测试中的运行时 `if cfg!(unix)` 改为编译期 `#[cfg(unix)]` / `#[cfg(windows)]` 分支，避免 Windows 编译 Unix 专属代码。
- 当前 `src-tauri/src/commands/ai/tests.rs` 的 Unix 权限断言已门控；`src-tauri/src/commands/hatch_tasks/tests.rs` 按平台导入 `ExitStatusExt`，符号链接调用也按平台门控。
- [2026-10-21 Windows WebView 验收报告](../../material/reports/pi-windows-x64-webview-e2e-acceptance-2026-10-21.md)记录了实际 `cargo test` 执行结果：486 通过、7 忽略、10 失败。测试已进入执行阶段，支持原编译缺陷已解除的判断。

**关闭边界**：这不等于 Windows Rust 全量测试已通过。报告中的 10 项失败均为创建符号链接时返回 `ERROR_PRIVILEGE_NOT_HELD (1314)`；后续 Windows 全量验收仍需具备符号链接权限的测试环境并重新执行。本轮只核对现有代码与已登记证据，没有重新运行 Windows 测试，也没有更改开发者模式或系统权限。

## 原始现象（2026-09-01）

在 Windows target 下编译 Rust 测试目标（`cargo test` 或 `cargo check --tests --target x86_64-pc-windows-*`）失败，共 7 处错误：

- `src-tauri/src/commands/ai/tests.rs`：`std::os::unix` 专属 API（`Permissions::from_mode`、`Permissions::mode`、`ExitStatus::from_raw` 等）。
- `src-tauri/src/commands/hatch_tasks/tests.rs`：`std::os::unix` 模块引用。

库本体（`cargo check`）在 Windows 下编译正常，仅 `#[cfg(test)]` 代码受影响。该缺口与 origin/main 完全一致（2026-09-01 核对），不是 DComp gate PR 引入的回归。

## 当时的缓解（截至 2026-09-22）

- Rust 单测固定在 macOS/Linux 执行；Gitea Actions 的 `macos-compile` job 会运行 `cargo test`。
- Windows 原生 runner 的 `windows-compile` job 使用 MSVC 工具链运行 `cargo check`、single_instance 测试与 NSIS 打包；2026-09-22 起 runner 退役、job 改为仅 `workflow_dispatch` 手动触发，常规跨平台替代手段是 macOS/Linux 上的 `cargo check --target x86_64-pc-windows-gnu`。

## 原修复方向（已由后续工作承接）

- 把上述测试文件里的 Unix 专属断言拆进 `#[cfg(unix)]` 子模块，或改用跨平台等价断言（如以 `std::fs::set_permissions` + 平台无关断言替代 `from_mode`）。
- 当时计划独立修复，不与 DComp gate PR 混合；对应编译限制已解除，见上方当前结论。

## 关联

- 发现于 DComp gate PR 的 Windows 交叉检查：`docs/development/done/2026-09-01-dcomp-gate-pr-review-fixes-and-windows-validation.md`。
