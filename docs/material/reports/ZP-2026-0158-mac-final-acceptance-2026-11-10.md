# ZP-2026-0158 macOS 最终增量验收（2026-11-10）

本轮补齐真实聊天 Provider 的图片与应用工具同轮闭环，以及签名 release bundle 资源故障后的实际 readiness。两项均通过；此前已有图制作、安装激活、两次 Grsai 生成与单图续作、离线构包和替换回退的证据沿用[前轮报告](./ZP-2026-0158-authoring-acceptance-2026-11-09.md)，没有新增生图。本任务的 Windows 安装验收仍由 Windows 侧收尾，任务保留 verifying。

持久脱敏原始字段见[验收回执](../receipts/ZP-2026-0158-mac-2026-11-10.json)。该回执保留原生 phases、工具操作、唯一聊天终态、图像身份及故障副本签名状态，不含密钥。

## 真实 DeepSeek 图片与工具闭环

macOS 验收主机、macOS 27.2 arm64、WebView、Pi，独立工作区验收；原主 checkout 的无关未跟踪文件保持原样。首次请求源码 `9b440386cbf90c557e375d03a1ed3fd23d2d2f87`，显示断言修正及只读重开源码 `a300dc12`，均先推送再由目标机取得。验收身份 `com.qzq.zpet.pi-live-zp0158` 与临时 HOME 隔离，正式身份数据目录前后快照相同。

通过 `ops/run-pi-live-webview-e2e.mjs --authoring` 保存本机凭据引用及显式 `supportsVision: true`，连接为 `https://api.deepseek.com` / `deepseek-flash` / OpenAI-compatible Chat Completions。凭据由用户指定的私有文档取得，仅放入权限受限的本机文件，经 native 按引用解析；没有进入 renderer、进程环境、仓库或回执。隔离设置不改变日常应用的模型能力配置。

生产聊天 File/change 附件管线收到一张 640×360 PNG：左红圆、右蓝方，底部随机四位数。数字没有进入提示、文件名或工具工作区。图像 SHA-256 为 `4fea8f4dba733383ba31d9f5be5caece8228fe5a7ad80ae28c24863f1c74a1b1`，本次随机数为 `1562`。模型正确识别数字和图形，调用一次只读 `authoring_check`，再根据实际结果输出 `readinessVersion: 4` 和 `image-provider: not-configured`，最终正文为 163 字符并以 completed 入库。

原生任务 `chat-a10901a3-b397-4954-a10d-34e0587e99b9` 的 conversationId/messageId 与图片所在用户消息完全一致，操作 `authoring_check` 为 `ok: true / code: ok`。低敏诊断记录恰好一个逻辑聊天请求和一个 completed 终态，backend 为 Pi；连接 probe 与自动标题均为零。这里的一个聊天轮次包括工具调用及结果回传后的续答，不表示只有一次 HTTP 请求。

首次运行的唯一失败是验收器把含 `**1562**` 等 Markdown 标记的原文直接与渲染后 textContent 比较。修正后用生产 `renderPetChatMessageContent` 构造期望文本，只核对对应 assistant messageId 的正文节点；实际回复及表格/粗体/代码的回归通过。随后仅重开原会话：18 项 WebView 检查和 15 项外层检查全过，正文按生产 Markdown 渲染后的文本匹配（忽略空白），原附件引用、原工具任务和回复保留；重开前后诊断请求集合完全一致，没有重发付费聊天。首次失败回执保持原样，没有改写为通过。

首次原始回执位于本机忽略目录 `local/verify/zp0158-mac-live-20261110/live-first/`，重开回执位于同目录 `live-reopen/`。完整隔离数据已在回收脱敏证据后清理。凭据扫描完整且泄漏数为零，临时密钥与隔离凭据副本已删除。

## 签名 release bundle 资源故障注入

使用临时 `com.qzq.zpet.ci` release `.app`，ad-hoc 深度签名通过。仅替换验收前端：同源 pet-chat 调生产 `ai_stream_text_chat`，loopback 只发出 `authoring_check` 工具请求并捕获 native 返回的实际 phases；再从 `assistant_snapshot` 核对持久化成功操作。fixture 不生成 readiness 结果。该探针验证原生 broker 和包内资源，不代表生产聊天 UI 的视觉验收；真实聊天 UI 由上一节独立覆盖。

构建时基线为 `c52399ad` 加当时工作树中的验收入口变更（随后提交为 `9b440386`）；作者组件与 Python readiness 实现没有修改。包内主二进制 SHA-256 为 `b474fcc71b76399c77897cd47e41470e041404af2cb4461aa3aa5600d4d21796`。在macOS 验收主机上执行，工作目录与 HOME 均隔离，PATH 仅 `/usr/bin:/bin`；release 不使用 debug 的 checkout 资源回退。每例用原始签名包重新复制，故障修改后保留原 CodeResources，不重新签名。资源封印失效是注入的预期后果；Mach-O 可直接执行，故障后的原生 readiness 按下表判定。

| 用例 | 实际 phase 状态 / 版本 | 结果 |
| --- | --- | --- |
| 基线 | authoring-component ready / 0.3.0 | 通过 |
| 删除组件 manifest | missing / null | 通过 |
| 破坏锁定组件源文件 | invalid / null | 通过 |
| 组件版本改为 0.0.0 | version-mismatch / 0.0.0 | 通过 |
| 删除 Python manifest | runtime-managed-python missing / null | 通过 |
| Python manifest JSON 损坏 | unknown / null | 通过 |
| Python 版本改为 3.11.9 | version-mismatch / 3.11.9 | 通过 |
| 删除 Python 解释器 | missing / 3.12.16 | 通过 |
| 恢复原始包副本 | authoring-component ready / 0.3.0；Python ready / 3.12.16 | 通过 |

9/9 通过，每例恰好一个真实 native 工具结果回传、进程正常退出。Node 始终为 bundled / ready；非 Python 故障时 Python 保持 ready。原始包前后资源树摘要完全一致、深度签名均有效，故障只作用于临时副本。没有下载依赖、请求外网、生成图片或使用 API key。

探针源码、构建回执、签名包和矩阵原始回执位于本机忽略目录 `local/verify/zp0158-mac-live-20261110/readiness/`。该目录为本机临时证据，可在 2026-11-24 后清理；不保证其他机器可长期取得。持久回执与本文在原始文件清理后继续保留结论及覆盖范围。

## 工程检查与边界

最终代码的 `npm test`：410 文件、5,827 passed / 2 skipped；`npm run build`、`npm run docs:check`、`git diff --check` 通过。native URL 参数透传变更后 `cargo test --lib`：715 passed / 16 ignored。正文断言修正只涉及验收 observer 与测试，不改变 native 或产品渲染行为。

本轮结论：macOS 范围完成。Windows NSIS/安装失败不在本次范围；正式 updater、公证、数据迁移与 DComp 没有验收，不由本报告推导通过。
