ID: ZP-2026-0143
Kind: decision
Priority: P2
Title: 删除 persona 的独立口癖字段（speechStyle.catchphrases）
Owner: qzq
Created: 2026-10-24
Updated: 2026-10-24
Scope: persona, console-ui, schema-cleanup, character-authoring
Source: 2026-10-24 属性页复核：三套桌宠的口癖都是空栏位，维护者质疑该字段是否还有存在必要
Parent: -
Children: -
Related: ZP-2026-0138, ZP-2026-0141, ZP-2026-0142, ZP-2026-0130

# 删除 persona 的独立口癖字段（speechStyle.catchphrases）

## 当前交接摘要

2026-10-24 已完成收尾：维护者裁决实施方案 A，并在本机应用内确认效果后把任务移入 `done`。`catchphrases` 从 schema、sanitize、默认人格判定、prompt 组装、属性页编辑面与只读视图、`.zpet` 导入审阅和复制人设文本中移除；语气字段新增口头禅引导（含样式例外，三档视口已核对）；架构文档、默认模板边界、产品说明与 hatch 作者指南同批回填。无需数据迁移：三套该字段为空，旧值经 sanitize 自愈。代码、测试、构建、文档检查与浏览器视觉核对均已完成，交付提交为 `5356e0a9`。

## 目标

判断 `speechStyle.catchphrases` 是否仍有独立存在价值，并给出删除的完整影响面，供维护者决定是否收口。

## 当前事实（2026-10-24 调查）

本机 canonical `~/Library/Application Support/com.qzq.zpet/state/preferences.json`（revision 21 / watermark 21，mtime 2026-10-24 10:24）只读核对，只记录字段存在性与长度：

| 套组 | `tone` | `catchphrases` | `exampleLines` |
| --- | --- | --- | --- |
| `default-suite` | 25 字 | 缺失（空字段已被 sanitize 剥离） | 4 条 |
| 角色套组 1 | 64 字 | 缺失 | 6 条 |
| 角色套组 2 | 83 字 | 缺失 | 6 条 |

顶层 legacy `aiPersona` 投影的 `speechStyle` 同样只有 `tone` 与 `exampleLines`。三套的 `catchphrases` 不是「用户没填」，而是内容层已被清空后在 sanitize 中消失。

来源侧同步状态：

- 代码默认人格 v3 不设 `catchphrases`（[pet-ai-persona.ts](../../../src/ai/pet-ai-persona.ts)）；
- 打包源 1.1.2 起两套角色的 `catchphrases` 为 0，1.1.3 已对齐；
- [ZP-2026-0142](ZP-2026-0142-default-pet-persona-alignment.md) 的决策记录已写明「口癖不再是独立字段」。本任务只是把该内容决策收口到 schema 与编辑面。

代码侧消费者（全仓库 grep，含 `src-tauri/`、`contracts/`、`ops/`）：只有 prompt 组装与编辑面自己；Rust、manifest、backup 均无独立字段表，全部复用 `sanitizePetAiPersona`。

## 语义判断

口癖与「语气」同属说话方式，但数据形态不同：

- `speechStyle.tone` 是**描述**（如「柔软、轻快、带一点猫娘口吻」），用户可编辑；
- `speechStyle.catchphrases` 是**具体措辞样本**，与作者产出的 `exampleLines` 同类——架构文档本身也把它们并列（[ai-pet-persona.done.md](../../architecture/ai/ai-pet-persona.done.md)「catchphrase 与 example lines 只表达语气」）。

因此更准确的归属不是「并进语气字段」，而是：具体措辞样本归 `exampleLines`（整句示范、有场景、6 条上限、用户侧只读展示），语气描述归 `tone`（可编辑，可在描述里带出口头禅）。`catchphrases` 作为第三种形态（逗号拼接的短语清单）没有独立信息量，而且 `Catchphrases: a, b` 这种清单式注入最容易被模型理解成每轮必念，与架构文档「不得设计成每轮开场或强制提及」的约束相冲突。

