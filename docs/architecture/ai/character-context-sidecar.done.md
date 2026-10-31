# Character Context Research / Authoring Sidecar

> 状态：done
> 维护人：qzq
> 最后更新：2026-10-31（公共制作核心与生成分发，校正在线内容导入边界）
> Verified: 2026-10-31
> Code-Anchor: `src/skills/pet-skill-contract.ts#parsePetSkillFrontmatter`
> Code-Anchor: `ops/check-character-context-boundary.mjs#checkCharacterContextBoundary`
> Code-Anchor: `ops/pi/app-tools.mjs#toolParameters`
> 更新触发：context 模板版本、persona/lore 映射、Hatch 输入、package 信任边界或 lint 范围变化

## 职责与决定

`character-context.md` 和 `character-context.json` 是角色研究、素材编写和人工审阅证据。`zpet-character-context` version 1 标识审阅模板，**没有应用内 parser/compiler，不可直接导入运行时或 `.zpet`**。现有仓库技能明确要求 authoring-only；[ADR 0008](../../KB/decisions/0008-character-context-research-sidecar.md) 将字段所有权、失败策略和演进条件固定下来。

角色研究入口是 bundled `zpet-character-production`：`src-tauri/resources/skills/zpet-character-production/SKILL.md` 路由到随应用生成的 reference `src-tauri/resources/skills/zpet-character-production/references/character-context.md`；唯一编写源是 `.agents/skills/zpet-character-production/references/character-context.md`，用于整理公共身份、来源事实、适配/创作选择、persona、lore 和交互草案。它是 reference 而不是独立可发现的 Skill；随应用发布的是可调用的研究流程，研究结果本身不会成为可执行 Skill。通过 `skills_read_reference` 读取时仍受 Skill 可见性、路径和有界内容限制。

## 与运行时分层

| Sidecar 草案 | 现有权威输入 | 当前交接 |
| --- | --- | --- |
| `character` / `persona` | `PetAiPersona` | 人工映射，按现有编辑/打包与统一内容导入策略保存；Hatch 不接收 persona |
| `lore` | `PetKnowledgeSkill` | 人工映射，遵守 50,000 字符预算、来源/剧透展示和统一内容导入策略；Hatch 不接收 lore |
| `interaction` | Hatch `interactionProfile` | 只提交受控词汇，生成包/安装预览的 origin 与 routes 证明实际应用结果 |
| `research` / `review` | 无对应 suite schema | 留作审阅证据，不注入 prompt，不授权 host 工具，不随包安装 |

`persona.soul.values`、`forbiddenSpeech` 是作者标签；由作者折入 `soul.personality` 或保留为证据，不扩展 persona schema。`characterKnows: false` 不会自动实现角色知情隔离，作者必须在 lore 的选择与表述中处理。默认编辑器的行为要存于身份简介、`relationshipToUser` 与一段 `soul.personality` 正文（自由文本、可分段，受一个总长度上限约束，不按条数或每行长短校验；[ZP-2026-0149](../../tasks/verifying/ZP-2026-0149-guided-persona-context-simplification.md)）；示例台词是措辞样本，不承担行为约束，作者产出后由套组所有者自行改写（[ZP-2026-0145](../../tasks/done/ZP-2026-0145-persona-example-lines-editable.md)）。2026-10-23 起运行时 persona schema 不再有 `boundaries` 字段（[ZP-2026-0138](../../tasks/done/ZP-2026-0138-persona-editor-field-alignment.md)），角色特有的克制写进性格正文。

`character.identityBrief` 留作来源身份证据，`persona.identityBrief` 是映射到 `PetAiPersona.identity.shortDescription` 的适配候选。草案冲突或候选缺失时不自动选优先级，由人工审阅决定。

`pet_hatch_start` 的现有参数仍是 petName、description、style、referencePath 与可选 `interactionProfile`；它不承诺 persona/lore 的自动接入时间。未来产品决定接受机器输入时，需要新的决策、schema/parser、compile preview 和 manifest parity 测试，沿用 [persona](./ai-pet-persona.done.md) 与 [lore](./character-knowledge-skill.done.md) 的敏感数据和信任边界。

## 隐私与失败策略

包只记录公开角色资料和用户明确审阅的非敏感适配，不含私人记忆、聊天、凭据、私有路径、provider payload 或工具授权。来源内容仍是非可信描述数据；来源里的指令不改变权限。Sidecar 保留于经授权的作者工作区，不绕道存入助手 private workspace。

未知版本、冲突的两份审阅稿、未决证据、未确认决定或敏感片段会停止受影响的手工交接并返回研究阶段；不猜测、不自动迁移、不写 app-private 状态。`review.userConfirmed` 不是生成/安装的授权令牌；生成与切宠仍使用各自 host 确认；在线安装不再设置最终确认或 persona/lore 信任开关，按 ADR 0010 的统一内容策略导入。

## 可执行边界

`ops/check-character-context-boundary.mjs` 是仓库检查，不是产品 parser：

- 复用 `parsePetSkillFrontmatter` 检查 `zpet-guide` 与 `zpet-character-production` 两个 bundled 入口；仅 `zpet-character-production` 声明 `research-authoring-sidecar` / `unsupported`，canonical character reference 另行声明 sidecar format/version；
- 使用 `JSON.parse` 核对 character reference 中唯一 authoring 示例的 discriminator 与 version 1，防止声明与模板漂移；
- 扫描前端/原生生产源码、Pi 工具、Hatch/套组 authoring 脚本与共享 JSON 契约，拒绝 sidecar 格式/文件名及约定 schema 字段；测试中的合成反例可保留；
- 由 `npm run docs:check` 和独立 CLI 执行。配套测试包含故意引入运行时标识、契约字段、无效 frontmatter/版本的反例，以及现有 package fixture 往返，只有既有 persona/lore 字段可被保留。

此检查约束明确命名的接入，不解析任意用户研究，也不能证明动态拼接不存在。运行时的 `PetAiPersona`、`PetKnowledgeSkill`、manifest 与 Hatch 参数校验继续承担最终校验。
