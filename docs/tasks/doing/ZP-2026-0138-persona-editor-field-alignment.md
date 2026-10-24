ID: ZP-2026-0138
Kind: feature
Priority: P1
Title: 桌宠属性页字段对齐与 persona 字段清理
Owner: qzq
Created: 2026-10-23
Updated: 2026-10-24
Scope: persona, console-ui, schema-cleanup, character-authoring
Source: 2026-10-23 产品讨论：属性页输入结构与桌宠上下文结构对齐
Related: ZP-2026-0135, ZP-2026-0130, ZP-2026-0141

# 桌宠属性页字段对齐与 persona 字段清理

## 当前交接摘要

2026-10-23 已按批准的串行顺序实施：归档旧包 → 备份 `state/` → 代码改动与 canonical 迁移同一批落地 → 文档回填。属性页现为 5 块 / 8 个输入、每输入只写一个字段，`species` / `role` / `boundaries` / `behaviorHints` 已从 schema、sanitize、默认判断、prompt 组装、投影与测试中移除，mbp 两个套组的内容已迁移（`species` / `role` → 身份简介，`boundaries` → 语气），`exampleLines` 进入属性页只读折叠区。`npm test`（365 文件 / 4864 通过）、`npm run build`、`npm run docs:check`、`git diff --check` 均通过。剩余：三档视口的视觉核对与 `exampleLines` 正文人工确认（见验收）。2026-10-23 另确认两项实现决策：`exampleLines` 只读展示落在属性页折叠区；超限采用「拒绝保存，不禁止输入」模型（见「超限校验模型」）。维护者已批准按下列顺序**串行**执行，不并行拆任务（`src/console/persona.ts` 被保存路径与渲染路径共用，并行会在同一批文件互相覆盖）：**归档旧包 → 备份 `state/` → 止血与 schema 清理（迁移同一批落地）→ 编辑面与折叠区 → 文档回填**。折叠区的渲染位置（只读视图与编辑模式都渲染、默认收起）与名称上限方案（UI 24 / sanitize 120 兜底）已按本任务的建议确认。

2026-10-24 后续交互调整由 [ZP-2026-0146](../done/ZP-2026-0146-traits-inline-editing.md) 承接：全局「编辑 / 完成」与退出编辑时回滚非法草稿的模式改为字段级就地编辑和失败草稿保护。本任务的字段归属、保存映射、校验上限与迁移结论不变；下文相关交互描述保留为当时实施基线。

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
3. **会进入用户上下文的内容，用户至少能在某处看到**。可编辑的进默认编辑面；作者产出的进只读折叠区。
4. **每个字段必须有状态**：可编辑 / 只读展示 / 迁移后删除 / 已废弃。没有状态的就是技术债。
5. **上限在输入时硬校验**（例如性格 6 条 × 120 字），不再出现静默截断；具体语义见「超限校验模型」。

原则 3 的只读落点已定：属性页新增一个折叠区，只读展示 `exampleLines`。直接用共享 disclosure 原语（`<details class="pet-ui-disclosure">` + `__summary` / `__body`，样式在 `src/styles/ui-primitives.css`，控制台内已有用例见 `src/console/suite-panel.ts`），只读文本沿用属性页现有 read row 样式，不新增设计 token。属性页后续会整体重构，此处不追求完整视觉打磨；但折叠区**不得参与草稿与保存路径**，纯展示，否则「读到文本再写回字段」会从后门回来。渲染位置：只读视图与编辑模式都渲染、默认收起，放在说话方式 / 人设分组内。

## 超限校验模型

2026-10-23 确认：超限时**拒绝保存，不禁止输入**。逐键提交没有显式提交动作，`input` 事件无法拦截，因此非法时的行为是保留输入文本 + 就地报错 + 不调用 `setActiveSuitePersona`；下一次合法输入自动恢复提交，错误消失。

