# AI 模型总览验收（2026-10-10）

关联任务：[ZP-2026-0116](../../tasks/done/ZP-2026-0116-ai-model-overview-workspace.md)。本报告记录模型总览、指定模型聊天和账号隔离的脱敏验收事实；产品与架构契约由任务及长期文档维护。

## 浏览器视觉与交互

入口为 `/?view=console-smoke&scenario=ai-overview`，使用实际控制台装配与两连接 / 五已启用模型合成数据；额外推荐候选保持未启用。Ego Lite Chromium，DPR **1**，浅色 / 深色各执行三档窗口观察与度量。

| 视口 | 主题 | document client / scroll 宽 | main client / scroll 宽 | main client / scroll 高 | 行内操作横向溢出 |
| --- | --- | --- | --- | --- | --- |
| 1100 × 760 | 浅 / 深 | 1100 / 1100 | 880 / 880 | 716 / 716 | 0 |
| 820 × 620 | 浅 / 深 | 820 / 820 | 820 / 820 | 576 / 694 | 0 |
| 560 × 420 | 浅 / 深 | 560 / 560 | 560 / 560 | 376 / 928 | 0 |

- 首屏直接显示模型总览，无需展开供应商；长模型 ID 换行，连接来源受控省略，行操作与状态无重叠。窄窗工具栏换行、行操作移至下一行，纵向滚动归属 console main。
- 六档均打开供应商共享菜单，执行 ArrowDown / Escape 并核对返回菜单触发器；打开目标模型编辑窗口，Escape 后焦点返回原模型行编辑按钮。
- 模型编辑窗口：1100 档尺寸 720 × 430.453，820 档尺寸相同；560 档为 512 × 388，位于 (24, 16)，横向溢出为 0，body client / scroll 高为 256 / 307。窄窗仅窗口 body 滚动，页脚保存 / 取消可见。
- 560 深色下打开全局添加菜单，长连接名完整换行；选择目标连接进入候选添加窗口，取消后五个模型保持，焦点返回可见添加触发器。
- 560 浅 / 深色额外切换模型、连接、高级三页，document / main 横向溢出均为 0。表单草稿、搜索光标、滚动、失效筛选与跨窗口刷新由实际 console DOM 自动测试补充覆盖。
- 本机截图保存在 `/tmp/zp-0116-overview-*`、`/tmp/zp-0116-edit-*` 与 `/tmp/zp-0116-add-560-dark.png`，不提交 Git；它们仅为当时的临时观察产物，本表保留可重放入口与度量。

## 原生 WebView 基线与方法

- 最终原生复验时间：2026-10-10 **21:17:43.314**（Asia/Shanghai）；机器报告时间为 `2026-10-10T13:17:43.314Z`。
- 工作树：`/Users/qzq/Project/z-pet/.worktrees/zp-2026-0116`；分支 `codex/zp-2026-0116-ai-model-overview`。
- 版本：HEAD `135ec4b19889cc4cce119d327f1073fed05a01fd` 加构建时本任务未提交工作区修改。原生报告中的 commit 只表示基线，实际构建包含工作区实现。
- 环境：macOS **27.0.1**、arm64、Darwin kernel release **27.0.0**、Node **v25.9.0**；本次本机依赖为 `@tauri-apps/api 2.12.2`、`@tauri-apps/cli 2.10.1`。
- 命令：`npm run ops:ai-release-e2e -- --action connection-entry`。编排先执行 Tauri debug 构建，复用现有 `connection-entry` harness，使用 WebView 与 `ZPET_AI_BACKEND=native`。
- 隔离：identifier `com.qzq.zpet.e2e`，临时 HOME 与 AppLocalData；两个 fixture 仅监听 `127.0.0.1` 动态端口，分别校验独立合成凭据。没有调用真实服务商或用户账号。
- 操作：在实际 `mountPetConsoleApp` 页面点击连接卡与 `[data-ai-model-action="chat"]` 模型行按钮；在实际 pet-chat WebView 操作模型菜单、composer 和发送按钮，随后核对 native streaming 请求、SQLite 会话与 canonical AI 设置。未以直接调用 intent 或 store 替代模型页点击。

## 原生结果

最终运行状态为 **pass / connection-entry-ok**：应用断言 **46/46**、编排断言 **13/13**，进程退出码为 **0**。

