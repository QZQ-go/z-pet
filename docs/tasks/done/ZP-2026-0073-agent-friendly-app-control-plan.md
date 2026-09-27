ID: ZP-2026-0073
Kind: feature
Priority: P1
Title: Agent 友好型应用工具契约与桌宠包 Inbox 导入闭环
Owner: qzq
Created: 2026-09-24
Updated: 2026-09-27
Scope: product, ai, assistant, suite, preferences, tauri, workspace-inbox, skill
Source: user-request（Agent 友好型项目审计与开发计划）
Related: ZP-2026-0018, ZP-2026-0023, ZP-2026-0030, ZP-2026-0049, ZP-2026-0057

# Agent 友好型应用工具契约与桌宠包 Inbox 导入闭环

## 当前交接摘要（2026-09-27）

- 已完成 P0 + P1 实现：能力目录（`app.list_capabilities` / `app.explain_workflow` / `suite.list` / `ai.connection.list` / `inbox.status`）与桌宠包 Inbox 导入闭环（`suite.package.select` → `inspect` → `preview_install` → 用户确认卡 → `install`，可选 `suite.activate`）全部落地。
- 链路：Pi worker（`ops/pi/app-tools.mjs`，协议 v6 新增 `appTools` 能力位）→ Rust transport（`StreamItem::AppToolCall`）→ TaskGuard `authorize_app_tool` → 宿主前端执行器（`src/assistant/assistant-app-tools.ts`，pet-chat 窗口装配）。只读工具在 Rust 本地执行；副作用工具把任务置为 `waiting-host`，由聊天确认卡经 `assistant_resolve_app_tool` command 回传，Rust 侧按 per-tool 严格 schema 校验后才回给模型。
- Inbox 协议落地：`workspace/inbox/<requestId>/payload.<ext>|package/` + `request.json`（ready marker）+ `receipt.json`（持久回执，installed/rejected）。`assistant/inbox.rs` 负责 deliver / verify_payload（hash + 大小上限 + ready marker）/ status / write_receipt；上限 16 个 request，满则 `inbox-full`。
- 安装语义按计划执行：默认不覆盖、不切换 active、不导凭据；preview 指纹绑定 `payloadSha256|requestId|operationId|preferencesRevision|plannedSuiteId`，install 时 revision 变化报 `preview-expired`，hash 不符报 `preview-mismatch`；前端复验 file 类 payload hash，Rust install 前再次 `verify_payload`；install 走既有 importer + `appendImportedSuite({operationId})` 接入 `state/imports` journal（begin/mark/finish + asset registry 刷新 + receipt）；`full` 权限也不能绕过确认卡。
- 错误码统一 kebab-case（如 `preview-expired`、`user-declined`、`inbox-full`、`package-not-ready`）。
- 验证状态：`npm test`（3057 通过，含 `ops/pi` 160 项与新增 executor 7 项 / controller host-request 3 项）、`npm run build`、`npm run docs:check`、`npm run check:submodules`、`cargo test --lib`（369 通过）、`npm run build:pi`（manifest protocolVersion 6）全部通过。
- 遗留切片：P2 AI 配置导入、P3 外部 Agent skill/MCP、控制台导入路径接 imports journal、inbox bounded retention 自动清理（当前仅数量上限）、目录 payload 的前端 hash 复刻（Rust 侧已覆盖）。
- 下一步：本任务 P0+P1 验收完成；P2/P3 另立任务推进。

## 目标

让用户可以在桌宠聊天中交代应用内任务，并获得与当前实例状态一致的结果。Agent 不应依赖猜测 UI、直接调用任意 Tauri command 或通过 Shell 修改 app-private 数据，而应使用稳定、版本化、可审计的应用工具契约。

第一版以“帮我导入这个桌宠包”为验收主线，完整覆盖：能力发现、资源投递、包检查、低敏预览、一次明确确认、事务式安装、结果回传和可选切换。导入默认创建新套组且不切换当前桌宠，沿用现有套组导入产品语义。

## 已确认的所有权与数据面

0067 的统一 AppLocalData 目录是本机事实源，不是 Agent 的共享可写目录：

- `state/preferences.json` 只能通过 native preferences repository 的 revision / CAS / operationId 契约提交。
- asset index、聊天库、诊断、凭据和其他桌宠空间不通过当前桌宠的结构化工具暴露。
- 每只桌宠的 `assistant/<sha256(suiteId)>/workspace/` 是 Agent 自有工作空间，可以保存投递材料和结果。

因此本任务新增的目录边界是：

