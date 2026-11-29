# Pi 已安装包内真实 provider 聊天验收（Windows x64）

日期：2026-10-21（Asia/Shanghai）。关联 [ZP-2026-0129](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md)。范围：Windows x64 已安装 NSIS 验收包内的真实 OpenCode Go 订阅路线。

## 结论与范围

本轮补上 0129 此前唯一未完成的 Windows 项：**已安装应用内的真实 provider 成功回执**。[前一份报告](./pi-windows-x64-acceptance-2026-10-21.md)的真实请求由 bundled worker harness 发起，[WebView 报告](./pi-windows-x64-webview-e2e-acceptance-2026-10-21.md)是 debug 产物上的 loopback fixture；两者都不等于「安装版应用内的真实 provider 聊天」。

本轮在 release 构建的 CI 验收包（`com.qzq.zpet.ci`）内，通过生产设置面板与生产聊天窗口对真实 `https://opencode.ai/inference/go/openai/v1` 发起**恰好三次**真实请求：连接 probe（16-token）、一次聊天、一次自动标题。三次全部唯一终态 `completed`，回复与标题落库并可见，唯一聊天开始、无自动重试、无跨后端重放。

## 方法与边界

- 新增验收入口 `npm run ops:pi-live-webview-e2e`（`ops/run-pi-live-webview-e2e.mjs`）与前端隔离视图 `pi-live-save` / `pi-live-run` / `pi-live-reopen`（`src/bootstrap/e2e-pi-live-view.ts`、`e2e-pi-live-chat.ts`）。既有 `pi-responses-*` 是 debug-only 的 loopback fixture 路径，本轮不修改其语义。
- 验收包由 `tauri build --bundles nsis --ci --config <生成配置>` 构建；生成配置 = CI 身份（`z-pet-ci` / `com.qzq.zpet.ci`）+ 验收授权（`core:path:allow-resolve-directory`、`store:*` 给 `main` 与 `pet-chat`）。生产配置文件 `src-tauri/tauri.conf.json` 与正式身份未被改写，脚本对两者都做断言。
- 凭据只写入隔离 HOME 的 `~/.zpet/credentials.json`（宿主凭据文件格式），连接以预置 `credentialRef` 保存；WebView 不读回明文，密钥不进入进程环境、命令行、日志或报告。安装、运行与卸载都在临时沙箱目录，结束时静默卸载并清理验收身份数据；脚本断言正式身份目录未被写入。
- 运行环境为隔离 HOME + 隔离 `WEBVIEW2_USER_DATA_FOLDER`，清空代理变量后直连；请求不重试、不因失败提高预算或更换模型。

### release 门禁改动（需人工确认）

`should_run_ai_persistence_e2e` 原先让 `pi-responses-*` 等外部驱动动作在 release 构建中一律拒绝。为让**安装版**能完成本项验收，新增的 `pi-live-*` 动作在 release 下需要同时满足两个显式条件：进程环境 `ZPET_PI_LIVE_ACCEPTANCE=1`，且应用身份是隔离验收身份 `com.qzq.zpet.ci`。正式发行身份 `com.qzq.zpet` 仍然拒绝，debug 构建行为不变。前端再收窄一次：只接受隔离验收身份、只接受 OpenCode Go 订阅端点、模型必须显式给出。该改动扩大了 release 构建的验收面，属于安全相关边界调整，需在 PR 中确认。

## 结果

最终运行 `local/e2e/pi-live-webview/1792575697316/report.json`：`outcome=pass`，runner 级 24/24 检查通过，三个动作各 7/7 通过，两次连续运行均为 pass。

| 动作 | 断言要点 | 真实请求 |
| --- | --- | --- |
| `pi-live-save` | 空 profile、preset / 协议 / 订阅端点 / 模型精确、预置 ref 保留、凭据 `configured` 且宿主可见、保存前无 probe 记录 | 0 |
| `pi-live-run` | 生产「测试」按钮产生唯一成功记录；默认聊天与自动标题模型选择落库；聊天窗口回复落库（2 条消息、`completed`、计入 AI 历史）且可见；自动标题 `ai-generated` 且可见；唯一 chat-started / 唯一 completed 终态、无失败与取消终态、composer 回到空闲 | 3 |
| `pi-live-reopen` | 冷启动读回连接、probe 记录与标题模型；未打开聊天窗口、无新增生成 | 0 |

低敏原生证据（`diagnostics.sqlite`，release 禁止正文采集，因此没有 wire 明细）：

| 请求 | requestId | 阶段 | 终态 |
| --- | --- | --- | --- |
| 连接 probe | `connection-test-31736-1` | request-start → backend-selected → operation-start → worker-started → worker-ready → worker-exit → operation-end → request-end | `completed`，1 个终态 |
| 聊天 | `chat-57d1165a…` | request-start → started → assistant-task-start → backend-selected → worker-started → first-output → completed → request-end | `completed`，1 个终态 |
| 自动标题 | `chat-2ca53076…` | request-start → started → backend-selected → worker-started → first-output → completed → request-end | `completed`，1 个终态 |

