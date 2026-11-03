ID: ZP-2026-0084
Kind: bug
Priority: P0
Title: AI 配置 bootstrap 状态与持久化一致性
Owner: qzq
Created: 2026-09-27
Updated: 2026-11-03
Scope: ai, bootstrap, persistence, tauri
Source: 2026-09-27 AI 模型配置开源发行审计
Depends-On: -
Related: ZP-2026-0067, ZP-2026-0026, ZP-2026-0035

# AI 配置 bootstrap 状态与持久化一致性

## 当前交接摘要（2026-10-26）

- 已完成：窗口级 bootstrap、显式 degraded / retry / 晚到恢复、生产路径禁止隐式内存回退，以及桌面冷启动持久化闭环；2026-09-28 的实现与回执保留在下方历史记录。
- 已完成（本轮）：在隔离 Tauri profile 上注入加载超时 / 读权限失败 / 磁盘写入失败，断言 degraded → 重试 → 晚到恢复 → 重启一致，并覆盖 console 与第二 `pet-chat` 窗口。注入手段、断言矩阵与回执见[故障注入验收报告](../../material/reports/ai-persistence-fault-injection-2026-10-26.md)。
- 注入边界：读 / 写失败是隔离 profile 上的真实文件权限故障（POSIX chmod / Windows icacls、attrib，注入后自检"同一用户已被拒绝"）；加载超时无文件系统手段，改在 canonical store seam 上延迟 / 挂起首个 attempt（真实 store 照常构造，生产状态机不改）。凭据文件权限故障不注入——Rust 层读写前会重设 0700 / 0600，chmod 会被应用自己治好。
- macOS 与 Windows x64 完整发行门禁各跑一次 16 动作，均为 439 项检查与 107 项编排检查全通过（故障组 76 项）；Windows 回执来自干净提交 `fa7adfab`，注入走真实 `icacls /deny` 与 `attrib +R`，写失败为原生 `os error 5`。
- 最新证据：2026-10-26 的 0093 双平台完整 11 动作已通过，并修复严格 store 初读、首次缺文件保存、AppData 初始化与同窗口写队列回退；见[持久报告](../../material/reports/pi-ai-release-gate-repair-2026-10-26.md)。
- 范围变化：[ZP-2026-0099](../done/ZP-2026-0099-story-product-line-freeze.md) 已冻结 story 产品入口，不为本次验收重新启用；story 历史测试保留，解冻时复核。
- 维护者于 2026-10-26 接受本任务交付（与 [ZP-2026-0093](../done/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md) 共用同一份故障注入回执），验收项全部满足，任务收尾。

## 历史实施记录（2026-09-28）

实现已完成并全部自验通过，等待维护者验收。核心交付：

- **统一 bootstrap 状态机** `src/ai/ai-persistence-bootstrap.ts`：`ready`（app-local-data canonical / 显式 browser-local）与 `degraded`（`timeout` / `load-failed`）判别联合；超时后底层加载不丢弃晚到结果（subscribe 恢复 ready）；degraded 提供 `retry()`；`getDefaultAiPersistenceBootstrap()` 提供窗口级共享实例。
- **控制台**：生产传 bootstrap handle；移除 `mountPetConsoleApp` 的隐式 memory credential store 默认值与 wiring 的 localStorage fallback；degraded 时 AI 面板渲染只读失败表面（重试按钮、隐藏“添加连接”），晚到 ready / 重试成功后重建 wiring 恢复；备份面板 degraded 时 AI 部分显式失败（拒绝型 store），不再把读不到当作空配置。
- **聊天**：删除 Tauri 失败回退 WebView localStorage 的路径；readiness 显示存储级错误而非“尚未配置”；标题生成器复用 bootstrap 的同一 credential store；晚到 ready / 重试成功后 dispose + remount（稳定代理 controller）。
- **全部消费者收敛**：quick-input、story-view、默认 responder 的 settings/credential 兜底统一走窗口级共享 bootstrap；responder 兜底 fail closed，不再自建第三份持久化实例。
- **静态边界检查** `src/ai/ai-persistence-boundary.test.ts`：生产文件禁止隐式 `createMemoryAiCredentialStore` / `createStorageAiSettingsStore` import（白名单：`src/ai/` 本体、测试、console-smoke fixture）。
- **桌面重启 E2E** `npm run ops:ai-persistence-e2e`：隔离 identifier + 隔离 HOME（凭据只写 e2e 专用 `~/.zpet/credentials.json`）下 save 进程（与控制台保存同序：saveConfiguration → setCredential → flush）退出后，read 进程冷启动读回同一 configurationId / credentialRef / 模型，本机凭据文件连接级 key 可用（`ai_has_chat_credential`）。

