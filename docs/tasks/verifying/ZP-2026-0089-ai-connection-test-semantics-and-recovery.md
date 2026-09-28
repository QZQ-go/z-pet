ID: ZP-2026-0089
Kind: feature
Priority: P1
Title: AI 连接测试语义、费用提示与失败恢复
Owner: qzq
Created: 2026-09-27
Updated: 2026-09-28
Scope: ai, console, chat, diagnostics
Source: 2026-09-27 AI 模型配置开源发行审计
Depends-On: ZP-2026-0084, ZP-2026-0087, ZP-2026-0088
Related: ZP-2026-0026, ZP-2026-0035

# AI 连接测试语义、费用提示与失败恢复

## 目标

让用户理解“配置已保存”“连接已检查”“模型可用于聊天”是三个不同状态，减少真实请求、错误模型和限流造成的误判。

## 当前交接摘要（2026-09-28）

已完成实现与本地验证，进入 verifying：契约、runner 修复与控制台接线已落地并附单测 / 集成测试；等待人工验收与 0093 的发行级 E2E。剩余事项见“非目标、风险与回滚”。

## 当前事实与入口

- [连接测试语义契约](../../../src/ai/ai-connection-test-semantics.ts)（ZP-2026-0089 新增）统一回答三件事：probe 风险披露、连接验证状态、失败修复方向。全部输入输出保持脱敏。
- [SDK test runner](../../../src/ai/ai-sdk-connection-test-runner.ts) 消费流到终态再判定成功；流式首块之后立即失败不再被上报为成功（native 测试本就是非流式最小请求，无此问题）。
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
- 当前所有路线的连接测试都是最小生成 probe（固定一句话、native 输出上限 16 token）；廉价 `/models` probe 只用于模型发现，不能证明所选模型可生成，因此未作为连接测试终态证据。契约以 `AiConnectionTestProbeKind` 预留免生成 probe 扩展。
- 控制台 UI 改动限于契约接线（表单页脚披露行、卡片状态标签 / tooltip、触发 toast 文案），未改布局与 CSS；未做视觉 QA 截图（无布局变更，jsdom 断言覆盖文案存在性）。0091 重构连接列表时应直接消费 verification / recovery 契约。
- 发行级 loopback E2E（真实安装、跨窗口、流式首块后失败的端到端复放）归 [ZP-2026-0093](../proposed/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md)。

## 证据与回执

- 实现 commit：见本任务分支 `ai/zp-2026-0089-connection-recovery`（commit message 含 ZP-2026-0089）。
- 相关测试：`src/ai/ai-connection-test-semantics.test.ts`（16 例）、`src/ai/ai-sdk-connection-test-runner.test.ts`（5 例）、`src/ai/ai-settings-store.test.ts`（37 例）、`src/console/ai-settings-panel.test.ts`（86 例）。
- 全量验证：`npm test` 287/288 文件通过；唯一失败 `ops/pi/build-runtime.test.mjs` 为基线提交上已存在的 Pi 运行时依赖锁定问题（`@earendil-works/chord@0.85.1` 待 review/lock），与本任务无关。`npx tsc && npx vite build` 通过；`npm run build` 的 `build:pi` 步骤在无外网环境因 Node sidecar 下载超时无法执行，属环境限制。
