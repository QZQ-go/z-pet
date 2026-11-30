ID: ZP-2026-0189
Kind: bug
Priority: P2
Title: Pi 运行时资源构建的并发安全
Owner: qzq
Created: 2026-11-30
Updated: 2026-11-30
Scope: pi-runtime-build
Source: 2026-11-30 开发环境隐患调查
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: ops/pi/build-runtime.mjs, ops/pi/build-runtime.test.mjs, src-tauri/tauri.conf.json, docs/architecture/ai/pi-execution-layer.done.md

# Pi 运行时资源构建的并发安全

## 当前交接摘要

同一资源目录的构建已使用跨进程锁串行化。发布前校验 staging，发布失败时恢复旧目录。macOS 门禁和 Windows x64 四进程并发构建已通过。

## 目标

让多个构建同时写入同一个 Pi 资源输出目录时，结果保持一致且可用。并发构建应有明确的串行化行为，不得互相删除对方的目标目录或 staging 文件，也不得留下缺失、混合或部分写入的运行时资源。

## 开工基线（2026-11-30）

- `ops/pi/build-runtime.mjs` 以 `${destination}.building-${process.pid}` 创建 staging 目录。相同进程对同一输出目录并发调用时会竞争同一个 staging 路径。
- 产物完成后，脚本先递归删除现有目标目录，再将 staging 目录改名到目标路径。多个进程可同时操作同一个目标目录，当前实现没有跨进程互斥，也没有保证读者始终能看到一份完整的目标资源。
- `src-tauri/tauri.conf.json` 的 `beforeDevCommand` 每次开发启动都会运行 `npm run build:pi`。多个开发启动同时发生时会竞争 `src-tauri/resources/pi`。
- 2026-11-30 Windows 本机调查中，对同一输出目录并发执行 4 次 `buildRuntime`，连续 8 轮均出现失败。每轮 3 次调用因 staging 创建时 `EEXIST` 或写入时 `ENOENT` 失败。原始终端输出未持久化，后续应以新增自动化回归固定此行为。
- 同日另以正在运行的 Pi worker 使用输出目录后执行构建，构建成功。现有证据确认的是并发构建竞态，尚未确认 12:05 的 `EPERM` 由运行中的 Pi Node 引起。
- 现有 `ops/pi/build-runtime.test.mjs` 覆盖拒绝替换无 Pi manifest 的目录，没有覆盖同目标并发构建。

## 验收标准

- 同一进程中并发构建同一个目标目录时，不发生 staging 路径碰撞，也不产生损坏产物。
- 多个独立进程同时构建同一个目标目录时有确定行为，建议按目标目录串行化。所有正常完成的调用结束后，目标目录包含一份完整、manifest 哈希与文件长度均匹配的运行时资源。
- 构建失败或并发竞争不能删除最后一份有效目标资源。锁或提交阶段失败时，应返回可诊断错误，并保留完整的旧产物。
- 回归覆盖 staging 写入失败、目标目录提交失败及并发结束后的 staging 清理。对不含 Pi runtime manifest 的目录仍保持拒绝覆盖。
- Windows 至少覆盖独立进程并发写入同一临时目标目录，避免只验证同进程 Promise 竞争。
- `npm test`、`npm run build`、`npm run docs:check` 通过。

## 计划分步交付

1. 为同一目标目录选择跨进程安全的互斥方案，明确锁冲突、超时和异常退出后的恢复行为。
2. 调整构建提交顺序，确保新产物完整写入并验证后才替换目标资源，同时保留现有目录安全检查。
3. 为同进程与独立进程竞争增加回归测试，并覆盖失败时旧产物可用及 staging 可回收。
4. 按门禁运行测试、构建和文档检查。若输出替换语义变化影响 Pi 构建事实，再同步更新 Pi 执行层架构文档。

## 范围边界

本任务处理 Pi runtime 输出目录的并发构建安全。12:05 的 `EPERM` 具体来源仍待原始现场证据确认，不作为本任务实现正确性的前提。Tauri watcher 的触碰来源和宿主异常退出后的 WebView2 进程清理属于独立调查范围。

## 收尾记录（2026-11-30）

- `ops/pi/build-runtime.mjs` 使用 Node 自带 SQLite 的写事务锁定同一输出目录，冲突时异步等待至多 60 秒，连接关闭或进程退出时释放。文件写入和 manifest 校验完成后才移动旧目录。发布失败时回滚，异常退出时由下次构建恢复和清理，未识别的工作目录和缺少 Pi manifest 的非空输出目录均拒绝覆盖。
- `ops/pi/build-runtime.test.mjs` 覆盖同进程和独立进程各四路并发、锁打开失败、staging 写入失败、发布移动失败、进程中断和遗留 staging 清理。恢复覆盖目标缺失和仅有空目录两种情况。回归逐文件比较 manifest 的路径、长度和 SHA-256。
- macOS Apple Silicon、Node 24.22.3 的 `npm test` 通过 433 个文件、6,193 项测试，跳过 1 项。`npm run build` 和 `npm run docs:check` 通过。
- Windows 11 x64（build 26300、Node 24.22.3）运行 `npm test -- ops/pi/build-runtime.test.mjs --maxWorkers=1`，17 项全部通过。另在含空格的同一临时输出路径并发运行四个 `node ops/pi/build-runtime.mjs --out-dir <目录>`，均以 0 退出。最终目录精确包含 54 个文件，manifest 所列长度和 SHA-256 全部匹配，随包 Node 自报 24.21.0，工作目录只剩标记和锁文件。验证目录已清理。
- 两次目录改名之间存在短暂的路径空窗。若进程在此时退出，完整旧产物保留在 `<输出目录>.build/previous`，下次构建取得锁后恢复。已同步到 [Pi 执行层资源架构](../../architecture/ai/pi-execution-layer.done.md#资源与许可)。
