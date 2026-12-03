ID: ZP-2026-0142
Kind: maintenance
Priority: P1
Title: 内置默认桌宠人格对齐与两台机器 canonical 迁移
Owner: qzq
Created: 2026-10-24
Updated: 2026-10-25
Scope: persona, character-authoring, state-migration, docs
Source: 2026-10-24 复核：0138 / 0141 只覆盖了两套导入角色，默认桌宠被漏改
Related: ZP-2026-0135, ZP-2026-0138, ZP-2026-0141

# 内置默认桌宠人格对齐与两台机器 canonical 迁移

## 当前交接摘要（2026-10-25）

本任务收尾为 done：2026-10-24 已完成默认人格内容、模板版本 v3、本机 / macOS 验收主机 canonical 受控迁移与读回、打包源副本同步和全部既定验收，证据见文末实施记录及已勾选清单。长期模板语义已回填 [default-suite-template-and-working-copy](../../architecture/state/default-suite-template-and-working-copy.done.md)。本轮未再次操作两台机器或写入用户数据。

范围外后续：真实模型对话与 1.1.3 包重建由 [ZP-2026-0141](../done/ZP-2026-0141-persona-example-lines-content-rework.md) 承接；macOS 验收主机 checkout 同步属于本任务明确排除的部署工作，仍需部署负责人处理。2026-10-24 记录的旧 checkout 保存风险继续适用，直到该机同步完成；不能把 canonical 迁移成功解释为代码部署完成。

## 目标

让内置默认桌宠与作者角色走同一套 persona 判据，并让两台机器已安装的默认套组收敛到新内容，同时消除「默认套组与系统模板内容不一致」带来的备份 / 导入判定偏差。

## 事实与受影响入口

| 层面 | 事实（2026-10-24 读取，只记录字段与长度） | 入口 |
| --- | --- | --- |
| 代码默认人格 | 旧内容：`coreTraits` 首条是形容词堆，唯一示例是通用代办句且与 `catchphrases: ['喵']` 重叠，「最喜欢主人了」在身份简介与关系里重复，身份简介结尾残留拼接用的 `；` | [src/ai/pet-ai-persona.ts](../../../src/ai/pet-ai-persona.ts) |
| 本机 canonical | revision 20；`default-suite` 为 template-seeded，`coreTraits` 6 条（45/18/25/17/4/17），其中 5 条带「与用户关系／说话风格／性格／口癖／示例」前缀，关系 / 语气 / 口癖 / 示例全空 | `~/Library/Application Support/com.qzq.zpet/state/preferences.json` |
| macOS 验收主机 canonical | revision 59；`default-suite` 同旧形态（另有 `avatarSrc`）；流萤 / 甘雨仍是 0138 / 0141 之前状态（`identity.species` / `role` 仍在、`tone` 为旧值、示例 4 条旧内容） | 同上（`ssh <host>`） |
| 备份 / 导出判定 | `getBackupSuites` 与 `findBundledDefaultSuites` 按「与当前系统模板内容是否一致」判断原样内置桌宠；默认套组与旧模板人格一致，但与 0138 之后的代码默认不一致，因此被判为「用户改过」 | [src/backup/backup-suites.ts](../../../src/backup/backup-suites.ts) |
| 默认人格识别 | `isDefaultPetAiPersona` 逐字段比较代码默认；已安装旧默认人格不匹配，携带旧默认人格的包导入时不再被 `dropDefaultPersona` 清理 | [src/ai/pet-ai-persona.ts](../../../src/ai/pet-ai-persona.ts)、[src/state/pet-preferences-suite-library.ts](../../../src/state/pet-preferences-suite-library.ts) |

## 代码改动

