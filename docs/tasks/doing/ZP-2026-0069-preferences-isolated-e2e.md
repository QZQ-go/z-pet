ID: ZP-2026-0069
Kind: maintenance
Priority: P1
Title: Preferences 隔离 E2E 验收
Owner: qzq
Created: 2026-09-22
Updated: 2026-09-22
Scope: preferences, e2e, tauri, test-profile

来源：ZP-2026-0067 Wave 4 验收项拆分。

## 背景

ZP-2026-0067 已交付 AppLocalData preferences repository（canonical `state/preferences.json`、revision/CAS、legacy 候选迁移、备份 port 化、imports 事务 journal）。其 Wave 4 验收中的"隔离数据根 E2E"需要独立的 Tauri 多构建编排基建，从该任务拆出单独立项。

## 目标

1. **test profile 注入**：test-only 应用 identifier 生成隔离的 Tauri AppLocalData 与 WebView profile；不得通过生产环境变量把真实 `com.qzq.zpet` profile 重定向到任意路径。隔离必须同时覆盖 preferences、pet-images、AI settings、窗口状态、诊断、凭据和 WebView profile。
2. **debug / packaged 交替**：同一 test profile 下分别启动 Tauri debug origin 与 packaged origin，各自修改并重启后读取相同 revision 与相同 active suite / suite library；验证 canonical 不因 origin 变化分裂。
3. **browser sandbox 隔离**：纯 Vite 页面（`npm run dev`）读写只落在 `z-pet:preferences:sandbox*`，不触碰真实 AppLocalData（可用目录快照对比验证）。
4. E2E 全程不接触用户实际 `com.qzq.zpet` 目录、图片、AI settings、窗口状态、诊断、凭据或 WebView profile。

## 实施要点

- 基建：`tauri-driver`/WebView 远程调试或 CDP 编排脚本放 `ops/`；release 构建产物与 debug 构建用同一 test identifier。
- 断言机器可读：revision、activeSuiteId、suite 数量、canonical 文件路径（相对 root）。
- 失败输出低敏（不打印绝对路径或正文）。

## 验收标准

- [ ] 同一 test profile 下 debug 与 packaged 交替启动、各自提交并重启后 revision 单调且内容一致。
- [ ] 纯浏览器 sandbox 与真实 AppLocalData 完全隔离（目录快照不变）。
- [ ] E2E 脚本纳入 `ops/` 并可重复执行；测试 profile 全隔离，不触碰真实用户数据。

## 当前交接摘要

（暂无）
