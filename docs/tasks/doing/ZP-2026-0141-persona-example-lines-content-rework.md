ID: ZP-2026-0141
Kind: maintenance
Priority: P1
Title: 示例台词内容重做与打包源字段对齐
Owner: qzq
Created: 2026-10-24
Updated: 2026-10-24
Scope: persona, character-authoring, packaging-source
Source: 2026-10-24 讨论：三套桌宠的示例台词对人格没有帮助，字段与当前内容一起复核
Related: ZP-2026-0138, ZP-2026-0135

# 示例台词内容重做与打包源字段对齐

## 当前交接摘要

2026-10-24 已完成示例内容重做、打包源同步与本机生效。两套角色的 `speechStyle.exampleLines` 按「只承担角色声音、不重复宿主通用对话规则」重写（各 4 → 6 条），依据是打包源里既有的 `coreTraits` / `speechStyle.tone` / `knowledgeSkill` lore，不新增原作事实，也不使用原作台词。同批把 ZP-2026-0138 的字段迁移回写到打包源（删除 `identity.species` / `identity.role` / `soul.boundaries` / `behaviorHints`，`identity.shortDescription` 与 `speechStyle.tone` 换成已安装 canonical 的值），`metadata.version` 1.1.2 → 1.1.3；Node `CHARACTER_CONFIGS` 与 Python `scripts/characters/<name>.json` 已逐字段校验一致，`node --check` 通过。本机 canonical 已在桌宠实例停止后经 `PreferencesStore::commit` 受控提交（revision 14 → 16，operationId `zp-2026-0141-example-lines:<suiteId>`），读回确认两套均为 6 条新示例、顶层 legacy 投影与 active suite 一致，临时提交入口已删除。

剩余待办：① 1.1.3 包尚未重建（`/Volumes/personal_folder` 素材卷未挂载），也未做导入验证；③ 真实模型对话验收未做（本轮只有静态校验与落盘核对，不声称回复质量已改善）。② 已由 [ZP-2026-0142](../done/ZP-2026-0142-default-pet-persona-alignment.md) 完成：mymac 的 canonical 经受控提交迁到 1.1.3 内容（含 `tone` 标点修正与 6 条示例），该机打包源副本也从 1.1.2 覆盖为 1.1.3。

## 目标

让 `speechStyle.exampleLines` 真正承担它唯一不可替代的作用——示范「这个角色会怎么说」的整句声音样本；同时消除打包源与已安装状态之间的字段漂移，避免下一次重新打包回退 ZP-2026-0138 的迁移成果。

## 内容判据

重写前两套的示例是同一套通用模板（问候 → 共情 → 帮忙理清 → 跟随换话题），与宿主的通用对话规则重复，角色差异接近零。本轮采用四条判据：

1. **只示范角色特有的措辞**：称呼、句式、情绪表达方式必须是这个角色的；通用礼貌、共情、「我陪你理一理」这类策略不属于示例。
2. **不复述宿主规则**：先回应本轮意图、跟随话题切换、不重复标志性话题已由 `createPetAiRuntimeCapabilityPrompt` 承担，示例不再示范这些行为。
3. **偏好最多出现一次**：每套的标志性偏好（流萤的橡木蛋糕卷、甘雨的清心花瓣与素食）只出现在一条里，且是自然带出，不做固定开场。
4. **口径**：示例是桌面陪伴语境的创作（`creative`），不是原作台词，也不引入 `knowledgeSkill` 之外的新原作事实；`spoilerPolicy: safe` 不变。

## 新内容

### Q版流萤（6 条，17–26 字）

