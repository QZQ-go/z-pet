# Architecture Index

> 状态：active
> 维护人：qzq
> 索引更新时间以 Git 历史为准；具体架构的核验范围与日期见对应正文。

## 目录职责

`docs/architecture/` 只存放两类长期有效的信息：

- 项目的核心架构思想
- 这些架构在当前代码中的主要落点

这里不记录临时方案、详细 UI 设计稿或一次性的实现过程

## 维护约定

当出现以下变化时，必须同步更新本目录：

- `src/main.ts` 的入口组织方式变化
- 主桌宠、控制台、聊天窗口、图库预览窗口、playground、Tauri 壳层之间的边界变化
- `Pet Runtime`、`Control Surface`、`Preferences / App State`、`AI Gateway` 的职责变化
- 关键文件迁移、拆分或合并，导致“代码位置”说明失效

建议在改动同一提交中一并更新文档，避免文档晚于代码。

## 核验门禁

架构总览、scheduler、action-duration 和 hatch pipeline 是首批必填核验元数据的关键文档。其他长期文档可在同次事实核对中加入；一旦加入就纳入相同检查。字段放在首个 `##` 正文小节前的引用块中：

```text
> Verified: 2026-10-07
> Code-Anchor: src/runtime/pet-scheduler.ts#createPetScheduler
```

每篇至少一个 `Code-Anchor`，可重复列举；文件路径相对仓库，`#` 后是现存代码中的具名声明。TS / JS 使用 TypeScript AST 核对 function、variable、type 等声明，Rust 先排除注释和字符串，再核对 fn、struct、enum 等声明；只有注释、示例字符串或 import / 普通引用残留不算 anchor。`npm run docs:check` 会拒绝缺失文件 / 声明、非法或未来日期，以及 `.done.md` 与顶部状态冲突。核验超过 90 天只报告 warning，提醒人工复核；日期本身和声明存在都不能证明行为正确。更新 `Verified` 前须核对本次声称的职责、代码落点和证据范围，不用批量改日期消除提醒。历史验证应注明阶段 / 日期，外部工具链证据不由本仓库日期背书。

## 状态命名规则

架构文档使用文件名状态标记，格式为 `name.status.md`。这套规则只适用于 `docs/architecture/`，用来表达架构方案与当前实现之间的关系。

只有当一份文档同时满足以下条件时，才使用状态文件名：

- 它描述长期架构边界、职责划分或代码落点
- 它的状态能通过当前代码事实、测试或验证结果核对
- 它确实需要表达“未落地、正在落地、已落地或已失效”等架构进度

产品定义、视觉 / 交互设计、历史 spec / plan、经验记录和 issue 状态不套用这套文件名规则。

当前固定状态如下：

- `.draft.md`：草案，方向尚未确认，不应作为实现依据
- `.planned.md`：方案已认可，尚未完整落地
- `.doing.md`：正在实现中，代码与文档可能短时间内不同步
- `.done.md`：已落地，并且经过必要验证，文档内容仍符合当前代码事实
- `.stale.md`：文档可能已经落后于代码或需要重新核对
- `.archived.md`：历史方案，不再作为当前实现依据

把文档标记为 `.done.md` 前，必须同时满足：

- 对应实现已经进入当前代码
- 必要的测试、构建或手动验证已经完成
- 文档中的职责、边界和主要代码位置仍然准确

如果只是在阅读文档时发现状态可能不准，不要仅凭感觉改名；先核对相关代码、测试结果或当前事实，再更新文件名和索引链接。

## 文档索引

### 按任务查找

更完整的任务型入口见 [`../AGENT_NAV.md`](../AGENT_NAV.md)。本节只保留架构层最常用的短表：

