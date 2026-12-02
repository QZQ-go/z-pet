ID: ZP-2026-0191
Kind: bug
Priority: P1
Title: 修复桌面 AI 设置加载与跨窗口写入
Owner: qzq
Created: 2026-12-01
Updated: 2026-12-01
Scope: ai-settings, user-profile, tauri-ipc
Source: 本机 AI 设置加载失败与 2026-12-01 脱敏诊断
Related: ZP-2026-0188, ZP-2026-0181, ZP-2026-0139, ZP-2026-0093

# 修复桌面 AI 设置加载与跨窗口写入

## 现象与修复

原有设置文件可解析，凭据文件也可读取。并发写保护引入的 `plugin:store|entries` 在生产配置窗口没有权限，启动时重读已存在的设置仍会失败。诊断在两层错误处理中使用了不同字段名，掩盖了具体失败阶段。再次失败时页面复用同样的错误状态，用户看不到重试结果。旧的验收 overlay 单独放行了 `entries`，因此仅在主窗口测试可能漏掉此回归。

AI 设置和首启记录经宿主固定路径命令读写 `ai-settings.json`。提交前核对基线，原子替换成功后通知其他窗口重读。路径和文件格式沿用原有合同。凭据仍由独立的原生接口访问。移除 AI 验收专用的 store overlay，手动重试显示进行中、超时或失败状态，并记录固定的脱敏阶段。

## 验收证据

- 2026-12-01 macOS Apple Silicon 隔离 WebView。运行 `npm run ops:ai-release-e2e -- --action cross-window,fault-seed,fault-load-timeout,fault-settings-read-denied,fault-settings-write-denied,fault-restart-consistent`，六个场景共 86 项应用断言通过。真实控制台冷启动读回配置，聊天窗口在设置提交后自动读到新选模。实测读取拒绝、写入拒绝及重试反馈，验证写入失败后保留原文件。使用临时 profile、本地模拟服务与测试凭据。原始脱敏回执留在本机，可从 `local/e2e/ai-release-e2e/2026-12-01T05-26-39-068Z/report.json` 查看。
- 浏览器使用生产控制台和隔离测试数据。2026-12-01 以 AI 设置为入口，在 1100×760、820×620、560×420（DPR 1）查看失败、重试和恢复状态。三档横向溢出均为 0px，键盘触发和焦点恢复通过。
- `npm test`、`npm run build`、`npm run docs:check` 和 `cargo test --manifest-path src-tauri/Cargo.toml --lib` 通过。本轮桌面实测范围为 macOS。

## 合入与回滚

前端和宿主的 IPC 改动需随同一版本交付。合入前在 PR 中列出权限与设置写入范围，按仓库约定由维护者人工确认。若固定路径读取在发布环境产生回归，以最近一个可正常加载 AI 设置的完整构建整体回滚。设置和凭据文件无需执行迁移。现行契约见 [AI 设置架构](../../architecture/ai/ai-provider-configuration.done.md#设置文件的写入与外部接纳zp-2026-0139) 和 [用户 profile 存储](../../architecture/state/user-profile-storage.done.md)。