```text
AppLocalData/
  assistant/<suite-hash>/
    workspace/
      inbox/                 # Agent 投递数据面
        <request-id>/
          payload.zpet|payload.zip|package/
          request.json        # Agent 最后写入的 ready marker
          receipt.json        # 应用 owner 写入的持久回执
  state/
    preferences.json          # native owner 专属 canonical state
```

Inbox 只承载待处理输入和低敏结果回执，不承载 preferences、asset index、凭据或导入事务事实。它也不被当作任意 app data 的通用写入口。

## Agent 友好型工具契约

应用工具必须同时满足：

1. **可发现**：返回当前应用版本、平台、模型路线、可用能力、前置条件和不可用原因。
2. **可解释**：每个工作流有结构化步骤、输入、权限、预期副作用和用户可见的下一步。
3. **可预览**：写入、安装、切换和配置变更先生成计划或预览，不把自然语言当成确认。
4. **可授权**：文件投递复用现有任务级审批；安装等语义副作用必须取得绑定预览的用户确认，模型不能自行授予确认。
5. **可执行**：提交使用现有领域服务和事务，不直接写 preferences、plugin store 或凭据文件。
6. **可追踪**：返回稳定的 operation / task / request 标识、状态、错误码、结果摘要和恢复建议。
7. **可保护**：密钥、私有路径、其他桌宠空间和原始 provider payload 不进入模型上下文或普通审计记录。

## 目标架构

不新增独立的、持有第二套状态的 App Control Broker。保留版本化工具契约，并增加一个很薄的 Inbox Adapter：

```text
Pet Chat / External Agent
        |
        +--> Versioned App Tool Contract
        |          |
        |          +--> app.list_capabilities / suite.list
        |          +--> suite.package.*
        |          +--> suite.activate
        |
        +--> assistant/<suite>/workspace/inbox/
                         |
                         v
                   Inbox Adapter
                         |
                         +--> package source validation / preview
                         +--> existing package importer
                         +--> Preferences Service + native CAS
                         +--> asset store + state/imports journal
                         +--> structured result + receipt.json
```

Inbox Adapter 只负责 source resolution、请求身份、预览指纹、确认门禁和回执投影；不拥有 preferences、asset index、凭据或第二套事务。当前 package parser/importer 不为此任务重写成另一套 Rust importer，优先抽出共享 façade 供 Console、Chat 和 Inbox 使用。

第一版不启动常驻 watcher。`inbox.status`、`suite.package.preview_install` 或应用启动 / focus 时显式扫描有限数量的 request 目录；只有写入 `request.json` 后才认为请求 ready，并重新校验 payload hash、路径身份和大小上限。这样可以避免半写入文件、跨平台 watcher 语义和未明确委托的后台任务。

## 分阶段交付

### P0：能力目录与工具契约

新增版本化 capability manifest 和只读工具：

- `app.list_capabilities`
- `app.explain_workflow`
- `suite.list`
- `ai.connection.list`（只返回脱敏连接、模型和能力状态）
- `inbox.status`（返回当前桌宠 inbox 的有限请求 / 回执摘要）

manifest 至少包含：工具版本、平台与 route 前置条件、权限类型、是否需要用户选择、是否产生副作用、是否可回滚、不可用 reason code 和推荐的 UI fallback。

这一步先让桌宠能准确回答“当前支持什么”“为什么现在不能做”“我需要下一步做什么”，不允许模型把能力缺失包装成成功。

### P1：桌宠包 Inbox 导入纵向切片

新增受控工具：

- `suite.package.select`：由宿主打开文件 / 目录选择器，返回 opaque resource handle；外部路径可先投递到当前桌宠 inbox。
- `suite.package.inspect`：复用现有 package source 校验，返回包名、作者、版本、来源、素材 / 路由数量、预览、人格摘要和稳定警告码。
- `suite.package.preview_install`：读取已 ready 的 inbox request 或已选择资源，生成待执行计划、目标新套组身份、资产写入范围、人格导入选项和风险。
- `suite.package.install`：只接受未过期且与 package hash、preferences revision、request identity 绑定的 preview receipt，以及用户确认；调用现有 importer / Preferences Service 完成事务安装。
- `suite.activate`：单独的可选动作，明确切换当前桌宠，不与安装隐式合并。

Inbox request 最小字段为 `schemaVersion`、`requestId`、`operationId`、相对 `payload`、`sourceKind` 和 payload hash。Agent 将 payload 写入 staging 后最后写 `request.json`；应用只处理 ready request。receipt 至少记录 request、operation、状态、低敏摘要、错误码、预览指纹和恢复建议，不能记录原始包内容、凭据或绝对私有路径。

