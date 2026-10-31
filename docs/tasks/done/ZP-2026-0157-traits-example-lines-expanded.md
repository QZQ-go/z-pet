ID: ZP-2026-0157
Kind: feature
Priority: P2
Title: 属性页示例台词去掉折叠、改为常驻字段行
Owner: qzq
Created: 2026-10-31
Updated: 2026-10-31
Scope: console-traits, persona, ui
Source: 2026-10-31 维护者看属性页截图后提出「折叠可以去掉了，全面铺开比较好」
Depends-On: -
Related: docs/tasks/verifying/ZP-2026-0147-example-lines-row-editor.md, docs/tasks/done/ZP-2026-0145-persona-example-lines-editable.md, docs/tasks/verifying/ZP-2026-0149-guided-persona-context-simplification.md, docs/draft/traits-example-lines-row-editor.md

# 属性页示例台词去掉折叠、改为常驻字段行

## 当前交接摘要

2026-10-31 实施完成并收尾为 done：`说话方式` 块里的示例台词不再是 `<details>` 折叠区，而是与语气同形的字段行——左侧「示例台词」标签，右侧常驻显示的逐条列表，点击某条仍进入该条行内编辑。折叠摘要上的「N 条 · 可编辑」随折叠一并删除（列表本身已经表达条数），字段行改由 `role="group"` + `aria-labelledby` 承担可访问名称。同日按维护者反馈又去掉读态行首短横 marker，并把台词文字色改成与其它字段读值相同的 muted token（原先的加重来自它当时是折叠块内的注脚）。逐条编辑、排序、上限与保存路径未变。维护者看过两轮实机效果，第二轮反馈「现在没问题了」，据此按已有测试、构建与三档视口证据收尾；长期结论已回填控制台设计、个性产品说明与 persona 架构文档。

## 目标

示例台词是属性页上唯一需要先展开一次才能看见的字段。它的折叠只来自 0145 的视口高度取舍，不是数据形态要求；读态本身就是可点击的行列表，再包一层折叠会让它读起来比同级字段次要，也多一次展开动作。本任务把它放平成普通字段行。

## 决定

- 保留 0145 之后的逐条行内编辑、条数与单条上限、`N / 6` 计数、粘贴拆行、串行提交，不改草稿形状与保存路径。
- 不保留折叠摘要：`pet-ui-disclosure` 结构、`data-traits-examples-disclosure`、`data-traits-example-lines-meta` 与「N 条 · 可编辑」一起删除。
- 读态不再画行首短横 marker（0146 时期的自绘标点），文字色从正常文字色改为与其它读值相同的 `--pet-ui-text-muted`：0147 把它当块内注脚才需要加重，平铺成字段行后它是同级读值，必须与上面的字段一致。
- 空态沿用「还没有示例台词。」+「添加示例台词」；编辑态的 hint（整句示范、最多 6 条、可以都不填）位置不变。
- 不为这次改动引入"记住展开状态"或按内容决定默认展开度：一直是展开的。

## 实施范围

- `src/console/persona.ts`：`renderTraitsExampleLinesDisclosure` 换成 `renderTraitsExampleLinesRow`，输出标准字段行（`pet-console-field--inline` + `data-traits-field-row="exampleLines"`），标签列为 `PET_CONSOLE_UI_CLASSES.fieldTitle`，新增 `PET_TRAITS_EXAMPLE_TITLE_ID`；读态行去掉 `__marker` 节点。
- `src/console/traits-panel.ts`：挂载校验、字段态同步与 focusout 归属判断改挂字段行；删除折叠打开逻辑、meta 文案同步与「点折叠摘要不结束编辑」的拦截；`syncTraitsExampleLines` 只重渲染读态列表。
- `src/styles/console-traits.css`：删除 disclosure 几何（`--pet-ui-disclosure-*`、`__title`、`__meta`、`__body`）与 `__marker`，读态列表与编辑器直接作为字段行的值列；行按钮改为单列、muted 文字色。
- 测试：`traits-panel.test.ts` 的示例台词用例改为断言"没有折叠入口、读态直接可见"；`styles-console.test.ts` 改为断言 traits 域不再引用 disclosure 几何。

## 验收标准

- [x] 属性页 `说话方式` 块里不再有 `<details>` / summary 与箭头，示例台词列表常驻可见。
- [x] 「N 条 · 可编辑」不再出现；条数由可见列表与编辑态 `N / 6` 表达。
- [x] 读态不画行首短横，文字色与其它字段读值一致（同一主题 token，计算值相同）。
- [x] 点击任一台词仍进入该条行内编辑，焦点落在被点击的那一行；Escape 放弃草稿后回到读态。
- [x] 空套组显示「还没有示例台词。」与「添加示例台词」，不出现空折叠区。
- [x] `npm test`、`npm run build`、`npm run docs:check` 通过。
- [x] 1100×760 / 820×620 / 560×420 三档读态与 1100 编辑态无横向溢出，列表与语气读值左边缘对齐。
- [x] 维护者实机确认观感（当天两轮反馈：先要求去 marker、统一字色，改完确认「现在没问题了」）。

## 视觉与行为核对（2026-10-31）

ego-browser（Chromium，DPR 1），入口 `http://127.0.0.1:1420/?view=console&section=traits`，本机既有 1420 dev server。为看真实内容，通过属性页自己的「添加示例台词」与多行粘贴写入 4 条示例（与维护者截图同一组文案），核对结束后在编辑态逐行清空，读回 `speechStyle.exampleLines` 为 `null`、`tone` 仍为空串，dev sandbox 内容回到核对前状态（revision 会推进，dev 浏览器本地数据不参与发行）。

- 读态：`1100×760` 字段行 798×145、列表 611×124；`820×620` 行 738×145、列表 563；`560×420` 行 518×174（标签列折到上方，列表整宽 490）。三档 `documentElement` 与 `.pet-console-main` 的 `scrollWidth` 等于 `clientWidth`。
- 对齐：列表文字与「性格」读值左边缘相差 1px（1100 为 435 对 434，820 为 203 对 202，560 为 36 对 35），差值来自行按钮的 1px 透明边框，即示例台词已成为同级字段行而非缩进的子块。
- 颜色：列表文字 `rgba(36, 36, 33, 0.66)` 与其它读值计算值完全相同，三档一致；行首 marker 节点数为 0。
- 编辑态（1100）：点第二条进入编辑，4 个行输入 579×32、`添加一条` 可用、计数 `4 / 6`，hint 完整；Escape 后 `data-traits-editing="false"`、编辑器隐藏、列表恢复。
- 截图只留本机 `/tmp/zp-0157-*.png`，不入 Git。

## 证据

- 定向测试：`npx vitest run src/console/traits-panel.test.ts src/styles-console.test.ts src/console/persona.test.ts` 46 项通过。
- 全量：`npm test` 379 文件 / 5309 通过 / 1 既有跳过（共 5310 条）；`npm run build`（含 `tsc`）与 `npm run docs:check` 通过。
- 未改 persona schema、`sanitizePetAiPersona` 上限、prompt 注入形态与 `.zpet` 导入信任门禁。

## 回滚

只改前端展示与 DOM 契约，不动存储格式与 schema，`git revert` 即可；不需要数据迁移。回滚后示例台词重新回到折叠区，用户已写的内容不受影响。