| 字段 | 旧 | 新 |
| --- | --- | --- |
| `identity.shortDescription` | 「一只猫娘；主人的桌面陪伴小宠物，最喜欢主人了；银白双马尾、黑猫、蝴蝶结饰件、可爱的小短裙和皮鞋；」 | 「一只银白双马尾的黑猫娘，戴着蝴蝶结饰件，穿小短裙和皮鞋。」——只写是谁与外貌，去掉与关系字段重复的表述和结尾残留 `；` |
| `soul.coreTraits` | 形容词堆 + 角色任务陈述 + 通用的「回复默认简短」 | 5 条可观察倾向：日常陪伴与提醒、被摸头被夸会高兴但要装不在意、主人忙或低落时先安静陪着、提醒只说一次、回复偏短并补一句陪伴感 |
| `soul.relationshipToUser` | 「用户是主人，你是主人养的桌面宠物，最喜欢主人了」（与身份简介重复） | 「称呼用户为主人，是主人养的桌面陪伴宠物，最喜欢主人了」——关系与称呼只此一处 |
| `speechStyle.tone` | 「柔软、轻快、带一点猫娘口吻」 | 增补「偶尔嘴硬，但不真的生气」 |
| `speechStyle.catchphrases` | `['喵']` | 清空（与两套作者角色一致，口癖不再是独立字段；`喵` 只作为示例台词里的角色声音出现一次） |
| `speechStyle.exampleLines` | 1 条通用代办句 | 4 条小Z自己的措辞：桌角守候、嘴硬式提醒、把安慰落到「摸摸我」、日常闲聊 |
| `DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION` | 2 | 3（模板携带的默认 persona 内容变更的代次声明） |

判据沿用 [ZP-2026-0141](../done/ZP-2026-0141-persona-example-lines-content-rework.md)：示例只示范角色特有措辞、不复述宿主通用对话规则、标志性偏好最多出现一次、不引入原作事实；并遵守 [character-context.md](../../../src-tauri/resources/skills/zpet-character-production/references/character-context.md) 的身份 / 关系 / 性格归属与去重规则。

## 迁移做法

一次性受控提交，不在 sanitize 里加自动 backfill：模板版本升级只影响新用户首次 seed（[default-suite-template-and-working-copy.done.md](../../architecture/state/default-suite-template-and-working-copy.done.md)），静默改写套组人格超出用户已确认的范围。

1. 停实例 → 备份目标机 `state/`（canonical + `last-good` + watermark）。
2. 临时 `#[ignore]` 测试经 `PreferencesStore::commit` 提交（与 0138 / 0141 同法），`kind: suite-field`：
   - 默认套组：persona 换成新的代码默认内容，provenance 提升到模板版本 3。
   - macOS 验收主机追加：流萤 / 甘雨按 0138（`species` / `role` 并入身份简介、`boundaries` 改写进语气）与 0141（示例换 6 条新内容、`tone` 标点）迁移。
3. 读回断言：默认套组 persona 逐字段等于代码默认、provenance 为 3；macOS 验收主机另断言两套角色的 `exampleLines` 与 `tone` 与打包源一致。
4. 删除临时入口（不进入提交）。

## 非目标

- 不新增 persona 字段或编辑面；`exampleLines` 仍是作者字段、属性页只读。
- 不为模板版本升级增加兼容 backfill（见上）。
- 不改 `createPetAiRuntimeCapabilityPrompt` 的宿主规则与 0135 已落地的相关性约束。
- 不处理旧备份里携带旧默认人格的套组包（属于内容演进，包侧不自动去重）。
- 不改打包源（默认桌宠不是 `.zpet`，没有打包源副本）。

## 风险与回滚

- 模板版本 v2 → v3：旧版本 template-seeded 套组（未迁移）不再与模板内容比对，会作为用户数据保留并进入备份；这是版本语义的既定行为，不删除任何内容。
- `isDefaultPetAiPersona` 与代码默认同步变化：迁移前携带旧默认人格的包仍不会被识别为默认（与迁移前一致），迁移后新默认人格可被正确识别。
- 已安装状态：两台机器迁移前都备份 `state/`（含 `preferences.json`、`preferences.last-good.json`、`preferences.revision-watermark` 与 SHA256SUMS），回滚需整体还原并保持 revision 与 watermark 一致。
- macOS 验收主机迁移需要停止那台上正在运行的 dev 实例（另有会话在该机 `~/Project/z-pet` 工作），执行前需确认时机。

## 验收标准

- [x] 默认人格内容按判据重做：无形容词堆、身份与关系不重复、`catchphrases` 为空、示例 4 条且「喵」只出现一次、均在 `PET_AI_PERSONA_LIMITS` 内（`src/ai/pet-ai-persona.test.ts` 断言内容与上限）。
- [x] `DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION` 为 3，`default-suite-template-and-working-copy.done.md` 记录 v3 差异。
- [x] 本机默认套组 persona 逐字段等于代码默认，provenance 为 3；revision 20 → 21 并读回确认。
- [x] macOS 验收主机默认套组同上；流萤 / 甘雨完成 0138 与 0141 迁移（`species` / `role` / `boundaries` 不再存在，`tone` 与示例与打包源 1.1.3 一致）；revision 59 → 60 并读回确认。
- [x] `npm test`（366 文件 / 4877 通过 / 1 既有跳过）、`npm run build`、`npm run docs:check`、`git diff --check` 通过。
- [x] 回滚材料：两台机器迁移前的 `state/` 备份可用（各含 `preferences.json` / `preferences.last-good.json` / `preferences.revision-watermark` / `ai-settings.json` + SHA256SUMS，macOS 验收主机另含迁移前的打包源副本）。

