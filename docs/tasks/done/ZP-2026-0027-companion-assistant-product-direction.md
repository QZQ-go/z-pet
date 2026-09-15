ID: ZP-2026-0027
Kind: research
Priority: P1
Title: 桌宠助理工作空间与权限产品方向调研
Owner: qzq
Created: 2026-09-15
Updated: 2026-09-15
Scope: product, ai, assistant-workspace, permissions
Source: user-request（助理自有工作空间、可访问空间外资源、需审批与完全开放两档）
Related: ZP-2026-0018, ZP-2026-0021, ZP-2026-0022

# 桌宠助理工作空间与权限产品方向调研

## 目标与用户约束

用户希望桌宠具备实际工作能力，并明确指出：每次选择项目或工作目录的专业 Agent 入口不符合 z-pet 调性；应参考 OpenClaw / OpenBitFun 的助理体验，自动拥有自己的工作空间，访问范围可以延伸到空间外，权限采用“需审批 / 完全开放”两档。

本任务调研外部产品的真实机制，给出产品方向、权限语义、典型旅程和分阶段范围。用户已确认所述流程符合预期，并要求将方针记录为项目事实。本会话最终范围是文档提交推送，不开始代码工作或创建实施任务。

## 验收

- [x] 以当前官方资料与固定源码版本核对 OpenClaw / OpenBitFun，区分发布版、主分支、历史材料和本次未实机验证内容。
- [x] 明确默认工作空间与访问权限的关系，并定义两档模式的实际行为。
- [x] 用“读取运维记录并产出总结 / 更新记录”的完整场景检验入口、审批、执行、停止和结果。
- [x] 提出符合桌宠调性的近期范围、后续方向及不适合照搬的参考机制。
- [x] 分离外部研究证据与 z-pet 产品建议，建立可继续讨论的草案。
- [x] 完成文档链接和差异检查。
- [x] 用户确认产品方针，长期定义提升到 product 与 accepted ADR，调研归档。

## 研究入口

- [AI 聊天产品定义](../../product/AI桌宠聊天产品说明.md)
- [Pi 执行层现状](../../architecture/ai/pi-execution-layer.done.md)
- [自有框架决策](../../KB/decisions/0001-own-companion-chat-framework.md)
- [UI North Star](../../design/ui-north-star.md)

## 交付与证据

- [外部调研报告](../../material/reports/assistant-workspace-permission-product-research-2026-09-15.md)：固定 OpenClaw / OpenBitFun 提交、官方文档、权限代码证据、比较与局限。
- [产品方向草案](../../draft/companion-assistant-workspace-and-permissions.md)：定位、自有空间与多宠归属、两档权限矩阵、任务内授权、具体旅程、近期 / 后续范围及验证目标。
- [正式产品定义](../../product/桌宠助理产品说明.md) 与 [ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md)：已确认方针的长期事实源。

2026-09-15：完成双项目并行只读调研与关键源码复核。OpenClaw 明确 workspace 与实际权限分离；OpenBitFun 的个人助理自动创建专属空间，并对外部文件路径产生额外权限意图。两者的权限模式均比两档复杂，不直接照搬。

研究建议是“桌宠助理 + 自动自有空间 + 可访问空间外的两档权限”，先完成文件 / 笔记工作的真实交付，再扩展办公资料、网页与明确委托的持续任务。用户已确认并纳入正式产品方向；本轮没有实施新文件权限、修改用户机器授权或执行截图里的运维任务。

复核修正了 OpenClaw allowlist 快速路径和无人值守 fallback 的表述，并统一草案中的外部只读、自有空间写成果及停止语义。`npm run docs:check` 与差异格式检查通过；本轮为研究文档交付，无运行时代码变动，不以已有测试数量充当本次功能验收。

## 确认与收尾

2026-09-15，qzq 确认“你说的就是我理想的流程”，随后明确本会话仅记录方针并提交推送文档。长期定位、自动自有空间、外部访问、两档权限、任务范围审批、真实结果和建设顺序进入正式产品定义与 ADR 0004；草案保留为形成过程，具体存储与窗口生命周期等工程细节留待后续任务。

同步 product 索引、聊天 / 个性产品文档、自有框架 ADR 与架构入口、Agent 导航。当前任务以调研与产品决策完成归档，不表示文件助理已经实现；没有新建实施任务。

提交验证：`npm test -- --reporter=dot` 为 206 文件 / 2,083 测试通过；`npm run build` 通过；随后继续完成文档定稿，`npm run docs:check`、`npm run check:submodules` 和差异检查通过。测试与构建仅证明现有代码基线通过，不充当尚未实现的工作能力验收。
