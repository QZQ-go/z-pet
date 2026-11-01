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

`cargo test --lib` 全量：**550 passed / 11 failed / 7 ignored**。11 个失败全部是 `pi_transport::tests::bundled_*`（8 个）与 `history_integration_tests::actual_pi_worker_*`，原因是 `resources/pi` 只有空占位目录（Pi worker 的 36 个 npm 包未构建），属于环境准备缺口而非 Windows 代码缺陷；在 macOS 上这些测试同样依赖 `npm run build:pi` 产物。

## 边界

- 本实测只证明 `skill_run` 与附件交接链在 Windows 真实可用；Pi worker 相关测试需要在 Windows 上执行 `npm install && npm run build:pi` 后重跑，留给 E 的双平台发行验收一次完成。
- 未声称增加 OS 级文件沙箱：Windows 仍使用现有命令权限与进程监管，与 macOS 行为一致，不新增隔离承诺。
