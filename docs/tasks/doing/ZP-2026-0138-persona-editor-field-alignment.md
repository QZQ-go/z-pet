ID: ZP-2026-0138
Kind: feature
Priority: P1
Title: 桌宠属性页字段对齐与 persona 字段清理
Owner: qzq
Created: 2026-10-23
Updated: 2026-10-23
Scope: persona, console-ui, schema-cleanup, character-authoring
Source: 2026-10-23 产品讨论：属性页输入结构与桌宠上下文结构对齐
Related: ZP-2026-0135, ZP-2026-0130

# 桌宠属性页字段对齐与 persona 字段清理

## 当前交接摘要

2026-10-23 已确认新的编辑面结构与全部字段处置，产品说明与作者指导的方向表述已同批更新，代码尚未改动。数据前提当天重建并已恢复：原核实读的是 **mymac** 的 canonical；新机 **mbp**（本仓库当前工作机）的 AppLocalData 是迁移后 19:47 新建的空状态，21:10 导入 1.1.2 的两套桌宠后 canonical rev3，「Q版流萤」「Q版甘雨」均带 `species` / `role` / `boundaries` / `behaviorHints` 真实内容与 4 条日常样例。下一步是按「字段处置」实现编辑面与 schema 清理（迁移对象为两个套组），并在实现同批回填架构文档。

## 目标

让桌宠属性页的输入结构与桌宠上下文的上游字段一一对应：用户看到几块文本，就保存几个字段；不再把多层字段拼成一段显示、再用文本反推字段。

## 已确认的编辑面结构

| 块 | 输入 | 直通字段 |
| --- | --- | --- |
| 基本资料 | 头像、名称 | 套组头像、`identity.name` |
| 身份简介 | 短文本 | `identity.shortDescription` |
| 性格与相处 | 性格（多行列表）、与用户的关系 | `soul.coreTraits`、`soul.relationshipToUser` |
| 说话方式 | 语气、口癖（多行列表） | `speechStyle.tone`、`speechStyle.catchphrases` |
| 记忆 / 偏好 | 文本段 | `memorySummary`（私有，不随分享包迁移） |

共 5 块 / 8 个输入控件。设计原则：

1. **块可以合并，字段不能合并**。块是导航分组，输入控件必须 1:1 对应字段；一个文本框对多个字段会重新引入「用前缀伪装结构」和静默截断。
2. **输入直通字段**。保存只写对应字段，不再重写 `speechStyle`、不再清空 `behaviorHints` 一类无关字段。
3. **会进入用户上下文的内容，用户至少能在某处看到**。可编辑的进默认编辑面；作者产出的进高级区只读。
4. **每个字段必须有状态**：可编辑 / 只读展示 / 迁移后删除 / 已废弃。没有状态的就是技术债。
5. **上限在输入时硬校验**（例如性格 6 条 × 120 字），不再出现静默截断。

原则 3 的「高级区只读」目前没有落点：属性页不存在高级区（`src/console` 内查不到该概念，动作编辑页的卡片内高级区可作参考），非目标又要求不改变属性页已有的预览与视觉语言。实现前需要先定 exampleLines 的只读展示放在哪里——属性页折叠区，还是套组导入审阅弹窗（后者已有包内人格只读展示）。

## 字段处置

| 字段 | 处置 | 理由 |
| --- | --- | --- |
| `identity.species` | 迁移进 `shortDescription` 后删除 | 与身份简介语义重叠，属性页已把它拼进同一文本框显示 |
| `identity.role` | 迁移进 `shortDescription` 后删除 | 同上 |
| `soul.boundaries` | 迁移后删除 | 系统级约束已由宿主 prompt 承担；角色特有约束属于性格描述 |
| `behaviorHints` | 直接删除 | 从未进入 prompt、无任何运行时消费者，投影后还会挤占 `coreTraits` 的 6 条上限 |
| `speechStyle.exampleLines` | 保留为作者字段 | 唯一无法被其他字段替代的形态：多条并列 + 整句示范。继续注入，用户侧高级区只读 |
| `memorySummary` | 不变 | 用户私有，仍不随分享包迁移 |

