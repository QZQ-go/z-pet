ID: ZP-2026-0108
Kind: maintenance
Priority: P2
Title: 原生 select 统一接入共享选择菜单基线
Owner: qzq
Created: 2026-10-05
Updated: 2026-10-21
Scope: console / chat UI；本轮仅 AI 连接表单选择器与必要共享行为
Parent: -
Children: -
Depends-On: -
Related: ZP-2026-0097（UI 架构收敛路线图）；ZP-2026-0100（蓝图 Inspector 模板与触发语义）；commit 5512affc（Wave A 聊天工作权限选择器）

# 原生 select 统一接入共享选择菜单基线

## 当前交接摘要（2026-10-21）

- Wave A 已完成：聊天 composer 工作权限选择器，commit 5512affc。
- Wave B1 实现与视觉验证已完成：AI 连接表单的服务商预设、认证方式、请求格式三类选择器已接入共享紧凑菜单；共享 controller 的键盘、空值、关闭、焦点与清理行为已补齐。定向 194 个用例、构建及浅深两主题三档视觉通过；全量测试仍有一项既有 Pi worker 等待超时，未视为完整门禁通过。
- 2026-10-19：动作模板页“使用场景”选择器随查看器标题行重构接入共享紧凑菜单（隐藏原生 select 代理 + 动态重挂），不再出现原生弹层；位置与结构规范同步至 `docs/design/control-console-ui-design.md` 动作模板展览页一节。
- Wave B2、高级页主题与 Wave C 蓝图 Inspector 已实现并提交（B2 + 主题见 commit 7e563441，Wave C 见下方证据）；Wave D 动作编辑子流程仍留待后续。
- 当前任务保持 `doing/`，剩余范围为 Wave D 与跨波次的整体收口。
- 2026-10-21：控件底色统一治理已立项为 ZP-2026-0133（ready/）；其 Slice 1 会把 select-menu trigger 静态底色统一为白色 token 并调整 hover 反馈，Slice 3 依赖本任务 B2 / C / D 剩余迁移收口。后续 Wave 实施时需同时满足 0133 的白底与 hover 约束。
- 2026-10-21：Wave B2 实现完成——共享 `renderSelectMenu` 支持选项 `group` 分组渲染（`.pet-ui-select-menu__group-label` 不可选择、不参与键盘序列，空组不输出）；「新会话默认模型 / 自动命名」两条设置行与连接表单的每模型兼容模式、视觉 / 工具调用能力字段迁入共享紧凑菜单，隐藏原生 select 代理保留 optgroup、空值首项、禁用与 change / 保存链路。定向 15 个测试文件 454 个用例、styles 契约与 `tsc` 通过；三档视觉验收与完整仓库测试门禁待主会话收口。
- 2026-10-21（续接）：B2 与高级页主题已随 commit 7e563441 提交；Wave C 实现、定向测试、浅深两主题三档视觉验收与全量 `npm test` 均完成（详见下方证据）。Wave D 未开始，任务保持 `doing/`。

## 目标

按独立切片统一用户可操作的选择器，减少 macOS 系统渲染 `<select>` 弹层与项目菜单的观感差异。默认复用「隐藏原生 select 作状态代理 + `pet-ui-select-menu--compact` 自绘触发器与弹层」；迁移保留原字段的值、禁用状态、选项分组、保存与草稿语义，键盘、关闭和焦点行为必须完整。

本轮只交付 Wave B1 与接入所需的最小共享 controller 行为补齐，不以全量迁移作为本轮门禁。

## 背景与当前事实

2026-10-05 维护者指出聊天 composer 的「需审批 / 完全开放」下拉弹层是 macOS 原生样式，与项目风格不一致；当日已把该控件改为自绘菜单（commit 5512affc，含测试与 `docs/design/chat-window-ui-design.md` 同步）。

普查（`rg -n '<select' src --glob '!*.test.ts'`）确认两类存量。

