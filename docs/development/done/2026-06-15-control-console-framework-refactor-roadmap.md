# Control Console Framework Refactor Roadmap

> 类型：development task plan
> 创建日期：2026-06-15
> 状态：done
> 相关调研文档：`docs/navigation/2026-06-15-control-console-settings-ui-framework-research.md`、`docs/navigation/2026-06-07-modern-ai-conversation-and-settings-ui-reference.md`
> 相关设计文档：`docs/design/ui-agent-contract.md`、`docs/design/ui-governance.md`、`docs/design/control-console-ui-design.md`、`docs/design/modern-desktop-tool-ui-design.md`
> 相关既有路线：`docs/development/done/2026-06-08-control-console-ui-refactor-blueprint-roadmap.md`、`docs/development/done/2026-06-14-console-source-decomposition-roadmap.md`
> 目标代码：`src/console/`、`src/styles/app-shell.css`、`src/styles/console*.css`、`src/styles/responsive.css`、`src/styles/ui-primitives.css`、`src/styles/ui-primitive-adapters.css`

## 背景

控制台缩小窗口后出现 sidebar、页面标题、预览和设置内容互相挤压的问题。该现象不只出现在 `桌宠属性` 页面，也会在 AI 设置、套组、图库、动作编辑等页面以不同形式复现。

这说明问题不是某个页面的局部 CSS，而是控制台缺少统一的 framework contract：

- shell、sidebar、main scroll region 和窄窗口 fallback 没有统一所有权；
- 每个 section 各自组织 header、summary、grid、preview、form 和 action row；
- 真实页面和 `console-blueprint` 之间缺少迁移路径；
- 当前响应式规则在 `max-width: 980px` 把 sidebar 放到主内容上方，但没有降级成紧凑导航，导致第一屏被导航和说明占满；
- 控制台页面缺少固定的 overflow / overlap 验收门禁。

本路线把 `docs/navigation/2026-06-15-control-console-settings-ui-framework-research.md` 提升为真实代码重构计划。目标不是重画单页，而是先建立控制台 framework，再逐页迁移。

## 和既有路线的关系

`docs/development/done/2026-06-08-control-console-ui-refactor-blueprint-roadmap.md` 是蓝图路线，负责把外部参考转成可审阅样板。当前 `console-blueprint` 已经提供了 sidebar、topbar、status strip、traits、suite、AI settings、authoring 和 advanced 等样板状态。

本路线接续蓝图路线，负责真实控制台迁移：

```text
navigation research
  -> console blueprint
  -> framework contract
  -> real shell migration
  -> page-by-page workspace migration
  -> overflow / overlap gate
```

`docs/development/done/2026-06-14-console-source-decomposition-roadmap.md` 是代码拆分路线，目标是降低文件体积和查找成本；本路线会复用拆分后的结构，但允许改变真实 UI markup / CSS / layout。两条路线不能混在同一提交里：源码纯拆分不改 UI，framework refactor 可以改 UI，但必须按本路线验收。

本路线属于较大的 UI framework 重构，真实布局、scroll owner、断点和 section markup 变化都在预期范围内。布局方向以 `docs/navigation/2026-06-15-control-console-settings-ui-framework-research.md` 中的 Cherry Studio provider settings workspace 调研为参考：settings shell 先稳定导航、当前对象和可扫读工作区，再迁移具体业务内容。限制边界是：可以改变 UI 组织和视觉布局，但不能在 framework wave 改偏好设置、AI provider、动作编辑、图库、套组或 Tauri windowing 的业务语义。`list / detail`、`preview / inspector` 和 `row group / disclosure` 是可选 layout mode，不是每个 section 必须硬套的版式。

## UI Shape Brief

```text
Surface lane: desktop settings workspace
Current object: 当前控制台 section / selected object
Primary user task: 在窄桌面窗口下仍能识别对象、修改设置、执行主操作
Main layout: console shell + navigation rail / compact nav + workspace header + workspace body
Information hierarchy: 当前对象 > 状态摘要 > 可修正字段 > 低频诊断
State expression: status strip + list row value + short tag + disclosure
Action area: workspace header / toolbar / sticky action row
Density budget: main padding 12-16px, main gap 8-12px, row height 32-44px
Card / surface budget: no section card stack, no card-in-card
Typography budget: window / object title <= 24px, tool title 17-21px, body/control 12-14px
Scroll owner: .pet-console-main owns page scroll; list / preview / inspector may own local scroll only when explicit
Compact nav behavior: narrow desktop window hides sidebar intro and uses compact top navigation
Narrow fallback: 1100x760 / 820x620 / 560x420 must not overlap or cause page-level horizontal overflow
```

