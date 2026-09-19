ID: ZP-2026-0052
Kind: feature
Priority: P1
Title: 桌宠免 Key Web Search
Created: 2026-09-19
Updated: 2026-09-19
Scope: assistant / pi / chat
Related: docs/architecture/ai/companion-assistant-workspace.done.md

# 桌宠免 Key Web Search

## 当前交接摘要

用户要求调研开源项目并补上联网搜索，确认尽量开箱即用、无需额外申请搜索 API Key，并继续实现验证。已核对 Cherry Studio、OpenCode、Open WebUI、OpenClaw 固定版本源码；Exa 匿名搜索真实请求成功。native broker、Pi protocol v5、任务授权/记录和聊天投影已完成。全量 JS/Rust、打包 Pi 闭环、原生真实网络及三档 UI 验证通过。代码已随本任务提交到当前分支；公开合并/发布的维护者审阅不在本轮范围。

## 目标与范围

在既有 macOS Apple Silicon、Chat Completions 纯文本助理路由中提供 `web_search`，默认 Exa 托管 MCP。沿用聊天入口、需审批/完全开放两档权限、停止和 working 表现。无额外依赖、搜索 Key 或后台服务安装；原有模型连接仍是聊天前提。

不包含任意网页抓取、登录浏览器、原生模型搜索协议、搜索账户管理、SearXNG 部署或生产发布。

## 验收标准

- 开源研究报告保留版本、源码链接、免 Key 取舍与实测覆盖。
- 搜索参数、返回体、来源链接有预算和严格校验；固定 HTTPS 服务，不接受模型 endpoint，不自动跟随重定向。
- HTTP JSON/SSE、正常/空结果、限流/错误、超时/取消有自动验证；失败不伪装空成功。
- native 拥有任务级网络授权；拒绝与取消不能经新工具或终端绕行，完全开放可执行；权限变化及时生效。
- 搜索在工具循环中产生真实 working 事件，结果交给模型生成带来源链接回复；工具未启用、标题请求、非法参数不能执行。
- UI 正确展示 Exa、查询、授权范围与操作结果，来源不是文件成果；三档浏览器验证。
- Rust 定向测试、真实打包 Pi + loopback 模型/搜索的闭环验证；至少一次真实公共搜索。
- `npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules`。

## 实现边界

搜索和文件操作共享每轮 64 次工作调用，搜索最多 8 次，每次最多 5 个来源；超时 25 秒。Pi protocol v5 显式 `webSearch` 开关；搜索结果/参数独立校验，不混进文件工具类型。正文摘录是非可信材料，引用只能来自真实结果 URL；搜索时间与文章时间分开。

网络授权属于本任务，不改 Tauri capability、不改变 OS 权限或凭据存储。原有任务记录扩展可选 query 字段，旧记录保持可读。搜索免费入口可能限流或变更；不静默转投其他服务，也不把失败当成检索成功。

## 证据与回执

- [开源研究与 Exa 匿名调用](../../material/reports/web-search-open-source-research-2026-09-19.md)。
- `NODE_OPTIONS=--no-experimental-webstorage npm test`：233 个文件、2468 项通过（2026-09-19）。该 Node 参数避开本机 Node 25 实验 webstorage 与 jsdom 的兼容问题。
- `npm run build`、`npm run docs:check`、`npm run check:submodules` 通过；最终搜索结果校验收紧后 51 项 Pi 定向测试与 worker 重打包通过。
- 前端聚焦 60 项测试、`tsc --noEmit` 通过。
- Rust 全量：248 passed、7 ignored；搜索专项 15 项通过；`cargo check --no-default-features --lib` 通过。
- `cargo test --manifest-path src-tauri/Cargo.toml bundled_worker --no-default-features --lib -- --ignored --nocapture`：3 项打包验收通过，包括实际 SDK、loopback 模型、原生 broker 的双次搜索、一次任务授权、两组 working started/ended、带真实 fixture URL 的最终回复；原有文件/终端闭环也通过。
- `cargo test --manifest-path src-tauri/Cargo.toml live_keyless_exa_search_returns_verified_sources --no-default-features --lib -- --ignored --nocapture`：实际 reqwest 调用 Exa 成功，公开中文查询返回 3 条官方来源，约 1.7 秒，`truncated:false`，未使用搜索 Key。
- HTTP 429、JSON-RPC 429 与 HTTP 200 中的 MCP rate-limit 错误均分类为 `search-rate-limited`。

### 浏览器验证

2026-09-19，真实生产 renderer 的隔离 fixture：`http://127.0.0.1:1420/?view=chat&assistantFixture=search-approval`，ego-browser，DPR 1。

| viewport | 文档 client/scroll | 消息区 client/scroll | 观察 |
| --- | --- | --- | --- |
| 1100×760 | 1100/1100 | 749/749 | 审批按钮可见，无横向溢出 |
| 820×620 | 820/820 | 469/469 | 审批按钮可见，无横向溢出 |
| 560×420 | 560/560 | 536/536 | 审批按钮可见，无横向溢出 |

允许、拒绝、记录展开及 Tab 焦点通过；fixture 不调用远端搜索或模型。Ego 截图接口与 CDP `Page.captureScreenshot` 均超时；随后使用同一真实页面、screen media、对应 viewport 和零边距的 `Page.printToPDF`，经 Poppler 栅格化后完成三档视觉目检。确认授权信息、查询换行、主次按钮、composer 均完整，无遮挡或缺图。窄窗口检查等待有限 CSS 动画结束后采集，避免把侧栏收起过渡态误当最终布局。

PDF/PNG 均为本机临时 QA 产物，位于 `/tmp/zpet-web-search-research/`，可在本任务验收后清理，不提交 Git；此为浏览器屏幕样式的静态渲染检查，并非原生 Tauri 截屏或动态动画验收。

## 风险与回滚

增加向 Exa 发送模型生成的公开查询；审批明确查询与接收方，完全开放沿用既有用户选择，提示词禁止将私人材料用作搜索 query。提示词不构成数据泄漏的形式证明。默认匿名额度无 SLA，模型仍可能错误引用，界面不应暗示所有答案都已联网核实。

公开合并前按根 AGENTS.md 对权限策略变更履行维护者 review；本任务不自动合并或发布。回滚可移除请求中的 webSearch 注册并回退同版本 worker/native，保留用户历史记录。

## 收尾记录

2026-09-19：本轮实现与上述范围验收完成；长期边界回填 [助理架构](../../architecture/ai/companion-assistant-workspace.done.md#公共网页搜索)、[Pi 执行层](../../architecture/ai/pi-execution-layer.done.md)、[聊天框架](../../architecture/ai/companion-chat-framework.doing.md) 与 [助理产品说明](../../product/桌宠助理产品说明.md#联网搜索)。代码已提交并推送到任务分支，未合并或发布。本轮没有修改 Tauri capabilities、凭据存储或套组导出结构；既有工作区中其他任务的聊天样式/数据库改动保留原状。