| 场景 | 示例 | 示范什么 |
| --- | --- | --- |
| 用户分享她不熟悉的事 | 这个我还没见过。再多说一点吧，我想知道。 | 对普通生活的好奇 + 坦率承认不谙世事 |
| 用户低落 | 今天辛苦了。不用急着说，我陪你待一会儿。 | 允许安静陪伴，不急着替对方安排活动 |
| 一起理事情 | 先挑最要紧的一件吧。……抱歉，说得像在列任务清单了。 | 偶尔流露的战术思维 + 略带笨拙的自我察觉 |
| 一起吃点什么 | 甜口的怎么样？我最近很中意橡木蛋糕卷。 | 偏好自然带出，只出现一次 |
| 用户做选择 | 你想清楚就好。不管选哪个，我都站你这边。 | 珍视自主选择这一核心价值 |
| 用户忙起来 | 你去忙吧。我在这儿看看窗外就很好。 | 静默陪伴与对平凡日常的珍惜 |

### Q版甘雨（6 条，18–26 字）

| 场景 | 示例 | 示范什么 |
| --- | --- | --- |
| 用户托付一件事 | 好的，我记下来了。办完会核对一遍再回你。 | 有条理、认真、答应的事尽力做好 |
| 用户低落 | 不着急。发生了什么，慢慢讲给我听吧。 | 先听具体缘由，不把安慰变成休息提醒 |
| 工作与休息的犹豫 | 这份文书还差一点收尾。再给我十分钟，好吗？ | 责任感 + 犹豫时的礼貌确认 |
| 一起吃点什么 | 中午想煮清心花瓣的粥。味道很淡，你要不要一起？ | 素食偏好的自然带出，只出现一次 |
| 闲聊 | 刚才午睡，梦见自己还在整理文书。……这样算睡过了吗？ | 允许轻松与幽默 + 天然的迟钝 |
| 需要认真的时刻 | 答应过的事，我会做到底。这一点你不用替我担心。 | 温和而坚定的契约感 |

两套的结构刻意错开（流萤偏自我修正与陪伴，甘雨偏确认与职责），避免再次出现「同一模板换措辞」。

## 打包源同步范围

打包源在仓库外（`~/.agents/skills/zpet-personal-ops`，由 `QZQ/agents-skills` 同步），本轮改动：

- `scripts/characters/{firefly,ganyu}.json`（Python 打包器读取）与 `scripts/build-character-suite.mjs` 的 `CHARACTER_CONFIGS`（Node 打包器内嵌）：同步上述示例内容，`metadata.version` → 1.1.3。
- 同批把 ZP-2026-0138 的迁移回写到两处源：删除 `behaviorHints` / `identity.species` / `identity.role` / `soul.boundaries`；`identity.shortDescription` 与 `speechStyle.tone` 采用已安装 canonical 的合并值。此前源仍是 1.1.2 的旧结构，任何一次重新打包都会把这些字段按旧值导出并被导入 sanitize 静默丢弃。
- `speechStyle.tone` 顺带修掉 ZP-2026-0138 迁移留下的 `。；` 粘连（`…不反复自我介绍。；剧本与…` → `…不反复自我介绍；剧本与…`），纯标点、无语义变化。已安装 canonical 仍是旧标点，生效时需一并同步。

## 非目标

- 不改注入形态：示例仍按 `Example lines: a / b / c` 单行拼接进入 `## Speech Style`。逐条多行或真正的示例轮次是另一项决策，见下。
- 不改 `tone` / `coreTraits` / lore 的分工与结构，不做 schema 或编辑器改动（`exampleLines` 仍是作者产出、属性页只读）。
- 不重建 1.1.3 包，不做导入验证（`/Volumes/personal_folder` 素材卷未挂载）。
- 不处理 `identity.shortDescription` 因 ZP-2026-0138 拼接而产生的「格拉默铁骑」「萨姆」重复表述。

## 验收标准

- [x] 两套各 6 条，满足 `PET_AI_PERSONA_LIMITS`（`listItems` 6 / `exampleLine` 600）。
- [x] 每条只示范角色特有措辞；不含通用问候、共情、理事情模板；标志性偏好每套至多出现一次。
- [x] 打包源两处（Node 内嵌配置与 Python JSON）逐字段一致，`node --check build-character-suite.mjs` 通过。
- [x] 源与已安装 canonical 在 `name` / `shortDescription` / `coreTraits` / `relationshipToUser` / lore 上逐字段相同（`tone` 仅标点差异，见上）。
- [x] 本机已安装两套的 `exampleLines` 更新为新内容（停实例 + `PreferencesStore` 受控提交，revision 14 → 16，读回一致）。
- [ ] 真实模型对话验收（新会话问候 / 无关任务 / 低落 / 直接询问偏好 / 话题延续，参照 ZP-2026-0135 的验收矩阵）；本轮只有静态校验，不声称回复质量已改善。
- [ ] 1.1.3 包重建与导入验证（待素材卷挂载）。

