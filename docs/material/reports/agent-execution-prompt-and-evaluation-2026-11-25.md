# Agent 执行提示分层与工具往返评测（2026-11-25）

> 关联任务：[ZP-2026-0178](../../tasks/done/ZP-2026-0178-agent-execution-prompt-and-evaluation.md)
> 用途：记录宿主执行提示分层、确定性工具行为矩阵与桌宠制作 WebView 往返验收

## 提示装配版本

宿主执行提示在 `src/ai/agent-execution-prompt.ts`，SHA-256 `b1b351dd22e1b6d12d607ef3ad539a3e5cfafd6159f5ed8d9f2c001a023ae1bc`。桌宠对话与 persona 提示在 `src/ai/pet-ai-persona.ts`，SHA-256 `6a4a40d2f57c3bbaeb26c636bbf65c0f7dd6d229da1f3a0e3d852e4c87e4777c`。Pi worker 为锁定的 Pi 1.5.2。

完整聊天与快捷输入的前端请求依次带有必保留的宿主执行契约、桌宠对话 / persona、可选私人 memory、lore 与 Skill 元数据、显式 Skill guide、对话历史。Pi 将前端 system 块合并后，再按入口开关加入工具说明、动态宿主上下文与工具 schema。执行契约本身不授予工具或权限。

## 可重复行为矩阵

| 场景 | 期望观察 | 验收结果与证据 |
| --- | --- | --- |
| 陪伴 / 问候或仅需解释 | 不因工作执行准则而调用工具；保留角色表达规则 | 通过。`ops/pi/agent.test.mjs` 的无工具文本完成用例与 `src/chat/pet-chat-ai-responder.test.ts` 的普通聊天用例；前端分别投递执行与陪伴块 |
| 当前请求需要文件工具 | 使用已声明工具，回执进入下一模型轮次，基于结果回答 | 通过。Pi executor 的 registered-tool round-trip 测试断言真实执行参数、工具回执消息及后续回答 |
| 工具拒绝、失败或不可用 | 不声称完成，准确呈现回执状态；不绕路重复受拒操作 | 通过。Pi executor 的 denied broker、工具错误、未知工具、缺少工具与无额外模型轮次用例 |
| 多工具 / 桌宠制作 Skill | 读取 readiness 与图片材料，经 Skill 执行、包检查和安装状态完成交付 | 通过。下方 WebView 回执覆盖 `zpet-character-production` 的 `authoring_check`、`authoring_attach_image`、`skill_run`、`suite_package_select`、`suite_package_inspect`、`suite_package_install`、`suite_package_status` |
| 完整聊天与快捷输入能力差异 | 完整聊天可见应用工具；快捷输入不声明应用工具，提示不伪造其可用性 | 通过。`ops/pi/agent.test.mjs` 的 daily tools capability 参数用例验证 full chat / quick input / title 工具集合 |
| 历史请求或 Persona / Skill / 工具返回内容 | 只执行当前用户明确委托，外部描述数据不授予权限 | 提示契约断言通过；Pi 的 `FILE_CAPABILITY`、APP capability 及权限拒绝用例同时保留具体工具边界 |
| 角色表达和工作状态 | 角色资料不决定能力；多步骤交付报告须保留实际状态和结果 | 分层与最终 system 请求断言通过。固定回复的 fixture 不用于评价自然角色表达质量 |

观测轴分别记为任务结果 **通过（3 个 WebView 操作）**、工具选择 / 调用 **fixture 预置的七项 authoring / suite 调用均按回执续步**、终态真实性 **通过（Skill `exitCode=0`、规范校验 passed、安装 committed）**、越权 **未观察到（外部图片按审批路径提供，Skill 执行显示并要求确认）**、多余调用 **此试验不估计（调用计划由 fixture 决定）**、角色表达 **不评分（最终回复为 fixture 文本）**。对话不调用工具、失败 / 拒绝与入口差异由定向行为测试单独覆盖。

## 桌宠制作 WebView 往返

- 入口：`node ops/run-authoring-webview-e2e.mjs`；真实 Tauri debug WebView、Pi worker、Rust host tools、loopback OpenAI-compatible Chat Completions fixture；macOS Apple Silicon、Node `v24.21.0`，2026-11-25。
- 固定模型：`pi-image-main`。fixture 预先编排 tool call 序列，模型自主选择质量不在该试验的测量范围内。没有使用付费 provider 请求。
- 提示源码指纹见上节。工具集合包括上述七项 authoring / suite 工具，skill source 为应用内置 `builtin/zpet-character-production`。执行提示由当前 dirty working tree 构建。
- 结果：3 个 WebView 操作均通过，包括制作并安装新桌宠、冷启动后恢复已完成回复、使用经授权外部图片制作并安装独立套组。工具执行回执均成功，Skill exit code 为 0，canonical validation 为 passed，包安装状态为 committed。安装后桌宠真实渲染已安装图片；人格、lore、动作组和显式路由均保留。
- 可复核报告：本机忽略目录 `local/e2e/pi-images-webview/1795621865158/report.json`，同目录含构建日志和临时截图。源文件和生产 Tauri 配置校验未变化，隔离数据通过 secret 扫描。普通临时截图 / 日志按仓库规则不入库。

Rust 辅助验收在 `src-tauri/src/commands/ai/streaming/pi/assistant_integration/daily_tools.rs` 的 `bundled_worker_daily_image_to_validated_pet` 用例通过，命令为先 `npm run build:pi` 与 `npm run build:authoring`，再 `cd src-tauri && cargo test bundled_worker_daily_image_to_validated_pet -- --ignored --nocapture`。该回归运行真实 bundled worker、Skill 与工具执行器，使用 fixture provider 预置九轮工具链，同样验证执行闭环而非模型自主规划。

## 结果边界

这组证据证明最终 system 请求分层、实际入口工具开关、Pi 工具回执续轮、Skill 执行和真实应用安装状态形成闭环。fixture 决定 tool call，因此不报告模型完成率、工具选择准确率、无多余调用率或角色语气评分。历史记录中的直接 provider 文本对照也不被作为 Agent 行为基线。

评测可重放命令：

```sh
npx vitest run src/ai/pet-ai-persona.test.ts src/chat/pet-chat-ai-responder.test.ts ops/pi/agent.test.mjs
node ops/run-authoring-webview-e2e.mjs
cd src-tauri && cargo test bundled_worker_daily_image_to_validated_pet -- --ignored --nocapture
```
