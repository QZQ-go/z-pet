ID: ZP-2026-0182
Kind: maintenance
Priority: P2
Title: AI 设置服务商管理界面精简
Owner: qzq
Created: 2026-11-27
Updated: 2026-11-28
Scope: console, ai-settings, ui-copy
Source: docs/material/reports/ai-settings-hierarchy-simplification-research-2026-11-27.md
Related: ZP-2026-0029, ZP-2026-0089, ZP-2026-0091, ZP-2026-0114, ZP-2026-0127, docs/design/control-console-ui-design.md, docs/architecture/ai/ai-provider-configuration.done.md, docs/product/AI桌宠聊天产品说明.md

# AI 设置服务商管理界面精简

## 当前交接摘要

- 已完成（2026-11-28）：三个阶段均已提交到 `dev`——窗口精简与标题栏「添加模型」入口（`30e7651f`）、用户可见术语统一（`628fe31b`）、焦点返回修正与长期文档回填（第三次提交）。自动化门禁、三档浏览器观察与维护者实机确认见「验收记录」。
- 维护者已于 2026-11-28 在真实 Tauri 窗口确认观感，验收通过；任务关闭并移入 `done/`。
- 已知边界（不阻塞，见「验收记录」末尾）：`src/ai` 下与聊天共用的建议文案仍写「该连接」；调查报告列出的既有死代码不在本任务范围。
- 当前事实入口：`src/console/ai-settings-configuration-card.ts`（服务商行与删除确认）、`src/console/ai-settings.ts`（窗口骨架）、`src/console/ai-settings-panel.ts`（标题栏入口、返回路径与表单焦点）。

## 目标

精简 AI 设置中的「管理服务商」二级窗口，使它专注于服务商配置维护。模型池继续承接逐模型测试和模型操作；服务商窗口减少重复状态和入口，并统一用户可见术语。

本任务依据 [AI 设置层级精简调查](../../material/reports/ai-settings-hierarchy-simplification-research-2026-11-27.md) 实施。报告是研究证据；本任务以下列维护者决定为当前开发口径。

## 已裁决方案

| 事项 | 决定 | 实施含义 |
| --- | --- | --- |
| 设置内最后一个「开始聊天」入口 | 移除 | 服务商管理窗口不提供聊天入口；普通桌宠 / 聊天表面原有入口保持可用。 |
| 状态驱动主动作 | 移除 | 服务商行不再按测试、认证、地址或凭据状态切换主按钮。修复从编辑服务商表单进入。 |
| 「查看概览」对话框 | 下线 | 移除入口、对话框和仅供该界面使用的交互状态；已有诊断导出能力不变。 |
| Pi 认证状态链路 | 仅从设置页面移除 | 移除服务商卡上的「检查认证」按钮和认证状态展示。保留前端到原生的认证调用、Rust command、Pi worker、打包清单及其独立测试，不扩大为运行时退役。 |
| 用户可见术语 | 统一为「服务商」和「API Key」 | AI 设置中的旧「供应商」「API 密钥」文案按此口径统一；内部类型、字段和协议名不要求改名。 |
| 管理窗口模型行 | 不展开 | 窗口只维护服务商配置。模型池仍是逐模型查看和操作的唯一设置表面。 |

不展开模型行的原因是模型池已提供逐模型测试和管理，而二级窗口的职责是服务商维护。删除确认继续列出受影响模型，让用户在删除整个服务商前看清范围。

## 目标界面与交互

```text
管理服务商                                      [＋ 添加模型] [关闭]
┌ 服务商名称 · N 个模型 ·（仅缺必填 API Key 时）待填写 API Key ┐
│                                                   [编辑] [删除服务商] │
└───────────────────────────────────────────────────────────────────┘
```

