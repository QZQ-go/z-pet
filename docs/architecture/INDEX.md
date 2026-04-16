# Architecture Index

> 状态：active
> 维护人：qzq
> 最后更新：2026-04-16
> 更新触发：新增或删除架构文档、核心模块职责变化、入口文件或关键代码位置迁移

## 目录职责

`docs/architecture/` 只存放两类长期有效的信息：

- 项目的核心架构思想
- 这些架构在当前代码中的主要落点

这里不记录临时方案、详细 UI 设计稿或一次性的实现过程

## 维护约定

当出现以下变化时，必须同步更新本目录：

- `src/main.ts` 的入口组织方式变化
- 主桌宠、控制台、Tauri 壳层之间的边界变化
- `Pet Runtime`、`Control Surface`、`Preferences / App State`、`AI Gateway` 的职责变化
- 关键文件迁移、拆分或合并，导致“代码位置”说明失效

建议在改动同一提交中一并更新文档，避免文档晚于代码。

## 文档索引

### [overview.md](/Users/qzq/Project/z-pet/docs/architecture/overview.md)

回答“项目整体是怎么拼起来的”。

- 适合第一次了解项目时阅读
- 聚焦总览、主依赖关系和核心代码入口

### [pet-runtime.md](/Users/qzq/Project/z-pet/docs/architecture/pet-runtime.md)

回答“谁负责决定桌宠当前行为与节奏”。

- 聚焦运行时状态、动作切换、休息循环与素材切换
- 包含运行时相关的主要代码位置

### [preferences-state.md](/Users/qzq/Project/z-pet/docs/architecture/preferences-state.md)

回答“哪些用户配置会被保存、如何被整理，以及多个窗口如何共享同一份配置”。

- 聚焦偏好设置、应用状态、跨窗口共享与设置表面边界
- 包含当前偏好设置相关的主要代码位置与长期收敛方向

### [control-surface.md](/Users/qzq/Project/z-pet/docs/architecture/control-surface.md)

回答“用户和宿主环境如何向桌宠发出命令”。

- 聚焦右键菜单、独立控制台、临时编辑态和窗口入口
- 包含控制入口相关的主要代码位置

### [ai-gateway.md](/Users/qzq/Project/z-pet/docs/architecture/ai-gateway.md)

回答“未来 AI 能力应该从哪里接进来、又不污染现有前端结构”。

- 当前以预留边界为主
- 约束未来 AI 代码不要散落进渲染层和窗口层

## 建议阅读顺序

1. 先读 `overview.md`，建立整体心智模型
2. 再读 `preferences-state.md`，确认共享配置与设置表面的边界
3. 再读 `pet-runtime.md` 和 `control-surface.md`，理解行为边界与入口边界
4. 最后读 `ai-gateway.md`，确认未来扩展接口

## 质量标准

本目录中的文档应满足以下要求：

- 清楚：先说明职责，再给代码位置
- 简短：只保留长期稳定的信息
- 不冗余：同一事实尽量只在一篇文档里展开
- 可验证：所有文件路径都能在当前仓库中找到
