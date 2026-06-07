# Large Source File Parallel Decomposition Roadmap

> 类型：development task plan
> 创建日期：2026-06-03
> 状态：deferred（Track A / Track B / Track C / Track D 均已完成当前 scope；本文保留并行拆分范式）
> 关联 issue：`docs/issue/closed/2026-06-02-large-source-file-decomposition.md`
> 触发背景：第一梯队大文件已经明显超过仓库常态，且分别位于 AI native、聊天数据库、聊天 UI 与 CSS 契约测试四个相对独立区域；适合用多个 worktree / Agent 并行做保守拆分

## 背景

`docs/issue/closed/2026-06-02-large-source-file-decomposition.md` 曾确认第一梯队文件：

- `src-tauri/src/commands/ai.rs`：约 5747 行
- `src-tauri/src/commands/chat_database.rs`：约 3882 行
- `src/chat/pet-chat-app.ts`：约 3274 行
- `src/styles.test.ts`：约 3094 行

2026-06-03 复核后，Track A 与 Track D 已经完成过两波保守拆分：

- `src-tauri/src/commands/ai.rs` 已收窄为 Tauri command facade，主要实现移入 `src-tauri/src/commands/ai/` 子模块。
- `src/styles.test.ts` 已收窄为入口顺序契约，样式契约按域拆到 `src/styles-*.test.ts`。

剩余较大的入口曾主要是 `src-tauri/src/commands/chat_database.rs` 与 `src/chat/pet-chat-app.ts`。2026-06-06 这两条恢复为独立 development 文档，均已于 2026-06-07 完成并移入 `docs/development/done/chat-database-command-decomposition-roadmap.md` 与 `docs/development/done/2026-06-06-pet-chat-app-decomposition-roadmap.md`。本文继续保留历史并行 worktree / Agent 协作范式，不再作为这两条的当前实施计划。

本路线只规划“无行为变化的结构拆分”，不把任何产品行为、UI 文案、provider 能力、数据库 schema 或 CSS 规范改动混入拆分提交。

## 目标

- 保留大文件拆分的并行 worktree / branch 协作范式，供后续恢复 Track B / Track C 时复用。
- 恢复的拆分线应把目标入口文件拆成更清晰的模块边界。
- 保持外部行为不变，优先通过现有测试证明拆分是纯结构变化。
- 降低后续 AI provider、聊天 UI、聊天持久化和 CSS contract 的局部修改成本。
- 为后续同类大文件治理保留一套可复用的 Agent 并行协作范式。

当前恢复状态：

- Track B 已完成，历史记录见 `docs/development/done/chat-database-command-decomposition-roadmap.md`。
- Track C 已完成，历史记录见 `docs/development/done/2026-06-06-pet-chat-app-decomposition-roadmap.md`。
- 若 AI native 或样式契约再次明显膨胀，再按同样规则开新的局部拆分，而不是把本文重新整体标 active。

## 非目标

- 不修复新 bug。
- 不新增用户可见功能。
- 不修改 AI provider 行为、credential 策略、聊天数据库 schema、聊天 UI 交互或 CSS contract 语义。
- 不一次性建立全新的通用架构层。
- 不让多个 Agent 在同一个 branch 或同一个 worktree 中同时工作。
- 不把拆分结果强行合并成一个大提交。

## 并行工作树约定

历史上可从主工作区当前主线 `HEAD` 派生 4 个 worktree：

```text
git worktree add .worktrees/split-ai-native-command -b codex/split-ai-native-command
git worktree add .worktrees/split-chat-database-command -b codex/split-chat-database-command
git worktree add .worktrees/split-pet-chat-app -b codex/split-pet-chat-app
git worktree add .worktrees/split-styles-contract-tests -b codex/split-styles-contract-tests
```

当前 Track A / Track D 已完成；Track B / Track C 的具体恢复计划已进入独立 active 文档。本文中的 worktree 命名仍可作为历史参考。

注意事项：

- `.worktrees/` 是仓库约定的本地 worktree 容器。
- 新 worktree 默认从当前 `HEAD` 派生，不会携带主工作区未提交改动。
- 如果主工作区有未提交文档或源码改动，先决定是否提交、暂存或保持主线外；不要让 Agent 靠手工复制脏改动开工。
- 每条线独立提交、独立 review、独立合并。
- 如果需要推送，按当前分支推送，不另开额外远端分支命名策略。

