ID: ZP-2026-0146
Kind: feature
Priority: P1
Title: 桌宠属性字段级就地编辑与自动保存反馈
Owner: qzq
Created: 2026-10-24
Updated: 2026-10-24
Scope: console-traits, persona, ui
Source: 2026-10-24 维护者评审：右上角整页编辑入口反直觉，确认改为字段级就地编辑
Depends-On: -
Related: docs/tasks/doing/ZP-2026-0138-persona-editor-field-alignment.md, docs/tasks/done/ZP-2026-0140-traits-preview-retirement-divider-to-advanced.md, docs/tasks/verifying/ZP-2026-0145-persona-example-lines-editable.md

# 桌宠属性字段级就地编辑与自动保存反馈

## 当前交接摘要

2026-10-24 维护者确认按“点击哪个字段就编辑哪个字段、保留自动保存、移除整页编辑 / 完成开关”推进。保留当前分组与阅读密度，不改做逐字段弹窗或常驻大表单；本任务只改控制台交互、样式、测试与文档，不改 persona schema、导入导出或本机角色数据。

2026-10-24 实现完成并补齐验收：字段级就地编辑、页头保存状态、失败 / 非法草稿保护、键盘与焦点契约已落地；`npm test`、`npm run build`、`npm run docs:check`、`git diff --check` 与三档视口读写态核对全部通过（明细见「实施记录」「视觉核对」「证据与回执」）。2026-10-24 维护者确认属性页新交互与观感无问题，任务收尾。

## 目标

把属性页从整套读态 / 编辑态切换改为字段级就地编辑，让操作入口贴近实际修改对象，并使自动保存、校验失败、存储失败和焦点恢复都有明确一致的反馈。

## 已确认的交互契约

- 默认保持当前分组与读态行；读值区域可点击，hover / focus 提供轻量编辑提示，空值显示可执行的“添加…”文案。
- 点击后只展开当前字段的 input / textarea，其他字段保持读态；进入焦点落在被点击字段，不再固定聚焦名称。
- 名称使用单行输入；多行文本保留换行、字段级校验与共享 quiet textarea 外观，并有上限地随内容增高。
- 头像独立提供现有裁剪 / 清除入口；示例台词保留默认收起的 disclosure，展开后从列表或空态就地编辑，不新增 dialog。
- 移除页头“编辑 / 完成”，保留轻量“保存中… / 已保存 / 保存失败”状态；沿用现有逐键自动保存与 IME 保护。
- 非法或保存失败的草稿不被字段切换、失焦或页面导航静默丢弃。Escape 只放弃尚未保存的当前字段草稿，不回滚已成功保存的内容。
- 名称 Enter 结束编辑；多行 Enter 换行，Cmd/Ctrl+Enter 结束；Tab 保持自然焦点顺序，结束编辑后焦点回到对应读值入口。

## 实施范围

- `src/console/persona.ts`：合并读值与编辑器到同一属性行，页头改为保存状态。
- `src/console/traits-panel.ts`：active-field 控制、自动保存状态、最新提交门禁、失败草稿保留、键盘与焦点行为。
- `src/styles/console-traits.css`、必要的 `src/styles/responsive.css`：行内读写几何、编辑提示、状态与窄窗口布局。
- 既有 `traits-panel` / `app` / `styles-console` 测试，以及设计和 persona 架构文档。

## 验收标准

- [x] 页头不再出现全局“编辑 / 完成”；默认只显示读值，点击任一字段只展开该字段，其他分组和字段保持读态。
- [x] 名称、长文本和示例台词均可就地编辑并自动保存；重挂载后读取已保存值，未编辑字段逐字保留。
- [x] 非法输入保留编辑位置和就地错误，不因切换而静默回滚；存储失败保留草稿，恢复后可重试成功（存储失败分支由 `traits-panel.test.ts` 的 “keeps a draft after a storage failure and retries saving on later input” 覆盖，本机隔离页面无法注入存储故障）。
- [x] 名称 / 多行键盘行为、Escape、焦点回归和示例台词 disclosure 符合上述契约。
- [x] 头像裁剪 / 清除、read clamp、字段解析和 persona 保存链路既有回归通过。
- [x] 定向测试、完整 `npm test`、`npm run build`、`npm run docs:check`、`git diff --check` 通过。
- [x] 隔离真实页面在 1100×760 / 820×620 / 560×420 完成读写态、错误、长文本、焦点与溢出核对，记录 URL、DPR 和指标。