已代理（隐藏原生 select + 自绘菜单，无需处理）：控制台模型选择器（`src/console/ai-settings-model-selector.ts`）、动作模板页状态组筛选、动作编辑器当前动作 / 动作组筛选 / 新建动作组三处、图库筛选、Skill 调用模式（`src/console/assistant-skills-panel.ts`）、蓝图状态组（hidden，由自绘 UI 驱动）。

本轮开工前的待接入清单（源码位置不等于同时可见的菜单实例数）：

- AI 连接表单 B1：`src/console/ai-settings-form-dialog.ts` 的服务商预设、认证方式、请求格式三类字段，均在当前连接表单内操作。
- AI 模型设置 B2：`src/console/ai-settings.ts` 的默认聊天模型、自动命名模型，以及 `src/console/ai-settings-form-dialog.ts` 的每模型兼容模式；保留模型候选分组、关闭 / 清空语义和动态模型行。
- 高级页主题：`src/console/app-rendering.ts` 的界面主题（浅色 / 深色），作为独立后续切片，按二值设置语义评估紧凑菜单或 segmented control。
- 蓝图 Inspector：`src/playground/pet-playground-action-orchestration-workflow-demo.ts` 的动作模板、已有触发 / 添加触发、未绑定触发的目标动作组。控件按选中对象出现，触发选择器由当前绑定动态生成；顶部状态组已经自绘代理，disabled 模板展示不会打开原生弹层。
- 动作编辑子流程：`src/console/action-editor-trigger-field.ts` 的触发目标 / 来源，以及 `action-editor-action-card-list.ts`、`action-editor-material-pool.ts` 的重复模板 renderer；正式高级工作区呈现当前选中的单动作，旧列表保留兼容分支。`action-editor-custom-group-form.ts` 的基准槽位、播放方式、节奏位于默认隐藏的创建 / 复制模板表单，属于低频 authoring 控件。

既有基础设施：`src/console/select-menu.ts`（`renderSelectMenu` / `createSelectMenuController` / `syncSelectMenuFromSelect`）与 `pet-ui-select-menu--compact` 样式基线（`src/styles/ui-primitives.css`，已列入 ui-governance shared primitive 清单）；聊天侧的上弹布局与关闭接线可参考 commit 5512affc。

Wave B1 当前实现（2026-10-05）：

- `src/console/ai-settings-form-dialog.ts` 为服务商预设、认证方式和连接级兼容模式（请求格式）保留隐藏 native select 代理；可见触发器接入原 label、帮助文本、当前值和 disabled 状态。
- `src/console/select-menu.ts` 支持完整键盘、空字符串值和 disabled 同步；重复选择当前值只关闭菜单，不重复派发业务 change。选择前关闭并恢复入口焦点，长列表键盘焦点只滚动选项列表；外点 / 外部滚动关闭可按消费者启用并随卸载清理，列表自身滚动保持打开。
- `src/console/ai-settings-panel.ts` 保留同一连接表单的临时 Key、高级 disclosure 展开、body 滚动与重绘后触发器焦点；切换服务商继续清理旧 Key。菜单按二级窗口 body 中的可用空间决定向上展开和最大高度，布局覆盖位于 `src/styles/console-ai-settings.css`。
- 隐藏代理由本轮字段的相对定位容器承载，避免绝对定位代理坐标扩大 form overflow、导致初始页头被滚走；不改变共享视觉尺寸。

## 计划分步交付

按真实可见频率、语义兼容成本和观感差异拆分；各切片独立验证、提交（或 PR），可单独回滚：