## 共享协作规则

每个 Agent 开工前必须读取：

- `docs/README.md`
- `docs/development/deferred/large-source-file-parallel-decomposition.md`
- `docs/issue/closed/2026-06-02-large-source-file-decomposition.md`
- 该条线对应的 architecture / product / design 文档

所有拆分线必须遵守：

- 只做结构拆分，不改行为。
- 优先移动已有函数、类型、helper 和测试块；新增逻辑必须有明确必要性。
- 拆出的模块名称要表达职责边界，不能只按原文件行号或函数顺序命名。
- 保持 public API 或 Tauri command 表面尽量稳定。
- 不修改与本线无关的大文件，即使看到可改点也先记录。
- 发现真实行为 bug 时，先记录到 issue 或在当前 PR 中作为非目标说明，不顺手修。
- 拆分后更新 import/export，但避免引入循环依赖。
- 每条线完成后记录实际拆出的模块、验证命令和剩余风险。

## Track A：AI native command 拆分

状态：done。

建议分支：`codex/split-ai-native-command`

目标文件：

- `src-tauri/src/commands/ai.rs`

完成记录：

- 入口文件已从约 5747 行收窄到约 117 行。
- 已新增 `src-tauri/src/commands/ai/` 子模块，承接 chat、connection tests、credentials、discovery、messages、pet actions、provider routing、provider-specific builders / parsers、shared types 与 tests。
- `ai_complete_text_chat`、`ai_test_connection`、`ai_discover_models` 与凭据命令的 Tauri command 表面保持稳定。
- 后续 provider / credential / tool parser 改动应优先进入对应子模块，不应重新堆回 `ai.rs`。

优先拆分方向：

- credential / local credential file / keychain helper
- provider request / response schema
- provider-specific native HTTP request builder
- connection test
- chat request / response parser
- pet action tool parsing
- URL normalization 与 diagnostic redaction helper

边界要求：

- 不改变 Tauri command 名称、参数或返回结构。
- 不改变 credential 存储位置、keychain service、local fallback 和权限处理。
- 不改变 provider endpoint 拼接、错误映射、tool fallback 或图片 attachment 限制。
- 如果拆到 `src-tauri/src/commands/ai/` 子模块，需要确认 Rust module 路径和 `tauri::generate_handler!` 调用仍然稳定。

建议验证：

```text
npm test
npm run build
cd src-tauri && cargo check
```

如果改动触及 native provider request builder，优先补跑相关 Rust tests；没有对应测试时，在完成记录中说明缺口。

## Track B：chat database command 拆分

状态：已完成，历史记录已移入 done。

完成记录：`docs/development/done/chat-database-command-decomposition-roadmap.md`。

建议分支：`codex/split-chat-database-command`

目标文件：

- `src-tauri/src/commands/chat_database.rs`

优先拆分方向：

- schema / migrations / database initialization
- session repository
- message repository
- action event repository
- attachment metadata 与 attachment file storage helper
- sanitizer / row mapper / pagination helper

边界要求：

- 不改变 SQLite schema version 或 migration 内容。
- 不改变 Tauri command 名称、参数或返回结构。
- 不改变 attachment storage ref 格式、路径安全校验或 data URL 限制。
- 不改变 search、active session、message metadata 和 diagnostics 的语义。

建议验证：

```text
npm test
npm run build
cd src-tauri && cargo check
```

如果拆分触碰数据库 migration 或 attachment path helper，应额外跑聊天数据库相关定向测试。

## Track C：pet chat app 拆分

状态：已完成当前 scope。

完成记录：`docs/development/done/2026-06-06-pet-chat-app-decomposition-roadmap.md`。

建议分支：`codex/split-pet-chat-app`

目标文件：

- `src/chat/pet-chat-app.ts`

优先拆分方向：

- message / session / dialog rendering helpers
- session title、preview、search text 和 hydration helper
- conversation persistence queue / state controller
- image attachment draft rendering 与保存流程
- runtime status / route model display helper
- companion stage mount 与 handoff listen lifecycle

边界要求：

- 不改变聊天窗口 DOM contract、CSS class、data attribute 或可见文案。
- 不改变 responder streaming、presence feedback、trace、title generation、session search 和 attachment 保存行为。
- 不改变 `mountPetChatApp` 的 public options 表面。
- 拆出的渲染 helper 若被测试直接使用，应明确 export；否则保持 module-private。

