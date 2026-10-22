ID: ZP-2026-0134
Kind: feature
Priority: P2
Title: 聊天状态提示按对象分流与输入区降噪
Owner: qzq
Created: 2026-10-22
Updated: 2026-10-22
Scope: chat-ui, status-feedback, context-budget
Source: user-request（在 03a237f6 的提示清理基础上统一聊天状态呈现）
Depends-On: -
Related: docs/tasks/done/ZP-2026-0118.5-context-budget-user-feedback.md, docs/tasks/doing/ZP-2026-0018-companion-chat-foundation.md

# 聊天状态提示按对象分流与输入区降噪

## 背景与目标

`03a237f6` 移除了未经验证模型的常驻提示。本任务继续收敛聊天窗口状态呈现：正常输入时保持低噪音，阻断发送的问题保留在 composer；文件助理状态归入 `+` 菜单，上下文裁剪状态跟随对应用户轮次，演示身份并入模型入口。

- 正常进入聊天时，composer 不显示后台检查、能力摘要、演示说明或上下文提示。
- composer 仅显示当前发送阻断原因与必要恢复操作；同一时刻只呈现最高优先级的一项。readiness 阻断时暂不显示附件错误；恢复 ready 后，仍存在的附件错误重新出现。隐藏提示不得清除附件 draft notice、附件或草稿，也不得改变原发送门禁。
- readiness 正在检查、文件助理自动检查或路由切换检查时，不展示检查中说明；发送仍受现有 readiness 状态门控。
- 不改变 readiness 判定、模型路由、文件选择与权限、上下文裁剪算法、消息 metadata 或持久化格式，不引入依赖。

## 实施范围

### 1. 收敛 composer 状态与演示身份

修改 `src/chat/pet-chat-layout.ts`、`src/chat/pet-chat-app.ts`、`src/styles/chat.css`：

- 移除 composer 内的 `contextBudgetHtml` 插槽和独立本地预览 / 演示说明行；删除 `PetChatLayoutModel` 中不再需要的 `isLocalPreview`、`localPreviewText`、`contextBudgetHtml` 以及无消费者 CSS。
- readiness 为 `checking` 时隐藏状态文案，但保留禁用发送与提交前校验；阻断状态仍显示原因及“配置 AI / 重试”等现有恢复操作。隐藏只在 layout 层按状态分支实现，不清空 `readinessMessage` 数据——该数据仍驱动 textarea placeholder 与空态文案，清空会造成闪变。接受 checking 期间“发送禁用且无说明”的短暂窗口；凭据读取失败仍落入现有 blocked 文案与恢复操作。textarea placeholder 不重复 readiness 文案，草稿行为不变。
- readiness 阻断与附件错误按单一可见提示优先级呈现：阻断时仅显示 readiness；恢复 ready 后如附件问题仍存在，再显示附件错误。
- 演示模型标签显示“演示模式 · 本地离线”；浏览器无真实 responder 时显示“本地模拟 · 未连接 AI”。这两种身份披露优先于一切模型标签来源——已选模型名、会话 `modelSelection`、宿主传入的 `options.modelLabel`——不能被其中任何一个覆盖。保留每条演示回复已有的“【演示回复】”披露，不增加常驻说明。

### 2. 将文件助理能力状态迁入 `+` 菜单

修改 `src/chat/pet-chat-assistant-controller.ts`、`src/chat/pet-chat-layout.ts`、`src/chat/pet-chat-app.ts`、`src/styles/chat-assistant.css`：

- 保留 `setRoute()` 检查及 `capabilityRevision` 防止旧路由结果覆盖的行为。自动初始检查和路由切换检查无文案、无占位；切换路由时静默清除旧路由的不可用结果，避免新检查期间展示错误模型的原因。
- 将 `assistantCapabilityHtml` 插槽移入 `#pet-chat-attachment-menu`。只有当前路由已确认不可用时才显示原因和“重新检查”；可用或自动检查中不显示内容、不占位。
- 菜单项顺序固定为“添加图片”→ 原因说明与“重新检查”→“选择文本文件”→“选择目录”。原因说明用普通文本呈现，不使用 `role="status"` 等实时区域语义，避免嵌套在 `role="menu"` 中造成播报混乱；重检操作须是 `role="menuitem"`，由现有方向键、Home / End 导航遍历。打开菜单时初始焦点仍为“添加图片”，不因原因和重检项的存在而改变。
- 同一路由手动重检时保留上一次不可用原因和菜单位置；忙碌态保持重检项可聚焦，以 `aria-disabled="true"`、`aria-busy="true"` 表达状态并在处理器中阻止重复执行，避免原生禁用控件导致焦点丢失。检查失败后恢复可操作状态。
- 检查结果变为可用、导致原因和重检项撤下时，菜单保持打开并将焦点移到“选择文本文件”菜单项；若该项不可用则移到首个可用菜单项，若菜单已关闭则焦点回到 `+` 触发器。不得让焦点落到 `body` 或隐藏节点。
- 文件助理不可用不阻断普通聊天、图片入口或空间入口。本次不改变 `canChooseResource()`、文件 / 目录选择、权限模式或实际文件任务错误链路。

