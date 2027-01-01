# Draft Docs

`docs/draft/` 存放协作过程中形成、但尚未进入正式产品定义、长期架构或开发路线的方案草稿。

这里的文档回答的是：

- 当前讨论中的方案是什么
- 它解决哪个还没有完全定型的问题
- 主要取舍、风险和开放问题有哪些
- 如果继续推进，应该提升到哪些正式文档目录

## 目录边界

`draft/` 不是当前实现事实来源，也不是已经承诺的产品范围。

- 已经稳定的用户能力定义应提升到 `docs/product/`
- 已经稳定的职责、数据边界和代码落点应提升到 `docs/architecture/`
- 已经拆成波次并准备执行的工程计划应以任务进入 `docs/tasks/`
- 具体视觉、布局和交互规范应提升到 `docs/design/`

草稿被提升后，应在原文中标注状态或迁移去向，保留讨论脉络但避免让读者误以为它仍是唯一事实来源。

## 当前草稿

- [小 Z 的自由活动短片与活跃程度](./pet-free-activity-rhythm.md)讨论让大部分自由活动用短片表现，保留立绘互动，让用户在只互动与近连续演出之间选择节奏。含试用方案及与 [ZP-2026-0231](../tasks/done/ZP-2026-0231-free-activity-clips-roadmap.md) 的分工，待立项。
- [桌宠渲染路线决策讨论稿](./pet-renderer-strategy-review.md)：2026-12-16 汇总竞品、Nano Banana 3 小 Z 动态演示、当前图片运行时边界与可选实时 renderer 的验证建议；尚未形成产品或架构决定。
- [Z-Pet 开源后的产品演进方向](./pet-product-directions.md) 记录自由定制、超低占用常驻、轻量 harness 插件三个方向，以及用 DSH 和一个可分享角色验证它们的设想。
- [Skill 脚本执行与桌宠自助创作闭环调查](./skill-execution-and-pet-authoring-continuity.md)：2026-10-31 核对执行与交付断点；开发计划由 [ZP-2026-0158](../tasks/done/ZP-2026-0158-skill-execution-and-pet-authoring.md) 承接，当前实现与验收见任务。
- [AI 可触发动作目录与动态 Tool Call 草案](./ai-callable-action-catalog-dynamic-tool-call.md)
- [AI 动作 Sidecar 双流 Hook 草案](./ai-action-sidecar-dual-stream-hook.md)
- [聊天窗口外置桌宠陪伴草案](./chat-window-external-pet-companion.md)
- [z-pet 应用图标概念稿](./app-icon-concepts/README.md)

## 已提升的方案

- [小 Z 第一次见面](./pet-first-meeting.md)保留[首启调查](../material/reports/pet-first-meeting-research-2026-12-28.md)后的早期试演。摸头、免配置快捷对话与右键菜单的开发方案见 [ZP-2027-0003](../tasks/verifying/ZP-2027-0003-pet-first-meeting.md)。
- [摸摸头，也能接上一句话](./pet-action-lines-and-touch-conversation.md)的两项功能已分别由 [ZP-2026-0235 动作自带台词](../tasks/done/ZP-2026-0235-pet-action-lines.md)和 [ZP-2026-0236 互动成为聊天输入](../tasks/done/ZP-2026-0236-interaction-chat-input.md)交付。
- [会话执行生命周期方案](./conversation-execution-lifecycle-proposal.md)：产品决议已记录于 [ADR 0014](../KB/decisions/0014-conversation-execution-lifecycle.md)，产品和聊天窗口规则已回填；实施由 [ZP-2026-0193](../tasks/done/ZP-2026-0193-conversation-execution-lifecycle.md) 完成。
- [山团团引出的桌宠几何与舞台构图调查](./pet-shape-geometry-and-stage-composition-audit.md) 保留素材测量与复现记录。缩放框、资产缓存、套组预览及聊天舞台推荐位置由 [ZP-2026-0170](../tasks/done/ZP-2026-0170-pet-geometry-and-stage-composition.md) 承接。
- [自由活动动作组的语义固化调查与改造建议](./free-activity-role-semantics-audit.md)：2026-11-03 调查完成，实施由 [ZP-2026-0167](../tasks/done/ZP-2026-0167-free-activity-semantic-decoupling.md) 承接并已验收完成；覆盖编辑器、runtime、AI、跨仓制作与在用数据一次性升级，调查正文保留实施前快照。
- [桌宠创作工程与演进溯源草案](./pet-authoring-project-provenance.md)：2026-10-31 工程约定提升为[桌宠创作工程规范](../product/桌宠创作工程规范.md)，制作 skill 同源治理由 ZP-2026-0156 承接；旧素材迁移和试点仍按需执行。

- [桌宠空间的生命周期与管理入口](./assistant-space-lifecycle-management.md)：2026-10-31 确认页头同级显性入口；首版实现、生命周期与双平台验收见 [ZP-2026-0154](../tasks/done/ZP-2026-0154-assistant-space-management-v1.md)；导出、清理和转交仍为后续设想。
- [运行中实例的桌宠包安装服务](./live-zpet-install-service.md)：2026-10-27 维护者确认自动入库、取消最终确认，已提升为 [ZP-2026-0153](../tasks/done/ZP-2026-0153-live-zpet-install-service.md)；产品决定见 ADR 0010。

- [桌宠助理：自有空间与两档权限草案](./companion-assistant-workspace-and-permissions.md)：2026-09-15 方针已确认，长期事实源为 [桌宠助理产品说明](../product/桌宠助理产品说明.md) 与 [ADR 0004](../KB/decisions/0004-companion-assistant-workspace-and-permissions.md)。
- [动作模板展览页与蓝图 Inspector 开发方案](./action-template-effect-viewer-proposal.md)：2026-10-03 已提升为正式任务，持续落实见 [ZP-2026-0100](../tasks/done/ZP-2026-0100-action-template-effect-viewer.md)。
- [示例台词逐条行内编辑方案](./traits-example-lines-row-editor.md)：2026-10-24 方向与全部开放问题建议获确认并实现，见 [ZP-2026-0147](../tasks/done/ZP-2026-0147-example-lines-row-editor.md)。