## 目标

- 建立真实控制台 framework contract：shell、navigation、workspace header、workspace body、status strip、scroll owner 和 compact nav。
- 把控制台窄窗口 fallback 从“完整 sidebar 堆在顶部”改为紧凑可扫读导航。
- 为每个控制台 section 指定 workspace lane，并让页面迁移按 lane 进行。
- 先迁移 `桌宠属性` 作为 object detail workspace 样板，再迁移 AI 设置、套组、动作编辑、图库和诊断。
- 给真实控制台补 overflow / overlap 验收，沿用三档桌面窗口：`1100x760`、`820x620`、`560x420`。
- 在设计文档稳定后回填长期规则，避免 research / development 结论孤立。

## 非目标

- 不引入 React、Vue、MUI、Mantine、Ant Design 或新的 UI 框架。
- 不改变偏好设置、AI provider、动作编辑、图库、套组或 Tauri windowing 的业务语义。
- 不把控制台做成移动端产品。
- 不把 AI 设置扩成 Open WebUI 级后台或 Cherry Studio 完整 provider marketplace。
- 不在普通主层展示 provider payload、HTTP 原始响应、prompt、本机敏感路径、Authorization token 或未脱敏 URL。
- 不一次性重写所有 section。

## Target Framework

真实控制台目标结构：

```text
.pet-console-shell
  .pet-shell-titlebar-drag-region
  .pet-console-sidebar
  .pet-console-compact-nav
  .pet-console-main[data-console-main-scroll]
    .pet-console-workspace[data-console-workspace="<section>"]
      .pet-console-workspace__header
      .pet-console-workspace__status
      .pet-console-workspace__body
  dialog / toast / confirmation hosts
```

要求：

- 宽窗口使用 sidebar；窄窗口使用 compact nav，隐藏长说明和完整分组说明。
- `.pet-console-main` 是页面滚动所有者。
- `.pet-console-workspace__header` 是每个 workspace 的必选当前对象区，承接 section 标题、短摘要和主操作。
- `.pet-console-workspace__status` 是 framework-owned 状态槽。存在持续状态、错误、连接摘要、覆盖率或诊断摘要时，应在这里使用 `pet-ui-status-strip`、短 row 或 tag；没有持续状态时可保留空 anchor 并标记 empty，不允许各页面重新发明大块 summary card 作为状态区。
- workspace body 可以按 section 需要使用 `preview / inspector`、`list / detail`、`row group / disclosure`，也可以保留全宽列表、表单或资源行；不能为了统一而把自然的信息结构硬拆成两半。
- 所有 workspace 直接子项默认 `min-width: 0`。
- 页面级横向 overflow 视为失败。

## Workspace Layout Modes

| Section | Lane | 迁移目标 | 首批代码落点 |
| --- | --- | --- | --- |
| `traits` | object detail workspace | selected pet summary + preview / inspector + field rows | `src/console/persona.ts`、`src/styles/console-traits.css` |
| `ai` | provider settings workspace | 全宽连接管理列表 + credential section + model manager + advanced disclosure；仅在真实选中详情存在时使用 list / detail | `src/console/ai-settings*.ts`、`src/styles/console-ai-settings.css` |
| `suite` | resource library workspace | active suite toolbar + suite row list + selected actions | `src/console/suite-panel.ts`、`src/styles/console-suite.css` |
| `assets` | authoring workspace | action group row list + preview / inspector + coverage rows | `src/console/action-editor*.ts`、`src/styles/action-editor.css` |
| `gallery` | asset library workspace | asset list / grid + preview detail + usage rows | `src/console/gallery-panel.ts`、`src/styles/console-assets-gallery.css` |
| `advanced` | diagnostics workspace | single export action | `src/console/app-rendering.ts` |

## Wave 0：Development Plan 与长期规则回填入口

状态：done。

目标：

- 新增本文。
- 更新 `docs/development/README.md` Active 列表。
- 明确本路线接续 `console-blueprint`，负责真实代码重构。

验收：

- 本文存在于 `docs/development/` 根目录。
- README Active 列表包含本文。
- 本文明确目标代码、波次、验收和非目标。

## Wave 1：Framework Contract Promotion

状态：done。

目标：