| 场景 | 实际证据与结果 |
| --- | --- |
| 原连接入口冷启动 | 连接 A 初始唯一启用模型 A1，真实连接卡创建 pet-chat，直接选定 A1；固定默认 B 未覆盖该意图，真实 composer 请求成功且 user / assistant 写入 SQLite |
| 原连接入口已有窗口 | 连接 B 有两个启用模型，真实连接卡打开仅含 B 候选的 picker；确认前保持 A 会话，选择 B 同名 A1 后创建空会话并真实发送 |
| 多模型 A 的指定 A2 冷启动 | 原链路完成后为 A 启用 A1 / A2，保持 `configuration.modelId=loopback-primary`（A1）；从模型总览真实 A2 行点击后无需 picker，canonical session selection 为 A / `loopback-secondary`（A2） |
| A2 实际发送 | fixture A 收到一次成功流式 `POST /v1/chat/completions`，**actual model=`loopback-secondary`**、`stream=true`、HTTP **200**、Authorization 存在；user / assistant 均落盘，连接测试模型与固定新会话默认仍为 A1 |
| A/B 同名模型行 | 已有 pet-chat 中分别点击 A / B 的 `loopback-primary` 行，两次均无需 picker；会话选择、endpoint 与 `credentialRef` 匹配各自行身份，实际请求分别到达对应 fixture 并通过独立 token 校验 |
| 历史与默认分离 | 切换模型 / 连接后旧 A user / assistant 正文、角色与模型选择保持；最后成功选择写入 `lastUsedModel=B`，固定新会话默认仍为 A |
| 普通关闭重开 | 普通 `openPetChatWindow()` 恢复最后 B 会话与两条消息，不创建额外会话；旧 A 历史再次核验保持完整 |

本轮 fixture 观察共 **5 次**真实成功流式请求：A 的 A1 两次、A2 一次，B 的同名 A1 两次。

| 账号 | 实际配置 endpoint | 实际请求模型与次数 | 凭据隔离断言 |
| --- | --- | --- | --- |
| A | `http://127.0.0.1:53131/guarded/v1` | `loopback-primary` × 2；`loopback-secondary` × 1 | A `credentialRef` 与 B 不同；请求携带 Authorization，并由 A fixture 校验对应合成 token，全部 HTTP 200 |
| B | `http://127.0.0.1:53132/guarded/v1` | `loopback-primary` × 2 | B `credentialRef` 与 A 不同；请求携带 Authorization，并由 B fixture 校验另一合成 token，全部 HTTP 200 |

两个 fixture 的观察均无 `wrong-token` 或 `missing-token`。模型身份相同的 A1 也按 configuration ID 区分，没有跨 endpoint 或串用账号凭据。

## 原生脱敏产物

本轮最终原始报告完整路径如下。它们位于 Git 忽略的本机 QA 目录，可随工作树或本机 QA 清理移除，不保证永久可用；本持久报告保留方法、结果、哈希与覆盖边界。

```text
/Users/qzq/Project/z-pet/.worktrees/zp-2026-0116/local/e2e/ai-release-e2e/2026-10-10T13-17-43-314Z/report.json
/Users/qzq/Project/z-pet/.worktrees/zp-2026-0116/local/e2e/ai-release-e2e/2026-10-10T13-17-43-314Z/report.md
```

- JSON SHA-256：`db1ae74569490a8e4e78231df212e6ae02cf29fae409e044c1dc50da2ccefd94`。
- Markdown SHA-256：`2f1c1324ac8af32c98a5b8ae3e7cc19e82e5d1b7a743b590812a206b37c7818a`。
- 两个合成 token 均逐一扫描 app stdout、报告本体，以及隔离 HOME 中 credentials.json 之外的文件，**6/6** secret 断言通过。本摘要不包含凭据正文或 Authorization 值。
- 退出后临时 HOME / AppLocalData 已清理，fixture 与隔离桌面进程已关闭。生产 `tauri.conf.json` 未发生验收修改。

## 原生覆盖边界

- 本次覆盖 **macOS arm64 / WebView / native 后端 / 合成 loopback** 的真实页面、shell 新窗口与已有窗口、精确模型选择、流式发送、会话持久化和重开。
- 未运行完整 ZP-2026-0093 发行矩阵，仅运行 `connection-entry` 动作；未覆盖真实服务商、真实账单、Windows / Linux、DComp 或安装器安装 / 卸载。
- 页面操作经实际 DOM 按钮与 composer 触发，未验证操作系统 Accessibility 层键盘输入。
- 草稿 / 附件 / streaming 忙碌、bootstrap 晚到、目标失效、重试和存储失败等竞态由本任务定向自动测试与 UI 验收承接，本原生运行不声称实机注入全部故障。
- 本节不替代浏览器浅色 / 深色六档视觉验收或整仓测试、生产构建、文档检查门禁；这些结果由同任务收尾继续回填。
