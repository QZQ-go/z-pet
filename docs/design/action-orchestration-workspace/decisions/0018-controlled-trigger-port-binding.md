# 0018：交互蓝图受控触发端口连线

> 状态：superseded by [0019](./0019-defer-port-binding-before-mvp.md)（2026-10-12，撤回实现，MVP 前暂缓）
> 日期：2026-10-12
> 影响范围：交互蓝图正式控制台的普通触发关系创建；standalone 继续只读

本文保留当时方案用于追溯，以下决定已经失去实施效力。当前基线使用 Inspector 绑定与既有关系试演；原方案不得直接用于重启任务。问题与后续方向见 [复审报告](../../../material/reports/blueprint-port-binding-decision-review-2026-10-12.md)。

## 背景

交互蓝图此前只把触发线路作为试演投影，关系创建依赖 inspector 下拉。用户需要在画布中看见触发源与动作组的关系入口，但任意节点图编辑会把动作 route 的受控语义、随机池和系统信号误作普通连线。

## 原决定（已撤回）

1. 画布增加按用户互动、AI 等普通 trigger token 分组的 source port，以及动作组 target port。source port 只在未绑定时可拖动；已绑定线路第一波仍通过右键菜单解除，端点重绑留给后续波次。
2. source port 拖到当前状态组中可绑定的动作节点 target port，才创建 `selection: { type: 'single', actionGroupId }`；空 drop、非法目标、Escape 和 pointer cancel 都不写入关系并恢复静止。
3. `scheduler.free-activity` 随机池、`ai.presence.working` 外部工作信号、系统静息锚点以及跨状态组目标不走普通端口；继续使用 inspector 的专用入口。端口 UI 不把 pool 拆成多条 single edge。
4. route mutation 以 `actionRoutes` 为唯一写入事实，返回 `committed`、`unchanged`、`conflict` 或 `failed`，并统一投影 legacy `triggerBindings`。已有 inspector 绑定与解绑事件复用同一 mutation 边界。
5. source / target 端口是按钮并提供 ARIA 名称；键盘用户可聚焦未绑定 source，按 Enter / Space 进入连接态，再聚焦合法 target 完成绑定，Escape 取消。连接态必须有文本提示和明确的合法目标高亮，不能只用颜色表达。
6. 节点点击仍只选择，线路点击仍只试演，线路右键仍只解除绑定；画布平移仅从空白、节点或普通线路区域开始，端口命中区使用 pointer capture 与现有手势分离。

## 影响

- 蓝图成为普通触发关系创建的主要入口，Inspector 仍是键盘、窄窗口、pool 和系统线路的等价 fallback。
- route adapter 从 canonical `actionRoutes` 投影 source / chain，避免 flat binding 把多入口和 pool 压平。
- 这是受控端口连接，不是任意图编辑；不开放 action → action 跳转、条件分支、循环、新建 trigger、回落边或节点坐标持久化。

## 关联

- [0006：独立动作节点](./0006-independent-action-nodes.md)
- [交互模型](../interaction-model.md)
- [0016：既有触发线路提供解除绑定上下文菜单](./0016-edge-binding-context-menu.md)
- [ZP-2026-0121（deferred）](../../../tasks/deferred/ZP-2026-0121-blueprint-controlled-trigger-port-binding.md)
