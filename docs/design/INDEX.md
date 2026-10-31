# Design Index

本页用于定位视觉与交互规范。当前规则只在对应正文维护，索引不重复展开。

## 先看这里

当前 UI 设计原则首先服务 Tauri 桌面端桌宠应用。移动端浏览器和移动端壳层不是正式产品目标；设计文档中的窄 viewport、单列或折叠规则只用于桌面窗口缩放、浏览器 playground 预览和开发期排查时保持可读，不应被理解为移动端兼容验收要求。

已有明确页面或文档链接时直接进入正文；需要定位时使用下表。UI 开工与验证要求见 [z-pet-ui-workflow](../../.agents/skills/z-pet-ui-workflow/SKILL.md)。

## 目录用途

`design/` 记录视觉语言、布局、信息层级和界面交互的长期规范。技术职责、scheduler / orchestrator 裁决、素材解析、持久化与数据流见 [architecture](../architecture/INDEX.md)；实现计划、进度与验收见 [tasks](../tasks/INDEX.md)。设计决定不代表代码已经实现。

## 文档索引

| 问题或表面 | 文档 | 范围 |
| --- | --- | --- |
| 选择用户认可的真实页面参考 | [ui-reference-surfaces.md](./ui-reference-surfaces.md) | 页面入口、观察区域与代码地图；playground 只保留链接、小型状态样本和有用途的交互原型 |
| Agent 开工与交互质量 | [ui-agent-contract.md](./ui-agent-contract.md) | 参考选择、产品边界与交互验收；字号、圆角、间距不作为通用数值门禁 |
| 全局产品气质与视觉原则 | [ui-north-star.md](./ui-north-star.md) | 最高层视觉 / 交互事实源，明确参考用途、色彩与各表面的方向 |
| 共享样式和组件 | [ui-governance.md](./ui-governance.md) | token、shell、primitive、adapter 与组件状态检查台 |
| 设置、创作与工具窗口的结构 | [modern-desktop-tool-ui-design.md](./modern-desktop-tool-ui-design.md) | 信息密度、状态表达和工作区组织 |
| 动作编排工作区 | [interaction-model.md](./action-orchestration-workspace/interaction-model.md) | 画布、线路、节点、inspector 与试演交互；入口与迁移边界见 [收敛纲领](./action-orchestration-workspace/authoring-convergence-principles.md)，其他问题见 [工作区索引](./action-orchestration-workspace/INDEX.md) |
| 工作区文档职责与维护 | [action-orchestration-workspace/README.md](./action-orchestration-workspace/README.md) | 领域规则与决策、任务之间的边界 |
| 独立控制面板 | [control-console-ui-design.md](./control-console-ui-design.md) | 右键菜单 `Settings` 打开的窗口；视觉与信息组织，不负责偏好设置持久化 |
| Hatch 结果与桌宠包安装展示 | [hatch-generation-ui-design.md](./hatch-generation-ui-design.md) | Hatch 由 Agent 自动生成并安装；控制台只保留普通 `.zpet` / `.zip` 桌宠包导入与安装状态展示；App 内 Lab 产品入口已冻结 |
| 桌宠卡片与舞台 | [desktop-pet-ui-design.md](./desktop-pet-ui-design.md) | 翻牌、双面结构与命中区域的视觉一致性 |
| 聊天窗口 | [chat-window-ui-design.md](./chat-window-ui-design.md) | companion chat 布局、消息、输入与状态反馈 |
| 主桌宠右键菜单 | [context-menu-ui-design.md](./context-menu-ui-design.md) | 快捷操作、开关与编辑态衔接 |
| 缩放编辑底部工具栏 | [resize-bottom-toolbar-design.md](./resize-bottom-toolbar-design.md) | 工具栏与桌宠、控制台、主窗口编辑态的协作 |
| 应用与托盘图标 | [app-icon.md](./app-icon.md) | 资产职责、视觉规范与重建方式 |
| 旧 Apple-inspired 参考 | [history/apple-inspired-design-reference.md](./history/apple-inspired-design-reference.md) | 仅供追溯，不作为当前 UI 事实源 |

旧 Lab Blueprint 已退役，不作为审美基线或迁移门禁；重启 App 内生成前须重新确认产品范围。具体边界保留在 Hatch 与现代桌面工具规范中。

## 建议阅读顺序

按 UI 工作流选择真实参考和当前表面的正文，不要求逐篇读完本索引。只在改动涉及以下边界时补读：

- 产品气质或全局视觉：`ui-north-star.md`；设置 / 创作窗口的结构与密度：`modern-desktop-tool-ui-design.md`。
- 共享 token、shell、primitive 或 adapter：`ui-governance.md`。
- 产品范围：[Hatch 产品说明](../product/Hatch一键生成桌宠产品说明.md)、[聊天产品说明](../product/AI桌宠聊天产品说明.md) 或对应产品正文。
- 运行时与素材边界：[Hatch 工具链](../architecture/assets/zpet-hatch-authoring-pipeline.done.md)、[聊天事件](../architecture/ai/ai-chat-runtime-events.done.md)、[编排器](../architecture/runtime/pet-orchestrator-design.done.md)、[图片管理器](../architecture/assets/pet-image-manager-design.done.md)。
- 蓝图路线与里程碑：[ZP-2026-0010](../tasks/doing/ZP-2026-0010-blueprint-workspace-roadmap.md)。