- 把 research 中稳定规则提升到长期设计文档。
- 更新控制台 UI 设计：settings workspace、compact nav、scroll owner、workspace lane、三档 QA。
- 更新 UI Agent Contract：控制台 UI shape brief 增加 `scroll owner`、`compact nav behavior`、`narrow fallback`。
- 更新 UI governance：明确真实控制台可以复用哪些 shared primitive，哪些仍是 console-specific layout。

建议修改：

- `docs/design/control-console-ui-design.md`
- `docs/design/ui-agent-contract.md`
- `docs/design/ui-governance.md`

验收：

- 后续 Agent 不需要先读 navigation research 才知道控制台 framework 规则。
- 设计文档明确窄窗口 fallback 是桌面窗口保护，不是移动端产品承诺。

阶段记录：

- 2026-06-15：已把真实控制台 framework contract、workspace lane、main scroll owner、compact nav 和三档 QA 规则回填到 `docs/design/control-console-ui-design.md`、`docs/design/ui-agent-contract.md` 与 `docs/design/ui-governance.md`。

## Wave 2：Shell Scaffold and Compact Navigation

状态：done。

目标：

- 在真实控制台中引入 workspace scaffold，不改各 section 内部业务。
- 增加 compact nav markup / CSS。
- 固定 `.pet-console-main` 作为主滚动域。
- 去除窄窗口下完整 sidebar 大块压在主内容上方的策略。
- 按 Cherry Studio settings workspace 方向调整 shell 级布局、scroll owner 和断点；这些布局影响是本路线预期结果，但不得改变 section 的数据流、存储、保存语义或 Tauri windowing 配置。

建议修改：

- `src/console/app-rendering.ts`
- `src/console/panels.ts`
- `src/console/navigation.ts`
- `src/styles/app-shell.css`
- `src/styles/console.css`
- `src/styles/responsive.css`
- `src/styles/console-responsive.css`

建议新增或扩展测试：

- `src/console/app.test.ts`
- `src/console/navigation.test.ts`
- `src/styles-console.test.ts`

验收：

- DOM 存在稳定锚点：`data-console-workspace`、`data-console-main-scroll`、`data-console-compact-nav`。
- 每个 section 进入统一 scaffold：workspace header、status anchor 和 body anchor 存在，旧 `data-console-panel="<section>"` 保留在可兼容位置。
- 宽窗口仍使用 sidebar；窄窗口 CSS 明确进入 compact nav。
- 现有 section navigation 行为不变。
- 运行：

```bash
npx vitest run src/console/app.test.ts src/console/navigation.test.ts src/styles-console.test.ts
```

阶段记录：

- 2026-06-15：真实控制台已新增 `data-console-main-scroll`、`data-console-compact-nav`、`data-console-workspace`、workspace header、status anchor 和 body anchor；旧 `data-console-panel="<section>"` 仍保留在 workspace body 内。
- 2026-06-15：`max-width: 980px` fallback 已从完整 sidebar 堆叠改为 compact top nav，sidebar 在窄窗口隐藏，main 继续作为滚动域。
- 已验证：`npx vitest run src/console/app.test.ts src/console/navigation.test.ts src/styles-console.test.ts`、`npx tsc --noEmit`。

## Wave 3：Overflow and Overlap Gate

状态：done。

目标：

- 给真实控制台建立最小自动化门禁，先检测结构与 CSS 合同，再加入浏览器 DOM 度量。
- 防止后续页面继续引入 page-level horizontal overflow、导航覆盖主内容、card-in-card 或大字号回退。
- 本 wave 是后续页面迁移的前置门禁；不能把真实控制台三档 viewport 检查推迟到 Wave 7。

建议修改：

- `src/styles-agentic-ui-gates.test.ts`
- `src/styles-console.test.ts`
- 新增或固化真实控制台三档 viewport smoke；如果暂时没有自动浏览器测试入口，必须用 in-app Browser 完成同等 DOM 度量并把记录写回本文。

第一版静态门禁：

- `src/styles-agentic-ui-gates.test.ts` 不能只覆盖 playground blueprint；必须把真实控制台 CSS / markup 纳入 targets，至少包括 `src/styles/app-shell.css`、`src/styles/console*.css`、`src/styles/responsive.css`、`src/styles/console-responsive.css`、`src/console/app-rendering.ts` 和相关 section render 文件。
- 检查真实控制台 CSS 中 compact nav / main scroll / workspace selector 存在。
- 检查工具 surface 常规标题字号、gap、padding、radius 不超过预算。
- 检查 `radial-gradient`、大阴影、section card stack 只在已知豁免处出现。

浏览器 / DOM 门禁：

