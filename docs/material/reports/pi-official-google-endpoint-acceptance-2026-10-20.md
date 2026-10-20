# Pi 官方 Google 端点验收（AI Studio 免费层）

日期：2026-10-20（Asia/Shanghai）。关联 [ZP-2026-0129](../../tasks/doing/ZP-2026-0129-ai-upstream-runtime-convergence.md)。

## 结论与范围

本轮用 AI Studio 免费层 key 完成 **Google 官方端点**（`generativelanguage.googleapis.com`）的真实图片回执：gemini 预设的图片聊天经 v6 worker 契约 → Pi 公开 GenerateContent SDK 到达官方端点，模型准确识别合成图左右色块（橄榄 / 紫），唯一终态 `completed`、exit 0、无泄漏。此前该路线只有 Go 网关原生协议路径的回执，官方端点未实测。

同时发现两项与 Go 网关形态不同的差异，二者均与既有 native 行为一致或属上游 SDK 限制：

1. **baseUrl 必须携带版本路径**：Pi 的 google 适配器假设 `model.baseUrl` 已含版本段（`apiVersion=""`），官方根域（无 `/v1beta`）会被拼成缺版本段的路径并收到 Google 前端的空 404。native 时代同样要求 `/v1beta`（`GEMINI_GENERATE_CONTENT_BASE_URL`），生产默认（用户留空 baseURL）由 Rust `normalize_gemini_generate_content_base_url` 提供带版本默认值，因此**不是 Pi 迁移回归**；用户手填官方根域会 404，属既有配置要求。
2. **16-token probe 对默认思考的 Gemini 3.x 无法产出文本**：官方 Gemini 3.x 默认开启思考，16 token 出站预算被 thoughts token 吃满（`MAX_TOKENS`、无 assistant 文本、17.8 s），z-pet 按既有语义正确判失败（不把 reasoning-only 当成功）。根因是 Pi 1.3.0 google 适配器在 `thinking.enabled=false` 时不发送 `thinkingConfig`，无法真正关闭思考；curl 已证明官方端点支持 `thinkingConfig.thinkingBudget=0` 完全关闭（STOP、正常文本、无 thoughts）。Pi 最新版仍为 1.3.0，无升级路径。聊天路线（128 token）不受影响。

未修改生产代码，未推送；未改用户默认连接；key 不进入 argv、仓库与报告。

## 凭据、项目与出口

- 在 AI Studio（ego 浏览器，日本出口）新建免费层项目 `z-pet-audit`（gen-lang-client-0232602131 / 990357480230）并创建新 API key（AQ. 前缀）；key 仅存本机 `~/.zpet-audit/`（0600），不入库。
- 账号原有项目 `Banana`（gen-lang-client-0889739662）为付费层级且预付款耗尽（HTTP 402），其“不受限制”旧 key 自 2026-06-19 起已停用（空 404），未用于验收。
- Gemini API 不支持香港 / 中国大陆出口；验收期间使用日本节点，完成后恢复原香港节点。

## 方法与真实回执

- 基线：HEAD `3eef1114`（2026-10-20 23:36）加当时工作区未提交修改；`npm run build:pi` 重建构建产物 worker（Pi 1.3.0，36 包，12.85 MB）；私有 Node 24.21.0；chat protocol 6。
- 测试图：合成 128×64 PNG（左半橄榄 `rgb(128,128,0)`、右半蓝紫 `rgb(138,43,226)`，197 字节），判分须同时指出左侧橄榄（黄绿）与右侧紫。
- 请求：`gemini-3.5-flash`（官方 `modelVersion` 回报 `gemini-3.6-flash`）、`maxOutputTokens=128`、工具全关、baseUrl `https://generativelanguage.googleapis.com/v1beta`（生产等价形态，见差异 1）。

| 路线 | 模型 / 出站预算 | 终态 | 耗时 | 回复摘要 |
| --- | --- | --- | --- | --- |
| gemini 官方端点 | `gemini-3.5-flash` / `maxOutputTokens=128` | `completed`，2 个 text-delta，exit 0 | 3.8 s | “左边：橄榄绿（或黄绿）\n右边：紫色” |

唯一终态、终态后无帧、零工具调用；stdout / stderr 内存检查不含 key。

## 差异发现细节

### 1. 官方根域 baseUrl 的空 404

- 根域请求 → `404`、`content-length: 0`、`content-type: text/html`、`server: scaffolding on HTTPServer2`（Google 前端基础设施，非 API JSON 错误）。
- Pi `google-generative-ai.js`：`if (model.baseUrl) { httpOptions.baseUrl = model.baseUrl; httpOptions.apiVersion = ""; }`。
- native 对照（`12e8a9d2^`）：`GEMINI_GENERATE_CONTENT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"`，URL 拼装 `{base}/models/{model}:streamGenerateContent?alt=sse`；Rust `normalize_gemini_generate_content_base_url` 仍在生产路径提供该默认值。

### 2. probe 16-token 与 Gemini 3.x 默认思考

- probe 实跑（构建产物 worker）：35 s `operation-timeout`；源码版 `runTurn` 复现：`provider.response status 200, elapsedMs 17757`、`stopReason length / MAX_TOKENS`、`hasAssistantText false`、`reasoningApplied "off"` → `missing-final-text`。
- curl 对照（同一 key、官方端点）：
  - `maxOutputTokens=16` 默认 → `MAX_TOKENS`，`thoughtsTokenCount 13`，无文本；
  - `thinkingConfig.thinkingBudget=0` → `STOP`，输出 `ok`，无 thoughts（证明可完全关闭）；
  - `thinkingConfig.thinkingLevel="low"` → 仍 13 thoughts，`MAX_TOKENS`。
- Pi 适配器：`if (options.thinking?.enabled && model.reasoning)` 才注入 `thinkingConfig`；`thinking.enabled=false`（probe 的 `reasoning:"off"` 经 clamp 后）不发送任何关闭配置，服务端保持默认思考。

## 遗留与选项

- probe 对官方 Gemini 3.x 的修复选项（需产品 / 上游决定）：上游修复（`enabled=false` 时发送 `thinkingBudget:0`，Pi 尚无新版本）；或 z-pet 侧对该类模型放宽 probe 出站预算（改变 16-token 语义，需明确批准）；或记录为已知限制。
- Windows x64 实机、openai 家族图片与单模型 A/G 覆盖真实回执、官方 Anthropic 端点（需充值，已暂缓）仍未完成。

## 工程与工件

- 未改生产代码与测试；`npm run build:pi` 重建 worker 产物；本轮临时驱动脚本仅存在于本机 `/tmp`，不入库。
- 报告不含 key、请求体原文与原始回执文件；原始输出仅在本机 `/tmp/zpet-audit/`（临时，可清理）。
