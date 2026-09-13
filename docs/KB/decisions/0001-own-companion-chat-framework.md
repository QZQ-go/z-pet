# z-pet 自有桌宠聊天框架

- Status: accepted
- Date: 2026-09-12
- Deciders: qzq
- Sources: 本次用户指令、[ZP-2026-0018](../../tasks/doing/ZP-2026-0018-companion-chat-foundation.md)、[DeepSeek Harness 调查](../../tasks/proposed/ZP-2026-0012-deepseek-harness-integration-decision.md)、[Pi 等轻量架构调查](../../material/reports/ai-chat-agent-lightweight-architecture-research-2026-09.md)

## Context

现有项目已具备 AI Gateway、聊天历史、persona 和桌宠反馈。DeepSeek Harness 与 Pi 调查提出过复用完整后端、sidecar、底层 agent core 等方案，但调查建议尚不等于产品路线。

用户本次明确：“我们还是要自己实现桌宠聊天的框架”，并要求整理项目现状和调研资料、开始构建。

## Decision

z-pet 拥有桌宠聊天框架的产品与应用层：会话、轮次、人格和上下文组织、数据归属、陪伴表现与能力策略。底层模型 SDK、Agent loop 或工具执行实现仍可复用；具体包、进程形态和接入时机另行验证。

因此，既有 DeepSeek Harness host adapter PoC 建议不作为自有框架建设的前置；不会据此将完整 DeepSeek Harness 或 Pi coding-agent 提升为默认产品内核。桌宠的原生窗口、套组和受控动作 runtime 继续由 z-pet 拥有。

本决策仅确认框架所有权与建设方向，不批准 Pi 正式依赖、Node sidecar、云 relay、工作模式、自动长期记忆或新的工具权限。

## Consequences

- 可以立即在现有 Gateway / ConversationStore 基础上推进，不必等待外部 Harness 成熟。
- z-pet 需要对轮次生命周期、错误、取消、上下文、身份隔离和用户可理解的数据策略负责。
- 先完成可验证的聊天闭环，后续通过窄 adapter 评估可复用组件；通用工具不得直接控制 Pet Runtime。
- 外部研究材料保留其日期和版本，不把历史调查中的未实现清单照搬为当前待办。

2026-09-13 后续落实：用户确认推进 `rust-genai` 方向，首轮以稳定版 `genai 0.6.5` 替换 OpenCode Go native 聊天传输，见 [ZP-2026-0019](../../tasks/doing/ZP-2026-0019-rust-genai-chat-transport.md)。这落实了本决策允许复用底层 SDK 的边界；会话、人格、轮次、凭据和桌宠动作策略继续由 z-pet 拥有。

## Alternatives

2026-09-13 后续实验授权：用户明确要求开发 Pi 接入版，见 [ZP-2026-0020](../../tasks/verifying/ZP-2026-0020-pi-chat-experiment.md)。允许在开发模式验证 `pi-ai` / `pi-agent-core` 与 Node 请求进程；这修订了“尚未批准 sidecar 实验”的实施状态，但不代表批准正式分发、完整 coding-agent、工具权限或接管产品数据。后续判断应比较实际效果和总维护成本，不能因为保留桌宠 UI 就否定复用 Agent 后端。

完整 Harness 承载产品会带来原生壳、分发和体验的适配责任；仅嵌入完整 coding CLI 也不能替产品承担会话和工具策略。因此当前选择自有框架。未来外部后端可以作为可选能力重新评估，不与本决策冲突。
