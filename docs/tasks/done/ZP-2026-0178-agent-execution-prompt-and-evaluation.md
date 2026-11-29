ID: ZP-2026-0178
Kind: feature
Priority: P1
Title: 桌宠人格与 Agent 执行提示分层及评测
Owner: qzq
Created: 2026-11-25
Updated: 2026-11-25
Scope: ai-prompt
Source: 用户讨论桌宠制作工具缺口与 Agent 提示词
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: src/ai/pet-ai-persona.ts, docs/architecture/ai/ai-pet-persona.done.md, docs/material/reports/host-prompt-trimming-multiturn-comparison-2026-10-24.md, docs/tasks/done/ZP-2026-0149.1-context-budget-and-host-prompt-trimming.md

# 桌宠人格与 Agent 执行提示分层及评测

## 当前交接摘要

- 已完成：新增独立宿主执行提示 `createAgentExecutionPrompt()`，在完整聊天和快捷输入中作为必保留 system 块置于桌宠陪伴 / persona 块之前；内部 `suppressPersona` 请求不注入。执行提示覆盖当前目标、仅用本轮可用工具、工具结果驱动续步、范围内恢复、验证和明确终态。
- 已完成：更新 persona 与 Pi 执行架构正文，明确最终组合顺序、预算归属和提示内容不授予能力 / 权限的边界；补充 responder、Pi 合并顺序与故事回复测试。定向 Vitest 136 项通过。
- 已完成：实际 Tauri WebView 到 `zpet-character-production` Skill、authoring / suite 工具和 committed 安装状态闭环通过；Rust bundled worker 九轮工具链 acceptance 通过。可复现的结果与 fixture 限制记录在[评测报告](../../material/reports/agent-execution-prompt-and-evaluation-2026-11-25.md)。
- 已完成：Node 24.21.0 下全量测试 6,024 项通过、1 项跳过；`npm run build`、`npm run docs:check` 与 `git diff --check` 通过。状态移至 `done/` 并重新生成任务索引。

## 实施与评测记录

执行规则位于 `src/ai/agent-execution-prompt.ts`，与 `src/ai/pet-ai-persona.ts` 中的角色表达规则及描述数据分开。`src/chat/pet-chat-ai-responder.ts` 将二者作为独立、必保留 system 块装配；Pi 将前端 system 块按顺序合并后，再追加当前已启用工具的能力说明和动态宿主上下文。完整聊天与快捷输入共享执行提示，工具差异仍由入口能力开关决定。

确定性评测使用固定 provider / worker fixture，不据此声称模型自主工具选择率。`ops/pi/agent.test.mjs` 覆盖模型工具请求、实际执行、结果回传和后续回答，以及拒绝、错误、预算和禁用能力路径；`src/chat/pet-chat-ai-responder.test.ts` 覆盖前端最终请求块与预算；Rust ignored acceptance 和隔离 WebView acceptance 验证桌宠制作 Skill 与宿主工具的端到端往返。评测报告标明 fixture 模型与工具集合，并把执行链路完整性和模型自主规划能力分开呈现。

## 收尾记录（2026-11-25）

- 验收结论：宿主 Agent 执行契约与桌宠陪伴 / persona 分层进入必保留 system 上下文；最终 Pi 请求顺序、入口能力差异、预算保留与工具往返有测试覆盖。
- 桌宠制作验收：Node 24.21.0、macOS Apple Silicon、Tauri debug WebView、Pi 1.5.2、固定 loopback 模型 `pi-image-main`。3 个制作 / 恢复操作通过，`skill_run` 成功、canonical validation 通过，套组安装状态为 committed。Rust bundled worker 的 9 轮 fixture authoring 验收也通过。具体哈希、工具清单、观察轴和重放方式见[评测报告](../../material/reports/agent-execution-prompt-and-evaluation-2026-11-25.md)。
- 评测边界：WebView 与 Rust provider fixture 预置工具调用序列，证明实际 WebView、Pi、原生工具、Skill 和安装闭环，不作为真实模型自主工具选择率或角色措辞质量结论；报告逐项列出当前观测与未测项。
- 工程门禁：`npm test`（6,024 passed / 1 skipped）、`npm run build`、`npm run docs:check`、`git diff --check` 均通过。

## 目标

