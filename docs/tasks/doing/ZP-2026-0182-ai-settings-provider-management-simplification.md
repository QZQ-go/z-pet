ID: ZP-2026-0182
Kind: maintenance
Priority: P2
Title: AI 设置服务商管理界面精简
Owner: qzq
Created: 2026-11-27
Updated: 2026-11-27
Scope: console, ai-settings, ui-copy
Source: docs/material/reports/ai-settings-hierarchy-simplification-research-2026-11-27.md
Related: ZP-2026-0029, ZP-2026-0089, ZP-2026-0091, ZP-2026-0114, ZP-2026-0127, docs/design/control-console-ui-design.md, docs/architecture/ai/ai-provider-configuration.done.md, docs/product/AI桌宠聊天产品说明.md

# AI 设置服务商管理界面精简

## 当前交接摘要

已完成（2026-11-27，阶段 1）：

- 「管理服务商」窗口改为逐配置紧凑行：名称 · 模型数（含已停用成员）· 仅缺必填 Key 时的「待填写 API Key」，行上只留「编辑」与「删除服务商」。状态驱动主动作、卡片测试、检查认证、认证 / 测试 / 修复提示状态行、「查看概览」对话框、更多菜单与「管理模型」链接均已移除。
- 标题栏加入「添加模型」：打开表单前退出管理窗口，复用现有连续添加流程（含保留草稿提示）；取消或保存后回到 AI 设置主页并把焦点落回「管理服务商」，可再次打开窗口。从行上「编辑」进入后取消则回到窗口原行。
- 随 UI 下线一并删除仅为其服务的状态与管线：`openAiConfigurationMenuId`、`aiConfigurationOverviewId`、`aiAuthStatuses` 及对应 setter，贯穿 `app.ts` → `app-rendering` → `app-section-interactions` → 面板；控制台 wiring 不再构造认证 runner。`src/ai/ai-tauri-auth-status-runner.ts`、Rust command、Pi worker 与随包清单未改动。
- 冒烟场景 `ai-models` 改走标题栏入口 → 复用已保存服务。

剩余：

- 阶段 2：AI 设置用户可见术语统一（「供应商」→「服务商」，「密钥 / API 密钥」→「API Key」，删除确认与相关 toast 的实体称呼）。
- 阶段 3：三档视口完整视觉验收（窗口、删除确认、添加 / 编辑表单）、长期文档回填与收尾。

当前事实入口：`src/console/ai-settings-configuration-card.ts`（行与删除确认）、`src/console/ai-settings.ts`（窗口骨架）、`src/console/ai-settings-panel.ts`（标题栏入口与返回路径）。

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
