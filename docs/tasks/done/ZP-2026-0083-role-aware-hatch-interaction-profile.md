ID: ZP-2026-0083
Kind: feature
Priority: P1
Title: Role-Aware Hatch Interaction Profile
Owner: qzq
Created: 2026-09-27
Updated: 2026-09-28
Scope: assistant / hatch / zpet / interaction
Source: 2026-09-27 hatch-pet skill migration review
Parent: -
Children: -
Depends-On: ZP-2026-0001, ZP-2026-0081
Related: ../../architecture/assets/zpet-hatch-authoring-pipeline.done.md, ../../product/桌宠助理产品说明.md

# Role-Aware Hatch Interaction Profile

## 当前交接摘要

进度（2026-09-28 收尾）：schema、三层工具边界、映射实现、宿主卡、结果投影、回归样例与文档回填均已完成。待最终验收核对后归档：

- 子模块 `4f1938b`（已推送）：有界 profile 校验、`pet.interaction` 持久化、QA applied/unapplied 报告、`.zpet` v2 包输出（actionGroups v2 + actionRoutes + 来源块）、高冷男性 / 非人形回归样例，61 pytest 通过。
- 主仓库：三层 `interactionProfile` 契约与校验、快照 `interaction` 投影、inspect/preview `interactionOrigin`/`interactionRoutes`、生成与安装确认卡展示、manifest `interactionProfile` sanitize、fixture 与 hatch v2 manifest 全链路测试、SKILL.md 改写；修复 hatch 包空 `metadata.version` 既有缺陷。
- 文档：architecture（interaction profile 章节、v2 Package Builder、验证证据）、产品说明、records 2026-09-28 已回填。
- 验证：子模块 61 pytest；`cargo test --lib` 408；`npm test` / `build` / `docs:check` / `check:submodules` 通过。阶段提交 `e7331fc5`。
- 已知边界（如实记录）：profile 只决定包内路由与绑定来源，不改变 slot 集合与生成 prompt；GUI 实机验收（真实模型调用、真实窗口确认卡交互）未在本任务执行，自动化验收 = 单元 / 集成测试 + manifest 全链路 fixture。

## 目标

把角色化互动决定从对话中的审阅约束推进为 `.zpet` authoring 的结构化输入，使桌宠不会因为固定公式而把上半身 / 下半身点击自动映射成摸头、害羞或暧昧反应。角色气质、关系边界、点击路由、空闲行为和 AI 情绪应由用户参与决定，并能在生成前后被检查。

## 当前事实（历史基线，2026-09-27）

随应用发布的 `hatch-pet` Skill 已要求在生成前确认角色气质和互动边界，并在预览阶段检查语义冲突。当前 `pet.hatch.start` 只接收 `petName`、`description`、`style`、`referencePath`，无法传递结构化 interaction profile、click route 或 slot override；因此当前 Skill 只能如实把计划用于需求澄清和审阅，不能声称已经改变运行时绑定。

## 计划范围

1. 为 hatch app tool 与 native hatch request 增加有界的 interaction profile schema，至少覆盖关系 / 边界、上半身点击、下半身点击、空闲行为、AI 情绪许可和禁用项。
2. 把 profile 映射到 authoring 的 slot / trigger bindings，并明确 v1 / v2 `.zpet` 包格式兼容策略；缺失或不支持的映射必须在 QA 中成为可见风险。
3. 让生成前 host card 展示 profile 摘要，生成后 package inspect / preview 展示实际采用的绑定与未覆盖项。
4. 为高冷、潇洒、男性及非人形角色补充回归样例，证明默认行为不由性别、身体区域或“可爱”标签单独决定。
5. 继续保持 renderer 不读取 hatch run directory，所有状态通过 typed tools 和低敏 snapshot 返回。

## 验收标准

- [x] `pet.hatch.start` 可接收并校验有界 interaction profile；未知字段、过长文本和互相冲突的路由会被拒绝或标为需审阅。
  证据：`ops/pi/app-tools.test.mjs`（未知字段 / 超长 / 未知枚举 / 重复 / 路由-禁用冲突 / 空对象全部拒绝）、`app_tools/tests.rs` `parses_and_validates_hatch_interaction_profiles`、`hatch_tasks/tests.rs` `hatch_task_create_rejects_invalid_interaction_profiles`、子模块 `test_prepare_run_rejects_invalid_interaction_profiles`。
- [x] 生成与打包结果能证明 profile 中允许 / 禁用的路由已经应用，或明确报告无法应用的项；不能只依据 prompt 文本宣称成功。
  证据：子模块 `test_qa_run_writes_interaction_application_report`（applied/unapplied + 逐路由 source）、`test_package_run_applies_role_aware_routes_for_high_cold_male_character`（actionRoutes 断言）、status/inspect/preview 的 `interaction` / `interactionOrigin` / `interactionRoutes` 投影。
- [x] package preview 在安装前显示角色互动摘要、绑定来源和风险；用户可在安装确认前停止。
  证据：`assistant-app-tools.test.ts` hatch v2 全链路测试（inspect/preview 路由 + `interaction-forbidden-states-unbound` 风险码）、`pet-chat-assistant-controller.test.ts` 安装卡展示实际路由与来源；取消按钮沿用既有宿主卡 decline 流。
- [x] 高冷男性角色样例不会因下半身点击自动生成害羞、因上半身点击自动生成摸头，除非用户明确选择这些行为。
  证据：子模块 `test_package_run_applies_role_aware_routes_for_high_cold_male_character`（head → rest-looking、无 body 路由、无 ai.expression.shy 路由）与 `test_package_run_supports_non_humanoid_profile_without_click_reactions`。
- [x] `npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 和必要的 hatch / package 测试通过。
  证据：2026-09-28 实跑——`npm test` 3127 通过、`cargo test --lib` 408 通过、子模块 61 pytest 通过、`npm run build` / `docs:check` / `check:submodules` / `git diff --check` 通过。

## 非目标与边界

- 本任务不恢复 App 内桌宠实验室，不新增 sidecar / MCP 服务，也不让前端直接引用 `tools/z-pet-tool`。
- 本任务不把个人 `/Users/qzq/.agents/skills/zpet-character-production` 复制进仓库；个人 Skill 继续作为外部高级 authoring 流程，仓库内 `hatch-pet` 保持随应用发布的受限入口。
- 在结构化 profile 契约完成前，`hatch-pet` 必须继续报告当前能力缺口，不得把描述 / 风格字段当成已持久化的 runtime binding。

## 交付顺序

先固定 schema 与工具边界，再实现 profile 到 package slot / binding 的映射，最后补充预览、QA 和角色样例验收。每个阶段都要回填架构事实，并在确认 profile 未被应用时保留可追溯的失败或风险信息。

## 收尾记录

- 交付提交：主仓库 `e7331fc5`（三层契约 + v2 包映射 + 子模块指针 `4f1938b`）、`0fcdfcc2`（fixture 全链路测试 + 文档回填）；子模块 `tools/z-pet-tool` `4f1938b` 已推送 master。
- 顺带修复：hatch 包 `metadata.version` 为空串时被应用工具结果校验器拒绝的既有缺陷（执行器现规范为 null）。
- 验证缺口（如实记录）：GUI 实机验收（真实窗口确认卡交互、真实模型经 profile 生成 `.zpet`）未在本任务执行；自动化验收 = 单元 / 集成测试 + hatch v2 manifest 全链路 fixture。后续日常使用中如遇 profile 未按预期写入包路由，优先核对 `qa/interaction-profile.json` 与安装预览 `interactionRoutes`。
