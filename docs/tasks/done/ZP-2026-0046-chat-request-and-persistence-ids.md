ID: ZP-2026-0046
Kind: bug
Title: 修复聊天请求被本地拒绝与历史消息 ID 冲突
Created: 2026-09-18
Updated: 2026-09-18
Scope: ai/chat/assistant

# 修复聊天请求被本地拒绝与历史消息 ID 冲突

## 事实与根因

用户提供的 2026-09-18 00:44:30 UTC 诊断报告记录 OpenCode Go / deepseek-flash 请求在 dispatch 后约 80 ms 失败，未出现 HTTP 状态。当前凭据的直接请求及打包 Pi worker 已成功返回，未发现订阅失效证据。

前端原生 requestId 使用 `chat:<UUID>`；macOS 助理自动路径把它交给 `assistant::begin_task`，其 ID 白名单拒绝冒号并返回 `invalid-task-owner`。该类别未被前端识别，落为通用连接故障。前端回归测试已在修复前复现非法 ID，改用 `chat-<UUID>`，不放宽原生校验。

本机诊断同时记录 `Chat message id already belongs to another session: message-1/message-2`。UI 只加载活动会话消息，却用已加载子集推算全局递增编号，导致新消息与未加载旧消息冲突，失败诊断也无法落库。新会话、消息和附件使用独立 UUID，保留原有记录与关联字段。

## 验收

- 前端 native Channel 测试：合法请求 ID、相同消息重试生成不同任务。
- Rust 原生任务入口测试：接受 `chat-<UUID>`，仍拒绝带冒号的 ID。
- 持久化回归：旧历史未加载、两个窗口并存时正常回复与失败详情均可保存，新会话与消息 ID 唯一，旧消息及 parent 引用保持正确。
- 既有消息分支、重试、附件、动作事件与 bootstrap 测试改为核对真实生成的关联 ID。
- `npm test`：225 文件、2,320 项通过；最后测试调整后定向 127 项通过。
- `cargo test commands::assistant::tests --lib`：17 项通过。
- `npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。

## 长期事实

已回填 [聊天框架](../../architecture/ai/companion-chat-framework.doing.md) 与 [助理工作架构](../../architecture/ai/companion-assistant-workspace.done.md)。本次只修复标识符生成，不涉及订阅、凭据、权限放宽或数据库迁移。

## 收尾记录

2026-09-18：两项根因修复和自动回归验收完成，改动保留在当前工作区，未提交或推送。原生任务入口和聊天持久化分别由 Rust 与 UI/store 回归覆盖；上游真实请求成功的证据不能替代修复后桌面窗口完整链路验收。

2026-09-18 09:57：用户确认修复后的桌面窗口“成功发送”，截图包含 OpenCode Go / DeepSeek Flash 的完整回复，补齐桌面重发证据；同时提出普通聊天任务卡碍眼，另作 UI 小修复处理。

2026-09-18 10:20：任务卡过滤小修复与本任务标识符修复、回归及文档整理一并提交到任务分支。
