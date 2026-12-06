ID: ZP-2026-0199
Kind: decision
Priority: P2
Title: 聊天中工作区外文件链接的打开与定位
Owner: qzq
Created: 2026-12-06
Updated: 2026-12-06
Scope: chat, assistant, native-opener
Related: docs/KB/decisions/0004-companion-assistant-workspace-and-permissions.md, ZP-2026-0049

# 聊天中工作区外文件链接的打开与定位

## 当前交接摘要

2026-12-06，qzq 确认「我要最简单的方式，就是点击就能开就好」。本任务交付时，完整聊天中由用户发起的文件打开与定位使用同一范围。普通外部文件按当前路径与文件类型检查后可直接打开，无需该桌宠的工具记录。长期决定见 [ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md#2026-12-06-更新)，用户操作见 [桌宠助理产品说明](../../product/桌宠助理产品说明.md)，宿主校验见 [助理工作区架构](../../architecture/ai/companion-assistant-workspace.done.md#聊天本机文件链接)。

macOS Apple Silicon 和 Windows x64 实机均已验证打开、定位和拒绝场景。

后续扩展名规则以当前 ADR 为准，下文保留本任务的验收口径。

## 历史基线（2026-12-06，实施前）

- 桌宠回复中的本机 `file://` 链接经解析后交给聊天窗口。左键打开，右键可打开、定位或复制路径。复制走剪贴板。打开和定位传给宿主的参数都是桌宠套组 ID 和路径。[链接解析](../../../src/chat/pet-chat-message-rendering.ts) · [聊天窗口](../../../src/chat/pet-chat-app.ts) · [助理客户端](../../../src/assistant/assistant-client.ts)
- 两个 Tauri 命令共用 `checked_result_path`。对通过扩展名与路径检查的文件，当前工作区内的路径可直接使用。工作区外接受该桌宠保留的操作中成功的 `created` / `updated` 目标，以及精确登记的备份路径。该查找跨该桌宠的任务和会话。空间窗口按套组查看成果时也调用这两个命令。[原生命令](../../../src-tauri/src/commands/assistant/mod.rs) · [文件检查](../../../src-tauri/src/commands/assistant/files.rs) · [空间窗口](../../../src/assistant/assistant-space-app.ts)
- 结构化写入登记实际目标。只读原稿没有写入记录。shell 记录工作目录和工作区内的输出日志，执行成功只说明命令完成，日志路径指向日志本身。现有测试覆盖外部读取、写入和 shell 改名，尚缺从聊天点击相应外部文件的验收。[Pi 基线](./ZP-2026-0049-assistant-pi-operation-baseline.md) · [原生测试](../../../src-tauri/src/commands/assistant/tests.rs)
- 外部路径缺少所需记录或文件扩展名不受支持，都可能返回 `result-not-found`。通过范围检查后也可能遇到文件缺失或系统打开失败。聊天目前把这些原因都提示为“可能已移动或删除”。[聊天控制器](../../../src/chat/pet-chat-assistant-controller.ts)

## 已确认的路径规则

下表针对仍存在、类型受支持、位于用户普通目录且通过宿主检查的文件。

| 用户点击的文件 | 用默认应用打开 | 在系统文件管理器定位 |
| --- | --- | --- |
| 结构化工具在外部目录成功创建或修改的 PDF | 允许 | 允许 |
| 助理成功读取的外部原稿 | 允许 | 允许 |
| shell 在外部目录改名后的 PDF，只有工作目录和命令日志 | 允许 | 允许 |
| 回复提到确实存在的外部文件，工具从未处理 | 允许 | 允许 |

重开历史会话、切换工作区或切换桌宠后，按实际点击时的桌宠和当前工作区检查。精确登记的备份使用原有备份例外。私有路径、不可安全解析的路径和不受支持的文件类型均在调用系统前拒绝。复制路径可独立执行。聊天链接以 `chatLink: true` 调用既有命令，Rust 只允许 `pet-chat` 使用该模式。空间与工作过程的成果动作使用默认模式。Pi 工具按本轮任务边界处理。

## 交付与验收

1. **产品决定。** 已记录四种外部文件的打开和定位预期、历史消息及切换行为，并回填上面的 ADR、产品说明和架构文档。
2. **宿主检查。** 用临时工作区、外部目录和真实文件覆盖上表四例。回归工作区成果、命令日志、精确登记的备份、受保护的私有路径、不支持的类型与已删除文件。验证无工具记录的链接及切换后的当前私有路径约束。打开和定位均在调用系统前拒绝不符合条件的目标。
3. **聊天反馈。** 分别模拟“超出可打开范围”“文件类型不支持”“文件已不存在”和“系统打开或定位失败”，检查左键和右键路径。复制路径可独立使用。回归套组空间窗口的成果与备份入口。[聊天交互约定](../../design/chat-window-ui-design.md#工作过程时间线) · [聊天集成测试](../../../src/chat/pet-chat-assistant-app.test.ts)
4. **双平台验证。** 在 macOS Apple Silicon 与 Windows x64 的隔离实例或原生 harness 中，从同一条聊天回复用默认应用打开一个允许的外部文件，并在 Finder 或文件资源管理器定位它。另测一例拒绝，记录平台、文件来源、预期、实测和回执。前端 mock 与 Pi 工具成功只覆盖各自环节。

若其他桌宠的私有资料可被打开，或空间窗口的成果、备份入口发生回归，回退本任务的聊天调用与宿主校验改动。

## 验收回执（2026-12-06）

- Rust 助理测试通过 59 项。覆盖四种外部文件、工作区文件、命令日志、精确备份、其他桌宠的私有文件、未知类型和文件缺失。前端集成测试覆盖左键打开、右键定位、复制路径、分类提示、切换会话和空间成果入口。`npm test`、`npm run build`、`npm run docs:check` 通过。
- macOS 27.2.1 Apple Silicon。运行 `npm run ops:hosted-chat-webview-e2e -- --external-file-links`，在隔离 WKWebView 中用单条模拟模型回复链接两个真实测试文件。外部文本文件名含中文和空格，无工具记录。实测 TextEdit 打开该文件，Finder 选中该文件。隔离 profile 的私有文本文件在两种操作均显示受保护提示。回执 `external-file-open`（TextEdit）、`external-file-reveal`（Finder）、`private-file-refused`（2 次），场景通过。
- Windows 10.0.26300.0 x64。用同一命令在 Yoga 的隔离 WebView2 中验证。单条回复指向未登记的外部 PNG 和隔离 profile 的私有文本文件。系统默认的 WPS 图片查看器显示外部文件，资源管理器选中同一路径，私有文件的打开和定位均显示受保护提示。回执 `external-file-open`（`photolaunch`）、`external-file-reveal`（Explorer）、`private-file-refused`（2 次），场景通过。最初的文本用例在这台机器上未观测到默认编辑器窗口，因此选用 PNG 观察 Windows 的默认应用。

macOS 夹具在退出时关闭本轮临时目录内的 TextEdit 文档和本轮新开的 Finder 窗口。测试成功后再删除临时目录，失败或中断时保留目录供排查。

## 收尾记录

2026-12-06，维护者 qzq 在本次会话明确授权本任务直接合入 `dev`。原草稿 [#45](https://qzq.zone/gitea/QZQ/z-pet/pulls/45) 记录了权限范围、双平台验证和回退条件。
