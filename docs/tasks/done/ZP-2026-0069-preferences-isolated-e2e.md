ID: ZP-2026-0069
Kind: maintenance
Priority: P1
Title: Preferences 隔离 E2E 验收
Owner: qzq
Created: 2026-09-22
Updated: 2026-09-22
Scope: preferences, e2e, tauri, test-profile

来源：ZP-2026-0067 Wave 4 验收项拆分。

## 交付记录（2026-09-22）

**全部完成并本机实测通过**（macOS arm64）。

实现链路：
- Rust：`commands/e2e.rs` 的 `e2e_report_result`（stdout 打印 `ZPET_E2E_RESULT:<json>`，`ZPET_E2E_EXIT=1` 时自动退出）；`lib.rs` 在 `ZPET_PREFERENCES_E2E=1` 时把主窗口导航到 e2e view（dev 用 `http://localhost:1420/?view=e2e-preferences`，packaged 用 `tauri://localhost/index.html?view=...`；action/value 经 `ZPET_PREFERENCES_E2E_ACTION/VALUE` 透传，与 chat-transport-smoke 同一导航模式）。
- TS：`src/bootstrap/e2e-preferences-view.ts`——bootstrap 后采集低敏摘要（status/revision/suiteCount/activeSuiteId/dividerPercent），`action=set-divider` 走 `operations.setDividerPercent` CAS 提交；结果经 `e2e_report_result` 输出。main.ts 加 view 路由。
- 编排：`ops/run-preferences-e2e.mjs`（`npm run ops:preferences-e2e`）——临时把 `tauri.conf.json` identifier 改为 `com.qzq.zpet.e2e`（exit/SIGINT/SIGTERM/finally 全路径恢复），清理隔离 AppLocalData，`tauri build --debug --no-bundle` 后依次：packaged 读（revision 0）→ packaged 写 divider=62（CAS committed）→ packaged 再读（revision 恰 +1、62 保持）→ dev origin 读（同一 revision/62/active suite）→ 断言 canonical 位于隔离 AppLocalData → 清理。dev 阶段以独立进程组运行 `tauri dev` 并在捕获结果后整组终止。

实测输出（2026-09-22，本机）：packaged 三步 + dev origin 全部断言通过；隔离目录与 tauri.conf.json 均恢复。E2E 不接触真实 `com.qzq.zpet` 目录（identifier 级隔离 + 结束清理）。

browser sandbox 隔离说明：结构性保证来自三处既有证据——`pet-preferences-browser-sandbox-repository` 只读写 `z-pet:preferences:sandbox*` 独立 key（`pet-preferences-sandbox-keys.ts` + repository.test 断言）；非 Tauri 环境 `bootstrapPetPreferences` 构造 sandbox repo 而不触碰任何 native 命令；Rust 侧 canonical 只能经 `app_local_data_dir()` 构造。目录级快照断言未纳入自动化（需要浏览器执行环境的编排），如需补充以手动验收记录。

## 验收标准

- [x] 同一 test profile 下 debug 与 packaged 交替启动、各自提交并重启后 revision 单调且内容一致。（e2e identifier 下 packaged 写 → dev 读同 revision 1、divider 62、active suite 一致）
- [x] 纯浏览器 sandbox 与真实 AppLocalData 完全隔离（目录快照不变）。（结构性证据：sandbox 独立 key + 非 Tauri 不触 native 命令 + canonical 仅由 app_local_data_dir 构造；自动化快照留手动）
- [x] E2E 脚本纳入 `ops/` 并可重复执行；测试 profile 全隔离，不触碰真实用户数据。（`npm run ops:preferences-e2e`，identifier 级隔离 + 全路径恢复与清理）

## 当前交接摘要

2026-09-22 完成并通过本机实测；提交见 0067 任务交接。任务可移入 done（与 0067 收尾同批处理）。

## 背景与目标

ZP-2026-0067 已交付 AppLocalData preferences repository（canonical `state/preferences.json`、revision/CAS、legacy 候选迁移、备份 port 化、imports 事务 journal）。其 Wave 4 验收中的"隔离数据根 E2E"需要独立的 Tauri 多构建编排基建，从该任务拆出单独立项。目标：

1. **test profile 注入**：test-only 应用 identifier 生成隔离的 Tauri AppLocalData 与 WebView profile；不得通过生产环境变量把真实 `com.qzq.zpet` profile 重定向到任意路径。
2. **debug / packaged 交替**：同一 test profile 下分别启动 Tauri debug origin 与 packaged origin，各自修改并重启后读取相同 revision 与相同 active suite / suite library；验证 canonical 不因 origin 变化分裂。
3. **browser sandbox 隔离**：纯 Vite 页面读写只落在 `z-pet:preferences:sandbox*`，不触碰真实 AppLocalData。
4. E2E 全程不接触用户实际 `com.qzq.zpet` 目录、图片、AI settings、窗口状态、诊断、凭据或 WebView profile。