| 任务 | 先读架构文档 | 主要代码区域 |
| --- | --- | --- |
| 找源码目录和组合根 | [codebase-organization.done.md](./codebase-organization.done.md) | `src/`、`src-tauri/src/` |
| 改主桌宠窗口和控制入口 | [overview.md](./overview.md)、[state/control-surface.done.md](./state/control-surface.done.md) | `src/pet-app/`、`src/shell/` |
| 改 runtime mode / scheduler / orchestrator | [runtime/pet-runtime.done.md](./runtime/pet-runtime.done.md)、[runtime/pet-scheduler-design.done.md](./runtime/pet-scheduler-design.done.md)、[runtime/pet-orchestrator-design.done.md](./runtime/pet-orchestrator-design.done.md) | `src/runtime/` |
| 改动作组 contract 或动作编辑 | [runtime/pet-action-group-contract.done.md](./runtime/pet-action-group-contract.done.md)、[runtime/pet-action-authoring-freedom.done.md](./runtime/pet-action-authoring-freedom.done.md)、[runtime/action-editor-once-preview-lifecycle.done.md](./runtime/action-editor-once-preview-lifecycle.done.md) | `src/console/`、`src/suite/` |
| 设计分享包动作链路、route 或旧包转换 | [runtime/pet-action-chain-development.done.md](./runtime/pet-action-chain-development.done.md)、[runtime/pet-action-group-contract.done.md](./runtime/pet-action-group-contract.done.md) | `src/suite/`、`src/state/`、`src/pet-app/`、`src/runtime/`、`ops/` |
| 改素材、套组、`.zpet` 或 hatch authoring pipeline | [assets/pet-image-manager-design.done.md](./assets/pet-image-manager-design.done.md)、[assets/pet-suite-package-and-asset-store.done.md](./assets/pet-suite-package-and-asset-store.done.md)、[assets/zpet-hatch-authoring-pipeline.done.md](./assets/zpet-hatch-authoring-pipeline.done.md)、[state/pet-suite-profile-boundary.done.md](./state/pet-suite-profile-boundary.done.md)、[state/pet-suite-gallery-space.done.md](./state/pet-suite-gallery-space.done.md) | `src/asset-store/`、`src/suite/`、`src/gallery/`；工具链本体在独立仓库 `QZQ/z-pet-tool` |
| 改 AI provider / 设置 / 聊天动作 | [ai/ai-gateway.done.md](./ai/ai-gateway.done.md)、[ai/ai-provider-integration.done.md](./ai/ai-provider-integration.done.md)、[ai/ai-provider-configuration.done.md](./ai/ai-provider-configuration.done.md)、[ai/ai-chat-runtime-events.done.md](./ai/ai-chat-runtime-events.done.md)、[ai/ai-pet-action-intents.done.md](./ai/ai-pet-action-intents.done.md) | `src/ai/`、`src/chat/`、`src/console/ai-settings*.ts` |
| 桌宠助理空间、文件工具、审批与任务 | [ai/companion-assistant-workspace.done.md](./ai/companion-assistant-workspace.done.md)、[ai/pi-execution-layer.done.md](./ai/pi-execution-layer.done.md) | `src/assistant/`、`src-tauri/src/commands/assistant/`、`src/chat/pet-chat-assistant-controller.ts` |
| 自有聊天框架、轮次边界与执行 adapter | [ai/companion-chat-framework.doing.md](./ai/companion-chat-framework.doing.md)、[ai/ai-gateway.done.md](./ai/ai-gateway.done.md) | `src/ai/companion-agent-bridge.ts`、`src/ai/companion-gateway-adapter.ts`、`src/chat/pet-chat-ai-responder.ts` |
| 角色知识 Skill / lore 与按需召回 | [ai/character-knowledge-skill.done.md](./ai/character-knowledge-skill.done.md)、[ai/ai-pet-persona.done.md](./ai/ai-pet-persona.done.md) | `src/ai/pet-knowledge-skill.ts`、`src/ai/pet-knowledge-recall.ts`、`src/chat/pet-chat-ai-responder.ts` |
| 改 Tauri 窗口或原生命令 | [host-shell-windowing.done.md](./host-shell-windowing.done.md) | `src/shell/`、`src-tauri/src/commands/` |
| 应用备份、配置恢复与可选凭据迁移 | [state/app-backup.done.md](./state/app-backup.done.md)、[ai/ai-credential-boundary.done.md](./ai/ai-credential-boundary.done.md) | `src/backup/`、`src/console/backup-panel.ts`、`src-tauri/src/commands/backup.rs` |
| 改本机诊断、redaction 或 producer | [local-diagnostics.done.md](./local-diagnostics.done.md) | `src/diagnostics/`、`src-tauri/src/commands/diagnostics.rs`、`src-tauri/src/commands/diagnostics_database/` |

### 根目录

#### [overview.md](./overview.md)

回答“项目整体是怎么拼起来的”。

- 适合第一次了解项目时阅读
- 聚焦总览、主依赖关系和核心代码入口，包括 `src/main.ts` 中主桌宠、控制台、AI 聊天、图库预览与浏览器 playground 的 `view` 分流边界