- 每个服务商配置独立一行。同名服务商账号仍须可辨认，模型数量按已添加成员统计，包含已停用模型。
- 只有认证策略要求 API Key 且本机缺少该 Key 时，显示一条「待填写 API Key」提示。无需 Key 或 Key 可选的服务不显示缺失提示。
- 服务商行只保留「编辑」和「删除服务商」。不显示测试、检查认证、开始聊天、管理模型链接或更多菜单。
- 模型测试状态只在对应模型行呈现；缺 Key、地址错误和最近测试失败不再生成服务商卡主动作或重复状态行。编辑表单继续承接字段校验、内联错误和修复。
- 标题栏「添加模型」复用现有连续添加流程，不新建表单或模型列表。打开表单前退出管理窗口，避免叠放二级窗口；取消或保存后回到 AI 设置，用户可再次打开管理窗口。
- 删除确认继续明确列出受影响模型及凭据清理范围；既有删除、凭据与会话引用语义不变。
- 移除服务商卡的「管理模型」链接。现有链接打开的是添加模型流程，标题与实际功能不符；标题栏的「添加模型」成为清晰入口。
- 小窗口中允许行内操作换到摘要下方，确保长服务商名称和状态提示可读，主要操作仍可见。

## 实施范围与事实入口

当前主要入口：

- 服务商窗口与页面结构：`src/console/ai-settings.ts`
- 服务商卡片、状态、动作及删除确认：`src/console/ai-settings-configuration-card.ts`
- 页面事件与编辑、认证检查、概览、删除处理：`src/console/ai-settings-panel.ts`
- AI 设置临时界面状态：`src/console/ai-settings-state.ts`
- 认证状态 UI 投影：`src/console/ai-settings-render-utils.ts`
- 界面样式：`src/styles/console-ai-settings.css`
- 相关行为测试：`src/console/ai-settings-panel.test.ts`、`src/console/ai-settings-configuration-card.test.ts`、`src/console/ai-settings-provider-delete.test.ts`、`src/console/ai-settings-model-actions.test.ts`

认证能力的保留边界包括 `src/ai/ai-auth-status.ts`、`src/ai/ai-tauri-auth-status-runner.ts`、`src-tauri/src/commands/ai.rs`、`src-tauri/src/commands/ai/pi_transport.rs`、`ops/pi/auth-status-worker.mjs` 及现有 Pi 运行时产物清单。实现时确认设置 UI 不再调用它，同时保留命令和 worker 的构建、测试与打包契约。

不改模型池聊天行为、模型测试契约、服务商配置数据、凭据存储、原生权限、Pi worker 运行时协议或 Tauri 命令注册。

## 计划交付

1. 将服务商窗口改为逐配置紧凑行，移除状态驱动主动作、卡片测试、认证检查按钮及状态行、概览菜单 / 对话框、服务商卡「管理模型」链接。
2. 在窗口标题栏加入「添加模型」，接入现有添加模型流程并处理关闭顺序、焦点恢复和取消 / 保存返回路径。
3. 统一 AI 设置中的用户可见术语，更新卡片、菜单、表单、筛选器、状态和删除确认文案。
4. 调整测试以覆盖新行结构、缺必填 API Key 提示、无 Key / 可选 Key 情形、添加入口，以及旧入口不再渲染或触发。删除仅因 UI 已下线而失效的界面状态和 handler；认证 command / worker 的独立测试继续保留。
5. 按 UI 工作流验证管理窗口与表单真实页面，更新产品、架构、控制台设计和 UI 参考文档中的服务商管理事实，并完成仓库门禁。

## 验收标准

- 服务商管理窗口每项只呈现名称、模型数、必要时的「待填写 API Key」提示，以及编辑和删除服务商两个动作；服务商卡没有更多菜单。
- 界面内不再出现服务商级「开始聊天」「测试」「检查认证」「查看概览」「管理模型」或状态驱动修复动作。
- 没有必填 Key 的服务不显示缺 Key 提示。必填 Key 缺失时提示可见，编辑入口可打开对应服务商表单并聚焦可修复字段。
- 「添加模型」沿用现有连续流程。打开、取消、保存后窗口和焦点状态一致，没有嵌套窗口或失去返回路径。
- 删除确认仍列出该服务商的模型，并保持现有凭据清理、账号隔离和会话引用语义。
- 设置 UI 不再触发认证检查。Pi 认证调用、原生 command、worker、随包资源及相关测试和发行清单仍可正常构建与验证。
- AI 设置用户可见文案统一使用「服务商」与「API Key」，不更改内部数据字段或协议标识。
- 在 `1100×760`、`820×620`、`560×420` 下检查窗口、删除确认和添加 / 编辑表单；无横向溢出、主操作截断或焦点丢失，Escape 与关闭后的焦点恢复正常。
- 受影响测试通过，且 `npm test`、`npm run build`、`npm run docs:check` 通过。

