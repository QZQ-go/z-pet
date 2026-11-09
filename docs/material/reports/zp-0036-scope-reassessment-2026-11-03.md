# ZP-2026-0036 范围与收尾调查

日期：2026-11-03（Asia/Shanghai）。调查基线：`dev` / `5a1a04dc`；代码检查仅涉及 provider / credential 路径，工作区已有的 UI 改动不在本次范围。关联：[ZP-2026-0036](../../tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md)。

## 结论

建议收尾旧组合任务，按实际需求保留小范围后续，不按 0036 原计划整体重启。主要问题是范围过时：Pi provider 执行层已由 0129 交付，API key 生命周期与默认文件后端已由 0085 验收，尚未交付的 OAuth 又没有具体首发 provider。把三者继续放在同一个 P1 doing 中，既隐藏既有成果，也把条件性新能力误写成正在推进的收尾。

调查阶段先修正文档事实冲突，未移动任务状态；随后维护者于 2026-11-03 明确接受推荐方案，旧组合目标已归档为 invalid，独立清理任务 0165 已进入 ready。下文调查过程与建议保留，最终执行结果见“归档执行”；未修改运行时，也未把 OAuth / 系统存储写成已交付。

## 时间核对

截至 2026-11-03，任务创建已 **50 天**，但进入 doing 只有 **15 天**。此前主要处于 ready；不能描述为已经连续开发 50 天。

| 日期 | 可核对记录 | 含义 |
| --- | --- | --- |
| 2026-09-14 | `58a1f0d5`：以旧编号 0025 创建于 ready | 原始目标同时包含 provider 收敛、API key、OAuth 与安全存储 |
| 2026-09-16 | `deff1491`：修复编号冲突，改为 0036 | 任务身份调整，不是重启 |
| 2026-10-18 | `8bc4bc88` / `71072383`：纳入 0129，细化执行收敛 | 原任务成为大范围运行时收敛的交付切片 |
| 2026-10-19 | `d0d9d34a`：ready → doing | 首次进入当前状态 |
| 2026-10-20—22 | 0129 收尾与各平台 / 协议报告 | P1—P3 已交付；文档中部分回执日期与提交日期不一致，不据此推断单一精确完成日 |
| 2026-10-25 / 26 | 0036 摘要日期 10-25；最后一次修改提交 `61018891` 为 10-26 | 本次调查前摘要已 9 天，最近提交已 8 天 |
| 2026-10-26 | `079ae579`：0085 安全裁决完成 | 晚于 0036 上次摘要，默认文件后端已获接受 |