删除范围包含 schema、`sanitizePetAiPersona`、`isDefaultPetAiPersona` 判断、`createPetAiPersonaSystemPrompt` 组装、控制台投影、测试与 fixtures。`isDefaultPetAiPersona` 唯一生产调用点是导入时的 `dropDefaultPersona`（`src/state/pet-preferences-suite-library.ts`），删掉这几个字段不改变它的用途，只减少「字段残留让默认人格被误判为自定义」的机会。

## 迁移内容

- 目标套组：mbp canonical 的「Q版流萤」与「Q版甘雨」，两者都带这四个字段的真实内容；默认套组为空。
- 流萤：`species`（16 字）与 `role`（16 字）并入 `identity.shortDescription`（并入后仍远低于 600 字上限）。
- 甘雨：`species`（14 字）与 `role`（16 字）并入 `identity.shortDescription`。
- 两套组的 `boundaries`（流萤 1 条、甘雨 2 条）改写进各自 `speechStyle.tone`；`coreTraits` 都已满 6 条，不能再并入。
- 两套组的 `behaviorHints` 直接删除。
- 私人原文不入 Git；实施时从目标机器 canonical `state/preferences.json` 读取，迁移前备份 `state/`（schema 删除不可逆）。语义迁移只依赖打包源与 canonical 字段，不需要读取角色正文以外的材料。
- 迁移与验收在 mbp 执行；mymac 的 canonical 仍有同一批字段，若要在那台机器同样生效，需按同一脚本各自执行或重新导入清理后的包。

## 需要一并处理的内容质量

`exampleLines` 字段保留。原先记录的「6 条标志性台词（含战斗口号）」来自 2026-09-24 / 10-01 的 NAS 旧包；ZP-2026-0135 的调优已把打包源推进到 1.1.2，两个角色各 4 条日常样例（流萤 11 / 23 / 19 / 25 字，甘雨 12 / 20 / 21 / 19 字），`catchphrases` 同时清空，mbp 导入的就是这一版。本项因此从「待清理内容」变成「锁定导入来源」：不要再导入 NAS 旧包（[local/zpet-restore/](../../../local/zpet-restore)，6 条样例），否则会把已清理的内容回退。字段保留与内容清理仍是两件事，本任务负责前者，后者已由 1.1.2 打包源承担。

## 文档回填清单

| 文档 | 位置 | 状态 |
| --- | --- | --- |
| `docs/product/AI桌宠个性产品说明.md` | 第一阶段范围的编辑面表述 | 2026-10-23 已随本任务更新方向并注明实现归属 |
| `src-tauri/resources/skills/hatch-pet/references/character-context.md` | 136 / 137 行映射规则（`role`、`boundaries` 不再作为映射目标） | 2026-10-23 已更新 |
| `docs/architecture/ai/ai-pet-persona.done.md` | 83 / 90 / 150 / 223 行（默认编辑面字段范围、投影规则、编辑器支持字段） | **待实现落地后同批回填**：该文为 `.done.md`，按 [architecture/INDEX.md](../../architecture/INDEX.md) 的状态规则，未落地的方案不写入已落地文档 |
| `docs/architecture/ai/character-context-sidecar.done.md` | 27 行仍把 `boundaries` 当作者折入目标（「折入 `coreTraits` / `boundaries`」） | **待实现落地后同批回填**：字段删除后这里只能折入 `coreTraits` |
| `src-tauri/resources/skills/hatch-pet/references/character-context.md` | 15 / 46 行正文仍把 boundaries 列为 persona 组成（136 / 137 行映射规则已更新） | **待实现落地后同批回填** |

外部打包源（不在本仓库）：1.1.2 的 `characters/*.json` 与 Node `CHARACTER_CONFIGS` 仍产出这四个字段，字段删除后这些值会在导入 sanitize 时被静默丢弃；是否需要同步清理打包配置，另行决定，不阻塞本任务。

## 验收标准