建议验证：

```text
npx vitest run src/chat/pet-chat-app.test.ts
npm test
npm run build
```

如果与 `styles.test.ts` 拆分线并行，避免改 chat class / selector；必须改时先同步 Track D。

## Track D：CSS contract tests 拆分

状态：done。

建议分支：`codex/split-styles-contract-tests`

目标文件：

- `src/styles.test.ts`

完成记录：

- 入口文件已从约 3094 行收窄到约 33 行。
- 样式契约已按域拆为 `src/styles-action-editor.test.ts`、`src/styles-chat.test.ts`、`src/styles-console.test.ts`、`src/styles-design-drafts.test.ts`、`src/styles-gallery.test.ts`、`src/styles-pet-surface.test.ts`、`src/styles-playground.test.ts`、`src/styles-runtime-motion.test.ts` 与 `src/styles-shared-ui.test.ts`。
- `src/styles.test.ts` 保留 stylesheet entrypoint / import order 契约。
- 后续 UI / CSS 规范调整应更新对应 domain test，不应重新把跨域断言集中回单一入口文件。

优先拆分方向：

- CSS rule parsing test helper
- stylesheet entrypoint / import order test
- runtime motion / once action preset contract
- console CSS contract
- chat CSS contract
- playground CSS contract
- UI primitive CSS contract

边界要求：

- 不改变 CSS 文件内容。
- 不改变已有 selector / declaration contract 的断言语义。
- 如果新增共享 helper，放在测试 helper 文件中，避免生产代码 import 测试 helper。
- 拆分后的测试文件继续遵守现有 Vitest 环境约定。

建议验证：

```text
npx vitest run src/styles*.test.ts
npm test
npm run build
```

如果拆出的测试文件命名不匹配 `src/*.test.ts` 现有习惯，应确认 Vitest 会扫描到。

## 合并顺序建议

推荐合并顺序：

1. Track D：CSS contract tests 拆分。纯测试结构变化，冲突面最小。
2. Track B：chat database command 拆分。Rust 数据库边界独立，但可能影响 native module layout。
3. Track A：AI native command 拆分。最大文件，容易影响 Tauri command module layout。
4. Track C：pet chat app 拆分。前端聊天 UI 最容易和近期功能改动发生耦合，放后合并更便于 rebasing。

如果 Track C 完全不改 DOM contract，可以提前合并；如果 Track A / B 都修改 `src-tauri/src/commands/mod.rs` 或 module 目录结构，后合并者需要 rebase 并重新跑验证。

## 冲突热点

- `src-tauri/src/commands/mod.rs`：Track A 和 Track B 都可能需要新增 Rust 子模块。
- `src/chat/pet-chat-app.ts` 与 `src/styles.test.ts`：Track C 若调整 class / data attribute，会影响 Track D 的 CSS contract tests。
- `docs/issue/closed/2026-06-02-large-source-file-decomposition.md` 与本文：多条线都可能想回填进度，应由最终合并者统一更新，避免 4 条线反复冲突。
- `package.json` / Vitest 配置：原则上不应修改；如确需调整测试扫描方式，Track D 先单独说明。

## 完成记录模板

每条线完成时，在对应 PR / 提交说明中记录：

```text
Track:
Branch:
拆分前目标文件行数:
拆分后入口文件行数:
新增模块:
行为变化: 无
验证:
剩余风险:
```

如果拆分完成后长期架构边界发生实质变化，再回填对应 `docs/architecture/` 文档。单纯文件拆分、模块移动和 helper 分离不需要更新长期架构文档。

## 总体验收标准

- [x] Track A 与 Track D 已完成拆分，且没有要求共享未提交改动。
- [ ] Track B 与 Track C 暂缓，恢复时仍需在独立 worktree 中完成。
- [x] 已完成拆分线保持行为不变，并通过对应验证。
- [ ] 剩余第一梯队入口文件行数显著下降，职责说明更集中。
- [ ] 新模块边界能对应已有 architecture / product / design 事实来源。
- [ ] 恢复并完成 Track B / Track C 后，`npm test` 与 `npm run build` 通过。
- [ ] Rust native 拆分线恢复后，`cd src-tauri && cargo check` 通过。
- [ ] 全部剩余拆分完成后，本文移入 `docs/development/done/`，并在 issue 中更新拆分结果或关闭条件。
