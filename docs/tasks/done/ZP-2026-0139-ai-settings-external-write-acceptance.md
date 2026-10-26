ID: ZP-2026-0139
Kind: feature
Priority: P1
Title: AI 设置外部写入接纳与信号式重载
Owner: qzq
Created: 2026-10-23
Updated: 2026-10-26
Scope: ai-settings, persistence, tauri-shell, agent-operation
Source: 2026-10-23 事故：Agent 写入 ai-settings.json 的连接被运行中实例的内存状态整块覆盖；同日调研 OpenBitFun 配置语义后由维护者裁决范围
Related: ZP-2026-0084, ZP-2026-0085, ZP-2026-0086

# AI 设置外部写入接纳与信号式重载

## 当前交接摘要

2026-10-23 维护者确认范围为「地基 + 信号式 reload」：①写入前重读磁盘并把本次变更重放到磁盘版本上（消灭被吞）；②打开 AI 设置页时重读；③新增 `--reload-ai-settings` 信号，让外部进程（Agent 脚本）能要求运行中的实例重读设置。**不做文件监听**（不引入 notify 依赖）。实现完成，2026-10-24 双进程实测通过（见证据）。

2026-10-26 后续回归修复由 [ZP-2026-0093](../verifying/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md) 承接：补真实窗口 reload 权限、严格初读 / 首次保存和写队列旧结果覆盖新修改问题，双平台 11 动作已通过。当前实现语义以 [AI 配置架构](../../architecture/ai/ai-provider-configuration.done.md) 为准；本任务历史回执不扩展为这些新修复的验收。

## 目标

让 `ai-settings.json` 成为可被外部写入的事实源：Agent（或用户手工）在应用运行期间写入的连接配置要么被立即接纳、要么在被接纳前不会丢失；应用内的任何一次保存都不得静默回退磁盘上已经存在的外部改动。

## 已确认的范围与语义

| 项 | 决定 |
| --- | --- |
| 触发方式 | 写入前重读 + 面板打开重读 + `--reload-ai-settings` 信号；**不做**文件监听 |
| 冲突策略 | 磁盘优先 + 重放本次 UI 变更（三方合并，以连接 `id` 为键） |
| 重放不可行时 | 保留磁盘状态并显式提示，不静默覆盖 |
| 凭据 | 不在本任务范围：`~/.zpet/credentials.json` 已经是每次解析现读磁盘（[ai-credential-boundary.done.md](../../architecture/ai/ai-credential-boundary.done.md)） |

### 为什么是这个范围

调研结论（2026-10-23，OpenBitFun `GCWing/OpenBitFun` main@3c4ca28 = 1.0.7）：OpenBitFun **也没有**做运行期外部写入接纳——它同样是启动读一次进内存、保存前不重读磁盘、无 app.json 文件监听。它让"开着也能配 key"靠的是另外三条通道：Agent 走应用内 config API（`set_config` 带 `expectedModels` 快照）、显式 `reload_config` 命令（云同步/peer 设备/后端流程触发，无用户按钮）、安装器 `installer-config-handoff.json` 预置通道。本任务取其中可复用的两条精神：**显式 reload 通道**与**写入不覆盖外部改动**，但不复制它的"Agent 写应用内 API"那条（z-pet 没有等价的 Agent 常驻进程）。

## 实施前问题与入口（历史，2026-10-23）

- `src/ai/ai-settings-persistence.ts`：桌面设置 store。`persistBestEffort()` 目前是"以内存快照整块写 `state` key"，这是被吞的直接原因。
- 底层 `@tauri-apps/plugin-store` 2.4.2：整文件内存缓存、`save()` 用整个缓存覆盖写文件、文件只在创建 store 时读一次、`store://change` 只在进程内 set/delete 时发；JS 侧 `reload({ ignoreDefaults: true })` 可用（`node_modules/@tauri-apps/plugin-store/dist-js/index.d.ts:92`），此前从未被调用。
- `src/ai/ai-first-run-setup-persistence.ts`：首启记录写在同一个文件的 `firstRunSetup` key 下，同样是一次 `set`+`save` 整文件覆盖——事故里把 Agent 写的 `state` 抹掉的正是它。
- `src-tauri/src/lib.rs`：`tauri_plugin_single_instance` 回调已收到 `_argv` 但忽略（约 173 行）；插件会把第二实例的 argv 送到运行中实例并让第二进程 `exit(0)`（macOS socket `/tmp/<identifier>_si.sock`），因此复用 argv 作为信号不需要新 IPC 通道。
- `src-tauri/src/main.rs`：目前只有 `--check-pi-runtime` 一个 CLI 分支。