- `document.scrollingElement.scrollWidth <= clientWidth`。
- nav rect 不与 main workspace rect 重叠。
- button / row / chip 文本不溢出 bounding box。
- 三档 viewport 固定为 `1100x760`、`820x620`、`560x420`，入口至少覆盖 `?view=console&section=traits`、`?view=console&section=ai` 和 `?view=console&section=suite`；后续页面迁移时补齐各自 section。

验收：

```bash
npx vitest run src/styles-agentic-ui-gates.test.ts src/styles-console.test.ts
```

并完成真实控制台三档 viewport DOM 记录：DPR、横向 overflow、Nav / Main overlap、workspace anchor 和人工观察。

阶段记录：

- 2026-06-15：`src/styles-agentic-ui-gates.test.ts` 已把真实控制台 CSS / markup 纳入 targets，覆盖 `src/styles/app-shell.css`、`src/styles/console*.css`、`src/styles/responsive.css`、`src/console/app-rendering.ts` 和主要 section render 文件；现有页面迁移债务用带 Wave 理由的 allowlist 固定，新增漂移会失败。
- 2026-06-15：新增 `?view=console-smoke` 作为浏览器 QA 专用入口，用内存 store 和 bundled assets 挂载真实控制台；默认 `?view=console` 产品入口不变。
- 已验证：`npx vitest run src/styles-agentic-ui-gates.test.ts src/styles-console.test.ts`、`npx vitest run src/console/app.test.ts src/styles-agentic-ui-gates.test.ts src/styles-console.test.ts`、`npx tsc --noEmit`。

Wave 3 浏览器 DOM 记录：

| 入口 | 尺寸 | DPR | 横向 overflow | Nav / Main overlap | Workspace anchor | 人工观察 |
| --- | --- | --- | --- | --- | --- | --- |
| `?view=console-smoke&section=traits` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | 宽窗口使用 sidebar；main scroll、panel 和 compact nav anchor 存在。 |
| `?view=console-smoke&section=traits` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 接管；桌宠属性可滚动，无导航覆盖。 |
| `?view=console-smoke&section=traits` | `560x420` | 1 | false (`560 <= 560`) | false | true | 极小桌面 fallback 单列滚动；未检测到按钮 / tag 文本溢出。 |
| `?view=console-smoke&section=ai` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | 宽窗口使用 sidebar；AI panel 保留在 workspace body 内。 |
| `?view=console-smoke&section=ai` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 接管；无页面级横向 overflow。 |
| `?view=console-smoke&section=ai` | `560x420` | 1 | false (`560 <= 560`) | false | true | 极小桌面 fallback 可滚动；未检测到按钮 / tag 文本溢出。 |
| `?view=console-smoke&section=suite` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | 宽窗口使用 sidebar；suite panel 保留旧业务 anchor。 |
| `?view=console-smoke&section=suite` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 接管；suite workspace 无导航覆盖。 |
| `?view=console-smoke&section=suite` | `560x420` | 1 | false (`560 <= 560`) | false | true | 极小桌面 fallback 可滚动；未检测到按钮 / tag 文本溢出。 |

## Wave 4：Traits Object Detail Workspace

状态：done。

目标：

- 先迁移 `桌宠属性`，作为 object detail workspace 样板。
- 保留现有 traits draft、保存、avatar、preview stage 和字段语义。
- 重新组织页面为 selected pet summary + preview / inspector + field rows。
- 窄窗口单列时，当前对象和可修正字段优先，预览缩小或下移。

建议修改：

- `src/console/persona.ts`
- `src/console/traits-panel.test.ts`
- `src/styles/console-traits.css`
- `src/styles/console-responsive.css`

验收：

- `data-console-panel="traits"` 仍存在。
- `1100x760`：preview / inspector 并排可读。
- `820x620`：不出现页面级横向 overflow。
- `560x420`：单列可滚动，sidebar / compact nav 不覆盖内容。
- 三档 viewport DOM 记录必须更新到本文或对应 development QA 记录，不能只依赖 Vitest。
- 运行：

```bash
npx vitest run src/console/traits-panel.test.ts src/console/app.test.ts src/styles-console.test.ts
```

阶段记录：

