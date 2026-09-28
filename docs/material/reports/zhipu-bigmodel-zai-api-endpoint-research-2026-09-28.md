# 智谱 BigModel / Z.ai API 端点外部证据（ZP-2026-0090）

- 调查时间：2026-09-28（ZCode 配置文档首次核对为 2026-09-27）
- 调查方式：官方文档网页核对 + 无凭据端点探测；未使用 ZCode 本地配置、登录态、私有运行时或真实 API Key
- 消费方：`docs/tasks/verifying/ZP-2026-0090-zcode-zhipu-account-and-coding-plan-route.md`、`src/ai/ai-service-preset-catalog.ts`、`src/ai/ai-zhipu-route.ts`

## 一、端点事实（官方文档）

### BigModel（国内，智谱开放平台）

来源：<https://docs.bigmodel.cn/cn/coding-plan/quick-start>、<https://docs.bigmodel.cn/cn/coding-plan/tool/others>、<https://docs.bigmodel.cn/cn/guide/develop/openai/introduction>（均于 2026-09-28 核对；文档未发布带版本的 changelog，以下按页面快照记录）

| 用途 | API 根地址 | 协议 |
| --- | --- | --- |
| 通用 API（按量 / 资源包 / 余额） | `https://open.bigmodel.cn/api/paas/v4` | OpenAI Chat Completions 兼容，`Authorization: Bearer` |
| GLM Coding Plan 编程套餐 | `https://open.bigmodel.cn/api/coding/paas/v4` | OpenAI Chat Completions |
| Coding Plan（Anthropic 协议） | `https://open.bigmodel.cn/api/anthropic` | Anthropic Messages |
| Coding Plan（OpenAI Responses 协议） | `https://open.bigmodel.cn/api/v1` | OpenAI Responses |

z-pet 只接前两条（OpenAI Chat Completions 兼容）；Anthropic / Responses 入口为官方备选，未接入。

### Z.ai（海外）

来源：<https://docs.z.ai/devpack/quick-start.md>、<https://docs.z.ai/guides/develop/http/introduction.md>（2026-09-28 核对）

| 用途 | API 根地址 |
| --- | --- |
| 通用 API | `https://api.z.ai/api/paas/v4` |
| GLM Coding Plan（OpenAI Chat Completions） | `https://api.z.ai/api/coding/paas/v4` |
| Coding Plan（Anthropic 协议） | `https://api.z.ai/api/anthropic` |
| Coding Plan（OpenAI Responses 协议） | `https://api.z.ai/api/v1` |

通用 API 文档示例使用 `model: "glm-5.3"`，认证为标准 Bearer Key（另支持 JWT，z-pet 不使用）。

## 二、账号 / 计费规则（官方 FAQ 与 ZCode 文档）

来源：<https://docs.bigmodel.cn/cn/coding-plan/faq>、<https://zcode.z.ai/cn/docs/configuration>（2026-09-27 / 09-28 核对）

- Coding 端点不能替换为通用端点：ZCode 文档明确「Coding 端点不能替换为通用端点 …/api/paas/v4」。
- 用通用端点调用套餐 Key 的症状（BigModel FAQ「为什么购买了编码套餐还报错 1113 余额不足」）：按量扣账号余额；余额不足时报 1113；需配置专属 Base URL 才能使用套餐额度。
- 套餐 Key 来源：个人套餐在「套餐概览」创建；团队套餐 Key 与平台其他 API Key 不通用（BigModel 与 Z.ai 文档一致）。
- 套餐模型范围（BigModel FAQ，2026-09-28 快照）：所有套餐支持 `GLM-5.3`、`GLM-5.3-Flash`；体验卡同。ZCode 截图中的模型列表同为此二者的形态；远端列表「以账号权限和供应商返回的模型列表为准」。
- 套餐额度机制：每 5 小时限额 + 每周限额；额度耗尽后等待周期恢复，不继续消耗资源包 / 账户余额。
- 通用 API 模型目录（BigModel 模型概览，2026-09-28 快照）：文本 GLM-5.3（1M ctx / 128K out）、GLM-5.2（1M / 128K）、GLM-5.1 / GLM-5 / GLM-5-Turbo / GLM-4.7 系列（200K / 128K）等；视觉 GLM-5V-Turbo、GLM-4.6V 等。z-pet 推荐快照取 glm-5.3 / glm-5.2 / glm-5.1 / glm-5v-turbo。
- ZCode 账号连接（Z.ai / BigModel 登录、团队套餐切换、应用内购套餐）属于 ZCode 私有账号服务，z-pet 不复制、不依赖。

## 三、无凭据端点探测（实测）

方法：2026-09-28 从本机对以下 URL 发起不带凭据的 GET，仅观察 HTTP 状态码（区分「端点存在但需鉴权」与「路径不存在」）：

| URL | 结果 |
| --- | --- |
| `https://open.bigmodel.cn/api/paas/v4/models` | 401 Unauthorized |
| `https://open.bigmodel.cn/api/coding/paas/v4/models` | 401 Unauthorized |
| `https://api.z.ai/api/paas/v4/models` | 401 Unauthorized |
| `https://api.z.ai/api/coding/paas/v4/models` | 401 Unauthorized |

结论：四条根地址下的 OpenAI 风格 `/models` 路径均存在且要求鉴权，可作为远端模型发现的请求目标。带 Key 的响应结构未实测，发现结果在 z-pet 中按 ZP-2026-0088 候选语义处理（不自动启用、失败可恢复）。

## 四、未验证事项与局限

- 带真实 Key 的 `/models` 响应结构、Coding 端点返回的模型列表是否包含套餐外模型：未实测（无真实 Key；ZCode 文档只说「以账号权限和供应商返回的模型列表为准」）。
- 1113「余额不足」的实际 HTTP 状态码：未实测。BigModel 错误响应通常为 JSON `{"error":{"code":"1113","message":"余额不足…"}}` 形态；z-pet 的归类同时覆盖 400 / 402 / 403 与中英文 body 关键词（见 `src-tauri/src/commands/ai/routing.rs` `map_ai_http_status`），loopback 测试按 400 模拟。
- 套餐限流（429）与额度耗尽的具体响应形态：未实测；z-pet 按通用 `rate-limited` 归类并给出套餐额度恢复文案。
- 智谱模型与套餐迭代较快；本报告是 2026-09-28 快照，推荐目录变更需同步 `AI_RECOMMENDED_MODEL_CATALOG_REVISION`。