## 非目标与风险

- 不完整退役 Pi 认证状态执行链路，也不清理它的发行资源或 E2E 产物清单。
- 不调整模型池、聊天入口、默认模型、连接测试发出的请求或测试状态持久化契约。
- 不重构配置数据、凭据存储、设置主页分区或连续表单结构。
- 移除服务商级「开始聊天」后，AI 设置不再承担聊天启动入口；普通桌宠和聊天窗口的日常入口仍是用户启动聊天的路径。
- 管理窗口增加「添加模型」后需验证已有配置复用、取消和保存返回行为，防止为了入口简化破坏既有表单生命周期。

## 文档回填

实现后同步以下长期事实，并注明服务商级聊天入口、认证 UI 和概览已由本任务移除：

- [控制台 UI 设计](../../design/control-console-ui-design.md)
- [UI 参考页面](../../design/ui-reference-surfaces.md)
- [AI Provider 配置架构](../../architecture/ai/ai-provider-configuration.done.md)
- [AI 桌宠聊天产品说明](../../product/AI桌宠聊天产品说明.md)

完成时在本任务记录测试、构建、文档门禁和三档真实页面观察，再按任务规则进入 `verifying/` 或 `done/`。

## 验收记录

验证时间 2026-11-28，`dev` 分支提交 `30e7651f`（窗口精简与标题栏入口）、`628fe31b`（术语统一）及其后的焦点修正。范围为本机前端单测、构建与浏览器真实页面；未运行 Tauri 实机、DComp 模式与 WebView 发行 E2E。Rust 侧无改动，未重跑 cargo 测试。

自动化门禁：

- `npm test`：423 个测试文件、6087 个用例通过，2 个跳过（含 `ops/pi/auth-status.test.mjs` 14 个、`src/ai/ai-tauri-auth-status-runner.test.ts` 2 个）。
- `npm run build`（`build:pi`、`build:authoring`、`tsc`、`vite build`）通过。
- `npm run docs:check` 通过。

验收标准逐条对应：

| 验收标准 | 证据 |
| --- | --- |
| 每项只呈现名称、模型数、必要的「待填写 API Key」与编辑 / 删除两个动作，无更多菜单 | `ai-settings-configuration-card.test.ts`「renders one compact row…」；面板测试「no longer renders service-level…」断言每行按钮恰为 `["编辑", "删除服务商"]` |
| 不再出现服务商级开始聊天 / 测试 / 检查认证 / 查看概览 / 管理模型 / 状态驱动修复 | 面板测试「no longer renders service-level chat, repair, auth check or overview entry points」逐个选择器断言为空，且全程 `openPetChatWindow` 未被调用；原卡片修复 / 聊天 / 认证用例已改写为模型池行等价保障 |
| 无必填 Key 的服务不提示；缺失时提示可见，编辑可打开表单并聚焦可修复字段 | 卡片测试对 `authPolicy: none`、`optional`、沿用旧版共享 Key 三种情形断言无提示；面板测试与真实页面均确认缺 Key 行点「编辑」后焦点落在 API Key 输入 |
| 「添加模型」沿用连续流程；打开 / 取消 / 保存后窗口与焦点一致，无嵌套窗口或丢失返回路径 | 面板测试「opens the add-model flow…」「leaves the services window…」「returns to AI settings after saving…」「returns focus to the page header add-model entry…」；`ai-settings-editor-workflow.test.ts`「routes the services window add-model entry through the retained draft prompt」覆盖保留草稿的取消 / 继续编辑 / 放弃并添加三个分支；真实页面任一时刻只有一层 `aria-modal="true"` |
| 删除确认仍列出模型并保持凭据清理、账号隔离与会话引用语义 | `ai-settings-provider-delete.test.ts` 5 个用例未改语义（仅去掉菜单点击与同步 toast 文案）；卡片测试「describes deleted model members…」；真实页面确认文案列出 10 个模型 |
| 设置 UI 不再触发认证检查；Pi 认证调用、原生 command、worker、随包资源与测试 / 清单仍可构建验证 | 源码中 `aiAuthStatusRunner` / `setAiAuthStatus` 无残留；`git diff e5e15add..HEAD -- src/ai src-tauri ops` 为空；`src/ai/ai-tauri-auth-status-runner.test.ts` 与 `ops/pi/auth-status.test.mjs` 在 `npm test` 中通过；`src-tauri/src/lib.rs` 的 `ai_get_auth_status` 注册、`ops/pi/*` 与发行清单未改动，`build:pi` 通过 |
| 文案统一为「服务商」与「API Key」 | AI 设置界面源文件中「供应商」「密钥」已清零；相关断言已同步。边界见下 |
| 三档视口下检查窗口、删除确认与添加 / 编辑表单，无横向溢出、主操作截断或焦点丢失 | 见下方真实页面观察 |
| 受影响测试与三项门禁通过 | 见上方自动化门禁 |