## 验收标准

- [x] 外部写入 `state`（新增连接）后，应用内任意一次保存（含首启向导"稍后"、模型选择、连接测试记录）都不再丢失该连接；外部改动被合并进写回结果。
- [x] UI 与外部同时改同一条连接时：UI 本次变更生效，外部对其他连接/字段的改动保留；不出现整块回退。
- [x] 外部删除某条连接、UI 未改动它时：删除被接纳（磁盘优先），不复活。
- [x] 打开 AI 设置页时重读磁盘，外部写入无需重启即可在页面上出现。
- [x] `z-pet --reload-ai-settings` 让运行中的实例重读设置并刷新界面；该信号**不**唤起桌宠，第二进程立即退出。（旗标解析与前端接线有单元测试；双进程实测 2026-10-24 通过，见证据）
- [x] 无外部改动时行为与现状一致（不多写、不抖动，`state` 内容稳定）。
- [x] 落盘失败语义不退化：`flush()` 仍能抛出最近一次写失败；`replaceState`（备份导入）仍拒绝陈旧输入。
- [x] `npm test`、`npm run build`、`npm run docs:check`、`cargo test`（Rust 侧信号）通过。

## 非目标

- 不引入文件监听（`notify` 或前端 fs watch）；外部写入的接纳由写入前重读、面板重读和显式信号三条路径覆盖。
- 不改凭据链路（`~/.zpet/credentials.json` 现状已是活读）。
- 不新增 Agent 专用写入 CLI（如 `--set-ai-connection`）——它是本任务之外的独立产品决策。
- 不改变 `plugin-store` 依赖或文件路径；不迁移既有 `ai-settings.json` 结构。
- 不做 UI 改版：仅在冲突无法自动合并时按现有错误/提示原语做最小提示。

## 风险与回滚

- 风险：写入前 `reload` 会把 Rust 侧共享缓存换成磁盘内容，理论上可能覆盖另一个窗口尚未落盘的内存状态。缓解：所有 mutation 都是"改内存后立即落盘"，且同窗口写入由 `pendingPersist` 串行；跨窗口改动由 `store://change` 事件同步。
- 风险：三方合并可能与用户预期不同（例如外部删掉一条 UI 正在编辑的连接）。缓解：删除采纳、编辑胜出、新增保留三条规则可解释，并在任务证据里给出用例覆盖。
- 回滚：改动集中在 `src/ai/ai-settings-persistence.ts`、`src/ai/ai-first-run-setup-persistence.ts`、`src/ai/ai-settings-reload-signal.ts`（新增）、`src-tauri/src/platform/single_instance.rs`、`src-tauri/src/lib.rs`。全部可由一次 revert 恢复；`ai-settings.json` 结构不变，无需数据迁移。

## 实施记录

2026-10-23 实现（维护者选定范围：地基 + 信号式 reload）：

- **写入前重读 + 三方合并**（`src/ai/ai-settings-persistence.ts`）：新增 `mergeAiSettingsStates(baseline, pending, disk)`；`persistBestEffort()` 与 `replaceState()` 先 `reload({ ignoreDefaults: true })` 再决定写什么，写回后把内存与基线同步为合并结果；`refresh()` 也从磁盘重读并刷新基线。`AiSettingsAppStoreLike` 以可选 `reload` 表达容纳能力，缺失时行为与改动前一致。
- **同窗口串行**（新增 `src/ai/ai-settings-file-lock.ts`）：`state` 与 `firstRunSetup` 共享一个文件的写序列，经 `withAiSettingsFileLock` 排队。
- **首启记录不再整块覆盖**（`src/ai/ai-first-run-setup-persistence.ts`）：`defer()` / `reset()` 改为 reload → set → save；事故里抹掉 `state` 的正是这条路径。
- **面板打开重读**（`src/console/app.ts`）：进入 `ai` 分区时调用 `aiSettingsStore.refresh?.()`。
- **信号式 reload**：新增 `src/ai/ai-settings-reload-signal.ts`（事件 `ai-settings-reload-requested` → `refresh()`），在 `src/ai/ai-persistence-bootstrap.ts` 的 canonical 构造里对每个窗口接线；Rust 侧 `src-tauri/src/platform/single_instance.rs` 新增 `AI_SETTINGS_RELOAD_FLAG` / `requests_ai_settings_reload` / `request_ai_settings_reload`，`src-tauri/src/lib.rs` 的单实例回调命中旗标时只广播事件、不唤起桌宠。
- **未做**：文件监听（维护者明确排除）、冲突提示条（合并规则保证不丢数据，外部改动会直接反映在页面上）、Agent 专用写入 CLI（独立决策，见非目标）、跨窗口原子读改写（残余风险，见风险与回滚）。