## 非目标与回滚

- 不引入 Markdown / 双栏编辑器、逐字段弹窗、新 persona 字段或新上限。
- 不改 prompt 注入、`.zpet` 信任策略、真实模型行为或 canonical 数据。
- 视觉验收使用隔离 fixture，截图不提交 Git。
- 本任务无数据迁移；代码回滚即可恢复旧交互。验证未全部通过时不进入 done。

## 实施记录（2026-10-24）

- `src/console/persona.ts`：读态与编辑器合并进同一属性行（`renderTraitsFieldRow` + `renderTraitsReadButton`）。读值本身是按钮，带 `data-traits-edit-field` / `data-traits-field-read` / `aria-controls` / `aria-expanded` / `title`，空值改用 `--empty` 强调色显示“添加…”文案；行尾 “编辑” hint 常驻 DOM、默认不可见。页头导出从 `renderPetTraitsHeaderActions`（编辑 / 完成）改为 `renderPetTraitsHeaderStatus`，只保留 `role="status"` 的 `[data-traits-save-status]` 槽。示例台词折叠区保留 disclosure，读态列出逐条台词 + “编辑 / 添加示例台词”入口，编辑态是同一位置的多行 textarea + 就地错误 + hint。
- `src/console/traits-panel.ts`：新增 `activeField` / `pendingField` 单字段状态机（`requestEditField` / `finishActiveField` / `discardActiveDraft`），`syncActiveField` 只切换当前行的读值可见性、编辑器可见性与 input `disabled`，并同步 `aria-expanded`。自动保存沿用逐键提交，`commitTraitsDraft` 以自增 `traitsSaveSequence` 只接受最新一次结果，避免陈旧响应覆盖新草稿；失败置 `hasSaveFailure` 并保留输入内容。`canLeaveActiveField()` 在字段切换、`focusout` 与页面导航三处统一拦截非法 / 未保存草稿并给出 toast，导航拦截使用 capture 阶段监听 `[data-console-nav]` / `[data-console-current-suite]`。键盘：名称 Enter 与多行 Cmd/Ctrl+Enter 结束编辑，Escape 只放弃未保存草稿，结束时焦点回到对应读值按钮；IME 组合期不写盘。textarea 高度随内容增长并封顶 240px，读值 clamp 仍由 `ResizeObserver` 维护。
- `src/console/app-rendering.ts`：属性页页头统一改用 `renderPetTraitsHeaderStatus`。
- `src/styles/console-traits.css`：新增读值入口（`.pet-console-traits-field__read` 的 hover / `:focus-visible` 提示与 `.pet-console-traits-field__edit-hint` 透明度）、字段编辑器容器、`[hidden]` 直通、空值强调色、`.pet-console-traits-save-status[data-state]` 四态配色、示例台词 body / read / editor 几何，以及 780px 断点下的单列堆叠。整页编辑态的选择器（`[data-traits-mode]`、`.pet-console-traits-actions__controls`、`.pet-console-traits-avatar-value`）已删除；本任务未改动 `responsive.css`（断点落在属性页自身样式表）。
- 测试：`traits-panel.test.ts` 重写为 11 项用例，覆盖就地编辑与自动保存、非法草稿跨字段 / 跨 section 保留至 Escape、示例台词就地编辑与超限拒绝、名称与多行键盘完成、焦点回归读值按钮、存储失败保留草稿并重试、read clamp 与头像链路；`app.test.ts`、`styles-console.test.ts` 同步更新页头与样式契约。
- 未改 persona schema、sanitize 上限、prompt 注入形态、`.zpet` 导入信任门禁与 canonical 角色数据。

## 视觉核对（2026-10-24）

本机 `npm run dev`（Vite，`http://127.0.0.1:1420/?view=console-smoke&section=traits`，隔离内存 store，刷新即重置），ego 浏览器，DPR 1。

读态三档（默认无编辑、无草稿）：

| 视口 | 横向溢出 doc / panel | 页头 | 字段行高（名称 / 简介 / 性格 / 关系 / 语气 / 示例 / 记忆） | 观察 |
| --- | --- | --- | --- | --- |
| 1100×760 | 0 / 0 | 仅「桌宠属性」标题，按钮数 0，保存状态槽为空 | 57 / 80 / 118 / 57 / 56 / 59 / 99 | 双列（label 左、读值右），read clamp 生效（3 / 5 / 1 / 1 / 4 行）；空值字段显示“添加记忆 / 偏好” |
| 820×620 | 0 / 0 | 同上 | 同上（panel 740 宽） | 双列保持不变 |
| 560×420 | 0 / 0 | 同上 | 69 / 80 / 127 / 69 / 68 / 59 / 99 | 单列堆叠，main 滚动 983 / 376，字段与折叠行均可滚动到达 |