约束：

- 只支持既有 `.zpet`、`.zip` 和开放目录边界；不允许 Agent 自定义安装器。
- 安装失败必须复用现有回滚和错误分类，返回 `legacy_package_version`、`missing_required_slot`、`unsafe_path`、`invalid_manifest` 等稳定错误码。
- 默认不覆盖既有套组、不切换当前套组、不导入凭据。
- 文件投递可复用当前任务的资源 / 写入审批；安装确认是独立的语义确认，`full` 权限也不能由模型伪造。
- 预览与提交之间检查 package identity、payload hash、preferences revision、路径身份和任务取消状态，防止竞态、替换和重复提交。
- 成功或失败都写持久 receipt，并同时返回结构化工具结果；receipt 是回看和恢复证据，不替代 canonical preferences 或 imports journal。

### P2：AI 配置导入与启用

在密钥边界单独设计后，新增：

- `ai.connection.prepare`：接收 provider、service preset、base URL、模型和兼容模式等非敏感字段，生成草稿。
- `ai.connection.inspect`：返回缺失字段、路由能力和凭据状态，不返回密钥。
- `ai.connection.test`：对草稿发起最小连接测试，返回脱敏诊断。
- `ai.connection.commit`：经用户确认后保存 app-scoped 配置。
- `ai.connection.activate`：单独设置默认连接 / 模型。

API Key、OAuth 或其他 secret 只能通过前台安全输入、已有 credential store 或用户显式选择的加密备份流程进入 native boundary。模型只能获得 `credentialPresent`、错误类别和下一步建议。

### P3：外部 Agent skill 与窄 MCP

把同一套 versioned app tool contract 封装为可发现的 `z-pet` skill / MCP 窄接口，至少覆盖：

- 包格式与 slot profile 查询；
- inbox request / validate / preview / install；
- 导入失败修复建议；
- 当前实例能力查询。

外部 Agent 可以负责素材生成、QA 和打包，但最终安装仍回到 z-pet 的受控 Inbox Adapter 和现有领域服务。禁止通过 skill 直接修改 preferences、调用 provider 或读取凭据。

### P4：验证与产品化

建立真实验收矩阵：

