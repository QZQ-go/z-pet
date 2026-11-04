ID: ZP-2026-0165
Kind: security
Priority: P2
Title: AI 明文凭据解析 IPC 退役
Owner: qzq
Created: 2026-11-03
Updated: 2026-11-04
Scope: ai, credentials, tauri, ipc
Source: 维护者接受 ZP-2026-0036 范围调查，拆出存量明文解析入口清理
Depends-On: -
Related: ZP-2026-0036, ZP-2026-0085, ZP-2026-0129, docs/architecture/ai/ai-credential-boundary.done.md

# AI 明文凭据解析 IPC 退役

## 当前交接摘要（2026-11-04）

验收已完成：实现、文档事实和本机门禁均通过。涉及 Tauri 权限收窄，PR 仍须维护者人工审阅后合并；该审阅不属于本次自动化验收。

已删除 `ai_resolve_local_credential` command、`ai-credentials-read` 策略分组、`authorize_ai_credential_resolution` 与 resolve 窗口白名单；前端移除命令常量、driver `resolveCredential`、`AiCredentialResolveQuery`、store 可选方法与 `resolveAiCredentialKey` helper。`ai_get_local_credential_for_ref` 及聊天 / 标题 / probe / auth-status / 发现 / Hatch / 备份的原生读取保持原样。静态锁落在 `src-tauri/src/commands/policy.rs` 的 `retired_plaintext_credential_resolve_stays_unregistered` 与 `src/ai/ai-provider-runtime-boundary.test.ts`。

### 历史记录（2026-11-03）

维护者确认将 [0036](../invalid/ZP-2026-0036-pi-provider-credential-productization.md) 的旧组合目标归档，并独立处理明文解析 IPC 残留。目标、范围和验收明确后进入 `ready/`；当日仅建任务，没有删除命令、调整权限或改动凭据文件。

Pi 执行层统一后，桌面聊天 / 标题 / probe 已在原生侧解析凭据，前端仍保留 `ai_resolve_local_credential` 及转发层。对当前生产代码检索未发现该 IPC 的业务消费者，Hatch、备份、模型发现也在原生侧读取。调查证据与已运行测试见[范围报告](../../material/reports/zp-0036-scope-reassessment-2026-11-03.md)。

## 目标与范围

应用不再提供“从保存的凭据文件取回明文给 renderer”的单项 IPC。保留保存 / 删除 / refs-only 状态与原生执行所需的内部凭据读取，用户已有 API key 与文件后端保持现有语义。

| 入口 | 当前事实与处理范围 |
| --- | --- |
| [ai.rs](../../../src-tauri/src/commands/ai.rs)、[lib.rs](../../../src-tauri/src/lib.rs) | 删除 `ai_resolve_local_credential` command 和 handler 注册；保留聊天、probe、auth-status、发现所需的原生内部解析 |
| [命令策略契约](../../../contracts/tauri-command-policy.v1.json)、[policy.rs](../../../src-tauri/src/commands/policy.rs) | 同步移除只含该命令的 `ai-credentials-read` 组，保持命令注册与策略完全对应；旧命令按默认拒绝处理，不转交其他命令绕回 |
| [credentials.rs](../../../src-tauri/src/commands/ai/credentials.rs) | 核对并移除仅用于该 IPC 的 resolve 窗口名单 / 授权函数；保留 mutation 白名单、ref 校验、原生读取、进程内锁、文件原子替换与风险策略 |
| [credential store](../../../src/ai/ai-credential-store.ts)、[Tauri driver](../../../src/ai/ai-tauri-credential-persistence.ts) | 清理命令常量、driver 方法、resolve query / optional interface、转发 helper 与过期说明；按实际调用图删除，保留 browser/demo memory store 合法用途 |
| [Hatch executor](../../../src-tauri/src/commands/hatch_tasks/executor.rs)、[backup](../../../src-tauri/src/commands/backup.rs)、[discovery](../../../src-tauri/src/commands/ai/discovery.rs) | 作为依赖保护面验证，不借本任务重写业务；表单新输入的临时 key 与原生备份加密流程不等于读取已保存 secret 的 IPC |

若实施时发现真实业务消费者，先记录触发路径，将请求执行移到已有原生意图边界后再删除；不能以永久返回空值、硬编码成功或扩大其他窗口权限掩盖依赖。

## 验收标准

