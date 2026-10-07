ID: ZP-2026-0110
Kind: feature
Title: 内置项目说明书与 Agent 按需加载 Skill
Created: 2026-10-07
Updated: 2026-10-07
Scope: assistant-skills
Related: docs/tasks/done/ZP-2026-0081-companion-skill-discovery-and-native-import.md

# 内置项目说明书与 Agent 按需加载 Skill

## 当前交接摘要

已完成内置 `zpet-guide`、默认自动描述路由和只读 `skills_load`；用户自然语言表达意图即可进入查列表、按需加载的工具流程，不以 `$name` 作为唯一入口。完整前端 / worker 测试、构建、文档门禁与原生工具循环验证通过，产品和架构事实已回填。工具选择由 deterministic fixture 验证，远端模型的实际选择行为不在本次证据范围；没有调用真实 provider、正式发布或修改日常安装版数据。

## 目标与验收

- 内置 `zpet-guide` 随应用发布，默认自动路由其短描述，不依赖外部 Skill 扫描。
- Agent 可经 `skills_list` 检查状态，再经 `skills_load({skillId})` 获取可见、ready、未停用 Skill 的有界正文；保留 `$name` 的发送边界显式加载。
- 关闭外部源时全局目录继续零扫描；停用、不可见、不合规或不可读取的 Skill 不返回正文。加载不授予权限，不执行脚本或读取私有数据。
- 说明书自包含，解释常用 UI / 应用工具入口、外部 Skill 默认关闭、AppData 与 AppLocalData 数据位置、备份和凭据边界。
- Rust / worker 共享契约与预算通过测试；`npm test`、`npm run build`、`npm run docs:check` 通过。

## 实现与验收证据（2026-10-07）

- `src-tauri/resources/skills/zpet-guide/SKILL.md`：随现有 Tauri `resources/skills/` 映射发布，自包含用户操作、默认外部扫描关闭与数据地图。AI 设置使用 plugin-store 的 AppData 根；Windows 与聊天 / 偏好的 AppLocalData 分开，未迁移任何存储。
- `skills/state.rs`：内置 guide 默认 auto，已保存的 explicit / off 绑定仍优先。原生 bundle 测试验证外部发现关闭时 guide ready、进入聊天快照且正文未截断。
- `skills.rs` / `assistant/app_tools.rs` / `ops/pi/app-tools.mjs`：18 个应用工具，契约 v3、传输仍为 v6。`skills_load` 只读本地执行，重验可见、ready、非 off，按实际读取字节核对指纹，剥离 frontmatter，正文上限 16 KiB UTF-8 字节，失败只返回 `ok/code`。覆盖不可见、停用、不就绪、特殊文件、UTF-8 截断和缓存内容变化。
- 复核修复了既有 CR-only 正文提取缺口：LF / CRLF / CR frontmatter 都能剥离，正文换行与缩进保留。有效 CR-only Skill 在加载工具与发送快照中均不带入未知 frontmatter。
- `cargo test --manifest-path src-tauri/Cargo.toml --lib commands::skills::tests`：39 passed、1 项既有 ignored；`commands::assistant::app_tools::tests`：16 passed；`commands::ai::pi_transport::tests`：14 passed、2 项既有 ignored；`commands::ai::streaming::pi::tests`：7 passed。
- `cargo test --manifest-path src-tauri/Cargo.toml --lib natural_language_project_question_lists_then_loads_bundled_guide`：1 passed。问题“为什么你找不到我的 skill？”无 `$name`；fixture 根据真实列表选择 guide，实际经过 streaming、TaskGuard 和原生 registry 读取，返回默认扫描关闭解释；两次操作成功审计，无审批或 HostRequest，审计不存指南正文。只有工具选择由 fixture 固定，未运行真实模型。
- `npx vitest run ops/pi/app-tools.test.mjs ops/pi/worker-input.test.mjs ops/pi/agent.test.mjs`：162 passed；`npm test`：324 文件、4020 passed、1 项既有 skipped；`npm run build`：Pi runtime、TypeScript 与 Vite 构建通过。
- `npm run docs:check` 与 `git diff --check` 通过。文档门禁有一条既有 ZP-2026-0037 实体触控板验收 warning，与本任务无关；保留原事实。

## 收尾记录

已同步桌宠助理产品说明、助理工作空间、Pi 执行层和 AI 凭据架构，并纠正 bootstrap 的数据根注释。新增说明书不依赖开发仓库文档；快速输入和不支持应用工具的模型路线沿用现有显式 Skill / 控制台入口。没有新增 Tauri 权限、数据迁移、脚本执行或外部扫描默认授权。

## 决策依据

调查与方案对齐见本会话。参考 [Agent Skills 规范](https://agentskills.io/specification)、[OpenAI Skill 编写结构](https://github.com/openai/skills/blob/main/skills/.system/skill-creator/SKILL.md)、[OpenClaw Skill 状态分层](https://github.com/openclaw/openclaw/blob/main/docs/tools/skills.md)。z-pet 沿用短描述发现与按需正文，安装版提供自包含指南；现有仓库开发规则仍由 `AGENTS.md` 与 repo skills 承接。

## 风险与回滚

增加的是应用工具读取能力，保持 pet-chat 活动任务、只读约束、调用预算、取消和审计边界。Skill 的正文仍为非可信描述材料；加载不扩大文件、终端或设置权限。外部源开关和设置写入继续需要用户确认。回滚移除 `skills_load` 契约与 guide 默认自动路由，无用户数据迁移或删除。

## 事实维护

指南由现有 product / architecture 与原生存储代码校对，随应用版本维护；不把开发仓库 `docs/` 路径当作安装版运行时依赖。涉及 Skill 策略、操作入口、数据根、备份范围的变更同步更新指南；实际开关和安装状态以应用工具返回值为准。
