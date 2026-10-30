ID: ZP-2026-0141
Kind: maintenance
Priority: P1
Title: 示例台词内容重做与打包源字段对齐
Owner: qzq
Created: 2026-10-24
Updated: 2026-10-30
Scope: persona, character-authoring, packaging-source
Source: 2026-10-24 讨论：三套桌宠的示例台词对人格没有帮助，字段与当前内容一起复核
Related: ZP-2026-0138, ZP-2026-0135

# 示例台词内容重做与打包源字段对齐

## 当前交接摘要

2026-10-30 收尾：两套角色的 `speechStyle.exampleLines` 均为 6 条，打包源 Node / Python 配置逐字段一致，版本为 1.1.3。复查时发现 Node 内嵌配置实际仍为 1.1.2，已补齐 persona 字段与版本后重建；Python 与 Node 候选包的 persona、lore、34 张资产内容及 13 组 / 9 路由一致，gallery 项目的排序与生成 ID 因实现不同而不同。Python 包作为验收产物保存于 NAS 素材库根目录的 `Q版流萤-1.1.3.zpet` 与 `Q版甘雨-1.1.3.zpet`，原有文件未覆盖。

两包经主应用 `ops/import-zpet.mjs` 在干净隔离 AppLocalData 中执行 `--apply`：revision 63 → 65、asset index 0 → 68、2 套均提交，`unresolvedAssetRefs` 为空，缺失资产字节为 0，最终状态 `consistent=true`。当前正式 AppLocalData 仅做只读 dry-run（revision 63 / asset index 7），未安装重复套组或修改用户状态。DeepSeek `deepseek-flash` 真实模型验收共 12/12 请求完成，覆盖两角色各 5 类场景及各 2 轮话题延续；脱敏回执位于本机忽略目录 `local/e2e/persona-0141-live-matrix-20261030.json`。旧阶段的受控 canonical 提交（revision 14 → 16）及 mymac 同步仍按 [ZP-2026-0142](../done/ZP-2026-0142-default-pet-persona-alignment.md) 记录。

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
- 不改 `tone` / `coreTraits` / lore 的分工与结构，不做 schema 或编辑器改动；`exampleLines` 的逐条编辑能力已由 [ZP-2026-0145](../done/ZP-2026-0145-persona-example-lines-editable.md) 交付。
- 不处理 `identity.shortDescription` 因 ZP-2026-0138 拼接而产生的「格拉默铁骑」「萨姆」重复表述。

## 验收标准

- [x] 两套各 6 条，满足 `PET_AI_PERSONA_LIMITS`（`listItems` 6 / `exampleLine` 600）。
- [x] 每条只示范角色特有措辞；不含通用问候、共情、理事情模板；标志性偏好每套至多出现一次。
- [x] 打包源两处（Node 内嵌配置与 Python JSON）逐字段一致，`node --check build-character-suite.mjs` 通过。
- [x] 源与已安装 canonical 在 `name` / `shortDescription` / `coreTraits` / `relationshipToUser` / lore 上逐字段相同（`tone` 仅标点差异，见上）。
- [x] 本机已安装两套的 `exampleLines` 更新为新内容（停实例 + `PreferencesStore` 受控提交，revision 14 → 16，读回一致）。
- [x] 真实模型对话验收：2026-10-30 使用 DeepSeek `deepseek-flash`、当前 canonical persona 与生产 `createPetAiPersonaSystemPrompt` / `ops/pi/agent.mjs::runTurn` 路径；文件、web、pet feedback、app tools 全关闭；12 次请求全部完成且回复非空。两角色各测新会话问候、无关任务、低落、直接偏好与两轮话题延续。脱敏摘要与局限见 `local/e2e/persona-0141-live-matrix-20261030.json`（本机忽略文件，不入 Git）。这是单模型小样本定性验收，不代表跨模型或长期重复率；lore 未注入，新增感官细节未做原作事实核验。
- [x] 1.1.3 包重建与导入验证：Python / Node 打包结果均为 v2、各 34 资产、13 动作组、9 路由；persona 与 lore 逐字段相同，各 6 条示例、无私人记忆，资产内容 SHA-256 多重集一致。Python 包在 NAS 素材库根目录以带版本文件名保存。当前 AppLocalData dry-run 两包均 `importable`；干净隔离 AppLocalData 的完整 `--apply` 两包均提交，资产索引与全部引用一致。复现命令与 SHA-256 见「证据」。

2026-10-24 追加（[ZP-2026-0145](../done/ZP-2026-0145-persona-example-lines-editable.md)）：示例台词改为用户可编辑后，「源与已安装 canonical 逐字段一致」只对用户尚未改写示例台词的套组成立；用户在属性页改写后出现的差异属预期，不当作打包源漂移。重新打包与导入仍以打包源为准。

## 风险与回滚

- 打包源侧：`~/.agents/skills/zpet-personal-ops` 是独立 git 工作区，`scripts/build-character-suite.mjs` 在本任务中修正到 1.1.3；两个 Python 角色 JSON 在本轮开始前已存在未提交修改，本次未覆盖它们。回滚时只处理 Node 文件中本任务变更，避免重置整个 skill 目录。
- 已安装状态：本轮已写 canonical（受控提交）。回滚需在实例停止时用 `local/backups/2026-10-24-pre-example-lines-rework/` 下的 `preferences.json`、`preferences.last-good.json`、`preferences.revision-watermark`（同批备份，含 SHA256SUMS）整体还原，恢复后 revision 与 watermark 一致；不要只替换其中一份。
- 内容层面：示例是可随套组导出、导入和编辑的 persona 字段；回退只需改回字符串并走受控保存，用户侧编辑不会改变打包源。

