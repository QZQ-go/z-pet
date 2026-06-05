# Windows 独立 Resize Editor Roadmap

> 状态：active
> 创建日期：2026-06-05
> 背景来源：`docs/learning/2026-06-05-pet-resize-windows-lessons.md`
> 长期事实源：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/state/control-surface.done.md`、`docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/design/resize-bottom-toolbar-design.md`

## 1. 背景

Windows 主桌宠窗口当前是透明、无边框、置顶的 Tauri/WebView 窗口。多轮实验表明，在这个主窗口内做实时 resize 会持续暴露平台边界：

- JS 高频 `setSize` / `setPosition`：窗口抖动、闪烁。
- Tauri/native `startResizeDragging`：窗口行为更稳，但会出现真实窗口先被拖小、WebView 内容被裁切的中间态。
- 延迟校正 / 最小尺寸 / entry settle：只能改变闪烁或裁切出现的形态，不能消除中间态。
- Windows preview-only：拖拽手感最好，但放大时主窗口画布不足，控件和边角容易被窗口边界裁掉。
- 只扩不缩 / 高水位窗口：比实时同步稳定，但仍然把编辑器控件、视觉边界、最大 scale 和主窗口布局耦合在同一透明窗口里，维护成本高。

结论：Windows 不应继续把“主桌宠窗口随鼠标实时改变真实尺寸”作为 resize 编辑主路径。

## 2. 目标

为 Windows 引入独立 resize editor 窗口：

1. 主桌宠窗口保持运行态，不参与拖拽期真实 resize。
2. 用户点击“调整大小”后，打开一个临时 editor 窗口。
3. editor 内部展示当前桌宠预览、resize frame、角点、百分比、保存与取消。
4. 拖拽只改变 editor 内的预览 scale。
5. 保存时把新 scale 写回偏好，并让主桌宠窗口一次性同步到最终运行态布局。
6. 取消时关闭 editor，不改变主桌宠 scale。

该路线优先解决 Windows 稳定性。macOS 当前稳定的主窗口 resize 路线可以暂时保留，后续再决定是否统一为 editor。

## 3. 非目标

本路线不做：

- 不继续在 Windows 主桌宠窗口里高频同步 native size。
- 不再通过“裁切后校正”修补 Windows 主窗口 resize。
- 不要求 Wave 1 复刻当前主窗口 resize 的所有交互细节。
- 不在 editor 里承接完整控制台、套组编辑、AI 设置或其它长期 authoring 表面。
- 不改变底部 toolbar 的视觉语言；仍以 `docs/design/resize-bottom-toolbar-design.md` 为准。
- 不把 Windows editor 的临时实现提升为长期架构事实，直到实现稳定并回填 architecture / design 文档。

## 4. 用户体验原则

- Windows 上 resize 应稳定优先，允许从“直接拖主桌宠本体”调整为“打开临时编辑器”。
- editor 应看起来像桌宠 resize 的工作表面，不像设置页或控制台。
- 用户必须清楚当前处于“调整大小”流程：保存应用、取消放弃。
- 主桌宠在 editor 打开期间不应因拖拽预览频繁变化；保存前不改变桌面态 scale。
- 保存后主桌宠只做一次最终窗口同步，避免再引入拖拽期闪烁。

## 5. 窗口与入口设计

### 5.1 Window label

建议新增稳定窗口 label：

```text
pet-resize-editor
```

原因：

- 与已有 `pet-console`、`pet-chat`、`pet-gallery-preview`、`pet-lab` 命名风格一致。
- 明确这是临时编辑表面，不是主桌宠窗口的模式状态。

### 5.2 Entry URL

建议复用当前 `index.html -> src/main.ts -> view` 分发模式：

```text
/?view=pet-resize-editor
```

需要新增：

- `src/shell/pet-resize-editor-window.ts`
- `src/resize-editor/` 或 `src/pet-resize-editor/` 前端装配目录
- `src/main.ts` 中的 view 分发

命名建议：如果 editor 只服务桌宠主窗口，可用 `src/pet-resize-editor/`；如果未来可能复用为通用素材预览编辑器，再考虑更抽象命名。当前建议先用具体命名。

### 5.3 Window shape

Wave 1 建议使用普通工具窗口，而不是透明无边框窗口：

- `decorations: true`
- `transparent: false`
- `alwaysOnTop: true` 或跟随主窗口置顶策略
- 可 resize 视体验决定，初期可以 `resizable: false`
- 尺寸足够容纳最大预览和底部 toolbar

理由：

- 独立 editor 的目标是绕开 Windows 透明无边框主窗口 resize 问题。
- 如果 editor 一开始也做透明无边框，就可能把同类问题搬到新窗口。
- 普通工具窗口也更容易被系统管理、移动、关闭。

Wave 3 可再评估是否做轻量无边框视觉，但不应在稳定性未验证前推进。

## 6. 状态传递

### 6.1 Editor 初始化需要的数据

最小数据：

- 当前 `petScale`
- 当前 `maxPetScale`
- 当前外观 / active appearance sources
- 当前视觉几何或可回退到 full-frame 的几何状态
- 当前模式下用于预览的 front/back asset

可选数据：

- 主窗口当前位置 / 尺寸，用于 editor 初始靠近主桌宠。
- 当前 suite / appearance 名称，用于诊断或窗口标题。

### 6.2 数据来源建议

Wave 1 可以选择简单可靠的路线：

- 主窗口打开 editor 时，通过 window event 发送初始化 payload。
- editor 启动后也可以向主窗口发出 `resize-editor-ready`，主窗口收到后补发 payload。
- payload 只包含低敏 UI 状态和 asset URL，不包含 credential、provider 配置或本机绝对路径。

Wave 2/3 可考虑让 editor 直接从 shared preferences / appearance controller 读取，但要避免复制过多主窗口装配逻辑。

### 6.3 保存 / 取消回传

建议事件语义：

- `pet-resize-editor:ready`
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
5. 关闭 editor 或确认 editor 已关闭。

取消和关闭：

- 用户点击取消：editor 发 `cancel`，关闭自己。
- 用户直接关窗口：按取消处理，不改变主窗口 scale。

## 7. Wave 0：文档与基线整理

目标：

- 固定 Windows resize 方案 B 的开发边界。
- 确认当前实验代码处置策略。

任务：

- 新增本 development 文档。
- 确认 `docs/learning/2026-06-05-pet-resize-windows-lessons.md` 已记录踩坑。
- 决定实现前是否回退前几轮 Windows resize 实验代码，或在当前工作区上继续改。
- 如果回退，优先回到“macOS 稳定、Windows 尚未 editor 化”的清晰基线。

验收：

- 文档入口出现在 `docs/development/README.md`。
- 后续开发人员能从本文理解为什么不继续修主窗口 resize。

## 8. Wave 1：最小独立 Editor

目标：

Windows 点击“调整大小”后打开独立 editor；保存 / 取消能正确影响主窗口。

任务：

- 新增 `pet-resize-editor` shell 创建函数。
- 更新 `src-tauri/capabilities/default.json`，允许新窗口需要的最小权限。
- 新增 editor view 分发与 bootstrap。
- 主窗口 Windows resize action 改为打开 editor，而不是进入主窗口 resize editing。
- editor 渲染当前宠物静态预览、百分比、保存、取消。
- editor 内提供最小 scale 输入或简单 slider / buttons；拖拽角点可延后到 Wave 2。
- 保存回传 `petScale`，主窗口一次性应用。
- 取消 / 关闭不改变主窗口。

建议验收：

- Windows 上点击“调整大小”不再改变主桌宠窗口尺寸。
- editor 能显示当前桌宠预览。
- 保存后主桌宠 scale 改变并持久化。
- 取消后主桌宠 scale 不变。
- `npm run build` 通过。
- 相关 Vitest 覆盖窗口创建、事件回传和偏好更新。

## 9. Wave 2：完整 Resize 交互迁移

目标：

editor 内具备当前 resize 的核心交互能力。

任务：

- 迁移或抽取 resize frame / handles / scale label 控制逻辑。
- editor 内拖拽角点只改变 preview scale，不改变 editor native window size。
- 复用或抽取 `resolveManualResizeScaleFromScreenDelta` 这类纯计算逻辑。
- 复用视觉几何 fallback：geometry pending / failed 时 resize UI 仍可操作。
- editor 布局按最大 scale 预留足够画布，底部 toolbar 不裁切。
- 保存前主窗口不收到 preview scale。

建议验收：

- Windows editor 内拖小、拖大都没有主桌宠窗口闪烁。
- editor 内底部 toolbar、角点、frame 始终可见。
- 保存后的主窗口 scale 与 editor preview scale 一致。
- 几何 pending / fallback / failed 状态下 editor 仍可保存 / 取消。

## 10. Wave 3：体验收口与跨平台策略

目标：

把独立 editor 的用户体验和长期策略收口。

任务：

- editor 初始位置策略：居中、靠近主桌宠，或跟随当前显示器工作区。
- editor 打开期间主桌宠交互策略：保持可见、临时禁用 resize 入口、或轻量提示。
- 保存后主窗口位置策略：保持中心、保持底部中心、或保持打开 editor 前的位置锚点。
- 多显示器 / 不同 scale factor smoke。
- 决定 macOS 是否继续使用主窗口 resize，还是统一走 editor。
- 稳定后回填：
  - `docs/architecture/host-shell-windowing.done.md`
  - `docs/architecture/state/control-surface.done.md`
  - `docs/design/resize-bottom-toolbar-design.md` 或新增 editor 设计文档

建议验收：

- Windows 上 resize 全流程无明显闪烁、裁切、控件隐去。
- editor 关闭、主窗口隐藏、聊天 handoff 等状态不会造成窗口遗留或 scale 丢失。
- 长期文档已回填，本文可移动到 `docs/development/done/`。

## 11. 测试计划

### Unit / Integration

建议覆盖：

- `pet-resize-editor-window` 创建或聚焦行为。
- 主窗口 Windows resize action 打开 editor。
- editor ready / apply / cancel / close 事件流。
- scale clamp 与 preferences persist。
- 保存后主窗口只做一次最终 `syncWindowLayout`。
- 取消后不写 preferences。
- editor preview scale 计算。

### Manual Smoke

Windows：

- 打开 editor。
- 拖到最小。
- 拖到最大。
- 保存。
- 取消。
- 直接关闭 editor。
- 主窗口隐藏 / 显示后再打开 editor。
- 不同显示器缩放比例下打开 editor。

macOS：

- 确认现有主窗口 resize 没被破坏，或如果统一 editor，则 smoke 同 Windows。

## 12. 风险与开放问题

- editor 如何复用主窗口当前外观状态，避免复制过多装配逻辑。
- editor 是否需要渲染当前 runtime mode，还是固定使用 idle preview。
- 保存后主窗口位置应保持哪个 anchor。
- 主窗口在 editor 打开期间是否允许继续被拖动、右键或打开聊天。
- editor 是普通工具窗口还是未来做成无边框视觉。
- Windows 系统托盘 / recovery surface 是否需要感知 editor 存在。

## 13. 当前建议

先做 Wave 1。

理由：

- Wave 1 能最快验证“独立窗口是否彻底绕开 Windows 主窗口 resize 闪烁 / 裁切”。
- 不需要一开始就迁移复杂角点拖拽。
- 如果 Wave 1 保存 / 取消链路稳定，再投入 Wave 2 才更值得。

实现前建议先整理当前工作区的 Windows resize 实验代码，避免在旧实验补丁上继续叠 editor 逻辑。
