# 原生 Responses probe 验收（2026-10-10）

关联任务：[ZP-2026-0113](../../tasks/done/ZP-2026-0113-native-responses-connection-probe-contract.md)。本报告只记录该非流式探测切片的实现验收，不改写 [2026-10-09 真实页面实验](./zpet-live-provider-page-chat-experiment-2026-10-09.md) 当天的结论。

## 基线与方法

- 基线：`dev` / `834064f27de396640c8ff6772bf683d75ae5415f`，加本任务工作区修改；测试时尚未提交，生成报告中的 commit 是基线而非包含修复的提交。
- 环境：macOS 27.0.1、arm64、Node v25.9.0；E2E 记录的 Darwin 内核 release 为 27.0.0。报告生成时间 2026-10-10 15:37:12（Asia/Shanghai）。
- 桌面入口：`npm run ops:ai-release-e2e`，debug 二进制、WebView、隔离 identifier `com.qzq.zpet.e2e` 与 HOME / AppLocalData。fixture 仅监听 `127.0.0.1` 动态端口，凭据使用合成值，全程无真实账号或付费生成请求。
- 成功与失败经真实 Tauri IPC / reqwest 请求进入设置 store 的 verification / readiness 契约；卡片按钮锁定、失败标签与恢复由真实控制台挂载的 jsdom 测试补充。E2E 不声称完成 GUI 键盘点击自动化。

## 验证结果

| 命令 | 结果与范围 |
| --- | --- |
| `cargo test --manifest-path src-tauri/Cargo.toml --lib` | 505 passed、13 ignored；新增 7 个 Responses probe loopback 测试，矩阵包含标准 / 顶层兼容文本、合法与不合格终态、认证 / URL / 预算 / 候选、JSON / 超限 / EOF / headers 后超时与 socket 释放 |
| `npx vitest run ops/ai-loopback-provider-fixture.test.mjs ops/run-ai-release-e2e.test.mjs` | 67 passed（fixture 45、编排契约 22）；场景与错误恢复语义对齐、观察不含合成 secret |
| `npx vitest run src/console/ai-settings-panel.test.ts` | 98 passed；新覆盖 HTTP 200 无生成证据 / request-timeout 的测试中锁定、失败解锁、recent-failure、再次成功恢复 verified，模型始终启用 |
| `npm test` | 323 文件通过，4041 passed、1 skipped |
| `npm run build` | Pi runtime、TypeScript 与 Vite 生产构建通过 |
| `npm run docs:check` | 通过；任务状态 / 引用 / 看板同步 |
| `npm run ops:ai-release-e2e` | `ALL CHECKS PASSED`，六动作 283/283 + 编排 23/23 |

桌面动作：fresh 6/6、configure 238/238、restart 23/23、cross-window 6/6、backup 7/7、cleanup 3/3。

configure 的 22 次实际 Responses probe 均观察到 `max_output_tokens: 16`、`store: false`、`stream: false` 与固定合成输入匹配；无需 Key 的场景不携带 Authorization，其余使用合成凭据。预算拒绝只有一次请求，未去预算重试。headers 后挂起产生 `request-timeout`，fixture 观察到客户端断开。

`completed` + assistant 文本与 `incomplete/max_output_tokens` + 文本记录为 verified；failed、cancelled、queued、in_progress、content_filter、reasoning-only、refusal-only、空文本、缺失 / 未知 status、生成 error、坏 JSON 和提前 EOF 均记录失败。失败后连接 / 模型保持可用并可恢复；配置编辑 / 删除后在途旧 revision 结果被拒，删除连接不会被重建，restart 读回恢复后的 Responses verified 状态。

底层 4 MiB 字节预算复用 `response_budget`：成功正文超限映射现有 `provider-unavailable`；非 2xx 超限保留 HTTP 类别与明确模型不可用的候选重试，所有候选仍带预算。Rust wire 覆盖声明 / chunked 超限、完整 JSON 但 HTTP 提前 EOF、200 与 401 headers 后分别约 10s 超时并关闭 socket；HTTP 状态保留，读超时不会被空正文吞掉。

运行有 4 条既有 Rust warnings 与 Node localStorage 参数 warning，均未影响门禁。开发验证曾误用 `node --test` 执行 Vitest 文件，已用正式 Vitest 入口重跑通过；UI 并行验证时的短暂选择器失败已定位并修正为单连接 fixture 的稳定选择器，focused 与全量复跑通过。

## 脱敏产物

本机原始报告位于 `local/e2e/ai-release-e2e/2026-10-10T07-37-12-305Z/report.{json,md}`（不入 Git，随本机 QA 清理；该路径不保证长期存在）。退出后隔离 HOME / AppLocalData 已删除，fixture 已关闭；生产 `tauri.conf.json` 无差异。

- JSON SHA-256：`c349dfcd96ce9a5c7787f953544d10db384c4a1e6f30e1fe9d7dbac14dd76a2b`
- Markdown SHA-256：`36dba49dab9ea8f7deb70352e33f6af1e9ed038cf37ef70998869d2b309f5f38`

全部合成 token（当前与旧 Key）逐一扫描 app stdout、报告本体与隔离 HOME 中 credentials.json 之外文件，均无泄漏。本持久摘要不包含 Key、provider 原始正文或用户聊天内容，保留方法、结果与覆盖局限供后续复验。

## 覆盖局限

- 不验证真实服务商预算遵守、账单、完整回答、图像 / tool-call 能力；16 token 包含 reasoning，没有可见文本时 probe 失败不表示模型永久不可聊天。
- 原生 Responses 保持非流式；未扩大到 SDK fallback、正式聊天、Messages 或 GenerateContent 的终态契约。
- Windows / Linux、DComp、安装器安装 / 卸载、GUI 键盘输入与实机持久化权限 / 磁盘失败注入未覆盖；这些不属于本切片门禁，0093 的现有交付边界仍由原任务维护。