### 3. 将上下文预算提示绑定到用户轮次

修改 `src/chat/pet-chat-app.ts`、`src/chat/pet-chat-context-budget-feedback.ts`、`src/chat/pet-chat-layout.ts`、`src/styles/chat.css`：

- 在消息 HTML 中，将提示插入 `getLatestContextBudgetMessage()` 对应的用户消息之后、该轮工作过程之前；按用户消息 ID 提供稳定插槽。仍只使用最近有效用户轮次的实际装配结果，不为旧轮次补算，不新增会话消息、模型输入或持久化字段。
- `onContextBudget` 只更新对应消息插槽，不重建消息列表或提示节点；保留 expanded / dismissed 窗口状态、展开、忽略、Escape 收起和重开恢复行为。忽略后保留占位节点（与 ZP-2026-0118.5 在 composer 处的既有行为一致），不因忽略移除节点或塌陷高度，避免消息区阅读位置跳动。完整 render 后如提示控件原本有焦点，应恢复到该轮对应的 summary / dismiss 控件。
- 详情样式改为用户消息下方的轻量行内展开区，与右侧用户轮次对齐；窄窗口自然换行，不覆盖用户消息或回复。
- 明确并验证消息滚动策略：提示插入前位于底部时继续跟随最新消息；用户主动回看历史时保留可见阅读锚点。插入、展开、忽略和流式回复不得抢输入焦点或产生意外滚动跳变。
- 消息区是 `role="log"` / `aria-live="polite"`。为新提示定义单次、可理解的辅助技术播报方式，避免嵌套实时区域造成重复播报。

## 测试与视觉验收

扩展现有测试与开发 fixture，不另建展示页：

- `src/chat/pet-chat-assistant-controller.test.ts`：自动检查无文案；同路由重检保留原因且 busy；路由切换清旧结果；迟到结果不能覆盖新路由；可用结果撤下重检项时焦点按规则迁移。
- `src/chat/pet-chat-assistant-app.test.ts`：composer 不再出现 capability 行；菜单关闭时原因不可见，打开后才显示；打开菜单初始焦点仍为“添加图片”；重检项参与键盘导航；busy 与成功结果期间菜单开合、焦点不丢失；普通聊天和图片入口仍可用。
- `src/chat/pet-chat-context-budget-feedback.test.ts`：提示跟随正确用户消息且位于工作过程之前、不在 composer；连续轮次、重开、展开 / 忽略（忽略后保留占位）、流式节点身份、焦点和滚动位置受控。分别断言贴底跟随及回看历史时保留可见锚点。
- `src/chat/pet-chat-app.test.ts`、`src/chat/pet-chat-bootstrap.test.ts`、`src/chat/pet-chat-readiness.test.ts`：覆盖 readiness 检查静默但发送仍门控；已有附件错误在 readiness 阻断期间只显示 readiness、恢复 ready 后重新显示错误；附件与草稿保留；演示身份披露优先于已有模型标签；浏览器无 responder 时显示正确标签。
- 在 `src/chat/pet-chat-assistant-fixture.ts` 与 `src/chat/pet-chat-bootstrap.ts` 现有开发 fixture 白名单中加入 `status-notices`。该场景注入固定的 unavailable capability 结果及有效 route，并给有效用户消息设置 `metadata.contextBudget: 'summarized'`；使用本地内存配置和固定 responder，不请求真实 provider、不选择真实文件、不读取本机配置。通过 `?view=chat&assistantFixture=status-notices` 检查同一 fixture 的菜单关闭与打开状态。

先运行聚焦测试：

```sh
npx vitest run src/chat/pet-chat-assistant-controller.test.ts src/chat/pet-chat-assistant-app.test.ts src/chat/pet-chat-context-budget-feedback.test.ts src/chat/pet-chat-app.test.ts src/chat/pet-chat-bootstrap.test.ts src/chat/pet-chat-readiness.test.ts src/styles-chat.test.ts src/styles.test.ts
```

使用真实 `?view=chat` 和隔离的 `?view=chat&assistantFixture=status-notices`，在 `1100x760`、`820x620`、`560x420` 检查：