- Wave A（已完成，2026-10-05）：聊天 composer 工作权限选择器，commit 5512affc。
- Wave B1（本轮实现与视觉完成，完整测试门禁未闭合）：AI 连接表单的服务商预设、认证方式、请求格式。保留切换服务商后的默认字段联动、未保存 API Key、表单重绘与焦点恢复；最小补齐共享 controller 的方向键 / Home / End / Enter / Space / Escape / Tab、空值选择、外点 / 滚动关闭及卸载清理。
- Wave B2（2026-10-21 实现与定向测试完成，视觉验收与全量门禁待收口）：默认聊天模型、自动命名模型、每模型兼容模式（含编辑模型的视觉 / 工具调用能力）。迁移保留了分组选项、禁用 / 空值、模型管理行的多实例与动态重绘，未把它们视为 B1 的单实例延伸。
- 高级页主题（独立后续）：浅色 / 深色控件按二值设置语义单独评估，不改变本轮主题选择与保存行为。
- Wave C（2026-10-21 实现、定向测试与浏览器验收完成，待本任务整体收口）：蓝图 Inspector 可编辑选择器。保留 ZP-2026-0100 已确认的模板候选 optgroup 与触发分组，以及空值对应的默认待机、解除触发、无触发；接线覆盖动态触发实例、Inspector 滚动、选中对象切换重绘后的清理与焦点恢复。不是顶部工具栏改造。
- Wave D（后续）：先核对真实单动作编辑与素材池 Inspector 的重复 renderer，再处理低频创建 / 复制模板表单。兼容多卡分支是否继续迁移按实际消费者决定，不以“7 个源码位置”推断七个同时可见菜单。

每波验收：

- 本切片的可编辑目标字段不再出现原生 select 弹层；键盘（方向键 / Home / End / Enter / Space / Escape / Tab）、点击外部、滚动收起、互斥与焦点恢复正确。
- 原字段的值、禁用、空值、分组、change / 保存与未保存草稿语义保持正确；动态重绘和卸载不留下旧菜单监听或焦点。
- 对应 vitest 用例随波次更新；`npm test`、`npm run build`、`npm run docs:check` 通过。
- 真实页面三档窗口（1100×760 / 820×620 / 560×420）视觉验收，记录入口、视口、DPR 与观察结论；本机截图不入 Git。
- 涉及长期 UI 约束变化时同步对应 design 文档。

## 非目标、风险与回滚

- 不把控件一律改成下拉：个别选择器可按语义评估其他 primitive（如 segmented control），需在对应波次内说明理由。
- 允许为本轮接入补齐 `select-menu.ts` 的最小行为兼容；不扩成全量选择器框架改造，不改变 `pet-ui-select-menu` 的视觉基线。分组渲染、弹层定位等后续需求按对应切片的真实语义评估。
- 共享 controller 改动会影响既有消费者，需要回归至少一个真实消费者；各面板另外核对 change / 保存、外点关闭、互斥关闭、滚动收起、草稿与重绘生命周期。
- 蓝图与动作编辑器的模板候选 / 触发语义刚在 ZP-2026-0100 收敛，后续菜单迁移不得把分组、空值或合法跨动作组候选扁平化或丢失。
- 任何一波可独立回滚；本轮 B1 不以 B2 / C / D 或主题的后续迁移作为验收门禁。
- 移动端浏览器非产品目标；窄窗口 fallback 只保证桌面缩放可读。

## 证据与回执

- Wave A（2026-10-05）：commit 5512affc；`npm test` 3774 通过；`npm run build`、`npm run docs:check` 通过；浏览器 `?view=chat&assistantFixture=approval`（DPR 2，1100×760 / 820×620 / 560×420）验证开合、勾选标记、完全开放警示色、键盘导航与外点收起，弹层无溢出裁切。

### Wave B1（2026-10-05）

