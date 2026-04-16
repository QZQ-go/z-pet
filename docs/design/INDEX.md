# Design Index

这个索引页用于说明 `docs/design/` 目录下各篇文档分别约束哪个组件，以及这些文档应该写到什么边界为止。

## 先看这里

如果你是从产品叫法进入文档，可以先按下面这组对应关系找：

- 右键菜单：对应 `context-menu-ui-design.md`
- 控制面板：对应 `control-console-ui-design.md`，这里特指从右键菜单点 `Settings` 后打开的那个独立窗口
- 桌宠调度器：对应 `pet-scheduler-design.md`
- 桌宠编排器：对应 `pet-orchestrator-design.md`
- 桌宠图片管理器：对应 `pet-image-manager-design.md`

## 目录用途

`design/` 只记录组件级设计规范，重点是：

- 组件应该呈现出的视觉与交互特征
- 组件内部应长期保持的数据抽象或结构约束
- 不同实现方案都不能破坏的设计边界

这里不负责沉淀以下内容：

- 具体业务链路
- 状态触发条件与编排时机
- 面向某次需求的实现步骤

如果一段内容开始讨论“什么时候进入某状态”“某条自动流程怎么跑”“这次需求具体怎么落地”，通常更适合放在 `architecture/` 或 `superpowers/`，而不是 `design/`。在当前仓库里，这些 `design` 文档更适合沉淀三类组件的长期边界：调度器、编排器、图片管理器。

## 文档索引

### [desktop-pet-ui-design.md](/Users/qzq/Project/z-pet/docs/design/desktop-pet-ui-design.md)

桌宠卡片 UI 的视觉与交互规范。

主要内容：

- 约束桌宠切换视觉时必须遵守的翻牌体验
- 定义双面翻牌结构的长期稳定形态
- 说明视觉结果与 hit-test 必须如何保持一致

### [pet-scheduler-design.md](/Users/qzq/Project/z-pet/docs/design/pet-scheduler-design.md)

桌宠调度器的设计规范。

主要内容：

- 定义自动行为的触发、持续、取消与重排边界
- 说明调度层如何负责打断、抢占、切换资格与触发意图
- 明确它与编排器、图片管理器的职责分工

### [pet-orchestrator-design.md](/Users/qzq/Project/z-pet/docs/design/pet-orchestrator-design.md)

桌宠编排器的设计规范。

主要内容：

- 定义行为态、动作组与回退上下文的长期边界
- 说明过渡动画、目标动作组与回退语义如何被组织
- 明确它位于调度器与图片管理器之间的表演中枢位置

### [pet-image-manager-design.md](/Users/qzq/Project/z-pet/docs/design/pet-image-manager-design.md)

桌宠图片管理器的素材抽象、解析，以及它如何承接编排器输出的行为语义。

主要内容：

- 定义语义槽位、素材条目、绑定关系之间的职责划分
- 约束渲染与交互如何共享同一份图片事实来源
- 说明图片配置应如何保持可替换、可扩展
- 说明它与桌宠编排器之间的职责边界

### [control-console-ui-design.md](/Users/qzq/Project/z-pet/docs/design/control-console-ui-design.md)

独立控制面板窗口的 UI 参考说明。

主要内容：

- 说明控制面板当前直接引用 `docs/design/DESIGN.md` 作为视觉参考来源
- 约束控制面板应保持 Apple-leaning、低噪音、summary-first 的整体方向
- 说明这份参考目前只适用于菜单中 Settings 打开的独立控制面板
- 明确这份文档只负责控制台的视觉与信息组织，不负责偏好设置的持久化边界

### [context-menu-ui-design.md](/Users/qzq/Project/z-pet/docs/design/context-menu-ui-design.md)

主桌宠窗口右键菜单的 UI 设计规范。

主要内容：

- 定义右键菜单应保持为轻量快捷入口，而不是迷你控制面板
- 约束菜单采用 Chrome-like 半透明紧凑系统菜单语言，以及其动作分组、打开/关闭与编辑态衔接方式
- 明确它与桌宠本体、缩放编辑层、独立控制台之间的设计边界
- 明确 `Settings` 应路由到独立控制台，而不是和局部重设置面板竞争

### [DESIGN.md](/Users/qzq/Project/z-pet/docs/design/DESIGN.md)

当前项目内收口后的通用视觉参考文档。

主要内容：

- 保存当前采用的 Apple-inspired 设计语言，作为控制面板视觉语言的事实来源
- 用于回查配色、氛围、层级、排版与组件气质

## 建议阅读顺序

如果你涉及控制面板 UI，建议先读：

1. `control-console-ui-design.md`：先确认当前控制面板采用哪一份参考，以及适用范围
2. `DESIGN.md`：再回看当前收口后的设计资料本身

如果你涉及主桌宠窗口右键菜单，建议先读：

1. `context-menu-ui-design.md`：先确认菜单应保持的定位、层级与交互边界
2. `DESIGN.md`：如需统一整体气质，再回看当前视觉参考

如果你同时涉及桌宠视觉表现和素材结构，建议再读：

1. `desktop-pet-ui-design.md`：先确认桌宠卡片本身应该如何呈现
2. `pet-orchestrator-design.md`：再确认行为语义如何被组织
3. `pet-image-manager-design.md`：再确认卡片所消费的图片数据应该如何组织