删除后唯一的真实取舍：属性页不再有「用户可编辑的具体措辞」入口，用户想写口头禅只能写进语气描述（可在语气提示文案里加一句引导）。`exampleLines` 仍是作者产出、只读。

## 删除影响面（已逐处定位）

| 位置 | 处数 | 内容 |
| --- | --- | --- |
| `src/ai/pet-ai-persona.ts` | 8 | schema、`sanitizePetAiPersona`、`stripEmptyPersonaOptionals`、`isDefaultPetAiPersona`、`hasPetAiPersonaContext`、prompt 的 `Catchphrases` 行、`createPetAiRuntimeCapabilityPrompt` 中提及 catchphrases 的英文规则改写 |
| `src/console/persona.ts` | 12 | 草稿字段与类型、读写、校验、复制人设文本、只读行、编辑输入框 |
| `src/console/traits-panel.ts` | 8 | 元素查询、挂载空值检查、逐键映射、同步与非法草稿回滚 |
| `src/console/suite-panel.ts` | 4 | `.zpet` 导入审阅的人格展示与 `personaVoiceLength` 计算 |
| 测试 | 4 文件 14 处 | `pet-ai-persona.test.ts`、`traits-panel.test.ts`、`preferences-projection.test.ts`、`pet-preferences.test.ts` |
| 文档 | 4 处正文 | [ai-pet-persona.done.md](../../architecture/ai/ai-pet-persona.done.md)（数据归属、默认编辑面、默认人格判据、schema 形状、上下文预算、代码落点）、[default-suite-template-and-working-copy.done.md](../../architecture/state/default-suite-template-and-working-copy.done.md)（v3 差异描述）、[AI桌宠个性产品说明.md](../../product/AI桌宠个性产品说明.md)、hatch 的 [character-context.md](../../../src-tauri/resources/skills/zpet-character-production/references/character-context.md)（作者判据、映射规则与 sidecar 示例） |

不需要：数据迁移（三套本来就空，旧包 / 旧备份中的该字段会在 sanitize 时被静默丢弃，与 ZP-2026-0138 删 `species` / `role` 同机制）、CSS 改动（无 `--catchphrases` 专用样式）、Rust 改动、打包源改动（1.1.3 已清空）。

属性页规模从 5 块 / 8 个输入变为 5 块 / 7 个输入，说话方式块剩「语气 + 示例台词只读折叠区」。

## 候选方案（2026-10-24 已裁决）

维护者选择**方案 A**，并要求语气提示补一句引导、文档与 hatch 指南同批更新。

| 方案 | 内容 | 评价 |
| --- | --- | --- |
| A（已实施） | 删除 schema 字段与全部入口；语气提示补一句口头禅引导 | 零内容损失，消除唯一空栏位与一条永不输出的 prompt 行 |
| B | 只删编辑器与展示，保留 schema 字段 | 违反 ZP-2026-0138 确立的「字段必须有状态」原则，会留下无名消费者 |
| C | 维持现状 | 编辑面保留一个恒空栏位，prompt 保留一条死分支 |

## 非目标

- 不合并或重做 `exampleLines`（ZP-2026-0141 已定稿两套 6 条并锁定 1.1.3）。
- 不改 `tone` 字段与其余 persona 字段的语义。
- 不引入用户 Persona、性格滑杆或其他结构化参数。
- 不修改 `zpet-character-context` sidecar 的 format / version（ADR 0008 边界不变，只同步示例与映射说明文字）。

## 风险与回滚

- 若本任务在裁决前被放弃：仓库当前无任何相关改动，无需回滚。
- 若实施后被判定丢失了必要能力：该字段在历史包、历史备份与 Git 历史中仍可查到（sanitize 只丢弃不再写回）；恢复字段等于回退本任务提交，三套内容本为空，不涉及内容重建。
- 旧包 / 旧备份仍携带 `catchphrases` 时会被静默丢弃——与既有字段清理一致，需在实施记录中说明。

