ID: ZP-2026-0074
Kind: feature
Priority: P1
Title: 桌宠角色知识 Skill MVP：单文本 lore 包、.zpet 分享与按段召回
Owner: qzq
Created: 2026-09-24
Updated: 2026-09-24
Scope: ai, suite, chat, console
Source: research（docs/material/reports/character-knowledge-workspace-research-2026-09-24.md）
Related: ZP-2026-0018, ZP-2026-0068

# 桌宠角色知识 Skill MVP：单文本 lore 包、.zpet 分享与按段召回

## 当前交接摘要（2026-09-24）

- 已完成：调查报告确认方向——suite-owned 单文本 `PetKnowledgeSkill`、随 `.zpet` 分享、按需片段注入，三层（lore / assistant workspace / 剧情记忆）边界不混。
- 本任务交付调查报告「推荐的 MVP」第 1–4 条：schema 与校验、`.zpet` 导入导出与只读入口、context assembler 与单元测试。
- 第 5 条（用户本机自备 Skill 的真实模型试玩）需要用户参与，代码就绪后交回。
- 顺带修复：导出链路把私密 `memorySummary` 写入分享包的隐私缺口（导入侧剥离、导出侧未剥离）。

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

- 随各阶段提交补充。

## 长期结论回填

- 完成后回填 `docs/architecture/ai/`（persona / chat framework）与产品文档。
