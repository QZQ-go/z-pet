# Pi openai 家族图片与单模型 A/G 覆盖真实回执验收

日期：2026-10-20（Asia/Shanghai）。关联 [ZP-2026-0129](../../tasks/doing/ZP-2026-0129-ai-upstream-runtime-convergence.md)。

## 结论与范围

本轮完成 **openai 家族图片**与 **openai-compatible 单模型 A/G 覆盖**的真实 provider 回执补验，并在验收中发现、修复一处退役回归：**单模型 A/G 覆盖在 10-20 默认切换到 Pi 后被 worker 与前端绑定层误判 `unsupported-api` 拒绝，请求不出站**（详见下节）。修复后六条真实请求全部通过：两条 openai 协议图片（chat-completions / responses）、两条 A/G 覆盖图片、两条 A/G 覆盖 16-token probe。

真实请求由构建产物 worker（`src-tauri/resources/pi`，`npm run build:pi` 重建于修复后）+ 私有 Node 24.21.0 驱动，chat protocol 6 / operation protocol 7：

- openai 家族图片：`openai-compatible + openai-chat-completions` 走 OpenCode Go 网关（`https://opencode.ai/inference/go/openai/v1`，`deepseek-v4.1-flash`）；`openai-compatible + openai-responses` 走 ICU 中转（`https://tokenadvent.com/v1/responses`，`gpt-5.6-sol`）。
- 单模型 A/G 覆盖：`custom-openai-compatible` 连接 + 模型级协议覆盖，走 Go 网关原生协议端点（`/inference/go/anthropic/v1`、`/inference/go/google/v1beta`）。
- 官方 `api.openai.com` 端点未实测（与官方 Anthropic / Google 端点同口径暂缓）；真实回执不等于 WebView GUI 全链路证据。

未修改用户默认连接或凭据存储；key 运行时从用户私人凭据笔记读取，经 stdin 交给 worker，不进入 argv、仓库与报告。

## 缺陷：单模型 A/G 覆盖退役回归（已修复）

**现象**：用户在设置面板为 `openai-compatible` 类连接的某个模型显式选择「Anthropic Messages」或「Gemini GenerateContent」兼容模式（`ai-settings-form-dialog.ts` 对 `providerId === "openai-compatible"` 的连接渲染这两个模型级选项）后，聊天 / 标题 / 连接测试全部失败。

**根因**：三处判定不一致，10-20 默认切换时只对齐了 Rust 侧。

| 判定点 | openai-compatible + A/G 覆盖 | 结论 |
| --- | --- | --- |
| 设置 UI（模型级兼容模式） | 提供 A/G 选项并允许保存 | 产品可见可配 |
| Rust `supports_route` | 放行并路由到 Pi worker | 与 UI 一致 |
| worker `resolveModelRoute` / `isApiCompatible`（带 preset） | `unsupported-api`，请求不出站 | **不一致（缺陷）** |
| 前端 `resolveAiProviderBinding` / `isSupportedApiFormat` | `unsupported-api` | **不一致（缺陷）** |

worker 与前端绑定层把「连接级协议」的判定（只放行 OpenAI 两种格式）错误地套用到模型级覆盖的最终 `apiFormat` 上；`custom-openai-compatible` 等 preset 的绑定 `api` 为 `openai-completions`，精确匹配失败。

**修复**（对齐 Rust `supports_route` 与 UI 语义，保留品牌预设协议隔离）：

- `ops/pi/model-resolver.mjs`：`isApiCompatible` 增加 `providerId` 参数，`openai-compatible` 连接接受全部四种 wire format；`openai` / `anthropic` / `gemini` 品牌预设仍拒绝跨协议覆盖。
- `src/ai/ai-provider-bindings.ts`：`isSupportedApiFormat` 同样按 `providerId` 放行。
- 测试：`ops/pi/model-resolver.test.mjs`（custom-openai-compatible / deepseek / opencode-go × A/G 覆盖放行 + 品牌预设仍拒绝）、`src/ai/ai-provider-bindings.test.ts`（同语义）、`src-tauri/src/commands/ai/pi_transport/tests.rs` 新增 loopback 测试 `bundled_single_model_ag_overrides_share_the_compatible_connection_route`（chat + probe 经真实打包 worker 出站到 loopback，断言最终 URL `/v1/messages`、`/v1beta/models/{id}:streamGenerateContent`、`x-api-key` / `x-goog-api-key`、预算 8192 / 16、probe 无 thinking 字段）。

## 方法与真实回执

- 基线：HEAD `12e8a9d2` 加本轮修复（提交前）；Pi AI / Agent Core 1.3.0；私有 Node 24.21.0；`ZPET_CHAT_DIAGNOSTICS=detailed` 采集 worker 诊断（图片 payload 双侧省略）。
- 测试图：合成 128×64 PNG（左半橄榄 `rgb(128,128,0)`、右半蓝紫 `rgb(138,43,226)`，278 字节，全 chunk CRC 正确）；判分须同时指出左侧橄榄（黄绿）与右侧紫。
- 出站预算：图片聊天 1024 token（见过程发现 1）；probe 固定 16 token；全部工具关闭；唯一终态、exit 0、stdout/stderr 全文无 key 泄漏（含诊断行）。

