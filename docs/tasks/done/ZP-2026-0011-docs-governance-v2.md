ID: ZP-2026-0011
Kind: maintenance
Priority: P2
Title: 文档治理：AI 协作项目文档范式 v2.0 落地
Owner: qzq
Created: 2026-09-04
Updated: 2026-09-04
Scope: docs
Source: user-request（范式文件：Obsidian《AI协作项目文档范式v2.0.md》）
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/development/done/documentation-system-refresh.md

# 文档治理：AI 协作项目文档范式 v2.0 落地

## 目标

按《AI 协作项目文档范式 v2.0》§11.2 对 z-pet 的落地建议治理仓库文档：保留成熟的 architecture / design / learning 分层不大搬家；新增 tasks、KB、material、logs 四个入口；把 development 活跃任务与 open issue 转为带 `ZP-YYYY-NNNN` ID 的任务视图。

## 验收标准

- `docs/tasks/`、`docs/KB/`、`docs/material/`、`docs/logs/` 四入口建立，各有 README 说明边界与迁移期规则。
- development 根目录 7 个 active 文档、issue 根目录 3 个 open issue 全部 `git mv` 为带 ID 任务文件，状态目录分配正确。
- 全仓库对旧路径的引用全部更新，无断链。
- `npm run docs:check` 通过，且检查范围覆盖新目录（tasks 结构检查、Markdown 相对链接检查）。
- `npm test`、`npm run build` 不受影响。

## 执行记录

- 决策（用户确认）：迁移范围 = 骨架 + 活跃任务迁移；任务 ID 前缀 = `ZP-`；KB = 薄桥接 + ADR（不复制 architecture/product/design 正文）。
- 新建：`docs/tasks/{README,INDEX}.md` + proposed/ready/doing/deferred/done 状态目录；`docs/KB/{README,decisions/README}.md`；`docs/material/README.md`；`docs/logs/README.md`。
- 迁移（git mv 保留历史，顶部字段块替换旧状态行）：
  - doing：ZP-2026-0001（hatch）、0002（resize slider）、0005（format v1）、0006（dcomp-revival）、0008（dcomp 总计划）、0010（动作编排 demo）
  - proposed：ZP-2026-0007（dcomp 骨架动画，原 draft 待评审）
  - ready：ZP-2026-0004（click-through 失效 bug）、0009（Windows Rust 测试门控 bug）
  - deferred：ZP-2026-0003（resize 交互策略统一 risk，补充重启条件）
- 修正治理前漂移：development/README Active 列表漏列 2 个 dcomp 文档（rig-animation 草稿与总工作计划）；已随迁移消除。
- 入口更新：docs/README.md (双平面结构 + 事实源规则)、AGENT_NAV.md (任务入口 + 排除 tasks/done)、development/README.md 与 issue/README.md (迁移期声明)、AGENTS.md (工作流规范加 tasks 条目)、.agents/skills/z-pet-doc-routing/SKILL.md (路由改指 tasks)。
- 门禁适配：ops/check-docs-health.mjs 纳入 tasks/KB/material/logs；新增任务结构检查（状态目录合法、文件名 ID 前缀、顶部字段块 ID/Kind/Updated 一致、deferred 有重启条件、done 有收尾记录）与 Markdown 相对链接存在性检查。
- 17 处旧路径引用同步更新（design/、development/deferred/、development/done/、issue/closed/、ops/README.md）。

## 长期结论回填

- 任务模型、状态目录、ID 规则：[docs/tasks/README.md](../../tasks/README.md)
- 事实源与目录归属：[docs/README.md](../../README.md)
- 导航：[docs/AGENT_NAV.md](../../AGENT_NAV.md)、[docs/tasks/INDEX.md](../INDEX.md)

## 收尾记录

- 结果：完成。验收标准逐项满足；验证证据见 [records/2026-09-04](../../records/2026/2026-09/2026-09-04.md) 与提交记录。
- 遗留：无阻塞项。两周试运行后按范式 §12 复查四件事（5 分钟定位当前事实、1 分钟留痕、ID 全链检索、INDEX 可重建），再决定是否增加生成视图与过期提醒。
