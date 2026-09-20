# Agent 型开源产品对标基线

- Status: accepted
- Date: 2026-09-20
- Deciders: qzq
- Sources: 用户确认“现在对标的是 OpenBitFun / OpenClaw / OpenCode 这种偏 Agent 的开源项目”；[OpenBitFun 工作流程 UI 调研](../../material/reports/openbitfun-work-timeline-research-2026-09-19.md)、[Agent 日志自排障调查](../../material/reports/agent-log-self-diagnosis-research-2026-09-18.md)、[助理工作空间与权限产品形态调研](../../material/reports/assistant-workspace-permission-product-research-2026-09-15.md)、[AI 设置流程与界面模式调查](../../material/reports/ai-settings-ui-patterns-research-2026-09.md)。

## Context

z-pet 已不只是带桌宠舞台的聊天客户端。当前产品边界已经包含自有会话、流式轮次、工具执行、任务与权限、工作记录、诊断、自有空间和持续助理方向。Cherry Studio、Open WebUI 等通用 AI Chat 项目仍能提供局部界面参考，但不能代表这套 Agent 生命周期和数据边界。

仓库已有多份 OpenBitFun、OpenClaw、OpenCode 专项调查，却缺少统一的对标优先级，导致“界面参考”和“产品 / 架构对标”容易被混为同一层级。

## Decision

- z-pet 的一级开源对标对象为 **OpenBitFun、OpenClaw、OpenCode**。涉及 Agent 产品形态、聊天与工作一体化、会话 / 轮次生命周期、工具执行、权限、持久化、恢复、诊断和流式性能时，优先研究这三类实现。
- **OpenBitFun** 主要用于对标桌面 Agent 工作台、个人助理、会话投影、工作时间线、交互审批和原生运行时分发。
- **OpenClaw** 主要用于对标长驻 Agent / Gateway、会话与工作空间、输入排队、跨表面投影、工具生命周期、审批 / 沙箱和后台任务。
- **OpenCode** 主要用于对标 Agent loop、provider / model 路由、session / message / part 数据模型、工具输出保全、日志诊断和终端型工作流。
- Cherry Studio、Open WebUI 等项目降为二级专项参考，只在聊天信息密度、provider 设置 IA、列表 / 表单布局或管理界面等明确范围内使用。文档必须写明适用范围，不能再把它们表述为 z-pet 的整体产品或 Agent 架构对标。
- “对标”不等于引入上游运行时或复制全部交互。调查必须固定上游版本或提交，先记录到 `docs/material/`，稳定结论再按性质晋升到 product、architecture、design、KB 或 task；实现仍服从 z-pet 自有框架、桌宠身份和两档权限等既有决策。

## Consequences

- 新增或修改 Agent 能力时，研究清单默认先覆盖三家一级对标对象，并说明每家与当前问题的相关性；不要求为了凑齐名单分析无关模块。
- 旧文档中的 Cherry Studio / Open WebUI 调研继续作为历史证据有效，但其结论默认只覆盖原文明确讨论的 UI 或设置场景。
- 流式性能评估不能只看首字时间；还需验证增量投影是否局部更新、输入框是否保持节点与焦点、诊断与持久化是否避开逐 token 同步重写，以及长会话 / 工具事件下的磁盘和主线程开销。
- 一级对标项目会持续演进。没有固定版本、代码位置或可复现观察时，只能作为待验证线索，不能直接写成 z-pet 的当前实现事实。

## Alternatives

- 继续以通用 AI Chat 项目为主要对标：能解释聊天和设置表面，但覆盖不了工具、权限、任务、恢复和 Agent 诊断等核心问题。
- 只对标 OpenBitFun：产品形态最接近，但不足以单独覆盖长驻 Gateway / 多表面投影和终端 Agent 数据模型。
- 只按单次需求临时选项目：短期灵活，但会让报告口径、架构取舍和 UI 参考反复漂移。
