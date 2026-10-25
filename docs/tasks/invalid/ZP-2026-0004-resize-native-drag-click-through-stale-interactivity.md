ID: ZP-2026-0004
Kind: bug
Priority: P2
Title: Resize Native Drag Leaves Click-through Temporarily Stale
Owner: qzq
Created: 2026-06-09
Updated: 2026-09-26
Scope: resize
Source: issue-migration
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/architecture/state/control-surface.done.md、docs/tasks/deferred/ZP-2026-0003-pet-resize-interaction-strategy-unification.md、docs/tasks/verifying/ZP-2026-0002-windows-resize-slider-mvp-roadmap.md、docs/tasks/done/ZP-2026-0077-pet-click-through-hit-test-hardening.md

# Resize Native Drag Leaves Click-through Temporarily Stale

> 当前判断：前提已被后续架构取代，未单独修复即关闭归档（2026-09-26）；原因与重启条件见文末「归档记录」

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

## 归档记录（2026-09-26）

未单独实施修复，按"前提证伪"关闭并移入 invalid：

- 默认 resize 入口已于 2026-06-13 统一为独立 `pet-resize-editor`（见 [ZP-2026-0003](../deferred/ZP-2026-0003-pet-resize-interaction-strategy-unification.md) 与 control-surface.done.md）：主桌宠不再默认进入本任务描述的主窗口内联 resize 编辑态，该路径仅作为 `main-window-corner-handles-experiment` 显式 override 保留，不构成默认体验承诺。
- 独立编辑器已具备本任务"后续修复方向"第 3 条的受控清理：`src/resize-editor/app.ts` 的 pointer release grace（`RESIZE_EDITOR_POINTER_RELEASE_GRACE_MS`）与 `handleWindowBlur` 失焦去交互。
- [ZP-2026-0077](../done/ZP-2026-0077-pet-click-through-hit-test-hardening.md) 重构了本任务初步判断指向的 interactivity 同步机制（`syncInteractivityFromCursor` 请求代次 + watchdog 轮询），2026-09-26 原生拖拽与 resize 已通过用户人工验收。
- 维护者确认已在 Windows 实机测试当前默认 resize 流程，未再复现本任务描述的穿透短暂失效。

重启条件：若主窗口四角拉伸实验路径被重新提升为默认体验并复现同样症状，新建任务并在 Related 关联本任务。