- [ ] 属性页为 5 块 / 8 个输入，每个输入只写一个字段；保存不再重建无关字段。
- [ ] `species` / `role` / `boundaries` / `behaviorHints` 从 schema、sanitize、默认判断、prompt 组装、投影、测试与 fixtures 中移除。
- [ ] 流萤与甘雨两个套组的内容迁移完成（`species` / `role` → 身份简介，`boundaries` → 语气），均可在新位置读到，无内容丢失。
- [ ] `exampleLines` 仍按 `## Speech Style` 语义注入；用户侧高级区只读可见。
- [ ] 上限为输入时硬校验，超限阻止提交并给出提示。
- [ ] 导入来源锁定为 1.1.2 内容（两个角色各 4 条日常样例、`catchphrases` 为空）；本次核实只测了条目数与长度，是否仍含标志性名词需在实现时人工确认正文。
- [ ] `npm test`、`npm run build`、`npm run docs:check`、`git diff --check` 通过；属性页在 1100×760 / 820×620 / 560×420 完成视觉与溢出核对。
- [ ] 回滚：迁移前备份目标机 `state/`（含 `preferences.json` 与资产索引）；字段删除不可逆，需在实现前确认备份可用。

## 非目标

- 不新增 lore（`knowledgeSkill`）编辑面，它仍只在套组导入审阅中只读展示。
- 不实现样例重新生成链路，用户侧只做只读展示。
- 不引入用户 Persona（用户在这段关系里是谁）。
- 不为回复长短、emoji、主动提及等宿主参数新增用户入口。
- 不改变属性页已有的预览、action row 与视觉语言。

## 证据

2026-10-23 事实核对（只记录字段存在性、条目数与长度，未读取角色正文）：

- **mymac**（`mac-mini-q1`）是原核实所在机器：`~/Library/Application Support/com.qzq.zpet/state/preferences.json`，2026-10-23 12:28 rev59 / watermark 59，含默认套组与两个角色套组，两角色均带 `species` / `role` / `boundaries` / `behaviorHints`，`exampleLines` 各 4 条，lore 428 / 408 字。
- **mbp**（新 MacBook Pro，本仓库当前工作机）：AppLocalData 由迁移后的空状态在 19:47 新建（rev0，只有一个模板默认套组）；21:10 导入两个 1.1.2 包后 rev3，两套组字段与 mymac 一致（甘雨 `boundaries` 2 条，取打包源值；mymac 已安装态是 1 条）。两个套组都没有 `avatar`（1.1.2 包内不含），头像需在属性页用 idle 素材手动裁一次。
- 导入来源是 mymac 10-23 11:19 的 1.1.2 打包源重建的包；导入前先经本仓库导入管线实测，34 资产 / 13 槽位 / 13 动作组 / 9 路由 + lore 全部通过。NAS 旧包（09-24 / 10-01）留在 [local/zpet-restore/](../../../local/zpet-restore) 仅作兜底，本次未使用。
- 属性页保存是破坏性的（运行时实测）：在 6 条 `coreTraits` 的 persona 上只改「名称」一个字符，`createPetAiPersonaFromTraitsDraft` 即重建 `soul` / `speechStyle`，结果 `species` / `role` / `soul.boundaries` / `soul.relationshipToUser` / `speechStyle.tone`（被写成 `""`）/ `catchphrases` / `exampleLines` / `behaviorHints` 全部消失；折叠出的 20 行文本按 6 条 × 120 字上限重新解析，超限部分静默丢弃。现有 `traits-panel.test.ts` 用例用 `toMatchObject` 固化了这一行为。

同批附带发现（不在本任务范围）：

- 带私人 `memorySummary` 的是 09-23 / 09-24 的打包工具产物（甘雨 26 字、流萤 28 字），不是主应用导出：主应用导出链路已经用 `createPortablePetAiPersona` 剥离记忆（`src/suite/pet-suite-package-export.ts`、`src/state/pet-preferences-suite-package.ts`）。1.1.2 打包源 `memorySummary` 为 0，新包不再携带该文本。
- 「legacy localStorage（`z-pet:preferences`）仍保留整套旧数据」按旧机状态记录；mbp 的 WebKit LocalStorage 目录为空，本次无法复现。
- 「甘雨已不在套组库」已不成立：mbp 与 mymac 现在都同时有甘雨与流萤。NAS 里的旧甘雨包是 `z-pet-suite` v1，会被当前导入器以 `legacy-package-version` 拒绝，本次用 1.1.2 重建包导入。
