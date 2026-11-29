ID: ZP-2026-0187
Kind: feature
Priority: P2
Title: 交互蓝图默认组与状态组标签导航
Owner: qzq
Created: 2026-11-28
Updated: 2026-11-28
Scope: action-orchestration
Source: claude-desktop-continuation
Parent: ZP-2026-0010
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/design/action-orchestration-workspace/decisions/0032-state-group-tabs-and-default.md

# 交互蓝图默认组与状态组标签导航

## 当前交接摘要

已从 `dev` 分支独立 worktree `codex/blueprint-state-group-tabs` 续做并完成。首次进入默认选择动作节点数最多的状态组，画布顶部展示状态组名与线路数的横向标签栏，保留单组画布投影。三档浏览器视觉验收、全量测试、构建与文档检查均通过。

## 目标与验收标准

- 无可恢复的工作区状态时，默认选择动作节点数最多的状态组，并稳定处理并列。
- 每个状态组始终有可见标签，显示组名和线路数，当前组明确标记。
- 鼠标与键盘均可切换状态组；窄窗口下标签栏可横向浏览，齿轮与频率控件可操作。
- 切换后继续沿用单状态组画布、原有画布布局、预览、试演与状态保存语义。
- 同步交互模型、当前 UI 参考、决策日志与本任务状态。
- 浏览器检查 1100×760、820×620、560×420，记录 URL、DPR、溢出指标和观察结论。
- 通过相关测试、`npm test`、`npm run build`、`npm run docs:check`。

## 当前事实与入口

- 用户在 Claude Desktop 确认同时采用“默认进入动作最多组”和“下拉改标签栏”。决策见 [0032](../../design/action-orchestration-workspace/decisions/0032-state-group-tabs-and-default.md)。
- 实现入口为 `src/playground/pet-playground-action-orchestration-workflow-demo.ts` 与 `src/styles/playground-action-orchestration-workflow.css`。
- 生产控制台浏览器入口为 `http://localhost:1420/?view=console&section=blueprint`；standalone 参考入口见 [当前 UI 参考](../../design/ui-reference-surfaces.md)。

## 计划与进度

- [x] 按最新 `dev` 同步独立 worktree，并检查 Claude 中断留下的改动。
- [x] 默认组选取、Tab 切换、键盘导航、焦点恢复与窄栏滚动。
- [x] 更新 Tab 和默认组选取测试及相关设计事实。
- [x] 完成浏览器三档视觉验收并记录观察。
- [x] 运行完整测试、构建和文档门禁。

## 验收证据

- 真实页面入口 `http://127.0.0.1:1420/?view=console&section=blueprint`，浏览器 DPR 为 1。
- 1100×760 时页面无横向溢出；标签栏显示 5 个状态组及线路数，默认选择动作数最多的「表情」组，预览位于标签栏下方，齿轮固定在右侧。
- 820×620 时页面无横向溢出，标签栏与齿轮保持可见，画布继续独立平移和缩放。
- 560×420 时导航折叠，标签栏仍显示全部 5 组；选中「自由活动」后，频率滑块在标签与齿轮之间可命中，预览位于工具栏下方，页面无横向溢出。
- 键盘验收中，Tab 获焦后按方向键、Home 与 End 可切换状态组，选中态和 roving tabindex 同步。齿轮命令菜单可以打开，Escape 关闭并恢复焦点。
- `npx vitest run src/playground/pet-playground-action-orchestration-workflow-demo.test.ts src/playground/pet-playground-app.test.ts src/console/app.test.ts` 通过，158 项测试通过。
- `npx vitest run src/bootstrap/console-smoke-view.test.ts` 通过，25 项测试通过。
- `npm test` 通过，427 个测试文件通过，6140 项通过，2 项跳过。
- `npm run build` 通过，包含 Pi 运行时资源准备、authoring 组件构建、TypeScript 检查和 Vite 生产构建。
- `npm run docs:check` 与 `git diff --check` 通过。

## 收尾记录

实现与验收已完成。当前变更保留在 `codex/blueprint-state-group-tabs` 独立 worktree，未创建提交或推送。
