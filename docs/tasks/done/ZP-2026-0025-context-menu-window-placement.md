ID: ZP-2026-0025
Kind: bug
Priority: P1
Title: 桌宠右键菜单动态扩窗与定位
Owner: qzq
Created: 2026-09-14
Updated: 2026-09-15
Scope: host-windowing, context-menu, design
Source: user-request（右键菜单截图、脚边点击复现及后续局部验收）
Related: docs/design/context-menu-ui-design.md, docs/architecture/host-shell-windowing.done.md, docs/architecture/state/control-surface.done.md

# 桌宠右键菜单动态扩窗与定位

## 收尾记录

2026-09-15：用户确认 Windows 修复有效、已实测且链路正常，同意关闭任务。结合此前 macOS 人工验收和本轮 Windows WebView 回归，任务移入 `done/`。

- **macOS 侧验收完成**：菜单位置、开闭行为、菜单动作衔接、重启位置恢复、屏幕边界均未见问题。
- **Windows WebView 验收完成**：修复文本大小叠加造成的比例偏差；Agent 已验证原生鼠标右键、菜单定位/关闭/连续打开、调整大小和控制台入口，用户随后确认实际交互链路正常。
- **DComp 按用户明确要求跳过**：后续没有专门说明时，E2E 只走 WebView，不以 DComp 验收阻塞交付；约定已写入根 `AGENTS.md`。
- 当前分支：`codex/interaction-blueprint-polish-v3`；本轮 Windows 修复尚未提交。
- 收尾复查未发现阻塞关闭的代码问题。长期结论已回填 Host Shell 架构，任务索引和引用同步到 `done/`。
- Windows 不同 DPI 跨屏仍是未实测的覆盖边界，本机两台显示器均为 150%；后续有环境或具体问题时补测，不作为本次任务未完成项。

历史：2026-09-14 用户先确认“菜单位置没问题，其他尚不能验收”，任务做检查点提交后暂存。

## 已选方案与实现

保留主 WebView 内的自定义菜单，按“桌宠 idle 画布 + 菜单实际尺寸及阴影”的联合范围动态扩展透明窗口。触发点右下方能放下时，菜单距光标 `6 logical px`；只有触及所在显示器工作区边缘时才向左或向上展开。

打开流程：

1. 将触发点结合 Tauri 窗口原点和 scale factor 换算为物理屏幕坐标，读取该点所在显示器的 work area。
2. 菜单先参与 DOM 测量但保持不可见。当前样式实测为 `166 × 220 CSS px`，实现使用实际测量值，不写死该尺寸。
3. 以屏幕工作区决定方向，计算不对称窗口合同；每次都从 idle 画布重建，避免重复右键累积 padding。
4. 保持主体框锚点的屏幕位置，按请求顺序执行菜单扩窗和恢复。菜单尺寸变化期间，CSS 根据实际 viewport 插值主体局部偏移，避免 grid 居中把桌宠拖走。
5. 等待原生写入及 WebView 尺寸确认，再读取实际窗口原点，把保存的屏幕菜单点换回新局部坐标，显示菜单并触发既有右键反馈姿态。

关闭流程：使未完成的打开请求失效，隐藏菜单，恢复普通布局。聊天、控制台、隐藏、退出及 resize 入口在原生菜单画布恢复后继续，避免读取到临时窗口几何。临时扩窗/恢复期间的 move 事件不写入启动位置；隐藏窗口、Escape、DPI 变化也会清理菜单会话。

仅在不具备原生扩窗能力的浏览器预览中，仍按当前 viewport 做位置约束。普通 resize 预览沿用原来的路径，只有菜单占有画布期间才串行化窗口写入。

## 根因与已排除的修法

修复前 idle 窗口在 scale 1 下为 `392 × 512`（safe inset 为 `36px`），菜单模式只是改为固定的 `464 × 584`（`72px`）。脚边右键后，这个固定窗口仍装不下菜单，viewport clamp 会把菜单推回身体上。