- 正常状态和自动检查期间 composer 无提示、无布局跳动；readiness 阻断及附件恢复提示符合优先级。
- 文件助理原因只在打开的 `+` 菜单出现；重检和键盘焦点正确。
- 上下文提示位于正确用户轮次，展开 / 忽略不遮挡消息、不抢焦点、不造成意外横向溢出或滚动跳变。
- 未配置和附件阻断仍提供恢复入口，演示身份明确，主操作在窄窗口完整可达。

记录实际 URL、viewport、DPR、DOM / overflow 指标和观察结果；截图只留本机，不提交 Git。E2E 默认只验 WebView，不增加 DComp 门禁。最终通过 `npm test`、`npm run build`、`npm run docs:check`。

## 文档回填

- 更新 `docs/design/chat-window-ui-design.md` 与 `docs/design/INDEX.md`：普通 composer 状态、阻断提示例外、文件助理菜单内反馈、演示身份位置、上下文提示所在轮次及焦点 / 滚动规则。
- 更新 `docs/product/AI桌宠聊天产品说明.md` 的上下文提示位置，保留预算与持久化事实。
- 更新 `docs/product/桌宠助理产品说明.md`、`docs/architecture/ai/companion-assistant-workspace.done.md`：组件故障或路由不支持时，相关文件入口仍明确说明原因；普通聊天 composer 不常驻文件助理能力状态。
- 删除代码中描述旧插槽行为的注释；不改写 `docs/tasks/done/` 中的历史验收记录。

## 非目标

- 不更改 AI readiness 判定、模型路由、发送禁用条件、文件 / 目录权限和实际选择行为。
- 不更改上下文裁剪算法、请求组装、消息 metadata、历史结构或持久化格式。
- 不新增状态条、消息、展示页、依赖或 DComp 验收门禁。

## 验收标准

- 正常聊天、readiness 检查和文件助理自动检查期间，composer 不显示后台状态说明。
- readiness 阻断时只显示阻断原因及修复操作；恢复后仍存在的附件错误重新出现，草稿、附件和发送门禁保持正确。
- 文件助理原因仅在 `+` 菜单打开时可见；打开菜单初始焦点仍为“添加图片”，重检可用键盘访问，忙碌与结果切换期间焦点可预测且不丢失。
- 演示与浏览器本地模拟身份在模型入口明确披露，不能被会话模型名覆盖；每条演示回复继续保留“【演示回复】”。
- 上下文提示只关联最近有效用户轮次，插在该轮消息与工作过程之间，流式更新、展开、忽略、重开及滚动行为正确，不增加模型输入或持久化字段。
- 真实页面三档尺寸、聚焦测试、`npm test`、`npm run build` 与 `npm run docs:check` 全部通过。

## 已完成实现

- composer 只保留就绪阻断类提示：`readiness` 为 `checking` 时按状态分支静默渲染，但保留 `readinessMessage` 数据继续驱动 placeholder 与空态，发送与提交前校验不变；`blocked` 时才显示原因与「配置 AI / 重试」。附件问题与就绪阻断按单一优先级呈现，阻断期间由 layout 让位，草稿 / 附件数据与发送门禁都不受影响。
- 演示与浏览器本地模拟身份并入模型入口：`演示模式 · 本地离线`、`本地模拟 · 未连接 AI` 优先于已选模型名、会话 `modelSelection` 和 `options.modelLabel`；删除 `isLocalPreview` / `localPreviewText` / `contextBudgetHtml` 插槽与 `.pet-chat-composer__preview` 样式。
- 文件助理能力状态迁入 `#pet-chat-attachment-menu`：菜单顺序为「添加图片 → 原因与重新检查 → 选择文本文件 → 选择目录」；原因是普通文本（无 `role="status"`），重检项是 `role="menuitem"` 并参与方向键 / Home / End 导航，打开菜单的初始焦点仍是「添加图片」。自动检查与路由切换检查静默且不占位，切换路由立即撤下旧结果，迟到结果仍被 `capabilityRevision` 拒绝。同路由手动重检保留原因与菜单位置，忙碌态用 `aria-disabled` / `aria-busy` 表达并在处理器中阻止重复执行，失败后恢复可操作状态。重检结果变为可用而撤下原因时菜单保持打开并把焦点移到「选择文本文件」，该项不可用时移到首个可用菜单项，菜单已关闭则回到 `+` 触发器。
- 忙碌态改为就地更新原因文本与重检项属性：替换节点会让点击事件目标脱离菜单，外层「点击外部」判定会把这次点击当成外部点击并关掉 `+` 菜单。
- 上下文预算提示改为按用户消息 ID 的稳定插槽，插在该轮消息之后、工作过程之前；`onContextBudget` 只按签名更新对应插槽，不重建消息列表。忽略保留占位节点与高度，`expanded` / `dismissed` 仍按轮次窗口内保存；提示位于消息区 `role="log"` / `aria-live="polite"` 内且不再嵌套实时区域，插入一次由该区域播报一次。展开改为用户消息下方的行内区域（不再绝对定位浮层），贴底时继续跟随最新消息，回看历史时保留可见阅读锚点。
- 开发 fixture 增加 `status-notices`：内存 AI 配置提供有效 route，固定 `capability` 返回不可用，最近有效用户轮次带 `metadata.contextBudget: 'summarized'`，该轮另配一条已完成工作记录用于检查插入位置；不请求真实 provider、不选择真实文件、不读取本机配置。

