ID: ZP-2026-0147
Kind: feature
Priority: P1
Title: 示例台词逐条行内编辑与提交串行化
Owner: qzq
Created: 2026-10-24
Updated: 2026-11-02
Scope: console-traits, persona, ui
Source: 2026-10-24 维护者确认草案 [示例台词逐条行内编辑方案](../../draft/traits-example-lines-row-editor.md) 的方向与全部开放问题建议后要求实现并提交
Depends-On: -
Related: docs/draft/traits-example-lines-row-editor.md, docs/tasks/done/ZP-2026-0145-persona-example-lines-editable.md, docs/tasks/done/ZP-2026-0146-traits-inline-editing.md

# 示例台词逐条行内编辑与提交串行化

## 当前交接摘要

2026-10-24 实现完成，进入 verifying：示例台词从「一个承载全部台词的 textarea」改为逐条行列表——读态一行一条、点击进入该条，编辑态一条一个单行输入并带行尾删除、底部添加与 `N / 6` 计数。草稿形状（一行一句的 string）、解析上限、持久化与 prompt 注入未变。实现中同时修复了属性页逐键提交在并发下丢失最后一笔落盘的既有缺陷（改为上一笔完成后才发起下一笔）。测试、构建、文档回填与三档视口核对已完成。

2026-11-02 维护者实机确认视觉观感与交互语气通过：读态行扫读、`N / 6` 计数与添加入口、Enter / 空行 Backspace / ArrowUp / ArrowDown / Cmd+Enter 手感、带序号的超长报错措辞、粘贴多行拆分均无异议。确认时页面已是 [ZP-2026-0157](../done/ZP-2026-0157-traits-example-lines-expanded.md) 之后的常驻展开形态，故「折叠区自动展开」一条只对 2026-10-24 基线成立，不影响收尾。任务据此进入 `done/`。

2026-10-31 更新：本文外层折叠区（`<details>` 自动展开、摘要「N 条 · 可编辑」）已由 [ZP-2026-0157](../done/ZP-2026-0157-traits-example-lines-expanded.md) 删除，示例台词改为常驻展开的字段行。行内编辑契约、上限、串行提交与焦点规则不变，本文「折叠区自动展开」一条只对当时基线成立。

## 目标

把示例台词当成一组离散数据呈现：一条台词就是一个可单独操作的对象，读态能按行扫读，编辑态能单条新增 / 删除 / 定位，不再靠数换行在整块文本里找位置。

## 交互契约（2026-10-24 维护者确认的裁决）

- 读态一行一条，行本身是编辑入口；不做读态删除与排序。
- 编辑态一行一个单行输入，值内不含换行；行尾删除按钮，底部「添加一条」与 `N / 6` 计数。
- Enter 在当前行下方新建空行并聚焦；空行 Backspace 删除该行并把焦点移回上一行。非空行行首 Backspace 不与上一行合并。
- ArrowUp / ArrowDown 在行间移动；Escape 沿用既有「放弃当前字段未保存草稿」语义；Cmd/Ctrl+Enter 结束编辑；结束时焦点回到最后编辑的那一条读态行。
- 行数上限即条数上限：达 6 行时「添加一条」禁用、Enter 只提示不新建，不产生第 7 行。
- 单条上限沿用校验报错（不用 `maxlength` 静默截断），错误文案指出是第几条。
- 粘贴多行文本按行拆成多条，超出剩余容量的部分不写入并给出上限提示。

## 实施范围

- `src/console/persona.ts`：折叠区读态改为逐行按钮列表；编辑面改为行输入列表 + 行尾删除 + 底部添加 / 计数；新增 `renderTraitsExampleLineRow`；单条超长校验文案带序号。
- `src/console/traits-panel.ts`：exampleLines 作为「一个字段多个输入」的特例接入字段编辑态、焦点恢复与草稿读写；行容器上的 input / composition / paste / keydown / focusout / click 委托；行增删只做节点级操作（整组重渲染会移除聚焦输入并被误判为离开字段）；逐键提交串行化。
- `src/styles/console-traits.css`：读态行按钮与自绘 marker、编辑态行几何、删除按钮 hover / focus 显形、底部计数。
- 测试：`traits-panel.test.ts`（行列表 helper 与三个专用用例）、`persona.test.ts`（序号错误文案）、`styles-console.test.ts`（样式规则断言）。

## 验收标准

