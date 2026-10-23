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

2026-10-23 已确认新的编辑面结构与全部字段处置，并在同一批更新了产品说明与作者指导的方向表述。代码尚未改动，本任务停在方案与文档同步阶段。本机数据核实已完成：全机只有「Q版流萤」带 `species` / `role` / `boundaries` / `behaviorHints` 真实内容，迁移目标唯一且明确。下一步是按「字段处置」实现编辑面与 schema 清理，并在实现同批回填架构文档。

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

## 字段处置

| 字段 | 处置 | 理由 |
| --- | --- | --- |
| `identity.species` | 迁移进 `shortDescription` 后删除 | 与身份简介语义重叠，属性页已把它拼进同一文本框显示 |
| `identity.role` | 迁移进 `shortDescription` 后删除 | 同上 |
| `soul.boundaries` | 迁移后删除 | 系统级约束已由宿主 prompt 承担；角色特有约束属于性格描述 |
| `behaviorHints` | 直接删除 | 从未进入 prompt、无任何运行时消费者，投影后还会挤占 `coreTraits` 的 6 条上限 |
| `speechStyle.exampleLines` | 保留为作者字段 | 唯一无法被其他字段替代的形态：多条并列 + 整句示范。继续注入，用户侧高级区只读 |
| `memorySummary` | 不变 | 用户私有，仍不随分享包迁移 |

删除范围包含 schema、`sanitizePetAiPersona`、`isDefaultPetAiPersona` 判断、`createPetAiPersonaSystemPrompt` 组装、控制台投影、测试与 fixtures。

## 本机迁移内容

- 目标套组：「Q版流萤」（本机唯一带这些字段真实内容的角色；默认套组与其余套组字段为空）。
- `species`（16 字）与 `role`（16 字）并入 `identity.shortDescription`（并入后仍远低于 600 字上限）。
- `boundaries` 的 1 条（27 字，内容是「不便透露时坦诚说明而不说谎」这类沟通方式）改写进 `speechStyle.tone`；`coreTraits` 已满 6 条，不能再并入。
- 私人原文不入 Git；实施时从 canonical `state/preferences.json` 读取，迁移前保留该文件备份（schema 删除不可逆）。

## 需要一并处理的内容质量

`exampleLines` 字段保留，但本机现状是 6 条**标志性台词**（含战斗口号），正是 ZP-2026-0135 诊断的重复开场来源。按该任务的结论改为「不依赖标志性名词的日常样例」，约 4 条，覆盖普通问候、无关任务、情绪回应等场景。字段保留与内容清理是两件事，本任务两者都做。

## 文档回填清单

| 文档 | 位置 | 状态 |
| --- | --- | --- |
| `docs/product/AI桌宠个性产品说明.md` | 第一阶段范围的编辑面表述 | 2026-10-23 已随本任务更新方向并注明实现归属 |
| `src-tauri/resources/skills/hatch-pet/references/character-context.md` | 136 / 137 行映射规则（`role`、`boundaries` 不再作为映射目标） | 2026-10-23 已更新 |
| `docs/architecture/ai/ai-pet-persona.done.md` | 83 / 90 / 150 / 223 行（默认编辑面字段范围、投影规则、编辑器支持字段） | **待实现落地后同批回填**：该文为 `.done.md`，按 [architecture/INDEX.md](../../architecture/INDEX.md) 的状态规则，未落地的方案不写入已落地文档 |

## 验收标准

- [ ] 属性页为 5 块 / 8 个输入，每个输入只写一个字段；保存不再重建无关字段。
- [ ] `species` / `role` / `boundaries` / `behaviorHints` 从 schema、sanitize、默认判断、prompt 组装、投影、测试与 fixtures 中移除。
- [ ] 流萤套组的三段内容迁移完成，均可在新位置读到，无内容丢失。
- [ ] `exampleLines` 仍按 `## Speech Style` 语义注入；用户侧高级区只读可见。
- [ ] 上限为输入时硬校验，超限阻止提交并给出提示。
- [ ] `exampleLines` 内容清理为日常样例，不含标志性战斗台词。
- [ ] `npm test`、`npm run build`、`npm run docs:check`、`git diff --check` 通过；属性页在 1100×760 / 820×620 / 560×420 完成视觉与溢出核对。
- [ ] 回滚：迁移前保留 `preferences.json` 备份；字段删除不可逆，需在实现前确认备份可用。

## 非目标

- 不新增 lore（`knowledgeSkill`）编辑面，它仍只在套组导入审阅中只读展示。
- 不实现样例重新生成链路，用户侧只做只读展示。
- 不引入用户 Persona（用户在这段关系里是谁）。
- 不为回复长短、emoji、主动提及等宿主参数新增用户入口。
- 不改变属性页已有的预览、action row 与视觉语言。

## 证据

2026-10-23 本机只读核实（子 agent + 直接读取 canonical）：`~/Library/Application Support/com.qzq.zpet/state/preferences.json`（rev84）；全机仅「Q版流萤」带这些字段的真实内容，其余套组为空；顶层 persona 镜像与活动套组一致；数据中无 schema 外字段。核实只记录字段存在性、条目数与长度，未记录角色正文。

同批附带发现（不在本任务范围，建议单独处置）：

- 本机两份 `Q版流萤` 的 `.zpet` 包内 `suite.aiPersona.memorySummary` 非空（28 字私人记忆文本）。运行时导入会被剥离，但包文件本身存着该文本，导出链路应改用 `createPortablePetAiPersona`。
- legacy localStorage（`z-pet:preferences`）仍保留整套旧数据；字段清理不会回收这份磁盘残留。
- 甘雨套组已不在当前套组库中，与 ZP-2026-0135 记录的「甘雨与流萤」不一致，迁移按单角色进行。