此外，原先 `syncUi()` 内的窗口 resize 未被等待，旧 `clientX/Y` 在窗口移动后被当成新窗口坐标使用。第一版只补了固定的 `36px` 位移并延后再次 clamp，用户实测仍失败；该办法已替换。不要恢复“固定加 36px”或“在旧窗口上先 clamp 再重定位”的方案。

## 代码入口

| 文件 | 本轮职责 |
| --- | --- |
| `src/pet-app/control-surface-menu.ts` | 工作区方向选择、阴影边距、菜单与 idle 画布的联合范围 |
| `src/pet-app/control-surface.ts` | 隐藏测量、打开请求取消、等待布局、屏幕坐标重基准、关闭恢复及动作衔接 |
| `src/pet-app/window-layout-sync.ts` | 自定义布局合同、主体点锚定、菜单期间原生 frame 写入串行化 |
| `src/pet-app/scale-style.ts`、`src/styles/pet-stage.css` | 不对称画布内的主体定位及 viewport 过渡；移除该模式下的对称 padding |
| `src/pet-app.ts` | 将布局合同和过渡参数传给样式应用层 |
| `src/shell/pet-window.ts` | 按屏幕物理点获取 work area；尺寸相同但锚点偏移变化时仍移动窗口 |
| `src/pet-app/window-listeners.ts` | 跳过临时菜单位置持久化，隐藏/DPI 变化时清理菜单 |
| `src-tauri/src/platform/windows_webview.rs`、`windowing.rs`、`src-tauri/src/lib.rs` | Windows 画布 rasterization scale 与原生 DPI 对齐，页面加载和跨屏 DPI 事件接线 |

## 已有验证证据

2026-09-14：

- `npm test`：203 个测试文件、2,056 项测试通过。
- `npm run build`：通过（包含 TypeScript 检查）。
- `npm run docs:check`、`npm run check:submodules`：检查点提交前均通过。
- 几何用例覆盖脚边下方有空间、真正的屏幕底部/右侧翻转、向上扩窗的主体锚点与重复打开不增长。
- 控制面与窗口 mock 联调用例覆盖 1×/2×、负屏幕坐标、原生写入完成前不显示菜单、查询途中取消、原生写入途中关闭后恢复，以及相同尺寸下的锚点移动。
- 位置监听用例覆盖临时菜单 frame 不保存为下次启动坐标，普通移动仍能保存。
- ego-browser 在 `http://localhost:1420/` 检查 `1470 × 802` 和 `390 × 740`（后者 DPR 2）菜单边界：无横纵文档溢出，菜单实际尺寸 `166 × 220`。
- 浏览器真实 CSS 布局检查：viewport 从 `392 × 512` 到 `392 × 716`，主体局部 y 从 `36` 到 `240`，与模拟窗口原点 `-204` 的移动相抵；关闭前保持 y=240，viewport 缩回后恢复 y=36，全程文档溢出为 0。
- 上一项只证明 DOM/CSS 与几何合同一致，**不等同于原生窗口动画或 Windows 实机通过**。截图 API 多次失败，未取得有效视觉截图。桌面自动化未能绑定当前裸二进制开发实例，未完成原生端到端验收。
- 用户随后实测确认菜单位置已正常；未确认其余行为。

2026-09-15：

- 用户在 macOS 真实开发实例人工验收通过：脚边/头部右键位置跟随、打开/移开关闭/Escape/连续右键的开闭行为、聊天/控制台/调整大小/拖拽/隐藏显示动作衔接、向左/上扩窗后重启位置恢复、屏幕四角与 Dock 附近及不同 DPI 边界。未见跳位、缩放、菜单闪现、残留透明挡鼠标区或启动位置保存异常。
- 此时 Windows 尚未测试；随后本机失败调查与修复见下节。

## Windows 文本缩放回归（2026-09-15）