| # | 路线 | 模型 / 端点 | 终态 | 耗时 | 回复摘要 |
| --- | --- | --- | --- | --- | --- |
| 1 | openai-compatible + openai-chat-completions + 图片 | `deepseek-v4.1-flash` / Go 网关 `/inference/go/openai/v1` | `completed`，HTTP 200，4 text-delta，exit 0 | 4.1 s | 「左半：橄榄绿，右半：紫色」 |
| 2 | openai-compatible + openai-responses + 图片 | `gpt-5.6-sol` / ICU `tokenadvent.com/v1/responses` | `completed`，HTTP 200，exit 0 | 2.5 s | 「橄榄绿，紫色」 |
| 3 | 单模型 anthropic-messages 覆盖 + 图片 | `claude-haiku-5-5` / Go 网关 `/inference/go/anthropic/v1` | `completed`，HTTP 200，exit 0 | 3.9 s | 「左半：橄榄色（暗黄绿色）\n右半：紫色」 |
| 4 | 单模型 gemini-generate-content 覆盖 + 图片 | `gemini-4-argon-contributor` / Go 网关 `/inference/go/google/v1beta` | `completed`，HTTP 200，exit 0 | 15.2 s | 「左半：橄榄绿（或黄绿色）\n右半：紫色」 |
| 5 | 单模型 anthropic-messages 覆盖 probe | `claude-haiku-5-5`，16-token 无工具固定 prompt | `operation-result: completed / hasAssistantText` | 3.4 s | — |
| 6 | 单模型 gemini-generate-content 覆盖 probe | `gemini-4-argon-contributor`，同上 | `operation-result: completed / hasAssistantText` | 12.9 s | — |

四条图片回复均准确识别左右色块（空间 + 不常见颜色组合无法在未看到图片时答对），证明 image parts 经 v6 契约真实到达各协议（openai `image_url` / `input_image`、anthropic base64 block、gemini inlineData）。请求 1 的诊断显示出站 `POST https://opencode.ai/chat/completions`；请求 5 / 6 证明连接测试路径对 A/G 覆盖同样可用（修复前该路径直接 `unsupported-api`）。

## 过程发现与处置

1. **128-token 预算对 reasoning 模型不足**：`deepseek-v4.1-flash` 为 reasoning 模型，128 token 被思考 token 耗尽（`stopReason: length`、无 assistant 文本、`missing-final-text` 判失败）。图片聊天回执改用 1024 出站预算后成功；probe 语义不变（16 token，非 reasoning 模型路线）。这是预算配置选择，不是协议缺陷。
2. **worker 输入契约差异（验收脚本要点）**：chat worker 要求宿主在请求完成前保持 stdin 打开（EOF 视为请求所有者消失 → abort，`worker-input.mjs` `onEnd`）；operation worker（probe / auth-status）则读 stdin 到 EOF 才接受请求。首次驱动脚本对 chat worker 提前 `stdin.end()` 导致 ready 后静默 exit 1，属驱动脚本错误，已修正；两处语义与 Rust 宿主实现一致。
3. **时间口径登记**：本轮实测与提交的本机时钟、git 提交时间均为 **2026-10-20**；任务文档早先记录把同一批 10-20 晚的退役工作标为 2026-10-21 / 2026-10-22，存在 2 天漂移，本轮不改写既有记录，仅登记差异供后续核对。
4. **诊断模式取值**：worker 详细诊断需要 `ZPET_CHAT_DIAGNOSTICS=detailed`（`diagnostics.mjs` 中 `enabled = mode === "detailed"`），诊断行格式为 `{stage, detail}`；宿主 Rust 侧的 debug 采集口径与此不同。

## 接管、删除与保留

| 分类 | 本轮结果 |
| --- | --- |
| 修复 | openai-compatible 单模型 A/G 覆盖的 worker / TS 判定与 Rust 路由门禁、设置 UI 对齐（此前为退役回归） |
| 测试 | worker resolver 3 preset × 2 协议放行 + 品牌预设拒绝；TS 绑定层同语义；Rust loopback chat + probe 双协议出站断言 |
| 删除 | 无 |
| 保留 | 品牌预设（openai / anthropic / gemini）的协议家族隔离不变；官方端点回执仍为既有暂缓口径 |

## 工程与工件验证

- `npm test`：359 文件、4,751 项通过、1 项跳过（新增 5 项）。
- `cargo test`：487 通过、7 忽略、0 失败（新增 1 项 loopback）。
- `npm run build`（含 `build:pi` 重建产物、tsc、Vite）、`npm run docs:check`、`git diff --check` 通过。
- 真实回执使用的构建产物为修复后重建（36 包，12,852,507 字节）。

## 遗留

- 官方 `api.openai.com` 端点未实测（无官方 key；与官方 Anthropic 端点同口径暂缓）；openai 协议形态的真实回执经 Go 网关与 ICU 中转取得。
- openai 家族 probe 的真实回执未单独发（chat-completions / responses 的 probe 路径由 loopback 与既有 Responses 切片覆盖；A/G 覆盖 probe 已真实回执）。
- Windows x64 安装包实测仍待办（任务其余补验项）。
