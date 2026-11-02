# 真实无鉴权 Responses 服务验收（llama.cpp）

日期：2026-11-02（Asia/Shanghai）。关联 [ZP-2026-0087](../../tasks/done/ZP-2026-0087-ai-service-preset-auth-and-endpoint-flexibility.md)，复用 [ZP-2026-0129](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md) 的 Pi 执行层与 [ZP-2026-0093](../../tasks/done/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md) 的发行门禁口径。

## 结论与范围

本轮用一个**真实第三方无鉴权 Responses 服务**（llama.cpp `llama-server` 的 `/v1/responses`）完成了生产桌面 UI 的保存 → 模型发现 → 16-token 探针 → 聊天闭环，并取得线级 `authorization=absent` 证据。此前该组合只有仓库 loopback fixture（`ops/ai-loopback-provider-fixture.mjs` 的 `noauth` 场景）证据。

- 不是 fixture：协议与响应均由 llama.cpp 原生产生，不是本仓库的验收服务器。
- 桌面路径是生产代码：隔离 dev 实例里的控制台 AI 设置与聊天窗口，Pi 是唯一执行层，无 mock。
- 认证方式、地址、协议都是表单实际保存值，未改生产代码。
- 未覆盖：Windows x64、工具调用、图片输入、Basic / 自定义 header、其他本地服务（见「未覆盖」）。

## 环境与工件

- llama.cpp 0.8.0（build 11960，commit `8642541b2`），Homebrew bottle（`/opt/homebrew/bin/llama-server`）。
- 模型 Qwen2.5-0.5B-Instruct Q4_K_M（491,400,032 字节，经 hf-mirror 下载），服务端别名 `qwen2.5-0.5b-instruct`。
- 服务命令（两轮，仅上下文不同）：
  - `llama-server --model ./qwen2.5-0.5b-instruct-q4_k_m.gguf --alias qwen2.5-0.5b-instruct --host 127.0.0.1 --port 8080 --ctx-size 4096 --n-predict 256`
  - 重试轮：`--port 8081 --ctx-size 16384 --n-predict 512`（8080 由观察转发器占用，见下）。
  启动日志明确 `security: no API key is set and CORS allows all origins`。
- 应用：`npm run dev:pet:agent -- --open-chat`（WebView 模式，隔离 identifier `com.qzq.zpet.agent.53441d718b`，dev server 1421），使用生产控制台 AI 设置与生产聊天窗口；正式身份 `com.qzq.zpet` 未被写入。
- 观察转发器（仅第二条聊天用于取线上证据）：`/tmp/zpet-recorder.mjs`，监听 `127.0.0.1:8080` 转发到 `127.0.0.1:8081`，只记录方法 / 路径 / Authorization 存在性 / model，不记录请求体与响应体，不改写请求。

## 连接配置（控制台表单实际值）

| 字段 | 值 |
| --- | --- |
| 服务商 / 服务名称 | 自定义 OpenAI 兼容服务 |
| 认证方式 | 无需 API Key（表单显示“无需 API Key。”，无 Key 输入框） |
| API 地址 | `http://127.0.0.1:8080/v1`（“当前生效”摘要同步显示同一地址） |
| 兼容模式 | OpenAI Responses；“实际请求路径 POST /responses” |
| 模型 | 从发现候选中勾选 `qwen2.5-0.5b-instruct`（取消内置推荐 `gpt-4o-mini`） |

## 真实回执