本机显示器缩放为 150%，Windows `TextScaleFactor` 为 110。修复前 WebView DPR 是 `1.6500000953674316`，Tauri `scaleFactor` 是 `1.5`。当前 petScale 0.75 的原生画布为 `468 × 603 physical px` / `312 × 402 logical px`，WebView 实际只有 `284 × 366 CSS px`；右键事件能够到达，但扩窗和恢复都会产生 `Menu viewport did not reach the requested size`，菜单随之取消。相同偏差也使光标物理位置转 CSS 命中坐标不准确。

单独调用 `set_zoom(1.0)` 后 DPR 仍为 1.65，排除了普通页面 zoom；WebView2 的 rasterization scale 才是叠加文本大小的层。最终由 `src-tauri/src/platform/windows_webview.rs` 在页面加载时建立画布 DPI 合同，并通过 `windowing.rs` 的原生 DPI 事件维护。仅处理 `main` 和 `pet-resize-editor`，没有修改系统文本大小、Tauri capability 或 macOS 菜单算法；现有 `webview2-com 0.38.2` 传递依赖提升为 Windows 直接依赖，未升级包。

验证入口是 `npm run dev:pet` 启动的真实 Windows Tauri/WebView2，页面 `http://localhost:1420/`。临时通过本机 CDP 读取几何和截图，另用 DPI aware Win32 鼠标输入确认原生点击穿透链路；不是纯浏览器 mock。

