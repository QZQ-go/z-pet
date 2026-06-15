# Development Docs

`docs/development/` 存放正在推进或准备拆分推进的开发任务文档。

这里的文档回答的是：

- 某项较大的工程工作为什么要分波次做
- 每一波次的目标、边界、验收方式是什么
- 哪些长期文档需要在实现稳定后回填

它不同于 `docs/architecture/`：

- `architecture/` 记录长期架构边界、职责划分与当前代码落点
- `development/` 记录尚在推进中的任务计划、迁移路径和阶段性检查点

当一份 development 文档中的结论已经落地并稳定，应先把长期边界提升或同步到 `docs/architecture/`、`docs/product/` 或 `docs/design/`，再把原任务文档移入 `docs/development/done/` 作为历史追溯资料。

维护规则：

- `docs/development/` 根目录只保留 active 任务文档。
- `docs/development/deferred/` 存放已经判断暂缓、post-MVP 或仅在明确需求出现时重启的任务文档。
- `docs/development/done/` 存放已经完成并完成长期文档回填的任务文档。
- 移动任务文档时，同步更新本 README 和仍然引用该文档的路径；不要通过 `.done.md` 文件名表达 development 任务状态。

## Active

- [Control Console Framework Refactor Roadmap](./2026-06-15-control-console-framework-refactor-roadmap.md)
- [Desktop Pet Global Shortcut Roadmap](./2026-06-15-desktop-pet-global-shortcut-roadmap.md)
- [Open Zpet Format v1 Migration Roadmap](./2026-06-10-open-zpet-format-v1-migration-roadmap.md)
- [Chat Window Cherry Studio Sizing Roadmap](./2026-06-10-chat-window-cherry-studio-sizing-roadmap.md)
- [Console Source Decomposition Roadmap](./2026-06-14-console-source-decomposition-roadmap.md)
- [Agentic UI Development Governance Roadmap](./2026-06-09-agentic-ui-development-governance-roadmap.md)
- [Control Console UI Refactor Blueprint Roadmap](./2026-06-08-control-console-ui-refactor-blueprint-roadmap.md)
- [Windows Resize Slider MVP Roadmap](./2026-06-05-windows-resize-slider-mvp-roadmap.md)
- [Z-Pet Hatch Authoring Pipeline Roadmap](./2026-05-25-zpet-hatch-authoring-pipeline-roadmap.md)

## Deferred / Post-MVP

- [Windows 透明 Overlay Resize Editor Roadmap](./deferred/2026-06-05-windows-resize-editor-roadmap.md)（四角 overlay editor 的平台边界和已实现能力保留为历史路线；Windows MVP 默认体验转向 slider overlay，后续如需恢复四角拖拽或统一跨平台 resize 策略再重启）
- [Open Zpet Package Format Roadmap](./deferred/2026-06-10-open-zpet-package-format-roadmap.md)（历史路线资料；新的开放格式 v1 迁移已拆到 active 文档 `2026-06-10-open-zpet-format-v1-migration-roadmap.md`，旧文档继续保留用于追溯）
- [Chat Window External Pet Companion Roadmap](./deferred/chat-window-external-pet-companion.md)（外置主桌宠编队方向暂缓到 post-MVP；多显示器、焦点层级、用户拖动接管和卡扣 / 重新吸附会扩大 MVP 发布风险，当前先走 embedded stage 精简路线）
- [AI API 格式扩展路线](./deferred/ai-api-format-expansion.md)（波次 0-4 与产品化清理已完成；波次 5 高级方言暂缓到 post-MVP，仅在出现明确用户需求时重启）
- [Large Source File Parallel Decomposition Roadmap](./deferred/large-source-file-parallel-decomposition.md)（AI native command 与 CSS contract tests 两条拆分线已完成；chat database command 与 pet chat app 已恢复为独立 active 文档，本文只保留历史并行拆分范式）
- [System Presence Entry Roadmap](./deferred/system-presence-entry-roadmap.md)（Wave 1-3 功能开发和 macOS dev smoke 已完成；生产包 smoke、Windows smoke 与图标 polish 暂缓到发布桌面包前恢复）

## Done

已完成任务的默认入口是 [done/README.md](./done/README.md) 的一行摘要索引。Agent 默认只读该索引；只有需要复盘实现、验证记录、历史决策或排查长期文档冲突时，才打开具体 done 文档正文。
