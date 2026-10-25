# Windows 透明 Overlay Resize Editor Roadmap

> 状态：active（Wave 1 修正完成，Windows 手动 smoke 待继续）
> 创建日期：2026-06-05
> 方案修订日期：2026-06-05
> 背景来源：`docs/learning/2026-06-05-pet-resize-windows-lessons.md`
> 长期事实源：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/state/control-surface.done.md`、`docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/design/resize-bottom-toolbar-design.md`

## 1. 背景

Windows 主桌宠窗口是透明、无边框、置顶的 Tauri/WebView 窗口。多轮 resize 实验表明，在主窗口内做实时 resize 会持续暴露平台边界：

- JS 高频 `setSize` / `setPosition` 会导致窗口抖动、闪烁。
- Tauri/native `startResizeDragging` 能改善窗口层行为，但真实窗口仍可能先被拖小，WebView 内容出现裁切中间态。
- 延迟校正、最小尺寸、entry settle 只能改变闪烁或裁切出现的形态，不能消除中间态。
- Windows preview-only 拖拽手感最好，但放大时受主窗口画布限制，宠物、角点或底部 toolbar 会被裁掉。
- 只扩不缩 / 高水位窗口仍然把编辑器控件、视觉几何、最大 scale 和主窗口布局耦合在同一个透明主窗口里，维护成本高。

2026-06-05 曾尝试“普通独立 resize editor 窗口”：技术上能绕开主窗口实时 resize，但体验更像设置窗口，和“直接调整桌宠本体”的感觉割裂。新的方向是使用临时透明 overlay editor：编辑期间隐藏主桌宠窗口，在 overlay 内原位重新渲染一只会播放静息动画的桌宠预览，拖拽只改变 overlay 内 preview scale，保存后主窗口一次性应用最终 scale 并恢复显示。

2026-06-05 合回主分支后的手动验证暴露出两个修正点：整屏透明 overlay 会吞掉其它窗口点击，Windows 单独的 slider UI 也会和 macOS 体验分叉。当前 Wave 1 已修正为：overlay native window 只申请围绕桌宠最大编辑布局的足够区域，并夹在所在显示器 work area 内；Windows editor 使用与 macOS 主窗口编辑态一致的四角拖拽和 `百分比 | 保存 | 取消` 底部工具条。

结论：Windows resize 的主路径不应再让主桌宠窗口参与拖拽期真实 resize；应改为固定尺寸透明 overlay 编辑层。

## 2. 目标

为 Windows 引入透明 overlay resize editor：

1. 用户点击“调整大小”后，先创建并准备 overlay，主桌宠窗口保持可见直到 overlay 首帧准备好。
2. 打开一个围绕桌宠最大编辑布局、限制在桌宠所在显示器 work area 内的透明、无边框、置顶 overlay 窗口。
3. overlay 在主桌宠原始屏幕位置重新渲染当前桌宠预览。
4. overlay 内桌宠预览应播放静息动画，避免静态截图造成割裂。
5. overlay 展示与 macOS 主窗口编辑态一致的 resize frame、四角拖拽、百分比、保存与取消。
6. 拖拽只改变 overlay 内 preview scale，不改变 overlay native window size，也不改变主窗口 scale。
7. 保存时把新 scale 写回偏好，并让主桌宠窗口在原位置锚点上一次性同步到最终运行态布局。
8. 取消或直接关闭 overlay 时，主桌宠恢复原状态，不改变 scale。

该路线优先解决 Windows 稳定性和桌宠原位编辑体验。macOS 当前稳定的主窗口 resize 路线暂时保留，后续再决定是否统一 overlay editor。

## 3. 非目标

本路线不做：

- 不继续在 Windows 主桌宠窗口里高频同步 native size。
- 不再通过“裁切后校正”修补 Windows 主窗口 resize。
- 不做普通设置页式 resize editor。
- 不要求 overlay 复刻完整主 runtime 调度；Wave 1 只需要静息动画预览。
- 不在 overlay 里承接控制台、套组编辑、AI 设置、聊天或其它 authoring 表面。
- 不在拖拽期写入 preferences 或通知主窗口更新 scale。
- 不把本路线提升为长期架构事实，直到实现稳定并回填 architecture / design 文档。

## 4. 用户体验原则

- 进入 resize 时，用户应感觉桌宠仍在原地，只是进入了可调整的编辑层。
- overlay 接手时，预览的第一帧必须尽量与原主窗口位置和大小重合。
- 预览缩放时优先保持桌宠视觉底部中心不变，让桌宠像站在原地被缩放。
- 静息动画应继续播放，至少保留呼吸、轻摆或当前 idle motion layer。
- 保存前主窗口不变化；保存后主窗口只做一次最终布局同步。
- 取消必须是可靠逃生路径；取消按钮、窗口关闭和 `Esc` 都应恢复主桌宠。
- overlay 是 modal 编辑层，但透明窗口只应覆盖桌宠和编辑控件所需区域，不应拦截整片显示器输入，且不能留下透明窗口遗留。
- overlay 隐藏主窗口属于临时 handoff，不等同于用户显式隐藏；不得写入 `hidden-by-user`。

## 5. 窗口与入口设计

### 5.1 Window label

建议继续使用稳定 label：

```text
pet-resize-editor
```

如果需要和旧普通 editor 实现并存排查，可临时使用 `pet-resize-overlay-editor`，但最终应收敛为一个 label，避免右键入口和事件桥重复。

### 5.2 Entry URL

复用当前 view 分发模式：

```text
/?view=pet-resize-editor
```

建议代码落点：

- `src/shell/pet-resize-editor-window.ts`
- `src/resize-editor/`
- `src/main.ts` view 分发

### 5.3 Window shape

Windows overlay editor 建议窗口形态：

- `decorations: false`
- `transparent: true`
- `alwaysOnTop: true`
- `resizable: false`
- `skipTaskbar: true`，如果 Tauri 当前窗口 API 支持
- 覆盖桌宠最大编辑布局所需的足够窗口，并夹在桌宠所在显示器的 work area 或 monitor bounds 内
- 不使用 native resize drag
- 不在拖拽过程中调用 `setSize` / `setPosition`

不覆盖整个虚拟桌面，也不覆盖整个显示器。多显示器负坐标、不同 DPI scale factor、任务栏 work area 会扩大风险；当前实现按主窗口中心定位小型 overlay，并在显示器 work area 内夹紧。

### 5.4 Capability 与权限

新增 overlay 窗口时必须同步 `src-tauri/capabilities/default.json`，不能只改前端 helper。

Wave 1 至少需要：

- 把 `pet-resize-editor` 加入 capability `windows` 列表。
- 保留已有 window create / show / hide / focus / close / set position / set size / event 权限。
- 为 monitor 选择补充 `core:window:allow-current-monitor`、`core:window:allow-monitor-from-point` 或 `core:window:allow-available-monitors` 中实际使用的权限。
- 如果实现需要运行时调用 `setSkipTaskbar` 或其它 window API，也必须同步对应 capability 权限。

验收时要覆盖 packaged Tauri 环境下的窗口创建和 monitor 解析；dev server 浏览器 fallback 不能证明 capability 正确。

## 6. 状态传递

### 6.1 Overlay 初始化 payload

最小 payload：

```ts
{
  petScale: number;
  maxPetScale: number;
  visualSnapshot: {
    mode: "idle";
    frontAssetSrc: string;
    backAssetSrc?: string;
  };
  suiteName?: string;
  mainWindow: {
    outerPositionPhysicalPx: { x: number; y: number };
    outerSizePhysicalPx: { width: number; height: number };
    outerSizeLogicalPx: { width: number; height: number };
    scaleFactor: number;
  };
  overlay: {
    originPhysicalPx: { x: number; y: number };
    sizePhysicalPx: { width: number; height: number };
    sizeLogicalPx: { width: number; height: number };
    scaleFactor: number;
    boundsKind: "work-area" | "monitor-bounds";
  };
  visualGeometryLogicalPx?: {
    left: number;
    top: number;
    right: number;
    bottom: number;
  };
}
```

说明：

- `PhysicalPx` 指 Tauri outer position / monitor bounds 使用的宿主物理像素。
- `LogicalPx` 指 WebView 内 CSS 布局使用的逻辑像素。
- `mainWindow.outerPositionPhysicalPx` / `outerSizePhysicalPx` 用于和 monitor / overlay screen bounds 做同单位计算。
- `mainWindow.outerSizeLogicalPx` 用于让 overlay 中的 preview canvas 首帧尺寸与主窗口 CSS 布局重合。
- `overlay.originPhysicalPx` 是 overlay 窗口屏幕原点；主窗口原点转 overlay CSS 坐标时按 `(mainPhysical - overlayPhysical) / overlay.scaleFactor` 计算。
- `visualGeometryLogicalPx` 如果可用，用于 resize frame 包住真实视觉边界；不可用时 fallback 到 subject frame。
- payload 只包含低敏 UI 状态和 asset URL，不包含 credential、provider 配置或不必要的本机绝对路径。

### 6.2 Editor 预览运行态

Wave 1 预览应复用已有 stage / motion layer：

- 使用当前 idle/front asset 渲染桌宠。
- 复用 `renderPetMotionLayerStack` 或抽取更明确的 embedded pet preview renderer。
- 只播放静息动画，不触发 scheduler 的工作、摸鱼、聊天、反馈等状态切换。
- 如果后续需要更高保真，可再引入受控 runtime preview，但不作为 Wave 1 前置条件。

### 6.3 保存 / 取消回传

建议事件语义：

- `pet-resize-editor:ready`
- `pet-resize-editor:init`
- `pet-resize-editor:apply`
- `pet-resize-editor:cancel`
- `pet-resize-editor:closed`

`apply` payload：

```ts
{
  petScale: number;
}
```

主窗口收到 `apply` 后：

1. clamp scale。
2. 更新 preferences service。
3. 应用 `applyPetScale`。
4. 调用主窗口 `syncWindowLayout` 做一次运行态最终布局同步。
5. 确认主窗口最终位置保持原视觉底部中心锚点。
6. 按 6.4 的 transient restore 语义恢复主窗口。
7. 关闭 overlay 或确认 overlay 已关闭。

取消和关闭：

- 用户点击取消：overlay 发 `cancel`，关闭自己，主窗口原样显示。
- 用户按 `Esc`：按取消处理。
- 用户直接关窗口：按取消处理。
- 主窗口在 overlay 打开失败时必须保持可见或恢复可见。

### 6.4 主窗口临时隐藏语义

进入 overlay resize 时，主窗口隐藏必须使用专门的 transient hide 路径，而不是当前用于用户显式隐藏的 `windowController.hideWindow()`。

约束：

- 进入前读取并保存当前 `PetVisibilityReason` snapshot。
- overlay 首帧准备好后，主窗口只做 native `hide()`，不写 `hidden-by-user`。
- apply / cancel / close 恢复时，主窗口只做 native `show()`，不无条件写 `visible`。
- 如果 overlay 期间系统级入口或异常恢复改变了 visibility reason，恢复逻辑必须尊重最新 reason，不能强行覆盖用户显式隐藏。
- overlay 打开失败、ready timeout、apply 失败、cancel 失败或窗口 destroyed / error 时，都必须走同一条恢复收口。

测试需要固定：打开 overlay、保存、取消、`Esc`、直接关闭和创建失败都不会把 resize 临时隐藏写成 `hidden-by-user`。

## 7. 位置与锚点策略

进入编辑时：

1. 主窗口读取当前 outer position、outer size、scale factor。
2. 找到主窗口所在 monitor。
3. 创建覆盖该 monitor 的 overlay。
4. overlay ready 后发送带明确物理 / 逻辑单位的 payload。
5. overlay 渲染并回报首帧 ready。
6. 主窗口通过 transient hide 路径隐藏。

首选顺序是“overlay 首帧 ready 后隐藏主窗口”。如果实现上必须先隐藏主窗口，则必须设置很短的 ready timeout 和失败恢复路径，避免透明空窗或主桌宠丢失。

预览缩放时：

- 默认保持视觉底部中心不变。
- 如果保留四角拖拽语义，可以把手柄方向用于计算 scale，但不要让桌宠整体漂移。
- resize frame 和 toolbar 跟随 draft visual geometry 布局。
- 2026-06-05 手动观察到一个残留体验问题：拖拽左下等角点放大时，预览会先沿被拖角方向变大，随后因 overlay 边界 / toolbar 防裁切修正而改为向另一侧补偿移动。这个两段式轨迹不是目标设计；它来自角点锚定和运行期位置 clamp 的叠加。后续修正已改为在拖拽 scale 计算阶段提前应用 overlay 可达上限，避免拖拽中再通过位置 clamp 改变锚点语义。

保存时：

- 主窗口最终布局也应保持编辑前视觉底部中心锚点。
- 如果当前主窗口同步 API 只能按 window center 或 bottom center 保持，需要补充一个“按屏幕锚点同步最终窗口”的能力，避免保存后位置跳动。

## 8. Wave 0：撤回普通 Editor 实验并固定新边界

目标：

- 撤回普通独立 editor 实现提交。
- 保留开发分支用于追溯。
- 将 active development 文档更新为 overlay editor 路线。

任务：

- [x] 当前 `main` 回到 `origin/main` 的清晰基线。
- [x] `codex/windows-resize-editor` 分支暂时保留旧实验历史。
- [x] 更新本文，固定透明 overlay editor 作为下一轮实现方案。

验收：

- 工作区不再包含普通 editor 实现改动。
- 后续开发人员能从本文理解为什么普通工具窗体验不作为目标路线继续打磨。

## 9. Wave 1：最小 Overlay Editor

> 实现状态：2026-06-05 已完成小型透明 editor、四角拖拽和自动化验证；Windows packaged Tauri / 多显示器手动 smoke 仍需后续执行。

目标：

Windows 点击“调整大小”后进入原位 overlay resize；保存 / 取消能正确恢复主窗口。

任务：

- [x] 新增或改造 `pet-resize-editor` shell 创建函数，创建透明、无边框、固定尺寸 overlay。
- [x] overlay window 从整屏透明画布修正为按最大编辑布局申请足够区域，并夹在所在显示器 work area 内。
- [x] 同步 `src-tauri/capabilities/default.json` 的 window label 与 monitor/window 权限。
- [x] 获取主窗口所在 monitor bounds / work area，并把 overlay 放到该显示器。
- [x] 新增 editor view 分发与 bootstrap。
- [x] 主窗口 Windows resize action 改为打开 overlay，而不是进入主窗口 resize editing。
- [x] 新增主窗口 transient hide / restore handoff，禁止写入 `hidden-by-user`。
- [x] overlay init payload 明确使用物理 / 逻辑单位，并在 editor 内做坐标转换。
- [x] overlay 初始化时原位渲染当前桌宠 idle 预览。
- [x] 预览使用当前 `petScale`，并播放静息动画。
- [x] overlay 首帧准备好后隐藏主窗口；关闭 overlay 前恢复主窗口。
- [x] 提供与 macOS 编辑态一致的原位 resize frame、四角拖拽与底部 `百分比 | 保存 | 取消` toolbar，不再使用 Windows 专属 slider。
- [x] 保存回传 `petScale`，主窗口一次性应用并持久化。
- [x] 取消 / `Esc` / 关闭 overlay 不改变主窗口 scale。

建议验收：

- Windows 上点击“调整大小”后，主桌宠不再真实 resize。
- 进入 overlay 时桌宠视觉位置不跳。
- overlay 中桌宠预览会播放静息动画。
- 保存后主桌宠 scale 改变、持久化，并保持原视觉底部中心位置。
- 取消后主桌宠 scale 和位置不变。
- overlay 打开失败时主桌宠不会丢失。
- overlay 透明区域不会扩大到整屏并拦截其它应用点击。
- overlay 临时隐藏不会写入 `hidden-by-user`，系统级 recovery surface 不会误判为用户隐藏。
- packaged Tauri 环境中 `pet-resize-editor` label、monitor API 和 event flow 权限可用。
- `npm run build` 通过。
- Vitest 覆盖窗口创建 payload、apply / cancel / close 事件流、主窗口隐藏恢复。

## 10. Wave 2：体验与几何细节迁移

目标：

overlay 内补齐当前 resize 的几何细节与边缘状态。

任务：

- 抽取 resize frame / handles / scale label 控制逻辑，避免主窗口和 overlay 重复实现继续漂移。
- 抽取 `resolveManualResizeScaleFromScreenDelta` 这类纯计算逻辑。
- 明确记录 overlay 内四角拖拽继续使用视觉底部中心锚点，或迁移到更细的角点锚点策略。
- [x] 修正四角拖拽放大时的非线性轨迹：当前选择角点锚点，拖拽期间保持对角点稳定，并通过提前限制可达 scale 避免逐帧位置 clamp。
- 复用视觉几何 fallback：geometry pending / failed 时 resize UI 仍可操作。
- overlay native window 按最大 scale 预留足够画布，底部 toolbar 不裁切，同时避免透明窗口扩大到整屏。
- 保存前主窗口不收到 preview scale。

建议验收：

- overlay 内拖小、拖大都没有主桌宠窗口闪烁。
- overlay 内底部 toolbar、角点、frame 始终可见。
- 保存后的主窗口 scale 与 overlay preview scale 一致。
- 几何 pending / fallback / failed 状态下 overlay 仍可保存 / 取消。

## 11. Wave 3：体验收口与跨平台策略

目标：

把 overlay editor 的用户体验和长期策略收口。

任务：

- 多显示器 / 不同 scale factor smoke。
- 负坐标显示器 smoke。
- 任务栏 auto-hide / work area smoke。
- 主窗口隐藏期间的托盘、聊天 handoff、恢复入口策略。
- 保存后主窗口位置策略稳定为长期合同。
- 决定 macOS 是否继续使用主窗口 resize，还是统一走 overlay editor。
- 稳定后回填：
  - `docs/architecture/host-shell-windowing.done.md`
  - `docs/architecture/state/control-surface.done.md`
  - `docs/design/resize-bottom-toolbar-design.md` 或新增 overlay editor 设计文档

建议验收：

- Windows 上 resize 全流程无明显闪烁、裁切、控件隐去或位置跳动。
- overlay 关闭、主窗口隐藏、聊天 handoff 等状态不会造成窗口遗留或 scale 丢失。
- 长期文档已回填，本文可移动到 `docs/development/done/`。

## 12. 测试计划

### Unit / Integration

建议覆盖：

- `pet-resize-editor-window` 创建或聚焦行为。
- capability label / monitor 权限覆盖 packaged Tauri 入口。
- monitor / overlay bounds 解析。
- 主窗口 Windows resize action 打开 overlay。
- overlay init payload 物理 / 逻辑坐标转换。
- editor ready / apply / cancel / close / `Esc` 事件流。
- scale clamp 与 preferences persist。
- 保存后主窗口只做一次最终 `syncWindowLayout`。
- 取消后不写 preferences。
- overlay 打开失败时恢复主窗口，且不写 `hidden-by-user`。
- editor preview scale 计算与底部中心锚点保持。

### Manual Smoke

Windows：

- 打开 overlay。
- 观察进入瞬间是否位置跳动。
- 确认 idle 动画继续播放。
- 调整到最小。
- 调整到最大。
- 保存。
- 取消。
- 按 `Esc`。
- 直接关闭 overlay。
- overlay 打开失败模拟。
- 主窗口隐藏 / 显示后再打开 overlay。
- 不同显示器缩放比例下打开 overlay。
- 桌宠位于副屏、负坐标屏、靠近屏幕边缘时打开 overlay。

macOS：

- 确认现有主窗口 resize 没被破坏，或如果统一 overlay，则 smoke 同 Windows。

## 13. 风险与开放问题

- Tauri transparent bounded WebView 在 Windows 上是否存在输入或渲染边界，需要最小 smoke。
- overlay 坐标与主窗口坐标在 mixed DPI 下必须严格遵守物理 / 逻辑转换边界。
- 首帧渲染与主窗口隐藏的顺序会影响是否出现闪一下或短暂空白。
- idle 预览应复用多大范围的 runtime：Wave 1 只做 motion layer，后续是否需要受控 runtime preview 待验证。
- 保存后按视觉底部中心保持位置可能需要补充新的 window layout sync API。
- 小型 overlay 为避免吞点击而限制窗口区域；四角拖拽期已优先用 scale 上限处理边界，避免靠逐帧位置 clamp 把预览和 toolbar 拉回窗口内。后续如果继续扩大 overlay slack，仍需避免整屏透明层吞点击。
- overlay 是 modal 输入层，必须保证取消、关闭和异常恢复路径可靠。

## 14. 当前建议

2026-06-05 最新决策：Windows overlay editor 的四角拖拽实现保留，不删除；但 MVP 默认表面转向 slider，四角 handles 默认隐藏。具体实现路线以 `docs/tasks/verifying/ZP-2026-0002-windows-resize-slider-mvp-roadmap.md` 为准。

本文保留为四角 overlay editor 的历史路线、平台边界和已实现能力记录；下一轮不再以继续打磨四角拖拽作为默认 MVP 主线。

历史建议：直接做 Wave 1 的 overlay editor，不再继续打磨普通工具窗 editor。

理由：

- 普通工具窗能证明“隔离主窗口 resize”有效，但体验割裂。
- overlay editor 同样避开主窗口拖拽期真实 resize，同时保留原位调整桌宠的直觉。
- 固定尺寸透明 overlay 的平台风险低于拖拽期高频改变透明主窗口尺寸。
- 小型 overlay 夹在桌宠所在显示器 work area 内，可把多显示器和 DPI 风险控制在可验证范围内，同时避免整屏透明层吞点击。