- 2026-06-15：`桌宠属性` 已迁移为 object detail workspace 样板：顶部 selected pet summary、framework status row、preview / inspector body 和紧凑 field rows；保留 traits draft、保存、avatar、preview stage、divider editor 和旧 `data-console-panel="traits"` anchor。
- 2026-06-15：`src/styles/console-traits.css` 已移除 Wave 3 中记录的 traits 大 spacing / 大 radius 债务；`src/styles-agentic-ui-gates.test.ts` 同步移除对应 allowlist。
- 已验证：`npx vitest run src/console/traits-panel.test.ts src/console/app.test.ts src/styles-console.test.ts src/styles-agentic-ui-gates.test.ts`、`npx tsc --noEmit`。

Wave 4 浏览器 DOM 记录：

| 入口 | 尺寸 | DPR | 横向 overflow | Nav / Main overlap | Workspace anchor | 人工观察 |
| --- | --- | --- | --- | --- | --- | --- |
| `?view=console-smoke&section=traits` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | sidebar 模式；preview 约 330px、inspector 约 437px，并排可读。 |
| `?view=console-smoke&section=traits` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 模式；preview 约 280px、inspector 约 420px，并排可读。 |
| `?view=console-smoke&section=traits` | `560x420` | 1 | false (`560 <= 560`) | false | true | compact nav 单列滚动；preview / inspector 各约 505px，未检测到按钮 / tag 文本溢出。 |

## Wave 5：AI Settings Provider Workspace

状态：done。

目标：

- 把 AI 设置迁移到全宽连接管理列表 / credential section / model manager / advanced disclosure；只有真实选中详情存在时才使用 provider list / selected detail。
- 普通主层只展示连接名称、服务商、默认模型、API Key 状态、模型数量和可修正字段。
- providerId、apiFormat、endpoint path、credential source、HTTP status、原始响应和诊断复制进入高级兼容或诊断区。

建议修改：

- `src/console/ai-settings.ts`
- `src/console/ai-settings-configuration-card.ts`
- `src/console/ai-settings-form-dialog.ts`
- `src/console/ai-settings-panel.ts`
- `src/styles/console-ai-settings.css`
- `src/console/ai-settings-panel.test.ts`

验收：

- AI 设置不再表现为单个大表单、卡片堆或重复的 overview / detail 双列表。
- 连接名称、默认模型、Key 状态和主要操作在同一全宽连接块内可扫读；只有真实 selected provider detail 存在时才使用 list / detail。
- 连接测试失败优先回到可修正字段。
- 三档 viewport DOM 记录必须覆盖 `?view=console&section=ai`，确认连接管理列表没有页面级横向 overflow。
- 运行：

```bash
npx vitest run src/console/ai-settings-panel.test.ts src/ai/ai-settings-store.test.ts src/styles-console.test.ts
```

阶段记录：

- 2026-06-15：AI 设置主层已迁移为 provider settings workspace：顶部连接摘要、全宽连接管理列表；现有连接卡片、激活、测试、编辑、删除、模型管理和 dialog 语义保持不变。静态说明型 status strip 已取消，只有真实持续状态、错误或诊断摘要才进入 status slot。
- 2026-06-15：`?view=console-smoke` 预置一条本机 OpenAI-compatible 连接，用于覆盖连接管理列表的浏览器 QA。
- 已验证：`npx vitest run src/console/ai-settings-panel.test.ts src/ai/ai-settings-store.test.ts src/styles-console.test.ts src/styles-agentic-ui-gates.test.ts`、`npx tsc --noEmit`。
- 2026-06-15：根据真实页面审阅反馈，保留 shell / compact nav / overflow gate，但取消 AI 主层的硬拆双栏；删除重复 provider overview 列，让连接卡片作为自然的全宽管理列表。同步回填 `docs/design/control-console-ui-design.md`、`docs/design/ui-agent-contract.md` 与 `docs/design/ui-governance.md`，明确 workspace lane 不是强制版式模板。

Wave 5 浏览器 DOM 记录（原 provider list/detail 版本）：

| 入口 | 尺寸 | DPR | 横向 overflow | Nav / Main overlap | Workspace anchor | 人工观察 |
| --- | --- | --- | --- | --- | --- | --- |
| `?view=console-smoke&section=ai` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | sidebar 模式；provider list 约 220px、detail 约 568px，selected detail 可读。 |
| `?view=console-smoke&section=ai` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 模式；provider list 约 220px、detail 约 493px，并排可读。 |
| `?view=console-smoke&section=ai` | `560x420` | 1 | false (`560 <= 560`) | false | true | compact nav 单列滚动；provider list / detail 各约 505px，未检测到按钮 / tag 文本溢出。 |

Wave 5 设计纠偏记录：