- 实现、定向与构建：最终相关 5 个文件共 194 个用例通过（shared select menu 19、AI 表单集成 9、AI 既有消费者 96、AST 45、styles 25）；`npm run build`、`npm run docs:check`、`git diff --check` 通过，任务索引已生成。共享行为与旧消费者的定向回归包含在上述范围内。
- 真实入口：Codex IAB 打开 `http://127.0.0.1:1420/?view=console-smoke&scenario=ai-edit&theme=light`，另一主题使用 `theme=dark`；fixture 为已配置 OpenAI 连接的编辑表单，通过服务商菜单 End → ArrowUp → Enter 切换到 `custom-openai-compatible` 后检查认证方式与连接级兼容模式。场景使用内存隔离数据，未访问 provider、未保存用户配置。
- 视觉矩阵：DPR 1，浅色 / 深色 × `1100×760 / 820×620 / 560×420` × 服务商 / 认证方式 / 连接级兼容模式，共 18 个状态逐一截图并读取 DOM 度量。全部 `document` 宽度等于 viewport 宽度，菜单位于 dialog body 边界内，页头可见且 `form.scrollTop = 0`；菜单高度 64–220px，其中 2 个状态向上展开。
- 交互观察：长服务商列表的 End / ArrowUp / Enter 目标保持可见，Escape 先关闭菜单，Tab 从认证菜单实际推进到 API Key 输入。修复代理坐标造成的 form overflow 后，`820×620` 实测 form 的 `scrollHeight` / `clientHeight` 均为 570px，`scrollTop = 0`。
- 浏览器证据范围：Ego 通道截图曾超时，最终 18 状态矩阵由 IAB 完成。截图和报告仅在本机 `/tmp` 临时保存，不入 Git、不作为可长期访问的原始来源；可通过上述入口、fixture、尺寸和交互复现。
- 完整测试门禁未通过：`npm test -- --maxWorkers=4` 为 310 个文件通过、1 个失败；3802 个用例通过、1 个失败、1 个跳过。唯一失败位于 `ops/pi/worker-runtime.test.mjs:185` 的既有 1s `waitFor`，在全量负载下超时；单文件以 `--maxWorkers=1` 重跑 13/13 通过。该测试及 fixture 本轮无 diff，等待逻辑来自 2026-09-14；本轮未修改 Pi。单文件重跑不等于全量门禁通过，B1 实现与视觉完成，但本任务仍保持 `doing/`。

### Wave B2 与高级页主题（2026-10-21）

- 实现与测试随 commit 7e563441 提交（共享 `group` 分组渲染、默认模型 / 自动命名 / 每模型兼容模式与能力字段、高级页主题）。该 commit 未附视觉证据，本次续接对其真实表面补做浏览器验收：
- 高级页主题（`?view=console-smoke&section=advanced&theme=light`）：菜单两项（浅色 / 深色）与原生代理一致，`1100x760 / 820x620 / 560x420` 三档 `document` 宽度等于视口宽度、菜单未越界面边界、无裁切；选中「深色」后代理值更新为 `dark`、trigger 文本同步、焦点回到 trigger 并触发共享 change 链路（console-smoke 场景只承接内存偏好，真实主题应用以 ZP-2026-0133 的原生验收为准）。
- AI 设置默认模型分组（`?view=console-smoke&scenario=ai-list&theme=light`）：两条菜单（新会话默认模型 / 自动命名）分组标题行与原生 optgroup 一一对应（3 组 / 14 选项），空值首项可选中，长连接名与长模型名在 trigger 内省略而不挤压布局。
- 本次补验发现并修复一处缺陷：页面内（非二级窗口）模型菜单原本不带定位逻辑，用户滚动到该行后展开会越出视口底部（`1100x760 / 820x620 / 560x420` 实测越界 44 / 36 / 112px，且滚动会关闭菜单导致剩余项不可达）。`src/console/ai-settings-panel.ts` 的定位逻辑改为按「最近的可用容器（二级窗口 body 或主滚动域）∩ 视口」计算展开方向与限高，默认模型分组菜单同享该逻辑；修复后三档均改为向上展开、列表 220px 限高完整可见。
- `src/console/ai-settings-panel.test.ts`、`src/console/app.test.ts`、`src/console/ai-settings-form-select-menu.test.ts`、`src/console/select-menu.test.ts` 共 193 个用例与 `npx tsc --noEmit` 通过。