## 验收标准

- [x] `catchphrases` 从 schema、sanitize、默认判定、prompt 组装、编辑面、只读视图、导入审阅与复制人设文本中移除。
- [x] 保存路径不再重建该字段；已存有该字段的旧数据在任意一次保存后自然消失（`traits-panel.test.ts` 用带旧字段的 seed 断言保存后 `speechStyle` 不再有该键）。
- [x] 属性页为 5 块 / 7 个输入，语气提示包含口头禅引导，示例台词折叠区不受影响。
- [x] 长文本、`coreTraits` 上限校验与 IME 提交行为不变。
- [x] `npm test`（除本机未跟踪的 `zz-scratch-*` 临时复现草稿外全绿）、`npm run build`、`npm run docs:check`、`git diff --check` 通过。
- [x] 文档回填：架构文档、默认模板边界、产品说明、hatch 作者指南与 sidecar 示例；`docs/material` 中的历史报告不回填，标注为历史证据。
- [x] 属性页在 1100×760 / 820×620 / 560×420 完成视觉与溢出核对（见「视觉核对」）。

## 实施记录（2026-10-24）

- 代码：`pet-ai-persona.ts` 删除 schema 字段、sanitize、`stripEmptyPersonaOptionals` 与默认判定中的比较行，prompt 去掉 `Catchphrases:` 行，能力提示里 `character facts and catchphrases` 改为 `example lines`；`console/persona.ts` 删除草稿字段、读写、校验、复制文本、只读行与编辑输入框，语气新增 hint「口头禅也可以写在这里，例如「交给我吧」。」；`console/traits-panel.ts` 删除查询、挂载校验、只读映射、`editableControls` / `fieldInputs` 映射、草稿读取与回滚中的该字段；`console/suite-panel.ts` 的导入审阅删除口癖展示并把它从 `personaVoiceLength` 移除。
- 测试：`pet-ai-persona.test.ts` 把 catchphrases 并入既有「已退役字段」用例（断言 sanitize 后 `speechStyle` 不再有该键），其余用例的输入/期望同步；`traits-panel.test.ts` 用带旧 `catchphrases` 的 seed 验证保存后被剥离、编辑面无该输入；`preferences-projection.test.ts`、`pet-preferences.test.ts` 同步。
- 未做数据迁移：三套桌宠该字段为空；旧包、旧备份与历史 canonical 中残留的值在任意一次 sanitize 后消失，与 ZP-2026-0138 删 `species` / `role` 同机制。默认模板版本不需要推进：默认人格内容（v3）本来就不含该字段，本次只是 schema 与编辑面收口。
- 样式：`console-traits.css` 为语气字段开 hint 例外（`.pet-console-traits-form .pet-console-traits-field--tone .pet-console-field__hint { display: block; }`）——属性页表单原本隐藏所有字段级提示，新引导必须例外可见；其余字段的隐藏规则不变。
- 文档：`ai-pet-persona.done.md`（数据归属、退役字段段、默认编辑面、默认人格判据、schema 形状、上下文预算、Invariants、代码落点）、`default-suite-template-and-working-copy.done.md`（v3 差异）、`AI桌宠个性产品说明.md`（需求清单、声音样本段、编辑面段）、`character-context.md`（保存路径说明、作者判据两条、映射规则新增一条、sidecar 示例）、`pet-preferences-types.ts` 的 v3 注释。

## 视觉核对（2026-10-24）

本机 `npm run dev`（Vite，`http://127.0.0.1:1420/?view=console&section=traits`），ego 浏览器，DPR 1，只读态与编辑态各查一遍：

