ID: ZP-2026-0047
Kind: feature
Title: 开发环境聊天诊断与可追查错误
Created: 2026-09-18
Updated: 2026-09-18
Scope: ai/chat/diagnostics

# 开发环境聊天诊断与可追查错误

## 当前交接摘要

已完成 native 流式请求的关联日志、Pi 执行证据、错误原因保留和只读查询入口；用户确认的“开发环境默认多记录”已作为 debug 默认行为落地。代码与文档验证通过，按用户要求在当前任务分支提交；本次没有主动重启桌宠或使用真实 provider 凭据发起请求。

## 决策与范围

- debug 构建默认保存本机详细请求证据；可通过 `ZPET_CHAT_DIAGNOSTICS=off` 关闭。release 构建不采集正文，环境变量不能打开它。
- 保留现有低敏诊断 SQLite 与聊天历史边界。详细开发日志单独保存，凭据不入日志；图片内容省略，正文受容量和保留期限制。
- 每次请求尝试有独立 requestId；关联 traceId、conversationId、messageId、suiteId、进程运行和执行阶段。
- 未知 native 错误保留内部原因码与阶段，不能误报为 provider 故障。Pi 的受限协议、进程错误和 HTTP 错误留下可查证据。
- 编码 agent 可用仓库脚本直接查询，无需用户先复制控制台报告。

## 验收

- 本地校验失败、worker 异常、HTTP 错误的原因与尝试编号可查；取消不冒充成功。
- debug/release 门控、凭据脱敏、限额截断标记、保留清理、并发关联、日志 IO 失败不影响聊天均有回归覆盖。
- 真实子进程与本地 HTTP fixture 验证请求正文和失败记录；记录跨进程重启可读。
- `npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules`，以及相关 Rust/Pi 检查通过。

## 风险与回滚

开发日志包含用户聊天和工具上下文，仅保存在本机，普通诊断导出不包含它。回滚可关闭环境变量并保留用户聊天历史；发行构建继续禁止正文采集。此任务不修改 Tauri 权限、凭据存储或数据库 schema。

## 实现与证据

- `commands/ai/chat_diagnostics.rs` 保存每次尝试的 JSONL，关联运行、请求、会话、消息和 suite。现有低敏 diagnostics SQLite 仅接收阶段 / 状态摘要；聊天数据库 schema 不变。
- 原生 HTTP 记录省略图片后的实际请求体；Pi 在 SDK fetch 边界记录请求、工具上下文和错误响应预览。Genai 保留组装输入、可提取的 HTTP / SDK 错误。可见回复合并后再脱敏，最多 256 KiB，在请求退出时落盘；原始 SSE 不逐 token 保存。
- 错误摘要透传 requestId、causeCode 与 failureStage。未知 native 错误归为 `unknown`，不会因 UI 缺少内部 code 而丢失原因。启动、握手、协议与 Channel 失败保留明确阶段。
- `npm run ops:chat-diagnostics -- --latest` 找最近失败；按 `--request <requestId> --details` 查看正文。默认仅元数据，缺失终态、损坏行和限额均有覆盖范围提示。
- 回归覆盖凭据出现在 JSON 键 / 值、回复跨 delta / 截断边界，Anthropic / Gemini / OpenAI 图片容器省略，并发身份，取消，普通诊断不含正文，IO 失败，以及保留期 / 请求 / 总容量 / 文件数预算。

2026-09-18 验证结果：

- `npm test`：229 个文件、2391 项通过。首次运行期间共享工作区的助理窗口测试有 2 项失败；该文件随后单独通过，完整重跑全部通过。
- `npm run build`：Pi 资源打包、TypeScript 与 Vite 构建通过。
- `cargo test --lib`：221 项通过、4 项显式忽略（包含外网订阅实测与单独运行的验收）。
- `cargo test development_journal_captures --lib -- --ignored`：1 项通过。真实打包 Node / Pi worker 访问本地 HTTP 400 fixture，核验实际 prompt、错误响应、失败终态和凭据脱敏，再由另一个 Node 进程通过 CLI 读取落盘记录。fixture 使用虚构凭据，临时正文文件在成功后清理；可通过该测试重现。
- `npm run check:submodules`、`git diff --check`、`npm run docs:index` 和 `npm run docs:check` 均通过。

## 覆盖边界与收尾

仅原生 `ai_stream_text_chat` 进入本次详细日志。前端在调用前拒绝的校验、浏览器 AI SDK fallback、非流式标题、连接测试和模型发现沿用现有低敏诊断；它们没有本次正文日志。Genai 的应用输入不能当作最终 wire payload。进程硬退出时可能没有回复和终态，不能据此认定成功。

新编译的 debug 桌面实例默认启用；release 关闭正文的门控通过单元测试验证，本次未构建完整发行安装包。详细日志按 7 天、200 个请求、64 MiB 总预算和 4 MiB 单文件上限维护。长期规则已回填 [本机诊断架构](../../architecture/local-diagnostics.done.md)、AI Gateway / runtime events / Pi 文档及仓库 `AGENTS.md`。
