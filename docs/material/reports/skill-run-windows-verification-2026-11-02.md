# skill_run Windows x64 实测（2026-11-02）

ZP-2026-0158 B 的 Windows 实测证据。目标是在真实 Windows x64 主机上运行 `skill_run` 相关的 Rust 测试，而不是以 macOS 通过代替。

## 环境与准备

- 主机：QZQ-BRO（Windows，组网 `100.66.1.5`），`cargo 1.95.0` / `rustc 1.95.0`，Visual Studio 2022 Build Tools 可用，磁盘空闲约 463 GB。
- 源码：`git archive --format=tar.gz dev` 打包当前分支（提交 `7cbf79de`），经 scp 传到 `C:\zpet-test\`，Windows `tar -xzf` 解压。一个含中文文件名的 product 文档因 Windows bsdtar 编码问题未解出，与 Rust 测试无关。
- 随包 Node：`src-tauri/binaries/` 被 gitignore 且本机无 Windows 二进制；从 nodejs.org 取 `v24.21.0/node-v24.21.0-win-x64.zip`（经本机 7890 代理，36 MB），解出 `node.exe`（93,580,104 字节）放到 `src-tauri\binaries\zpet-node-x86_64-pc-windows-msvc.exe`，与 runtime manifest 要求的 24.21.0 一致。
- `resources/pi` 被 gitignore，`tauri-build` 要求该路径存在，因此创建空目录作占位（仅影响 Pi worker 测试，不影响 `skill_run`）。

## 结果

`cargo test --lib skill_run`（真实 Windows x64，随包 Node 实际执行）：

```
running 8 tests
skill_run_rejects_stale_revisions_and_missing_resources ... ok
skill_run_executes_a_synthetic_skill_with_the_managed_node ... ok
skill_run_consumes_workspace_handoff_inputs ... ok
skill_run_executes_global_sources_only_after_discovery_is_enabled ... ok
attached_chat_image_feeds_the_managed_skill_run ... ok
skill_run_serves_imported_copies_and_multiple_pet_suites ... ok
skill_run_stops_when_the_task_stops_living ... ok
skill_run_reports_missing_managed_python_and_timeouts ... ok
test result: ok. 8 passed
```

覆盖：中文与空格路径的合成 Skill 真实执行、workspace handoff inputs、`authoring_attach_image` → `skill_run` 端到端、global 源、导入副本与多宠 suite 快照、超时/取消/存活轮询、受管 Python 缺失的诚实降级。Windows 上的进程终止、进程树回收与路径处理在测试中真实运行。

补充执行 `npm install`（152 包）与 `npm run build:pi`（Pi 1.3.0，36 包）后，Windows 侧完整结果：

- `cargo test --lib`：**561 passed / 0 failed / 7 ignored**（全量通过，含此前依赖 `resources/pi` 的 Pi worker 测试）。
- `npm test`：**380/380 测试文件通过**（5371 个测试）。首次全量运行时 `ops/sync-pet-production-skill.test.mjs` 曾报 1 个失败，该文件单独重跑 18/18 通过，第二次全量 380/380 通过——判定为并行负载下的偶发，不作为 Windows 缺陷。

与 macOS 本机对照：macOS `cargo test --lib` 553 通过（差异为 `#[cfg(unix)]` 平台专属用例），`npm test` 5371 通过。

## 边界

- 本实测证明 `skill_run`、附件交接链与全量 Rust/前端测试在 Windows x64 真实可用；未覆盖桌面 GUI 与已打包安装程序的发行形态，那属于 E 的双平台发行验收。
- 未声称增加 OS 级文件沙箱：Windows 仍使用现有命令权限与进程监管，与 macOS 行为一致，不新增隔离承诺。
- Windows 测试目录保留在 `C:\zpet-test`（源码 + 官方 Node 24.21.0），可供 E 复用。