- 2026-06-15：AI 主层取消 provider overview 左栏，连接卡片成为全宽列表；已验证 `npx vitest run src/console/ai-settings-panel.test.ts src/styles-console.test.ts src/styles-agentic-ui-gates.test.ts`。后续浏览器 QA 应以全宽连接管理列表为准，重新记录三档 viewport，不再复用上方 provider list/detail 宽度观察。

Wave 5 纠偏后浏览器 DOM 记录：

| 入口 | 尺寸 | DPR | 横向 overflow | Nav / Main overlap | Workspace anchor | 人工观察 |
| --- | --- | --- | --- | --- | --- | --- |
| `?view=console-smoke&section=ai` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | sidebar 模式；无重复 provider overview 左栏，连接列表宽约 800px，连接卡片内部自然分成连接信息与模型区。 |
| `?view=console-smoke&section=ai` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 模式；连接卡片宽约 725px，卡片内部折为单列，无按钮 / tag 文本溢出。 |
| `?view=console-smoke&section=ai` | `560x420` | 1 | false (`560 <= 560`) | false | true | compact nav 单列滚动；连接卡片宽约 505px，未检测到按钮 / tag 文本溢出。 |

## Wave 6：Suite, Authoring, Gallery, Diagnostics Migration

状态：done。

目标：

- `suite` 迁移为 resource library workspace。
- `assets` 迁移为 authoring workspace。
- `gallery` 迁移为 asset library workspace。
- `advanced` 迁移为 diagnostics workspace，低频信息进入统一导出的诊断日志，不在页面内拆成 disclosure / row group。

建议拆成独立提交：

1. Suite workspace。
2. Action editor shell / list / inspector。
3. Gallery asset library。
4. Advanced diagnostics。

建议验证：

```bash
npx vitest run src/console/suite-panel.test.ts src/console/action-editor-panel.test.ts src/console/gallery-panel.test.ts src/console/app.test.ts
npx vitest run src/styles-console.test.ts src/styles-action-editor.test.ts
```

每个独立提交都必须补充对应 section 的三档 viewport DOM 记录；如果一个提交只迁移 Suite，则记录 `section=suite`，不要等全部 section 完成后再统一补。

阶段记录：

- 2026-06-15：Suite 主层已迁移为 resource library workspace：顶部套组摘要、套组列表和 selected suite detail；原有切换、导入、导出、Hatch 安装、恢复默认、删除确认和菜单 data selector 保持不变。无动态状态时不渲染静态说明型 status strip。
- 2026-06-15：Suite / Hatch 审阅 CSS 收紧到 8px 半径、12px 级间距，并移除 `console-suite-css` 在 agentic UI gate 中的 spacing / radius 例外。
- 已验证：`npx vitest run src/console/suite-panel.test.ts src/styles-console.test.ts src/styles-agentic-ui-gates.test.ts`、`npx tsc --noEmit`。
- 2026-06-15：Action editor list 主层已迁移为 authoring workspace：动作组列表 main lane；picker、material manager、create group 子页保持原行为入口。动作组主列表不再渲染仅用于说明的 status strip 或 inspector summary。
- 已验证：`npx vitest run src/console/action-editor-panel.test.ts src/styles-action-editor.test.ts src/styles-agentic-ui-gates.test.ts src/console/app.test.ts`、`npx tsc --noEmit`。
- 2026-06-15：Gallery 主层已迁移为 asset library workspace：上传 toolbar 和 asset grid main lane；preview、details、delete、locked system item 语义保持不变。图库页不再渲染静态说明型 status strip、inspector summary 或旧 `data-gallery-meta` 摘要 anchor。
- 2026-06-15：Gallery CSS 已移除 decorative radial backgrounds，并把 gallery preview / inspector / tooltip 常规半径收敛到 8px；同步移除 `console-assets-gallery-css` 在 agentic UI gate 中的 radius / decorative-background 例外。
- 已验证：`npx vitest run src/console/gallery-panel.test.ts src/styles-gallery.test.ts src/styles-agentic-ui-gates.test.ts src/console/app.test.ts`、`npx tsc --noEmit`。
- 2026-06-15：Advanced 主层已迁移为 diagnostics workspace：低频排障 status、diagnostics main lane 和 inspector summary；本机诊断导出 / 清除、AI 诊断摘要和脱敏 details 语义保持不变。
- 2026-06-15：Divider 校准预览已移除 decorative radial background，并把 divider preview / tooltip / editor 常规半径收敛到 8px；同步移除 `console-divider-css` 在 agentic UI gate 中的 radius / decorative-background 例外。
- 已验证：`npx vitest run src/console/app.test.ts src/styles-console.test.ts src/styles-agentic-ui-gates.test.ts src/console/divider-panel.test.ts`、`npx tsc --noEmit`。

