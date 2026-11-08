# Pi Anthropic / Gemini 图片切片验收

日期：2026-10-22（Asia/Shanghai）。关联 [ZP-2026-0129](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md) / [ZP-2026-0036](../../tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md)。

## 结论与范围

本轮完成 **P3 图片消息契约与跨层传递**的真实回执补验。anthropic / gemini 预设的图片聊天经 v6 worker 契约（user 消息 `parts`）→ Pi 公开 Messages / GenerateContent SDK 到达真实 provider，模型准确描述测试图内容，证明图片未被静默降级。openai 家族与 openai-compatible 单模型 A/G 覆盖的图片仍走 native / genai；未修改用户默认连接或凭据存储；未推送或发行；Windows x64 工件未验收，两份任务保持 doing。

真实请求由构建产物 worker（`src-tauri/resources/pi`）加私有 Node 24.21 sidecar 驱动，走 OpenCode Go 网关原生协议端点（`/inference/go/anthropic/v1` 与 `/inference/go/google/v1beta`），与 10-20 文本切片同形态；官方 `api.anthropic.com` / `generativelanguage.googleapis.com` 端点仍未实测。真实回执不等于 WebView GUI 全链路证据。

## 版本与方法

- 源码为 2026-10-22 工作区（图片契约改动未提交前验证）；Pi AI / Agent Core 1.3.0；私有 Node 24.21.0；chat protocol 6。
- 用户授权使用 OpenCode Go 订阅 key（运行时从用户私人凭据笔记读取，经 stdin 交给 worker；key 不进入 argv、仓库、报告）。出站预算 `maxOutputTokens=128`，全部工具关闭；上限是出站预算，不等于实耗。
- 测试图为合成 128×64 PNG（左半橄榄 `rgb(128,128,0)`、右半蓝紫 `rgb(138,43,226)`，197 字节）；空间 + 不常见颜色组合无法在未看到图片的情况下答对。判分：回复须同时含左侧颜色（橄榄/olive/黄绿）与右侧颜色（紫/purple/violet）。
- stdout / stderr 内存检查不含 key；诊断正文中的图片 payload 均以 `{"omitted":true,"reason":"image-content"}` 形态出现。

## 真实请求结果（有效图）

| 路线 | 模型 / 出站预算 | 终态 | 耗时 | 回复摘要 |
| --- | --- | --- | --- | --- |
| anthropic | `claude-haiku-5-5` / `max_tokens=128` | `completed`，13 个 text-delta，exit 0 | 3,933 ms | “左边色块是**橄榄色**（暗黄绿色），右边色块是**紫色**（偏蓝的紫罗兰色）” |
| gemini | `gemini-4-argon-contributor` / `maxOutputTokens=128` | `completed`，HTTP 200，`rawStopReason=STOP`，exit 0 | 17,134 ms | 首次成功回复完整指出左侧橄榄绿（`#808000`）、右侧紫色（DarkViolet），有效图复测同样 `completed` |

两次成功均为唯一终态、终态后无帧、零工具调用、无 secret 泄漏；请求体诊断显示 anthropic 消息含 image block（省略显示）、gemini 含 `inlineData` part（省略显示），system prompt 正常进入。

## 过程发现与处置

1. **仓库测试图 fixture 已损坏**：`genai_transport/tests.rs` 的 `OLIVE_VIOLET_PNG_BASE64` 解码为 415 字节（声明 277），IDAT CRC 错误且 IDAT 后有垃圾字节；`#[ignore]` 的 live 测试因此当前必然失败。已用重新生成的有效 PNG（同构图，197 字节，全 chunk CRC 正确）替换并修正 `size_bytes`。
2. **Go 网关 anthropic 路径对损坏图片的拒绝**：坏图触发 HTTP 400 `invalid_request_error: "Upstream request failed: Could not process image"`，worker 归一为 `provider-unavailable` + status 400，无泄漏——错误路径行为符合契约。gemini 路径在坏图下仍返回了正确的颜色描述（网关/上游容忍了损坏数据），不能据此放宽本地校验。
3. **Cloudflare IPv6 偶发连接超时**：多次尝试中出现 10 秒 `ConnectTimeoutError`（仅尝试 IPv6 地址），重试即恢复；属本机网络抖动，不是本切片缺陷，报告保留现象备查。

出站请求计数（含失败尝试）：anthropic 4×400（坏图）+ 1×成功；gemini 1×成功（坏图，网关容忍）+ 1×网络失败 + 1×成功（有效图）。

## 接管、删除与保留

| 分类 | 本轮结果 |
| --- | --- |
| 接管 | anthropic / gemini 预设的图片聊天经 Pi worker（`supports_chat_request` 门控）；v6 `parts` 契约与图片预算（≤4 张、base64 ≤8 MiB/张、文本帧 512 KiB 不含图片数据）；worker 诊断图片省略 |
| 删除 | 无生产代码删除；native anthropic / gemini / genai 图片路线保留为未迁移路线与回滚 |
| 保留旧调用者 | openai 家族图片、openai-compatible 单模型 A/G 覆盖、`ai-sdk-adapter-fallback`、assistant 任务（文本门控）继续原路线 |
| 修复 | 仓库 olive/violet PNG fixture 损坏（见上） |

## 工程与工件验证

- worker 定向（含新增图片契约 34 项）：anthropic-gemini 34 项、worker-input 19 项、diagnostics 16 项等，`ops/pi` 全量 20 文件 / 436 项通过。
- 完整 `npm test`：362 文件、4,773 项通过、1 项跳过；`npm run build`（含 build:pi 重建 worker、tsc、Vite）通过，保留既有大 chunk 提示。
- 完整 `cargo test`：580 通过、13 忽略、0 失败（含 pi_transport 38 项图片路由 / 投影 / 预算回归与 genai_transport fixture 修复后 25 项）。
- `npm run docs:check`、`git diff --check` 通过。

## 遗留

- 官方 Anthropic / Google 账号端点、Windows x64 工件、WebView 级 A/G 图片 GUI 验收未做。
- openai 家族图片路线迁移、openai-compatible 单模型 A/G 覆盖、旧 native / genai / AI SDK 退役按 0129 后续切片推进。
- 本机到 Cloudflare 的 IPv6 偶发超时如再影响验收，考虑在宿主侧记录重试策略，不在 worker 内自动重试。
