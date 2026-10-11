ID: ZP-2026-0096
Kind: maintenance
Title: 统一普通 hover 的中性视觉语言
Created: 2026-09-29
Updated: 2026-09-29
Scope: shared-ui, console, chat, quick-input, pet-reply-bubble
Related: docs/design/ui-governance.md

# 统一普通 hover 的中性视觉语言

## 目标与验收

用户在 AI 设置「新建 AI 连接」预设卡片发现灰绿 hover，要求全项目排查并统一。普通悬停复用中性 surface；主按钮、危险操作、选中 / 成功语义及键盘焦点仍有明确区分。

- 扫描所有 `src/styles/*.css` 中 `:hover` 和 hover 自定义属性，核对 accent 别名与覆盖关系。
- 修改 AI 首次配置选项、服务预设卡片、共享 route chip / pill action / branch button / select option、聊天新建与发送按钮、浮动添加入口、动作素材添加按钮、快速输入状态操作与桌宠回复气泡入口。
- 检查真实 AI 预设弹窗与共享组件消费者，在 1100×760、820×620、560×420 下验证布局、hover 和键盘焦点。
- 完成相关测试、构建、文档及子模块检查。

## 当前交接摘要

排查、实现和验证已完成。普通 hover 使用共享中性底，发送按钮保留白字深底；UI 治理与聊天规范已同步。本轮扩展修改与此前页头按钮提交分开保留。

前一阶段页头按钮工作单独提交为 `d0e63f01`。工作区原有 `src/console/app.ts`、`app.test.ts` 的 AI 启动修复不属于本任务。

## 排查结论

- 扫描 39 份样式文件、111 条含 hover 选择器或 hover 自定义属性的规则，并检索前端 TypeScript 中的动态 hover 样式。命中的普通灰绿填充已统一为 `--pet-ui-surface-strong`，边框使用共享中性色。
- AI 首次配置和服务预设、共享模型菜单、route chip / pill action / branch button、聊天新建 / 工具图标 / 发送、图库上传入口、动作编辑器「添加素材」、快速输入状态操作和桌宠回复入口均已处理。聊天侧栏拖动分隔线的普通 hover 也改为中性色，拖动和键盘焦点仍使用强调色。
- 动作素材「添加素材」移除独立浅绿 token，直接使用已有白色 ghost button。聊天发送保留深底白字，hover 只提亮深底。共享图标 / chip / pill / branch 和菜单选项保留独立键盘轮廓。
- 保留的强调色填充有明确语义：绿色主按钮、选中状态、复制成功反馈。成功反馈的浅色底随成功状态出现，不是普通 hover；危险操作仍保留红色。蓝图节点的 hover 边线和焦点指示不属于灰绿填充，不改动执行 / 选中语义。

## 验证记录（2026-09-29）

浏览器验收以实际生产组件为准；AI 使用隔离 smoke 数据，聊天使用本地离线 demo。截图只临时保存于本机，不入 Git。

| 入口 | 尺寸 / DPR | 度量与观察 |
| --- | --- | --- |
| `http://127.0.0.1:1420/?view=console-smoke&scenario=ai-list` → 添加连接 | 1100×760、820×620、560×420；截图 DPR 1，Ego 初始 1100 测量 DPR 2，其余 1 | 文档横向溢出均为 0；弹窗宽度依次 720、720、512px。窄窗口内部纵向滚动，取消按钮可达，卡片无重叠。OpenAI / Anthropic 真鼠标 hover 背景 `rgb(238,238,233)`、文字 `rgb(36,36,33)`、边框 `rgba(36,36,33,.16)`；Tab 焦点为 2px 青绿轮廓、白底。 |
| `http://127.0.0.1:1420/?view=console-smoke&scenario=ai-empty&aiSetup=first-run` | 560×420 / 1 | 首次配置 API Key 卡片 hover 为同一中性底 / 边框，文档横向溢出 0。 |
| `http://127.0.0.1:1420/?view=console-smoke&scenario=ai-edit` → 测试模型下拉菜单 | 1100×760 / 1 | 非选中模型 hover 为中性底；方向键移动焦点时保留 2px 轮廓，已选中项的勾选标记独立存在。 |
| `http://127.0.0.1:1420/?view=console-smoke&scenario=suite-list&section=gallery` | 1100×760 / 1 | 上传入口 hover 为同一中性底 / 深色图标，保留浮动阴影，无绿色光晕；文档横向溢出 0。 |
| `http://127.0.0.1:1421/?view=chat&demo=1`（构建预览） | 1100×760、820×620、560×420 / 1 | 三档文档横向溢出均为 0；舞台、输入区和发送入口未重叠。发送 hover 为深灰底、白字、透明边框，键盘焦点可见。发送一条本地 demo 消息后打开编辑，「取消」pill hover 为中性底、无阴影，键盘焦点为 2px 轮廓。 |

当前开发服务的聊天模块动态 import 加载失败，因此聊天视觉验收改用已通过构建的 `vite preview`（1421）完成；不把此次样式修改记为该开发服务加载问题的修复。Ego 截图接口超时，实际鼠标 hover 色值由 Ego 验证，三档视觉截图和布局核对由内置浏览器完成。未执行 DComp 实机验收。

自动化：相关 6 个测试文件 159 项通过；全量 291 个测试文件通过，3354 项通过、1 项跳过。最后的焦点轮廓 / 分隔线细化后，3 个样式测试文件 24 项再次通过，`npm run build` 再次通过。`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。

## 长期结论与收尾

规则回填 [UI 治理](../../design/ui-governance.md) 和 [聊天窗口设计](../../design/chat-window-ui-design.md)。本轮不新增另一套 hover 色板，继续复用共享 surface / border / focus token。
