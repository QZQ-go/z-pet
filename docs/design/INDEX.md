# Design Index

这个索引页用于说明 `docs/design/` 目录下各篇文档分别约束哪个组件，以及这些文档应该写到什么边界为止。

## 目录用途

`design/` 只记录组件级设计规范，重点是：

- 组件应该呈现出的视觉与交互特征
- 组件内部应长期保持的数据抽象或结构约束
- 不同实现方案都不能破坏的设计边界

这里不负责沉淀以下内容：

- 具体业务链路
- 状态触发条件与编排时机
- 面向某次需求的实现步骤

如果一段内容开始讨论“什么时候进入某状态”“某条自动流程怎么跑”“这次需求具体怎么落地”，通常更适合放在 `architecture/` 或 `superpowers/`，而不是 `design/`。

## 文档索引

### [desktop-pet-ui-design.md](/Users/qzq/Project/z-pet/docs/design/desktop-pet-ui-design.md)

桌宠卡片 UI 的视觉与交互规范。

主要内容：

- 约束桌宠切换视觉时必须遵守的翻牌体验
- 定义双面翻牌结构的长期稳定形态
- 说明视觉结果与 hit-test 必须如何保持一致

### [pet-appearance-design.md](/Users/qzq/Project/z-pet/docs/design/pet-appearance-design.md)

桌宠外观层的素材抽象与解析规范。

主要内容：

- 定义语义槽位、素材条目、绑定关系之间的职责划分
- 约束渲染与交互如何共享同一份外观事实来源
- 说明外观配置应如何保持可替换、可扩展

## 建议阅读顺序

如果你同时涉及视觉表现和素材结构，建议先读：

1. `desktop-pet-ui-design.md`：先确认桌宠卡片本身应该如何呈现
2. `pet-appearance-design.md`：再确认卡片所消费的外观数据应该如何组织
