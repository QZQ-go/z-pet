# 示例台词逐条行内编辑方案（草案）

状态：2026-10-24 维护者确认方向为「逐条行内编辑列表」（repeatable list）与本文全部开放问题建议，并要求先评审方案再动代码；同日评审通过，方案已实现并提交，长期归属见 [ZP-2026-0147](../tasks/verifying/ZP-2026-0147-example-lines-row-editor.md)。本文保留当时的方案与取舍脉络，实施结果以任务、代码与长期文档为准。本文「折叠区仍默认收起」一条已于 2026-10-31 由 [ZP-2026-0157](../tasks/done/ZP-2026-0157-traits-example-lines-expanded.md) 取消，示例台词现在是常驻展开的字段行。

## 问题

控制台 `桌宠属性` 的「示例台词」折叠区当前形态（[persona.ts:436-478](../../src/console/persona.ts#L436-L478)、[console-traits.css:410-489](../../src/styles/console-traits.css#L410-L489)）：

- 读态是浏览器默认 `<ul>` 圆点加 12px muted 文本，行尾一个「编辑示例台词」幽灵按钮；整块读起来像注脚，看不出「这是一组可以逐条改的数据」。
- 编辑态是**一个承载全部台词的 textarea**（`data-traits-setting="exampleLines"`，`rows="6"`），草稿形状是「一行一句」的 string（[persona.ts:25-26](../../src/console/persona.ts#L25-L26)）。
- 与 `ZP-2026-0146` 已确认的「点击哪个字段就编辑哪个字段」不一致：其它字段点击读值即就地编辑，只有示例台词要先点按钮再铺开整块文本。
- 编辑颗粒度是整块：改中间一条要在多行文本里按换行定位，插入 / 删除 / 重排都靠手工编辑换行，没有独立对象。
- 条数与长度预算（最多 6 条、每条 600 字）只在超限时以错误形式出现，编辑过程中看不到余量。

## 目标形态

读态与编辑态都以「一行一条」的行列表呈现，一条台词就是一个可以单独操作的对象。

### 读态

- 每条一行，行本身是编辑入口（`button`），点击或键盘激活该行只进入这一条的编辑面。
- 行结构为「弱 marker + 台词正文」：marker 自绘（细短横或序号，等宽字体、muted），正文使用正常文字色，不再整体压成 muted 小字。
- hover / focus-visible 给整行弱底与轻边界，表示可点击；不做常驻的操作图标堆。
- 没有台词时显示空态「还没有示例台词。」，行位置放「添加示例台词」入口（与既有空态文案方向一致）。
- 折叠区仍默认收起，summary 的 meta 保持「N 条 · 可编辑」。

### 编辑态

- 折叠区 body 切换为行输入列表：一条一个单行输入，行尾一个删除按钮，底部一行「＋ 添加一条」与「N / 6」计数。
- 删除按钮默认低可见度，hover / focus 时显形；仍可被键盘聚焦，不隐藏焦点。
- 达 6 行时「添加一条」禁用并就地说明原因；行内输入不再新增行。
- 单条超过 600 字时，在行列表下方就地报错并标出是第几条，超长行输入加 `aria-invalid`。
- 键盘：Enter 在当前行下方插入新行并聚焦；空行 Backspace 删除该行并把焦点移回上一行末尾；ArrowUp / ArrowDown 在行间移动；Escape 沿用现有「放弃当前字段未保存草稿」语义；Tab 走自然焦点顺序。
- 结束编辑沿用现有 Cmd/Ctrl+Enter 或点击外部；结束和保存失败恢复后，焦点回到最后编辑的那一条读态行。

### 交互表

| 场景 | 行为 |
| --- | --- |
| 读态点击某条 | 展开（已展开则保持）该折叠区，隐藏读态，显示行列表，焦点落在被点击的那一行 |
| 行输入 | 值不含换行；每次输入即时写入草稿并沿用既有自动保存与 IME 保护 |
| Enter | 当前行下方插入新行并聚焦；已达 6 行时不插入，就地提示上限 |
| 空行 Backspace | 删除该行，焦点移到上一行末尾；删除唯一一行时保留一行空输入 |
| 删除按钮 | 删除该行并即时保存；删至 0 行保持编辑态，显示一行空输入与添加入口 |
| 添加一条 | 追加一行空输入并聚焦；行数已达 6 时禁用 |
| ArrowUp / ArrowDown | 跳到上一 / 下一行，首行不循环到末行 |
| Escape | 放弃当前字段未保存草稿并回到读态（沿用现有实现） |
| 校验 | 条数与单条长度沿用现有上限；错误就地显示，不静默回滚合法内容 |

## 数据与保存边界

**`PetTraitsDraft.exampleLines` 保持「一行一句」的 string，不改草稿形状。**

- 行输入在 UI 层 `join("\n")` 回写草稿；`parseExampleLines`、`validatePetTraitsDraft`、`createPetAiPersonaFromTraitsDraft`、持久化格式与 prompt 注入形态全部不动。
- 空行不是数据：`parseExampleLines` 已丢弃空行，UI 允许临时空行存在，保存结果里自然消失。
- 行输入不接受换行（Enter 是新建行），因此「一条台词」与「一行」始终一一对应，不会出现一条台词被静默拆成两条。
- 不改 `speechStyle` schema、`.zpet` 导入导出与信任门禁；不新增字段、不引入排序持久化。

## DOM 契约

```html
<details class="pet-ui-disclosure pet-console-traits-examples"
         data-traits-field-row="exampleLines" data-traits-examples-disclosure>
  <summary class="pet-ui-disclosure__summary">
    <span class="pet-console-traits-examples__title">示例台词</span>
    <span class="pet-console-traits-examples__meta" data-traits-example-lines-meta>4 条 · 可编辑</span>
  </summary>
  <div class="pet-ui-disclosure__body pet-console-traits-examples__body">
    <div class="pet-console-traits-examples__read" data-traits-field-read="exampleLines" data-traits-example-lines>
      <ul class="pet-console-traits-examples__list">
        <li><button type="button" class="pet-console-traits-examples__line"
                    data-traits-edit-field="exampleLines" data-traits-example-line-index="0">…</button></li>
      </ul>
      <!-- 空态：<p class="pet-console-traits-examples__empty">还没有示例台词。</p> -->
    </div>
    <div class="pet-console-traits-field__editor pet-console-traits-examples__editor"
         data-traits-field-editor="exampleLines" hidden>
      <div class="pet-console-traits-examples__rows" data-traits-example-rows>
        <div class="pet-console-traits-examples__row" data-traits-example-row>
          <input type="text" class="pet-console-traits-examples__input"
                 data-traits-setting="exampleLines" data-traits-example-line-index="0"
                 aria-label="第 1 条示例台词" placeholder="写一句它平时会怎么说。" />
          <button type="button" class="pet-console-traits-examples__remove"
                  data-traits-example-remove aria-label="删除第 1 条示例台词">×</button>
        </div>
      </div>
      <div class="pet-console-traits-examples__footer">
        <button type="button" class="pet-console-traits-examples__add" data-traits-example-add>添加一条</button>
        <span class="pet-console-traits-examples__count" data-traits-example-count>1 / 6</span>
      </div>
      <span class="pet-console-traits-field-error" data-traits-field-error="exampleLines" role="status" hidden></span>
      <p class="pet-console-traits-examples__hint">…</p>
    </div>
  </div>
</details>
```

契约变化（对测试与其它模块可见）：

- `[data-traits-setting="exampleLines"]` 由「唯一 textarea」变为「每行一个 input」；挂载校验改用 `querySelectorAll` 判空。
- `[data-traits-edit-field="exampleLines"]` 由「读态一个按钮」变为「读态每行一个按钮」；`syncActiveField` 现有的多元素 `aria-expanded` 循环天然兼容。
- 新增 `data-traits-example-rows`、`data-traits-example-row`、`data-traits-example-remove`、`data-traits-example-add`、`data-traits-example-count`、`data-traits-example-line-index`。
- 输入与按钮 class 复用 `PET_CONSOLE_UI_CLASSES`（`textInput`、`buttonGhostCompact`、`fieldFeedbackDanger`）与共享控件样式，不写死视觉数值。
- `renderTraitsExampleLinesBody` 继续是读态 body 的唯一渲染出口，由 `syncTraitsExampleLines` 调用；行索引作为参数或 data 属性从草稿顺序派生。

## traits-panel 改动面

现有实现假设「一个字段一个输入」（`inputByField`、`fieldInputs`、单元素 `disabled` 切换、单元素焦点恢复），exampleLines 需要成为多输入特例：

- 从 `inputByField` 移除 exampleLines，新增行容器查询；`syncActiveField` 的 `input.disabled = !editing` 改为按字段设置的 helper，exampleLines 分支遍历行输入与删除 / 添加按钮。
- `focusField("exampleLines")` 聚焦 `lastEditedExampleIndex` 对应的行；无行时先补一行空输入。
- `finishActiveField` 跳过 textarea 高度重置分支，焦点回到读态第 `lastEditedExampleIndex` 行的按钮。
- `readDraftFromControls` 用行输入值 `join("\n")`；`restoreControlsFromDraft` 按 `parseExampleLines` 重建行，覆盖回滚与存储失败恢复路径。
- `input` 事件在行容器上委托（含 `compositionstart` / `compositionend` IME 保护），复用既有草稿提交与保存序列；`keydown` 委托处理 Enter / Backspace / ArrowUp / ArrowDown，Escape 沿用全局处理。
- `syncTraitsExampleLines` 仍只重渲染读态 body 与 meta，不回写行输入；只有显式操作（进入编辑、添加、删除、回滚、重挂载）才重建行 DOM，避免打字打断焦点与光标。
- 新增 `lastEditedExampleIndex` 状态，仅用于焦点恢复，不进入草稿与持久化。

## 样式落点

`src/styles/console-traits.css`（清单位置不变，marker 与行几何重做）：

- `.pet-console-traits-examples__list` 去掉浏览器默认 marker，改自绘弱 marker；行按钮 reset 后整行宽、左对齐，hover 用 `--pet-ui-surface-soft`，focus-visible 用 `--pet-ui-focus-ring`。
- 读态正文色从 muted 提到正文级；marker 与计数保持 muted + `--pet-ui-font-mono`。
- 行编辑用 `grid-template-columns: minmax(0, 1fr) auto`；输入复用 quiet text input 形态，删除按钮默认低可见度、hover / focus 显形。
- 窄窗口断点下保持每行整宽、按钮不换行错位；不引入横向滚动。
- [styles-console.test.ts:640-649](../../src/styles-console.test.ts#L640-L649) 目前断言 `__body / __read / __editor` 的 grid 规则与 `__edit` 的 `justify-self`，会随本次样式调整同步更新。

## 测试影响

- [traits-panel.test.ts](../../src/console/traits-panel.test.ts)：`getTraitsInput` 与 `expectTraitsFieldStates` 需适配多输入（取第一行或改为集合 helper）；`openTraitsFieldEditor` 对 exampleLines 点击读态第一行；原有「超限并回滚」用例改为行列表操作；新增「添加 / 删除 / Enter 新建 / 空行 Backspace 删行 / 6 行上限阻断 / 单条超长就地报错 / 删至 0 行 / 自动保存结果」用例。
- `persona.test.ts`、`preferences-projection.test.ts`、`suite-panel.test.ts`、`pet-ai-persona.test.ts` 预期不受影响（草稿形状、校验上限、持久化与 prompt 注入都不变）。
- `styles-console.test.ts` 更新样式规则断言。

## 文档回填（实现时）

- [ZP-2026-0145](../tasks/done/ZP-2026-0145-persona-example-lines-editable.md)：「编辑态 textarea」与「编辑面 8 个输入」的记录补注由逐条编辑替代。
- [ZP-2026-0146](../tasks/done/ZP-2026-0146-traits-inline-editing.md)：契约中「示例台词展开后从列表或空态就地编辑」补足为逐条行内编辑的准确形态（或按新任务承接）。
- [control-console-ui-design.md](../design/control-console-ui-design.md) 的 `桌宠属性` 段落：示例台词在 disclosure 内逐条就地编辑。
- [ai-pet-persona.done.md](../architecture/ai/ai-pet-persona.done.md)：默认编辑面描述若仍按「8 个输入 / textarea」表述，同步改写。

## 验收

- 定向测试 + `npm test`、`npm run build`、`npm run docs:check`。
- 本机 `npm run dev` + ego 浏览器，1100×760 / 820×620 / 560×420 三档：读态行密度、hover 与 focus-visible、编辑态行与计数、6 行上限、单条超长错误、空态、键盘行为（Enter / 空行 Backspace / Arrow / Escape）、无横向溢出；记录 URL、DPR、溢出指标与观察，截图不入 Git。
- 不把 DComp 实机验收作为门禁。

## 开放问题（需维护者裁决）

1. 非空行行首 Backspace 是否与上一行合并（Notion 行为）？建议 V1 不做，只支持空行删行，避免两条台词被静默合并后自动保存。
2. 读态是否也提供单条删除或排序（拖拽 / 上下移）？建议 V1 不做：读态保持「看 + 点进编辑」，删除在编辑态完成；排序收益低于交互与持久化成本。
3. 行输入用单行 `<input>`（长句水平滚动）还是自动增高 textarea（长句软换行，但 ArrowUp / Down 需要视觉行判断）？建议 V1 用 `<input>`：键盘语义干净，值内不会出现换行。
4. 单条上限是否改用 `maxlength`（静默截断）还是沿用校验报错？建议沿用校验，错误文案带第几条。
5. 达到 6 行时 Enter 与「添加一条」是否都阻断？建议都阻断并就地说明，避免出现第 7 行空行后又因填满内容触发超限。

### 裁决与实现结果（2026-10-24）

五条建议全部采纳。实现中的两点偏离与补充：

- 「超长行加 `aria-invalid`」这项建议未采纳：错误文案已指出是第几条，为此扩展字段校验契约（错误对象带行号）不划算；`role="status"` 的就地错误保留。
- 实施中发现并修复了既有缺陷：同一 tick 内连续逐键提交会让最后一笔以 `conflict` 收场而丢盘，现已改为上一笔提交完成后才发起下一笔（详见任务的证据小节）。

## 提升去向

2026-10-24 已提升：工程实现与验收记录落在 [ZP-2026-0147](../tasks/verifying/ZP-2026-0147-example-lines-row-editor.md)；视觉与交互规则进入 [control-console-ui-design.md](../design/control-console-ui-design.md) 的 `桌宠属性` 段落；默认编辑面的字段形态进入 [ai-pet-persona.done.md](../architecture/ai/ai-pet-persona.done.md)。