- [x] 读态一行一条，点击任意一行进入编辑并把焦点落在该行；折叠区自动展开。
- [x] 行输入逐条自动保存，`speechStyle.exampleLines` 等于非空行按序拼接的结果；空行不成为数据。
- [x] Enter 新建、空行 Backspace 删行、行尾删除、添加按钮、`N / 6` 计数与 ArrowUp / ArrowDown 行为符合契约。
- [x] 达 6 行时添加与 Enter 都被阻断并提示；单条超长时就地报错并指出第几条，不写盘；Escape 回滚到已保存内容并退出编辑。
- [x] 粘贴多行文本按行拆分；单行内不会出现换行符。
- [x] 删除一行后编辑态保持、焦点回到上一行（不因移除聚焦元素而结束编辑）。
- [x] 连续快速输入时最后一笔草稿必定落盘（提交串行化）。
- [x] 只改名称时示例台词逐条保留；草稿形状、校验上限、`.zpet` 导入导出与 prompt 注入形态未变。
- [x] 定向测试、完整 `npm test`、`npm run build`、`npm run docs:check` 通过。
- [x] 隔离真实页面在 1100×760 / 820×620 / 560×420 完成读态、编辑态、错误态与焦点核对，记录 URL、DPR 与指标。
- [x] 维护者实机确认视觉观感与交互语气（2026-11-02，常驻展开形态）。

## 非目标与回滚

- 不改 persona schema、`parseExampleLines` 切分规则、上限、持久化格式与 `Example lines: …` 注入形态。
- 不做逐条排序 / 拖拽、读态删除、作者原值快照或恢复入口。
- 不为超长行追加 `aria-invalid`：错误文案已指出是第几条，避免为此扩展字段校验契约（草案中列为建议项，实现时按此取舍）。
- 回滚为代码级：`git revert` 即可；无数据迁移，行列表与 textarea 承载同一份「一行一句」草稿。

## 视觉与行为核对（2026-10-24）

本机 Vite（`npx vite --port 1433 --strictPort`）+ ego 浏览器，隔离内存 fixture `http://127.0.0.1:1433/?view=console-smoke&section=traits`，DPR 1：

| 视口 | 读态横向溢出 doc / main | 读态行按钮 | 编辑态行输入 | 编辑态横向溢出 | 观察 |
| --- | --- | --- | --- | --- | --- |
| 1100×760 | 0 / 0 | 770×30 | 738×32 | 0 | marker 12×1，正文色 `rgb(36,36,33)`，删除按钮 26×26，添加按钮 71×30 |
| 820×620 | 0 / 0 | 693×30 | 未单列 | 0 | 行按钮整宽、无截断 |
| 560×420 | 0 / 0 | 490×30 | 458×32 | 0 | 行与输入整宽堆叠，计数与 hint 完整显示 |

行为核对（隔离 fixture，页面内操作不改本机数据）：点击第 1 行进入编辑并聚焦该行；Enter 在其下方新建空行（4→5 行，计数 `5 / 6`）；空行 Backspace 删行并把焦点移回上一行（5→4）；行尾删除按钮删除该行且编辑态保持（4→3）；填满 6 行后「添加一条」禁用、计数 `6 / 6`、Enter 只提示不新建；粘贴 `甲句。\n乙句。\n丙句。` 拆成 3 行（4→6 行），读态 meta 同步 `6 条 · 可编辑`、保存状态 `已保存`；单条 601 字时就地报「第 1 条示例台词最多 600 字，当前 601 字。」、状态 `有未保存修改`、不写盘，Escape 后回滚到已保存的 4 条并退出编辑。截图留在 `/tmp/zpet-0146-qa/`（本地临时文件，不入 Git）。

提交串行化证据：修复前在同一 tick 连发 6 次输入会让最后一笔提交以 `conflict` 收场、落盘停在第 5 条；串行化后同一序列只发起 2 次提交（首笔 + 输入结束时的最新草稿），落盘为完整 6 条（调试会话实测，日志未留存）。

## 证据与回执

- 定向：`npx vitest run src/console/persona.test.ts src/console/traits-panel.test.ts src/styles-console.test.ts` 46 通过。
- 全量：`npm test` 368 文件 / 4922 通过 / 1 跳过。
- `npm run build`（含 `tsc`）与 `npm run docs:check` 通过。
- 新增用例：行列表自动保存与清空、Enter 新建 / 空行 Backspace / 行尾删除与焦点、列表上限与超长序号错误、粘贴多行拆分；`persona.test.ts` 覆盖「第 N 条」错误文案。

## 长期结论回填

- [control-console-ui-design.md](../../design/control-console-ui-design.md) `桌宠属性` 段落：示例台词改为逐条行内编辑的形态描述。
- [ai-pet-persona.done.md](../../architecture/ai/ai-pet-persona.done.md)：默认编辑面把示例台词记为唯一的多输入字段，并记录行列表交互与提交串行化。
- [ZP-2026-0145](../done/ZP-2026-0145-persona-example-lines-editable.md)：注明其「编辑态 textarea」只对当时基线成立。
- [草案](../../draft/traits-example-lines-row-editor.md)：标注已提升为本任务。
