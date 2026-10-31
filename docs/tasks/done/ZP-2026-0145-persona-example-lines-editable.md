ID: ZP-2026-0145
Kind: feature
Priority: P1
Title: 示例台词开放为用户可编辑（persona 措辞样本完全开放）
Owner: qzq
Created: 2026-10-24
Updated: 2026-10-25
Scope: persona, console-traits, character-authoring
Source: 2026-10-24 讨论：属性页「示例台词」是否开放编辑；维护者裁决桌宠编辑应完全开放、作者原值不保留
Depends-On: -
Related: docs/tasks/done/ZP-2026-0143-remove-persona-catchphrases.md, docs/tasks/done/ZP-2026-0141-persona-example-lines-content-rework.md, docs/tasks/done/ZP-2026-0142-default-pet-persona-alignment.md, docs/tasks/done/ZP-2026-0138-persona-editor-field-alignment.md

# 示例台词开放为用户可编辑（persona 措辞样本完全开放）

## 当前交接摘要

2026-10-25 按既有证据收尾为 done：示例台词已从作者只读改为套组所有者可编辑，保存直接覆写 `speechStyle.exampleLines`；schema、sanitize、prompt 注入形态与导入信任门禁均未改动。代码、测试、构建、五处文档回填与三档视口核对已完成。按 2026-10-24 裁决，本次不做 UI 端到端与真实模型对话验收：链路证据由代码级测试覆盖（草稿 → persona → system prompt 行），不声称模型回复质量已验证。

后续 [ZP-2026-0146](ZP-2026-0146-traits-inline-editing.md) 将属性页改为字段级就地编辑：本文所述全局「编辑 / 完成」和退出编辑回滚非法草稿是当时实现基线，由新交互替代；示例台词的编辑权、字段映射、解析与上限不变。再后续 [ZP-2026-0147](../verifying/ZP-2026-0147-example-lines-row-editor.md) 把示例台词的编辑面从「一个承载全部台词的 textarea」改为逐条行列表：本文实施记录中「编辑态 textarea」「编辑面 8 个输入」的描述只对当时基线成立，草稿形状（一行一句的 string）与保存路径未变。

## 目标

把 `speechStyle.exampleLines` 从「作者产出、属性页只读」改为「套组所有者可编辑」，让用户对 persona 中唯一一份具体措辞样本拥有完整控制权；保存直接覆写该字段，不保留作者原值快照。

## 产品裁决（2026-10-24 已确认）

- **桌宠的编辑应完全开放**，这是开源项目应有的特征：作者给的是起点，不是天花板。
- **不保留作者原值**：用户改过之后即为该套组的示例台词，不引入覆盖层、快照字段或「恢复作者版本」入口。
- `ZP-2026-0143` 删除 `speechStyle.catchphrases` 的结论不变：具体措辞样本继续只由 `exampleLines` 一处承担，口头禅写进 `tone` 描述。本任务不是恢复 `catchphrases`。
- 该裁决不自动回溯到 `ZP-2026-0138` / `ZP-2026-0143` 已删除的字段（`species` / `role` / `boundaries` / `behaviorHints` / `catchphrases`）：那些删除针对「字段没有独立状态或没有消费者」，与编辑权无关。若后续要按「完全开放」重新评估这些字段，另开任务。

## 实施前基线（历史，2026-10-24）

