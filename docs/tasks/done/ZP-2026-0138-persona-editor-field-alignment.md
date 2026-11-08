ID: ZP-2026-0138
Kind: feature
Priority: P1
Title: 桌宠属性页字段对齐与 persona 字段清理
Owner: qzq
Created: 2026-10-23
Updated: 2026-10-25
Scope: persona, console-ui, schema-cleanup, character-authoring
Source: 2026-10-23 产品讨论：属性页输入结构与桌宠上下文结构对齐
Related: ZP-2026-0135, ZP-2026-0130, ZP-2026-0141, ZP-2026-0142, ZP-2026-0143, ZP-2026-0145, ZP-2026-0146, ZP-2026-0147

# 桌宠属性页字段对齐与 persona 字段清理

## 当前交接摘要

2026-10-25 按已有验收收尾为 done。本任务的字段对齐、四个废弃字段删除、mbp 两套组受控迁移、备份与文档回填均已在 10-23 完成，测试 / 构建回执见历史实施记录。原唯一未勾选的三档视觉核对已由直接承接同一属性页的 [ZP-2026-0145](../done/ZP-2026-0145-persona-example-lines-editable.md) 与 [ZP-2026-0146](../done/ZP-2026-0146-traits-inline-editing.md) 补齐：覆盖 1100×760 / 820×620 / 560×420、折叠区展开、错误提示与无横向溢出；0146 另有 10-24 维护者确认新交互与观感无问题的回执，不重复等待旧编辑页验收。

## 当前演进与独立后续

当前字段保存仍直接映射；独立口癖字段已由 0143 删除，示例台词由 0145 开放编辑，全局“编辑 / 完成”与退出时回滚非法草稿已由 0146 改为字段级编辑和失败草稿保护。0147 的逐条台词编辑已实现，但最终交互观感仍由 [ZP-2026-0147](../done/ZP-2026-0147-example-lines-row-editor.md) 单独等待确认，不能由本任务收尾代为通过（2026-11-02 该确认已由维护者完成，0147 已转 done）。

示例正文、1.1.3 包重建 / 导入和真实模型效果属于 [ZP-2026-0141](../done/ZP-2026-0141-persona-example-lines-content-rework.md)，不再列为字段清理的重复待办；mymac 的同类 canonical 迁移已有 0142 回执，部署该机代码不在本任务范围。本轮只整理文档，没有新增 UI 实测、迁移或模型验收。

## 目标

让桌宠属性页的输入结构与桌宠上下文的上游字段一一对应：用户看到几块文本，就保存几个字段；不再把多层字段拼成一段显示、再用文本反推字段。

## 已确认的编辑面结构

当前模型仍为五个分组、八个逻辑编辑项；“每输入只写一个字段”表示字段归属，不把 0147 同一示例台词字段的多行输入误算为新增 schema 字段。

| 块 | 当前编辑项 | 直通字段 |
| --- | --- | --- |
| 基本资料 | 头像、名称 | 套组头像、`identity.name` |
| 身份简介 | 短文本 | `identity.shortDescription` |
| 性格与相处 | 性格（多行列表）、与用户的关系 | `soul.coreTraits`、`soul.relationshipToUser` |
| 说话方式 | 语气、示例台词（折叠区逐条编辑） | `speechStyle.tone`、`speechStyle.exampleLines` |
| 记忆 / 偏好 | 文本段 | `memorySummary`（私有，不随分享包迁移） |

输入与字段直接对应，保存不再通过拼接正文反推多个字段；当前 `createPetAiPersonaFromTraitsDraft` 保留 previousPersona 的其余内容并显式写入编辑面字段。每字段有长度 / 条数校验，超限拒绝保存，sanitize 仅作导入与历史数据的最后防线。

10-23 原设计曾有“口癖”输入、示例台词只读折叠区和全局编辑模式；这些是下文实施记录的时间基线。当前分别以 0143、0145、0146 和 0147 为准，不再要求恢复旧控件或只读限制。

## 超限校验模型

