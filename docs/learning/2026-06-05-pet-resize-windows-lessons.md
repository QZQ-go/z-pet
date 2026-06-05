# 桌宠 Windows resize 闪烁与裁切复盘

## 适用场景

Windows 环境下调整桌宠大小时出现以下问题：

- 拖拽缩小时窗口边界闪烁、回弹或裁切桌宠图片。
- 拖拽放大时宠物、边角框或底部保存 / 取消工具条被窗口边界裁掉。
- macOS 同类交互稳定，但 Windows 同步窗口尺寸时不稳定。
- 多次尝试在同一个主桌宠透明窗口内修补 resize 行为后，问题从“闪烁”转移到“裁切 / 控件隐去 / 边界计算复杂化”。

进入实现前先读当前事实来源：

- `docs/architecture/host-shell-windowing.done.md`
- `docs/architecture/assets/pet-asset-geometry-boundary.done.md`
- `docs/design/resize-bottom-toolbar-design.md`
- `docs/learning/2026-04-14-pet-resize-macos-lessons.md`
- `docs/learning/2026-05-13-pet-resize-manual-sync-lessons.md`
- `docs/learning/2026-05-13-pet-resize-exit-settle-lessons.md`
- `docs/learning/2026-05-30-pet-resize-animated-rect-lessons.md`

当前相关代码入口：

- `src/pet-app/control-surface.ts`
- `src/pet-app/window-layout-sync.ts`
- `src/pet-app/window-listeners.ts`
- `src/pet-app/layout.ts`
- `src/pet-app/window-layout.ts`
- `src/shell/pet-window.ts`
- `src-tauri/src/commands/window.rs`
- `src/styles/pet-stage.css`

## 关键结论

macOS 稳定不代表 Windows 可以复用同一条 resize 路线。

macOS 当前有 `sync_pet_window_frame` 原生命令，可以通过 `NSWindow.setFrame_display` 进行更接近原子的 frame 更新。Windows 路径没有等价的主窗口 frame 原子同步；在透明、无边框、置顶 WebView 窗口里高频改变 native window size，容易暴露 WebView2 / DWM / Tauri 窗口层之间的重绘时序差。

因此，Windows 桌宠 resize 不应继续以“主桌宠窗口随鼠标实时缩放”为默认目标。更稳的边界是：主窗口运行态保持简单，resize 编辑交互放到隔离的编辑表面里完成。

## 已尝试方案与问题

### 1. Windows 复用手动 resize 并逐帧 sync native window

做法：

- 鼠标拖拽角点时由前端计算 `draftPetScale`。
- 每次 `mousemove` 调用窗口尺寸 / 位置同步。

结果：

- macOS 手感稳定。
- Windows 会出现窗口边界抖动、闪烁和不稳定回弹。

经验：

- 这条路对 Windows 太敏感。即使 anchor 计算正确，JS 高频 window sync 仍然容易和系统重绘错拍。

### 2. Windows 改用 Tauri/native `startResizeDragging`

做法：

- Windows 上直接调用 native resize drag，不让 JS 每帧 set size / position。

结果：

- 窗口行为明显更稳定，闪烁减少。
- 但用户可以把真实窗口拖到比应用最小视觉布局更小，桌宠图片会被真实窗口裁切。
- 后续再用前端校正最小尺寸，会产生“裁切一瞬间出现，然后闪回”的体验。

经验：

- native resize 让窗口自身更稳定，但无法保证 WebView 内容和应用级最小布局在拖拽过程中同步成立。
- “拖小后纠正”不是好体验；用户已经看到了裁切帧。

### 3. 延迟校正 / 最小尺寸 / entry settle

做法：

- 在进入 resize 时设置最小窗口尺寸。
- resize 事件里发现窗口小于最小布局后延迟校正。
- resize 入口等待窗口布局 settle 后才启用角点。

结果：

- 稳定性略有改善。
- 但裁切状态仍会短暂出现。
- 延迟校正或立即校正都可能把问题表现成闪烁、回弹或瞬时裁切。

经验：

- 这类补丁只能改变问题出现的形态，不能消除 Windows 真实窗口 resize 与 WebView 内容布局之间的中间态。

### 4. Windows preview-only：拖拽只改 CSS scale，不改 native window

做法：

- Windows 上角点拖拽进入 manual preview。
- 拖拽过程中只更新 `--pet-scale`。
- 不再同步 native window size；保存 / 取消时再一次性同步。

结果：

- 这是几轮里手感最丝滑、闪烁最少的版本。
- 拖小时几乎避免了裁切和回弹。
- 但拖大时真实窗口没有随之变大，宠物、角点或底部菜单会被原窗口边界裁掉。

经验：

- preview-only 证明“不要实时缩小真实窗口”是正确方向。
- 但如果仍然把编辑 UI 放在主桌宠窗口里，就必须给放大预览预先留足画布。

### 5. Windows 只扩不缩 / 高水位窗口

做法：

