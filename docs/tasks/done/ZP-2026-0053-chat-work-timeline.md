ID: ZP-2026-0053
Kind: feature
Priority: P1
Title: 对标 OpenBitFun 的聊天工作流程
Created: 2026-09-19
Updated: 2026-09-19
Scope: chat / assistant / native-task-origin
Related: docs/material/reports/openbitfun-work-timeline-research-2026-09-19.md

# 对标 OpenBitFun 的聊天工作流程

## 当前交接摘要

用户指出桌宠工作应为线性流程、至少位于最终回答上方，并要求整体参考其认可的 OpenBitFun。已完成固定版本研究、原生任务轮次关联、聊天过程投影和回归测试。WebView 三档视觉、审批 / 停止 / 焦点、完整测试与构建已通过；长期设计与架构事实已回填。本轮未提交或发布。

## 验收标准

- 工作过程归属请求，在对应回复之前；下一轮普通聊天不清空旧工作；切换会话 / 分支不串任务。
- 操作按发生顺序展示，运行 / 等待授权 / 完成 / 失败 / 停止 / 中断可辨认，结束后不保留旋转状态。
- 活动步骤自动展开，完成收起；手动展开 / 收起优先，并在轮询与消息重绘中保留。
- 命令摘要展示命令；完整命令、cwd、退出码、输出文件可查；日志与交付成果区分。
- 轮询保留草稿、焦点与阅读位置；审批主操作不藏在折叠记录内。
- 原生新增字段兼容旧状态，不改变权限和执行能力；无归属的旧历史留在空间。
- WebView 浏览器三档尺寸验证；原生定向测试、全量前端测试、构建、文档和子模块检查。

## 实现边界

聊天源 ID 通过已有请求 diagnostic context 传入，但作为独立 Task 字段随任务创建原子持久化，不依赖诊断采集开关。最近 100 个任务的保留规则不变；字段只用于定位，不参与授权。旧完成任务没有可靠的消息身份，不能用相同标题或近似时间强行补配。

对重生成的同一用户请求，根据当前可见回复的创建时间取最新可匹配尝试；任务开始时间晚于旧分支回复时不能回灌旧分支。普通聊天的原生内部任务不显示工作 UI。

本轮不实现交互式终端、逐行输出传输或完整 text/tool/text 内容协议；研究报告明确其与 OpenBitFun 的差异。只读 / 命令 / 联网审批继续沿用原生规则。

## 证据与回执

- [调研报告](../../material/reports/openbitfun-work-timeline-research-2026-09-19.md)：上游固定 commit、实现链接、当前差距。
- `NODE_OPTIONS=--no-experimental-webstorage npm test`：234 个文件、2478 项通过；参数避开本机 Node 实验 webstorage 对 jsdom 的干扰。
- `npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。
- 原生 `commands::assistant::tests`：36 项通过，包含旧 JSON 兼容、同标题不同消息的关联、执行完成后重载恢复。
- 浏览器使用 `http://localhost:1420/?view=chat&assistantFixture=workflow`，真实生产 renderer + 隔离数据，2026-09-19，ego-browser，DPR 1。未发起真实文件 / 模型操作。

| viewport | 页面 client/scroll | 消息区 client/scroll | composer bottom |
| --- | --- | --- | --- |
| 1100×760 | 1100/1100 | 749/749 | 740 |
| 820×620 | 820/820 | 469/469 | 600 |
| 560×420 | 560/560 | 536/536 | 412 |

DOM 顺序均为 user → task → pet；展开后命令、退出码与输出入口可读，没有横向溢出，composer 独立保留；长流程使用消息区主滚动，不再嵌套记录滚动区。参考页为高级设置的低噪音行列表。

另验 `running`、`command-approval` 和停止：活动命令自动展开；Enter 批准后完成并收起，草稿保留，审批按钮撤下后焦点回到本轮摘要；停止后任务 cancelled、进行中步骤显示已停止、旋转计数 0。审批长命令在 560×420 下可通过消息区滚动完整阅读，底部允许 / 拒绝按钮在 composer 上方；截图等待滚动与有限 CSS transition 完成后采集。截图仅留本机 `/tmp/zpet-chat-*.png`，不入 Git，不作为永久原始证据。

## 风险与回滚

仅为本机 Task 增加可选关联字段，旧数据保持可读，未迁移数据库、未改变 Tauri 权限 / 凭据 / 工具能力。回滚 renderer 与字段传递可恢复旧 UI，不删除任务、聊天和成果。原生改动需重启开发实例才能载入；未声称完成真实远端模型的端到端 UI 验收。DComp 按仓库默认跳过。

## 收尾记录

2026-09-19 完成研究、实现与验证。当前代码入口为 `pet-chat-assistant-controller.ts` 的轮次 slot / disclosure、`pet-chat-app.ts` 的消息编排 / 阅读位置、原生 `assistant::Task` 的可选关联字段。设计和架构已同步；外部证据留在 material。工作树保留供用户审阅，未提交、推送或发布。
