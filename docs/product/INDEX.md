# Product Index

> 状态：active
> 维护人：qzq
> 最后更新：2026-04-21
> 更新触发：新增长期产品文档、authoring 主线变化、默认设置入口变化、终端产品定位变化

## 目录职责

`docs/product/` 只存放长期有效的产品定义与用户能力说明。

这里回答的问题包括：

- 某个表面是给用户做什么的
- 用户能在这里编辑、配置或比较什么
- 某条功能主线的默认入口、信息架构与范围是什么
- 某条能力属于当前范围、后续范围，还是明确不做

这里不负责沉淀以下内容：

- 技术层职责划分、运行时边界、数据流和持久化实现
- 视觉风格、版式、组件外观与交互细节
- 一次性的实现步骤、agent 计划或历史 spec 草稿

换句话说：

- “为什么有这个能力、用户怎么理解它” -> `product/`
- “系统内部谁负责实现它” -> `architecture/`
- “这个界面应该怎么呈现和交互” -> `design/`

## 当前目录状态

当前 `product/` 目录已经开始承接“桌宠终端作为自由编辑和编排桌宠入口”的长期产品文档。它不再只是一个预留目录，而是这条主线的正式入口。

## Canonical docs

以下文档是当前已经落地的 canonical product docs：

### [`desktop-pet-terminal-overview.md`](./desktop-pet-terminal-overview.md)

用于说明：

- 为什么桌宠终端存在
- 为什么它是默认的重 authoring / 设置表面
- 它和主窗口、右键菜单、临时编辑态之间的角色关系

### [`desktop-pet-authoring-model.md`](./desktop-pet-authoring-model.md)

用于说明：

- 用户视角下的状态组、动作组、已应用动作
- 用户到底在编辑什么对象
- 默认配置、覆写配置与长期定制之间的关系

### [`desktop-pet-asset-authoring-flow.md`](./desktop-pet-asset-authoring-flow.md)

用于说明：

- 从动作组卡片进入素材替换的路径
- 图片库选择、即时应用、恢复默认等用户流程
- 当前终端资产编辑能力的稳定范围

## 与 `docs/superpowers/specs/` 的关系

当前终端产品方向已经存在于多份历史 specs 中，例如：

- `2026-04-15-desktop-pet-terminal-design.md`
- `2026-04-16-terminal-library-only-replacement-design.md`
- `2026-04-17-terminal-picker-production-design.md`
- `2026-04-20-terminal-flat-action-groups-design.md`
- `2026-04-21-terminal-applied-action-refactor-design.md`

这些文档仍然保留为历史追溯资料，但它们不应长期承担唯一产品事实来源的角色。当前稳定、不再依赖具体实现阶段的结论，已经开始提升到 `docs/product/`。

## 建议阅读顺序

建议按以下顺序阅读：

1. `desktop-pet-terminal-overview.md`：先建立桌宠终端的整体产品定位
2. `desktop-pet-authoring-model.md`：再理解用户正在编辑的对象与关系
3. `desktop-pet-asset-authoring-flow.md`：最后确认素材与动作编辑流

如果你需要追溯这些产品结论是如何形成的，再回看 `docs/superpowers/specs/` 中的相关 terminal specs。

## 质量标准

本目录中的文档应满足以下要求：

- 面向用户能力，而不是实现层细节
- 先讲目的、范围和默认路径，再讲特殊情况
- 能明确区分当前范围、延后范围和非目标
- 与 `architecture/`、`design/` 的边界清楚，不互相替代