真实页面观察：入口 `http://localhost:1420/?view=console-smoke&scenario=ai-list`（三个服务：无需 Key 的本地服务、已保存 Key 的 10 模型服务、缺 Key 的备用服务），点击「管理服务商」进入窗口。Chromium，DPR 2，2026-11-28。截图只保存在本机临时目录 `/tmp/zp0182/`，未入 Git，不保证长期可访问。

| 视口 | 管理服务商窗口 | 服务商选择 | 追加模型 / 编辑表单 | 删除确认 |
| --- | --- | --- | --- | --- |
| 1100×760 | 800×327，行高 54px，body 无滚动 | 720×541 | 720×527～698；页脚取消 / 仅保存 / 添加模型（或保存修改）在视口内 | 420×560，body 纵向滚动 71px；取消 / 确认删除可见 |
| 820×620 | 772×335，body 无滚动；长名称的模型数换到第二行 | 720×541 | 720×527～572，body 纵向滚动 0～126px | 420×560，同上 |
| 560×420 | 512×388，body 纵向滚动 48px；操作换到摘要下方，长名称折两行 | 512×388，body 纵向滚动 305px | 512×388，body 纵向滚动 254～358px；页脚按钮在视口内 | 420×372，body 纵向滚动 259px；取消 / 确认删除可见 |

- 三档下 document 与各窗口 body 的横向溢出均为 0。
- 焦点进入：窗口打开落在「关闭」；标题栏「添加模型」→ 服务商搜索；复用已保存服务 → 模型候选搜索（此前停在 `body`，本次修正）；缺 Key 行「编辑」→ API Key 输入；其余行「编辑」→ 服务名称；删除确认打开时焦点在对话框。
- 焦点圈定与恢复：Tab / Shift+Tab 在窗口内循环（首项 Shift+Tab 到末行删除，末项 Tab 回标题栏添加）。编辑取消 → 窗口原行「编辑」；删除确认取消 → 原行「删除服务商」（本次新增）；标题栏添加后在选择器阶段或表单阶段取消 → 主页「管理服务商」且管理窗口保持关闭；窗口 Escape → 「管理服务商」。
- 视觉：行为「名称 · 模型数」，仅缺必填 Key 的服务追加红色「待填写 API Key」，右侧为「编辑」与危险色「删除服务商」；无需 Key 的本地服务没有任何状态提示。820 与 560 下长名称未截断主操作。

收尾记录：2026-11-28 维护者在真实 Tauri 窗口确认管理服务商窗口观感符合预期，验收通过；本任务关闭并移入 `done/`，无遗留待办（已知边界均属非目标，见下）。

已知边界：

- `src/ai/ai-zhipu-route.ts` 与 `src/ai/ai-connection-test-semantics.ts` 的建议文案仍写「该连接…」：它们是聊天失败摘要与 E2E 共用的测试契约，属本任务非目标，未改动。备份面板与快速输入（非 AI 设置表面）的「AI 连接」措辞同样未动。
- 调查报告 2.5 节列出的既有死代码（`ai-settings-model-selector.ts`、`ai-settings-diagnostics.ts` 未调用的渲染函数、`ConsoleAiSettingsPage` 的 `advanced` 值）不是本任务引入，也未处理。
- 设置 UI 不再调用 `openPetChatWindow({ configurationId })` 与 `resolveAiConnectionVerification`；二者由 E2E 场景视图与单测继续覆盖，运行时协议未改。
