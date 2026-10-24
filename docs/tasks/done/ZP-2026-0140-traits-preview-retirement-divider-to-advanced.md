ID: ZP-2026-0140
Kind: maintenance
Priority: P1
Title: 桌宠属性页去预览框并把分割线校准迁入高级页
Owner: qzq
Created: 2026-10-24
Updated: 2026-10-24
Scope: console-ui, persona-editor, divider-calibration, advanced-settings
Source: 2026-10-24 产品讨论：属性页要全权承接桌宠上下文编辑，左侧常驻大预览框持续挤占文本编辑宽度
Related: ZP-2026-0138

# 桌宠属性页去预览框并把分割线校准迁入高级页

## 当前交接摘要

2026-10-24 已按维护者批准的方向完成实现与自验证：属性页删除左侧常驻预览框、改为单列文本编辑面；头身分割线校准迁入控制台 `高级` 页新增分组「桌宠交互」，形态是设置行 + 共享二级窗口（窗口内保留小尺寸 idle 参照图）。属性页不再渲染预览舞台、`⋯` 菜单与分割线编辑层，也不再挂载 idle 预览动画驱动。

验证结果：`npm test`（366 文件 / 4875 通过 / 1 既有跳过）、`npm run build`、`npm run docs:check`、`git diff --check` 通过；真实页面在 1100×760 / 820×620 / 560×420 三档完成 DOM 几何核验与键盘 / 拖拽交互走查（明细见「实施记录」与「证据」）。2026-10-24 维护者确认属性页新布局与校准窗口观感无问题，任务收尾。

## 目标

1. 属性页只保留桌宠上下文（persona 字段）编辑，不再被 260–560px 宽的常驻预览框压缩编辑宽度。
2. 分割线校准不丢功能、不丢可视参照：低频入口进 `高级`，需要时打开小尺寸参照窗口。

## 为什么落点是 `高级`

- 数据语义：`dividerPercent` 是 app 级偏好（不随套组、不随 `.zpet` 迁移），默认 50、范围 0–100，经 `app-field` CAS 提交（[pet-preferences-service-operations.ts](../../../src/state/pet-preferences-service-operations.ts)），与 `高级 → 外观 → 界面主题` 的 `setThemePreference` 同构。
- 历史沿革：该功能原本就是控制台独立 section（`id: "divider"`、eyebrow `Advanced`、标题「高级设置」），`d548a167`（Move divider calibration into traits preview）才搬进属性页预览；旧版面板自带 idle 参照图与 Head/Shy 标签，其 CSS（`__frame` / `__image`）至今仍留在 `console-divider.css`。本次是把它迁回高级类页面。
- 组件边界：`src/console/divider-panel.ts` 只依赖 DOM 元素 + preferences service + toast，架构文档（`docs/architecture/overview.md`）本就把它描述为「控制台高级分割线面板交互 helper」。
- 参考界面：`高级` 页「备份」组已经是「设置行 + 共享二级窗口」范式，本次沿用同一结构，不引入新的壳或弹层原语。

## 落点与交互（已确认）

| 项 | 决定 |
| --- | --- |
| 页面 | 控制台 `高级`（URL section id 仍为 `advanced`） |
| 分组 | 新增短中文分组「桌宠交互」，位于「外观」之后 |
| 设置行 | 标题「点击区域划分」，辅助文字显示当前比例（如「头部 50%，其余归身体」），唯一操作为次级按钮「调整」 |
| 编辑形态 | 共享二级窗口（`pet-ui-secondary-window(--compact)`），body 内是参照图 + 可拖拽分割线，footer 是「取消 / 保存」 |
| 参照图 | 当前桌宠 `idle` 素材，小尺寸（`min(100%, 224px, 40vh×7/8)`），保留 head / body 区内百分比标签 |
| 保存语义 | 仍为草稿 + 显式保存：拖动只改窗口内草稿，保存才 `setDividerPercent`；取消回滚 |
| 生效范围 | 保存后经偏好订阅 + `commit-snapshot` 对运行中的桌宠即时生效，不需要重启 |

操作提示由原来「?」图标的悬浮 tooltip 改为窗口内常驻一行说明（拖动 + 键盘 ↑/↓、PageUp/PageDown），信息不减少且不再依赖悬浮。

## 实施范围

代码：