## 证据

### 实施记录（2026-10-24）

- 顺序（两台机器各自）：备份 `state/` → 停运行中的 dev 实例 → 临时 `#[ignore]` 测试经 `PreferencesStore::commit` 提交（`kind: suite-field`，operationId `zp-2026-0142-persona-alignment`，fingerprint `persona-alignment-zp-2026-0142`）→ 读回断言 → 删除临时入口（`git checkout -- src-tauri/src/commands/preferences/tests.rs`，未进入提交）→ 恢复 dev 实例。
- 本机：revision 20 → 21；`default-suite` 的 persona 换成新的代码默认（身份只留 name + shortDescription、coreTraits 5 条、关系 26 字、语气 25 字、口癖 0、示例 4 条），provenance v2 → v3，receipt `zp-2026-0142-persona-alignment`；顶层 legacy 投影与 active suite 一致；流萤 / 甘雨未改动。
- macOS 验收主机：revision 59 → 60；默认套组同上；流萤 / 甘雨按打包源 1.1.3 迁移（`identity.species` / `identity.role` / `soul.boundaries` 删除，示例 4 → 6 条，`tone` 换成含标点修正的合并值）；两套 lore 与源本就一致、未改动；三套 `memorySummary` 均为空，迁移只按字段组替换，保留策略为「存在即原样保留」。
- 一致性核对：两台机器三套 persona 的受管字段（name / shortDescription / coreTraits / relationshipToUser / tone / catchphrases / exampleLines）规范化哈希相同——猫娘小Z `68c9cf2201a0`、Q版流萤 `82af7104e2e4`、Q版甘雨 `563bc057d6d9`（sha256 前 12 位，sort_keys + 紧凑分隔符；只比对字段值，不记录正文）。
- 备份：`local/backups/2026-10-24-pre-default-persona-alignment/`（两台各自目录，含 `preferences.json` / `preferences.last-good.json` / `preferences.revision-watermark` / `ai-settings.json` + SHA256SUMS；macOS 验收主机另外包含迁移前的打包源副本 1.1.2）。
- macOS 验收主机追加：`~/.agents/skills/zpet-personal-ops/scripts/characters/{firefly,ganyu}.json` 由 1.1.2 覆盖为 1.1.3（对应 [ZP-2026-0141](../done/ZP-2026-0141-persona-example-lines-content-rework.md) 的遗留项）。
- 门禁：`npm test`（366 文件 / 4877 通过 / 1 既有跳过）、`npm run build`、`npm run docs:check`、`git diff --check` 通过。UI 无改动，未做视觉验收。
- 未做与后续：macOS 验收主机的代码 checkout 仍停在 `ae4961db`（0138 之前），其 `isDefaultPetAiPersona` / 模板版本语义要等该 checkout 同步后才与 canonical 一致；在那之前不建议在该机属性页保存人格（旧保存路径会重建 persona，见 0138 的破坏性保存记录）。真实模型对话验收与 1.1.3 包重建已由 0141 在 2026-10-30 完成；macOS 验收主机 checkout 同步仍不在本任务范围。

### 复核事实（2026-10-24，只读）

- 本机 revision 20、macOS 验收主机 revision 59 的默认套组字段结构与长度见「事实与受影响入口」；两台的默认套组 `coreTraits` 中 5 条带 0138 已删除的前缀。
- 代码侧没有第二份默认人格文本：`src-tauri` 未定义 persona 默认值，`createDefaultPetAiPersona()` 是唯一来源。

## 收尾记录（2026-10-25）

复核本任务六项验收全部有 2026-10-24 回执，范围外工作已给出归属，因此不再停留 doing。历史内容按当时字段结构保留；后续 catchphrases 退役和示例台词编辑权分别以 ZP-2026-0143 / ZP-2026-0145 为准。