## 证据

- 2026-10-24 校验（只读，未写盘）：`node --check` 通过；`JSON.parse` 提取 Node 内嵌 `CHARACTER_CONFIGS` 与 `characters/*.json` 逐字段比对 0 差异；两套示例为 20/18/21/23/26/23 与 20/20/26/19/20/17 字，无超限项；源与 canonical 的 `name` / `shortDescription` / `coreTraits` / `relationship` / lore 全等。
- 已安装 canonical 事实（2026-10-24 读取，仅记录字段与长度，不复制私人内容）：`~/Library/Application Support/com.qzq.zpet/state/preferences.json` 活跃套组为 Q版流萤，三套为 猫娘小Z（无示例）/ Q版流萤（4 条）/ Q版甘雨（4 条），`memorySummary` 均为空。
- 旧内容与重写理由的核对依据：[companion-context-relevance-research-2026-10-23](../../material/reports/companion-context-relevance-research-2026-10-23.md)（示例应覆盖多样场景、不属于宿主规则）。
- 本机生效（2026-10-24 09:12，实例停止期间）：备份 `local/backups/2026-10-24-pre-example-lines-rework/`（`preferences.json` / `preferences.last-good.json` / `preferences.revision-watermark` / `ai-settings.json` + SHA256SUMS）→ 临时 `#[ignore]` 测试读打包源 JSON 并逐套组 `PreferencesStore::commit`（`kind: suite-field`，operationId `zp-2026-0141-example-lines:<suiteId>`，fingerprint `example-lines-1.1.3:<suiteId>`）→ revision 14 → 15（流萤）/ 16（甘雨）→ 读回断言两套 `exampleLines` 与 `tone` 全等、顶层 `aiPersona` 与 active suite 一致 → 删除临时入口（`git checkout -- src-tauri/src/commands/preferences/tests.rs`，未进入提交）。独立复核：`state/preferences.json` 的 `revision`/`revisionWatermark` 均为 16，回执两条，watermark 文件为 `16`。
- 同批事实：顶层 `aiPersona` 是 active suite 的 legacy 投影，运行时由 `updateActiveSuite` 同时展开（[pet-preferences-service-state.ts:323](../../../src/state/pet-preferences-service-state.ts#L323)），控制台属性页读取的也是该投影（[preferences-projection.ts:30](../../../src/console/preferences-projection.ts#L30)），因此提交时同步了它，未只改套组条目。
- 2026-10-30 打包源复核与修复：素材卷已挂载，甘雨 / 流萤源目录各有 34 张 WebP，13/13 必需槽位齐全；Python `--dry-run` 与 Node `--dry-run` 均通过。发现 Node 内嵌配置仍为 1.1.2，包含旧示例与已迁移字段；已将 `metadata.version`、persona、tone 与 Python JSON 对齐。`node --check` 与 Python `py_compile` 通过。两种 builder 输出的 metadata version、persona、knowledgeSkill、动作组、路由和资产内容哈希相等；gallery item 排序 / ID 生成不同，不据此声称完整 manifest 字节或序列完全相同。
- 2026-10-30 包验收：Python 生成包 SHA-256：流萤 `b74ae1fc62b708c4593fd12d26c0cc9d81e9fd6f406c814ae51c189c8297e006`，甘雨 `facd0f91b874d8c353d4b683aac7cd54568e0863eb07a6f61d0d23cb6d6ba947`。NAS 文件路径为 `/Volumes/personal_folder/Sync/WorkSpace/Z-Pet图像资源/Q版流萤-1.1.3.zpet` 与 `/Volumes/personal_folder/Sync/WorkSpace/Z-Pet图像资源/Q版甘雨-1.1.3.zpet`；逐包 `zpet-to-directory` 读出 34 assets / 34 gallery。当前正式 AppLocalData 的导入器 dry-run 均为 `importable`，revision 63 / asset index 7 未变。
- 2026-10-30 完整导入回执：干净隔离根 `/tmp/zp0141-clean-app`，执行 `node ops/import-zpet.mjs --app-data /tmp/zp0141-clean-app --apply --json <流萤包> <甘雨包>`；流萤 / 甘雨分别提交到 revision 64 / 65，asset index 最终 revision 68、68 个资产、2 个套组，`unresolvedUserAssetRefs=[]`、`assetIdsWithMissingBytes=[]`、`consistent=true`。正式用户 AppLocalData 未执行 apply。另一次基于正式状态副本的试验发现一只既有套组本就含缺失资产字节；该缺口不属于本次导入的两个套组，故改用空套组隔离根复验成功，不把正式状态全局一致性作为本任务结论。
- 2026-10-30 定向测试：`npx vitest run src/suite/pet-suite-package-open.test.ts src/suite/pet-suite-package-import.test.ts src/suite/pet-suite-package-archive.test.ts src/suite/pet-suite-package-source.test.ts`，4 个文件 / 59 项通过。
- 2026-10-30 真实模型验收：DeepSeek `deepseek-flash` / `openai-compatible` / `openai-chat-completions`，endpoint `https://api.deepseek.com`；`runTurn` 12 次请求、12 条非空有效回复。无关任务均直接处理、没有展开背景；低落场景先倾听；直接偏好正确回答橡木蛋糕卷 / 清心花瓣；话题延续各两轮且保持偏好一致。单模型、小样本；未载入 lore，模型补充的感官细节未作为原作事实。原始回复未保存，脱敏回执在 `local/e2e/persona-0141-live-matrix-20261030.json`。