#### [codebase-organization.done.md](./codebase-organization.done.md)

回答“当前代码库已经如何按职责组织，以及后续维护时应如何判断是否继续拆分”。

- 聚焦 `src/` 与 `src-tauri/src/` 的当前组织事实、稳定组合根、兼容入口和后续维护触发条件
- 明确 `src/main.ts`、`src/pet-app.ts`、`src/console/app.ts` 继续作为组合根保留是当前设计选择

#### [local-diagnostics.done.md](./local-diagnostics.done.md)

回答“renderer / native 如何保存低敏本机诊断，以及哪些模块可以作为 producer”。

- 聚焦 LocalDiagnosticEvent、redaction contract、renderer recent buffer、native diagnostics SQLite / fallback ring buffer、控制台复制入口与 producer 低敏约束
- 明确本机诊断不是远程遥测或完整日志平台，AI chat trace 仍是专用链路诊断，可作为独立分组逐步接入

#### [host-shell-windowing.done.md](./host-shell-windowing.done.md)

回答“Web 前端如何被 Tauri 桌面壳层承载，以及窗口、权限、asset protocol 和原生命令边界在哪里”。

- 聚焦 Tauri 配置、窗口 label、capability 权限、前端窗口控制器与 Rust 原生命令接缝
- 明确 Host Shell 只提供宿主能力，不拥有桌宠运行时、偏好设置、素材或 AI 领域逻辑

### `runtime/`：运行时、行为与动作 contract

#### [runtime/pet-runtime.done.md](./runtime/pet-runtime.done.md)

回答“谁负责决定桌宠当前行为与节奏”。

- 聚焦运行时状态、动作切换、休息循环与素材切换
- 包含运行时相关的主要代码位置

#### [runtime/pet-scheduler-design.done.md](./runtime/pet-scheduler-design.done.md)

回答“谁负责决定某个行为什么时候触发、持续多久，以及谁能打断谁”。

- 聚焦调度时机、持续时间、取消重建与切换资格
- 明确它与编排器、图片管理器和 UI 入口的边界

#### [runtime/pet-orchestrator-design.done.md](./runtime/pet-orchestrator-design.done.md)

回答“调度器已经允许切换后，桌宠接下来到底怎么演”。

- 聚焦行为语义、动作组、过渡方式与回退上下文
- 明确它位于调度器与图片管理器之间的组织层位置

#### [runtime/pet-action-group-contract.done.md](./runtime/pet-action-group-contract.done.md)

回答“动作组本身到底是什么、最少包含哪些字段，以及谁拥有这些字段”。

- 聚焦触发条件、图片语义、动作表现、持续时间与回退约束
- 明确它与 scheduler、orchestrator、image manager、runtime 和 action editor UI 的边界

#### [runtime/pet-action-chain-development.done.md](./runtime/pet-action-chain-development.done.md)

回答“动作组、触发 route、runtime projection、`.zpet` v2 和旧包转换脚本如何组成一条可移植的开发链路”。

- 固定应用只接受新的 canonical v2 分享包，旧包只由开发者运维脚本转换
- 明确动作组本体与 action route 的数据边界，以及运行态不进入分享包的规则
- 规定从 canonical suite facts 到 scheduler / orchestrator / runtime 的编译顺序、代码落点和验收矩阵（已落地并验收）

#### [runtime/pet-action-authoring-freedom.done.md](./runtime/pet-action-authoring-freedom.done.md)

回答“除静息状态组外，动作组如何长期开放为高自由度用户可编辑对象”。

- 聚焦统一 active PetSuite 表面、静息 fallback invariant、非静息动作组自由编辑、触发映射、模板适配和删除空态
- 已落地 suite-scoped trigger bindings、runtime trigger target projection、action authoring policy、runtime template catalog / adapter、非静息创建入口、点击 / 右键 / scheduler / AI trigger 编辑入口与结构化模板适配结果

#### [runtime/pet-action-motion-semantics.done.md](./runtime/pet-action-motion-semantics.done.md)

回答“同一条动作在 contract、runtime 和 UI 里到底该叫什么，以及 motion preset token 才是哪些稳定语义”。

