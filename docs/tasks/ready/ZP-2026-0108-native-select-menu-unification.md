ID: ZP-2026-0108
Kind: maintenance
Priority: P2
Title: 原生 select 统一接入共享选择菜单基线
Owner: qzq
Created: 2026-10-05
Updated: 2026-10-05
Scope: console / chat UI
Parent: -
Children: -
Depends-On: -
Related: ZP-2026-0097（UI 架构收敛路线图）；commit 5512affc（Wave A 聊天工作权限选择器）

# 原生 select 统一接入共享选择菜单基线

## 目标

消灭用户界面中剩余的 macOS 系统渲染 `<select>` 弹层：所有下拉选择统一为「隐藏原生 select 作语义 / 状态代理 + `pet-ui-select-menu--compact` 自绘触发器与弹层」的既有模式，观感、键盘与关闭行为与已代理选择器一致。

## 背景与当前事实

2026-10-05 维护者指出聊天 composer 的「需审批 / 完全开放」下拉弹层是 macOS 原生样式，与项目风格不一致；当日已把该控件改为自绘菜单（commit 5512affc，含测试与 `docs/design/chat-window-ui-design.md` 同步）。

普查（`rg -n '<select' src --glob '!*.test.ts'`）确认两类存量。

已代理（隐藏原生 select + 自绘菜单，无需处理）：控制台模型选择器（`src/console/ai-settings-model-selector.ts`）、动作模板页状态组筛选、动作编辑器当前动作 / 动作组筛选 / 新建动作组三处、图库筛选、Skill 调用模式（`src/console/assistant-skills-panel.ts`）、蓝图状态组（hidden，由自绘 UI 驱动）。

待接入（仍是原生弹层）：

- AI 设置 6 处：`src/console/ai-settings.ts`（默认聊天模型、标题任务模型）；`src/console/ai-settings-form-dialog.ts`（服务商预设、鉴权策略、请求格式、模型 API 格式）。
- 高级页 1 处：`src/console/app-rendering.ts`（界面主题，浅色 / 深色两项）。
- 动作编辑器 7 处：`src/console/action-editor-trigger-field.ts`（触发目标、触发来源）、`src/console/action-editor-action-card-list.ts` 与 `src/console/action-editor-material-pool.ts`（动作卡模板选择）、`src/console/action-editor-custom-group-form.ts`（基准槽位、播放、节奏）。
- 蓝图工具栏约 4 组：`src/playground/pet-playground-action-orchestration-workflow-demo.ts`（动作模板、触发方式、绑定目标等行内选择器；真实蓝图页复用该 renderer，属用户可见表面）。

既有基础设施：`src/console/select-menu.ts`（`renderSelectMenu` / `createSelectMenuController` / `syncSelectMenuFromSelect`）与 `pet-ui-select-menu--compact` 样式基线（`src/styles/ui-primitives.css`，已列入 ui-governance shared primitive 清单）；聊天侧的上弹布局与关闭接线可参考 commit 5512affc。

## 计划分步交付

按用户可见频率 × 观感冲突程度排序，每波独立提交（或独立 PR），可单独回滚：

- Wave A（已完成，2026-10-05）：聊天 composer 工作权限选择器，commit 5512affc。
- Wave B：AI 设置 6 处 + 高级页主题 1 处。AI 设置是维护者认可的风格基准面，且均为单实例表单控件，绑定最简单。
- Wave C：蓝图工具栏行内选择器。先确认一行动作内多个紧凑选择器的视觉密度，再接入。
- Wave D：动作编辑器 7 处。卡片内多实例，外点关闭 / 滚动收起 / 互斥关闭的协调最复杂，放最后。

每波验收：

- 目标页面不再出现原生 select 弹层；键盘（方向键 / Home / End / Enter / Space / Escape / Tab）、点击外部与滚动收起行为与既有代理一致。
- 对应 vitest 用例随波次更新；`npm test`、`npm run build`、`npm run docs:check` 通过。
- 真实页面三档窗口（1100×760 / 820×620 / 560×420）视觉验收，记录入口、视口、DPR 与观察结论；本机截图不入 Git。
- 涉及长期 UI 约束变化时同步对应 design 文档。

## 非目标、风险与回滚

- 不把控件一律改成下拉：个别选择器可按语义评估其他 primitive（如 segmented control），需在对应波次内说明理由。
- 不改 `select-menu.ts` 与 `pet-ui-select-menu` 基线本身；确有需要（如上弹方向、超长列表）单独立项评估。
- 主要风险在各面板的绑定接线差异（外点关闭、互斥关闭、滚动收起），逐面板接入并回归；任何一波可独立回滚，不影响已完成波次。
- 移动端浏览器非产品目标；窄窗口 fallback 只保证桌面缩放可读。

## 证据与回执

- Wave A（2026-10-05）：commit 5512affc；`npm test` 3774 通过；`npm run build`、`npm run docs:check` 通过；浏览器 `?view=chat&assistantFixture=approval`（DPR 2，1100×760 / 820×620 / 560×420）验证开合、勾选标记、完全开放警示色、键盘导航与外点收起，弹层无溢出裁切。
