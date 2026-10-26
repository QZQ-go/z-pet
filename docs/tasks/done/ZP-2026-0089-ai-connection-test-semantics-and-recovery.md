ID: ZP-2026-0089
Kind: feature
Priority: P1
Title: AI 连接测试语义、费用提示与失败恢复
Owner: qzq
Created: 2026-09-27
Updated: 2026-10-11
Scope: ai, console, chat, diagnostics
Source: 2026-09-27 AI 模型配置开源发行审计
Depends-On: ZP-2026-0084, ZP-2026-0087, ZP-2026-0088
Related: ZP-2026-0026, ZP-2026-0035, ZP-2026-0113

# AI 连接测试语义、费用提示与失败恢复

## 目标

让用户理解“配置已保存”“连接已检查”“模型可用于聊天”是三个不同状态，减少真实请求、错误模型和限流造成的误判。

## 当前交接摘要（2026-10-10）

已完成实现与维护者验收：契约、runner 修复与控制台接线已落地；SDK fallback probe 的费用封顶与排空超时（`maxOutputTokens` 请求级上限、30s 超时按 `request-timeout` 上报）已由单测和发行级隔离 E2E 复放。真实 Provider、跨平台发行和原生故障注入仍由 0093 的范围与未覆盖清单承接。

2026-10-10 原生 Responses 的独立缺口由 [ZP-2026-0113](../done/ZP-2026-0113-native-responses-connection-probe-contract.md) 补齐并通过 macOS 隔离 WebView 验收：每个候选请求发送 `max_output_tokens: 16`，有界读取正文，要求合法终态与非空 assistant 文本。该能力不计为本任务 SDK fallback 修复的交付；原生 Responses 的后续边界由 0113 与 0093 承接。证据见 [验收报告](../../material/reports/native-responses-probe-acceptance-2026-10-10.md)。

## 当前事实与入口

- [连接测试语义契约](../../../src/ai/ai-connection-test-semantics.ts)（ZP-2026-0089 新增）统一回答三件事：probe 风险披露、连接验证状态、失败修复方向。全部输入输出保持脱敏。
- SDK test runner（ai-sdk-connection-test-runner，已随 ZP-2026-0129 的 WebView AI SDK 执行器退役删除）消费流到终态再判定成功；流式首块之后立即失败不再被上报为成功。probe 同时以请求级 `maxOutputTokens: 16` 封顶（`AiTextStreamRequest.maxOutputTokens` 透传到 AI SDK），并以 `AI_CONNECTION_TEST_SDK_PROBE_TIMEOUT_MS`（30s）限制排空时间，超时按 `request-timeout` 上报。这里的终态与预算修复不覆盖独立的 Rust 原生 Responses probe。
- [save flow](../../../src/console/ai-settings-configuration-save-flow.ts) 保持“先保存后测试，失败不回滚、不禁用连接”；测试结果经 `recordConnectionTest(configurationId, result, expectedRevision)` 写入，保存（模型 / 地址 / 协议 / Key 伴随变更）递增 `testRevision` 并清除旧记录，版本不符的结果丢弃。
- 连接卡片测试状态行消费 [verification 契约](../../../src/console/ai-settings-configuration-card.ts)：已保存 · 待填写 API Key / 未验证 / 已验证 / 最近测试失败（凭据不可读由 readiness 与契约支持，见下）。
- 连接表单页脚与卡片测试按钮 tooltip 在触发前披露真实请求 / 额度 / 限流风险；触发时 toast 重复披露（[form dialog](../../../src/console/ai-settings-form-dialog.ts)、[panel](../../../src/console/ai-settings-panel.ts)）。
- 失败指引统一来自 recovery 契约（[diagnostics](../../../src/console/ai-settings-diagnostics.ts)）：每条失败映射到一个主要修复方向（API Key / API 地址 / 模型 / 账号权限 / 协议兼容模式 / 网络服务状态），并进入诊断详情与复制摘要。

## 计划分步交付

1. 将保存、检查凭据、模型发现、发送测试消息拆成明确动作和状态。
2. 优先使用 provider 支持的廉价 capability / models probe；必须生成时明确显示可能消耗额度。
3. 测试结果绑定 provider、endpoint、model、apiFormat、credential ref 和配置 revision。
4. 测试失败后保留草稿并给出字段级修复动作，不把失败连接伪装成已验证。
5. 让聊天 readiness 保持“配置完整即可尝试”，但在首条真实消息前显示未验证提示。

## 验收标准