## 验收证据

2026-10-22 在任务分支 `codex/0134-chat-status-notice-routing`（基线 `dev` 的 `c34d0e1a`）完成实现与验收：

- 聚焦测试：`npx vitest run src/chat/pet-chat-assistant-controller.test.ts src/chat/pet-chat-assistant-app.test.ts src/chat/pet-chat-context-budget-feedback.test.ts src/chat/pet-chat-app.test.ts src/chat/pet-chat-bootstrap.test.ts src/chat/pet-chat-readiness.test.ts src/styles-chat.test.ts src/styles.test.ts` 通过（291 项）。
- 全量 `npm test`：362 个测试文件通过，4835 项通过、1 项跳过；`npx tsc --noEmit` 通过。
- 浏览器（本机 Ego Lite，DPR 1，Vite dev `http://127.0.0.1:1420`）。隔离 fixture `?view=chat&assistantFixture=status-notices` 在 1100×760 / 820×620 / 560×420 三档的一致观察：页面与消息区横向溢出均为 0；composer 内就绪 / 附件 / 预览提示为 0 条、无预算插槽；能力原因与重检项都在关闭的 `+` 菜单内且菜单外无同内容行；预算提示计数 1、位于 `role="log"` 内、插槽 ID 等于最近有效用户消息、紧跟该用户消息且位于该轮工作过程之前、右侧与用户气泡对齐、无嵌套实时区域；展开区 `position: static`，不覆盖用户消息与回复，焦点仍在输入框；Escape 收起并聚焦提示入口；忽略后节点保留、高度不变、阅读锚点保持、焦点回到输入框；三档都保持贴底跟随。`+` 菜单键盘顺序为「添加图片 → 重新检查 → 选择文本文件 → 选择目录」（End / Home 到首尾），手动重检期间原因保留、`aria-busy` / `aria-disabled` 生效、焦点留在重检项且菜单保持打开，结果返回后恢复可操作状态；重检变为可用时菜单保持打开、焦点移到「选择文本文件」。
- 真实 `?view=chat`（浏览器）：就绪阻断显示「尚未配置或启用 AI 连接 + 配置 AI」且为唯一 composer 提示；选择图片并输入文字后草稿与附件保留、附件提示在阻断期间不显示；`+` 菜单图片入口可用、文件 / 目录禁用（仅桌面版），无能力行；三档尺寸下「配置 AI」、发送和模型入口都在视口内且无溢出。`?view=chat&demo=1` 的模型入口显示 `演示模式 · 本地离线`，无预览行。fixture 中在就绪状态下加入不支持的图片草稿时，附件恢复提示成为唯一 composer 提示。
- 截图仅本机保留：`/tmp/zp-0134-notice-visible-1100.png`、`/tmp/zp-0134-menu-open-1100.png`、`/tmp/zp-0134-fixture-{1100,820,560}.png`、`/tmp/zp-0134-real-blocked-{1100,820,560}.png`、`/tmp/zp-0134-attachment-notice-1100.png`，不入 Git，也不承诺长期可访问。E2E 默认只验 WebView，不增加 DComp 门禁。

## 收尾记录

范围与非目标都与任务一致：未改 readiness 判定、模型路由、发送禁用条件、文件 / 目录权限、上下文裁剪算法、消息 metadata 与持久化格式，未新增状态条、展示页或依赖。长期事实已回填 [聊天窗口 UI 设计](../../design/chat-window-ui-design.md)、[设计索引](../../design/INDEX.md)、[AI 桌宠聊天产品说明](../../product/AI桌宠聊天产品说明.md)、[桌宠助理产品说明](../../product/桌宠助理产品说明.md) 与 [助理空间架构](../../architecture/ai/companion-assistant-workspace.done.md)。
