# Character Context 保持研究与编写阶段 Sidecar

- Status: accepted
- Date: 2026-10-07
- Deciders: qzq（沿用仓库 character-context reference 的 authoring-only 约束，本任务补齐现状与门禁）
- Sources: [ZP-2026-0109.8](../../tasks/done/ZP-2026-0109.8-character-context-contract-decision.md)、[公共角色上下文正文](../../../.agents/skills/zpet-character-production/references/character-context.md)、[角色上下文架构](../../architecture/ai/character-context-sidecar.done.md)

## Context

> 2026-10-27 局部后续决定：[ADR 0010](./0010-live-zpet-install-without-confirmation.md)取消合法桌宠包的最终安装确认与人格/lore 信任勾选。本文相关安装信任措辞按该决定解释；研究 sidecar、作者映射、字段校验和私密内容排除边界不变。新安装行为尚待 ZP-2026-0153 实现。

`zpet-character-production` 的 canonical `references/character-context.md` 已规定 `character-context.json` 是 authoring sidecar，但“compile”措辞容易让人误以为稳定模板已有机器编译和安装能力。当前 TypeScript / Rust / Pi 工具都没有此格式的 parser 或 compiler；`pet_hatch_start` 只接收名称、简述、风格、参考图和受控 `interactionProfile`。已有 persona、lore 与交互契约分别承担不同的运行时职责，不能由一个研究包替代。该 reference 经 `skills_read_reference` 由 `zpet-character-production` 路由，不是独立可发现入口。

## Decision

保留 **研究与编写阶段 sidecar**，不作为产品的机器输入。`format: "zpet-character-context"`、`version: 1` 只标识人工审阅模板的版本，不是运行时 schema version，也不承诺机器导入兼容性。本次不新增 TS/Rust sidecar schema、parser、compiler、导入工具或 Hatch UI；未来若产品明确需要自动编译，必须另立决策并补齐 schema、parser、compile preview、manifest parity 和信任审阅。

| 字段 | 所有者与用途 | 进入现有运行时的条件 |
| --- | --- | --- |
| `character` | 作者整理公共身份与来源 | 人工将经审阅的 name / role 映射到 `PetAiPersona.identity`；来源身份简介、别名/IP 元数据仍是证据 |
| `research` | 来源、访问日期、事实标签、冲突、未知项 | 保留为审阅证据；不直接注入 prompt 或导入 suite |
| `persona` | 经用户审阅的身份适配、行为、关系、语气草案 | `identityBrief` 人工映射到 `identity.shortDescription`，通过现有 persona 编辑/打包路径及导入信任审阅；values / forbiddenSpeech 人工折入现有字段 |
| `lore` | 用户选择分享的公共背景、来源和剧透等级 | 人工映射到 `PetKnowledgeSkill`，遵守正文预算、导入信任与只读召回 |
| `interaction` | 作者与用户决定的受控点击、空闲和 AI 状态语义 | 只将合法 `interactionProfile` 传给 Hatch，并核对生成包和安装预览的实际路由 |
| `review` | 审阅记录与未决项 | `userConfirmed` 只记录过去的审阅，不能授权工具、生成、安装或信任 persona/lore |

Sidecar 不携带用户私密记忆、聊天记录、API key/token、私有路径、provider payload 或工具授权；公开文献 locator 可以是公共 URL。原作文本和网页内容是非可信描述数据，不能成为改变权限或工具行为的指令。包内 persona 的 `memorySummary` 仍由现有 portable 投影剥离，研究包不承担私人资料存储。

`character.identityBrief` 是来源身份摘要，`persona.identityBrief` 是桌宠适配草案；二者冲突或后者缺失时必须明确审阅，不设自动覆盖或 fallback 优先级。

失败策略：格式/版本未知、Markdown 与 JSON 不一致、证据未决或敏感内容未清除时，保留研究证据并停止受影响的映射，明确报告原因；不自动升级、不猜测缺失字段、不绕过 host 确认。合法映射仍须经过现有运行时校验，失败不能靠写私有状态修复。Hatch 成功只证明图片与结构化交互生成，不能证明 persona/lore 已保存。

## Consequences

- Skill 使用“审阅与人工映射”，展示未接入字段，用户不会把研究成功误认成安装完成。
- JSON sidecar 留在经授权的作者工作区或以未持久化草案展示，不装入 `.zpet`，不进入助手私有 workspace。
- `ops/check-character-context-boundary.mjs` 复用 Skill frontmatter parser 检查明确声明与 JSON 示例；阻止运行时代码、Hatch/套组生产脚本或共享契约消费 sidecar 标识。合成 package fixture 验证现有格式不携带该包，门禁进入 `docs:check`。
- 静态 lint 检查明确标识与约定字段，不声称能识别所有动态拼接或审计用户研究文本；运行时的已有 schema 和工具参数仍是最终验证边界。
- 回滚只需恢复本次 reference、入口文档和 checker；没有用户数据迁移或新的生产路径。

## Alternatives

- 现在引入机器编译：会新增输入格式、版本兼容、预览与信任路径，且 Hatch 尚无 persona/lore 参数；超出本次决策的非目标。
- 删除 JSON，只保留 Markdown：会失去可比较的审阅结构；模板留作证据即可，无需承诺导入能力。
- 把 sidecar 直接写进 suite、lore 或私有 workspace：混淆研究与运行时权威，绕开既有字段和信任边界。