- 聚焦 action expression、motion semantics、base slot label、runtime label、English display name 和 technical ID / token 的命名边界
- 记录 shared motion contract、preset-to-layer 映射和 action editor/runtime preview playback 对齐边界
- 收口当前 `待机`、`静息`、`轻呼吸` 这类术语漂移，并明确哪些英文字符串只是显示名，哪些才是稳定技术标识

#### [runtime/pet-action-handoff-stability.done.md](./runtime/pet-action-handoff-stability.done.md)

回答“动作组、一次性动作或临时态回到基础状态时，如何避免抽帧、跳帧和延迟抖动”。

- 聚焦 renderer 幂等写入、motion keyframe handoff、抽帧排查顺序与回归测试护栏
- 把 `learning` 中的动作交接经验提升为长期架构方案，同时覆盖返回 `idle` 后延迟抽帧这类 renderer 写入问题

#### [runtime/action-editor-once-preview-lifecycle.done.md](./runtime/action-editor-once-preview-lifecycle.done.md)

回答“动作编辑动作组卡片里的 once preview 如何既持续可感知，又不把 once 动作改写成 CSS infinite loop”。

- 聚焦 action editor action-card perceptibility preview 这个受控 UX 例外
- 固定 preview-only applied action lifecycle：once 原速播放、清 applied action 回到待机、idle hold 后重新触发
- 明确禁止重新引入 `data-action-editor-preview-loop-cadence` 或 `pet-action-editor-preview-*-once-cadence` keyframes

### `assets/`：素材解析、几何与套组包

#### [assets/pet-image-manager-design.done.md](./assets/pet-image-manager-design.done.md)

回答“行为语义如何被稳定解析成可渲染、可命中的图片结果”。

- 聚焦语义槽位、素材条目、绑定关系与解析快照
- 明确它与编排器、渲染层和交互层之间的边界

#### [assets/pet-asset-geometry-boundary.done.md](./assets/pet-asset-geometry-boundary.done.md)

回答“不同图片套组的图片尺寸、透明边界和 resize overlay 几何应如何稳定计算、缓存与回退”。

- 聚焦 asset geometry snapshot、geometry resolver/cache、resize overlay fallback 与 suite switching 后的几何刷新
- 明确 resize UI 的可用性不能依赖素材几何是否精确

#### [assets/pet-suite-package-and-asset-store.done.md](./assets/pet-suite-package-and-asset-store.done.md)

回答“用户可分享的桌宠套组包如何携带素材，并在本机安全安装与恢复”。

- 聚焦 `.zpet` portable package、manifest、assets 目录、app data asset store 与 asset ref 解析链路
- 明确 built-in asset、user asset、gallery 和 suite package 之间的长期边界

#### [assets/zpet-hatch-authoring-pipeline.done.md](./assets/zpet-hatch-authoring-pipeline.done.md)

回答“从用户概念到可导入 `.zpet` 的 authoring pipeline 当前落在哪里、产出什么、由谁执行，又不应污染哪些主应用边界”。

- 聚焦独立仓库 z-pet-tool（Gitea `QZQ/z-pet-tool`，2026-10 起不在本仓库内）中 `zpet-hatch prepare` / `generate` / `bgremove` / `qa` / `package` 的 run folder、slot profile、QA report 与 package builder 边界
- 明确当前 App 内生成入口使用 Tauri native 后台线程 + CLI executor，后续 sidecar 只能替换 executor 位置，不能改变 renderer-facing snapshot / package review contract
- 明确主应用 runtime 不读取 hatch run folder，也不直接依赖 z-pet-tool 工具链；主应用只通过既有 `.zpet` 导入链路消费结果

### `state/`：配置、套组/profile 与控制面

#### [state/preferences-state.done.md](./state/preferences-state.done.md)

回答“哪些用户配置会被保存、如何被整理，以及多个窗口如何共享同一份配置”。

- 聚焦偏好设置、应用状态、跨窗口共享与设置表面边界
- 包含当前偏好设置相关的主要代码位置与长期收敛方向

#### [state/pet-suite-profile-boundary.done.md](./state/pet-suite-profile-boundary.done.md)

回答“可分享的桌宠套组、本机应用状态和敏感凭据之间如何分层”。

- 聚焦套组数据空间、导入导出、切换、复制与敏感 AI 配置边界
- 明确 suite-scoped data、app-scoped data 和 credential-scoped data 的归属

#### [state/default-suite-template-and-working-copy.done.md](./state/default-suite-template-and-working-copy.done.md)