- Agent 从自然语言完成包投递、检查、预览、确认、安装和结果回传。
- 用户拒绝、取消、窗口关闭、payload 被替换、旧版包、缺素材、重复 request、重复 install 和安装失败均有真实状态。
- 半写入目录、无 ready marker、hash 不匹配、符号链接 / reparse point 和超限 payload 均被拒绝且不产生套组。
- 导入后当前桌宠保持不变；显式 activate 才切换。
- Chat、Console、Inbox 和外部 skill 对同一包得到一致的校验和安装结果。
- crash recovery 能依赖现有 `state/imports` journal 收敛；receipt 不会把未提交资产误报为成功。
- AI 配置测试失败、缺少密钥、模型不可用和保存竞态不泄漏 secret。
- `npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过；桌面 WebView 验收覆盖预览确认、Inbox 回执和结果投影。

## 非目标、风险与回滚

- 不把完整 OpenClaw / OpenBitFun / Pi CLI 引入默认运行时。
- 不开放任意页面导航、DOM 自动化、任意 Tauri command、常驻 inbox watcher、后台调度或通过 Shell 修改 app-private 数据。
- 不把 `AppLocalData/state` 变成 Agent workspace，也不允许直接修改 preferences、asset index、聊天库、诊断或凭据。
- 不把 `.zpet` 变成凭据容器，不让导入包改变本机 AI 授权。
- 不把 `full` 权限解释成绕过操作系统权限、Inbox Adapter 或语义确认。
- 首版不把安装和 activate 合并，避免误切换当前桌宠。

回滚时保留现有控制台导入和 AI 设置 UI；删除 Chat / Inbox tool registration 不应影响现有文件助理、套组数据或凭据。Inbox request 和 receipt 可按 bounded retention 清理；canonical preferences、asset store、imports journal 和用户 workspace 成果不做破坏性迁移。领域服务和 package importer 优先通过新 adapter 接入，不重写已有事务。

## 当前事实入口

- [桌宠助理产品说明](../../product/桌宠助理产品说明.md)
- [助理工作空间与权限架构](../../architecture/ai/companion-assistant-workspace.done.md)
- [Preferences / App State](../../architecture/state/preferences-state.done.md)
- [自有聊天框架](../../architecture/ai/companion-chat-framework.doing.md)
- [开放桌宠包格式](../../product/开放桌宠包格式.md)
- [套组与 asset store 架构](../../architecture/assets/pet-suite-package-and-asset-store.done.md)
- [Hatch skill / MCP 路线](../../development/deferred/2026-06-10-hatch-skill-and-mcp-route.md)
- [Agent 产品对标基线](../../KB/decisions/0006-agent-product-benchmark-baseline.md)
- [OpenBitFun 工作空间与权限调研](../../material/reports/assistant-workspace-permission-product-research-2026-09-15.md)

## 初始验收用例

1. 用户说“帮我导入 `/Downloads/foo.zpet`”：Agent 能在获得必要的资源 / 投递授权后将包放入当前桌宠 inbox，检查文件、展示预览、等待用户确认，确认后安装新套组并报告套组名和资源数量。
2. 用户说“把刚才导入的桌宠设为当前桌宠”：Agent 必须单独展示 activate 计划并取得确认。
3. 用户把未完成或 hash 不匹配的 payload 放入 inbox：应用拒绝处理，写入可解释 receipt，不产生 assets 或 suite metadata。
4. 用户重试同一个 `operationId`：应用返回同一成功回执或稳定的冲突 / 过期错误，不重复安装。
5. 用户说“导入这份 AI 配置”：Agent 能识别非敏感字段，说明缺少 API Key，并引导用户在安全输入界面补充；不能声称已连接。
6. 用户询问“我现在能做什么”：Agent 返回当前实例真实能力和不可用原因，不依赖模型记忆猜测。

## 计划版本记录

- v1（2026-09-24）：完成现状审计、目标契约、App Control Broker 边界、桌宠包导入首片、AI 配置后续片和验收矩阵；尚未实现 broker 代码。
- v2（2026-09-27）：根据维护者确认，取消独立 App Control Broker 作为实现层；改为当前桌宠 assistant workspace 下的 Inbox Adapter。明确 canonical AppLocalData 单一写入者、request / receipt 协议、显式语义确认、无常驻 watcher、现有 importer / CAS / imports journal 复用和回滚边界；尚未实现代码。
- v3（2026-09-27）：P0 + P1 实现落地并通过全套验证。协议 v6 新增 `appTools` 能力位；10 个应用工具经 worker → Rust transport → TaskGuard → pet-chat 前端执行器链路；只读工具 Rust 本地执行，副作用工具走 `waiting-host` 确认卡 + `assistant_resolve_app_tool` 回传 + per-tool schema 校验；inbox request/receipt 协议、preview 指纹绑定与 install 事务（importer + imports journal + receipt）按 v2 边界实现。P2（AI 配置）、P3（外部 skill/MCP）与控制台导入 journal 接入留作后续任务。

## 收尾记录

- 2026-09-27：P0 + P1 验收完成，任务迁移 `done/`。实现提交：`bf083ab8`（feat(assistant): ZP-2026-0073 应用控制面与桌宠包 Inbox 导入闭环）。验证证据：`npm test`（272 文件 / 3057 通过，含 `ops/pi` 协议 v6 与 app-tools 160 项、前端执行器 7 项、controller host-request 3 项）、`cargo test --lib`（369 通过）、`npm run build`（tsc + vite）、`npm run build:pi`（manifest `protocolVersion: 6`）、`npm run docs:check`、`npm run check:submodules` 全部通过。
- 落地内容：`ops/pi/app-tools.mjs`（10 工具契约）、`agent.mjs` 协议 v6、Rust `assistant/{app_tools.rs,inbox.rs}` + `assistant_resolve_app_tool` / `assistant_deliver_inbox_payload` / `assistant_write_inbox_status` 命令、前端执行器 `src/assistant/assistant-app-tools.ts` 与确认卡（`pet-chat-assistant-controller.ts`）、`appendImportedSuite({operationId})` journal 证据链。
- 长期回填落点：[桌宠助理操作与工作空间架构](../../architecture/ai/companion-assistant-workspace.done.md)（新增「应用工具与桌宠包导入」小节）、[Pi 执行层](../../architecture/ai/pi-execution-layer.done.md)（协议版本）、`ops/pi/README.md`。
- 遗留边界：P2 AI 配置导入、P3 外部 Agent skill / MCP、控制台导入路径接 imports journal、inbox bounded retention 自动清理（现为 16 request 数量上限）、目录 payload 的前端 hash 复刻（Rust install 前已覆盖）留待后续任务；浏览器端确认卡人工视觉验收未在本轮执行（E2E 默认仅 WebView 模式），后续日常使用中确认。
