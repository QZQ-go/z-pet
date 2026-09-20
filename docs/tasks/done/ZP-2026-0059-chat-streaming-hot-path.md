ID: ZP-2026-0059
Kind: bug
Title: 修复聊天流式回复写盘放大和输入卡死
Created: 2026-09-20
Updated: 2026-09-20
Scope: chat-ui, persistence, diagnostics
Related: ZP-2026-0018, ZP-2026-0058

# 聊天流式热路径降载

## 当前交接摘要

用户报告聊天回复期间磁盘写入约 31.5 MB/s，桌宠进程持续写盘并导致聊天输入框无法打字。根因是每个 `chat-text-delta` 同时触发整棵聊天 DOM 重建、完整 assistant 内容 SQLite 更新，以及两类 localStorage trace 的读改写；输入框节点随每个分片被替换，磁盘和主线程开销都随分片数放大。

代码与验收已完成。流式文本现在只更新当前 assistant 消息，消息持久化和诊断写入分别合并，终态和退出路径强制提交；composer 节点、草稿、焦点与选区在流式期间保持稳定。

## 验收

- [x] 首个文本分片即时插入消息，后续分片按 32 ms 合并，只更新当前消息正文。
- [x] 1000 个连续分片期间不替换 composer；焦点、草稿和 selection 保持不变，终态收尾后仍恢复。
- [x] assistant 内容按消息保留最新快照，默认 300 ms 写入检查点；1000 次更新合并为一次 store update。
- [x] trace 在内存环即时可查，默认 250 ms 合并写入；1000 次 append 只触发一次 localStorage `setItem`。
- [x] 生命周期 trace 每轮只记录首个文本分片，不记录无 signal 的逐分片 presence 噪声；有效 speaking 切换和终态仍保留。
- [x] 完成、失败、取消、无终态流结束和页面退出均清理定时器并触发持久化；异常流使用本轮原始消息 ID 清理诊断去重状态。
- [x] 全量测试、生产构建、文档健康和子模块检查通过；WebView 浏览器三档窗口完成视觉与交互验证。

## 实现

- `pet-chat-reply-controller.ts` 将高频 delta、开始和动作建议从全量 render 路径分离，并为流式局部更新和结束提交提供明确回调。
- `pet-chat-app.ts` 首段局部插入 assistant article，后续只替换 `.pet-chat-message__content`；必要的 code-copy 监听只绑定新内容。低频全量 render 仍会保存并恢复 composer 焦点和选区。
- `pet-chat-persistence-controller.ts` 以 `sessionId + messageId` 合并待写内容，计时器或 `flush()` 才进入原有串行 persistence queue。
- `pet-chat-observability.ts` 将 trace append 改为 O(1) 内存追加，延迟合并跨窗口 storage，保留容量上限、显式 flush 和 clear 语义。
- Markdown 仍复用统一 renderer，不新增另一套流式文本解析规则。

## 验证

- `npm test -- --maxWorkers=2`：236 个文件通过、1 个跳过；2524 项通过、10 项按现有平台或测试条件跳过。
- `npm run build`：TypeScript 与 Vite 生产构建通过。
- 浏览器以本机 Chrome 驱动生产聊天组件，在 820×620 下释放 1000 个分片：assistant 可见文本长度 1002；输入节点 identity / connected 均为 true，焦点为 true，草稿为“下一条草稿”，selection 为 `[2, 5]`；终态后焦点、草稿和 selection 不变。
- 1100×760、820×620、560×420 三档窗口的 document client / scroll 尺寸一致，无页面溢出；截图逐张检查未见消息、composer、发送按钮遮挡或越界。DComp 按仓库约定不作为本任务门禁。
- `npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。

本机 QA 脚本、截图和临时 Playwright runtime 位于被忽略的 `local/qa/chat-streaming-*`，不提交到仓库。

## 风险与回滚

本次不改数据库 schema、Tauri 权限、凭据或素材子模块。回滚时一并恢复 reply controller 的 render 语义、app 局部消息更新、两处合并写入控制器及对应测试；旧实现会重新引入逐分片全量 DOM 和写盘放大，不建议仅回滚其中一层。
