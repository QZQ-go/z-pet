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

按问题选择对应正文，无须依次阅读全文；跨领域定位见 [AGENT_NAV.md](../AGENT_NAV.md)。代码位置、契约与参数只在各正文维护。

### 根目录

| 问题 | 文档 |
| --- | --- |
| 项目整体如何组合？ | [overview.md](./overview.md) |
| 源码目录、模块边界与组合根在哪里？ | [codebase-organization.done.md](./codebase-organization.done.md) |
| Tauri 窗口、权限与原生命令如何划界？ | [host-shell-windowing.done.md](./host-shell-windowing.done.md) |
| 本机诊断如何采集、脱敏与保存？ | [local-diagnostics.done.md](./local-diagnostics.done.md) |

### `runtime/`：运行时、行为与动作 contract

| 问题 | 文档 |
| --- | --- |
| 谁决定桌宠当前行为与状态？ | [pet-runtime.done.md](./runtime/pet-runtime.done.md) |
| 行为何时触发、持续多久、如何打断？ | [pet-scheduler-design.done.md](./runtime/pet-scheduler-design.done.md) |
| 获准切换后，动作与过渡如何编排？ | [pet-orchestrator-design.done.md](./runtime/pet-orchestrator-design.done.md) |
| 动作组的字段与所有权如何定义？ | [pet-action-group-contract.done.md](./runtime/pet-action-group-contract.done.md) |
| 动作组、route、分享包与运行投影如何贯通？ | [pet-action-chain-development.done.md](./runtime/pet-action-chain-development.done.md) |
| 动作组编辑自由与系统约束如何兼容？ | [pet-action-authoring-freedom.done.md](./runtime/pet-action-authoring-freedom.done.md) |
| 动作名称、模板与技术标识如何区分？ | [pet-action-motion-semantics.done.md](./runtime/pet-action-motion-semantics.done.md) |
| 动作交接的抽帧、延迟与抖动如何治理？ | [pet-action-handoff-stability.done.md](./runtime/pet-action-handoff-stability.done.md) |
| once 动作预览如何保持正确生命周期？ | [action-editor-once-preview-lifecycle.done.md](./runtime/action-editor-once-preview-lifecycle.done.md) |

### `assets/`：素材解析、几何与套组包

| 问题 | 文档 |
| --- | --- |
| 行为语义如何解析为图片与素材快照？ | [pet-image-manager-design.done.md](./assets/pet-image-manager-design.done.md) |
| 素材尺寸、透明边界与缩放几何如何归属？ | [pet-asset-geometry-boundary.done.md](./assets/pet-asset-geometry-boundary.done.md) |
| 分享包如何携带、安装和恢复素材？ | [pet-suite-package-and-asset-store.done.md](./assets/pet-suite-package-and-asset-store.done.md) |
| 短片怎样绑定、校验、安装和随 v4 包分享？ | [pet-clip-package.done.md](./assets/pet-clip-package.done.md) |
| Hatch 生成、独立工具链与主应用消费如何划界？ | [zpet-hatch-authoring-pipeline.done.md](./assets/zpet-hatch-authoring-pipeline.done.md) |

### `state/`：配置、套组/profile 与控制面

| 问题 | 文档 |
| --- | --- |
| 用户数据放在哪里、如何与应用及 application support 分离？ | [user-profile-storage.done.md](./state/user-profile-storage.done.md) |
| 偏好设置如何保存并跨窗口共享？ | [preferences-state.done.md](./state/preferences-state.done.md) |
| 套组、本机应用状态与凭据如何分层？ | [pet-suite-profile-boundary.done.md](./state/pet-suite-profile-boundary.done.md) |
| 应用内置小 Z 如何与可编辑副本分离？ | [builtin-default-pet.planned.md](./state/builtin-default-pet.planned.md)（目标）· [default-suite-template-and-working-copy.done.md](./state/default-suite-template-and-working-copy.done.md)（当前实现） |
| 每只套组的图库素材如何归属与分享？ | [pet-suite-gallery-space.done.md](./state/pet-suite-gallery-space.done.md) |
| 菜单、控制台与窗口如何发出控制命令？ | [control-surface.done.md](./state/control-surface.done.md) |
| 调度配置、动作时长与运行抖动如何分离？ | [scheduler-config-and-action-duration.done.md](./state/scheduler-config-and-action-duration.done.md) |
| 应用备份、恢复与可选凭据迁移如何实现？ | [app-backup.done.md](./state/app-backup.done.md) |

### `ai/`：AI provider、人格、凭据、事件与动作意图

| 问题 | 文档 |
| --- | --- |
| AI 接入层与其他领域的总边界是什么？ | [ai-gateway.done.md](./ai/ai-gateway.done.md) |
| 自有聊天框架如何组织轮次与执行组件？ | [companion-chat-framework.done.md](./ai/companion-chat-framework.done.md) |
| 唯一 Pi 执行层的分发、能力与进程生命周期如何管理？ | [pi-execution-layer.done.md](./ai/pi-execution-layer.done.md) |
| 会话、轮次、原生任务、授权、窗口与桌宠之间的生命周期如何划分？ | [conversation-execution-lifecycle.done.md](./ai/conversation-execution-lifecycle.done.md) |
| Provider 绑定、resolver 与 SDK 如何分工？ | [ai-provider-integration.done.md](./ai/ai-provider-integration.done.md) |
| 连接、模型、地址与诊断如何配置？ | [ai-provider-configuration.done.md](./ai/ai-provider-configuration.done.md) |
| 人格如何保存并进入聊天上下文？ | [ai-pet-persona.done.md](./ai/ai-pet-persona.done.md) |
| 角色研究材料如何映射到应用输入？ | [character-context-sidecar.done.md](./ai/character-context-sidecar.done.md) |
| 角色知识如何分享和按需召回？ | [character-knowledge-skill.done.md](./ai/character-knowledge-skill.done.md) |
| 哪些模块可以接触和保存凭据？ | [ai-credential-boundary.done.md](./ai/ai-credential-boundary.done.md) |
| 聊天、表情与连接状态如何形成应用事件？ | [ai-chat-runtime-events.done.md](./ai/ai-chat-runtime-events.done.md) |
| 桌面、浏览器与临时聊天存储如何划界？ | [chat-persistence-boundary.done.md](./ai/chat-persistence-boundary.done.md) |
| 模型建议如何进入受控桌宠动作入口？ | [ai-pet-action-intents.done.md](./ai/ai-pet-action-intents.done.md) |
| 助理工作空间与文件工具如何归属？ | [companion-assistant-workspace.done.md](./ai/companion-assistant-workspace.done.md) |

叙事线冻结边界见 [ADR 0007](../KB/decisions/0007-freeze-story-product-line.md)；历史实现查 [companion-story-prototype.done.md](./ai/companion-story-prototype.done.md) 与 [companion-adventure-v2.done.md](./ai/companion-adventure-v2.done.md)。

## 质量标准

正文先说明职责，再给可验证的代码位置；只保留长期信息，同一事实在所属正文展开。
