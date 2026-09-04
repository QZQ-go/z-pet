# Deferred Development Docs

`docs/development/deferred/` 存放已经评估暂缓、post-MVP 或仅在明确需求出现时重启的 development 任务文档。

这些文档不是当前 active 开发队列，但仍保留：

- 已完成部分的阶段记录；
- 暂缓原因和恢复条件；
- 后续恢复时应遵守的边界、验证和长期文档回填要求。

恢复其中某项任务时，应先复核当前代码事实，再把对应文档移回 `docs/development/` 根目录或拆出新的 active development 文档，并同步更新 `docs/development/README.md`。

## 当前文档

- [Open Zpet Package Format Roadmap](./2026-06-10-open-zpet-package-format-roadmap.md)（历史路线资料；新的开放格式 v1 迁移已拆到 active 文档 `../../tasks/doing/ZP-2026-0005-open-zpet-format-v1-migration-roadmap.md`，旧文档继续保留用于追溯）
- [Windows 透明 Overlay Resize Editor Roadmap](./2026-06-05-windows-resize-editor-roadmap.md)（四角 overlay editor 已实现的路线记录；Windows MVP 默认转向 slider overlay，后续恢复四角或统一跨平台策略时再重启）
- [AI API 格式扩展路线](./ai-api-format-expansion.md)
- [Large Source File Parallel Decomposition Roadmap](./large-source-file-parallel-decomposition.md)（保留历史并行拆分范式；chat database command 与 pet chat app 已拆出 active 文档）
- [System Presence Entry Roadmap](./system-presence-entry-roadmap.md)