## 证据

2026-10-23 本机（mbp）：

- `npx vitest run src/ai/ src/console/`：88 文件 / 1072 用例全通过。新增用例覆盖：外部写入的连接在本应用保存时不被吞（事故复现）、外部新增与本地编辑同一份写回并存、外部删除被采纳、正在编辑的连接被外部删除时按内存版本写回、`refresh()` 无需重启接纳外部写入、首启记录写入保留外部 `state`、信号接线与事件名契约；`src/console/app.test.ts` 另有"进入 AI 分区触发一次重读"（53 用例全通过）。
- `npm test`：366 文件 / 4874 通过 / 1 既有跳过；`npm run build`、`npm run docs:check` 通过。
- `cargo test platform::single_instance`：7 passed / 0 failed（含 4 个新增旗标解析用例：精确匹配、缺省不命中、子串与近似值不命中、混合参数命中）。

2026-10-24 双进程实测（本机 mbp，dev 实例 PID 60197，二进制 00:48 编译，已含本次改动）：

- 外部写入素材选用「智谱 GLM Coding Plan（BigModel）」（预设 `zhipu-glm-coding`），由一次性脚本在**运行中**直接改 `ai-settings.json`，写入后 2 条连接（DeepSeek 保留、selection 仍是 `deepseek-flash`）。
- 执行 `./src-tauri/target/debug/z-pet --reload-ai-settings`：第二进程 `exit=0`、耗时 **0.032s**；期间桌宠 frontmost、窗口数（1）、PID（60197）全部不变，未唤起桌宠，无残留第二进程；`local/dev-instance.log` 与系统日志无 panic、无新错误。旗标未被识别的对照路径是走普通分支唤起桌宠，本次未发生，据此确认 `requests_ai_settings_reload` 命中并走到 `emit + return`。
- 写入内容合法性经真实 sanitize 路径复核：以磁盘 `state` 喂 `createMemoryAiSettingsStore`（内部 `sanitizeAiSettingsState`），hydrate 后 2 条连接完整保留、GLM 的 `id` 与磁盘一致、selection 未受影响 —— 排除「写进去但被 sanitize 丢掉」的假阳性。
- 端到端即时性由维护者视觉验收：外部写入的连接在设置页**无需重启即出现**。顺带把该连接落到本机可用状态（凭据写入 `~/.zpet/credentials.json`，按 GLM Coding Plan 文档的验证模板 curl 实测 HTTP 200，`glm-5.3` 返回 181 reasoning_tokens）。
- **未覆盖**：跨平台（Windows / Linux）单实例路径未实测，仅共享插件回调契约。「emit → webview 送达」没有独立于 UI 的外部观测点：`refresh()` 只读不写、无落盘副作用，macOS 上该文件 atime 不更新，`opensnoop`/`fs_usage` 需 root，故以进程级对比 + 视觉验收联合覆盖，不另插日志。

## 收尾记录

2026-10-24 完成并关闭：全部验收项勾选，双进程实测通过（见证据）。提交 `9f169d88`（`feat(ai): accept external ai-settings writes and add signal reload`）已推送 `dev`。长期结论已回填 [ai-provider-configuration.done.md](../../architecture/ai/ai-provider-configuration.done.md) 的「设置文件的写入与外部接纳（ZP-2026-0139）」小节与不变量列表。本轮实测顺带把「智谱 GLM Coding Plan（BigModel）」落到本机可用状态（配置 + 凭据），验证方式见证据。

遗留项不阻塞关闭，转后续评估：跨平台单实例路径实测；「emit → webview 送达」若要独立观测，需接受插日志或 root 级文件追踪；跨窗口非原子读改写仍是已知残余风险（见风险与回滚）。
