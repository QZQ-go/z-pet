# 跨会话只读历史检索验收（2026-10-10）

关联任务：[ZP-2026-0115](../../tasks/done/ZP-2026-0115-chat-history-skill-and-readonly-view.md)。本报告保留合成数据验收的脱敏结论，不包含真实用户历史、凭据、provider 正文或完整模型回答。

## 版本与方法

- 基线：`dev` / `fa9e31a7` 加本任务工作区改动；验收时尚未提交，基线 SHA 不是包含实现的提交。
- macOS 27.0.1 / arm64，Rust 1.94.1，Pi SDK 0.85.1；Windows 专项使用 x86_64 MSVC / Rust 1.95.0。
- 实机命令：`npm run ops:chat-history-e2e -- --connection 'OpenCode Go'`，模型 `deepseek-flash`，受支持纯文本 Chat Completions Pi 路线、真实 Tauri WebView 和生产聊天 composer。
- 最终运行标识：`1791626866802`；开始时间 `2026-10-10T10:07:46.805Z`，独立 identifier `com.qzq.zpet.history-1791626866802`。只在隔离 AppLocalData 创建五个同日、同标题的合成会话，第五个用自然语言问第一次聊天的计划。
- 通过既有 opaque credential ref 由正常运行时解析凭据；编排仅读保存连接的非敏感元数据和凭据存在性，不读取真实聊天库。详细诊断仅在这个合成 profile 启用，结束后删除 profile；报告只投影固定检查、工具定位和合成标记名。

## 最终结果

| 验证 | 结果 |
| --- | --- |
| `npm test` | 329 文件，4,111 passed、1 skipped |
| `npm run build` | Pi runtime、TypeScript、Vite 通过；最终隔离 Tauri build 的 beforeBuildCommand 再次通过 |
| `cargo test --lib --no-fail-fast`，macOS | 529 passed、13 ignored；包含真实 Pi worker / 原生 Skill / SQLite broker 闭环 |
| Windows 原生专项实机 | 查询 13、broker / Pi 往返 9、shell 回归 1，共 23 passed |
| 真实 WebView / 模型 | `chat-history-run-ok`；生产流程 15/15、精确诊断证据 10/10 |

模型实际调用 `skills_list`、两次 `skills_load`、`ls`、`read`；诊断按 tool_call_id 关联参数与成功结果，确认具体加载 `builtin/chat-history`，且 Skill 返回早于历史查询。仅两次历史查询，读取第一会话的日期限定片段，回答 233 Unicode 字符，命中计划并引用实际来源。

| Provider 回合 | 消息数 | 合成历史正文标记 |
| --- | --- | --- |
| 1 | 2 | 无 |
| 2 | 5 | 无 |
| 3 | 7 | 无 |
| 4 | 9 | 无 |
| 5 | 11 | 仅 selected-first |

全部请求均未出现 unselected-2/3/4 正文标记；选中事实首次进入请求时可追溯至成功的第一会话 `read` 结果。诊断投影确认 provider 消息数组完整，覆盖提示计数为 2；工具 schema / header 的省略不被当成消息正文缺失。四个源会话查询前后逐项相同，activeSession 仍为第五会话。数据库只读复开、长消息局部续读、分支来源、日期与稳定排序、编辑/重生成/删除后定位过期、suite 隔离、取消、存储不可用、写入拒绝和原生预算由专项测试覆盖。

## 覆盖局限与证据

Windows 原始完整桌面壳构建未通过，存在本任务之前的 DComp feature 缺失、WebView2/windows-core 版本冲突和 Unix-only 测试编译问题。专项仅在自建临时快照补齐这些基线兼容条件后运行；历史实现和测试复用当前源文件，查询源 SHA-256 核对一致。临时兼容调整没有写入仓库，不宣称完整 Windows 壳或 DComp 通过。专项进程结束后已清理整个 Windows 临时快照。

本任务无新视觉布局；实机验收操作已有完整聊天窗口。快捷输入、普通/图片路线、browser-only、离线演示、其他模型协议、跨桌宠检索、自动长期记忆和全文导出不在首版范围。

最终本机报告：`local/e2e/chat-history/1791626866802/report.json`（忽略目录，随本机 QA 清理，不保证长期存在），SHA-256 为 `089b1886172094c41bcf30099c61a22cbc6e0f9d48188a9e28b6502b2fc3aa58`。Windows 原始及专项日志：`/tmp/ZP-2026-0115-windows-*.log`（临时原始证据）。早期实机入口权限/发送等待以及诊断字符串/对象兼容失败均已修正；最终证据不依赖那些失败轮次。本报告持续保存环境、方法、结果和局限。

验收源 SHA-256：

| 文件 | SHA-256 |
| --- | --- |
| `history_view.rs` | `bf3fca42afc99c2990813e244e195cef71e404a2a69ffd7511e74b35e0d3e1d4` |
| `history_view/queries.rs` | `eb240a4adff4db6eb061abd2f1108134ccc7dbd38bc2e38ba1b245eacccf34bd` |
| `assistant/history.rs` | `6a4522aac160eee2ecf71b900ef648adbdfd33a00da6b84f85f8e7c986e6705a` |
| `skills/chat-history/SKILL.md` | `23842a374c40b98d2671b1998565bab78ff0ede50e2f850da74ecaee37152457` |
