# Agent 快速导航

这份文档给 Agent 开工前快速定位用。它不替代长期事实源，只把常见任务映射到应该先读的文档和代码区域。

代码工作前仍须读 [docs/README.md](./README.md)。已有明确任务或文档链接时，可直接读相关正文；需要定位时使用下表，不要求每次全文读本页。只有领域归属或维护规则不清楚时，再读对应 `INDEX.md` / `README.md`。

进入代码前确认相关产品、架构或视觉边界；不要从 `learning/` 等历史排障材料直接推断当前实现。

## 默认搜索建议

Agent 做全仓库检索时，默认排除生成物、本机临时目录和已完成历史任务正文；只有追溯历史、排查旧问题或明确需要验证完成记录时，才主动打开这些范围。

推荐命令形态：

```bash
rg "关键词" \
  --glob '!dist/**' \
  --glob '!src-tauri/target/**' \
  --glob '!src-tauri/gen/schemas/**' \
  --glob '!.worktrees/**' \
  --glob '!docs/development/done/**' \
  --glob '!docs/tasks/done/**' \
  --glob '!local/reference/**'
```

如果需要搜索所有当前事实文档，优先查 `docs/README.md`、`docs/AGENT_NAV.md`、`docs/tasks/INDEX.md`、`docs/architecture/`、`docs/product/`、`docs/design/`、`docs/KB/`、`docs/issue/README.md` 和 `docs/learning/README.md`。

## 通用入口

| 任务 | 先读文档 | 主要代码区域 |
| --- | --- | --- |
| 建立项目整体心智模型 | [architecture/overview.md](./architecture/overview.md) | [src/main.ts](../src/main.ts)、[src/bootstrap/](../src/bootstrap/) |
| 找源码目录和组合根 | [architecture/codebase-organization.done.md](./architecture/codebase-organization.done.md) | [src/](../src/)、[src-tauri/src/](../src-tauri/src/) |
| 判断文档目录归属 | [README.md](./README.md) | `docs/architecture/`、`docs/product/`、`docs/design/`、`docs/development/` |
| 修改素材生产工具链 z-pet-tool | [architecture/assets/zpet-hatch-authoring-pipeline.done.md](./architecture/assets/zpet-hatch-authoring-pipeline.done.md) | 独立仓库 `QZQ/z-pet-tool`（2026-10 起不在本仓库内，无子模块） |
| 查当前任务（开发 / bug / 调研 / 治理） | [tasks/INDEX.md](./tasks/INDEX.md)、[tasks/README.md](./tasks/README.md) | 按任务文档指定；任务用 `ZP-YYYY-NNNN` ID 检索 |
| 查事件留痕与审计 | [records/README.md](./records/README.md) | `rg "ZP-2026-NNNN" docs/records/` |
| 查全局决策（ADR） | [KB/decisions/README.md](./KB/decisions/README.md) | - |
| 查外部调查与原始物料 | [material/README.md](./material/README.md)（存量调查见 [navigation/](./navigation/README.md)） | - |
| Agent 产品对标、工作流、权限、持久化、诊断或流式性能 | [KB/decisions/0006-agent-product-benchmark-baseline.md](./KB/decisions/0006-agent-product-benchmark-baseline.md)、[material/README.md](./material/README.md) | 先按问题选择 OpenBitFun / OpenClaw / OpenCode / 智谱 ZCode 的相关模块并固定版本；provider 账号连接、订阅 endpoint 与首启配置优先查 [ZCode 调查](./material/reports/zcode-provider-connection-research-2026-09-28.md)；Cherry Studio / Open WebUI 只作局部 UI 参考 |

## 按任务查找