1. 校验规则与 `sanitizePetAiPersona` 同源：上限常量与校验函数从 `src/ai/pet-ai-persona.ts` 导出，编辑器与 sanitize 共用，避免两套数字漂移。
2. 条数校验复用 `parsePersonaList` 的切分规则（`\n` / `；` / `;`），否则会出现「显示 5 条、保存 8 条」。
3. IME 组字期间（`event.isComposing`）不提交，`compositionend` 后再提交一次，避免中文输入过程中的假超限。
4. 非法草稿要收口：退出编辑模式或切换套组时若草稿仍非法，输入框回滚为已持久化的值并给出一次提示，避免只读视图与实际存储不一致。
5. `sanitizePetAiPersona` 的截断保留为最后防线（导入包与历史数据都可能超限），不改抛错。本任务只保证输入侧不再静默截断，不宣称全局消除。
6. 名称的两处上限不一致（输入框 `maxlength="24"`、sanitize 120 字）：保留 24 作为产品侧 UI 上限、120 作为 sanitize 兜底，校验提示使用 24。它本身不是截断点（程序化写入的更长值不会被输入框裁掉），只需实现时不要误以为两处是同一个数。

各字段上限沿用现有常量：身份简介 / 与用户的关系 / 记忆偏好 ≤ 600 字；语气 ≤ 120 字；性格 / 口癖 6 条 × 120 字；`exampleLines` 不在可编辑面。错误提示复用现成的 `PET_CONSOLE_UI_CLASSES.fieldFeedbackDanger`。

## 字段处置

| 字段 | 处置 | 理由 |
| --- | --- | --- |
| `identity.species` | 迁移进 `shortDescription` 后删除 | 与身份简介语义重叠，属性页已把它拼进同一文本框显示 |
| `identity.role` | 迁移进 `shortDescription` 后删除 | 同上 |
| `soul.boundaries` | 迁移后删除 | 系统级约束已由宿主 prompt 承担；角色特有约束属于性格描述 |
| `behaviorHints` | 直接删除 | 从未进入 prompt、无任何运行时消费者，投影后还会挤占 `coreTraits` 的 6 条上限 |
| `speechStyle.exampleLines` | 保留为作者字段 | 唯一无法被其他字段替代的形态：多条并列 + 整句示范。继续注入，用户侧属性页折叠区只读 |
| `memorySummary` | 不变 | 用户私有，仍不随分享包迁移 |

删除范围包含 schema、`sanitizePetAiPersona`、`isDefaultPetAiPersona` 判断、`createPetAiPersonaSystemPrompt` 组装、控制台投影、测试与 fixtures。`isDefaultPetAiPersona` 唯一生产调用点是导入时的 `dropDefaultPersona`（`src/state/pet-preferences-suite-library.ts`），删掉这几个字段不改变它的用途，只减少「字段残留让默认人格被误判为自定义」的机会。

## 迁移内容

- 目标套组：mbp canonical 的「Q版流萤」与「Q版甘雨」，两者都带这四个字段的真实内容；默认套组为空。
- 流萤：`species`（16 字）与 `role`（16 字）并入 `identity.shortDescription`（并入后仍远低于 600 字上限）。
- 甘雨：`species`（14 字）与 `role`（16 字）并入 `identity.shortDescription`。
- 两套组的 `boundaries`（流萤 1 条、甘雨 2 条）改写进各自 `speechStyle.tone`；`coreTraits` 都已满 6 条，不能再并入。
- 两套组的 `behaviorHints` 直接删除。
- 私人原文不入 Git；实施时从目标机器 canonical `state/preferences.json` 读取，迁移前备份 `state/`（schema 删除不可逆）。语义迁移只依赖打包源与 canonical 字段，不需要读取角色正文以外的材料。
- 迁移走受控提交（同 ZP-2026-0135 的做法：Rust `PreferencesStore::commit` 离线事务 + 读回确认），不要直接编辑 canonical JSON——store 有 revision / watermark 与 CAS，手改会被运行中的实例覆盖或被拒。
- 迁移必须与字段删除**同一批落地**：`sanitizePetAiPersona` 一旦不再接受 `boundaries`，其后任何一次写盘都会永久丢掉该字段，分两次提交会漏内容。
- 迁移与验收在 mbp 执行；mymac 的 canonical 仍有同一批字段，若要在那台机器同样生效，需按同一脚本各自执行或重新导入清理后的包。**2026-10-24 更新**：mymac 已由 [ZP-2026-0142](ZP-2026-0142-default-pet-persona-alignment.md) 按同一受控提交路径迁完。

