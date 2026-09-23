ID: ZP-2026-0073
Kind: feature
Priority: P1
Title: Agent 友好型应用控制面与桌宠包导入闭环
Owner: qzq
Created: 2026-09-24
Updated: 2026-09-24
Scope: product, ai, assistant, suite, preferences, tauri, skill
Source: user-request（Agent 友好型项目审计与开发计划）
Related: ZP-2026-0018, ZP-2026-0023, ZP-2026-0030, ZP-2026-0049, ZP-2026-0057

# Agent 友好型应用控制面与桌宠包导入闭环

## 当前交接摘要（2026-09-23）

- 已完成：只读审计确认现有 Pi 文件 / 搜索助理、任务级审批、工作记录、开放桌宠包格式和控制台导入事务已经可用。
- 核心缺口：聊天 Agent 能操作外部资料，但没有受控的 z-pet 应用工具；套组导入和 AI 配置仍然只能由控制台 UI 完成。
- 本版交付：确定 Agent 友好型项目的定义、App Control Broker 边界、首个桌宠包导入纵向切片和后续 AI 配置切片。本提交只记录计划，不宣称应用控制能力已经实现。
- 下一步：先实现能力发现与 `.zpet/.zip/目录` 的检查、预览、确认、安装闭环；AI 配置必须在密钥交互方案确定后独立实现。

## 目标

让用户可以在桌宠聊天中交代应用内任务，并获得与当前实例状态一致的结果。Agent 不应依赖猜测 UI、直接调用任意 Tauri command 或通过 Shell 修改 app-private 数据，而应使用稳定、版本化、可审计的应用工具契约。

第一版以“帮我导入这个桌宠包”为验收主线，完整覆盖：能力发现、用户选择资源、包检查、低敏预览、一次明确确认、事务式安装、结果回传和可选切换。导入默认创建新套组且不切换当前桌宠，沿用现有套组导入产品语义。

## Agent 友好型项目的契约

应用工具必须同时满足：

1. **可发现**：返回当前应用版本、平台、模型路线、可用能力、前置条件和不可用原因。
2. **可解释**：每个工作流有结构化步骤、输入、权限、预期副作用和用户可见的下一步。
3. **可预览**：写入、安装、切换和配置变更先生成计划或预览，不把自然语言当成确认。
4. **可授权**：高风险动作复用现有任务级审批；模型不能自行授予权限。
5. **可执行**：提交使用原生领域服务和事务，不直接写 preferences、plugin store 或凭据文件。
6. **可追踪**：返回稳定的 operation / task 标识、状态、错误码、结果摘要和恢复建议。
7. **可保护**：密钥、私有路径、其他桌宠空间和原始 provider payload 不进入模型上下文或普通审计记录。

## 目标架构

新增独立的 **App Control Broker**，与现有文件助理 Broker 并列：

```text
Pet Chat / External Agent
        |
        v
Versioned App Tool Contract
        |
        v
App Control Broker（能力、预览、审批、CAS、审计）
        |
        +--> Suite Package Service / Preferences Service
        +--> AI Settings Service / Credential Boundary
        +--> Console navigation and result projection
```

Broker 只暴露语义化工具，不暴露任意 Tauri invoke、DOM、renderer state 或通用 preferences 大对象。聊天 UI、控制台 UI 和未来窄 MCP adapter 共用同一套领域服务和错误码。

## 分阶段交付

### P0：能力目录与工具契约

新增版本化 capability manifest 和只读工具：

- `app.list_capabilities`
- `app.explain_workflow`
- `suite.list`
- `ai.connection.list`（只返回脱敏连接、模型和能力状态）

manifest 至少包含：工具版本、平台与 route 前置条件、权限类型、是否需要用户选择、是否产生副作用、是否可回滚、不可用 reason code 和推荐的 UI fallback。

这一步先让桌宠能准确回答“当前支持什么”“为什么现在不能做”“我需要下一步做什么”，不允许模型把能力缺失包装成成功。

### P1：桌宠包导入首个纵向切片

新增受控工具：

- `suite.package.select`：由宿主打开文件 / 目录选择器，返回 opaque resource handle。
- `suite.package.inspect`：复用现有 package source 校验，返回包名、作者、版本、来源、素材 / 路由数量、预览、人格摘要和稳定警告码。
- `suite.package.preview_install`：生成待执行计划、目标新套组身份、资产写入范围、人格导入选项和风险。
- `suite.package.install`：只接受未过期的 preview token 和用户确认，调用现有 importer / preferences service 完成事务安装。
- `suite.activate`：单独的可选动作，明确切换当前桌宠，不与安装隐式合并。