验证基线（2026-09-28，分支 `ZP-2026-0084-ai-bootstrap`）：`npm test` 279 文件 3147 例零失败；`npm run build`、`npm run docs:check`、`npm run check:submodules`、`cargo check` 通过；E2E 输出 `ALL CHECKS PASSED`。

## 历史维护者预验收（2026-09-28）

- 已补齐 quick-input / story 的 degraded → ready 晚到恢复：恢复后重新绑定 canonical settings、responder 和 coordinator，并清理旧订阅。
- 已统一 console / chat 默认使用窗口级 bootstrap；聊天 responder 显式复用同一 credential store，注入 bootstrap 时不再回查全局实例。
- 自动证据：`npm test` 283 文件、3214 passed、1 skipped；Rust `cargo test --lib` 427 passed、13 ignored；`npm run build`、`npm run docs:check`、`npm run check:submodules`、`npm run ops:ai-persistence-e2e`（`ALL CHECKS PASSED`）和 `git diff --check` 全部通过。
- 已完成 console-smoke 的 1100x760、820x620、560x420@2x DOM 溢出检查；三种尺寸无横向/纵向溢出。
- 待维护者实机确认：真实 Tauri 多窗口同时打开 console/chat/quick/story 时，模拟 AppLocalData 超时、重试和晚到恢复；重启应用后再次确认 settings、credentialRef、model 一致。当前没有在本机伪造 Tauri 权限失败或跨平台运行时。

## 目标

消除 AI 设置、凭据和聊天窗口之间的静默降级。应用必须明确知道配置处于加载中、已持久化、降级或不可用状态；用户不能在只写入内存或 localStorage 时看到正常保存成功。

## 初始问题基线（历史，2026-09-27）

以下缺陷已由上述实现修复，保留用于解释改动动机，不作为当前代码事实。

- [console bootstrap](../../../src/bootstrap/console-app.ts) 在凭据和设置加载上使用 1500ms 超时，失败后传入 `undefined`。
- [console app](../../../src/console/app.ts) 缺失凭据 store 时创建内存 store。
- [AI wiring](../../../src/console/ai-settings-wiring.ts) 缺失设置 store 时回退浏览器存储。
- [chat bootstrap](../../../src/chat/pet-chat-bootstrap.ts) 可能稍后读取另一份 Tauri AppLocalData store。
- [bootstrap timeout](../../../src/bootstrap/bootstrap-timeout.ts) 会在超时后丢弃晚到结果。

## 计划分步交付

1. [x] 定义统一的 AI bootstrap state 和错误类别，区分加载超时、读取失败、只读降级和已持久化。（`src/ai/ai-persistence-bootstrap.ts` + 7 例单测）
2. [x] 让控制台和聊天共享同一组已解析的 settings / credential service，避免各自创建 fallback。（`getDefaultAiPersistenceBootstrap()` 窗口级共享；chat title generator 与 responder 兜底复用同一实例；跨窗口联合断言 2 例）
3. [x] 生产环境禁止自动使用 memory credential store；测试和浏览器 demo 继续显式注入内存实现。（隐式默认值与 wiring fallback 删除；`createBrowserLocalAiPersistenceOutcome` 显式通道；静态边界检查测试）
4. [x] 保存前确认凭据和设置写入完成；失败时保留草稿并提供重试，不把降级状态标记为成功。（保存流程原有 await credential + flush 保留；degraded 面板只读不可保存；备份 AI 部分显式失败）
5. [x] 增加超时、权限失败、晚到结果、重启和跨 WebView 读取一致性回归。（bootstrap 单测 7 例；console degraded/恢复 3 例；chat 不回退 + remount 2 例；跨窗口 2 例；桌面重启 E2E `ops/run-ai-persistence-e2e.mjs`；隔离 profile 故障注入 5 动作 76 项 + 9 项跨动作断言）