交互走查（1100×760，另在 560×420 复核编辑态）：

- 点击名称读值：`data-traits-active-field` 变为 `name`，只有该行 `data-traits-editing="true"`（读值 `hidden`、编辑器显示），焦点落在名称输入（320×34），其余 6 个字段保持读值。
- 自动保存反馈：状态槽依次 `idle`（空）→ `saving:保存中…` → `saved:已保存`，页头状态块 37×32，不挤动标题。
- 键盘：名称 Enter 结束编辑、焦点回到「编辑名称」读值按钮且读值同步；多行 Enter 换行（值出现新行且仍在编辑）、Cmd+Enter 结束编辑并回归焦点。
- hover 提示：初始「编辑」hint `opacity 0`；悬停名称后该字段 `opacity 1`，未悬停字段仍为 0。
- 长文本：性格填 720 字时 textarea 高度封顶 240px（scrollHeight 367 / clientHeight 238，转为内部滚动），read clamp 与分组不被挤出首屏。
- 非法草稿：性格填 7 条时就地报「性格最多 6 条，当前 7 条。」，状态 `invalid:有未保存修改`，读值未被污染；此时点击其它字段读值被拒绝（焦点回到当前字段）、点击侧栏导航被拒绝（section 仍为 traits），均弹出「修改尚未保存 / 请先修正当前字段，或按 Escape 放弃未保存修改。」；560×420 下展开紧凑导航后同样被拦截。
- Escape：非法状态下放弃草稿，读值恢复为已持久化内容、错误清除、状态回 idle；已成功保存后再按 Escape 只结束编辑，不回滚已保存内容。
- 示例台词：summary 展开后读态列出 4 条、meta「4 条 · 可编辑」；点击「编辑示例台词」就地展开 textarea（770×135）且折叠区保持打开；保存 2 条后 meta 变「2 条 · 可编辑」；填 8 条被拒绝并就地报错，Escape 回滚为已保存的 2 条。
- 重挂载：traits → suite → traits 往返后，已保存的 2 条示例台词与 720 字性格读回，未编辑字段（名称 / 简介 / 关系 / 语气）逐字保留，折叠区恢复默认收起。
- 头像：`编辑头像` 打开共享裁剪窗口、Escape 可关闭；`清除头像` 后预览转空态占位，两个按钮在 560×420 仍完整可见。
- 560×420 错误态：语气填 150 字时就地报「语气最多 120 字，当前 150 字。」，textarea 与错误文案横向溢出均为 0。

真实入口只读复核：`http://127.0.0.1:1420/?view=console&section=traits`（本机真实套组「猫娘小Z」，只读、未写入任何字段）在 1100×760 下字段行几何与隔离页完全一致（798 宽，行高 57 / 80 / 118 / 57 / 56 / 59 / 99），页头同样只有标题与空状态槽，hover 读值 hint `opacity 1`、`cursor: text`。

截图留在 `/tmp/zpet-0146-shots/`（本机临时文件，不入 Git，可凭上述 URL 与视口复现）。观感层面的待议项（例如空值行“添加记忆 / 偏好”与 label 同字重复）属于维护者裁决范畴，本记录只证明契约行为、指标与无溢出。

## 证据与回执

- 全量 `npm test`：368 文件 / 4920 通过 / 1 跳过（4921 条），0 失败。
- `npm run build`（含 `tsc`）、`npm run docs:check`、`git diff --check` 通过。
- 定向回归：`src/console/traits-panel.test.ts`（11 用例）、`src/console/app.test.ts`、`src/styles-console.test.ts` 覆盖本次交互与样式契约，含“存储失败保留草稿并在后续输入重试保存”与“非法草稿跨字段 / 跨 section 保留至 Escape”。
- 浏览器证据：入口 URL、视口、DPR、DOM 几何与交互观察见上节；本机临时截图不提交 Git，三档结论以正文记录为准。
- 收尾：2026-10-24 维护者在核对三档视口截图与上述走查记录后确认属性页新交互与观感无问题，任务收尾进 done。