本任务确立的核心契约仍是“拒绝保存，不禁止输入”：超限时保留文本、就地报错且不提交非法值；合法输入恢复提交。上限与 `sanitizePetAiPersona` 共用 `PET_AI_PERSONA_LIMITS`，IME 组字期间不提交。

当前性格列表沿用 `parsePersonaList`（换行 / 中文与英文分号）；示例台词由 0145 的 `parseExampleLines` 只按换行切分，避免截断句内分号。身份简介 / 关系 / 记忆 ≤ 600 字，语气 ≤ 120 字，性格 ≤ 6 条 × 120 字，示例台词 ≤ 6 条 × 600 字。名称 UI 的 24 字限制与 sanitize 的 120 字兜底保持分离，较长历史名称不会把整份草稿判为非法。

10-23 的“退出编辑时回滚非法草稿”已由 0146 替换：非法或保存失败时保留草稿与焦点，只在显式放弃未保存修改时回滚；字段切换和离开页面不能静默丢弃草稿。0147 的串行自动保存与逐条错误提示是后续实现，其最终观感验收仍在该任务。

## 字段处置

| 字段 | 处置 | 理由 |
| --- | --- | --- |
| `identity.species` | 迁移进 `shortDescription` 后删除 | 与身份简介语义重叠；修复前属性页曾把它拼进同一文本框显示 |
| `identity.role` | 迁移进 `shortDescription` 后删除 | 同上 |
| `soul.boundaries` | 迁移后删除 | 系统级约束已由宿主 prompt 承担；角色特有约束属于性格描述 |
| `behaviorHints` | 直接删除 | 从未进入 prompt、无任何运行时消费者，投影后还会挤占 `coreTraits` 的 6 条上限 |
| `speechStyle.exampleLines` | 保留；0145 已开放套组所有者编辑 | 多条并列的整句声音样本，继续注入；只读展示是 10-23 历史实现，当前可在折叠区逐条编辑 |
| `memorySummary` | 不变 | 用户私有，仍不随分享包迁移 |

删除范围包含 schema、`sanitizePetAiPersona`、`isDefaultPetAiPersona` 判断、`createPetAiPersonaSystemPrompt` 组装、控制台投影、测试与 fixtures。`isDefaultPetAiPersona` 唯一生产调用点是导入时的 `dropDefaultPersona`（`src/state/pet-preferences-suite-library.ts`），删掉这几个字段不改变它的用途，只减少「字段残留让默认人格被误判为自定义」的机会。

## 迁移内容（2026-10-23 实施范围与约束）

- 目标套组：mbp canonical 的「Q版流萤」与「Q版甘雨」，两者都带这四个字段的真实内容；默认套组为空。
- 流萤：`species`（16 字）与 `role`（16 字）并入 `identity.shortDescription`（并入后仍远低于 600 字上限）。
- 甘雨：`species`（14 字）与 `role`（16 字）并入 `identity.shortDescription`。
- 两套组的 `boundaries`（流萤 1 条、甘雨 2 条）改写进各自 `speechStyle.tone`；`coreTraits` 都已满 6 条，不能再并入。
- 两套组的 `behaviorHints` 直接删除。
- 私人原文不入 Git；实施时从目标机器 canonical `state/preferences.json` 读取，迁移前备份 `state/`（schema 删除不可逆）。语义迁移只依赖打包源与 canonical 字段，不需要读取角色正文以外的材料。
- 迁移走受控提交（同 ZP-2026-0135 的做法：Rust `PreferencesStore::commit` 离线事务 + 读回确认），不要直接编辑 canonical JSON——store 有 revision / watermark 与 CAS，手改会被运行中的实例覆盖或被拒。
- 迁移必须与字段删除**同一批落地**：`sanitizePetAiPersona` 一旦不再接受 `boundaries`，其后任何一次写盘都会永久丢掉该字段，分两次提交会漏内容。
- 迁移与验收在 mbp 执行；mymac 的 canonical 仍有同一批字段，若要在那台机器同样生效，需按同一脚本各自执行或重新导入清理后的包。**2026-10-24 更新**：mymac 已由 [ZP-2026-0142](../done/ZP-2026-0142-default-pet-persona-alignment.md) 按同一受控提交路径迁完。