### Wave C（2026-10-21，续接会话）

实现范围（本轮 3 个文件）：

- `src/playground/pet-playground-action-orchestration-workflow-demo.ts`：新增 `renderInspectorSelectField` / `templateSelectMenuOptions` / `triggerSelectMenuOptions` / `renderTemplateDisplayMenu`，把动作模板、触发方式（绑定 / 添加 / 解除）、未绑定线路的目标动作组统一为「隐藏原生 select 代理 + 共享紧凑菜单」；不可编辑时模板降级为禁用 trigger 的纯展示。设 `mountInspectorSelectMenus` / `disposeInspectorSelectMenus` 随选中对象重绘重建 controller，`fitInspectorSelectMenu` 按 inspector 卡与视口可用空间决定展开方向并限高，`renderInspectorSelection` 按菜单键恢复焦点。
- `src/playground/pet-playground-action-orchestration-workflow-demo.test.ts`：新增 8 个用例，覆盖分组渲染与代理一致性、经代理提交模板 / 触发、跨选中重绘无残留监听、焦点恢复与不存在键的回落、键盘与外点互斥、无触发空值态、禁用模板展示（只读与 editable 锁定两态）、未绑定触发绑定链路。
- `src/styles/playground-action-orchestration-workflow.css`：删除 `.pet-action-workflow__inspector .pet-ui-select` 覆盖，改为只覆盖共享菜单密度变量（30px / 10px / 12px）并新增代理承载容器与向上展开规则。

定向与构建：该测试文件 76/76、`src/styles.test.ts` 47/47、`npx tsc --noEmit`、`npm run build`、`npm run docs:check` 全部通过。全量 `npm test` 359 个文件 / 4772 个用例通过（1 跳过），本轮未再出现 B1 记录的 Pi worker 超时。

浏览器验收（DPR 2，入口 `http://127.0.0.1:1420/?view=console-smoke&section=blueprint&theme=light|dark`，内存隔离 fixture，未访问真实套组数据）：

- 真实 console 蓝图页在纯浏览器中受 Tauri ACL 限制（`Command plugin:event|listen not allowed by ACL`），因此沿用 console-smoke 的 `section=blueprint` 入口做桌面窗口验收。
- 尺寸矩阵：`1100x760 / 820x620 / 560x420` × 浅色 / 深色，共 6 个状态。全部 `document` 宽度等于视口宽度（无横向溢出），菜单位于 inspector 卡水平边界内，列表限高分别 220 / 216 / 121px；浅色 trigger 底 `rgb(255,255,255)`，深色 `rgb(37,42,39)`，沿用 ZP-2026-0133 的白底与中性 hover。
- 交互观察：模板菜单 3 个分组标题 / 9 个可选项、触发菜单 2 个分组标题 / 16 个可选项且首项为「解除此触发」、目标动作组菜单 4 个分组标题且与原生代理 optgroup 一一对应；ArrowDown 打开并聚焦当前项、End → Enter 提交后代理值与 trigger 文本同步、Escape 关闭并把焦点还给 trigger、跨选中对象重绘后焦点回到同键选择器且旧节点脱离文档；解绑「摸头」后画布出现未绑定入口，就地重新绑定到「害羞反馈组」后线路变为 `chain-pet-click.head-feedback-shy`，未绑定入口消失。
- 已知边界：`fitInspectorSelectMenu` 按「卡片 ∩ 视口」计算可用空间，避免弹层向视口顶部越界；但脚本（或焦点恢复后键盘）在视口外 trigger 上打开菜单时，弹层仍会越出视口底部。真实鼠标路径下 trigger 必然可见，故未把弹层定位改为 fixed 跟随视口。截图仅在本机临时查看，不入 Git。
