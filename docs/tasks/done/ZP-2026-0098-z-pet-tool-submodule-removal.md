ID: ZP-2026-0098
Kind: maintenance
Priority: P1
Title: 移除 tools/z-pet-tool 子模块，工具链转为独立仓库
Owner: qzq
Created: 2026-10-02
Updated: 2026-10-25
Scope: repo-structure
Source: user-decision-2026-10-02
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/tasks/deferred/ZP-2026-0001-hatch-authoring-pipeline-roadmap.md

# 移除 tools/z-pet-tool 子模块，工具链转为独立仓库

## 当前交接摘要（2026-10-25）

本任务收尾为 done。拆除子模块、独立工具链完整性验证、主仓库门禁和长期边界回填均已有 2026-10-02 记录；本轮通过 `git branch -a --contains e4fc47de` 核对实施提交已进入本地 main / dev 及缓存的 origin/main / origin/dev 引用，本地集成状态已确认。未刷新远端 PR 审核状态，也没有重新执行工具链生成。创作者 CLI 公开化方案 C 明确不属于本任务范围。

## 目标

把 `tools/z-pet-tool` 从 z-pet 主仓库的 Git 子模块挂载中移除，工具链保持为独立仓库（Gitea `QZQ/z-pet-tool`）单独维护。这是"拆分成两个仓库"路线的第一步（方案 A）；后续如需保住开放创作链路，可另行评估把 `zpet` 创作者 CLI 拆为公开仓库（方案 C，未启动）。

### 决策依据

- 主应用运行时与 CI 均不依赖子模块：App 内 hatch executor 通过 PATH / `ZPET_HATCH_COMMAND` 调用 `zpet-hatch`，CI 不初始化子模块，`npm test` / `npm run build` 不触及它。
- 2026-06-10 冻结 App 内 Lab 后（`docs/development/deferred/2026-06-10-hatch-skill-and-mcp-route.md`），工具链的实际使用者是外部 Agent skill 与个人素材生产流程。
- 工具链生图默认指向私人内网 aigc-platform API，本质是个人生产工具。
- 移除后主仓库不再需要 `check:submodules` 提交门禁与双仓指针交付流程。

### 保留的耦合契约（同步责任转移）

- `z-pet-hatch-task-snapshot` v1 格式与 interaction / slot 词表：`src/hatch/hatch-generation-task.ts`、`src-tauri/src/commands/hatch_tasks/interaction.rs`、`ops/pi/app-tools.mjs` 与工具链仍需同词表演进；主仓库 schema 变更时需人工同步独立仓库。
- `.zpet` 包格式与主应用导入校验规则的一致性。

## 执行记录（2026-10-02）

- 工具链迁移：`rsync` 工作区（含未跟踪 `.venv`）到 `/Users/qzq/Project/z-pet-tool`，`mv .git/modules/tools/z-pet-tool` 为其 `.git`，删除 `core.worktree` 配置。迁移后 HEAD `4f1938b`（= 迁移前子模块指针，已包含于 `origin/master`），工作区干净，remote 保持 `ssh://git@qzq.zone:2222/QZQ/z-pet-tool.git`。
- 主仓库摘除：`git submodule deinit -f tools/z-pet-tool` + `git rm -f tools/z-pet-tool` + 删除 `.gitmodules`；`.git/config` 无 submodule 残留。
- 门禁清理：删除 `ops/check-submodules.mjs`、`package.json` 的 `check:submodules` 脚本、`.agents/skills/z-pet-submodule-delivery/` skill、PR 模板与 release checklist 中的对应条目。
- 文档更新：`AGENTS.md`、`README.md`、`CONTRIBUTING.md`、`docs/README.md`、`docs/AGENT_NAV.md`、`docs/architecture/INDEX.md`、`docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md`、`docs/architecture/runtime/pet-action-chain-development.done.md`、`docs/ops/release-checklist.md`、`ops/gitea-runner/README.md`、`src-tauri/src/commands/hatch_tasks/interaction.rs`、`src/assistant/assistant-app-tools.test.ts`、`ops/pi/app-tools.mjs` 注释；doing 任务 ZP-2026-0001 / ZP-2026-0008 加迁出注记（历史正文不重写）。
- 个人 skill：`zpet-personal-ops` 的 `SKILL.md`、`references/asset-production.md` 与 `scripts/generate_xiaoz_assets.py` 的 `ZPET_TOOL_DIR` 默认值改指 `/Users/qzq/Project/z-pet-tool`（agents-skills 仓库内变更，独立提交）。

## 非目标、风险与回滚

- 不改工具链代码本身；不处理方案 C（`zpet` 创作者 CLI 公开化拆分）。
- 风险：主应用与独立仓库的词表 / snapshot / 包格式同步不再有子模块指针锚点，靠本任务"保留的耦合契约"一节与个人 skill 提醒。
- 回滚条件：若后续需要恢复同仓联动，可重新 `git submodule add ssh://git@qzq.zone:2222/QZQ/z-pet-tool.git tools/z-pet-tool` 并恢复门禁脚本（git 历史中可找回）。

## 验收标准

- [x] 主仓库 `npm test`（294 文件 / 3492 通过 + 1 跳过）、`npm run build`、`npm run docs:check` 通过（2026-10-02）。
- [x] 新位置 `uv run pytest`（61 项）通过；`git status` 干净；HEAD `4f1938b` 与迁移前一致；`zpet` / `bgremove` CLI 入口可用。迁移后曾发现 rsync 带来的 `.venv` 脚本 shebang 指向旧路径，已通过重建 `.venv`（`uv sync --group dev`）修复。
- [x] 主仓库 `git status` 中无 submodule 相关残留；`tools/` 仅剩 `z-pet-perf-monitor`；`.git/config` 无 submodule 条目。
- [x] 个人 skill 引用路径全部指向 `/Users/qzq/Project/z-pet-tool`（`SKILL.md`、`references/asset-production.md`、`scripts/generate_xiaoz_assets.py`）。

## 证据

见"验收标准"勾选与本 PR 提交内容；工具链完整性证据在迁移执行记录中（HEAD、remote、工作区状态）。

## 收尾记录（2026-10-25）

按已有验收清单、实施提交 `e4fc47de` 的集成状态与 [authoring pipeline 架构](../../architecture/assets/zpet-hatch-authoring-pipeline.done.md) 收尾；本轮仅同步任务状态，不新增正式发布或工具链能力结论。