| 步骤 | 观察 | 证据 |
| --- | --- | --- |
| 模型发现 | 界面提示“已发现 1 个候选模型；勾选后才启用。上次刷新：2026-11-02 12:21。”，候选为 `qwen2.5-0.5b-instruct` | 转发器记录 `GET /v1/models authorization=absent` |
| 保存 + 验证 | 提示“AI 配置已保存，已验证 1 个模型，全部通过。”；模型行状态“已验证”、凭据列“无需密钥” | llama-server 处理 11 prompt / 16 output token 的探针请求 |
| 聊天 #1 | 首次失败：服务端 `request (9952 tokens) exceeds the available context size (4096 tokens)`，界面“本轮失败” | 服务端错误行（上下文不足，非协议或认证问题） |
| 聊天 #1 重试（ctx 16384） | 助手回复“我是"猫娘小Z",一只银白双马尾的黑猫娘,戴着蝴蝶结饰件,穿短裙和皮鞋。我是一个陪伴宠物,最喜欢主人了。” | 9952 prompt / 41 output tokens，请求完成 |
| 聊天 #2（经转发器） | 助手回复“我会陪伴主人,提醒主人,给主人打气,偶尔抚摸头,但不真的生气。” | `POST /v1/responses authorization=absent`，服务端 10034 tokens 完成 |

聊天回复内容依赖桌宠人设（银白双马尾、陪伴宠物），说明约 9,952 token 的人设 prompt 确实经 `/v1/responses` 到达了模型，不是空请求或本地模板。

## 无认证头证据

- 转发器三条记录：`GET /v1/models authorization=absent`；`POST /v1/responses authorization=absent`（探针后两条聊天各一次）。
- 服务端事实：llama-server 未设 API key，上述请求全部被正常处理（非 401 / 403），与“没有任何 Authorization 值”一致；转发器只观察，不改写请求。
- 与既有证据的关系：0093 的 `noauth` fixture 在线级拒绝任何 Authorization；本轮把同一结论升级到真实第三方服务 + 生产桌面 UI，两者互补而非替代。

## 过程发现

1. **人设 prompt 约 9,952 token**：本地小模型服务用默认 4096 上下文会直接 400。用户接入自有本地服务时需要在服务端开更大上下文，这不是 z-pet 的缺陷，但值得作为本地服务接入的说明补充。
2. **发现与聊天共用同一认证语义**：无 Key 连接下 `/v1/models` 与 `/v1/responses` 均无 Authorization，覆盖了发现路径而不只是聊天路径。
3. **上游 `/v1/responses` 为 partial 实现**（[ggml-org/llama.cpp#18486](https://github.com/ggml-org/llama.cpp/pull/18486)）：文本与 SSE 可用；文件 / 图片输入不支持，本轮未涉及。

## 未覆盖

- Windows x64（本轮仅 macOS arm64 / WebView）。
- 无鉴权 Responses 的工具调用与图片输入。
- Basic 认证与自定义 header（本任务明确排除）。
- 其他本地推理服务的 Responses 支持差异（vLLM、LM Studio、Ollama 等未测）。
- 隔离 profile `com.qzq.zpet.agent.53441d718b` 内保留本轮测试连接（`127.0.0.1:8080`），未清理；不影响正式身份数据。
- 原始 stdout / 服务日志位于 `/tmp`（临时文件），下文保留可复现命令。

## 复现步骤

1. `brew install llama.cpp`
2. 下载 `qwen2.5-0.5b-instruct-q4_k_m.gguf`（约 491 MB，可用 `https://hf-mirror.com/Qwen/Qwen2.5-0.5B-Instruct-GGUF`）
3. `llama-server --model ./qwen2.5-0.5b-instruct-q4_k_m.gguf --alias qwen2.5-0.5b-instruct --host 127.0.0.1 --port 8080 --ctx-size 16384`
4. `curl -s http://127.0.0.1:8080/v1/models` 与 `curl -s http://127.0.0.1:8080/v1/responses -H 'content-type: application/json' -d '{"model":"qwen2.5-0.5b-instruct","input":"Say OK","max_output_tokens":16}'` 均应在无 Authorization 下返回
5. `npm run dev:pet:agent -- --open-chat` → 控制台 AI 设置 → 添加模型 → 自定义 OpenAI 兼容服务 → 认证方式“无需 API Key” → API 地址 `http://127.0.0.1:8080/v1` → 刷新模型 → 勾选发现结果 → 添加模型 → 开始聊天
6. 需要线上证据时：把 llama-server 放到 8081，在 8080 起只记录方法 / 路径 / Authorization 存在性的转发器，再发一条消息