- [x] 用户能区分“已保存 / 未验证 / 已验证 / 最近失败 / 凭据不可读”。契约与卡片覆盖前四态（`ai-connection-test-semantics.test.ts`、`ai-settings-panel.test.ts`）；“凭据不可读”由契约支持并由聊天 readiness 以 blocked+可重试表达，卡片同步凭据检查只有 configured/missing，异步不可读状态的卡片展示留给 0091 的连接列表状态聚合。
- [x] 测试不会因为仅收到流开始就忽略后续立即失败。`ai-sdk-connection-test-runner.test.ts`「reports failure when the stream errors right after the first chunk」。
- [x] 费用、限流和真实请求风险在触发前可见。表单页脚常驻披露 + 卡片测试按钮 tooltip + 触发 toast（`ai-settings-panel.test.ts`「discloses the real-request, quota and rate-limit risk before triggering a test」）。
- [x] 编辑模型、地址、Key 或协议后旧测试结果立即失效。store 每次保存递增 `testRevision`、清除旧记录并拒绝旧版本写入（`ai-settings-store.test.ts`「invalidates the recorded test after editing the …」与既有 revision 测试；面板级经“编辑并仅保存回到未验证”覆盖）。
- [x] 失败信息能定位到 Key、地址、模型、权限、协议或网络中的一个主要修复方向。`resolveAiConnectionFailureRecovery` 全错误类别映射测试 + 诊断详情 / 复制摘要 / toast 建议接线。

## 非目标、风险与回滚

- 不能保证 probe 能证明完整桌宠动作能力；需要把文本可用、图片可用、工具可用分开表达。
- 保留现有“测试失败不自动禁用连接”的产品决策，但必须让未验证状态可见。
- 当前所有路线的连接测试都是最小生成 probe（固定一句话）；SDK fallback 请求级 `maxOutputTokens` 16、排空时限 30s；native 路线使用各协议 16 token 请求预算，每个候选 HTTP 请求时限 10s。原生 Responses 的预算和合法终态 + assistant 文本判定独立来自 ZP-2026-0113，预算包含 reasoning、不保证可见 token 数量或实际账单；本任务只交付 SDK fallback 终态修复。Messages / GenerateContent 当前仍只按成功状态码判定，不能将非流式等同于生成终态校验。廉价 `/models` probe 只用于模型发现，不能证明所选模型可生成，因此未作为连接测试终态证据。契约以 `AiConnectionTestProbeKind` 预留免生成 probe 扩展。
- 控制台 UI 改动限于契约接线（表单页脚披露行、卡片状态标签 / tooltip、触发 toast 文案），未改布局与 CSS；未做视觉 QA 截图（无布局变更，jsdom 断言覆盖文案存在性）。0091 重构连接列表时应直接消费 verification / recovery 契约。
- 发行级 loopback E2E（真实安装、跨窗口、流式首块后失败的端到端复放）归 [ZP-2026-0093](../verifying/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md)。

## 证据与回执

- 实现 commit：`9b305955`（commit message 含 ZP-2026-0089）；2026-09-29 补强（SDK probe 费用封顶与排空超时）暂以未提交工作区改动形式等待阶段审核授权后提交。
- 相关测试：`src/ai/ai-connection-test-semantics.test.ts`（16 例）、`src/ai/ai-settings-store.test.ts`、`src/console/ai-settings-panel.test.ts`（当时的 `ai-sdk-connection-test-runner.test.ts` / `ai-sdk-text-stream-runner.test.ts` 已随 ZP-2026-0129 的 SDK 执行器退役删除）。
- 2026-09-29 全量门禁：`npm test` 288/288 文件通过（3287 通过 + 1 跳过，此前基线失败的 `ops/pi/build-runtime.test.mjs` 在依赖可解析后通过）；`npm run build`（含 `build:pi`、tsc、vite）通过；`npm run docs:check` 通过，`docs:index` 已同步。
- `npm run check:submodules` 在本 worktree 无法通过：`tools/z-pet-tool` 子模块未在 `.worktrees/zp-2026-0089` 内检出（空目录，`git submodule status` 前缀 `-`），checker 的 `git -C` 上溯到父仓库产生误报。本任务未改动子模块指针（gitlink 仍为 `4f1938b9`），该项由交付 agent 在子模块可用环境中复核。

## 收尾记录（2026-10-10）

- 维护者复验：`npm test` 333 个文件、4190 通过 / 1 跳过；`npm run build`、`npm run docs:check` 通过；连接测试相关 8 个测试文件 237 项通过。
- 发行级复放：`npm run ops:ai-release-e2e` 在 macOS arm64 隔离 WebView 通过，`fresh` 6/6、`configure` 238/238、`restart` 23/23、`cross-window` 6/6、`backup` 7/7、`connection-entry` 46/46、`cleanup` 3/3；fixture 观察、旧凭据拒绝、无鉴权不发送 Authorization、Responses 预算 / 超时和报告 / 隔离目录 secret 扫描均通过。脱敏报告保留于 `local/e2e/ai-release-e2e/2026-10-10T15-56-34-358Z/`。
- 本次验收使用 debug WebView 和合成 loopback，不代表真实 Provider、Windows / Linux、安装器或原生持久化故障注入；这些边界由 `ZP-2026-0093` 继续记录。
