# Pi Anthropic / Gemini 文本切片验收

日期：2026-10-20（Asia/Shanghai）。关联 [ZP-2026-0129](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md) / [ZP-2026-0036](../../tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md)。

## 结论与范围

本轮完成 **P3 首个切片：Anthropic Messages 与 Gemini GenerateContent 文本路线接入 Pi 单执行层**。`anthropic` / `gemini` 预设的聊天、无工具标题、auth-status 和 16-token probe 现在共用 Pi resolver、连接认证与公开 SDK；openai-compatible 连接上的单模型 A/G 覆盖、图片输入与旧 native / genai 路线保持原状。未修改用户默认连接或凭据存储；未推送或发行；Windows x64 工件未验收，两份任务保持 doing。

已验证的真实 provider 请求由构建产物 worker（`src-tauri/resources/pi`）加私有 Node 24.21 sidecar 驱动，走 OpenCode Go 网关的原生协议端点（`/inference/go/anthropic/v1` 与 `/inference/go/google/v1beta`），即绑定表中 anthropic / gemini 预设的「用户覆盖代理」形态；官方 `api.anthropic.com` / `generativelanguage.googleapis.com` 端点未在本轮实测。真实回执不等于 WebView GUI 全链路证据；宿主桥接由 Rust loopback 与既有回归覆盖。

## 版本与方法

- 源码基线 `0a5dca91` 起的本轮增量；Pi AI / Agent Core 固定 1.3.0；私有 Node 24.21.0；chat protocol 6，operation / catalog protocol 7。
- 用户明确授权使用 OpenCode Go 订阅 key（凭据笔记读取，进程内经 stdin 交给 worker，不写入 renderer / repository / 报告）。Anthropic / Gemini 各三次出站请求：probe 16 token、短聊天 128 token、标题 128 token；全部工具关闭、`maxRetries=0`、固定 prompt 无历史（probe）。上限是出站预算，不等于实耗 / 费用。
- Gemini 依赖的 contributor 档模型训练授权：应用户明确要求，在本机 ego 浏览器登录态下开启 workspace Privacy 的 "Allow paid endpoints that train on request data" 开关（一次性、用户授权）。
- stdout / stderr 在内存中检查不含实际 key；报告仅保存有限摘要与 requestId 形态。

## 真实请求结果

全部请求唯一业务终态、干净 exit 0、零工具调用、无 secret 泄漏。

| 场景 | 模型 / 出站预算 | 端点（原生协议） | 耗时 | 验证结果 |
| --- | --- | --- | --- | --- |
| anthropic probe | `claude-haiku-5-5` / `max_tokens=16` | `/inference/go/anthropic/v1` | 4,574 ms | `operation-result`：completed + 非空助手文本 |
| anthropic 短聊天 | `claude-haiku-5-5` / `max_tokens=128` | 同上 | 4,939 ms | `completed`，中文回复 30 字，persona / 历史保留 |
| anthropic 标题 | `claude-haiku-5-5` / `max_tokens=128` | 同上 | 10,871 ms | `completed`，9 字单行标题，无工具 |
| gemini probe | `gemini-4-argon-contributor` / `maxOutputTokens=16` | `/inference/go/google/v1beta` | 31,374 ms | `operation-result`：completed + 非空助手文本 |
| gemini 短聊天 | `gemini-4-argon-contributor` / `maxOutputTokens=128` | 同上 | 28,169 ms | `completed`，中文回复 37 字 |
| gemini 标题 | `gemini-4-argon-contributor` / `maxOutputTokens=128` | 同上 | 16,705 ms | `completed`，9 字单行标题，无工具 |

endpoint profile 转换经真实链路确认：z-pet 保存的 anthropic `/v1` 根被转换为 SDK 根，最终请求 `.../anthropic/v1/messages`（SDK 附加 `?beta=true`，同端点）；Gemini base 携带版本路径直连 `.../google/v1beta/models/{model}:streamGenerateContent?alt=sse`。Anthropic 走 `x-api-key`、Gemini 走 `x-goog-api-key`，均无 `Authorization` 头；Go 网关必需的 `x-opencode-session` 头覆盖扩展到 opencode.ai 域全部端点族。

