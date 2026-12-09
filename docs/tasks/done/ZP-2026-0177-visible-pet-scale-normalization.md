ID: ZP-2026-0177
Kind: bug
Priority: P1
Title: 按可见主体统一桌宠缩放
Owner: qzq
Created: 2026-11-24
Updated: 2026-12-09
Scope: pet-runtime-resize
Source: 砂金方画布与流萤竖画布在相同缩放倍率下的实际尺寸差异
Related: docs/architecture/runtime/pet-runtime.done.md, docs/architecture/state/control-surface.done.md

# 按可见主体统一桌宠缩放

## 当前交接摘要

- 已完成：实现、自动门禁、主桌宠浏览器观察和独立 editor 的真实 Tauri 窗口视觉验收均通过。主桌宠和独立 resize editor 共用套组 idle alpha bounds 校准几何与脚底锚点；套组切换重算基准；geometry pending / fallback 使用旧 contain 行为；方形、竖向、屏幕宽度限制、缩放 hit-test 和编辑器集成测试已覆盖。
- 剩余：无。
- 当前事实入口：`src/asset-store/pet-visual-scaling.ts`、`src/pet-app/layout.ts`、`src/pet-app/visual-geometry.ts`、`src/resize-editor/app.ts`。

## 目标

让缩放倍率对应桌宠可见主体的高度，而不是固定 320×440 画布中整张源图的适配倍率。不同画布长宽比、透明留白的桌宠在相同倍率下应具有可比较的可见高度；脚底锚点稳定，套组内动作维持一致的整体校准。

当前本机已安装样本的测量显示：流萤 idle 为 1086×1448，透明边界高度约占 95%，100% 下可见高度约 405 逻辑像素；砂金·戏浪 idle 为 1024×1024，透明边界高度约占 92%，因 `contain` 按宽度适配，100% 下可见高度约 294 逻辑像素。

## 验收标准

- 统一缩放语义以套组基准立绘的 alpha 可见主体高度校准，100% 对应稳定的目标可见高度。
- 校准可由运行时素材几何自动推导，方形、横向和竖向画布均可泛化，不要求作者预先改图。
- 套组校准系数在动作槽位之间一致，动作素材自身的姿态和透明边界变化不造成每帧独立归一化或意外尺寸跳变。
- 主桌宠渲染、缩放编辑器预览与保存、屏幕空间上限、窗口布局 / 定位、resize overlay 和 alpha hit-test 使用一致几何事实。
- 旧套组及无可用 alpha 几何的 fallback 行为明确，异步几何加载不得导致错误保存、窗口裁切或交互区域错位。
- 新增或更新针对画布比例、alpha bounds、脚底锚点与旧数据兼容的 focused tests。
- 相关架构事实更新到长期文档。

## 当前事实与入口

- `src/asset-store/pet-visual-scaling.ts` 从套组基准 idle 的 alpha bounds 推导校准倍率、可见包络和脚底中心锚点，目标可见高度为 400 逻辑像素。
- `src/pet-app/layout.ts` 与 `src/pet-app/visual-geometry.ts` 将同一校准几何用于主桌宠的窗口布局、当前素材视觉框和命中投影。
- `src/resize-editor/slider-layout.ts` 与 `src/resize-editor/app.ts` 将校准几何用于独立 editor 预览、包络上限、滑块范围和保存返回的底部中心位置。
- `src/runtime/pet-hit-test-geometry.ts` 将经过缩放和平移的命中点逆变换回当前图片像素。
- 基准几何 pending 或失败时，主桌宠和 editor 使用旧 contain 布局；editor 不将未校准预览坐标作为校准结果保存。
- Tauri 默认缩放入口通过 `src/pet-app/resize-strategy.ts` 打开独立 editor，浏览器开发 fallback 保留主窗口编辑路径。
- 设计与操作边界见 `docs/architecture/runtime/pet-runtime.done.md`、`docs/architecture/state/control-surface.done.md`、`docs/design/desktop-pet-ui-design.md`。

## 交付步骤与结果

1. 完成几何契约，明确 400 逻辑像素目标可见高度、套组 idle 基准、统一校准倍率与旧 contain 降级规则。
2. 接入运行时视觉帧与缩放编辑器，按套组可见高度缩放并保持底部中心锚定，动作槽位复用套组倍率。
3. 接入窗口包络、屏幕宽高上限、预览 / 保存坐标与可逆 alpha hit-test。
4. 补 focused tests，覆盖方形 / 竖向画布、alpha bounds、fallback、pending、窗口宽度约束与缩放 hit-test。
5. 已更新 runtime / control surface 架构文档，通过自动门禁并完成真实 Tauri resize editor 视觉复核。

## 风险与兼容

- 保持已有 `petScale` 数值不变会使当前画布比例失真的套组在新语义下可见尺寸增大。验证时记录不同来源与比例套组的结果，避免历史 portrait 资产被明显过度放大。
- 首帧几何 pending 或失败时必须采用确定性旧布局 fallback，并在几何可用后同步更新主窗口和 resize editor，避免透明宿主裁切。
- 每个动作素材各自按 alpha 高度归一会破坏动作间相对尺度，校准应来自套组基准视觉并被整套复用。

## 验收记录

- 自动门禁通过：`npm test`（419 files，5995 passed，2 skipped）、`npm run build`、`npm run docs:check`。
- 主桌宠浏览器页面：`http://127.0.0.1:1420/`，2026-11-24，DPR 1，视口 1100×760、820×620、560×420；三档 `documentElement.scrollWidth / scrollHeight` 均等于视口尺寸。1100×760 下 alpha 可见高度约 400 逻辑像素。视口尺寸是在挂载后模拟，故不等同于不同屏幕尺寸下的首次 mount 上限验收；首次 mount 上限另由 `layout.test.ts` 覆盖。
- 独立 editor 的集成测试覆盖校准预览、坐标保存、fallback 和屏幕包络。真实 Tauri 窗口视觉复核见下方收尾记录。

## 收尾记录

- 2026-12-09：通过 `npm run dev:pet:agent` 启动 macOS 隔离 Tauri 实例，在真实 `tauri://localhost?view=pet-resize-editor` 窗口检查独立缩放编辑器。100% 预览完整显示，滑块调整到 66% 后主体按比例缩小，预览与底部控件保持可见；点击取消后编辑器关闭并返回主桌宠，草稿未保存。隔离实例已停止。复核使用当前桌面 CUA 窗口截图，未保留截图文件。
