ID: ZP-2026-0074
Kind: feature
Priority: P1
Title: 桌宠角色知识 Skill MVP：单文本 lore 包、.zpet 分享与按段召回
Owner: qzq
Created: 2026-09-24
Updated: 2026-09-24
Scope: ai, suite, chat, console
Source: research, docs/material/reports/character-knowledge-workspace-research-2026-09-24.md
Related: ZP-2026-0018, ZP-2026-0068

# 桌宠角色知识 Skill MVP：单文本 lore 包、.zpet 分享与按段召回

## 当前交接摘要（2026-09-24）

- 已完成（MVP 第 1–5 条全部落地，门禁全绿）：
  - Phase 1 `PetKnowledgeSkill` schema + 最小校验（`src/ai/pet-knowledge-skill.ts`）。
  - Phase 2 套组与 `.zpet` 贯通：`PetSuite` / `PetPortableSuite` / `manifest.suite.knowledgeSkill`；导出剥离 `memorySummary`（顺带修复导出侧泄漏）；导入经 `trustImportedKnowledgeSkill` 门禁。
  - Phase 3 按段召回（`src/ai/pet-knowledge-recall.ts`）：标题/空行/固定长度切片、确定性关键词命中、预算截断、不可执行声明与来源标签、`knowledge-recall` 低敏 trace；responder 每轮按最新用户消息装配，快照随 responder 固定。
  - Phase 4 控制台：导入审阅「检查并启用角色知识」区块（来源/剧透等级/正文长度 + 默认开启开关）；套组卡片「角色知识」只读标签；console-smoke suite-list 场景补样本。
  - 文档回填：新增 [character-knowledge-skill.done.md](../../architecture/ai/character-knowledge-skill.done.md)；更新 ai-pet-persona / companion-chat-framework / 架构索引 / 产品说明 / 调查报告状态。
  - 人工验收：用户于 2026-09-24 使用自备角色知识包完成导入和对话试玩，确认「追问往事 → 命中片段 → 角色继续聊天」达到预期。
- 试玩路径（已备好一键工具）：`npm run ops:build-lore-zpet -- <自备lore.txt> --name <套组名> [--source ...] [--spoiler safe|mixed|full] [--persona-name ...]` 生成可导入 `.zpet`；在控制台套组页导入并在审阅弹窗勾选「导入这只桌宠的角色知识」→ 切换到新套组 → 聊天追问往事；`npm run ops:chat-diagnostics -- --latest` 可查 `knowledge-recall` trace 的命中块与预算。产物经真实解析器与 bundle 导入器交叉验证（`ops/build-lore-zpet.test.mjs`）。
- 验证：`npm test`（258 文件 / 2803 passed / 1 skipped）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 全部通过；视觉验证（1421 端口隔离实例，1100x760 / 820x620 / 560x420，DPR 1）套组卡片无溢出。

## 目标

用户追问角色原作经历时，桌宠能按需查阅随包分享的角色百科片段并以角色口吻继续对话，而不是把全文常驻 system prompt 或把追忆变成一次文件工作任务。

## 验收标准

1. `PetKnowledgeSkill` schema（`schemaVersion/kind/text/source/spoilerPolicy`）+ 最小校验（字段类型、长度、控制字符），纯文本、不执行、不新增任何工具或文件权限。
2. `manifest.suite.knowledgeSkill` 随 `.zpet` 导入导出；导入审阅显示来源 / 剧透标记 / 正文长度并需用户确认启用；不导入来源桌宠的私密数据；导出不再泄漏 `memorySummary`。
3. `pet-chat-ai-responder` 上游按需装配：按标题 / 空行 / 固定长度切片，确定性关键词命中才注入少量片段，受字符预算限制，附来源标签与不可执行声明；未命中不注入。
4. 命中、未命中、分段、预算截断、套组快照隔离与导入分享边界均有单元测试；fixture 全部虚构，不提交受版权保护正文。
5. 真实模型试玩（用户参与）确认「追问往事 → 命中片段 → 角色继续聊天」体验优于纯 persona。

## 非目标

- 条目化 schema、别名、时间线、语义检索、知识雾联动、自动记忆整理（MVP 证明可用前不做）。
- 角色知识写入 / 编辑 UI（MVP 只读展示 + 包导入）。
- 剧情记忆 / 会话记忆分层（独立后续任务）。

## 计划分步交付

1. Phase 1：`src/ai/pet-knowledge-skill.ts` schema + sanitizer + 单测。
2. Phase 2：`PetSuite` / `PetPortableSuite` / manifest 字段贯通 + 导入 trust 门禁 + 导出 memorySummary 泄漏修复 + 往返测试。
3. Phase 3：`src/ai/pet-knowledge-recall.ts` 召回装配器 + responder 接线 + 单测。
4. Phase 4：控制台只读知识入口 + 导入审阅知识区块（z-pet-ui-workflow）。
5. Phase 5：文档回填与门禁（test / build / docs:check / check:submodules）。

## 证据与回执

- Phase 1：`feat(ai): ZP-2026-0074 PetKnowledgeSkill 单文本 lore schema 与最小校验`（12 用例）。
- Phase 2：`feat(suite): ZP-2026-0074 knowledgeSkill 贯通套组与 .zpet 包，并修复导出泄漏 memorySummary`（manifest/导入/导出/套组偏好往返 + 导出剥离测试）。
- Phase 3：`feat(chat): ZP-2026-0074 角色知识按段召回装配器接入 pet-chat-ai-responder`（召回 14 用例 + responder 16 用例，含命中/未命中/suppressPersona/快照隔离/偏好解析/trace）。
- Phase 4：`feat(console): ZP-2026-0074 导入审阅角色知识区块与套组卡片知识标签`（审阅启用/禁用 2 用例 + 卡片投影用例；视觉验证见交接摘要）。
- 视觉验证（本机临时，不入 Git）：`http://localhost:1421/?view=console-smoke&scenario=suite-list`（隔离 smoke 数据），「夜间陪伴」样本套组显示「本地创建 · 角色知识 · 未估算大小」，三档 viewport 均无 meta 溢出与文档横向溢出；审阅弹窗知识区块与 persona 区块同构，堆叠间距由 `__copy` grid gap（12px）保证。
- 真实模型试玩（MVP 第 5 条）：用户于 2026-09-24 完成验收。对话截图为本机临时验收证据，不入 Git；用户确认角色能基于共同约定和角色知识继续对话，体验达到预期。

## 长期结论回填

- 已完成：`docs/architecture/ai/character-knowledge-skill.done.md`（新建，含 Invariants 与代码落点）；`ai-pet-persona.done.md`（分层引用、装配顺序、导入导出边界、memorySummary 导出剥离修正）；`companion-chat-framework.doing.md`（代码职责、状态与数据所有权、尚待实现）；架构索引与产品说明同步。
- 试玩已通过，任务已移入 `done/`。

## 收尾记录

- 2026-09-24：用户完成真实模型试玩并确认效果达到预期；任务由 `verifying/` 移入 `done/`。
