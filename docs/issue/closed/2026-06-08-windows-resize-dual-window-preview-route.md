# Windows Resize Dual-window Preview Route Issue

> 状态：closed（失败路线存档；当前不建议继续沿用）
> 日期：2026-06-08
> 关联开发文档：`docs/tasks/verifying/ZP-2026-0002-windows-resize-slider-mvp-roadmap.md`
> 关联架构：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/state/control-surface.done.md`
> 触发场景：Windows resize editor 为了兼顾透明空白点击穿透与保存 / 取消按钮可点击，尝试拆分为 preview 窗口与 controls 窗口

## 背景

Windows 透明桌宠窗口在 resize editor 中同时面临两个需求：

- 透明空白区域不应吞掉下面窗口点击。
- slider、保存、取消等控件必须可 hover、可点击。

曾尝试的路线是拆成两个 Tauri 窗口：

- `pet-resize-editor`：只渲染桌宠 preview 和 resize frame。
- `pet-resize-editor-controls`：只渲染 slider、百分比、保存、取消。

该路线的初始判断是：preview 窗口可以 click-through，controls 小窗可以保持交互，从而避开单个透明窗口无法同时 click-through 和按钮可点的问题。

## 实际暴露的问题

### 1. controls 初始化竞态

preview 窗口先 ready 后，主窗口会发 init payload；controls 小窗如果加载更慢，就可能错过第一次 init，表现为底部菜单完全不出现。

可以通过监听 controls boot 后补发 init 缓解，但这说明两个窗口已经需要额外同步协议。

### 2. controls 坐标不稳定

controls 初始位置按 overlay 或 init payload 推算时，容易和实际 preview 视觉位置不一致。截图中出现过：

- 菜单没有与桌宠脚底居中对齐。
- 菜单显示不全。
- 在 DPI / work area / Tauri 创建窗口修正后，初始推算坐标与实际窗口位置产生偏差。

可以通过 preview 渲染后再发一次 controls position 缓解，但这继续增加双窗口同步复杂度。

### 3. terminal 生命周期容易残留窗口

controls 窗口里点击取消时，如果只关闭当前窗口，preview 窗口会留在桌面上；主桌宠恢复后就会出现两个桌宠。

可以让主窗口收到 apply / cancel / close 后主动关闭 preview 和 controls 两个窗口，但这进一步要求所有 terminal 事件都必须由主窗口兜底处理。

### 4. preview click-through 与拖拽互相拉扯

如果 preview 永久 click-through，用户无法拖拽桌宠 preview。

如果 preview 在桌宠可见区域变为可交互，又需要动态检测 cursor 与视觉区域，重新引入之前单窗口路线的 click-through 切换复杂度。

### 5. preview 与 controls 没有原生绑定关系

这是最终判定该路线不适合作为主路的关键原因。

用户拖动 preview 窗口时，controls 小窗不会天然跟随，会留在原地。可以继续监听 preview move 事件再移动 controls，但这会带来：

- 同步延迟；
- DPI 坐标换算风险；
- move 事件丢失或频率不足；
- always-on-top 层级与焦点问题；
- terminal 关闭顺序问题；
- 用户看到 preview 与 controls 短暂分离。

这说明该路线本质上是在用事件模拟一个原生窗口组合，而 Tauri 当前并没有提供足够强的父子/附属窗口绑定来保证这种组合稳定。

## 结论

`pet-resize-editor` preview + `pet-resize-editor-controls` controls 的双窗口 preview 路线不建议继续作为 Windows resize editor 主路推进。

它并非绝对不可实现，但需要持续维护一套窗口同步协议。每修一个可见问题，都会增加新的同步、坐标、生命周期或焦点边界，整体风险高于收益。

## 推荐后续方向

更稳的路线应满足一个原则：**永远只有一个桌宠实例在桌面上**。

建议后续探索：

1. 不再创建额外 preview 桌宠窗口。
2. 主桌宠窗口自己进入 resize 编辑态，继续承载唯一桌宠显示和拖拽。
3. 只保留一个轻量 controls 小窗，承载 slider、百分比、保存、取消。
4. controls 小窗跟随主桌宠窗口位置，而不是跟随另一个 preview 窗口。
5. 进入 resize 时可临时扩大主桌宠窗口 envelope，slider 只改 CSS scale；保存时再一次性应用最终 native window size。

这条方向让拖拽、透明区域点击穿透和桌宠生命周期回到主桌宠窗口已有机制中，controls 只是附属工具窗；即使 controls 出问题，也不会产生两个桌宠或 preview / controls 分离。

## 防复发检查点

后续 Windows resize editor 方案评审时，应先回答：

- 是否会在桌面上同时存在两个桌宠视觉实例？
- 控件窗口是否依赖另一个可拖动窗口的 move event 才能保持贴合？
- terminal event 是否必须跨多个窗口同步关闭？
- DPI / work area 修正后，控件位置是否仍由真实当前窗口位置驱动？
- 透明空白透传是否重新引入动态整窗 click-through 切换风险？

如果答案显示需要维护复杂的多窗口同步协议，应优先回到单桌宠实例路线。
