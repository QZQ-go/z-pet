# AI 模型推荐目录审计

核对日期：2026-12-06。范围是控制台随包 service preset 与 provider 推荐列表，不是 Pi 的公共模型元数据快照。

`内置推荐` 是按官方公开目录维护的静态建议，不证明账号、套餐、地区或端点当前可调用。连接级 `/models` 发现和真实连接测试仍以当前服务为准。此次没有使用用户凭据访问任何服务，也没有改写已有连接或模型池。

## 已更新

| 服务 | 本次目录调整 |
| --- | --- |
| OpenAI、OpenRouter、Anthropic | 推荐切换到 GPT-6.2、Claude Sonnet / Haiku / Opus 5.5，保留 OpenRouter 自己的模型 ID 前缀。 [OpenAI 当前模型](https://platform.openai.com/pricing) · [Anthropic 模型总表](https://platform.claude.com/docs/en/models/overview) · [Anthropic 模型 ID](https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide) |
| Qwen / DashScope | 移除已下线的 `qwen-turbo`，推荐当前 `qwen4-max`、`qwen3.7-plus`、`qwen3.8-flash`。 [官方下线表](https://help.aliyun.com/zh/model-studio/model-depreciation) · [当前文本模型表](https://help.aliyun.com/en/model-studio/text-generation-model/) |
| Moonshot / Kimi | 移除旧 `kimi-k2.5` 与 Moonshot V1 Vision 预览项，默认改为 `kimi-k3.1-pro`，并保留 `kimi-k3`。 [官方模型列表](https://platform.kimi.ai/docs/models) · [Chat Completions 指南](https://platform.moonshot.ai/docs/api/chat) |
| SiliconFlow | 移除官方已下线的 Qwen3 235B 与 Qwen3 Coder 480B，推荐 DeepSeek V4.1 Flash 与 Qwen3.6 公开 ID。 [官方更新与退役公告](https://docs.siliconflow.cn/docs/release-notes/overview) · [文本生成指南](https://docs.siliconflow.cn/docs/userguide/capabilities/text-generation) |
| Groq | 移除已退役的 Llama 3.3 70B 与 Llama 3.1 8B ID，改用 GPT-OSS 120B / 20B 与 Qwen3.8 27B。 [官方退役清单](https://console.groq.com/docs/deprecations) · [当前模型表](https://console.groq.com/docs/models) |
| Mistral | 移除已 deprecated 的 `mistral-medium-latest`，加入 `mistral-large-4`。 [官方模型与生命周期表](https://docs.mistral.ai/models) |
| MiniMax | 推荐更新为 M4、M3.1 Flash 与 M3。 [官方 API 文档](https://platform.minimax.io/docs/api-reference/text-openai-api) |
| xAI | 默认更新到 Grok 4.7，保留 Grok 4.3 与 Grok Build。 [Grok 4.7](https://docs.x.ai/developers/models/grok-4.7) · [官方模型 / 定价表](https://docs.x.ai/developers/pricing) |
| 百度千帆 | 移除 ERNIE 4.5 Turbo，加入 ERNIE 5.5 Flash Preview，同时保留 ERNIE 5.1、5.0 与 X1.1。 [官方模型列表](https://intl.cloud.baidu.com/en/doc/qianfan/s/7m95lyy43-intl-en) |
| 腾讯混元 | 旧版 Hunyuan T1、2.0 与 Turbo 系列已停服；新建预设改用 TokenHub 的 `hy4-flash`、`hy4`、`hy3` 和官方 OpenAI-compatible 根地址。 [旧版迁移公告](https://cloud.tencent.com/document/product/1729/131925) · [TokenHub 混元调用指南](https://cloud.tencent.com/document/product/1823/132252) |
| Ollama | 静态示例换成 `qwen3.8`、`gemma4`、`qwen4`；本机实际模型仍以用户安装内容与 `/models` 结果为准。 [Ollama 模型库](https://ollama.com/library) |

GLM 继续按端点和套餐分别配置。BigModel 通用推荐 `glm-5.3`；BigModel Coding Plan 推荐 `glm-5.3` 与 `glm-5.3-flash`；Z.ai 通用 API 增加 `glm-5.3-flash`；Z.ai Coding Plan 增加 `glm-5.4`，同时保留 `glm-5.3` 与 `glm-5.3-flash`。Z.ai 官方 GLM-5.3-Flash 页面说明 Model API ID，并单独标注 Coding Plan 可用性；GLM-5.4 未加入通用 API 推荐。 [GLM-5.3-Flash / FlashX 文档](https://docs.z.ai/guides/vlm/glm-5.3-flash) · [BigModel Coding Plan 快速开始](https://docs.bigmodel.cn/cn/coding-plan/quick-start) · [Z.ai GLM-5.4 公告](https://z.ai/blog/glm-5.4?lang=en)

添加模型的服务选择器把 BigModel 与 Z.ai 的通用 API / Coding Plan 四条路线归在「智谱 GLM」组。模型候选区按模型 ID 合并四份 GLM 列表，并标注适用的套餐和地区。当前预设不支持的静态候选不可勾选，会说明切换服务后添加。此展示不会切换 API 地址、套餐或 API Key。

## 核对后保持或限制

- Gemini 继续推荐 Gemini 3.5 Flash-Lite 与 Gemini 3.8 Flash。 [官方模型列表](https://ai.google.dev/gemini-api/docs/models)
- DeepSeek 的 `deepseek-flash` 与 `deepseek-v4-pro` 仍见于当前官方 API 模型文档，保持推荐，Flash 作为默认。 [模型与价格](https://api-docs.deepseek.com/quick_start/pricing/) · [模型列表 API](https://api-docs.deepseek.com/api/list-models/)
- 火山方舟 Seed 2.0 的现有模型 ID 保持不变。当前目录中的日期后缀是官方模型 ID 的组成部分。 [火山方舟模型发布公告](https://docs.volcengine.com/docs/ark/model-release-announcement?lang=zh)
- Perplexity 只保留 `sonar` 作为当前 Chat Completions 示例。官方已将新项目引导到 Agent API，完整迁移需要 endpoint / 请求结构改造，留在本次字符串目录更新之外。 [Sonar 到 Agent API 迁移说明](https://docs.perplexity.ai/docs/agent-api/migrate-from-sonar/overview)

## 行为边界

发布版本改为 `2026-12-06.1`。修改 service preset 的默认 ID、推荐候选和腾讯 TokenHub 地址只影响之后新建或显式修改的配置。用户已保存的模型 ID、默认模型选择、连接 endpoint 与凭据继续保存在设置中，不因推荐目录变化自动改写。账户权限和新端点可用性仍需用户保存后按现有流程测试。
