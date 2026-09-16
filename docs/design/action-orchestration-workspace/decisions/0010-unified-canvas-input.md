# 0010：统一画布输入，移除设备选择

> 状态：accepted
> 日期：2026-09-16
> 影响范围：正式控制台与 standalone 蓝图的平移、缩放和角落工具
> Partial supersedes：[0009](./0009-canvas-first-workspace.md) 中的输入方式菜单约定；其余布局和选择行为继续有效

## 背景

旧实现为保留鼠标裸滚轮缩放和触控板双指平移，要求用户选择设备模式。普通 wheel 事件不提供可靠的设备身份，按滚动量猜设备也会遇到歧义。维护者要求减少设置，并明确选择统一规则：滚动平移，捏合或 Ctrl/⌘＋滚动缩放。

这是成熟画布交互中的一种选择，并非行业唯一标准。[FigJam 官方说明](https://help.figma.com/hc/en-us/articles/1500004414582-Pan-and-zoom-in-FigJam) 采用此规则且允许滚轮直接缩放；[Miro](https://help.miro.com/hc/en-us/articles/360017731053-Using-Miro-with-a-mouse-trackpad-or-touchscreen) 默认自动切换并保留设备模式，[ComfyUI](https://docs.comfy.org/interface/settings/lite-graph) 也提供触控板手势设置。这里的取舍依据是减少配置、允许设备混用和避免识别歧义。

## 决定

- 鼠标滚轮与触控板双指滚动均平移；Shift＋滚轮横向平移。
- Ctrl/⌘＋滚动或双指捏合缩放，继续围绕指针锚定，保留 25%-200% 范围。
- 左键 / 中键拖动、角落缩放按钮和重置继续可用；工具栏悬停提示统一操作规则。
- 移除输入方式选择及空的视图菜单。不再按平台默认或本机历史偏好切换行为，也不增加自动设备识别。
- inspector 与其他面板保留自身滚动，不接管为画布手势。

## 影响

鼠标用户需要按住修饰键或使用按钮缩放。触控板和鼠标可随时混用，用户无需配置设备。保留 Chromium 的捏合比例解释与 WebKit 手势去重；模拟事件验证不能替代实体设备的手感验收。

## 关联文档

- [交互模型](../interaction-model.md)
- [实现及验收记录](../../../tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md)