- 字段本身已存在且已注入 prompt：`speechStyle.exampleLines` 经 `sanitizePetAiPersona` 限流（[pet-ai-persona.ts:29-39](../../../src/ai/pet-ai-persona.ts#L29-L39)，`listItems` 6、`exampleLine` 600），组装为单行 `Example lines: a / b / c`（[pet-ai-persona.ts:201-206](../../../src/ai/pet-ai-persona.ts#L201-L206)）。本任务不改注入形态。
- 属性页把它当只读：草稿类型注释写明「作者产出、默认编辑面不写入」（[persona.ts:25-26](../../../src/console/persona.ts#L25-L26)），保存函数只写 `tone` 并整体继承 `previousPersona.speechStyle`（[persona.ts:79-82](../../../src/console/persona.ts#L79-L82)），读态与编辑态共用只读折叠区，meta 文案固定为「作者产出，只读」（[persona.ts:430-447](../../../src/console/persona.ts#L430-L447)、[traits-panel.ts:170-183](../../../src/console/traits-panel.ts#L170-L183)）。
- 编辑面当前为 5 块 / 7 个输入（名称、头像、身份简介、性格、关系、语气、记忆）；`exampleLines` 只出现在只读折叠区。
- `.zpet` 导出已携带该字段（`createPortablePetAiPersona` 保留 `exampleLines`），导入审阅弹窗只展示名字 / 身份简介 / 性格 / 关系 / 语气，不展示示例台词（[suite-panel.ts:1575-1592](../../../src/console/suite-panel.ts#L1575-L1592)）。
- `isDefaultPetAiPersona` 唯一生产消费者是导入时的 `dropDefaultPersona`（[pet-preferences-suite-library.ts:419](../../../src/state/pet-preferences-suite-library.ts#L419)）。用户编辑示例后台组不再被判定为默认人格，导入时不会被清理——这是预期结果。
- 现有测试明确断言编辑面**没有**该输入（[traits-panel.test.ts:505](../../../src/console/traits-panel.test.ts#L505)），并断言只改名称时示例台词逐字保留（[traits-panel.test.ts:520](../../../src/console/traits-panel.test.ts#L520)）。前者要翻转，后者改为「未被修改时保留、被修改时覆写」两条用例。

## 实现要点

### 1. 草稿形状与解析

- `PetTraitsDraft.exampleLines` 由 `string[]` 改为 `string`（一行一条），与 `coreTraits` 对称；删除「作者产出」注释，改为「一行一条；保存时按换行切分」。
- 新增 `parseExampleLines(value: string): string[]`，只在换行处切分并 trim / 丢空行。**不要复用 `parsePersonaList`**：后者按 `；` / `;` 切分（[persona.ts:38-43](../../../src/console/persona.ts#L38-L43)），会把含分号的整句台词切成两条。
- `createPetTraitsDraftFromPersona` 用 `joinPersonaList` 投影；`createPetAiPersonaFromTraitsDraft` 改为显式写入 `speechStyle.exampleLines: parseExampleLines(traitsDraft.exampleLines)`，保留 `previousPersona.speechStyle` 的其余展开（当前 `speechStyle` 只有 `tone` 与 `exampleLines`，保持展开写法以便将来加字段）。
- `validatePetTraitsDraft` 增加 `exampleLines` 校验：条数 ≤ `PET_AI_PERSONA_LIMITS.listItems`，每条 ≤ `PET_AI_PERSONA_LIMITS.exampleLine`；`PetTraitsDraftField` 枚举加入 `"exampleLines"`。错误文案沿用现有「最多 N 条 / 每条最多 N 字」句式。

### 2. 编辑面

- 复用现有全局「编辑 / 完成」模式，不新增独立对话框、不做动态增删行：折叠区内按模式渲染两种 body——读态是现有 `<ul>` 列表，编辑态是一个多行 `textarea`（`data-traits-setting="exampleLines"`，`rows="6"`，占位符给出「一行一句，写它平时会怎么说」），后接 `renderTraitsFieldError("exampleLines")` 与一行 hint（整句示范、最多 6 条、每条 600 字，并说明「不是每轮都要念的口头禅」）。
- `renderTraitsExampleLinesDisclosure` 增加 `editable` 参数；读态 meta 文案改为 `N 条 · 可编辑`，空态改为「还没有示例台词。点「编辑」可以写几句它平时会说的话。」
- `traits-panel.ts`：新增 `exampleLinesInput` 查询并加入挂载校验、`editableControls`、`fieldInputs`、`readDraftFromControls`、`restoreControlsFromDraft`、输入监听列表（含 IME 分支）。
- `syncTraitsExampleLines` 只更新读态 body 与两处 meta；**不要**在同步时回写编辑态 textarea（否则会打断输入与光标）。编辑态的值只由初始渲染与 `restoreControlsFromDraft` 写入。
- 折叠区保持默认收起（编辑态也由用户展开），避免 560 高度视口下首屏被撑开。

### 3. 样式

- `pet-console-traits-examples__*` 目前没有任何专属样式，只借用 `.pet-ui-disclosure`（[ui-primitives.css:1060-1102](../../../src/styles/ui-primitives.css#L1060-L1102)）。在 [console-traits.css](../../../src/styles/console-traits.css) 补：title / meta 的字号与层级、列表行距、空态文案、编辑态 textarea 与错误位间距。
- 属性页表单默认隐藏字段级 hint（`.pet-console-traits-form .pet-console-field__hint { display: none; }`）；示例台词的 hint 若挂在字段级 hint 上，需按 `ZP-2026-0143` 给 `tone` 开例外的方式同样放行。

### 4. 导入审阅

- `renderHatchPackageReviewPersona` 增加示例台词区块（条数 + 逐条文本），因为它是导入方实际会被注入 prompt 的内容，且现在可能由分享者本人写过。
- `personaVoiceLength` 口径保持不变（`coreTraits` + `relationshipToUser` + `tone`），示例台词单独显示，不并入「性格与语气」字数。

### 5. 文档回填

- [ai-pet-persona.done.md](../../architecture/ai/ai-pet-persona.done.md)：数据归属（第 44、49 行「作者产出的 exampleLines」）、默认编辑面（第 84-92 行，7 → 8 个输入、去掉「不进入默认编辑面」的表述）、上下文规则（第 145、159 行）、代码落点（第 227 行）、Invariants。
- [AI桌宠个性产品说明.md](../../product/AI桌宠个性产品说明.md)：第 60 行字段清单加入示例台词、第 65 行导入审阅描述、第 126 行改写「作者产出的示例台词保留为只读折叠区展示」。
- [character-context-sidecar.done.md:27](../../architecture/ai/character-context-sidecar.done.md#L27)：「示例台词是只读的作者字段」改为「示例台词是作者产出、套组所有者可编辑的措辞样本，不承担行为约束」。
- [character-context.md](../../../src-tauri/resources/skills/zpet-character-production/references/character-context.md)：作者判据处补一句「示例台词在应用内可由用户改写，作者仍按判据产出起点」。
- [ZP-2026-0141](../done/ZP-2026-0141-persona-example-lines-content-rework.md) 的「打包源与 canonical 逐字段一致」加注：只对用户未编辑过示例台词的套组成立；用户编辑后出现的差异属预期，不当作打包源漂移。

## 非目标

- 不恢复 `catchphrases`，不新增任何措辞类字段。
- 不改 prompt 注入形态（仍是单行 `Example lines: …`）、不改 sanitize 上限、不改 `.zpet` 导入信任门禁。
- 不改默认模板内容、不推进模板版本（默认人格的 4 条示例仍由模板提供，可被用户覆写）。
- 不做作者原值快照、历史版本对比或「恢复作者示例」入口。
- 不改 `tone` / `coreTraits` / `relationshipToUser` 的语义与上限。
- 不做示例台词的自动生成、推荐或模板填空。

## 风险与回滚

- **用户写成「每轮必念」清单**：这是该字段最主要的质量风险，也是 `ZP-2026-0141` 重做内容的原因。用 hint 文案（整句示范 / 不是每轮都要念的口头禅 / 偏好至多一条）缓解，但不可强制；回复质量仍由宿主 `createPetAiRuntimeCapabilityPrompt` 兜底。
- **作者示例被覆盖后不可恢复**：已由维护者确认接受。回滚路径是套组备份、`local/backups/2026-10-24-pre-example-lines-rework/`（角色套组 1.1.3 内容）或重新导入原始 `.zpet`；应用内不提供逐字段撤销。
- **默认人格判定变化**：用户编辑过示例的套组不再被 `dropDefaultPersona` 识别为默认，导入同名包时会保留其人格。属预期，需在任务记录中说明。
- **代码回滚**：本任务只改前端展示与保存路径，不动 schema 与存储格式，`git revert` 即可；旧数据无需迁移（字段一直存在）。

## 验收标准

- [x] 属性页编辑态有且仅有 8 个输入，`[data-traits-setting="exampleLines"]` 存在且可编辑；读态仍为逐条列表。
- [x] 保存后 `speechStyle.exampleLines` 等于用户输入按换行切分的结果；空行被忽略；句子中的 `；` / `;` 不触发切分。
- [x] 超过 6 条或任一条超过 600 字时拒绝保存、就地报错；退出编辑模式时非法草稿回滚为已持久化值并提示，与现有字段一致。
- [x] 只改名称、不改示例台词时，示例台词逐字保留（现有断言改为「未编辑即保留」）。
- [x] 读态与编辑态 meta 不再出现「作者产出，只读」；空态文案提供编辑指引。
- [x] `.zpet` 导入审阅弹窗展示示例台词条数与逐条文本。
- [x] 链路测试覆盖「一行一句草稿 → `speechStyle.exampleLines` → `Example lines: a / b` prompt 行」，并断言清空后 prompt 不含该行（`persona.test.ts`）。
- [x] `npm test`、`npm run build`、`npm run docs:check` 通过。
- [x] UI 在 1100×760 / 820×620 / 560×420 三档完成读态、编辑态、折叠展开的视觉与溢出核对，记录尺寸与观察结论。

## 实施记录（2026-10-24）

- `src/console/persona.ts`：`PetTraitsDraft.exampleLines` 由 `string[]` 改为一行一句的 `string`；新增 `parseExampleLines`，只按换行切分（不复用 `parsePersonaList` 的 `；` / `;` 规则，避免切开整句）；`createPetTraitsDraftFromPersona` 用 `joinPersonaList` 投影，`createPetAiPersonaFromTraitsDraft` 显式写入 `exampleLines`；`validatePetTraitsDraft` 增加条数与单条上限校验；折叠区按 `editable` 渲染读态列表或编辑态多行输入，读态 meta 改为「N 条 · 可编辑」，空态改为编辑指引。
- `src/console/traits-panel.ts`：新增 `exampleLinesInput` 查询并纳入挂载校验、`editableControls`、`fieldInputs`、草稿读取、回滚与输入/IME 监听；`syncTraitsExampleLines` 改用 `parseExampleLines` 计数，只更新读态 body 与 meta，不回写编辑态 textarea（避免打断输入与光标）。
- `src/console/suite-panel.ts`：导入审阅的人格摘要增加「示例台词 N 条」，详情逐条列出；`personaVoiceLength` 口径不变（仍为性格 + 关系 + 语气）。
- `src/styles/console-traits.css`：新增 `pet-console-traits-examples__*`（此前该区域只有共享 `.pet-ui-disclosure` 通用样式）。折叠区在属性块内去掉外框、保留顶部分隔线，summary / body 内边距与字段行对齐（14px），标题 `margin-right: auto` 让 meta 与箭头靠右。
- `src/styles/console-suite.css`：审阅弹窗的示例台词区块跨两列。
- 测试：`traits-panel.test.ts` 把「编辑面没有该输入」翻转为值同步，并把原「保留作者示例」改为「未编辑即保留」，新增「保存与清空」「条数超限并回滚」两个用例；`suite-panel.test.ts` 断言审阅摘要与逐条文本；`preferences-projection.test.ts` 空草稿期望改为 `""`；`pet-ai-persona.test.ts` 补 `Example lines: …` 进入 system prompt 的断言。
- 未改 schema、sanitize 上限、prompt 注入形态（仍为单行 `Example lines: a / b / c`）、`.zpet` 信任门禁、默认模板内容与版本。
- 并发会话变更：属性页「复制人设」页头按钮由另一会话在提交 `5f205c0e` 中移除（依据是人设流转由套组复制、`.zpet` 导出导入与备份承接，剪贴板副本会与套组人格脱钩）。本任务一度把它误判为自己的编辑事故并恢复，确认后已撤销恢复：`persona.ts`、`traits-panel.ts`、`console-traits.css`、`traits-panel.test.ts`、`persona.test.ts` 全部跟随移除后的状态，本任务的示例台词改动不受影响。

## 视觉核对（2026-10-24）

本机 `npm run dev`（Vite，`http://127.0.0.1:1420/?view=console&section=traits`），ego 浏览器，DPR 1，读态与编辑态各查一遍：

| 视口 | 横向溢出 doc / panel | 折叠行高 | 编辑态 textarea | hint | 观察 |
| --- | --- | --- | --- | --- | --- |
| 1100×760 | 0 / 0 | 58px | 770×135 | 770×18（单行） | summary 与上方字段行左边缘对齐，无重叠 |
| 820×620 | 0 / 0 | 58px | 710×135 | 710×18（单行） | label 列 152px，textarea 通栏无截断 |
| 560×420 | 0 / 0 | 58px | 490×135 | 490×18（单行） | 字段堆叠，hint 完整显示，页面正常滚动 |

行为核对：填入两条示例后台组在 900ms 内落盘，读态 meta 变为「2 条 · 可编辑」且列表同步；7 条时 error 就地显示「示例台词最多 6 条，当前 7 条。」且不写盘；清空后读态显示「还没有示例台词。点「编辑」可以写几句它平时会说的话。」，`speechStyle` 不再有 `exampleLines` 键。浏览器 localStorage 已恢复为改动前该套组的空示例状态。截图留在 `/tmp/zpet-0145-*.png`（本地临时文件，不入 Git，可凭上述 URL 与视口复现）。

基线更新到 `5f205c0e`（移除「复制人设」）后复测：页头只剩「编辑」，三档视口 doc / panel 横向溢出仍为 0，页头自身无溢出，示例台词折叠区尺寸与上表一致；编辑、落盘、清空链路无 JS 错误。

## 证据与回执

- 全量 `npx vitest run`：368 文件 / 4918 通过 / 1 跳过（共 4919 条，提交前复核一致）。
- `npm run build`（含 `tsc`）与 `npm run docs:check` 通过。
- 链路测试：新增 [`src/console/persona.test.ts`](../../../src/console/persona.test.ts)（14 用例）覆盖解析边界（`；` 不切分、空行丢弃、CRLF）、草稿↔persona 投影、清空后字段退场、条数/单条上限校验，以及「草稿 → persona → `Example lines: a / b` prompt 行」；persona 随后以 system message 前置由既有 [`pet-chat-ai-responder.test.ts`](../../../src/chat/pet-chat-ai-responder.test.ts)（第 279 行用例）保证。本任务没有改动 responder、AI Gateway 或 Rust 传输层，因此链路终点定在 system prompt 行。
- 首轮全量测试暴露的两处期望值（`preferences-projection.test.ts` 的 `exampleLines: []`）已随草稿类型变更同步修正；其余为新增用例。

## 长期结论回填

- [ai-pet-persona.done.md](../../architecture/ai/ai-pet-persona.done.md)：最后更新与触发、数据归属、默认编辑面（7 → 8 个输入）、示例台词的编辑权与单一归属、上下文预算规则、代码落点（`persona.ts` / `traits-panel.ts` / `suite-panel.ts`）。
- [AI桌宠个性产品说明.md](../../product/AI桌宠个性产品说明.md)：用户能力清单新增示例台词、导入审阅展示范围、默认编辑面段落改写。
- [character-context-sidecar.done.md](../../architecture/ai/character-context-sidecar.done.md)：示例台词改为「作者产出、套组所有者可改写」。
- [character-context.md](../../../src-tauri/resources/skills/zpet-character-production/references/character-context.md)：作者判据处补充示例台词现在是起点而非只读常量。
- [ZP-2026-0141](../done/ZP-2026-0141-persona-example-lines-content-rework.md)：追加「源与 canonical 逐字段一致」只对未编辑套组成立的说明。
- KB/decisions 不新增：本次是 persona 子域内的字段编辑权取舍，结论已回填上述 architecture / product 正文。
+++

## 收尾记录（2026-10-25）

本任务全部验收已有勾选和回执，且维护者已明确本范围不另做 UI E2E / 真实模型验收；据此关闭，不新增验收或扩大回复质量结论。逐行编辑的后续视觉交互确认仍由 ZP-2026-0147 承接，不将它反算成本任务未完成。