- `src/console/persona.ts`：`renderPetTraitsPanel` 删除 `<aside>` 预览、`.pet-console-traits-detail` 两栏包装、`renderConsolePetPreviewStage` / `renderConsolePetStageFrame` / `renderDividerEditor` 及 idle 素材解析；只保留 inspector（read / edit 双层不变）。
- `src/console/traits-panel.ts`：删除属性页 idle 预览动画驱动（`createPetIdleAnimationDriver` / `createPetPerformanceProfile` / `resolvePlatformOs`）与 `[data-traits-preview-stage]` 查询；`appearanceConfig` 保留（「编辑头像」仍以 idle 素材作为默认人设图源）。
- `src/console/app-section-interactions.ts`：分割线挂载从 `traits` 段移到 `advanced` 段；traits 段只保留 `mountTraitsPanelInteractions`。
- `src/console/app-rendering.ts`：`renderAdvancedWorkspace` 接收 `dividerPercent` 并渲染新的设置分组；`renderPetTraitsPanel({ traitsDraft })` 不再接收 `appearance` / `dividerPercent`。
- `src/console/divider-panel.ts`：渲染改为「高级页设置行 + 二级窗口」，交互改为窗口生命周期（打开 / 保存 / 取消 / Escape / 焦点返回 / 背景 `inert`），拖拽与键盘换算逻辑沿用。

样式：

- `src/styles/console-divider.css`：`__frame` / `__image` 复活为窗口内参照区（无 border / padding 的参照盒，保证拖拽换算与渲染百分比同源）；删除 `__grid`、`__help`、`__tooltip`、`__toolbar` 与「覆盖在属性页舞台上」的绝对定位规则；新增 `__hint`。
- `src/styles/console-traits.css`：删除 `.pet-console-traits-detail` 与 `.pet-console-traits-preview*`。
- `src/styles/responsive.css`：删除 traits 预览框的三处断点规则与 780px 列表里的 `.pet-console-divider-grid`。

测试：

- `src/console/test-helpers.ts`：`openDividerPanel(root)` 改为「打开高级页 → 点 `[data-divider-open]`」。
- `src/console/divider-panel.test.ts`：路径全部改走高级页窗口；补窗口关闭后焦点返回、参照图存在、设置行摘要刷新。
- `src/console/traits-panel.test.ts`：删除属性页预览图与 idle 驱动断言。
- `src/console/app.test.ts`：切页清理拖拽监听的用例改走新路径。
- `src/styles-console.test.ts`：删除两栏 grid、preview、divider help/tooltip 的精确锁定，补窗口与参照区规则。

## 文档回填清单

| 文档 | 位置 | 处理 |
| --- | --- | --- |
| `docs/design/control-console-ui-design.md` | 「属性页使用大预览及分割线编辑层」 | 改为属性页单列文本编辑、分割线编辑层归高级页 |
| `docs/design/control-console-ui-design.md` | Advanced Maintenance Workspace 分组清单 | 补「桌宠交互 / 点击区域划分」 |
| `docs/design/control-console-ui-design.md` | 桌宠属性 object detail 样板（preview / inspector 结构） | 去掉 preview 栏表述 |
| `docs/design/ui-governance.md` | 属性页保留项 | 「preview stage」从保留项移除 |
| `docs/architecture/overview.md` | `divider-panel.ts` 职责句 | 核对措辞（窗口形态而非「预览拖拽」） |

## 验收标准

- [x] 属性页为单列：不再渲染预览舞台、`⋯` 菜单、分割线编辑层，也不再挂载 idle 预览动画驱动。
- [x] 高级页出现「桌宠交互 → 点击区域划分」设置行，辅助文字显示当前比例。
- [x] 点「调整」打开二级窗口：参照图为当前桌宠 idle 素材，分割线可拖拽、可键盘调整，区内百分比标签同步。
- [x] 保存只在点击「保存」时写盘，`dividerPercent` 持久化正确；取消与 Escape 不改写盘值，焦点回到「调整」。
- [x] 保存后回到高级页，设置行摘要显示新值；运行中的桌宠点击分区随之更新（沿用既有偏好订阅 + `commit-snapshot` 链路，未改动）。
- [x] 属性页「编辑头像」仍以当前套组 idle 素材作为默认人设图源（不受预览框删除影响）。
- [x] `npm test`、`npm run build`、`npm run docs:check`、`git diff --check` 通过。
- [x] 属性页与高级页窗口在 1100×760 / 820×620 / 560×420 完成视觉与溢出核对（含窗口内参照图、footer 操作与键盘焦点）。
- [x] 维护者确认属性页新布局与校准窗口观感（2026-10-24）。

## 非目标

- 不新增「在运行中的桌宠本体上直接拖拽分割线」的交互；契约里的 `update-divider-percent` 命令保持无 dispatch 方（预留通道）。
- 不改变 `dividerPercent` 的存储位置、取值范围、默认值或运行时判定语义（`pet-feedback-target.ts` 不动）。
- 不改属性页字段结构、草稿与保存模型（属于 ZP-2026-0138 的范围）。
- 不为参照窗口新增设计 token 或新弹层原语。

## 风险与回滚

