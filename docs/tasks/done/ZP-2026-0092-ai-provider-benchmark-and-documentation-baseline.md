ID: ZP-2026-0092
Kind: maintenance
Priority: P2
Title: AI Provider 开源对标与长期文档基线
Owner: qzq
Created: 2026-09-27
Updated: 2026-10-02
Scope: docs, ai, product, architecture
Source: 2026-09-27 AI 模型配置开源发行审计
Depends-On: -
Related: ZP-2026-0006, ZP-2026-0084, ZP-2026-0090

# AI Provider 开源对标与长期文档基线

## 当前交接摘要（2026-10-02，已验收）

- 已完成：ZCode 专项 material report、ADR 0006 增补 ZCode、AI provider configuration / credential boundary 的当前实现与目标任务区分、导航与索引更新。无运行时代码改动。
- 本次验收无剩余门禁；外部事实固定在 2026-09-28 核对时点，智谱 / ZCode 变化后按“局限”节复核。
- 当前事实入口：[ADR 0006](../../KB/decisions/0006-agent-product-benchmark-baseline.md)、[ai-provider-configuration.done.md](../../architecture/ai/ai-provider-configuration.done.md)、[ai-credential-boundary.done.md](../../architecture/ai/ai-credential-boundary.done.md)。

## 目标

把 OpenBitFun、OpenCode 和智谱 ZCode 的对标边界写入长期资料，避免后续把 UI 参考、Provider 架构、账号服务和桌宠产品语义混在一起。

## 当前事实与入口（立项时）

- [benchmark baseline](../../KB/decisions/0006-agent-product-benchmark-baseline.md) 当时固定的是 OpenBitFun、OpenClaw、OpenCode，没有 ZCode。
- OpenBitFun 研究已经覆盖 Provider vault、ACP 和设置 UI。
- ZCode 官方文档补充了首启账号连接、Coding Plan endpoint、模型权限和自定义 Provider 事实。

## 计划分步交付

1. 新增 ZCode 专项 material report，固定官方仓库 / 文档链接和核对日期。
2. 更新 benchmark baseline，明确四个项目分别用于产品形态、Provider 分层、首启配置和账号连接参考。
3. 更新 AI provider configuration / credential boundary 文档，标记当前实现与目标任务的差异。
4. 为每个未实现结论链接对应任务，避免长期文档把 proposed 方案写成 done 事实。

## 证据与回执（2026-09-29）

- 步骤 1 完成：新增 [ZCode 连接与 Provider 配置调查](../../material/reports/zcode-provider-connection-research-2026-09-28.md)，固定官方文档 URL（2026-09-28 核对）、开源仓库 `zai-org/ZCode` tag `v3.14.3`（commit `29628c9acdb8`，Apache-2.0，仓库仅 3 个提交、无开源前历史）与内置 Provider 目录 `revision 30`。
- 步骤 2 完成：[ADR 0006](../../KB/decisions/0006-agent-product-benchmark-baseline.md) 增补智谱 ZCode 为第四个一级对标对象（限定 Provider / 账号连接与首启配置参考），并逐项写明四个对象的适用范围与不可照搬部分；[material/README.md](../../material/README.md) 的“当前对标基线”同步。
- 步骤 3/4 完成：[ai-provider-configuration.done.md](../../architecture/ai/ai-provider-configuration.done.md) 新增“与 ZCode 的关系”和“当前实现与目标任务的边界”（逐条链接 ZP-2026-0089 / 0090 / 0091 / 0093）；[ai-credential-boundary.done.md](../../architecture/ai/ai-credential-boundary.done.md) 新增 ZCode 账号连接 / OAuth 边界说明并扩展 Non-goals；[AGENT_NAV.md](../../AGENT_NAV.md) 对标入口行同步。
- 验证：`npm run docs:index` 重新生成任务看板；`npm run docs:check` 通过（路径引用、相对链接、看板覆盖、records 追踪）。本任务未改运行时代码，`npm run build` 不作为门槛，未运行。
- 提交：本任务分支 `ai/zp-2026-0092-provider-docs` 上的 ZP-2026-0092 提交。

## 验收标准

- [x] 文档明确 OpenBitFun、OpenCode、ZCode 的适用范围和不可照搬部分。（ADR 0006 四个对象逐项列出；ZCode 细化在 material report“对 z-pet 的适配边界”）
- [x] 所有外部事实带版本、commit 或核对日期。（ZCode report 固定 tag/commit/核对日期；OpenBitFun / OpenCode / OpenClaw 沿用既有报告中的固定版本，未新增未固定版本的外部断言）
- [x] 当前代码事实、目标方案和历史调查不会混用。（长期文档新增“当前实现与目标任务的边界”，未实现结论全部链接 proposed 任务）
- [x] `npm run docs:index`、`npm run docs:check` 通过。

## 非目标、风险与回滚

- 本任务不修改运行时代码，也不因为对标资料自动引入 OAuth 或外部 harness。
- 外部项目快速变化时，过期结论必须标记为待复核，而不是直接删除历史证据。

## 遗留待复核

- ZCode 在线文档无版本号，只能按核对时间（2026-09-28）引用；智谱套餐 / endpoint 变化后需复核官方页面，并在后续 provider 任务中更新推荐快照。
- ZCode 开源仓库自 2026-09-20 才存在且无开发历史，`revision 30` 的内置目录结构可能随版本变化；后续引用需重新固定 tag。

## 收尾记录（2026-10-02）

- 审核结论：验收通过，移入 `done/`。
- 审核依据：四项文档验收标准均已勾选；ZCode 研究报告、ADR、长期架构文档、导航和任务看板均已同步，`npm run docs:index` 与 `npm run docs:check` 已通过。外部事实的后续复核属于维护性约束，不阻塞本次收尾。