## 需要一并处理的内容质量

`exampleLines` 字段保留。原先记录的「6 条标志性台词（含战斗口号）」来自 2026-09-24 / 10-01 的 NAS 旧包；ZP-2026-0135 的调优已把打包源推进到 1.1.2，两个角色各 4 条日常样例（流萤 11 / 23 / 19 / 25 字，甘雨 12 / 20 / 21 / 19 字），`catchphrases` 同时清空，mbp 导入的就是这一版。本项因此从「待清理内容」变成「锁定导入来源」：唯一合法来源是 [local/zpet-restore-1.1.2/](../../../local/zpet-restore-1.1.2)（v1.1.2，4 条样例、`catchphrases` 0、`memorySummary` 0）。同机另有两处 6 条样例的旧包：`local/` 根目录的 `Q版流萤.zpet` / `Q版流萤-lore.zpet`（v1.1.1）与 [local/zpet-archive-do-not-import/zpet-restore/](../../../local/zpet-archive-do-not-import/zpet-restore)（v1.1.0 / v1.1.1，含 26 / 28 字私人 `memorySummary`）；导入它们会把已清理内容回退并把私人记忆带回。建议实现前把这两处移入归档目录或改名标注为不可导入，避免顺手点错。实施第一步即执行该归档，验收项见下。字段保留与内容清理仍是两件事，本任务负责前者，后者已由 1.1.2 打包源承担。**2026-10-24 更新**：1.1.2 的 4 条示例已被 [ZP-2026-0141](ZP-2026-0141-persona-example-lines-content-rework.md) 重做为各 6 条并锁定到 1.1.3，本节「唯一合法导入来源是 1.1.2」的描述随之失效，导入来源以 0141 与打包源当前版本为准。

## 文档回填清单

| 文档 | 位置 | 状态 |
| --- | --- | --- |
| `docs/product/AI桌宠个性产品说明.md` | 第一阶段范围的编辑面表述 | 2026-10-23 已随本任务更新方向并注明实现归属 |
| `src-tauri/resources/skills/hatch-pet/references/character-context.md` | 136 / 137 行映射规则（`role`、`boundaries` 不再作为映射目标） | 2026-10-23 已更新 |
| `docs/architecture/ai/ai-pet-persona.done.md` | 83 / 90 / 150 / 223 行（默认编辑面字段范围、投影规则、编辑器支持字段） | **待实现落地后同批回填**：该文为 `.done.md`，按 [architecture/INDEX.md](../../architecture/INDEX.md) 的状态规则，未落地的方案不写入已落地文档 |
| `docs/architecture/ai/character-context-sidecar.done.md` | 27 行仍把 `boundaries` 当作者折入目标（「折入 `coreTraits` / `boundaries`」） | **待实现落地后同批回填**：字段删除后这里只能折入 `coreTraits` |
| `src-tauri/resources/skills/hatch-pet/references/character-context.md` | 15 / 46 行正文仍把 boundaries 列为 persona 组成（136 / 137 行映射规则已更新） | **待实现落地后同批回填** |

外部打包源（不在本仓库）：1.1.2 的 `characters/*.json` 与 Node `CHARACTER_CONFIGS` 仍产出这四个字段，字段删除后这些值会在导入 sanitize 时被静默丢弃；是否需要同步清理打包配置，另行决定，不阻塞本任务。**2026-10-24 更新**：该项已由 [ZP-2026-0141](ZP-2026-0141-persona-example-lines-content-rework.md) 完成——两处源已删除这四个字段，`shortDescription` / `tone` 对齐到已安装 canonical 的合并值，版本推进到 1.1.3。