## 需要一并处理的内容质量

本任务负责字段保留与迁移，不把示例正文质量等同于字段正确性。10-23 使用的 1.1.2 包各含 4 条示例、无口癖与私人记忆；旧 1.1.0 / 1.1.1 包已归档，原实施与备份记录保留在下文。

2026-10-24 起，0141 已把两套角色的正文与打包源推进到 1.1.3（各 6 条示例），并删除打包源里的四个旧字段；0142 完成 mymac 同类 canonical 迁移。1.1.3 包尚待 0141 重建与导入验收，因此“1.1.2 是当前唯一合法来源”已经失效，也不能写成“1.1.3 包已经验证可导入”。正文人工复核和真实模型效果继续由 0141 承接。

## 文档回填清单

2026-10-25 只读核对如下内容已存在，不再保留“待实现后回填”的旧待办：

| 文档 | 已落地内容 |
| --- | --- |
| `docs/product/AI桌宠个性产品说明.md` | 字段直通的编辑面归属；后续字段级交互由 0146 承接 |
| `docs/architecture/ai/ai-pet-persona.done.md` | 四字段删除、迁移归属、一输入一字段、当前示例台词与字段级编辑契约 |
| `docs/architecture/ai/character-context-sidecar.done.md` | 作者标签折入 coreTraits 或保留为证据；不扩展已删除的 boundaries 字段 |
| `src-tauri/resources/skills/zpet-character-production/references/character-context.md` | species / role 不再是运行时目标；边界与安全约束的归属、作者标签到现有字段的映射 |

外部打包源同步已有 0141 的 Node / Python 配置逐字段核对与 1.1.3 版本回执；包重建与导入验证仍归该任务，本轮不声称完成。

## 验收标准

- [x] 本任务原五块 / 八输入实现完成，每输入只对应一个字段；后续移除口癖、开放示例台词与逐条编辑不改变字段直接映射原则。
- [x] `species` / `role` / `boundaries` / `behaviorHints` 从 schema、sanitize、默认判断、prompt 组装、投影、测试与 fixtures 中移除。
- [x] mbp 流萤与甘雨内容迁移完成并读回；mymac 后续同类迁移由 0142 完成，未扩展为该机代码部署结论。
- [x] 示例台词字段保留、按 Speech Style 语义注入；10-23 只读折叠展示已完成，后续可编辑与草稿保存契约由 0145 / 0146 / 0147 接替，不重复要求旧只读状态。
- [x] 超限保留输入、就地报错且不提交，合法后恢复保存；原退出编辑回滚契约已由 0146 的显式放弃与失败草稿保护验收接替。
- [x] 示例正文与打包源后续工作已有 0141 明确承接；本项只确认移交，不声称包重建、导入或模型效果已通过。
- [x] 10-23 的 `npm test`（365 文件 / 4864 通过 / 1 既有跳过）、`npm run build`、`npm run docs:check`、`git diff --check` 有通过回执。
- [x] 1100×760 / 820×620 / 560×420 视觉与溢出核对（折叠区展开、错误提示）由 0145 / 0146 的同一属性页回执覆盖；0146 已获维护者确认。0147 新增逐条编辑的最终观感仍归该任务，不据此代验。
- [x] 迁移前已备份目标机 state 与资产，原备份与受控提交记录见下文。
- [x] 旧包已归档；1.1.2 是 10-23 实施时使用的来源，当前后续来源与 1.1.3 包验收以 0141 为准。

## 原实施范围的非目标（2026-10-23）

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
- 未做：mymac 的 canonical 未迁移（需在那台机器重复同一脚本或重新导入清理后的包）；该机 dev 实例在实施前已停止，验证后需重启。**2026-10-24 更新**：mymac 的 canonical 已由 [ZP-2026-0142](../done/ZP-2026-0142-default-pet-persona-alignment.md) 的受控提交迁完（`species` / `role` 并入身份简介、`boundaries` 改写进语气，revision 59 → 60）；该机代码 checkout 仍停在 0138 之前，需另行同步。