- [x] handler、命令策略与生产前端均不再暴露 / 调用 `ai_resolve_local_credential`；遗留命令调用失败，不返回凭据。静态断言锁定该命令不得重新注册，不仅删除一个前端 helper。
- [x] `every_registered_application_command_has_one_policy` 等策略一致性检查通过；对原允许窗口 main、pet-chat、pet-quick-input、pet-story 及原拒绝窗口验证旧命令均被拒绝，mutation / refs / health / has-credential 的既有窗口边界不扩大。
- [x] 使用合成凭据验证同 provider 双连接隔离、保存 / 换 key / 删除、旧 provider fallback、refs-only 快照与 bootstrap 降级保持原行为；desktop store 不新增 secret 读回缓存，聊天窗口不可枚举 refs 的既有行为仍正确。
- [x] 聊天 / 标题 / probe / auth-status / 模型发现继续由原生侧解析连接凭据。以现有定向 contract / loopback 回归证明请求仍可得到正确凭据且前端无 resolve 调用；不为此重复 0129 全供应商或双平台整包验收。
- [x] Hatch 原生账号读取与应用备份的显式加密 / 恢复路径保留；用隔离临时文件和合成 secret 验证必要行为，不读改真实凭据，也不要求发起付费生图或真实 provider 请求。
- [x] 更新原本把 resolve 当作保留接口的测试和注释：`ai-credential-store.test.ts`、`ai-tauri-credential-persistence.test.ts`、`ai-provider-runtime-boundary.test.ts`、`ai-settings-persistence.test.ts`、`src/bootstrap/e2e-ai-model-pool-view.test.ts` 及 Rust 凭据 / policy 测试；不只删除失败断言，保留“调用请求不读回 secret”的约束。
- [x] 凭据边界文档如实移除已退役 IPC，更新相关契约 / 入口说明；不声称所有 renderer 从未接触用户手工输入的 key，也不把 browser demo 等同于桌面持久化。
- [x] 定向 Vitest、相关 Rust / 命令策略测试通过；提交前按仓库门禁运行 `npm test`、`npm run build`、`npm run docs:check` 与 `git diff --check`，多 Agent 串行协调全量门禁。

自动化能覆盖本次调用边界时不新增 UI 视觉门槛；如实际改到可见设置流程，再按 UI 工作流补相应验证。没有产品异常证据时，不扩大成平台性能或全 provider 实网专项。

## 证据与回执（2026-11-04，本机 macOS）

- `cargo test --lib`：648 passed / 0 failed / 14 ignored。
- 定向 Rust：`credential_commands_authorize_only_intended_windows`、`every_registered_application_command_has_one_policy`、`retired_plaintext_credential_resolve_stays_unregistered` 全部通过。
- 定向 Vitest：`ai-credential-store`、`ai-tauri-credential-persistence`、`ai-provider-runtime-boundary`、`ai-settings-persistence`、`e2e-ai-model-pool-view` 共 78 passed。
- `npm test`：404 files / 5688 passed / 1 skipped。
- `npm run build`（Pi runtime / authoring 组件构建、`tsc`、`vite build`）、`npm run docs:check`、`git diff --check` 通过。

命令策略差异：`ai-credentials-read` 分组删除后，`ai_resolve_local_credential` 在 `authorize_command` 中落到 `command-not-allowed` 默认拒绝分支；原允许窗口（main、pet-chat、pet-quick-input、pet-story）与其余窗口行为一致，不再有窗口能取得明文返回值。

## 非目标、风险与回滚

- 不实现 OAuth、typed secret、refresh broker、系统钥匙串 / Credential Manager 或凭据迁移，不更换默认文件后端。
- 不删除 `ai_get_local_credential_for_ref` 等原生业务依赖，不调整 Hatch、备份、发现的权限或功能，不改变 Pi provider 解析策略。
- 不重做 AI 设置 UI，不退役合法 browser/demo memory store，不接管外部 CLI 凭据。
- 主要风险是遗漏调用方或误删原生内部读取。通过注册 / 策略 / 消费者清点及上述回归收敛；按源码切片回滚，不变更或删除用户凭据文件。
- 本任务涉及凭据和 Tauri 权限的收窄；实际实现的 PR 须明确被删除命令、受影响窗口和回归证据，按仓库规则由维护者人工确认后合并。本次任务批准不替代代码合并审查。

## 收尾

2026-11-04 完成验收并移入 `done/`。同步 [AI Credential Boundary](../../architecture/ai/ai-credential-boundary.done.md) 中旧 IPC 注册状态与默认拒绝语义；本机 `npm test`、`npm run build`、`cargo test --lib`、`npm run docs:check`、`git diff --check` 全部通过。保留 0036 的 invalid 归档，不原地重开；OAuth 与可选系统存储的重新立项条件见其收尾记录。凭据 / Tauri 权限变更仍按仓库治理要求由维护者人工审阅 PR 后合并。