## 验收标准

- [x] 属性页为 5 块 / 8 个输入，每个输入只写一个字段；保存不再重建无关字段。
- [x] `species` / `role` / `boundaries` / `behaviorHints` 从 schema、sanitize、默认判断、prompt 组装、投影、测试与 fixtures 中移除。
- [x] 流萤与甘雨两个套组的内容迁移完成（`species` / `role` → 身份简介，`boundaries` → 语气），均可在新位置读到，无内容丢失。
- [x] `exampleLines` 仍按 `## Speech Style` 语义注入；用户侧属性页折叠区只读可见，且该折叠区不参与草稿与保存路径。
- [x] 超限拒绝保存：输入保留 + 就地报错 + 不写盘；恢复合法后自动提交；退出编辑模式时非法草稿回滚为已持久化值。
- [x] 导入来源与示例内容：1.1.2 的 4 条日常样例已由 [ZP-2026-0141](ZP-2026-0141-persona-example-lines-content-rework.md) 重做为各 6 条并锁定 1.1.3。本任务只负责字段保留，示例正文的复核与真实模型验收移交该任务。
- [x] `npm test`（365 文件 / 4864 通过 / 1 既有跳过）、`npm run build`、`npm run docs:check`、`git diff --check` 通过。
- [ ] 属性页在 1100×760 / 820×620 / 560×420 完成视觉与溢出核对（含折叠区展开态与错误提示）。
- [x] 回滚：迁移前备份目标机 `state/`（含 `preferences.json` 与资产索引）；字段删除不可逆，需在实现前确认备份可用。
- [x] 旧包归档：`local/` 根目录的 `Q版流萤.zpet` / `Q版流萤-lore.zpet` / `Q版甘雨.zpet`（含 legacy v1 备份）与 `local/zpet-restore/` 已移入 `local/zpet-archive-do-not-import/`，`local/zpet-restore-1.1.2/` 保留为唯一合法导入来源。

## 非目标

- 不新增 lore（`knowledgeSkill`）编辑面，它仍只在套组导入审阅中只读展示。
- 不实现样例重新生成链路，用户侧只做只读展示。
- 不引入用户 Persona（用户在这段关系里是谁）。
- 不为回复长短、emoji、主动提及等宿主参数新增用户入口。
- 除新增 `exampleLines` 只读折叠区外，不改变属性页已有的预览、action row 与视觉语言。

## 实施记录（2026-10-23）

- 顺序：归档旧包 → 备份 `state/` + `pet-images/` + `ai-settings.json` 到 `local/backups/2026-10-23-pre-persona-field-migration/`（附 MANIFEST 与 `preferences.json` sha256）→ 停止运行中的 dev 实例（迁移与 schema 变更都不能在有实例写入时进行）→ 代码改动 → canonical 迁移 → 文档回填。
- 迁移走控制提交：临时 `#[ignore]` 测试调用 `PreferencesStore::commit` 逐套组 CAS 提交（`kind: suite-field`，operationId `zp-2026-0138-persona-fields:<suiteId>`），revision 3 → 6；完成后删除该临时入口，未进入提交。迁移前 canonical 结构：流萤 shortDescription 50 / tone 37 / boundaries 1，甘雨 shortDescription 49 / tone 46 / boundaries 2；迁移后 84 / 65 与 81 / 84，`exampleLines` 各 4 条与关系字段原样保留。
- 代码：`pet-ai-persona.ts` 删除四个字段并导出 `PET_AI_PERSONA_LIMITS`（编辑器与 sanitize 同源）、`isDefaultPetAiPersona` 改为逐字段比较默认人格；`console/persona.ts` 换成 8 字段草稿、5 块编辑面、只读折叠区与 `validatePetTraitsDraft`；`console/traits-panel.ts` 逐键校验、IME 期间不提交、退出编辑模式时回滚非法草稿；`console/suite-panel.ts` 的包内人格摘要改为按字段展示。
- 默认人格同步去掉前缀式折入（原 `coreTraits` 里的「与用户关系 / 说话风格 / 口癖 / 示例」改为真实字段），否则默认人格自己就会触发 `isDefaultPetAiPersona` 误判。
- 未做：mymac 的 canonical 未迁移（需在那台机器重复同一脚本或重新导入清理后的包）；该机 dev 实例在实施前已停止，验证后需重启。**2026-10-24 更新**：mymac 的 canonical 已由 [ZP-2026-0142](ZP-2026-0142-default-pet-persona-alignment.md) 的受控提交迁完（`species` / `role` 并入身份简介、`boundaries` 改写进语气，revision 59 → 60）；该机代码 checkout 仍停在 0138 之前，需另行同步。

