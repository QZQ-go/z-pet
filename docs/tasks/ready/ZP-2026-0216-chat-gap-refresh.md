ID: ZP-2026-0216
Kind: research
Priority: P1
Title: 复核 AI 桌宠聊天现状并更新改进优先级
Created: 2026-12-19
Updated: 2026-12-19
Related: ZP-2026-0214, ZP-2026-0193, ZP-2026-0195, ZP-2026-0186

# 复核 AI 桌宠聊天现状并更新改进优先级

## 当前交接摘要

[10 月的 BitFun / ZCode 聊天缺口调查](../../material/reports/bitfun-zcode-chat-window-gap-research-2026-10-11.md)和[工作过程时间线规范](../../design/chat-window-ui-design.md#工作过程时间线)是现有依据。12 月宿主轮次建设已实现后台执行、重开恢复、轮次投影和按会话停止。因此旧报告中的清单不能直接当成今天的待办。

产品原则现已由 [ADR 0016](../../KB/decisions/0016-desktop-pet-first-agent.md) 确认。桌宠身份、关系、表现和陪伴是第一优先级。Agent 能力是让桌宠在交流之外完成用户委托的附加能力。

## 目标与验收

- 以当前代码、产品规范、设计规范、近期开发表现为事实，逐条复核旧报告的 gap、优先级和边界。
- 重点检查轮次事件顺序、后台任务和恢复、桌宠表现交接、草稿、上下文提示、消息资料、会话管理和工作结果可见性。
- 区分已实现且有验收证据、部分覆盖、仅在规范内定义、当前缺口和不应引入的通用 Agent 功能。指出与旧报告相冲突的实现变化。
- 从桌宠体验优先的产品定位给出少量明确下一步、顺序、依赖、影响面和验收指标。分清陪伴聊天与用户委托任务的信息密度。
- 新增一份日期和代码基线明确的复核报告到 `docs/material/reports/`，链接旧报告和当前事实源。将新报告登记到 `docs/material/README.md`。
- 将已确认且有跨会话价值的用户体验边界提升到产品 / 设计文档。没有依据的功能建议继续标为建议，不写成产品承诺。

## 约束

- 使用当前批准的聊天窗口与 embedded companion stage 作为基线。既有外置桌宠编队草案仍是暂缓方向，本任务不反转该决定。
- 用户工作能力不能倒推成需要复制完整通用 Agent 平台、Harness、工作台或工具权限系统。
- 保留“普通聊天简洁，工作过程按真实结果展开”的定位。不向聊天输出隐藏推理、原始 provider payload 或原始工具 JSON。

## 资源建议

低成本 Agent 适合完成代码事实盘点、按来源逐项比对旧报告、找出近两个月解决过的缺口并起草证据表。让 GPT-6.3 Astra 与维护者聚焦产品优先级、会话层级及范围取舍，避免让低成本 Agent 单独决定聊天体验方向。

## 依赖与后续

不等待 NSH 补测，可与 [0215](./ZP-2026-0215-nsh-readiness-and-cost-check.md) 并行。结果作为 [0217](./ZP-2026-0217-chat-event-stream-and-recovery.md)、[0218](./ZP-2026-0218-companion-chat-experience.md)、[0219](./ZP-2026-0219-chat-message-references.md) 和 [0220](./ZP-2026-0220-chat-context-and-session-followup.md) 的拆分依据。
