# Agent 型开源产品对标基线

- Status: accepted
- Date: 2026-09-20
- Amended: 2026-09-29（[ZP-2026-0092](../../tasks/done/ZP-2026-0092-ai-provider-benchmark-and-documentation-baseline.md)：增补智谱 ZCode 为第四个一级对标对象，限定 Provider / 账号连接与首启配置参考；原有三个对象的范围不变，并逐项补充不可照搬边界）
- Amended: 2026-10-18（维护者确认 AI 设置整页的 UI 与产品流程优先采用 OpenBitFun 成熟方案，控制个人开源维护投入；范围与计划见 [ZP-2026-0127](../../tasks/done/ZP-2026-0127-ai-settings-openbitfun-adoption.md)）
- Amended: 2026-11-27（维护者裁决「管理服务商」窗口按 OpenBitFun v1.0.12「管理连接」的服务商层形态收敛：服务商配置只留编辑与删除，下线设置内聊天入口、状态驱动主动作、认证检查 UI 与概览；依据见 [AI 设置层级精简调查](../../material/reports/ai-settings-hierarchy-simplification-research-2026-11-27.md)，裁决与实施见 [ZP-2026-0182](../../tasks/verifying/ZP-2026-0182-ai-settings-provider-management-simplification.md)）
- Deciders: qzq
- Sources: 用户确认“现在对标的是 OpenBitFun / OpenClaw / OpenCode 这种偏 Agent 的开源项目”；[OpenBitFun 工作流程 UI 调研](../../material/reports/openbitfun-work-timeline-research-2026-09-19.md)、[Agent 日志自排障调查](../../material/reports/agent-log-self-diagnosis-research-2026-09-18.md)、[助理工作空间与权限产品形态调研](../../material/reports/assistant-workspace-permission-product-research-2026-09-15.md)、[AI 设置流程与界面模式调查](../../material/reports/ai-settings-ui-patterns-research-2026-09.md)；2026-09-29 增补来源：[智谱 ZCode 连接与 Provider 配置调查](../../material/reports/zcode-provider-connection-research-2026-09-28.md)。

## Context

z-pet 已不只是带桌宠舞台的聊天客户端。当前产品边界已经包含自有会话、流式轮次、工具执行、任务与权限、工作记录、诊断、自有空间和持续助理方向。Cherry Studio、Open WebUI 等通用 AI Chat 项目仍能提供局部界面参考，但不能代表这套 Agent 生命周期和数据边界。

仓库已有多份 OpenBitFun、OpenClaw、OpenCode 专项调查，却缺少统一的对标优先级，导致“界面参考”和“产品 / 架构对标”容易被混为同一层级。2026-09 的 AI 模型配置发行审计又暴露了第四类问题：provider 账号连接、订阅 endpoint 和首启配置缺少一个明确的非通用 Chat 对标对象，智谱 ZCode 是当前最贴合这一问题的官方文档 + 开源仓库组合。

## Decision

- z-pet 的一级开源对标对象为 **OpenBitFun、OpenClaw、OpenCode、智谱 ZCode**。涉及 Agent 产品形态、聊天与工作一体化、会话 / 轮次生命周期、工具执行、权限、持久化、恢复、诊断和流式性能时，优先研究前三类实现；涉及 provider 账号连接、订阅 / 通用 endpoint 区分、首启配置和远端模型权限时，优先研究 ZCode。研究清单不必每次覆盖全部对象，只需说明与当前问题的相关性。
- **OpenBitFun** 主要用于对标桌面 Agent 工作台、个人助理、会话投影、工作时间线、交互审批和原生运行时分发；其内置 runtime 的自有 provider 矩阵与 macOS credential vault 不是 z-pet 的目标路线（见 [开源 Harness 调查](../../material/reports/open-source-harness-provider-credential-boundary-research-2026-09.md)），不对标其 Provider 协议维护方式。
- **OpenClaw** 主要用于对标长驻 Agent / Gateway、会话与工作空间、输入排队、跨表面投影、工具生命周期、审批 / 沙箱和后台任务；不对标其云端账号 / token 协议和多表面服务端架构，这些属于 z-pet 明确的非目标。
- **OpenCode** 主要用于对标 Agent loop、provider / model 路由、session / message / part 数据模型、工具输出保全、日志诊断和终端型工作流；不对标其本机配置文件与 auth store 的存储格式，它们只是设计参考，不是 z-pet 运行时依赖（见 [ai-provider-configuration](../../architecture/ai/ai-provider-configuration.done.md)）。
- **智谱 ZCode** 主要用于对标首启账号连接 / API Key 三入口、Coding Plan 专属 endpoint 与通用余额 endpoint 的显式区分、账号权益驱动的模型候选与能力未知三态、兼容协议自定义供应商和设置页组织；不可照搬其 OAuth 账号服务、套餐购买与额度展示、团队席位管理、`~/.zcode` 本机配置和服务端下发模型窗口的机制。事实固定在 [ZCode 调查报告](../../material/reports/zcode-provider-connection-research-2026-09-28.md)，落地范围由已完成的 [ZP-2026-0090](../../tasks/done/ZP-2026-0090-zcode-zhipu-account-and-coding-plan-route.md) 裁决。
- Cherry Studio、Open WebUI 等项目降为二级专项参考，只在聊天信息密度、provider 设置 IA、列表 / 表单布局或管理界面等明确范围内使用。文档必须写明适用范围，不能再把它们表述为 z-pet 的整体产品或 Agent 架构对标。
- “对标”不等于引入上游运行时或复制全部交互。调查必须固定上游版本或提交，先记录到 `docs/material/`，稳定结论再按性质晋升到 product、architecture、design、KB 或 task；实现仍服从 z-pet 自有框架、桌宠身份和两档权限等既有决策。对标资料不自动引入 OAuth、外部 harness 或账号服务。

