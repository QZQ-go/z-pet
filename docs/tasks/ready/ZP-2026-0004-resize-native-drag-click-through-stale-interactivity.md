ID: ZP-2026-0004
Kind: bug
Priority: P2
Title: Resize Native Drag Leaves Click-through Temporarily Stale
Owner: qzq
Created: 2026-06-09
Updated: 2026-09-04
Scope: resize
Source: issue-migration
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/architecture/state/control-surface.done.md、docs/tasks/deferred/ZP-2026-0003-pet-resize-interaction-strategy-unification.md

# Resize Native Drag Leaves Click-through Temporarily Stale

> 当前判断：暂缓本轮修复，后续应按 native drag / click-through 状态同步问题处理；验证顺序见"后续修复方向"

## 现象

在主桌宠进入调整大小页面后：

- 如果没有拖拽桌宠，透明窗口穿透、后层窗口 hover 和 resize 控件点击都能正常工作。
- 如果聚焦点在桌宠上，并在调整大小页面里拖拽过桌宠，拖拽结束后透明窗口穿透会短暂失效。
- 失效时，后层窗口 hover 不可见，表现像主桌宠透明窗口仍处于 interactive 状态。
- 点击一下后层窗口后，hover 和其他穿透效果会恢复正常。

这个问题只在“进入 resize 编辑态 + 拖拽过桌宠”后出现；不拖拽桌宠不会触发。

## 已知上下文

当前 resize 编辑态的点击穿透策略是：

- Tauri 只能整体切换窗口 `setIgnoreCursorEvents(true/false)`。
- runtime 通过全局 cursor polling 计算窗口内坐标。
- control surface 只把桌宠主体、resize 控制面板窄列和角点报告为可交互区域。
- 保存 / 取消按钮已有控制面板窄列容错，当前可以点击，透明窗口也保留了一定穿透能力。

相关代码入口：

- `src/pet-app/control-surface.ts`
- `src/runtime/pet-runtime.ts`
- `src/shell/pet-window.ts`
- `docs/architecture/state/control-surface.done.md`

## 初步判断

这更像 native drag 结束后的交互状态没有被 Web 侧及时重新同步，而不是 DOM hit-test 本身的问题。

当前桌宠拖拽会调用宿主窗口能力：

```text
windowController.startDragging()
```

在 Tauri / WebView2 环境里，native window drag 期间和结束后，Web 侧不一定能可靠收到完整的 `mousemove` / `mouseup` / focus 事件序列。若 `dragTriggered`、`dragStartPosition` 或 resize pointer session 没有被及时清掉，runtime 的 `hasActivePointerGesture()` 会继续让窗口保持 interactive，于是后层窗口 hover 暂时被透明主窗口挡住。用户点击后层窗口后，系统焦点和后续事件促使状态恢复。

## 为什么本轮不直接修

看起来可以用 timeout/watchdog 在 `startDragging()` 后强制清理拖拽状态并刷新 interactivity，但这个方案有风险：

- `startDragging()` 的 Promise 不一定代表用户已经松手结束拖拽。
- 太早切回 click-through 可能影响 native drag 稳定性。
- 太晚清理只能缓解，不能保证所有 DPI / 焦点 / 多显示器场景都正确。
- resize 编辑态已经同时依赖透明窗口穿透、控制面板命中和拖拽，盲目加 timer 容易制造新的边缘问题。

因此这个问题应作为 native drag / click-through 状态同步问题单独处理，而不是夹在按钮命中修复里继续叠补丁。

## 后续修复方向

后续可以按下面顺序验证：

1. 在 resize 编辑态拖拽桌宠后，记录 `hasActivePointerGesture()` 中到底是哪一个状态仍为 true。
2. 观察 native drag 结束时 Web 侧是否收到 `mouseup`、`blur`、`focus` 或 Tauri focus changed 事件。
3. 如果只是 mouseup 丢失，可在 resize 编辑态增加受控的 native drag cleanup watcher，并只在确认窗口不再处于拖拽中后刷新 interactivity。
4. 如果 Tauri 无法暴露 drag end，则考虑在 resize 编辑态禁用桌宠本体拖拽，或把“移动桌宠”和“调整大小”拆成更明确的控制入口。

## 验收标准

- 进入 resize 编辑态后，不拖拽桌宠时透明留白仍能点击穿透。
- resize 控制面板、保存和取消按钮仍可 hover / click。
- 在 resize 编辑态拖拽桌宠并松手后，不需要额外点击后层窗口，后层窗口 hover 能自动恢复。
- 不能引入拖拽过程中窗口突然穿透、拖拽中断或保存 / 取消按钮再次点击穿透的问题。
