# Development Docs

`docs/development/` 是文档治理 v2.0（2026-09-04）之前的开发任务目录，现已是**迁移期历史区**。

自 2026-09-04 起，所有新任务（开发、bug、调研、运维、治理）一律写入 [docs/tasks/](../tasks/README.md)，使用 `ZP-YYYY-NNNN` 任务 ID 与状态目录表达生命周期。原 `development/` 根目录的 7 个 active 文档已迁入 `docs/tasks/`（5 个 doing、1 个 proposed、1 个随 issue 迁移），本目录不再新增任务正文。

任务模型、状态目录、ID 规则和顶部字段块说明见 [tasks/README.md](../tasks/README.md)；当前任务看板见 [tasks/INDEX.md](../tasks/INDEX.md)。

## Active

已全部迁移至 [docs/tasks/](../tasks/INDEX.md)。按 ID 检索：`rg "ZP-2026-" docs/tasks/`。

## Deferred / Post-MVP

`deferred/` 存放迁移前已判断暂缓的任务文档，原地冻结作为历史；新的暂缓任务写入 `docs/tasks/deferred/`。存量索引见 [deferred/README.md](./deferred/README.md)。

## Done

已完成任务的默认入口是 [done/README.md](./done/README.md) 的一行摘要索引。Agent 默认只读该索引；只有需要复盘实现、验证记录、历史决策或排查长期文档冲突时，才打开具体 done 文档正文。

历史 done 文档中引用的 `docs/development/` 根目录路径，对应任务已迁至 `docs/tasks/`，以 [tasks/INDEX.md](../tasks/INDEX.md) 或任务 ID 检索为准。