约束：

- 只支持既有 `.zpet`、`.zip` 和开放目录边界；不允许 Agent 自定义安装器。
- 安装失败必须复用现有回滚和错误分类，返回 `legacy_package_version`、`missing_required_slot`、`unsafe_path`、`invalid_manifest` 等稳定错误码。
- 默认不覆盖既有套组、不切换当前套组、不导入凭据。
- 预览与提交之间检查 package identity、preferences revision、路径身份和任务取消状态，防止竞态和替换。

### P2：AI 配置导入与启用

在密钥边界单独设计后，新增：

- `ai.connection.prepare`：接收 provider、service preset、base URL、模型和兼容模式等非敏感字段，生成草稿。
- `ai.connection.inspect`：返回缺失字段、路由能力和凭据状态，不返回密钥。
- `ai.connection.test`：对草稿发起最小连接测试，返回脱敏诊断。
- `ai.connection.commit`：经用户确认后保存 app-scoped 配置。
- `ai.connection.activate`：单独设置默认连接 / 模型。

API Key、OAuth 或其他 secret 只能通过前台安全输入、已有 credential store 或用户显式选择的加密备份流程进入 native boundary。模型只能获得 `credentialPresent`、错误类别和下一步建议。

### P3：外部 Agent skill 与窄 MCP

把同一套 broker contract 封装为可发现的 `z-pet` skill / MCP 窄接口，至少覆盖：

- 包格式与 slot profile 查询；
- validate / preview / install；
- 导入失败修复建议；
- 当前实例能力查询。

外部 Agent 可以负责素材生成、QA 和打包，但最终安装仍回到 z-pet 的受控 broker。禁止通过 skill 直接修改 preferences、调用 provider 或读取凭据。

### P4：验证与产品化

建立真实验收矩阵：

- Agent 从自然语言完成包选择、检查、预览、确认、安装和结果回传。
- 用户拒绝、取消、窗口关闭、包被替换、旧版包、缺素材、重复导入和安装失败均有真实状态。
- 导入后当前桌宠保持不变；显式 activate 才切换。
- Chat、Console 和外部 skill 对同一包得到一致的校验和安装结果。
- AI 配置测试失败、缺少密钥、模型不可用和保存竞态不泄漏 secret。
- `npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过；桌面 WebView 验收覆盖审批和结果投影。

## 非目标、风险与回滚

- 不把完整 OpenClaw / OpenBitFun / Pi CLI 引入默认运行时。
- 不开放任意页面导航、DOM 自动化、任意 Tauri command、后台调度或通过 Shell 修改 app-private 数据。
- 不把 `.zpet` 变成凭据容器，不让导入包改变本机 AI 授权。
- 不把 `full` 权限解释成绕过操作系统权限或领域工具契约。
- 首版不把安装和 activate 合并，避免误切换当前桌宠。

若 broker 实现需要回退，保留现有控制台导入和 AI 设置 UI；删除 chat tool registration 不应影响现有文件助理、套组数据或凭据。领域服务和 package importer 不做破坏性迁移，优先通过新 adapter 接入。

## 当前事实入口

- [桌宠助理产品说明](../../product/桌宠助理产品说明.md)
- [助理工作空间与权限架构](../../architecture/ai/companion-assistant-workspace.done.md)
- [自有聊天框架](../../architecture/ai/companion-chat-framework.doing.md)
- [开放桌宠包格式](../../product/开放桌宠包格式.md)
- [套组与 asset store 架构](../../architecture/assets/pet-suite-package-and-asset-store.done.md)
- [Hatch skill / MCP 路线](../../development/deferred/2026-06-10-hatch-skill-and-mcp-route.md)
- [Agent 产品对标基线](../../KB/decisions/0006-agent-product-benchmark-baseline.md)

## 初始验收用例

1. 用户说“帮我导入 `/Downloads/foo.zpet`”：Agent 能检查文件、展示预览、等待确认，确认后安装新套组并报告套组名和资源数量。
2. 用户说“把刚才导入的桌宠设为当前桌宠”：Agent 必须单独展示 activate 计划并取得确认。
3. 用户说“导入这份 AI 配置”：Agent 能识别非敏感字段，说明缺少 API Key，并引导用户在安全输入界面补充；不能声称已连接。
4. 用户询问“我现在能做什么”：Agent 返回当前实例真实能力和不可用原因，不依赖模型记忆猜测。

## 计划版本记录

- v1（2026-09-24）：完成现状审计、目标契约、App Control Broker 边界、桌宠包导入首片、AI 配置后续片和验收矩阵；尚未实现 broker 代码。