三个请求的 `backend` 全为 `pi`、`providerId` 全为 `openai-compatible`、`modelId` 全为验收模型，`contentCapture=false`。连接 probe 的低敏摘要为 `servicePresetId=opencode-go`、`endpointKind=chat-completions`、`apiFormat=openai-chat-completions`、`result=success`、`errorKind=null`、`hasBaseUrl=true`。密钥泄漏扫描覆盖隔离 HOME、验收身份数据目录与报告目录（19 个文件 / 460 KB，平台产物 `webview2`、`AppData/Local/Microsoft` 单独登记），业务数据命中 0，报告与日志不含密钥。

同一工件的既有检查也重跑通过：`node ops/pi/check-installed-runtime-windows.mjs --bundle-dir <绝对路径>` 在本次新构建的验收包上完成带空格路径静默安装、Pi 资源长度 / SHA-256 与随包 Node 版本核对、无系统 Node 的 `--check-pi-runtime` 握手、隐藏后第二次启动恢复、运行期自检、四并发冷启动单实例与静默卸载，七项检查全部 `ok`。

## 验收模型选择与 probe 限制

验收模型为 **`qwen3.8-flash`**，不是 Go 预设的默认 `kimi-k3`，原因是 16-token probe 的真实语义：

- 生产 probe 固定 16-token、无工具、要求非空助手文本。经生产 `probe-worker.mjs`（私有 Node 24.21）实测：`kimi-k3` 在 Go 网关返回 HTTP 200、`stopReason=length`、`hasAssistantText=false`，错误归一为 `provider-unavailable`，日志阶段为 `agent.failed / missing-final-text`。
- 直接请求网关可复现同一根因：`kimi-k3` 是 reasoning 模型，16 / 32 / 64 token 预算全部被 `reasoning_tokens` 吃满且 `content` 为空，128 token 时先耗 83 个推理 token 才输出文本。
- `qwen3.8-flash`、`mimo-v2.6-flash` 在同端点、同 prompt、同 16-token 预算下经生产 worker 通过（`operation-result: completed / hasAssistantText: true`）。

因此本项登记为**已知限制**：OpenCode Go 路线的 16-token probe 对推理型模型（含当前默认 `kimi-k3`）必然失败，用户对这类连接点「测试」会看到连接失败。候选处置与官方 Gemini 3.x probe 限制一致：放宽该类模型的 probe 预算，或等上游适配器修复；下一次 Pi SDK 升级 PR 复核。本报告不据此宣称「Go 默认模型连接测试可用」，也不把 reasoning-only 响应当作成功。

## 未覆盖与遗留

- wire 级明细（最终 URL、预算、工具数）在 release 包内不可得，本轮由低敏生命周期 + 连接 probe 摘要 + 独立的 worker harness 回执互补，未把 harness 回执算作应用内证据。
- 官方 Anthropic 账号端点仍按既有决定暂缓；macOS 侧未跑同一 live 入口（本轮只声明 Windows 事实）。
- 2026-10-21 记录的本机保存凭据 HTTP 401 与本轮无关：验收使用预置到隔离 HOME 的新 key，未读取或改写用户已保存凭据。同日经macOS 验收主机已登录控制台复核，两条相邻观察**都未复现**：控制台旧 `bitfun` key 对当前 Go endpoint 返回 HTTP 200（未吊销、未过期），旧 `/zen/go/v1` 对新 key 也返回 HTTP 200（不是 410）。因此 10-21 的 401 / 410 更可能来自本机保存的值本身或当时的临时状态，而不是 key 类型或端点退役；归因仍未定位，保留为独立排查项。凭据文档与月度运维流水已按复核结果更新，未撤销任何 key。
- 更新签名与 Authenticode 仍不验收：Tauri 在 NSIS 完成后因本机缺少 `TAURI_SIGNING_PRIVATE_KEY` 报错，工件本身由本机安装脚本实际安装、运行与卸载。

## 工程门禁（本机 Windows x64，当前工作树）

- `npm test`：360 个文件通过 / 1 跳过（361），4,801 项通过 / 10 跳过。
- `npm run build`（Pi bundle、`tsc`、Vite）：通过，保留既有大 chunk 提示。
- `cargo test`：486 通过 / 7 忽略 / **10 失败**，失败全部是 Windows 未开开发者模式时的 symlink 越权用例（`ERROR_PRIVILEGE_NOT_HELD 1314`），与 2026-10-21 登记的平台事实一致，与本轮改动无关。
- `npm run docs:check`、`git diff --check`：通过。

## 证据保留

脱敏回执与构建日志位于忽略的 `local/e2e/pi-live-webview/<stamp>/`（`report.json`、三个动作的 stdout / stderr、构建日志），保留至任务合入或最长 30 天；隔离 HOME 已由 runner 清理。本报告持久保存方法、结果、工件哈希与局限，不承诺原始临时文件长期存在。
