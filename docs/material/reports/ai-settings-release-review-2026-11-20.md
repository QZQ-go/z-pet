# AI 设置发版前审查（2026-11-20）

审查与修复基于 z-pet 0.2.1 的 dev 工作区（基线提交 `278c5f91`）。本报告记录修复前的复现条件及修复后的双平台回执。

## 修复后验收

2026-11-20，macOS arm64 与 Windows x64 在包含本次修复的源码上直接执行 `npm run ops:ai-release-e2e`。两端各通过 16 个动作、443 项应用检查和 107 项编排检查，退出码均为 0。四个新增断言覆盖清除当前连接、重新读取配置、原生查找、同服务其他账号沿用旧共享 Key，以及重新填写 Key 后恢复。两端均使用隔离 profile、本机模拟服务与合成凭据。

| 平台 | 本机原始回执 | 结果 |
| --- | --- | --- |
| macOS arm64 | `local/e2e/ai-release-e2e/2026-11-20T14-46-58-134Z/report.json` | 随包 Pi SDK 1.5.2、Node 24.21.0 和 7/7/7 协议检查通过，另跑独立 AI 持久化冷启动门禁通过。 |
| Windows x64 | `local/e2e/ai-release-e2e/2026-11-20T14-47-31-261Z/report.json` | 在登录桌面会话执行，随包运行时、设置读写故障恢复及合成凭据扫描通过。 |

- 全量 Vitest 416 个文件，5943 项通过、1 项跳过。macOS Rust 库测试 717 项通过、17 项忽略。生产构建通过。
- 浏览器在 1100×760、820×620 和 560×420（DPR 1）验证，编辑器无横向溢出，两项保存操作均可点击。确认单模型协议保存后仍独立，切换 Kimi 后可刷新模型，两个服务的迁移说明可完整阅读。
- Anthropic 新连接默认 `claude-sonnet-4-6`，兼容现有 16 token 验证请求。Gemini 默认 `gemini-3.5-flash-lite`，备选 `gemini-3.8-flash`。原连接按已保存的模型选择载入。服务商协议检查使用项目锁定的 SDK 和模拟响应，未使用真实付费账号。
- 编辑器显式清除凭据会在本机对应连接留下无明文的清除标记。重新输入会替换该标记，备份时不会把旧共享 Key 导出到已清除的账号。回滚到不识别该标记的旧应用时，旧版仍可能回退到共享 Key。[凭据行为](../../architecture/ai/ai-credential-boundary.done.md)
- 以下审查表保留修复前的故障与验收条件；原始回执随本机验收目录保留。本轮验证针对 AI 设置及安装布局中的运行时，使用的工件为调试构建。

## 修复前的正式门禁与补充诊断

| 检查 | 结果 |
| --- | --- |
| AI 和设置定向 Vitest | 按 AI 模块目录和控制台文件名前缀 `ai-settings` 筛选，3 个并行 worker，48 个文件、661 项通过。 |
| 正式 macOS AI 发行门禁 | `npm run ops:ai-release-e2e` 在第一个应用动作前退出，报 `ai-release-runtime:manifest-contract-mismatch`。构建清单、worker 和 Rust 宿主均为协议 7，门禁及其测试夹具仍要求 6。 |
| 随包 Pi 自检 | 当前 debug .app 在隔离 HOME 执行 `--check-pi-runtime` 成功，SDK 1.5.2。 |
| 对齐版本的诊断复跑 | 仅在 Node 测试进程中把主协议期望值从 6 改为 7，将回执另存到诊断目录。维持其余校验，16 个动作、439 项应用检查、107 项编排检查全部通过。包含新建、仅保存、指定模型聊天、冷启动、跨窗口、备份与读写故障恢复。正式门禁仍是失败状态。 |

修复门禁时应对照当前随包协议更新期望值与测试夹具，并保留版本不匹配时拒绝通过的断言。[门禁代码](../../../ops/ai-release-runtime.mjs) · [worker](../../../ops/pi/agent.mjs) · [Rust 宿主](../../../src-tauri/src/commands/ai/pi_transport.rs) · [发行规则](../../ops/release-checklist.md)

本机原始回执分别位于 `local/e2e/ai-release-e2e/2026-11-20T14-21-22-335Z/report.json` 和 `local/e2e/ai-audit-protocol7-diagnostic/2026-11-20T14-26-50-825Z/report.json`。后者使用调整过期望值的诊断进程。两者均可随本机验收目录清理，以上表格保留各自结论。

## 修复前的高优先级问题