| 我要改什么 | 先读文档 | 主要代码区域 |
| --- | --- | --- |
| 主桌宠窗口、首屏装配、窗口事件、控制入口接线 | [architecture/overview.md](./architecture/overview.md)、[architecture/state/control-surface.done.md](./architecture/state/control-surface.done.md)、[design/desktop-pet-ui-design.md](./design/desktop-pet-ui-design.md) | [src/pet-app.ts](../src/pet-app.ts)、[src/pet-app/](../src/pet-app/)、[src/shell/](../src/shell/) |
| runtime mode、动作切换、scheduler、orchestrator | [architecture/runtime/pet-runtime.done.md](./architecture/runtime/pet-runtime.done.md)、[architecture/runtime/pet-scheduler-design.done.md](./architecture/runtime/pet-scheduler-design.done.md)、[architecture/runtime/pet-orchestrator-design.done.md](./architecture/runtime/pet-orchestrator-design.done.md) | [src/runtime/](../src/runtime/) |
| 动作组 contract、动作编辑、动作 preview | [product/动作编辑产品说明.md](./product/动作编辑产品说明.md)、[architecture/runtime/pet-action-group-contract.done.md](./architecture/runtime/pet-action-group-contract.done.md)、[architecture/runtime/action-editor-once-preview-lifecycle.done.md](./architecture/runtime/action-editor-once-preview-lifecycle.done.md) | [src/console/](../src/console/)、[src/suite/](../src/suite/)、[src/styles/action-editor.css](../src/styles/action-editor.css) |
| 动作编排工作区、ComfyUI 式画布、线路 / 节点交互 | [design/action-orchestration-workspace/README.md](./design/action-orchestration-workspace/README.md)、[design/action-orchestration-workspace/INDEX.md](./design/action-orchestration-workspace/INDEX.md)、[design/action-orchestration-workspace/interaction-model.md](./design/action-orchestration-workspace/interaction-model.md)、[tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md](./tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md) | [src/playground/pet-playground-action-orchestration-workflow-demo.ts](../src/playground/pet-playground-action-orchestration-workflow-demo.ts)、[src/playground/pet-action-orchestration-workflow-view-model.ts](../src/playground/pet-action-orchestration-workflow-view-model.ts)、[src/styles/playground-action-orchestration-workflow.css](../src/styles/playground-action-orchestration-workflow.css) |
| 素材解析、图片槽位、命中几何 | [architecture/assets/pet-image-manager-design.done.md](./architecture/assets/pet-image-manager-design.done.md)、[architecture/assets/pet-asset-geometry-boundary.done.md](./architecture/assets/pet-asset-geometry-boundary.done.md) | [src/asset-store/](../src/asset-store/)、[src/runtime/](../src/runtime/) |
| 桌宠套组、`.zpet`、动作链路、导入导出、默认套组 | [product/桌宠套组产品说明.md](./product/桌宠套组产品说明.md)、[architecture/INDEX.md](./architecture/INDEX.md)、[architecture/assets/pet-suite-package-and-asset-store.done.md](./architecture/assets/pet-suite-package-and-asset-store.done.md)、[architecture/assets/zpet-hatch-authoring-pipeline.done.md](./architecture/assets/zpet-hatch-authoring-pipeline.done.md)、[architecture/state/default-suite-template-and-working-copy.done.md](./architecture/state/default-suite-template-and-working-copy.done.md) | [src/suite/](../src/suite/)、[src/state/](../src/state/)、[src/pet-app/](../src/pet-app/)、[src/runtime/](../src/runtime/)、[src-tauri/src/commands/suite_package.rs](../src-tauri/src/commands/suite_package.rs)、[ops/](../ops/) |
| 套组图库空间、本机素材安装 | [architecture/state/pet-suite-gallery-space.done.md](./architecture/state/pet-suite-gallery-space.done.md)、[architecture/assets/pet-suite-package-and-asset-store.done.md](./architecture/assets/pet-suite-package-and-asset-store.done.md) | [src/gallery/](../src/gallery/)、[src/asset-store/](../src/asset-store/)、[src-tauri/src/commands/app_data_assets.rs](../src-tauri/src/commands/app_data_assets.rs) |
| 偏好设置持久化、AppLocalData canonical、revision / CAS、legacy 候选与旧设置恢复 | [architecture/state/preferences-state.done.md](./architecture/state/preferences-state.done.md) | `src/state/pet-preferences-*`（repository / service / operations / bootstrap / legacy-recovery / inline-image-migration）、[src/console/legacy-recovery-panel.ts](../src/console/legacy-recovery-panel.ts)、[src-tauri/src/commands/preferences.rs](../src-tauri/src/commands/preferences.rs)；静态边界 `src/state/preferences-legacy-boundary.test.ts` |
| 应用备份 `.zpetbackup`、凭据加密与恢复 | [architecture/state/app-backup.done.md](./architecture/state/app-backup.done.md) | [src/backup/](../src/backup/)、[src/console/backup-panel.ts](../src/console/backup-panel.ts)、[src-tauri/src/commands/backup.rs](../src-tauri/src/commands/backup.rs) |
| AI provider、模型、连接测试、凭据 | [architecture/ai/ai-gateway.done.md](./architecture/ai/ai-gateway.done.md)、[architecture/ai/ai-provider-integration.done.md](./architecture/ai/ai-provider-integration.done.md)、[architecture/ai/ai-provider-configuration.done.md](./architecture/ai/ai-provider-configuration.done.md)、[architecture/ai/ai-credential-boundary.done.md](./architecture/ai/ai-credential-boundary.done.md) | [src/ai/](../src/ai/)、[src/console/ai-settings.ts](../src/console/ai-settings.ts)、[src/console/ai-settings-panel.ts](../src/console/ai-settings-panel.ts)、[src-tauri/src/commands/ai.rs](../src-tauri/src/commands/ai.rs) |
| AI 聊天窗口、聊天历史、桌宠动作建议 | [product/AI桌宠聊天产品说明.md](./product/AI桌宠聊天产品说明.md)、[architecture/ai/ai-chat-runtime-events.done.md](./architecture/ai/ai-chat-runtime-events.done.md)、[architecture/ai/ai-pet-action-intents.done.md](./architecture/ai/ai-pet-action-intents.done.md) | [src/chat/](../src/chat/)、[src/ai/](../src/ai/)、[src/shell/pet-chat-window.ts](../src/shell/pet-chat-window.ts) |
| macOS 原生 Unicode 聊天输入 E2E | [tasks/done/ZP-2026-0023.1-macos-native-unicode-input-e2e.md](./tasks/done/ZP-2026-0023.1-macos-native-unicode-input-e2e.md)、[tasks/deferred/ZP-2026-0023.2-macos-native-unicode-input-negative-matrix.md](./tasks/deferred/ZP-2026-0023.2-macos-native-unicode-input-negative-matrix.md)、[material/reports/zpet-accessibility-unicode-input-investigation-2026-10-10.md](./material/reports/zpet-accessibility-unicode-input-investigation-2026-10-10.md) | [ops/run-desktop-input-e2e.mjs](../ops/run-desktop-input-e2e.mjs)、[ops/desktop-input-driver.mjs](../ops/desktop-input-driver.mjs)、[ops/macos-native-input-helper.swift](../ops/macos-native-input-helper.swift)、[src/bootstrap/e2e-ai-persistence-view.ts](../src/bootstrap/e2e-ai-persistence-view.ts) |
| 自有聊天框架、Agent 运行时、轮次生命周期与执行适配 | [tasks/doing/ZP-2026-0018-companion-chat-foundation.md](./tasks/doing/ZP-2026-0018-companion-chat-foundation.md)、[architecture/ai/companion-chat-framework.doing.md](./architecture/ai/companion-chat-framework.doing.md)、[KB/decisions/0001-own-companion-chat-framework.md](./KB/decisions/0001-own-companion-chat-framework.md)、[KB/decisions/0006-agent-product-benchmark-baseline.md](./KB/decisions/0006-agent-product-benchmark-baseline.md) | [src/ai/companion-agent-bridge.ts](../src/ai/companion-agent-bridge.ts)、[src/ai/companion-gateway-adapter.ts](../src/ai/companion-gateway-adapter.ts)、[src/chat/pet-chat-ai-responder.ts](../src/chat/pet-chat-ai-responder.ts) |
| 桌宠助理、自有空间、外部文件工作与两档权限 | [product/桌宠助理产品说明.md](./product/桌宠助理产品说明.md)、[KB/decisions/0004-companion-assistant-workspace-and-permissions.md](./KB/decisions/0004-companion-assistant-workspace-and-permissions.md)、[architecture/ai/companion-chat-framework.doing.md](./architecture/ai/companion-chat-framework.doing.md) | [助理文件架构](./architecture/ai/companion-assistant-workspace.done.md)；`src/assistant/`、`src/chat/pet-chat-assistant-controller.ts`、`src-tauri/src/commands/assistant/`、`ops/pi/` |
| AI 个性、人设、套组级 persona | [product/AI桌宠个性产品说明.md](./product/AI桌宠个性产品说明.md)、[architecture/ai/ai-pet-persona.done.md](./architecture/ai/ai-pet-persona.done.md) | [src/ai/pet-ai-persona.ts](../src/ai/pet-ai-persona.ts)、[src/console/persona.ts](../src/console/persona.ts)、[src/suite/](../src/suite/) |
| Pi 执行器、Node 环境、许可与打包 | [architecture/ai/pi-execution-layer.done.md](./architecture/ai/pi-execution-layer.done.md)、[tasks/done/ZP-2026-0022-pi-integration-readiness.md](./tasks/done/ZP-2026-0022-pi-integration-readiness.md) | `ops/pi/`、`src-tauri/src/commands/ai/pi_runtime.rs`、`pi_transport.rs` |
| 剧本设计、共同探索、剧情续写、信息揭露与知识迷雾（产品线已冻结，[ADR 0007](./KB/decisions/0007-freeze-story-product-line.md)） | [KB/decisions/0007-freeze-story-product-line.md](./KB/decisions/0007-freeze-story-product-line.md)、[tasks/done/ZP-2026-0099-story-product-line-freeze.md](./tasks/done/ZP-2026-0099-story-product-line-freeze.md)、[product/剧情知识迷雾设计原则.md](./product/剧情知识迷雾设计原则.md)、[product/小Z剧情体验.md](./product/小Z剧情体验.md)、[architecture/ai/companion-adventure-v2.done.md](./architecture/ai/companion-adventure-v2.done.md) | [src/story/](../src/story/)（封存保留，入口开关 `src/story/pet-story-feature.ts`）；除解冻工作外不接受新增剧情需求 |
| AI 角色陪伴、角色卡、剧情模式、世界书与行业调查 | [material/topics/ai-character-companion/README.md](./material/topics/ai-character-companion/README.md) | 调查阶段先核对 [product/AI桌宠聊天产品说明.md](./product/AI桌宠聊天产品说明.md) 与当前 `src/ai/`、`src/chat/`、`src/suite/` 事实；形成承诺后再进入 product / architecture / tasks |
| 控制台 UI、设置面板、视觉语言 | [design/ui-reference-surfaces.md](./design/ui-reference-surfaces.md)、[design/INDEX.md](./design/INDEX.md)、[design/ui-north-star.md](./design/ui-north-star.md)、[design/ui-agent-contract.md](./design/ui-agent-contract.md)、[design/ui-governance.md](./design/ui-governance.md)、[design/modern-desktop-tool-ui-design.md](./design/modern-desktop-tool-ui-design.md)、[design/control-console-ui-design.md](./design/control-console-ui-design.md) | [src/console/](../src/console/)、[src/styles/console.css](../src/styles/console.css)、[src/styles/console-*.css](../src/styles/) |
| Hatch / 桌宠生成路线、`.zpet` 安装前审阅 | [architecture/assets/zpet-hatch-authoring-pipeline.done.md](./architecture/assets/zpet-hatch-authoring-pipeline.done.md)、[development/deferred/2026-06-10-hatch-skill-and-mcp-route.md](./development/deferred/2026-06-10-hatch-skill-and-mcp-route.md)、[design/hatch-generation-ui-design.md](./design/hatch-generation-ui-design.md) | 外部仓库 `QZQ/z-pet-tool`、[src/console/suite-panel.ts](../src/console/suite-panel.ts)、[src/suite/](../src/suite/)；`src/lab/` 仅保留为冻结的开发 fallback |
| 右键菜单、缩放编辑入口 | [design/context-menu-ui-design.md](./design/context-menu-ui-design.md)、[design/resize-bottom-toolbar-design.md](./design/resize-bottom-toolbar-design.md)、[architecture/state/control-surface.done.md](./architecture/state/control-surface.done.md) | [src/pet-app/control-surface.ts](../src/pet-app/control-surface.ts)、[src/styles/pet-stage.css](../src/styles/pet-stage.css) |
| Tauri 窗口、权限、原生命令、asset protocol | [architecture/host-shell-windowing.done.md](./architecture/host-shell-windowing.done.md) | [src/shell/](../src/shell/)、[src-tauri/tauri.conf.json](../src-tauri/tauri.conf.json)、[src-tauri/src/commands/](../src-tauri/src/commands/) |

## 避免误读

- `docs/learning/` 是排障经验，适合找线索；当前代码位置仍以 architecture 与 codebase organization 为准。
- `docs/tasks/` 是任务生命周期（状态目录是唯一权威）；结论稳定后回填 product / architecture / design / KB，完成文档移入 `docs/tasks/done/`。
- `docs/development/` 与 `docs/issue/` 是 v2.0 治理前的历史区；新任务一律进 `docs/tasks/`，不要在两套目录写双份正文。
- `docs/records/` 是事件账本（2026-09-09 前名为 `docs/logs/`），不是事实源；稳定结论应提纯到 KB 侧文档。
- 素材生产工具链 `z-pet-tool` 是独立外部仓库（Gitea `QZQ/z-pet-tool`），不是当前 Tauri 运行时依赖，也不随本仓库分发。