- 修复后同一台机器、同一组系统设置下，DPR = Tauri scaleFactor = `1.5`，idle viewport 为 `312 × 402`。
- Win32 原生鼠标右键 `(604, 656 physical px)` 到达主窗口 `(155, 240 CSS px)`，菜单成功显示，无 placement 错误。
- WebView 输入回归覆盖头部 `(155, 130)`、脚边 `(155, 335)`、身体 `(155, 240)`：菜单均在触发点右下 `6px` 出现，主体屏幕锚点不变，Escape 后恢复原窗口位置和尺寸。重复打开和指针离开关闭正常。
- 身体菜单打开时 viewport `346 × 484`，菜单 rect `(161, 246, 165.33, 219.33)`；截图确认菜单完整可见，文档横纵 overflow 均为 0。截图与 JSON 仅存本机 `local/windows-menu-qa/`，不提交。
- `调整大小` 首次打开 `?view=pet-resize-editor`：viewport `464 × 692`、DPR `1.5`、原生尺寸 `696 × 1038`，overflow 为 0；Escape 取消后主桌宠可见。
- `打开控制台` 正常，控制台 DPR 仍为 `1.65`，确认工具窗口保留 Windows 文本缩放。
- `npm test`：204 文件、2,065 项通过，3 项跳过；`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过。
- Windows Rust 开发构建通过；`cargo test --lib platform::windowing::tests`：10 项通过。原生线程、页面加载时序、DPI 事件和依赖兼容性只读审查无阻塞发现。

用户随后人工复验确认：“修复有效，我已经测试过了，链路正常”，并同意将任务收进 done。当前两台显示器均为 150% DPI，未实测不同 DPI 跨屏；该路径由原生 `ScaleFactorChanged` 接线，作为后续可补充的覆盖边界保留，不阻塞本次关闭。DComp 本轮不验证且不作为验收门禁。

## 验收范围与结论

macOS 侧已于 2026-09-15 人工验收通过；Windows WebView 完成上述 Agent 回归及用户交互链路复验。下表保留具体场景的证据范围，未逐项确认的 Windows 边界不推定为已经实测。DComp 按用户要求跳过。

| 顺序 | 操作 | 观察点 | 当前结论 |
| --- | --- | --- | --- |
| 1 | 桌宠放在屏幕中部，在脚边/头部右键 | 菜单跟随触发点，屏幕有空间时不被旧窗口挤回身体 | macOS 人工验收通过（2026-09-15） |
| 2 | 打开、移开关闭、Escape、连续右键，观察开闭瞬间 | 桌宠不跳位、不缩放，菜单不闪现错误位置，既有反馈姿态自然 | macOS 人工验收通过（2026-09-15） |
| 3 | 点击聊天、控制台、调整大小，再返回桌面；拖拽、隐藏/显示 | 动作一次触发，画布恢复，无残留透明挡鼠标区或错误窗口锚点 | macOS 人工验收通过（2026-09-15） |
| 4 | 向左/上扩窗后关闭菜单并重启应用 | 下次启动恢复用户位置，临时菜单 frame 未被保存 | macOS 人工验收通过；自动化已覆盖监听 |
| 5 | 屏幕四角、Dock/任务栏附近、不同 DPI 显示器与负坐标屏幕 | 菜单完整、合理翻转，主体锚点稳定，跨屏后可继续操作 | macOS 人工验收通过（2026-09-15） |
| 6 | Windows DComp 右键、关闭、切换其它窗口 | host/native z-order 恢复，菜单无穿透，DPI/尺寸确认不会超时 | 2026-09-15 按用户要求跳过，不作为验收门禁 |

后续若出现新回归，先记录点击点、屏幕工作区、DPR、菜单方向、开闭阶段及复现步骤，再另建任务关联本文；可检查本机诊断类别 `context-menu-placement-failed` / `window-layout-sync-failed` / `pet-canvas-scale-sync-failed`。当前 WebView 尺寸确认预算为 250ms，本机回归未再出现超时；本轮没有采集跨平台延迟分布。

覆盖限制：屏幕工作区小于整个菜单、Windows 不同 DPI 跨屏重新定标、外部窗口在菜单打开期间修改 petScale，没有完整的组合实测证据，也未发现新的已知故障。这些边界保留供后续回归参考，不转成当前任务的待办。原有失焦保留菜单/指针离开延迟关闭策略维持现状。

## 调研结论保留

| 候选 | 好处 | 代价 / 本轮决定 |
| --- | --- | --- |
| 动态扩展主窗口 | 复用菜单视觉、生命周期和动作；可在光标附近显示 | 需要屏幕坐标、主体锚点与异步事务；本轮已实施 |
| 独立 popup WebViewWindow | 菜单与主体窗口范围解耦 | 增加焦点、owner、跨 DPI 和窗口回收复杂度；保留备选，未开展 PoC |
| 原生 NSMenu / TrackPopupMenu | 系统负责菜单承载与边缘行为 | 视觉分叉；Windows 菜单跟踪可能引入模态循环；未采用 |
| 自绘原生 popup | 原生承载且可定制外观 | 两个平台实现与维护成本高；未采用 |
| 桌宠退场/翻牌后显示菜单 | 可以避免桌宠姿态被菜单遮挡 | 改变产品心智，仍需解决定位和恢复；未采用 |
| 径向/横向菜单或主体碰撞规避 | 可以减少特定位置的遮挡 | 改动信息结构或让菜单远离触发点；未纳入本轮 |

本轮没有更换右键电话反馈模组，也没有实现“菜单绝不覆盖主体”的承诺。用户如对姿态仍不满意，应在位置验收基础上单独讨论反馈动作，不重新混入窗口坐标问题。

平台参考入口：[Tauri Menu API](https://v2.tauri.app/reference/javascript/api/namespacemenu/)、[Tauri Window API](https://tauri.app/reference/javascript/api/namespacewindow/)、[Apple NSMenu](https://developer.apple.com/documentation/appkit/nsmenu/popup%28positioning%3Aat%3Ain%3A%29)、[Microsoft TrackPopupMenu](https://learn.microsoft.com/en-us/windows/win32/menurc/using-menus)。Tauri window API 接受逻辑/物理位置类型；`outerPosition()`、Monitor work area 与 CSS 坐标不能混用。

DComp 现有 `src/shell/native-pet-surface-spike.ts` 将 native 右键屏幕坐标转给 WebView `openContextMenuAt()`，所以也会走本轮放置逻辑。DComp 调查线索与历史材料不构成本轮实机验证结论；仅在用户后续明确要求 DComp 工作时再核对对应实现与文档。
