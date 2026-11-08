ID: ZP-2026-0131
Kind: feature
Priority: P1
Title: AI 设置页分组卡片化重构
Owner: qzq
Created: 2026-10-19
Updated: 2026-11-02
Scope: console-ai-settings
Source: 维护者评审当前 AI 设置页「既没有用到公用组件，又缺乏层次感，整个看上去灰灰的」，要求参考 OpenBitFun 设置页彻底重构
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/design/control-console-ui-design.md, docs/design/ui-reference-surfaces.md, ZP-2026-0127

# AI 设置页分组卡片化重构

## 当前交接摘要

2026-11-02 维护者侧浏览器复核完成，验收项全部满足，转 `done/`。AI 设置主页维持四个分组卡片：「模型服务」（服务 chip + 管理服务商入口）、「模型池」（搜索 / 筛选 / 行列表 / 风险说明）、「默认模型」（新会话默认模型 + 自动命名 + 图像理解）、折叠「更多设置」（本机凭据存储，展开即填充）。实现已于 `7a0aa8ff` 合入 `dev`，worktree 已移除。复核中同时修正了 4 处仍把「自动命名」写在「更多设置」的过期长期描述。

## 验收证据（2026-10-19）

- `npx vitest run`：349 文件通过 / 4425 用例通过（含新增 3 项：服务 chip 视图模型 ×2、更多设置展开填充 ×1）；唯一失败为 `ops/pi/build-runtime.test.mjs` 的既有 Pi 依赖审查门禁（`@earendil-works/pi-agent-core@1.3.0` 未入审批表），已在 stash 基线上复现，与本任务无关，属 ZP-2026-0129 在途范围。
- `npx tsc && npx vite build` 通过；`npm run docs:check` 通过。`npm run build` 的 `build:pi` 前置步骤被同一既有门禁阻断。
- 浏览器验收（ego-browser + 内置浏览器，隔离 smoke 数据，DPR 2）：
  - `?view=console-smoke&scenario=ai-list / ai-empty / ai-disabled / ai-accounts / ai-zero-service`，1100x760 / 820x620 / 560x420 三档均 `docOverflowX = 0`、`mainOverflowX = 0`；组标题 13px/650 在三档稳定（修复了 `.pet-console-panel h2` 24px 规则的特异性冲突）。
  - 服务 chip 截断 `min(340px, 100%)` 生效（131 / 340 / 160px）；缺密钥 chip 带危险色警示点；同名服务「账号 N」与模型行来源命名一致。
  - `&theme=dark` 深色主题下卡片、chip、状态点、开关均正常。
  - 交互：点击 chip 直达该服务编辑表单（mode=edit、id 正确、焦点入框、Escape 返回 chip）；「管理服务商」打开二级窗口（2 卡片、焦点圈定）；搜索过滤 → 无结果空态 → 清除筛选恢复 13 行；手动展开「更多设置」即时填充凭据存储说明。
  - 截图为本机临时文件（`/tmp/zp131-qa/`），不入 Git；其中 560px 档位截图因 ego 窗口被最小化未产出，该档以 DOM 度量为准。
- 排障备注：工作树内 vite 观察器收不到文件变更（`.worktrees/` 下 chokidar 未触发），QA 期间改动需重启 dev server 生效；与产品代码无关。

## 长期结论回填

- `docs/design/control-console-ui-design.md`：Framework Contract 的 AI 设置段落、lane 表 `ai` 行、「AI 设置的当前流程」、「更多设置」描述已更新为分组卡片结构。
- `docs/design/ui-reference-surfaces.md`：AI 设置参考行的观察点与 0127 段落已补充 ZP-2026-0131。
- 2026-11-02 补充：修正仍把「自动命名」写在「更多设置」的过期描述 —— `docs/design/control-console-ui-design.md`（Framework Contract 与当前流程两处）、`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-provider-configuration.done.md`（入口段与标题优化模型两处）；「默认模型」分组描述同步为含图像理解行（该行由 ZP-2026-0159 增加）。

## 维护者侧复核记录（2026-11-02）

环境：本机 `dev` 工作副本的 dev server `http://127.0.0.1:1420`（实现合入 `7a0aa8ff` 后的代码），ego-browser + `Emulation.setDeviceMetricsOverride`，DPR 2，隔离 smoke fixture；截图仅留本机 `/tmp/zp131-qa/`，不入 Git。

矩阵：`?view=console-smoke&scenario=ai-list | ai-empty | ai-disabled | ai-accounts | ai-zero-service` × `1100×760 / 820×620 / 560×420` × 浅色 + `&theme=dark`，共 30 组：

- 全部 `docOverflowX = 0`、`mainOverflowX = 0`；卡片内扫描无可横向滚动而未裁剪的内容元素。
- 五个场景下四个分组齐备（`ai-empty` 的「模型服务」为空态文案 + 「添加模型」入口）；组标题统一 13px/650。卡片浅色 `rgb(255,255,255)`、深色 `rgb(44,48,45)`，hairline 边界 `rgba(35,38,42,0.09)` / `rgba(235,240,234,0.12)`，圆角 12px。
- `560×420` 下 chip 换行成两行、搜索框独占一行、来源筛选另起一行，无裁切与重叠；页头「添加模型」保持可见，`管理服务商 · N` 与组标题同行未被挤出。