回答“系统默认桌宠如何埋在底层作为模板，同时让用户看到的是可自由编辑、可恢复的默认工作副本”。

- 聚焦 System Suite Template、用户可见 working suite、恢复默认、应用升级刷新和 suite policy 边界
- 明确系统默认模板不是用户日常编辑对象，默认工作副本与 user/imported suite 使用同一个 `PetSuite` 消费模型

#### [state/pet-suite-gallery-space.done.md](./state/pet-suite-gallery-space.done.md)

回答“每只桌宠套组自己的可分享图库空间应该如何归属”。

- 聚焦 suite-owned gallery membership、已使用素材、作者提供的可替换候选素材与本机/系统素材边界
- 明确 `.zpet` 导出应包含当前套组图库空间中的非系统素材，而不只是当前动作实际使用的素材

#### [state/control-surface.done.md](./state/control-surface.done.md)

回答“用户和宿主环境如何向桌宠发出命令”。

- 聚焦右键菜单、独立控制台、临时编辑态和窗口入口
- 包含控制入口相关的主要代码位置

#### [state/scheduler-config-and-action-duration.done.md](./state/scheduler-config-and-action-duration.done.md)

回答“自动触发节奏、动作组时长和 runtime jitter 如何从旧 `restConfig` 中拆开”。

- 聚焦当前 `schedulerConfig` schema、动作组 `durationMs`、旧 `restConfig` migration 兼容和非目标
- 当前新保存 / 新导出的套组使用 `schedulerConfig`；旧 `restConfig` 只作为旧数据与旧包兼容入口保留

### `ai/`：AI provider、人格、凭据、事件与动作意图

#### [ai/companion-adventure-v2.done.md](./ai/companion-adventure-v2.done.md)

共同探索第二版：按行动揭露世界、独立 NPC 知识、模型意图与程序裁决、原子轮次和可重放存档。

#### [ai/companion-story-prototype.done.md](./ai/companion-story-prototype.done.md)

小Z单章剧情原型：作者事实与模型表达、本机存档、上下文预算、文件工具隔离与共享舞台反馈。

#### [ai/pi-execution-layer.done.md](./ai/pi-execution-layer.done.md)

macOS 显式启用的 Pi 执行器：Node 前提、本机配置、窄路由与能力回退、独立打包资源、许可交付和进程生命周期。

#### [ai/ai-gateway.done.md](./ai/ai-gateway.done.md)

回答“AI 能力应该从哪里接进来、又不污染现有前端结构”。

- 作为 AI 接入层总边界
- 约束 provider 协议、凭据、聊天事件不要散落进渲染层、运行时和窗口层

#### [ai/ai-provider-integration.done.md](./ai/ai-provider-integration.done.md)

回答“LLM 聊天应该如何接 OpenAI、Anthropic、Gemini、OpenRouter 和 OpenAI-compatible provider”。

- 固定 OpenCode 风格的 provider registry + AI SDK provider adapter + transform 路线
- 明确模型元数据、provider adapter、错误分类和 provider 私有协议边界

#### [ai/ai-provider-configuration.done.md](./ai/ai-provider-configuration.done.md)

回答“z-pet 作为独立桌宠产品，应该如何管理 AI provider 设置、模型、endpoint、连接测试和脱敏诊断”。

- 固定 OpenCode 只作为 provider 管理思路参考，而不是 z-pet 运行时配置或凭据来源
- 明确 provider catalog、app-scoped provider settings、credential-scoped secrets 和连接诊断的边界

#### [ai/ai-pet-persona.done.md](./ai/ai-pet-persona.done.md)

回答“每只桌宠的 AI 个性应该保存在哪里、如何进入聊天上下文、又如何避免污染 provider / runtime 边界”。

- 固定 AI persona 是 suite-scoped 非敏感配置，provider settings 和 credentials 不属于 persona
- 明确人格通过 AI Gateway / context assembler 组装成 system-level context，Pet Runtime 不解析 prompt 或 provider 协议

#### [ai/character-context-sidecar.done.md](./ai/character-context-sidecar.done.md)

回答“角色研究 context packet 是人工审阅证据还是应用可直接导入的格式”。

- 固定 `zpet-character-context` version 1 为 research/authoring sidecar，无 runtime parser/compiler
- canonical 文件位于 `hatch-pet/references/character-context.md`，由 `hatch-pet` 入口通过 reference reader 路由；明确 persona、lore 与 Hatch interaction 的人工映射、隐私、失败策略和防止误接入的 lint

