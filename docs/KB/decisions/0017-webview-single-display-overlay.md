# 单屏工作区覆盖层沿用 WebView，暂缓 NSH 迁移

- Status: accepted
- Date: 2026-12-24
- Deciders: qzq
- Sources: 维护者本轮决策、[ADR 0016](./0016-desktop-pet-first-agent.md)、[0212 单屏原型](../../tasks/done/ZP-2026-0212-single-display-pet-overlay-spike.md)、[0214 原生迁移](../../tasks/deferred/ZP-2026-0214-nsh-pet-runtime-roadmap.md)、[0215 补测](../../material/reports/nsh-pet-host-readiness-and-cost-2026-12-19.md)

## Context

产品仍需通过真实使用验证桌宠的吸引力。当前优先让用户用上桌宠，打磨动作表现、陪伴感和交互稳定性。

0212 在 macOS 和 Windows 通过单屏原型验收。角色、菜单和回复气泡共享工作区坐标，同屏拖动和缩放可以直接在页面内完成。沿用 WebView 还可以复用套组、动作编排和聊天反馈。NSH 原型在 Mac 上有资源占用优势，但仍需迁移这些能力并适配 Windows。

## Decision

桌宠窗口按单屏工作区覆盖层方向演进，现阶段继续用 WebView。暂缓 0214 的 NSH 迁移及其后续阶段，保留已有原型和实测证据。WebView 覆盖层可以独立推进，无需等待 NSH。

2026-12-24，维护者追加决定，直接推进 macOS 和 Windows 的 WebView 默认窗口切换，由 [ZP-2026-0223](../../tasks/done/ZP-2026-0223-default-webview-overlay.md) 落地。

## Consequences

- 日常与隔离实例都默认使用所在屏幕的可用工作区。保留小窗作为显式回退，启动方式与位置恢复见[宿主窗口架构](../../architecture/host-shell-windowing.done.md#默认覆盖层与小窗回退)。
- 同屏交互可以减少系统窗口移动和缩放。空白区域的点击穿透、页面卡死后交还输入、跨屏定位仍依赖宿主，单屏验收不涵盖这些行为在所有环境下的可靠性。
- 关注常驻开销对用户体验的影响。0215 的 WebView 覆盖层和小窗使用了不同的静息动画驱动，实测差距不能全部归因于窗口大小。
- 产品获得真实使用反馈后，再结合常驻开销对用户的影响、双平台开发和维护成本，评估是否重启 NSH。

## Alternatives

- 继续只用小窗开发。保留现有常驻开销优势，但气泡和菜单越过窗口边界时仍要协调系统窗口和页面布局。
- 立即迁移到 NSH。能降低已测场景的 CPU 和内存占用，但会占用当前打磨桌宠体验的开发时间。
