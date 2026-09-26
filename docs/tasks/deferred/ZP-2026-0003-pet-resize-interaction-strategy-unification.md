ID: ZP-2026-0003
Kind: risk
Priority: P3
Title: Pet Resize Interaction Strategy Unification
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
Related: docs/tasks/invalid/ZP-2026-0004-resize-native-drag-click-through-stale-interactivity.md

# Pet Resize Interaction Strategy Unification

> 当前判断：本轮已统一 Tauri runtime 的默认 resize 主路径；macOS 四角拖拽代码保留为显式实验策略
> 重启条件：需要重启主窗口四角拖拽实验、或重新判定独立 resize editor 是否长期唯一默认路径时，回到 ready（见"后续处理方向"）

## 背景

主桌宠调整大小曾经形成两条平台路线：

- macOS / 非 Windows：主窗口进入 resize 编辑态，显示四角拉伸框，通过角点拖拽调整草稿 scale。
- Windows Tauri runtime：不进入主窗口角点编辑态，而是打开独立 `pet-resize-editor`，用 slider / 百分比预览并提交最终 scale。

这两条路线不是一开始就作为长期双方案设计出来的。Windows slider 更多是因为 Windows 透明无边框窗口、click-through、native resize 和 WebView2 行为限制下，四边 / 四角拉伸很难稳定落地；macOS 四角拉伸则更符合直觉，但当前体验也没有达到理想状态，拖动时不能完全贴合鼠标。

因此当前问题不是单个 bug，而是：调整大小是否值得继续维护两套用户体验和两套验证路径。

2026-06-13 处理结果：

- Tauri runtime 默认统一为 `isolated-resize-editor`，macOS 和 Windows 都走独立 `pet-resize-editor` 的 slider / 百分比 / 保存 / 取消路径。
- 主窗口四角拉伸代码不删除，作为 `main-window-corner-handles-experiment` 保留。
- 实验路径只能通过显式 override 启用：URL `?resizeStrategy=main-window-corner-handles-experiment` 或 localStorage `z-pet:resize-strategy=main-window-corner-handles-experiment`。旧值 `main-window-corner-handles` 仍兼容映射到实验策略。

## 已知上下文

当前长期事实来源：

- `docs/architecture/state/control-surface.done.md`
- `docs/architecture/host-shell-windowing.done.md`
- `docs/architecture/state/preferences-state.done.md`

相关问题记录：

- `docs/issue/closed/2026-06-08-windows-resize-dual-window-preview-route.md`
- `docs/tasks/invalid/ZP-2026-0004-resize-native-drag-click-through-stale-interactivity.md`
- `docs/issue/closed/2026-06-08-pet-resize-scale-config-boundary.md`

相关代码入口：

- `src/pet-app/resize-strategy.ts`
- `src/pet-app/control-surface.ts`
- `src/resize-editor/app.ts`
- `src/shell/pet-resize-editor-window.ts`
- `src/pet-app/window-listeners.ts`
- `src/pet-app/window-layout-sync.ts`

## 当前风险

### 1. 两套交互都还没有完全稳定

macOS 四角拖拽的直觉优势建立在“跟手”和“锚点稳定”上。如果拖动时视觉不能紧贴鼠标，用户会感到 resize 有延迟或不可信。

Windows slider 方案虽然更可控，但 Windows 这条线仍有独立 editor、click-through、窗口生命周期和控件定位等未完全收口的问题。

在两边都未达到稳定体验前，继续扩展两套方案会放大维护成本。

### 2. 平台差异正在变成产品差异

如果 macOS 用户看到的是四角拖拽，而 Windows 用户看到的是 slider，用户会形成不同心智：

- macOS 像是在直接拉伸桌宠。
- Windows 像是在编辑一个设置值。

但底层状态语义其实已经收敛为 configured scale / draft scale / save / cancel。产品心智更适合表达为“调整桌宠大小设置”，而不是“原生窗口缩放”。

### 3. 半成品四角拖拽容易继续占据主路径

四角拖拽代码已经做了一部分，直接删除会丢失探索价值；但如果它继续作为默认主路径存在，后续 bug、测试和文档都会默认把它当作产品承诺。

这会让 resize 的主线决策被历史实现牵着走。

## 当前建议

resize 已先统一为一条产品主路径：

1. slider / 百分比输入 / 保存 / 取消作为跨平台共同主交互。
2. macOS 四角拖拽不再作为默认体验推进，已降级为显式 experiment。
3. 平台差异只保留在窗口承载方式上，而不是用户心智上：
   - Tauri runtime 当前统一使用独立 resize editor。
   - 浏览器开发 fallback 继续保留主窗口四角拉伸链路。
4. 如果未来重启四角拖拽，应把它实现成自绘草稿 scale 交互，而不是依赖不稳定的 native resize echo 成为配置事实。

## 本轮处理

本轮改代码的边界是：

- 在 `src/pet-app/resize-strategy.ts` 中把默认策略从平台分叉改为 Tauri runtime 统一 `isolated-resize-editor`。
- 保留主窗口四角拉伸实现，只通过 `main-window-corner-handles-experiment` 显式 override 进入。
- 保留旧 override 名称兼容：`main-window-corner-handles` 映射到实验路径，`windows-resize-editor` 映射到默认独立 editor。
- 同步 `docs/architecture/state/control-surface.done.md` 的 Resize 平台策略表。

## 后续处理方向

后续如需继续推进，建议聚焦：

- 独立 resize editor 是否继续作为长期唯一默认路径，还是改成主窗口 overlay 承载同样的 slider / 输入控件。
- 主窗口四角拖拽实验的重启条件、体验标准和删除条件。
- 哪些测试必须成为统一路径的防回归基线。
- 是否需要把 `main-window-corner-handles-experiment` 暴露为 dev menu 或内部调试面板，而不是只靠 URL / localStorage。

如果选择保留四角拖拽代码，建议：

- 在 `src/pet-app/resize-strategy.ts` 或对应入口持续明确它不是默认产品路径。
- 在 development deferred 文档中记录重启条件与删除条件。
- 避免让四角拖拽继续新增平台专属行为，除非它能达到明显优于 slider 的体验质量。

## 验收标准

该 issue 关闭前应满足：

- macOS 与 Windows 的 resize 默认用户心智一致。
- 进入 resize 后，初始 label / slider / 输入值都来自 configured scale 的可编辑投影。
- 保存前的拖动、slider 或输入只影响 draft scale，不污染 preferences。
- 取消 resize 能完全丢弃 draft scale。
- 默认 Tauri resize 路径不再按 macOS / Windows 分叉。
- Windows 不再出现两个桌宠实例或 preview / controls 分离问题。
- macOS 如果保留四角拖拽，拖动体验必须达到足够跟手；否则四角拖拽应保持实验或移除状态。