## 证据

2026-10-23 事实核对（只记录字段存在性、条目数与长度，未读取角色正文）：

- **mymac**（`mac-mini-q1`）是原核实所在机器：`~/Library/Application Support/com.qzq.zpet/state/preferences.json`，2026-10-23 12:28 rev59 / watermark 59，含默认套组与两个角色套组，两角色均带 `species` / `role` / `boundaries` / `behaviorHints`，`exampleLines` 各 4 条，lore 428 / 408 字。
- **mbp**（新 MacBook Pro，本仓库当前工作机）：AppLocalData 由迁移后的空状态在 19:47 新建（rev0，只有一个模板默认套组）；21:10 导入两个 1.1.2 包后 rev3，两套组字段与 mymac 一致（甘雨 `boundaries` 2 条，取打包源值；mymac 已安装态是 1 条）。两个套组都没有 `avatar`（1.1.2 包内不含），头像需在属性页用 idle 素材手动裁一次。
- 导入来源是 mymac 10-23 11:19 的 1.1.2 打包源重建的包；导入前先经本仓库导入管线实测，34 资产 / 13 槽位 / 13 动作组 / 9 路由 + lore 全部通过。NAS 旧包（09-24 / 10-01）留在 [local/zpet-archive-do-not-import/zpet-restore/](../../../local/zpet-archive-do-not-import/zpet-restore) 仅作兜底，本次未使用。
- 属性页保存是破坏性的（运行时实测）：在 6 条 `coreTraits` 的 persona 上只改「名称」一个字符，`createPetAiPersonaFromTraitsDraft` 即重建 `soul` / `speechStyle`，结果 `species` / `role` / `soul.boundaries` / `soul.relationshipToUser` / `speechStyle.tone`（被写成 `""`）/ `catchphrases` / `exampleLines` / `behaviorHints` 全部消失；折叠出的 20 行文本按 6 条 × 120 字上限重新解析，超限部分静默丢弃。对 mbp 已安装的两个套组用同一路径复测：折叠文本分别为 21 / 22 行，一键后 `boundaries` / `relationshipToUser` / `tone` / 4 条 `exampleLines` / `behaviorHints` 全部归零，`shortDescription` 因并入 `species` / `role` 反而变长（50 → 84、49 → 81）。现有 `traits-panel.test.ts` 用例用 `toMatchObject` 固化了这一行为。

同批附带发现（不在本任务范围）：

- 带私人 `memorySummary` 的是 09-23 / 09-24 的打包工具产物（甘雨 26 字、流萤 28 字），不是主应用导出：主应用导出链路已经用 `createPortablePetAiPersona` 剥离记忆（`src/suite/pet-suite-package-export.ts`、`src/state/pet-preferences-suite-package.ts`）。1.1.2 打包源 `memorySummary` 为 0，新包不再携带该文本。
- 「legacy localStorage（`z-pet:preferences`）仍保留整套旧数据」按旧机状态记录；mbp 的 WebKit LocalStorage 目录为空，本次无法复现。
- 「甘雨已不在套组库」已不成立：mbp 与 mymac 现在都同时有甘雨与流萤。NAS 里的旧甘雨包是 `z-pet-suite` v1，会被当前导入器以 `legacy-package-version` 拒绝，本次用 1.1.2 重建包导入。
