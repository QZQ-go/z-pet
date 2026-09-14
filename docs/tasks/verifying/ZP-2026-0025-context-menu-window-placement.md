ID: ZP-2026-0025
Kind: bug
Priority: P1
Title: 桌宠右键菜单动态扩窗与定位
Owner: qzq
Created: 2026-09-14
Updated: 2026-09-14
Scope: host-windowing, context-menu, design
Source: user-request（右键菜单截图、脚边点击复现及后续局部验收）
Related: docs/design/context-menu-ui-design.md, docs/architecture/host-shell-windowing.done.md, docs/architecture/state/control-surface.done.md

# 桌宠右键菜单动态扩窗与定位

## 本次停靠点

2026-09-14 用户确认：“现在右键菜单位置没问题了，但是其他我尚不能验收”。用户要求先暂存提交，留下材料，之后续上。

- **菜单位置已获用户确认**；本轮不再继续调整定位策略。
- **其余交互与跨平台视觉尚未验收**，任务保留在 `verifying/`，不能标记为全部完成。
- 当前分支：`codex/interaction-blueprint-polish-v3`。本次为当前分支上的检查点提交，未要求推送。
- 下次从本文“后续验收顺序”继续，不需重新做一轮方案调查。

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

## 后续验收顺序

在真实 Tauri 开发实例中继续；有 1420 开发服务器时复用当前实例，避免重复执行开发启动器。无实例时用 `npm run dev:pet`。正式跨平台检查还需 Windows WebView 与 DComp 实例。

| 顺序 | 操作 | 观察点 | 当前结论 |
| --- | --- | --- | --- |
| 1 | 桌宠放在屏幕中部，在脚边/头部右键 | 菜单跟随触发点，屏幕有空间时不被旧窗口挤回身体 | 用户已确认本轮位置正常；不同位置可做回归抽查 |
| 2 | 打开、移开关闭、Escape、连续右键，观察开闭瞬间 | 桌宠不跳位、不缩放，菜单不闪现错误位置，既有反馈姿态自然 | 待人工验收 |
| 3 | 点击聊天、控制台、调整大小，再返回桌面；拖拽、隐藏/显示 | 动作一次触发，画布恢复，无残留透明挡鼠标区或错误窗口锚点 | 待人工验收 |
| 4 | 向左/上扩窗后关闭菜单并重启应用 | 下次启动恢复用户位置，临时菜单 frame 未被保存 | 自动化已覆盖监听；实机待验收 |
| 5 | 屏幕四角、Dock/任务栏附近、不同 DPI 显示器与负坐标屏幕 | 菜单完整、合理翻转，主体锚点稳定，跨屏后可继续操作 | 几何用例已覆盖部分；实机待验收 |
| 6 | Windows DComp 右键、关闭、切换其它窗口 | host/native z-order 恢复，菜单无穿透，DPI/尺寸确认不会超时 | 未实机验证 |

若失败，先记录点击点、屏幕工作区、DPR、菜单方向、开闭阶段及复现步骤，再定位；可检查本机诊断类别 `context-menu-placement-failed` / `window-layout-sync-failed`。当前 WebView 尺寸确认预算为 250ms，超时会取消菜单，不会显示旧的裁切结果；真实平台延迟尚未测量。

剩余潜在边界：屏幕工作区小于整个菜单、窗口管理器对跨显示器窗口重新定标、外部窗口在菜单打开期间修改 petScale。不能因已有模拟用例就宣称这些边界已验收。原有失焦保留菜单/指针离开延迟关闭的策略也需以实测判断是否适合当前扩窗形态。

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

DComp 现有 `src/shell/native-pet-surface-spike.ts` 将 native 右键屏幕坐标转给 WebView `openContextMenuAt()`，所以也会走本轮放置逻辑。部分历史架构文档的“右键只打开控制台”描述已漂移，后续 DComp 验收时应一起核对；不能把旧 TrackPopupMenu 调研当成现行实现。
