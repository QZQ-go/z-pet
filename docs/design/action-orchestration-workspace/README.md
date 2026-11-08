# 动作编排工作区设计空间

> 状态：active
> 建立日期：2026-09-04
> 适用范围：ComfyUI 式桌宠动作编排工作区的长期视觉与交互设计

## 为什么单独建目录

本目录集中维护跨开发波次的动作编排界面契约与重要取舍。

## 文档边界

负责正式控制台与 standalone 验证帧的对象层级、创作入口、点击与执行反馈、编辑子流程及返回上下文。运行时触发、数据持久化和保存路径见 [architecture](../../architecture/INDEX.md)，产品范围见 [动作编辑产品说明](../../product/动作编辑产品说明.md)，路线与里程碑见 [开发路线](../../tasks/doing/ZP-2026-0010-blueprint-workspace-roadmap.md)，逐次验收证据见 [验收历史](../../material/reports/blueprint-workspace-acceptance-history-2026-09-to-2026-10.md)。

## 阅读顺序

已有相关链接时直接读正文；需要定位时查 [INDEX.md](./INDEX.md)，不要求逐篇串读。代码工作另按 [UI 工作流](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 加载所需材料。

## 事实层级

- 全局视觉与共享表面遵循 [UI north star](../ui-north-star.md)、[UI governance](../ui-governance.md) 和 [桌面工具设计](../modern-desktop-tool-ui-design.md)；执行要求见 [UI Agent contract](../ui-agent-contract.md)。
- [收敛纲领](./authoring-convergence-principles.md) 定义创作入口、对象层级与迁移边界；[交互模型](./interaction-model.md) 定义工作区当前视觉与交互规则。
- [decisions](./decisions/README.md) 保留重要取舍、否决理由和替代关系；任务记录实现与验收，不能覆盖已接受决策。
- 产品或运行时边界变化时，同步对应 product / architecture 正文。索引只维护入口，不复制参数或验收记录。

## 维护触发

线路执行范围、静止与运行状态、节点点击、选中与执行反馈、连线能力、正式入口或编辑归属变化时，在同一任务更新受影响的规范。

只有长期交互或产品边界取舍需要独立 decision；普通视觉参数直接修改对应规范，验证记入任务或提交。决策的新增、替代与历史保留遵循 [决策日志规则](./decisions/README.md#新增或替代决策)。
