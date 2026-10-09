# z-pet 真实供应商页面联调记录（2026-10-09）

## 目的与范围

本次实验按产品当前页面流程验证供应商接入：启动隔离的 macOS `.app`，进入 AI 设置页，读取本机凭据文件，将 key 填入连接表单，执行“测试并保存”，再从连接卡片进入聊天、切换到该连接的模型并发送真实消息。测试使用的是实际供应商请求；key、完整请求体和完整回复正文不写入本记录。

环境为 `dev` 分支 `cc7c98fa` 加本次凭据错误映射修复构建的隔离应用 `z-pet Dev`（0.1.0，macOS WebView）。实验期间 Vite 运行在 `127.0.0.1:1421`。聊天诊断目录为该隔离应用的本机数据目录；诊断读取只保留状态、模型和时间等低敏结论。

## 结果

| 连接 | 页面测试并保存 | 聊天栏真实请求 | 模型 | 结果与证据 |
| --- | --- | --- | --- | --- |
| DeepSeek | 通过 | 通过 | `deepseek-v4-flash` | 设置卡显示“已验证”；聊天诊断在 `2026-10-09T05:24:32Z` 完成，后续 ASCII 算式消息收到有效回答。 |
| OpenCode Go | 通过 | 通过 | `deepseek-v4-flash` | 设置卡显示“已验证”；聊天中手动切换到 OpenCode Go 后收到针对测试词的有效回答。 |
| 智谱 GLM Coding Plan（BigModel） | 通过 | 通过 | `glm-5.3` | 设置卡显示“已验证”；聊天中手动切换到 GLM 后发送 `2+3`，收到 `2+3=5` 的有效回答；诊断记录 `2026-10-09T05:50:40Z` 完成。 |
| Kimi Code | 通过 | 通过 | `kimi-for-coding-highspeed` | 使用自定义 OpenAI 兼容服务、`https://api.kimi.com/coding/v1`；设置卡显示“已验证”；聊天收到有效回答；诊断记录 `2026-10-09T06:01:42Z` 完成。页面提示该连接不支持文件助理，但普通聊天可用。 |
| 个人 ICU 中转站 | 通过 | 通过 | `gpt-5.6-sol` | 使用 OpenAI Responses、根地址 `https://tokenadvent.com`。重新录入并仅保存后，仅比较布尔值确认应用保存的 key 与来源一致；聊天选择显示 `gpt-5.6-sol · ICU`，发送 `2+4` 收到正确答案。诊断 `chat-79bdd0bf-40bf-4ea7-8a97-f8af6969e8f3` 于 `2026-10-09T11:08:33Z` 完成，backend 为 `genai`，用时约 2.3 秒。随后在同一连接卡点击“测试”，19:10 页面显示“已验证”与“连接正常”。 |

### 过程中的额外现象

- DeepSeek 第一次聊天请求出现 `pi-unexpected-eof`，诊断阶段为 worker protocol；随后同一连接的第二次真实请求完成。该现象应作为独立 worker 稳定性问题继续观察，不能把第一次失败误判为供应商 key 无效。
- 本次原生 Accessibility 输入对中文测试词存在丢字现象，因此聊天验证消息使用了 ASCII 短消息；供应商响应本身是在产品聊天栏中真实返回的。
- ICU 早期页面尝试在 `/v1` 地址和根地址分别出现超时；一次聊天在 333ms 返回 `HTTP 401 invalid-credential`，页面概括为“当前 AI 连接设置没有通过验证”。该次输入的 key 未做一致性核对且后来已删除，不能归因于供应商、保存流程或 SDK bug。随后同一来源 key 的只读 `/v1/models` 查询与最小 `/responses` 流式请求均返回 HTTP 200，页面重新录入并核对保存值后聊天成功。
- ICU 本机供应商资料的“必须流式”结论来自 2026-09 实验；当前 z-pet Responses 探测固定发送 `stream: false`，正确 key 复验仍显示成功。因此早期超时不能直接归因于协议不兼容，旧资料也不足以证明当前非流式请求一定失败；页面测试通过目前只证明 HTTP 2xx，未检查生成终态，见下述源码发现。

## 发现并修复的问题

真实页面流程暴露出一个应用侧问题：`pet-chat` 窗口按设计不能枚举本地 credential refs，中央 IPC policy 返回结构化 `caller-window-not-allowed`；前端只识别旧的 `ai-credential-window-not-allowed`，于是聊天初始化被错误显示为“AI 配置存储暂不可用”，发送按钮保持禁用。

已在 `src/ai/ai-tauri-credential-persistence.ts` 将“枚举 refs 的窗口边界拒绝”转换为前端已有的预期错误，并保留其他 policy 错误原样抛出；对应回归测试在 `src/ai/ai-tauri-credential-persistence.test.ts`。

## 验证命令

- `npx vitest run src/ai/ai-tauri-credential-persistence.test.ts src/ai/ai-credential-store.test.ts`：23 tests passed。
- `npm test`：321 test files passed，4003 tests passed，1 skipped。
- `npm run build`：TypeScript 与 Vite 构建通过。
- `npm run docs:check`：通过；仅保留一条既有任务 handoff warning。
- 原生聊天低敏诊断：隔离应用目录中的五条 completed 记录与两条 failed 记录均已核对，正文保持隐藏。早期四个诊断文件存在 omission / incomplete coverage warning，因此结论同时依赖聊天栏可见的真实回复，不将这些文件当作完整请求证据。

## 上线前遗留

- 源码核对发现 Responses 连接探测收到 HTTP 2xx 就直接成功，未检查生成终态，且请求没有页面承诺的 16-token 输出上限。应补充有效生成证据与输出上限；若支持流式探测，需要消费到有效终态。此项不改变本次页面与聊天的实际结果，本轮未修改该后端契约。
- “从某连接开始聊天”会打开既有会话，既有会话模型可能仍保留先前连接；本次逐一检查聊天模型选择器并手动切换后发送。此结果不覆盖附件、文件助理、长对话、重启恢复、错误 key 恢复或额度耗尽。

## 凭据与复现边界

本记录不包含任何 key。应用当前的本机凭据存储是用户 HOME 范围的凭据文件，而 AI 设置配置使用隔离应用数据目录；早期失败的 ICU 临时连接与凭据已清理。最终成功的五条连接与凭据仍由应用保留，便于后续人工复测。实验结束清空了用于密钥输入的剪贴板。原始诊断 JSONL 仅保留在本机隔离应用数据目录，不作为 Git 证据提交。每家仅验证表中一个模型的普通文字聊天，不代表该供应商所有模型与功能均已验收。