## 验收标准

以下勾选为已有实现与自动化证据。

- [x] 任何 Tauri 持久化失败都会显示可修正状态，不能静默回退为正常可用。（console 只读失败表面 + 重试；chat/story readiness 存储级 blocked；备份显式失败；responder fail closed）
- [x] 控制台保存后，聊天窗口立即读取同一条连接、同一 `credentialRef` 和同一模型。（两窗口同一 canonical 文件；chat 经 `onKeyChange` 订阅、credential store 每次 mutate 前重读文件；`ai-settings-persistence.test.ts` 联合断言）
- [x] 应用重启后，成功保存的设置和凭据仍可用；未成功落盘的内容不会伪装成已保存。（flush 语义保留；E2E 冷启动读回同 configurationId/credentialRef/模型 + native 凭据可用；故障注入的重启动作在真实写失败之后仍读回同一身份，失败记录不存在）
- [x] bootstrap 超时不会产生“当前窗口可用、聊天窗口不可用”的双状态。（两窗口同一状态机与同一降级语义；晚到 ready 双侧恢复：console 重建 wiring / chat remount）
- [x] 测试和浏览器 demo 可继续使用显式 memory store，生产代码路径没有隐式 memory fallback。（`ai-persistence-boundary.test.ts` 静态检查零违规；console-smoke fixture 与测试显式注入不变）
- [x] 新增单元、集成和至少一条桌面重启验收；`npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过。（3147 例零失败；E2E `ALL CHECKS PASSED`；四门禁 + `cargo check` 全过）
- [x] 在当前受支持桌面入口完成隔离故障注入，记录多窗口降级、重试 / 晚到恢复和重启一致性；与 ZP-2026-0093 共用回执。（macOS 与 Windows x64 各 16 动作 439 项 + 107 项编排检查全通过，故障组 `fault-seed` / `fault-load-timeout` / `fault-settings-read-denied` / `fault-settings-write-denied` / `fault-restart-consistent` 共 76 项；第二 `pet-chat` 窗口覆盖降级与晚到恢复。见[故障注入验收报告](../../material/reports/ai-persistence-fault-injection-2026-10-26.md)）

## 非目标、风险与回滚

- 本任务不决定最终使用系统 Keychain 还是加密文件；只先保证状态和持久化语义可靠。
- 若真实设备的持久化加载普遍超过 1500ms，应延长为可观测的异步加载，而不是继续缩短超时。
- 回滚可保留现有 fallback，但必须恢复显式 degraded 状态和阻断保存。
- 故障注入只在 debug 构建的隔离验收视图内可用（`fault-*` 动作与 seam 注入参数都受 `cfg!(debug_assertions)` 与 `ZPET_AI_PERSISTENCE_E2E` 双重门禁）；生产路径不受影响，也不得为重现回执放宽。`fault-seed` 起的五个动作是发行门禁的一部分，任何一项失败都会阻断发行。

## 收尾记录（2026-10-26）

- 验收证据：macOS arm64 与 Windows x64 各 16 动作 439 项 + 107 项编排检查全通过（故障组 76 项），Windows 回执为干净提交 `fa7adfab` 构建，secret 扫描 0 泄漏；摘要见[故障注入验收报告](../../material/reports/ai-persistence-fault-injection-2026-10-26.md)。
- 维护者 qzq 于 2026-10-26 接受交付，并在同一轮签收共用的故障注入回执；本任务验收项全部满足。
- 未纳入本任务的：加密存储 / 系统钥匙串（[0085](./ZP-2026-0085-ai-credential-ipc-and-lifecycle-hardening.md)接受默认文件后端；2026-11-03 [0036](../invalid/ZP-2026-0036-pi-provider-credential-productization.md)归档后，系统存储按明确安全需求单独立项）、崩溃 / 掉电导致的部分写入（本任务未覆盖的历史边界）。
- 后续：正式发行按 [release-checklist](../../ops/release-checklist.md)；`fault-*` 五个动作继续作为发行硬门禁的一部分。