Suite 浏览器 DOM 记录：

| 入口 | 尺寸 | DPR | 横向 overflow | Nav / Main overlap | Workspace anchor | 人工观察 |
| --- | --- | --- | --- | --- | --- | --- |
| `?view=console-smoke&section=suite` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | sidebar 模式；suite list 约 508px、detail 约 280px，当前套组详情固定在右侧。 |
| `?view=console-smoke&section=suite` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 模式；detail 先于 list 呈现，宽约 740px，列表卡片保持可读。 |
| `?view=console-smoke&section=suite` | `560x420` | 1 | false (`560 <= 560`) | false | true | compact nav 单列滚动；detail / list 各约 520px，未检测到按钮 / tag 文本溢出。 |

Assets 浏览器 DOM 记录：

| 入口 | 尺寸 | DPR | 横向 overflow | Nav / Main overlap | Workspace anchor | 人工观察 |
| --- | --- | --- | --- | --- | --- | --- |
| `?view=console-smoke&section=assets` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | sidebar 模式；list lane 约 540px、inspector 约 248px，动作组 row 保持紧凑。 |
| `?view=console-smoke&section=assets` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 模式；inspector 在 list 上方，list / card 宽约 740px。 |
| `?view=console-smoke&section=assets` | `560x420` | 1 | false (`560 <= 560`) | false | true | compact nav 单列滚动；list / card 宽约 520px，未检测到按钮 / tag 文本溢出。 |

Gallery 浏览器 DOM 记录：

| 入口 | 尺寸 | DPR | 横向 overflow | Nav / Main overlap | Workspace anchor | 人工观察 |
| --- | --- | --- | --- | --- | --- | --- |
| `?view=console-smoke&section=gallery` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | sidebar 模式；library main 约 540px、inspector 约 248px，asset tile 约 126px。 |
| `?view=console-smoke&section=gallery` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 模式；inspector 在 grid 上方，grid 宽约 740px。 |
| `?view=console-smoke&section=gallery` | `560x420` | 1 | false (`560 <= 560`) | false | true | compact nav 单列滚动；grid 宽约 520px，未检测到按钮 / tag 文本溢出。 |

Advanced 浏览器 DOM 记录：

| 入口 | 尺寸 | DPR | 横向 overflow | Nav / Main overlap | Workspace anchor | 人工观察 |
| --- | --- | --- | --- | --- | --- | --- |
| `?view=console-smoke&section=advanced` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | sidebar 模式；diagnostics main 约 540px、inspector 约 248px，本机诊断摘要可读。 |
| `?view=console-smoke&section=advanced` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 模式；inspector 在 main 上方，main / local summary 宽约 740px。 |
| `?view=console-smoke&section=advanced` | `560x420` | 1 | false (`560 <= 560`) | false | true | compact nav 单列滚动；main / local summary 宽约 520px，未检测到按钮 / tag 文本溢出。 |

Wave 6 设计纠偏记录：

- 2026-06-15：根据真实页面审阅反馈，保留 workspace scaffold、compact nav 和 overflow gate，但取消 Suite / Action editor / Gallery / Advanced 默认常驻右侧 detail / inspector。Suite 的当前套组摘要改为全宽顺序摘要块；Action editor、Gallery 和 Advanced 的 inspector 改为紧凑全宽摘要条，不再把页面硬切成左右两半。
- 已验证：`npx vitest run src/styles-console.test.ts src/styles-agentic-ui-gates.test.ts src/console/app.test.ts src/console/suite-panel.test.ts src/console/action-editor-panel.test.ts src/console/gallery-panel.test.ts`。

Wave 6 纠偏后浏览器 DOM 记录：

