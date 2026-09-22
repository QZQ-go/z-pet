ID: ZP-2026-0009
Kind: bug
Priority: P3
Title: Windows Rust 测试套件使用未门控的 Unix 专属 API
Owner: qzq
Created: 2026-09-01
Updated: 2026-09-22
Scope: ci-rust-tests
Source: issue-migration
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/development/done/2026-09-01-dcomp-gate-pr-review-fixes-and-windows-validation.md

# Windows Rust 测试套件使用未门控的 Unix 专属 API

## 现象

在 Windows target 下编译 Rust 测试目标（`cargo test` 或 `cargo check --tests --target x86_64-pc-windows-*`）失败，共 7 处错误：

- `src-tauri/src/commands/ai/tests.rs`：`std::os::unix` 专属 API（`Permissions::from_mode`、`Permissions::mode`、`ExitStatus::from_raw` 等）。
- `src-tauri/src/commands/hatch_tasks/tests.rs`：`std::os::unix` 模块引用。

库本体（`cargo check`）在 Windows 下编译正常，仅 `#[cfg(test)]` 代码受影响。该缺口与 origin/main 完全一致（2026-09-01 核对），不是 DComp gate PR 引入的回归。

## 当前缓解

- Rust 单测固定在 macOS/Linux 执行；Gitea Actions 的 `macos-compile` job 会运行 `cargo test`。
- Windows 原生 runner 的 `windows-compile` job 使用 MSVC 工具链运行 `cargo check`、single_instance 测试与 NSIS 打包；2026-09-22 起 runner 退役、job 改为仅 `workflow_dispatch` 手动触发，常规跨平台替代手段是 macOS/Linux 上的 `cargo check --target x86_64-pc-windows-gnu`。

## 后续修复方向

- 把上述测试文件里的 Unix 专属断言拆进 `#[cfg(unix)]` 子模块，或改用跨平台等价断言（如以 `std::fs::set_permissions` + 平台无关断言替代 `from_mode`）。
- 修复应走独立小 PR，不与 DComp gate PR 混合；修复后 Windows 才能直接 `cargo test`。

## 关联

- 发现于 DComp gate PR 的 Windows 交叉检查：`docs/development/done/2026-09-01-dcomp-gate-pr-review-fixes-and-windows-validation.md`。