### AI 设置的专项采用决定（2026-10-18）

维护者明确将 AI 设置定位为模型对话的基础前置功能，主要精力继续投入桌宠运行逻辑。该表面以 **OpenBitFun 已发布版本的 UI 和完整产品流程**为首要采用基线，涵盖模型池、显眼添加入口、添加 / 发现 / 编辑、共享服务维护、保存与验证、删除和失败恢复，不再为这些通用流程另行设计一套体系。

- 当前固定基线为 OpenBitFun v1.0.6；[采用证据](../../material/reports/ai-settings-openbitfun-adoption-2026-10-18.md)记录 SHA、代码位置与验证局限。实现时只为 z-pet 已有数据、真实能力和原生边界做必要适配，记录原因，不追随浮动 main 或反复横向选型。
- 已确认的页面方向为默认模型池与常驻「添加模型」主按钮，供应商 / 连接降为来源和次级维护；允许删除最后模型并回到正常空态。
- 保留当前模型身份、凭据与持久化、聊天选模和 Provider 运行时，不引入上游 React、外部 harness、凭据存储格式、未支持的订阅能力或尚未开放的模式。采用产品流程不等于复制整个系统。
- 这项决定仅收敛 **AI 设置 UI 与配置产品流程**的选型优先级；对外部账号 / 协议事实及其他 Agent 领域的对标边界仍按上文执行。
- 这是已接受的方向，尚不表示新页面已实现。实施状态、必要适配与验收由 ZP-2026-0127 承接，现行实现文档在落地时同步。
- 2026-11-27 补充：维护者依据 [v1.0.12 对照调查](../../material/reports/ai-settings-hierarchy-simplification-research-2026-11-27.md) 裁决「管理服务商」窗口按 OpenBitFun「管理连接」的服务商层形态收敛——每个服务商配置只保留编辑与删除，模型测试只挂在模型池行，设置内不再有聊天启动入口；「检查认证」只从设置页移除，Pi 认证运行时链路保留，运行时退役另行决定。窗口不展开模型行，模型池仍是逐模型查看与操作的唯一设置表面；AI 设置用户可见术语统一为「服务商」与「API Key」。该裁决沿用本节“已发布版本优先、控制自研投入”的原则，明细、实施与验收由 [ZP-2026-0182](../../tasks/verifying/ZP-2026-0182-ai-settings-provider-management-simplification.md) 承接。

## Consequences

- 新增或修改 Agent 能力时，研究清单默认先覆盖一级对标对象中与问题相关者，并说明每家与当前问题的相关性；不要求为了凑齐名单分析无关模块。
- 涉及 provider 账号连接、订阅 endpoint、模型权限或首启配置的研究，除 ZCode 外仍可引用 OpenBitFun / OpenCode 的对应模块，但必须写明各自证据时点。
- 旧文档中的 Cherry Studio / Open WebUI 调研继续作为历史证据有效，但其结论默认只覆盖原文明确讨论的 UI 或设置场景。
- 流式性能评估不能只看首字时间；还需验证增量投影是否局部更新、输入框是否保持节点与焦点、诊断与持久化是否避开逐 token 同步重写，以及长会话 / 工具事件下的磁盘和主线程开销。
- 一级对标项目会持续演进；ZCode 开源仓库自 2026-09-20 才存在且无开发历史，引用时必须固定 tag / commit 和核对日期。没有固定版本、代码位置或可复现观察时，只能作为待验证线索，不能直接写成 z-pet 的当前实现事实。

## Alternatives

- 继续以通用 AI Chat 项目为主要对标：能解释聊天和设置表面，但覆盖不了工具、权限、任务、恢复和 Agent 诊断等核心问题。
- 只对标 OpenBitFun：产品形态最接近，但不足以单独覆盖长驻 Gateway / 多表面投影和终端 Agent 数据模型。
- 把 ZCode 仅当作“又一个智谱文档来源”而不升级为对标对象：会继续缺少 provider 账号连接与订阅 endpoint 维度的参照系，0090 一类任务没有稳定的外部事实锚点。
- 只按单次需求临时选项目：短期灵活，但会让报告口径、架构取舍和 UI 参考反复漂移。