| 入口 | 尺寸 | DPR | 横向 overflow | Nav / Main overlap | Workspace anchor | 人工观察 |
| --- | --- | --- | --- | --- | --- | --- |
| `?view=console-smoke&section=suite` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | sidebar 模式；当前套组摘要与套组列表均为全宽顺序内容，未检测到按钮 / tag 文本溢出。 |
| `?view=console-smoke&section=suite` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 模式；当前套组摘要宽约 725px，列表保持全宽扫读。 |
| `?view=console-smoke&section=suite` | `560x420` | 1 | false (`560 <= 560`) | false | true | compact nav 单列滚动；当前套组摘要和套组卡片均未触发横向 overflow。 |
| `?view=console-smoke&section=assets` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | sidebar 模式；动作编辑摘要为全宽紧凑条，动作组列表不再被右侧 inspector 挤压。 |
| `?view=console-smoke&section=assets` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 模式；动作编辑摘要宽约 725px，无导航覆盖。 |
| `?view=console-smoke&section=assets` | `560x420` | 1 | false (`560 <= 560`) | false | true | compact nav 单列滚动；动作编辑摘要宽约 505px，未检测到按钮 / tag 文本溢出。 |
| `?view=console-smoke&section=gallery` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | sidebar 模式；图库摘要为全宽紧凑条，图片 grid 不再被右侧 inspector 挤压。 |
| `?view=console-smoke&section=gallery` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 模式；图库摘要宽约 725px，无页面级横向 overflow。 |
| `?view=console-smoke&section=gallery` | `560x420` | 1 | false (`560 <= 560`) | false | true | compact nav 单列滚动；图库摘要宽约 505px，未检测到按钮 / tag 文本溢出。 |
| `?view=console-smoke&section=advanced` | `1100x760` | 1 | false (`1100 <= 1100`) | false | true | sidebar 模式；诊断摘要为全宽紧凑条，主诊断内容不再被右侧 inspector 挤压。 |
| `?view=console-smoke&section=advanced` | `820x620` | 1 | false (`820 <= 820`) | false | true | compact nav 模式；诊断摘要宽约 725px，无导航覆盖。 |
| `?view=console-smoke&section=advanced` | `560x420` | 1 | false (`560 <= 560`) | false | true | compact nav 单列滚动；诊断摘要宽约 505px，未检测到按钮 / tag 文本溢出。 |

## Wave 7：Full QA and Build Gate

状态：done。

目标：

- 完成三档真实控制台视觉 QA。
- 补齐 development 文档中的 QA 记录。
- 必要时回填长期设计文档。
- 复核 Wave 3-6 已记录的每个 section，确认最终状态没有因为后续页面迁移再次回退。

固定尺寸：

- `1100x760`
- `820x620`
- `560x420`

记录模板：

| 入口 | 尺寸 | DPR | 横向 overflow | Nav / Main overlap | Workspace anchor | 人工观察 |
| --- | --- | --- | --- | --- | --- | --- |
| `?view=console` | `1100x760` | TBD | TBD | TBD | TBD | TBD |
| `?view=console` | `820x620` | TBD | TBD | TBD | TBD | TBD |
| `?view=console` | `560x420` | TBD | TBD | TBD | TBD | TBD |

最终 QA 应按 section 展开记录：`traits`、`ai`、`suite`、`assets`、`gallery`、`advanced` 至少各有三档 viewport 记录；上表只作为汇总模板。

最终验证：

```bash
npm test
npm run build
```

阶段记录：

- 2026-06-15：已复核 `traits`、`ai`、`suite`、`assets`、`gallery`、`advanced` 的三档 `?view=console-smoke&section=...` DOM 记录；页面级横向 overflow 均为 false，compact nav / main 未重叠，workspace anchors 均存在。
- 2026-06-15：全量验证通过：`npm test`（180 个 test files，1693 个 tests）与 `npm run build`（`tsc && vite build`）均成功。

## Implementation Guardrails

- 每一波只改一个层级：design contract、shell、gate、traits、AI settings、suite / authoring / gallery / diagnostics 不混在一起。
- 保留现有 data attribute，新增 anchor 可以追加，不能无理由删除测试依赖的旧 anchor。
- Shell wave 可以改布局、scroll owner、compact nav 和 workspace scaffold；不改业务状态、存储、保存语义或 Tauri windowing 配置。
- 不在 page migration wave 改 provider routing、action editor data model、suite package format 或 gallery storage。
- 不提交视觉 QA 截图；只在文档记录 URL、viewport、DPR、DOM / overflow 指标和观察。
- 如果发现现有 `console-blueprint` 与真实迁移冲突，先更新 development 文档和蓝图，再改真实页面。

## Completion Criteria

- 控制台真实 shell 有稳定 workspace scaffold 和 compact nav。
- `桌宠属性`、`AI 设置`、`桌宠套组`、`动作编辑`、`图片库`、`诊断` 都声明并遵守 workspace lane。
- 三档桌面窗口下无页面级横向 overflow，导航不覆盖主内容。
- 普通用户主层不展示内部协议、原始诊断或敏感路径。
- `npm test` 与 `npm run build` 通过。