- 拖小时不缩 native window。
- 拖大时如果 `draftPetScale` 超过当前窗口承载比例，则扩一次 native window。

结果：

- 比实时同步稳定。
- 但仍然会遇到边界计算复杂化：底部菜单、角点、视觉几何、最大 scale 和编辑窗口安全距都要进入同一份布局合同。
- 实测仍有不稳，问题容易从闪烁转移为某个控件被裁掉或窗口边界与视觉框错位。

经验：

- “只扩不缩”是比实时 resize 更好的缓解，但它仍然在让主桌宠窗口承担编辑器职责。
- 一旦编辑器控件与主体画布混在同一个透明窗口里，Windows 上需要维护的边界过多。

## 外部参考线索

这些外部线索不直接构成本项目事实来源，但支持“Windows 透明 / frameless / WebView resize 不宜高频对抗”的判断：

- Tauri transparent window 相关问题：[tauri-apps/tauri#8133](https://github.com/tauri-apps/tauri/issues/8133)
- Tauri 官方窗口自定义文档：[Window Customization](https://v2.tauri.app/learn/window-customization/)
- Electron frameless / transparent window 文档：[Frameless Window](https://zeke.github.io/electron.atom.io/docs/api/frameless-window/)
- Windows-focused overlay 参考项目：[OpenAnima](https://ertugrulmutlu.github.io/OpenAnima/)

观察点：

- 透明、无边框、置顶窗口可以作为 overlay 表面。
- 但 resize 编辑器不一定要复用正在运行的 overlay 主窗口。
- overlay 类项目更常见的是固定表面、独立编辑表面或一次性应用布局结果，而不是让透明主窗口在拖拽中高频改变真实尺寸。

## 推荐后续方向：独立 resize editor 窗口

推荐把 Windows resize 编辑改为独立临时窗口：

1. 主桌宠窗口保持运行态，不参与拖拽期实时 resize。
2. 点击“调整大小”后打开一个独立 resize editor 窗口。
3. editor 窗口展示当前宠物预览、边框、百分比、保存、取消。
4. 拖拽只修改 editor 内部预览比例，不影响主窗口。
5. 保存后把 scale 写入偏好，并让主桌宠窗口一次性同步到最终运行态布局。
6. 取消后关闭 editor，不改变主窗口 scale。

这条路线的目标不是完全复刻“直接拖主桌宠窗口”的感觉，而是把 Windows 上最不稳定的部分隔离掉。

## 方案 B 的预期工程量

粗略判断为中等开发量，不是小补丁，但比继续深修主窗口 resize 更可控。

建议拆成 3 波：

### Wave 1：最小独立编辑窗口

- 新增 Tauri resize editor window 壳层。
- 新增前端入口路由 / bootstrap。
- editor 读取当前 scale 和当前宠物外观，渲染静态预览。
- 保存 / 取消通过事件或 shared preferences 回传主窗口。

验收：

- Windows 上进入 resize 不再改变主桌宠窗口。
- editor 保存后主桌宠一次性应用新 scale。
- editor 取消后主桌宠保持原 scale。

### Wave 2：完整编辑交互

- 迁移 resize handles、scale label、保存 / 取消到底层 editor。
- editor 内拖拽只改 CSS preview scale。
- scale 输入、最小 / 最大限制、视觉几何 fallback 与当前主窗口一致。

验收：

- 拖大拖小都不裁切 editor 内控件。
- 预览 scale 与保存后的主桌宠 scale 一致。
- 底部工具条始终可见。

### Wave 3：体验收口

- editor 初始位置靠近主桌宠，或居中显示。
- 主桌宠进入 resize 时可临时降交互 / 高亮 / 隐藏 resize 入口。
- 保存后主窗口位置策略明确：保持中心、保持底部中心或保持当前 anchor。
- 补充跨平台策略：macOS 是否继续主窗口 resize，Windows 是否固定独立 editor。

验收：

- Windows 不再出现主窗口 resize 闪烁和裁切。
- 用户能明确理解当前正在编辑大小，而不是误以为主桌宠卡住。

## 不建议继续投入的路线

- 不建议继续在 Windows 主桌宠窗口里做高频 `setSize` / `setPosition`。
- 不建议依赖“裁切后立即校正”的最小尺寸修补。
- 不建议继续扩大 layout allowance 来追逐每个控件边界；这会把编辑器职责越堆越多地压回主窗口。
- 不建议把 macOS 的稳定经验直接视为 Windows 的事实。

## 后续排查提醒

如果之后重新碰到 Windows resize 闪烁，先确认当前实现是否又回到了以下模式：

- 主桌宠窗口在 `mousemove` 中频繁改变 native size。
- native resize 事件直接驱动主窗口内容 scale。
- 控件可见性依赖真实窗口尺寸即时收敛。
- 底部工具条和 resize frame 与主窗口边界共用一套临时补丁。

如果命中这些模式，应优先回到独立 editor 或固定编辑表面，而不是继续补主窗口。