| 视口 | 横向溢出（doc / main） | 语气字段高 | 语气 hint 尺寸 | 口癖入口 | 观察 |
| --- | --- | --- | --- | --- | --- |
| 1100×760 | 0 / 0 | 87px | 147×38（2 行） | 无 | 说话方式块只剩语气 + 示例台词折叠行；无示例台词时显示「无 · 作者产出，只读」 |
| 820×620 | 0 / 0 | 87px | 135×38（2 行） | 无 | label 列 135px，hint 折两行仍与 textarea 对齐，无重叠 |
| 560×420 | 0 / 0 | 146px | 490×19（1 行） | 无 | label 与 textarea 堆叠，hint 通栏单行，无截断；页面滚动高 1234 / 可视 376 |

发现并修正：属性页表单原本由 `console-traits.css` 的 `.pet-console-traits-form .pet-console-field__hint { display: none; }` 隐藏全部字段级提示，新增引导同样不可见；给语气字段开 `display: block` 例外后三档均可见，其它字段的隐藏行为不变。

浏览器 localStorage 仍是 0138 之前的旧数据（`coreTraits` 带「与用户关系／说话风格／口癖」前缀），页面里出现的「口癖」字样来自该历史文本，不是本次改动残留；DOM 断言确认编辑面无 `[data-traits-setting="catchphrases"]`、只读面无对应值行。截图留在 `/tmp/zpet-traits-*.png`（本地临时文件，不入 Git，可凭上述 URL 与视口复现）。

## 证据

- 2026-10-24 只读核对本机 canonical（字段存在性与长度，未复制私人正文）：revision 21 / watermark 21，3 套套组 `catchphrases` 全部缺失，`exampleLines` 4 / 6 / 6 条，`tone` 25 / 64 / 83 字。
- 全仓库检索 `catchphrases` / `口癖`（大小写不敏感）：代码引用集中在 `src/ai/pet-ai-persona.ts`、`src/console/persona.ts`、`src/console/traits-panel.ts`、`src/console/suite-panel.ts` 与 4 个测试文件；`src-tauri/` 仅 bundled skill 文档提及。
- 因三套内容为空，`createPetAiPersonaSystemPrompt` 的 `Catchphrases` 行当前不进入任何请求。
- 2026-10-24 回归：`npx vitest run` 覆盖 persona / traits-panel / preferences-projection / suite-panel / pet-preferences 五个文件 140 用例全通过；全量 `npm test` 4879 通过 / 1 既有跳过，唯一失败是本机并发写入的未跟踪 `zz-scratch-*.test.ts` 临时草稿（把本次改动 stash 后复跑同样失败，确认与本任务无关）。`npm run build`、`npm run docs:check`、`git diff --check` 通过。

## 长期结论回填（实施后）

- [ai-pet-persona.done.md](../../architecture/ai/ai-pet-persona.done.md)：数据归属、默认编辑面字段范围、schema 形状与代码落点。
- [default-suite-template-and-working-copy.done.md](../../architecture/state/default-suite-template-and-working-copy.done.md)：模板内容代次描述。
- [AI桌宠个性产品说明.md](../../product/AI桌宠个性产品说明.md)：说话方式一节的字段清单。
- [character-context.md](../../../src-tauri/resources/skills/zpet-character-production/references/character-context.md)：作者判据、映射规则与 sidecar 示例中的字段名。
- KB/decisions：本次是 persona 子域内的字段取舍，结论已回填上述 architecture / product 正文；按 [KB/decisions 口径](../../KB/decisions/README.md)「只有跨越单个子域、需要全局可检索的决策进入本目录」，不新增全局 ADR。

## 收尾记录（2026-10-24）

- 维护者在本机应用内确认效果，任务从 `verifying` 移入 `done`。
- 交付提交：`5356e0a9` `refactor(persona): 删除独立的 speechStyle.catchphrases 字段 (ZP-2026-0143)`（16 个文件，+184 / −81），已推送到 `origin/dev`。
- 收尾前复跑门禁：`npm test` 366 文件 / 4879 通过 / 1 跳过；`npm run build`、`npm run docs:check` 通过。
- 引用同步：三处长期文档链接指向本任务新路径；`npm run docs:index` 重新生成看板。
+++