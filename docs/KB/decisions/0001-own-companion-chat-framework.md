# z-pet 自有桌宠聊天框架

- Status: accepted
- Date: 2026-09-12
- Deciders: qzq
- Sources: 本次用户指令、[ZP-2026-0018](../../tasks/done/ZP-2026-0018-companion-chat-foundation.md)、[DeepSeek Harness 调查](../../tasks/invalid/ZP-2026-0012-deepseek-harness-integration-decision.md)、[Pi 等轻量架构调查](../../material/reports/ai-chat-agent-lightweight-architecture-research-2026-09.md)

## Context

现有项目已具备 AI Gateway、聊天历史、persona 和桌宠反馈。DeepSeek Harness 与 Pi 调查提出过复用完整后端、sidecar、底层 agent core 等方案，但调查建议尚不等于产品路线。

用户本次明确：“我们还是要自己实现桌宠聊天的框架”，并要求整理项目现状和调研资料、开始构建。

## Decision

z-pet 拥有桌宠聊天框架的产品与应用层：会话、轮次、人格和上下文组织、数据归属、陪伴表现与能力策略。底层模型 SDK、Agent loop 或工具执行实现仍可复用；具体包、进程形态和接入时机另行验证。

因此，既有 DeepSeek Harness host adapter PoC 建议不作为自有框架建设的前置；不会据此将完整 DeepSeek Harness 或 Pi coding-agent 提升为默认产品内核。桌宠的原生窗口、套组和受控动作 runtime 继续由 z-pet 拥有。

初始决策仅确认框架所有权与建设方向，不批准 Pi 正式依赖、Node sidecar、云 relay、工作模式、自动长期记忆或新的工具权限。后续 Pi 实验授权与采用方向见下文，不能把初始范围当成永久禁止复用执行器。

## Consequences

- 可以立即在现有 Gateway / ConversationStore 基础上推进，不必等待外部 Harness 成熟。
- z-pet 需要对轮次生命周期、错误、取消、上下文、身份隔离和用户可理解的数据策略负责。
- 先完成可验证的聊天闭环，后续通过窄 adapter 评估可复用组件；通用工具不得直接控制 Pet Runtime。
- 外部研究材料保留其日期和版本，不把历史调查中的未实现清单照搬为当前待办。

2026-09-13 后续落实：用户确认推进 `rust-genai` 方向，首轮以稳定版 `genai 0.6.5` 替换 OpenCode Go native 聊天传输，见 [ZP-2026-0019](../../tasks/done/ZP-2026-0019-rust-genai-chat-transport.md)。这落实了本决策允许复用底层 SDK 的边界；会话、人格、轮次、凭据和桌宠动作策略继续由 z-pet 拥有。

## Alternatives

2026-09-13 后续实验授权：用户明确要求开发 Pi 接入版，见 [ZP-2026-0020](../../tasks/done/ZP-2026-0020-pi-chat-experiment.md)。允许在开发模式验证 `pi-ai` / `pi-agent-core` 与 Node 请求进程；这修订了“尚未批准 sidecar 实验”的实施状态，但不代表批准正式分发、完整 coding-agent、工具权限或接管产品数据。后续判断应比较实际效果和总维护成本，不能因为保留桌宠 UI 就否定复用 Agent 后端。

完整 Harness 承载产品会带来原生壳、分发和体验的适配责任；仅嵌入完整 coding CLI 也不能替产品承担会话和工具策略。因此当前选择自有框架。未来外部后端可以作为可选能力重新评估，不与本决策冲突。

## 2026-09-13 Pi 采用方向确认

在真实桌宠聊天与受限文件工具闭环验收后，qzq 明确确认“已经非常值得把 pi 进行纳入”，要求推进下一步并先提交当前工作。因此 Pi AI / Agent Core 从去留实验转入正式集成准备，后续工作见 [ZP-2026-0022](../../tasks/done/ZP-2026-0022-pi-integration-readiness.md)。

- Pi 承担模型调用、流式响应和 Agent 工具循环；z-pet 继续拥有产品会话、人格与上下文策略、凭据存储、工具授权及 Pet Runtime。
- 采用方向不等于立即启用发布版。先验证 Node 分发、进程生命周期、锁定版本的许可证与供应链，以及已有路由的兼容性，再逐步替换重复实现。
- 本次提交保留开发模式门控、窄供应商范围和默认关闭的文件工具；不引入完整 coding-agent、不扩大工具权限、不改变发布设置，也不代替维护者选择 z-pet 自身许可证。

## 2026-09-15 桌宠助理方向确认

qzq 确认“自有空间、可访问外部资源”的桌宠助理方向。该日期记录中提出的“需审批 / 完全开放两档”后来由 [ADR 0004](./0004-companion-assistant-workspace-and-permissions.md#2026-12-05-更新) 于 2026-12-05 明确取代。当前产品使用极简 Agent 权限体验：用户明确提出的范围内直接使用已有工具，只有范围缺失或明显扩大时才通过普通对话澄清，见[产品定义](../../product/桌宠助理产品说明.md#极简权限体验)。原先不承诺工作能力的范围属于初始阶段；新的产品目标继续由 z-pet 拥有任务与数据策略，不要求用户先选项目目录或接入完整外部 Agent。本轮只记录方针并提交文档，具体实现尚未开始。