| 场景 | 触发与影响 | 修复验收 |
| --- | --- | --- |
| OpenRouter 官方预设首聊失败 | 内置预设保存后没有 API 根地址。模型发现会默认使用官方地址，测试和聊天却在发出请求前返回 `missing-base-url`。即使传入地址，Pi 的协议校验仍会拒绝该预设的 Responses 选项。 | 新建和已保存的官方预设都能完成发现、测试与首聊。逐一验证设置页对该服务提供的协议。[地址保存](../../../src/ai/ai-settings-store.ts) · [Rust 路由](../../../src-tauri/src/commands/ai/routing.rs) · [Pi 协议校验](../../../ops/pi/model-resolver.mjs) |
| 清除一个账号的 Key 会误删另一个账号依赖的 Key | 同一提供商的 A 有连接专用 Key，B 使用旧版共享 Key。在 A 的编辑器中选择清除 Key 后仅保存，B 的状态随之从已配置变成缺少凭据。 | 对两个连接分别检查保存后的凭据状态和请求身份，兼顾旧共享 Key 的读取回退与 A 的清除语义。[编辑保存](../../../src/console/ai-settings-configuration-save-flow.ts) · [原生删除](../../../src-tauri/src/commands/ai/credentials.rs) |
| 保存服务会把一个模型的协议写给其他模型 | 服务默认 Chat Completions，当前模型 A 单独使用 Responses，模型 B 跟随连接。打开编辑服务商并直接保存，B 也改走 Responses。只实现 Chat Completions 的服务此后无法为 B 响应。 | 用上述两模型配置只改服务名称并保存，B 仍走 Chat Completions，A 仍走 Responses。[服务表单](../../../src/console/ai-settings-form-dialog.ts) · [模型协议解析](../../../src/console/ai-settings-render-utils.ts) |
| Gemini 首配只推荐旧模型 | 浏览器实际打开添加表单时已选中 `gemini-2.5-flash`，另一个内置推荐是 `gemini-2.5-pro`。Google 已限制新项目使用，12 月 1 日将分别自动转到 3.5 Flash-Lite 和 3.8 Flash，并按新模型计费。 | 同步更新服务预设和底层默认值，用新项目验证推荐模型和当前 GenerateContent 请求。已有用户的主动选模应独立处理。[服务预设](../../../src/ai/ai-service-preset-catalog.ts) · [底层默认值](../../../src/ai/ai-provider-catalog.ts) · [Google 迁移公告](https://aistudio.google.com/docs/changelog#11-02-2026) · [Google 对新项目可用性的答复](https://discuss.ai.google.dev/t/does-existing-gemini-2-5-flash-access-survive-a-billing-account-change/201155/3) |
| Anthropic 首选模型临近退役 | 新建默认的 `claude-sonnet-4-5` 已弃用，官方退役日期为 11 月 30 日，含无日期别名。 | 更新两处新建默认值，验证替代模型的 Messages 请求和探测。单独提示已保存旧模型的用户。[服务预设](../../../src/ai/ai-service-preset-catalog.ts) · [底层默认值](../../../src/ai/ai-provider-catalog.ts) · [Anthropic 退役表](https://platform.claude.com/docs/en/about-claude/model-deprecations) |

## 模型管理与诊断

| 场景 | 复现结果 | 修复验收 |
| --- | --- | --- |
| 刷新模型列表后保存 | 手动填写模型视觉、工具、token 上限并选为图像理解模型。刷新只提供 ID 的远端目录，再保存，手填能力及图像理解选择一起丢失。 | 缺省远端字段保留已配置值，图像理解仍可使用。[目录刷新](../../../src/console/ai-settings-model-discovery-controller.ts) · [字段合并](../../../src/console/ai-settings-model-manager-interactions.ts) |
| 本地模型名和上游 ID 不同 | 原生探测按上游 ID 返回，设置层按本地 ID 匹配，成功也无法落到对应模型。批量验证会中止并误报其他窗口修改。 | 用相同上游 ID 的不同本地成员分别测试，各自收到自己的结果。[探测参数与回执](../../../src/ai/ai-tauri-connection-test-runner.ts) · [保存与验证](../../../src/console/ai-settings-configuration-save-flow.ts) |
| 添加表单中途从 DeepSeek 切换到 Kimi | 新连接保留 DeepSeek 禁用远端发现的策略，保存后无法刷新 Kimi 模型。 | 切换服务后，保存及重开均使用新预设的发现策略。[表单草稿与预设切换](../../../src/console/ai-settings-panel.ts) |
| 模型目录地址返回登录网页 | 本地 HTTP 服务分别返回 200 HTML 与合法的空目录，Rust 对两者都记刷新成功、零模型并更新时间。 | 无效响应显示可操作的错误，合法空目录继续表示刷新成功。[目录响应解析](../../../src-tauri/src/commands/ai/discovery.rs) |

## OpenBitFun 对照与覆盖范围

对照 11 月 16 日发布的 OpenBitFun v1.0.11，固定提交 `453b507b19543c55e8974f113667616250b71f0c`。添加模型、跨服务模型池、独立默认模型、逐模型测试与启停、保存后顺序验证，这些共同流程在 z-pet 都有对应入口。z-pet 的“仅保存”在本次原生回环测试中产生零次供应商请求。本轮优先级集中于配置写回与真实请求路由。[上游发行版](https://github.com/openBitFun/OpenBitFun/releases/tag/v1.0.11) · [模型池](https://github.com/openBitFun/OpenBitFun/blob/453b507b19543c55e8974f113667616250b71f0c/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L4965-L5002) · [上游验证流程](https://github.com/openBitFun/OpenBitFun/blob/453b507b19543c55e8974f113667616250b71f0c/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L2264-L2297)

z-pet 核查使用浏览器空池场景、生产设置控件与内存配置、Rust 路由、回环服务和 macOS arm64 debug WebView。供应商模型生命周期按 11 月 20 日官方资料核对。最初的审查未运行 Windows 工件，修复后的 Windows 结果见上表。真实收费账号与 OpenBitFun 安装包体验未在本轮实测。
