ID: ZP-2026-0029
Kind: feature
Title: AI 设置流程与界面精简
Created: 2026-09-15
Updated: 2026-09-15
Scope: console-ai-settings

# AI 设置流程与界面精简

用户要求参考 OpenBitFun 等开源 AI harness，从配置流程和视觉层级改善 provider 卡片与 AI 高级设置。

## UI shape brief

Surface lane: provider settings workspace。
Current object: 当前设备的 AI 连接及聊天默认模型。
Primary user task: 添加服务、配置凭据与模型、测试保存、切换使用。
First visual anchor: 连接名称与「使用中」状态。
Main layout: 同一 workspace 内的连接 / 高级设置导航；全宽紧凑连接行。
Information hierarchy: 名称 → 模型与凭据状态 → 低频菜单；详情只在编辑窗口出现。
State expression: 短状态，不把已保存凭据误报为已连接；本地服务遵循 credential policy。
Action area: 页头新增；行内模型选择、编辑、使用；停止使用与删除进入更多菜单。
Density budget: 正文 12–14px，行标题 14px，间距 8–12px，圆角 6–8px。
Card / surface budget: 列表一个共同边界；高级设置使用字段行；不嵌套卡片。
Scroll owner: console main；弹窗 body 独立滚动。
Narrow fallback: 1100 / 820 / 560 宽验证，窄窗连接操作换行，模型与长名称不溢出。

## 验收标准

- [x] 开源源码调研保留来源和 commit，结论转译为 z-pet 流程。
- [x] 连接列表、服务商选择、配置表单、高级设置统一降噪。
- [x] 新建 / 编辑 / 模型管理 / 激活 / 停用 / 自动命名原有能力保留。
- [x] 真实页面三档视觉 QA 与交互回归通过，截图不入库。
- [x] npm test、npm run build、npm run docs:check、npm run check:submodules 通过。

## 边界

本任务不改变凭据持久化、Tauri 权限、AI 路由或 Pi 集成；额外模型调用只由用户显式选择自动命名模型开启。

## 完成内容与调研取舍

官方源码调查记录见 [开源 AI 设置模式](../../material/reports/ai-settings-ui-patterns-research-2026-09.md)。采用 OpenBitFun 的先选服务商、集中编辑与按需展开，以及 OpenCode 的短状态列表、统一设置行和窄窗换行；保留 z-pet 现有灰白底色与青绿强调。

最终没有额外增加顶部聊天模型摘要：当前连接已在列表首行以「使用中」标记，行内模型可直接切换，避免再次重复同一信息。协议、地址与诊断详情留在编辑或概览中。本地服务按凭据策略显示「无需密钥 / 密钥可选」，不再统一误报缺少密钥。

新增服务商搜索、空结果提示、弹窗首焦点与 Tab 循环、Escape 焦点恢复，以及更多菜单方向键 / Home / End 操作。模型与发现结果重绘保留尚未保存的密钥输入；仅临时回填 input.value，不放入设置草稿、HTML 属性或持久化设置数据。

## 验收证据

- 日期：2026-09-15；页面：`http://localhost:1420/?view=console&section=ai`；Chromium，DPR 1。
- 真实页面覆盖连接列表、高级设置、服务商选择器、连接表单及模型管理；已检查 `1100×760`、`820×620`、`560×420`。
- 三档连接 / 高级页的 document 与 `.pet-console-main` 横向溢出均为 false；工作区越界控件均为 0。页头与导航无重叠；主滚动由 `.pet-console-main` 承担，dialog body 自身滚动。
- 服务商选择与连接表单三档无横向溢出、弹窗越界或损坏资产。搜索匹配、无结果、键盘选择、Tab 循环和 Escape 返回均通过。
- 长中英文连接名及长模型 ID 没有撑宽页面；名称与选中模型使用省略号，完整内容保留在 title 与 accessible label 中。
- 经真实 UI 检查：新建、编辑名称、手动模型、模型移除与保存、默认模型切换、连接使用 / 停止使用、自动命名选择与关闭；更换聊天配置不改写自动命名模型。先填密钥再选模型，密钥保留并可保存。
- 浏览器使用临时示例配置与占位密钥；没有调用真实 AI 服务。本轮不声称完成原生 Tauri 凭据存取或付费 API 联调。
- 自动回归：206 个测试文件、2088 项测试通过；`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过。新增菜单键盘、搜索与凭据策略覆盖，并增强草稿密钥与任务模型独立性断言。
- 截图与 DOM 测量保留为本地验收产物，不进入 Git。视觉观察：列表只有一层边界，正文 12–14px，控件统一；高级页面只有会话字段行，窄窗控件自然换行。

## 收尾记录

2026-09-15：用户确认满意本轮 UI 设计，并要求在当前分支提交推送。

提交前同步发现远端已使用 ZP-2026-0026，本任务改用 ZP-2026-0029，保留双方任务记录。

整合远端 8 个提交后，全量复测 206 个文件 / 2088 项测试、生产构建、文档检查与子模块检查全部通过。