结构与锚点：13 个契约锚点各命中 1 次（`data-ai-model-row` 13、`data-ai-model-action` 65、`data-ai-model-more` 13）；`data-ai-model-empty` 与 `data-ai-model-clear-filters` 只在无结果态出现；`data-ai-settings-summary` 计数 0，未回归。

交互：

- 「更多设置」展开前文案已是真实凭据策略（smoke 下为「浏览器沙箱：本页凭据只保存在当前会话内存中，不会写入本机凭据文件。」），展开后 `open = true` 且文案保持，未出现「正在读取本机存储策略…」占位。代码事实一致：`fillCredentialStorageNotice` 在挂载时读取并缓存，重渲染复用缓存值，不再以 `aiSettingsPage === "advanced"` 为填充条件。
- 搜索 `zzz-no-match` → 空态「没有匹配的模型…」+ 清除筛选 → 恢复 13 行、搜索框清空。
- 服务 chip（`Local endpoint`）→ 编辑表单 `data-ai-settings-form-mode="edit"`、标题「编辑服务商」、焦点落 `serviceName`、字段值与 fixture 一致；Escape 关闭后焦点回到该 chip，列表恢复。
- 「管理服务商」二级窗口 3 行、焦点圈定在窗口内、关闭后回到入口；`ai-accounts` 下「DeepSeek · 个人账号 / 工作账号」在 chip 与窗口行中均可区分。
- 「默认模型」三条共享设置行（新会话默认模型 / 自动命名 / 图像理解）与对应 select 钩子齐备。

覆盖边界：本轮为浏览器复核，未在桌面 Tauri WebView 内重复同页走查；实现期的单元 / 面板测试与构建证据继续有效。

## 收尾记录

2026-11-02 维护者侧复核通过，`git mv` 至 `done/`。

## 目标

把控制台「AI 设置」主页从平铺灰底结构重构为**分组卡片式设置表面**，参考 OpenBitFun 模型设置页的分组组织，按 z-pet 自身功能分散组织：

1. **模型服务**：分组标题 + 数量 + 「管理服务商」入口；卡片内以服务 chip 列表展示已配置服务（名称 / 模型数 / 缺密钥警示点），点击 chip 直接进入该服务编辑表单；空态给出添加模型入口。
2. **模型池**：卡片承接搜索 / 来源筛选工具行、模型行列表和测试风险说明（数据与交互不变）。
3. **默认模型**：卡片内两条共享设置行——「新会话默认模型」与「自动命名」（从「更多设置」中提升出来）。
4. **更多设置**：保持折叠 disclosure，样式与分组标题对齐；展开时即时填充本机凭据存储说明（修复当前只有 page=advanced 才填充、用户手动展开永远停留在「正在读取…」的缺口）。

视觉：白 surface 卡片 + hairline 边界 + `--pet-ui-radius-card`，组标题 13px/650，青绿只用于状态与主操作；继续消费共享 token、`pet-ui-settings-row`、`pet-ui-select-menu`、ghost 按钮等共享层。

## 验收标准

- `npm test`、`npm run build`、`npm run docs:check` 全绿。
- 既有 DOM 锚点契约保持：`data-ai-add-model` / `data-ai-settings-form-open`（页头）、`data-ai-model-overview`、`data-ai-manage-services` + `data-ai-settings-page-open="connections"`、`data-ai-model-search` / `data-ai-model-filter` / `data-ai-model-list` / `data-ai-model-row` / `data-ai-model-action` / `data-ai-model-more` / `data-ai-model-empty` / `data-ai-model-clear-filters`、`data-ai-default-chat-model-select`、`data-ai-title-task-model-select`、`data-ai-more-settings`、`data-ai-credential-storage-notice-text`、各对话框锚点；`data-ai-settings-summary` 等已移除锚点不得回归。
- 浏览器验收 `?view=console-smoke&scenario=ai-list / ai-empty / ai-disabled / ai-accounts / ai-zero-service`，三档窗口 1100x760 / 820x620 / 560x420，浅色 + `&theme=dark`；无横向溢出，分组层级清楚。
- 「更多设置」手动展开后凭据存储文案真实填充。

## 当前事实与入口

- 渲染入口：`src/console/ai-settings.ts`（`renderAiSettingsPanel`）+ `src/console/ai-settings-model-overview.ts`（`renderAiModelOverview`）。
- 页头主操作在 `src/console/app-rendering.ts`（保持不变）。
- 页面样式：`src/styles/console-ai-settings.css`（对话框与表单样式不动）。
- 交互契约汇总：全部基于 `data-*` 委托 + 重渲染快照恢复，CSS 类基本纯视觉。
- 工作树：实现期在 `.worktrees/zp-2026-0131-ai-settings-ui`（分支 `zp-2026-0131-ai-settings-ui`），已由 `7a0aa8ff` 合入 `dev` 并移除该 worktree。

## 非目标、风险与回滚

- 不动添加 / 编辑模型表单对话框、管理服务商二级窗口、概览 / 删除确认对话框的内部结构。
- 不改 AI 设置持久化、测试请求、聊天入口语义。
- 回滚：分支独立，`git worktree remove` 即可。

## 证据与回执

见上方「验收证据」。