- 风险：删除预览框后属性页失去「看当前桌宠长什么样」的常驻入口——套组页缩略图、图库、动作编辑舞台与属性页「基本资料」头像行仍在，本次接受该取舍；若后续需要，可在属性页 header 以缩略图形式回归，而不是恢复整块预览。
- 风险：参照图与运行时判定都取「卡片整高」的近似，窗口内框高比已按桌宠卡片 7:8 对齐；本条不追求像素级一致（属性页旧实现同样是近似）。
- 回滚：改动集中在 console 渲染 / 交互与三个样式文件，`git revert` 单次提交即可恢复；`dividerPercent` 数据与运行时消费者未改动，回滚后旧入口立即可用。

## 实施记录（2026-10-24）

改动文件：

- `src/console/divider-panel.ts`：重写为 `renderDividerSettingsGroup`（高级页分组 + 设置行）与窗口化 `mountDividerPanelInteractions`（动态创建共享二级窗口、背景 `inert`、Escape / Tab 焦点循环、遮罩与取消关闭、保存后回调 `onSaved`）；拖拽换算、键盘步进与 `clampDividerPercent` 语义沿用原逻辑，旧的 `renderDividerEditor` 与属性页 `⋯` 菜单接线退役。
- `src/console/persona.ts`：`renderPetTraitsPanel({ traitsDraft })` 只渲染 inspector；删除预览舞台、`⋯` 菜单与 `appearance` / `dividerPercent` 入参。
- `src/console/traits-panel.ts`：删除属性页 idle 预览动画驱动与 `[data-traits-preview-stage]` 查询；`appearanceConfig` 保留给「编辑头像」。
- `src/console/app-section-interactions.ts`：分割线挂载从 `traits` 段迁到 `advanced` 段；参照图取 `resolveAssetForSlot(appearanceConfig, "idle")`（解析失败时窗口只显示分区），保存成功后 `syncMarkup()` 并聚焦新的「调整」按钮。
- `src/console/app-rendering.ts`：`renderAdvancedWorkspace` 增加 `dividerPercent` 入参并渲染「桌宠交互」分组（位于「外观」之后）。
- `src/styles/console-divider.css`：重写为窗口参照区样式，`--divider-percent` 与拖拽换算共用不带 border / padding 的 `__frame`；新增 `__hint`；删除 `__grid` / `__toolbar` / `__help` / `__tooltip` 与属性页舞台覆盖层。
- `src/styles/console-traits.css`、`src/styles/responsive.css`：删除属性页两栏 grid、preview 系列规则与三处断点项。
- 测试：`test-helpers.ts` 的 `openDividerPanel` 改走高级页；`divider-panel.test.ts` 重写路径并新增 Escape / 背景 `inert` / 摘要刷新断言（`afterEach` 先关闭残留窗口，因为窗口的 Escape 处理会 `stopImmediatePropagation`，残留窗口会挡住后续用例）；`traits-panel.test.ts`、`app.test.ts`（高级页分组 7→8、设置行 12→13）、`styles-console.test.ts` 同步。

真实页面走查（dev server `http://127.0.0.1:1420`，ego 浏览器，DPR 1）：

- 属性页三档均无 `.pet-console-traits-preview` / `.pet-console-traits-detail`，且 `documentElement.scrollWidth === innerWidth`（无横向溢出）。
- 高级页设置行三档可见（560×420 下「调整」右边界 523 ≤ 560），摘要为「头部 50%，其余归身体」；旧 `divider` 分组无残留。
- 校准窗口三档完整落在视口内：1100×760 对话框 440×482、参照区 224×256；820×620 为 440×474 / 217×248；560×420 为 440×388 / 147×168（`min(100%, 224px, 40vh × 7/8)` 收缩生效），footer 底边 403 ≤ 420；参照图 `pet-xiaoz-idle.webp` 加载完成（naturalWidth 1529）。
- 交互：Tab 顺序为 对话框 → 关闭 → 分割线 → 取消 → 保存；ArrowUp 50→49→48、PageDown +10、End 到 100；拖拽到约 30% 后取消不写盘，Escape 关闭并把焦点还给「调整」；改值后保存写盘并刷新设置行摘要。走查结束后已把 `dividerPercent` 恢复为 50。

## 证据

- 2026-10-24 调查（只读）：`src/console/divider-panel.ts`、`src/console/persona.ts`、`src/console/traits-panel.ts`、`src/console/app-section-interactions.ts`、`src/styles/console-divider.css`、`src/styles/console-traits.css`、`src/styles/responsive.css`、`src/runtime/pet-feedback-target.ts`、`src/state/pet-preferences-*`；`git log -p d548a167`（分割线校准迁入属性页的历史）；`docs/architecture/overview.md`、`docs/design/control-console-ui-design.md`、`docs/design/ui-governance.md`。
- 2026-10-24 实施与自验证结果见上方「实施记录」。本机临时截图（`/tmp/zpet-*.png`）仅用于当次观感核对，不入 Git、不作长期证据；三档视口结论以任务正文记录的 DOM 几何与交互观察为准。
