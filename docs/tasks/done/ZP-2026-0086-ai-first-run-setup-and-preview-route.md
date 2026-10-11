ID: ZP-2026-0086
Kind: feature
Priority: P0
Title: AI 首次启动配置向导与无配置体验路径
Owner: qzq
Created: 2026-09-27
Updated: 2026-10-02
Scope: ai, chat, console, product, ui
Source: 2026-09-27 AI 模型配置开源发行审计
Depends-On: ZP-2026-0084, ZP-2026-0087
Related: ZP-2026-0026, ZP-2026-0029

# AI 首次启动配置向导与无配置体验路径

## 当前交接摘要（2026-09-28，前端交付完成，进入 verifying）

本轮完成首启向导前端、入口接线和视觉验收；核心交付：

- **首启向导状态机** `src/ai/ai-first-run-setup.ts`：`offer / resume / configured` 三态决策（以"是否已有连接"为唯一配置事实），四条路径（API Key / 账号 / 本地模型 / 稍后）的退出与恢复语义表 `AI_FIRST_RUN_SETUP_PATH_SEMANTICS`，`deferAiFirstRunSetup` 推迟记录。
- **记录持久化** `src/ai/ai-first-run-setup-persistence.ts`：记录存 `ai-settings.json` app store 的独立 `firstRunSetup` key；显式 browser-local 与内存实现供 demo / 测试；读取失败 fail-open（最多向导重新提供一次），不影响任何连接事实。
- **离线演示 responder** `src/chat/pet-chat-demo-responder.ts`：本地确定性回复（FNV-1a 哈希选库）+ 情绪/动作建议（`local-rule` source），每条回复自带"【演示回复】"披露；零网络、零凭据。
- **演示模式挂载**（`pet-chat-bootstrap.ts`）：`requestDemoMode`（chat 窗口 `?demo=1`）仅对"持久化 ready 且零启用模型"生效；演示实例不接 conversationStore / attachmentStorage / titleGenerator，responder 以 `respond` 直注（构造上杜绝真实请求）；runtime status `demo`（"演示模式"）+ 预览角标"演示模式 · 本地离线回复"。
- **配置完成自动恢复**：演示实例订阅 settings store，出现启用模型即重建真实实例并保留输入草稿（`getDraftText` / `initialDraftText`，同样用于 ZP-2026-0084 恢复路径）。
- **入口接线**：quick-input 未配置（零连接）阻断态提供"开始配置"（`openPetConsoleWindow({section:'ai', aiSetup:'first-run'})`）与"试试演示模式"（`openPetChatWindow({demoMode:true})`）；console 导航事件与 URL 透传 `aiSetup=first-run`。

验证：`npm test` 286 文件、3247 例通过（1 skipped；新增首启向导交互回归）；`npm run build`、`npm run docs:check`、`npm run check:submodules` 和 `git diff --check` 通过。

- **首启向导 UI** `src/console/ai-settings.ts` / `ai-settings-panel.ts`：API Key、账号 / 套餐、本地 Ollama / LM Studio / llama.cpp、稍后设置四条路径；账号路径返回服务商认证选择，稍后路径写入 `defer()`。
- **平台 / 网络建议**：向导按浏览器预览、桌面端和离线状态给出最小下一步建议，不展示完整 Provider 矩阵。
- **入口与导入补配置**：桌宠设置、聊天配置、故事入口统一透传 `aiSetup=first-run`；带 AI 人设的套组导入成功通知提供“补充 AI 配置”动作。
- **视觉验收**：本地 WebView 在 `1100x760`、`820x620`、`560x420` 三档检查通过；窄屏由控制台主滚动区承载纵向内容，无横向溢出。

## 目标

让新用户安装后能理解“下一步怎么让桌宠开口”，并在没有 API Key 时仍能完成桌宠核心玩法的第一次体验，同时清楚区分演示回复和真实模型。

## 当前事实与入口

- [quick input](../../../src/bootstrap/quick-input-view.ts) 和 [chat bootstrap](../../../src/chat/pet-chat-bootstrap.ts) 在没有配置时直接阻断。
- 当前没有从主桌宠首屏进入 AI 设置的首启状态，也没有网络、本地模型或账号连接检查。
- 所有云端预设都需要用户自行准备 Key；本地预设要求用户自行安装和启动服务。

## 计划分步交付

1. 在首次打开聊天或首次启动时展示短向导：使用 API Key、连接支持的账号 / 套餐、本地 Ollama、稍后设置。
2. 根据平台和网络状态提供最小化推荐，不在首屏展示完整 Provider 矩阵。
3. 为无配置用户增加明确标记的离线演示路线，使用本地确定性回复和桌宠动作，不伪装为真实 AI。
4. 配置完成后自动回到原聊天入口，保留用户输入草稿，并提供一键重新检查。
5. 已配置用户不重复弹出向导；导入桌宠套组缺少本机凭据时显示本机补配置入口。

## 进度

- 2026-09-28 前端交付：步骤 1 的向导 UI 与四路径入口、步骤 2 平台 / 网络建议、步骤 5 桌宠首屏与套组导入补配置入口完成；步骤 3、4 继续沿用前一轮演示模式和自动恢复实现。三档 WebView 尺寸验收已完成。

## 验收标准

- [x] 全新安装从桌宠或聊天入口都能在 1 个明确入口进入配置向导。（桌宠设置、聊天配置、故事入口与 console `aiSetup=first-run` 均已接线）
- [x] 没有 Key 的用户能完成离线演示，并能清楚看到“演示模式”状态。（代码层：`?demo=1` / quick-input 演示入口 → 演示实例；runtime status `demo` + 预览角标 + 回复披露；bootstrap 测试覆盖）
- [x] API Key、账号连接、本地模型和稍后设置四条路径的退出与恢复语义明确。（状态机 + 向导交互 + 单测）
- [x] 配置完成后自动回到原入口；失败后草稿、错误原因和下一步动作保留。（bootstrap 订阅重建 + 草稿保留测试；原有 blocked 语义保留草稿）
- [x] 不影响已配置用户的多连接、会话选模和历史会话。（已配置用户忽略 `requestDemoMode`，演示只在零连接时生效；全量回归通过）
- [x] 三档 WebView 尺寸验收，`npm test`、`npm run build`、文档和子模块检查通过。（`1100x760`、`820x620`、`560x420` 视觉与溢出检查通过）

## 非目标、风险与回滚

- 不在本任务中承诺由 z-pet 代付模型费用；账号或托管入口必须有明确的服务归属和隐私说明。
- 演示模式不能偷偷切换为真实请求，也不能把演示历史混入真实聊天历史。
- 若暂时不能提供演示回复，向导仍需完成并提供可恢复的设置入口，不得显示伪造的“已连接”。

## 收尾记录（2026-10-02）

- 审核结论：验收通过，移入 `done/`。
- 审核依据：六项验收标准均已勾选；首启向导、离线演示、配置恢复和三档 WebView 视觉 / 溢出检查均有实现与测试记录，`npm test`、`npm run build`、`npm run docs:check` 和子模块检查均通过。