来源：`git log --follow --name-status -- docs/tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md`、任务原始提交、[0129 收尾记录](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md#收尾记录)。

## 产品变化如何影响旧范围

| 已确认变化 | 对 0036 的影响 |
| --- | --- |
| [0027](../../tasks/done/ZP-2026-0027-companion-assistant-product-direction.md)将主线扩展到桌宠助理、工作空间与授权 | Pi 仍作为执行组件，自有产品框架并未被外部账号 / Harness 替代 |
| [0090](../../tasks/done/ZP-2026-0090-zcode-zhipu-account-and-coding-plan-route.md)只采用 API key 与 Coding Plan endpoint 区分，明确不接 ZCode OAuth | 对标账号登录不能代替本产品的 OAuth 用户需求 |
| [0127](../../tasks/done/ZP-2026-0127-ai-settings-openbitfun-adoption.md)确认 AI 设置不是差异化投入点，采用成熟模型池流程，复用凭据基础；OAuth / 订阅账号平台和重建 vault 不在范围 | 不应把设置产品化继续扩张成通用认证平台建设 |
| [0129](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md)完成受支持路线统一 Pi，并删除旧执行器 | 0036 已完成部分不必重新开发或重新做全套 provider 验收 |
| [0085](../../tasks/done/ZP-2026-0085-ai-credential-ipc-and-lifecycle-hardening.md#维护者安全裁决与平台实测2026-10-26)接受默认文件后端、Windows 风险文案和 pet-lab 写入边界 | “先 OS secure backend，再 OAuth”已不能作为默认开工顺序；系统后端未来可单独评估，并非永久禁止 |
| [0158](../../tasks/verifying/ZP-2026-0158-skill-execution-and-pet-authoring.md)明确图像连接 / 创作和 M2 不等待整个 OAuth / secure backend 体系 | 当前创作主线不存在必须完成整包 0036 的前置关系 |

当前产品文档与开放任务未选定首个 OAuth provider、具体订阅账号权益或登录场景。0129 仅保留“实际需要的订阅登录”条件；API key / optional / keyless 连接已经覆盖当前明确的主路径。该结论来自本仓库范围检查，不断言外部用户永远不需要 OAuth。

[ADR 0009](../../KB/decisions/0009-no-legacy-data-compatibility.md)的快速开发期数据策略也不授权删除真实凭据或省略恢复：它明确保留备份与回读要求，不能泛化为取消 secret 迁移安全边界。

## 实现核对

| 范围 | 当前事实 | 证据入口 |
| --- | --- | --- |
| provider / model 绑定、目录、resolver、聊天 / 标题 / 图片 / probe / auth-status | 已交付，受支持执行路线唯一使用 Pi | [Pi 执行层](../../architecture/ai/pi-execution-layer.done.md)、0129 平台与真实调用回执 |
| API key 多连接、保存 / 删除、refs-only 状态 | 已实现；连接级 ref 优先，保留明确的旧 provider fallback | [credentials.rs](../../../src-tauri/src/commands/ai/credentials.rs)、[credential store](../../../src/ai/ai-credential-store.ts)、0085 |
| 现有 API key 更新原子性 | 宿主进程内全局 Mutex 保护 read-modify-write，NamedTempFile + sync_all + persist 替换文件 | `credentials.rs` 的 `LOCAL_CREDENTIALS_WRITE_LOCK`、`mutate_local_credentials_file`、`write_local_credentials_file_unlocked` |
| 持久 typed secret / OAuth | 未实现；文件解析仅消费 `apiKey`，写回也生成该类型，OAuth entry 被忽略 | `credentials.rs`、[Rust 凭据测试](../../../src-tauri/src/commands/ai/tests.rs) |
| Pi OAuth 更新 broker | 未实现；当前 adapter 的 modify 只调用 callback 并返回结果，delete 无持久动作 | [connection-auth.mjs](../../../ops/pi/connection-auth.mjs) |
| renderer 明文返回能力完全退役 | 尚未满足；聊天 / probe 已不用，但 resolve IPC 仍注册且允许特定窗口 | [ai.rs](../../../src-tauri/src/commands/ai.rs)、[lib.rs](../../../src-tauri/src/lib.rs)、[driver](../../../src/ai/ai-tauri-credential-persistence.ts) |
| OS secure backend | 未接入；当前默认文件方案已获接受 | 0085、[凭据边界](../../architecture/ai/ai-credential-boundary.done.md) |

必须区分已有文件更新与未来 refresh broker：当前锁保护宿主内 API key 更新，不意味着多个独立 worker 已能把 OAuth token rotation 原子回写，也不证明跨应用进程串行。不能为规划 OAuth 把已有 Mutex / 原子文件替换说成空白。

### 可独立收尾的存量入口

`ai_resolve_local_credential` 仍返回单项明文，允许 main、pet-chat、pet-quick-input、pet-story。扫描 `src`、`ops`、`src-tauri/src` 的生产代码后，`resolveAiCredentialKey` 未发现业务调用方，`resolveCredential` 仅剩 helper / store / driver 转发层。

Hatch 的 [executor](../../../src-tauri/src/commands/hatch_tasks/executor.rs)、[应用备份](../../../src-tauri/src/commands/backup.rs)与[模型发现](../../../src-tauri/src/commands/ai/discovery.rs)均在原生侧读取凭据，不依赖这个 renderer resolve IPC。它是适合独立审计退役的候选；删除时需验证调用与窗口边界，不能连带删掉原生宿主凭据读取。当前发现属于可减少的能力暴露，不是已证实的越权漏洞。

## 收尾与拆分建议

建议结束旧组合目标，不将所有空框勾为完成。按[任务状态规则](../../tasks/README.md)，被后续任务吸收 / 原组合目标取消可以进入 `invalid`，并明确这是范围归档，已交付成果仍由 0129 / 0085 证明。直接进入 `done` 会与仍未实现的 OAuth 验收冲突；若仍承诺原全部范围，应先明确拆分归属再判断父任务状态。

| 部分 | 建议去向 | 开工条件 / 最小验收 |
| --- | --- | --- |
| 旧 0036 | 维护者接受范围处理后，按后续任务吸收 / 组合目标取消归档为 invalid | 收尾逐项保留完成、未交付与后续归属；更新引用和自动索引；不改写历史验收 |
| 明文 resolve IPC 残留 | 独立的小型安全 / 维护切片，优先于通用认证平台 | 复核消费者并退役命令和转发层；聊天、probe、发现、Hatch、备份与窗口权限回归；不改变文件后端 |
| OAuth 登录 | 有具体 provider 与订阅场景后重新立项；目前只保留条件性候选 | 一条完整路线涵盖登录、typed record、宿主 broker、refresh、重连、删除、双连接隔离及失败恢复；Pi 负责 provider-specific 算法 |
| 系统安全存储 | 独立可选安全评估，不自动排为 P1 或其他主线前置 | 明确新增威胁模型 / 用户需要与平台实现，再设计显式迁移、备份、恢复和批准范围；现行文件策略继续有效 |

typed secret 与宿主 broker 宜作为首个 OAuth 纵向切片的内部工作，不宜在没有消费者时单独建设通用 vault。目录热更与升级检查的 CI 自动 PR 也不应因 0129 的笼统后续引用自动塞进凭据任务；需要时归运行时维护范围。

仅把 0036 移到 deferred 可以停止制造“正在做”的印象，但仍保留混合范围；只刷新 Updated 也不能解决问题。整包重启则会重复已有工作并重新引入与 0085 冲突的前置，因此都不作为首选。

## 文档事实同步

本次修正三处已确认的漂移：

1. 0036 当前摘要加入 10-26 安全裁决、真实未交付项与本报告，原验收保留，不擅自勾选。
2. 凭据边界正文原称 pet-lab、默认文件后端、Windows 风险文案仍待维护者批准，与同文顶部 / Invariants 及 0085 冲突；同步为已接受，保留明文与平台局限。
3. ADR 0003 保留原决策记录，增补 10-26 后续裁决，限定“优先 OS secure storage”不再是当前默认实施要求。

这些是既有决定的事实回填，不是本次新增安全决定。

## 归档执行（2026-11-03）

维护者在收到调查结论后明确回复“好，按照你推荐的做吧”。据此：

- 将 0036 原文件由 doing 移至 [invalid](../../tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md)，以“旧组合目标取消、已交付部分被后续任务吸收”归档；旧未勾选项保留，不冒充全部完成。
- 建立 [ZP-2026-0165：AI 明文凭据解析 IPC 退役](../../tasks/done/ZP-2026-0165-ai-plaintext-credential-ipc-retirement.md)，范围只覆盖注册 / 策略 / 前端转发清理及必要回归；该历史记录时任务为 ready，运行时尚未实施。
- OAuth 与系统安全存储不创建无消费者的空任务；0036 收尾明确具体 provider / 账号需求与独立安全需求的重新立项条件，typed record / 宿主刷新 broker 随首个 OAuth 完整路线实现。
- 同步 ADR、长期凭据 / 聊天架构、0084 / 0085 / 0129 / 0158 的相关后续归属、历史证据链接与自动生成的任务索引；不改写既有实现与验收结果。

归档阶段仅执行文档归档与任务定义，没有修改凭据、Tauri 权限或运行时代码；随后维护者要求将这批文档提交到当前 `dev` 分支，本次不推送。

## 验证范围

- 只读核对任务、产品、ADR、架构、Git 历史及当前代码；未读取真实用户凭据或调用真实 provider。
- 定向测试：`npx vitest run ops/pi/connection-auth.test.mjs src/ai/ai-credential-store.test.ts src/ai/ai-provider-runtime-boundary.test.ts src/ai/ai-tauri-credential-persistence.test.ts --maxWorkers=2`，4 文件、34 项通过。它验证 API key 基线，不证明 OAuth、系统存储或双平台实机通过。
- 调查 / 归档阶段未重做平台验收；`npm run docs:index`、`npm run docs:check`、`git diff --check` 均通过。
- 2026-11-03 提交前在 `dev` / `3628ee7e` 基线上补跑仓库门禁：`npm test` 402 个文件通过，5,638 项通过、1 项跳过；`npm run build`（Pi 打包、TypeScript、Vite）通过，保留大于 500 kB chunk 的构建提示。文档与差异检查通过，独立复核确认提交范围仅包含本轮文档，不包含运行时代码或真实凭据。该结果不是 0165 的实施验收。