#### [ai/character-knowledge-skill.done.md](./ai/character-knowledge-skill.done.md)

回答“角色百科 / lore 应该如何随桌宠保存、分享并按需进入聊天上下文”。

- 固定 lore 是单文本 suite 字段（`PetKnowledgeSkill`）：随 `.zpet` 分享、导入需显式确认、按段确定性召回且受字符预算限制
- 明确 lore 是 descriptive data：不执行、不授予工具或文件权限、不进入助理 workspace，也不与人格 `soul` 或私密记忆混存

#### [ai/ai-credential-boundary.done.md](./ai/ai-credential-boundary.done.md)

回答“API key、token 和本机 AI 连接凭据应该保存在哪里、哪些模块可以接触”。

- 固定 suite-scoped persona、app-scoped provider settings、credential-scoped secrets 的拆分
- 明确 API key 不随桌宠套组导出，运行时、控制面和动作编辑不能读取明文凭据

#### [ai/ai-chat-runtime-events.done.md](./ai/ai-chat-runtime-events.done.md)

回答“LLM 的流式回复、情绪建议和动作建议如何变成桌宠可消费的应用级事件”。

- 固定 chat lifecycle event、pet expression event 和 provider connection state event 的边界
- 明确 LLM 只能建议受控情绪 / 动作，不能直接改写套组或动作配置

#### [ai/chat-persistence-boundary.done.md](./ai/chat-persistence-boundary.done.md)

回答“桌面聊天 SQLite、浏览器历史与 memory store 分别拥有哪份事实”。

- 固定 desktop canonical SQLite、browser-only Storage 历史与测试 / 临时 memory 实现的选择和降级边界
- 明确 legacy 历史的处理、存储错误、重启 / 重挂载以及快速输入复用聊天 store 的契约

#### [ai/ai-pet-action-intents.done.md](./ai/ai-pet-action-intents.done.md)

回答“LLM 或外部 agent 如何长期、受控地触发桌宠表情和动作组”。

- 固定内部以 provider-neutral 的 `PetActionIntent` / dispatcher 链路作为主干
- 明确模型原生 tool/function calling 只存在于 AI Gateway 内部，MCP 作为未来外部 adapter，而不是内部 runtime bus

## 建议阅读顺序

1. 先读 `overview.md`，建立整体心智模型；如果要改窗口、权限、Tauri 配置或原生命令，再读 `host-shell-windowing.done.md`
2. 再读 `runtime/pet-runtime.done.md`、`runtime/pet-scheduler-design.done.md`、`runtime/pet-orchestrator-design.done.md`、`runtime/pet-action-group-contract.done.md`、`runtime/pet-action-authoring-freedom.done.md`、`runtime/pet-action-motion-semantics.done.md`、`runtime/pet-action-handoff-stability.done.md`、`runtime/action-editor-once-preview-lifecycle.done.md`、`assets/pet-image-manager-design.done.md` 和 `assets/pet-asset-geometry-boundary.done.md`，理解运行时内部的行为、编排、动作组自由编辑规划、命名边界、动作交接稳定性、动作编辑 once preview 例外、素材边界与素材几何边界
3. 再读 `state/preferences-state.done.md`、`state/pet-suite-profile-boundary.done.md`、`state/pet-suite-gallery-space.done.md`、`assets/pet-suite-package-and-asset-store.done.md`、`state/control-surface.done.md` 和 `state/scheduler-config-and-action-duration.done.md`，理解共享配置、套组/profile 数据空间、套组图库空间、可分享套组包、入口边界与 scheduler / action duration schema 边界
4. 最后读 `ai/ai-gateway.done.md`、`ai/ai-provider-integration.done.md`、`ai/ai-provider-configuration.done.md`、`ai/ai-pet-persona.done.md`、`ai/ai-credential-boundary.done.md`、`ai/ai-chat-runtime-events.done.md` 和 `ai/ai-pet-action-intents.done.md`，确认 AI provider 接入、独立配置归属、AI 人格、敏感凭据隔离、聊天运行时事件边界与 AI 动作意图边界

## 质量标准

本目录中的文档应满足以下要求：

- 清楚：先说明职责，再给代码位置
- 简短：只保留长期稳定的信息
- 不冗余：同一事实尽量只在一篇文档里展开
- 可验证：所有文件路径都能在当前仓库中找到