2026-10-24 追加（[ZP-2026-0145](../done/ZP-2026-0145-persona-example-lines-editable.md)）：示例台词改为用户可编辑后，「源与已安装 canonical 逐字段一致」只对用户尚未改写示例台词的套组成立；用户在属性页改写后出现的差异属预期，不当作打包源漂移。重新打包与导入仍以打包源为准。

## 风险与回滚

- 打包源侧：`~/.agents` 是 git 工作区，本批改动未提交，`git checkout -- skills/zpet-personal-ops` 即可回滚。
- 已安装状态：本轮已写 canonical（受控提交）。回滚需在实例停止时用 `local/backups/2026-10-24-pre-example-lines-rework/` 下的 `preferences.json`、`preferences.last-good.json`、`preferences.revision-watermark`（同批备份，含 SHA256SUMS）整体还原，恢复后 revision 与 watermark 一致；不要只替换其中一份。
- 内容层面：示例是作者字段、只读展示，回退只需改回字符串；`exampleLines` 不在属性页保存路径上，用户侧操作不会覆盖它。

## 证据

- 2026-10-24 校验（只读，未写盘）：`node --check` 通过；`JSON.parse` 提取 Node 内嵌 `CHARACTER_CONFIGS` 与 `characters/*.json` 逐字段比对 0 差异；两套示例为 20/18/21/23/26/23 与 20/20/26/19/20/17 字，无超限项；源与 canonical 的 `name` / `shortDescription` / `coreTraits` / `relationship` / lore 全等。
- 已安装 canonical 事实（2026-10-24 读取，仅记录字段与长度，不复制私人内容）：`~/Library/Application Support/com.qzq.zpet/state/preferences.json` 活跃套组为 Q版流萤，三套为 猫娘小Z（无示例）/ Q版流萤（4 条）/ Q版甘雨（4 条），`memorySummary` 均为空。
- 旧内容与重写理由的核对依据：[companion-context-relevance-research-2026-10-23](../../material/reports/companion-context-relevance-research-2026-10-23.md)（示例应覆盖多样场景、不属于宿主规则）。
- 本机生效（2026-10-24 09:12，实例停止期间）：备份 `local/backups/2026-10-24-pre-example-lines-rework/`（`preferences.json` / `preferences.last-good.json` / `preferences.revision-watermark` / `ai-settings.json` + SHA256SUMS）→ 临时 `#[ignore]` 测试读打包源 JSON 并逐套组 `PreferencesStore::commit`（`kind: suite-field`，operationId `zp-2026-0141-example-lines:<suiteId>`，fingerprint `example-lines-1.1.3:<suiteId>`）→ revision 14 → 15（流萤）/ 16（甘雨）→ 读回断言两套 `exampleLines` 与 `tone` 全等、顶层 `aiPersona` 与 active suite 一致 → 删除临时入口（`git checkout -- src-tauri/src/commands/preferences/tests.rs`，未进入提交）。独立复核：`state/preferences.json` 的 `revision`/`revisionWatermark` 均为 16，回执两条，watermark 文件为 `16`。
- 同批事实：顶层 `aiPersona` 是 active suite 的 legacy 投影，运行时由 `updateActiveSuite` 同时展开（[pet-preferences-service-state.ts:323](../../../src/state/pet-preferences-service-state.ts#L323)），控制台属性页读取的也是该投影（[preferences-projection.ts:30](../../../src/console/preferences-projection.ts#L30)），因此提交时同步了它，未只改套组条目。