## 修复与回归

1. **Anthropic 显式 reasoning "off" 的 NaN 防御**：Pi 1.3.0 anthropic 适配器对显式 `off` 会把 thinking 预算算成 NaN（`DEFAULT_THINKING_BUDGETS` 无 off 档）。probe 对 anthropic-messages 路线一律省略显式 reasoning（provider default = thinking 禁用），不提高预算。目录元数据 `thinkingLevelMap.off=null` 的既有省略规则不变。
2. **Google 适配器 fetch 边界**：`@google/genai` 适配器拒绝 per-call fetch。单请求 worker 在 turn 期间以同一引用替换 `globalThis.fetch`（其守卫比较的就是模块全局），turn 结束并等待 agent idle 后恢复；默认 `fetchImpl === globalThis.fetch` 的情形同样生效（首轮实测暴露该缺口）。
3. **端点 profile 精确转换**：anthropic 仅剥精确 `/v1` 后缀（官方与镜像该形态的代理最终 URL 与 native 完全一致），其他形态原样转发不猜测；Gemini 原样携带版本路径。A/G 目录执行元数据合并要求转换后 base 与目录根精确相等，代理不继承官方模型兼容性。
4. **工具调用守卫**：Anthropic 终态映射沿用 Pi（end_turn→stop、max_tokens→length、refusal→error）；probe/标题关闭全部工具。空文本、refusal、预算耗尽无文本均不判成功。

上述防御基于锁定 Pi 1.3.0 的公开行为，没有新增品牌 HTTP / SSE parser。上游修复后应先重跑反例再删防御。

## 接管、删除与保留

| 分类 | 本轮结果 |
| --- | --- |
| 接管 | anthropic / gemini 预设的 Pi 文本 chat / title / auth-status / probe（Rust `supports_route` 扩展后聊天、标题、连接测试、auth-status 自动路由）；A/G 目录元数据合并；opencode.ai 域 session 头 |
| 删除 | 无生产代码删除；native anthropic / gemini 实现与 genai 路线保留为回滚与非 Pi 后端 |
| 保留旧调用者 | openai-compatible 单模型 A/G 覆盖、图片输入、`ai-sdk-adapter-fallback`、非目标平台继续 native / genai / AI SDK 路线 |
| 依赖 / 许可 | 生产 worker 新增 31 个分发包（`@anthropic-ai/sdk`、`@google/genai` 及传递树，共 36 个），全部登记 runtime-dependencies（版本 / license / lock integrity），两个无随包 LICENSE 的包以 vendored MIT override 补齐；资源目录 4.96 MB → 12.85 MB |

## 工程与工件验证

- `ops/pi` 定向：**19 文件、414 项全部通过**（新增 anthropic-gemini 17 项，含真实 SDK fixture 的 URL / 头 / 预算 / 终态 / 污染环境 / fetch 恢复断言）。
- 完整 `npm test`：**362 文件、4,754 项通过、1 跳过**；`npm run build`（tsc + Vite + Pi 打包）通过，保留既有大 chunk 提示。
- 完整 `cargo test`：**576 通过、13 忽略、0 失败**；新增 anthropic / gemini loopback probe（真实打包 worker + Rust TcpListener）与 supports_route / v6 载荷回归。
- `npm run build:pi` 重建后 manifest 完整性校验与确定性重建测试通过。

## 遗留

- 官方 Anthropic / Google 账号端点未实测；Windows x64 工件未验收——两者仍是默认切换推广门禁。
- A/G 图片输入、openai-compatible 单模型 A/G 覆盖迁移、旧 native / genai 退役、WebView 级 A/G 全链路 GUI 验收属于后续切片。
- Gemini contributor 模型延迟显著（28–31 s），正式使用建议等待常规档 gemini 模型上架或官方端点。