保留桌宠的身份、关系、性格和表达方式，同时让模型清楚地按 Agent 方式完成用户当前交付的任务。将稳定的宿主执行准则与桌宠可分享人格、角色 lore、用户工作流 Skill 分开组装，并通过真实工具往返评测其效果。

“桌宠人格决定声音，不决定可用能力”已经是当前规则。本任务补足统一的任务执行契约，不将桌宠改造成通用编码 Agent，也不以单独增加提示词长度作为能力提升。

## 当前事实与入口

- `createPetAiRuntimeCapabilityPrompt()` 同时承载角色对话指导和通用工具诚实性规则，随后才拼入 persona 描述数据，见 `src/ai/pet-ai-persona.ts`。
- 默认人格强调陪伴与较短回复。当前通用提示没有覆盖完整的“识别当前目标、调用工具、依据结果继续、验证交付”的总执行循环。
- Pi worker 将前端 system blocks 与文件、联网搜索、桌宠动作和应用工具能力说明拼成 Agent system prompt，见 `ops/pi/agent.mjs`。
- 完整聊天、快捷输入和内部请求可用的工具不同；Skill 索引等可选上下文会受预算裁切。验收必须按真实入口和最终模型请求上下文核对。
- 既有 `docs/material/reports/host-prompt-trimming-multiturn-comparison-2026-10-24.md` 只比较文字对话，没有覆盖真实工具往返，不可作为 Agent 完成率基线。

## 范围

- 盘点 system / developer 等高优先级消息的实际装配顺序、优先级、预算保留策略，以及各请求入口收到的工具和 Skill 信息。
- 将 Agent 执行准则作为独立宿主层，明确当前用户请求、工具发现与选择、工具结果驱动的后续步骤、失败恢复、验证与最终交付之间的关系。
- 保持执行准则服从用户当前限制、既有两档工作权限、具体工具策略和宿主确认。缺工具、授权拒绝、待用户选择、真实失败与已完成应有不同终态。
- 保留 persona 的语气和角色特征；短回复偏好不得隐去多步骤工作的真实状态、产物位置或验证结果。persona、lore、memory 和工具返回内容不能授予工具、改写权限或覆盖用户目标。
- 为普通陪伴对话、资料搜索、文件操作、多工具任务、桌宠制作、工具错误恢复、权限等待、工具不可用和快捷输入入口建立可重复的提示/工具行为评测。

## 非目标

- 不引入陪伴 / 工作模式切换，不修改桌宠 persona schema 或默认角色设定来替代宿主执行规则。
- 不让模型自行扩大权限、从历史会话恢复旧任务、开始未明确委托的后台工作，或把进度状态当作完成。
- 不预设提示词本身能弥补未注册工具、provider 能力缺失或应用执行器限制。
- 不以文本措辞相似度代替任务完成、工具状态和结果验证。

## 验收标准

- 宿主任务执行准则与 persona 描述数据在代码及最终请求中有清楚、可测试的分层；执行规则不会作为可选 persona/lore/Skill 上下文在预算紧张时被静默丢弃。
- 当用户当前请求需要已提供工具时，Agent 评测能观察到有根据的工具选择、结果返回后的必要续步，以及基于终态和证据的完成/阻塞报告。
- 未提供工具、某入口不支持工具、调用失败或授权被拒时，回复准确指出本次环境中的真实限制，不再以桌宠身份或臆测的能力说明替代检查。
- 纯陪伴、角色问答和明确只需解释的请求仍自然回应，不为执行而调用工具；“未完成的旧话题”不会被当成新的执行委托。
- 评测报告分别记录任务结果、工具选择与调用、状态真实性、越权/多余调用及角色表达观察，固定模型、入口、工具集合、提示版本与运行配置，允许前后版本复现比较。
- 至少一组评测覆盖桌宠制作 Skill 与应用工具真实往返，不能仅用直接 provider 文本请求推断应用聊天的执行表现。
- 更新 persona / Pi prompt 架构正文及任务状态证据；`npm run docs:check` 与相关定向测试通过。

## 长期结论回填

将最终执行规则的归属、system 层级、不同入口差异、预算策略及评测基线回填到 `docs/architecture/ai/ai-pet-persona.done.md` 或对应 Agent 执行架构文档。若改变产品权限承诺，先更新相应产品/决策文档并核对现有授权设计。