## 历史调查证据（2026-10-23，修复前）

2026-10-23 事实核对（只记录字段存在性、条目数与长度，未读取角色正文）：

- **mymac**（`mac-mini-q1`）是原核实所在机器：`~/Library/Application Support/com.qzq.zpet/state/preferences.json`，2026-10-23 12:28 rev59 / watermark 59，含默认套组与两个角色套组，两角色均带 `species` / `role` / `boundaries` / `behaviorHints`，`exampleLines` 各 4 条，lore 428 / 408 字。
- **mbp**（新 MacBook Pro，本仓库当前工作机）：AppLocalData 由迁移后的空状态在 19:47 新建（rev0，只有一个模板默认套组）；21:10 导入两个 1.1.2 包后 rev3，两套组字段与 mymac 一致（甘雨 `boundaries` 2 条，取打包源值；mymac 已安装态是 1 条）。两个套组都没有 `avatar`（1.1.2 包内不含），头像需在属性页用 idle 素材手动裁一次。
- 导入来源是 mymac 10-23 11:19 的 1.1.2 打包源重建的包；导入前先经本仓库导入管线实测，34 资产 / 13 槽位 / 13 动作组 / 9 路由 + lore 全部通过。NAS 旧包（09-24 / 10-01）留在本机未入库路径 `local/zpet-archive-do-not-import/zpet-restore/`（`local/` 不入 Git，故不提供仓库内链接）仅作兜底，本次未使用。
- 属性页保存是破坏性的（运行时实测）：在 6 条 `coreTraits` 的 persona 上只改「名称」一个字符，`createPetAiPersonaFromTraitsDraft` 即重建 `soul` / `speechStyle`，结果 `species` / `role` / `soul.boundaries` / `soul.relationshipToUser` / `speechStyle.tone`（被写成 `""`）/ `catchphrases` / `exampleLines` / `behaviorHints` 全部消失；折叠出的 20 行文本按 6 条 × 120 字上限重新解析，超限部分静默丢弃。对 mbp 已安装的两个套组用同一路径复测：折叠文本分别为 21 / 22 行，一键后 `boundaries` / `relationshipToUser` / `tone` / 4 条 `exampleLines` / `behaviorHints` 全部归零，`shortDescription` 因并入 `species` / `role` 反而变长（50 → 84、49 → 81）。现有 `traits-panel.test.ts` 用例用 `toMatchObject` 固化了这一行为。

同批附带发现（2026-10-23 历史状态，不在本任务范围）：

- 带私人 `memorySummary` 的是 09-23 / 09-24 的打包工具产物（甘雨 26 字、流萤 28 字），不是主应用导出：主应用导出链路已经用 `createPortablePetAiPersona` 剥离记忆（`src/suite/pet-suite-package-export.ts`、`src/state/pet-preferences-suite-package.ts`）。1.1.2 打包源 `memorySummary` 为 0，新包不再携带该文本。
- 「legacy localStorage（`z-pet:preferences`）仍保留整套旧数据」按旧机状态记录；mbp 的 WebKit LocalStorage 目录为空，本次无法复现。
- 「甘雨已不在套组库」已不成立：mbp 与 mymac 现在都同时有甘雨与流萤。NAS 里的旧甘雨包是 `z-pet-suite` v1，会被当前导入器以 `legacy-package-version` 拒绝，本次用 1.1.2 重建包导入。

## 收尾依据（2026-10-25）

当前代码仍以逐字段投影与保存避免原来的正文反推和字段丢失；架构及 authoring 参考已经回填。0145 的三档折叠展开与错误反馈、0146 的读写态 / 错误 / 长文本 / 焦点 / 无溢出记录和维护者确认，明确覆盖本任务原剩余视觉项。因此从 doing 收尾至 done，保留 0141 的内容 / 包 / 模型验收与 0147 的新增行编辑确认；没有把这些后续未验收项视为完成，也没有运行新 UI 测试。
