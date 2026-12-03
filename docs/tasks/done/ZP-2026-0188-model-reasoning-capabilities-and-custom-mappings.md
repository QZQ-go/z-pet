ID: ZP-2026-0188
Kind: feature
Priority: P1
Title: 全模型思考能力设置与自定义端点映射
Owner: qzq
Created: 2026-11-30
Updated: 2026-11-30
Scope: ai-settings, ai-runtime
Source: 用户确认将模型思考强度扩展到完整范围
Related: ZP-2026-0180, docs/architecture/ai/ai-provider-configuration.done.md, docs/architecture/ai/ai-provider-integration.done.md, docs/architecture/ai/pi-execution-layer.done.md, docs/design/ui-reference-surfaces.md, docs/design/control-console-ui-design.md

# 全模型思考能力设置与自定义端点映射

## 当前交接摘要

AI 模型池按服务预设、上游模型 ID、协议和实际 API 根地址显示已确认的思考选项。单模型高级设置支持自定义端点的开关、档位或预算声明，以及单个嵌套请求体字段映射。聊天和标题各自使用所选模型的已保存设置。自动、失效选择以及固定连接测试均沿用服务端默认思考行为。

阶段提交为 `25a1a3c8` 和 `0988f4dc`。收尾补齐 Gemini 模型别名的档位序列化与旧 DeepSeek 配置恢复，更新产品、AI 架构和界面参考。

## 目标

让 AI 设置页面按当前模型、服务商目录、请求协议和端点显示实际可用的思考控制，并把按模型保存的选择可靠地映射到普通聊天和标题生成请求。覆盖随包 Pi 模型目录中可验证的能力，也为自定义 / 代理 / 本地端点提供用户可维护的模型级能力声明与请求参数映射。

这是 [ZP-2026-0180](../done/ZP-2026-0180-model-thinking-intensity.md) 的完整范围扩展任务。0180 保留为已完成的 DeepSeek 首期历史，不另建 GLM 单独修复任务；GLM-5.3-Flash 纳入本任务的目录驱动和协议验收矩阵。

## 当前事实与入口

- `src/ai/ai-model-catalog.ts` 和 `ops/pi/model-catalog-runtime.mjs` 负责目录匹配。控制台只刷新目录能力，保留模型成员、手动声明、默认选模和连接测试记录。
- `src/ai/ai-model-reasoning-capabilities.ts` 解析可见选项及有效设置。`src/console/ai-settings-model-overview.ts` 和 `src/console/ai-settings-form-dialog.ts` 分别承接行内操作和能力编辑。
- `src/ai/ai-tauri-text-chat-runner.ts`、`src-tauri/src/commands/ai/pi_transport.rs` 与 `ops/pi/agent.mjs` 承接聊天和标题的显式思考选择。手动映射进入 `ops/pi/reasoning-request.mjs` 的字段及路由校验。
- Pi 1.5.2 当前随包目录无明确的 token 预算范围。数值预算来自自定义能力声明。旧 DeepSeek 选择由 worker 以当前目录校验，同名代理端点使用自动或其手动声明。

## 计划分步交付

### A. 思考能力契约与目录贯通

- 定义可持久化、向前兼容的模型思考能力与选择结构，并将随包 Pi 目录的能力投影至 AI 设置。
- 能力按实际 binding 解析，至少约束 service preset / catalog provider、model ID、API 格式与可信 endpoint。将「未知」「不支持」「支持」分开表达；只有 `reasoning: true` 不足以推导可选强度。
- 对目录给出的思考强度仅暴露明确支持的值。统一 UI 中文标签为「自动、轻、中、高、极高、最大」；「关闭」仅在确知 endpoint 接受关闭时出现。「自动」保持服务商默认，不强加请求覆盖。
- 思考开关、分级 effort 和 token budget 保持不同控制类型。仅在目录明确提供对应能力时开放 budget 和范围，不把强度选项伪装为 token 数。
- 保持旧配置可读。字段缺失按自动处理；已有选择若与新确认的能力不兼容，迁移或解析为自动并阻止错误参数发送。

### B. 内置目录模型设置与请求映射

- 在 AI 设置模型池按模型能力显示行内「思考强度」菜单，选择按 `{ configurationId, modelId }` 保存；用户可见选项严格取当前模型与路线的能力交集。
- 将选择传入聊天和标题请求，由 Pi 的对应协议适配器生成 provider 原生参数。覆盖 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages 与 Gemini GenerateContent 中目录声明支持的项。
- API 路线 / endpoint 与目录元数据不匹配时退回未知能力和自动，不复用官方模型的思考参数。
- 扩展请求 fixture，检查自动时覆盖字段省略、每个展示档位的具体 wire 值、off 语义、budget、协议错配、目录缺失及显式 null / 不支持项。不得仅以 SDK 接受参数作为上游实际支持的证据。

### C. 自定义端点的手动能力与参数映射

- 在单模型编辑的高级配置中允许用户为自定义、代理和本地模型声明思考控制类型、可用档位、默认行为，以及可选 token budget 范围。
- 提供非可执行的声明式请求 body 参数映射，将 UI 档位 / budget 映射到目标 API 所需的字段和值；覆盖常见嵌套 JSON 字段。参数只作用于该模型对应请求，不改变认证、URL、HTTP headers 或其他连接。
- 手动 profile 必须与当前模型、API 格式和端点配置绑定。用户更换 API 格式或 Base URL 后，失效映射不得静默沿用；要求重新确认或自动回到未知 / 自动。
- 未配置 profile 的自定义端点只显示自动。禁止模型名、服务名称或 endpoint 字符串启发式地套用其他模型能力。
- 测试配置保存、重开、端点变化、配置校验、旧数据恢复和真实请求参数覆盖优先级；映射不能改写 model、messages、tools、stream 等运行时控制字段。

### D. 连接测试、UI 验收与文档回填

- 连接测试遵循该模型的支持能力，不再一律发送 off；优先用自动 / provider 默认，或只用已声明且安全的测试选项。不能将 HTTP 200 fixture 描述为供应商真实验证。
- AI 设置遵循当前模型池行内控制和单模型编辑窗口模式；支持键盘访问、焦点保持与 1100×760、820×620、560×420 无横向溢出验收。
- 补齐前端、worker、持久化、旧配置、真实请求组装的回归测试；若可用测试凭据，则按协议 / 端点类别记录有限真实联调证据，不以单模型结果推断全目录。
- 实现后同步产品、AI provider 配置 / integration / Pi 执行架构和 UI 参考文档，并运行 `npm test`、`npm run build`、`npm run docs:check`。

## 验收标准

- 对所有随包 Pi 目录中明确提供思考开关、强度或预算映射的模型，AI 设置基于正确服务商与协议提供适配选项；无此映射的模型不出现臆造档位。
- 全部持久化选择按模型隔离，旧设置保持可用；聊天与标题请求使用该模型配置，自动与不支持值不会变成相反的思考行为。
- 目录选择基于服务商、模型 ID、API 格式与 endpoint profile；代理 / 自定义 endpoint 不因同名模型取得官方映射。
- 自定义端点用户可以声明并保存受支持思考能力与 body 参数映射。映射与 endpoint/API 绑定，变更后需要重新确认；非法或不支持的选择在 UI 和 worker 两侧均不可发出。
- 对 OpenAI Chat、OpenAI Responses、Anthropic Messages、Gemini GenerateContent 的支持路线覆盖自动、支持的 effort / toggle / budget、缺失能力、显式不支持、旧配置和 endpoint mismatch 的请求 fixture。
- 模型连接测试不发送目录或 profile 明确禁止的关闭 / 强度参数，且测试结果区分 wire contract 与实际上游联调证据。
- AI 设置通过窄窗口、键盘、焦点和行内操作视觉验收；全量测试、构建与文档检查通过。

## 验收记录（2026-11-30）

- 本地最终请求体矩阵覆盖 11 个目录绑定、302 个匹配模型和 1,214 个显式选项，全部序列化为预期值。四个协议的自动、显式选项、端点变更、失效目录与不支持值另有回归测试。GLM-5.3-Flash 在 BigModel 和 Z.ai Coding Plan 两个绑定均覆盖自动、低档、高档和最大档，拒绝关闭及中档。Gemini Pro Latest 和 Robotics ER 2 Preview 保留请求模型 ID，并按明确档位使用 Google 的 `thinkingLevel`。[Google GenerateContent 示例](https://ai.google.dev/gemini-api/docs/generate-content/robotics-spatial)
- 自定义映射覆盖保存、重开、协议变更、同名模型隔离、预算步进、并发设置写入和受保护字段。打包 worker 的 Rust 回环分别检查目录 IPC、聊天、标题、probe 和 API 路由。
- 本地 Vite 的 `/?view=console-smoke&scenario=ai-overview` 在 DPR 1 检查 1100×760、820×620、560×420。三组的页面与主区横向溢出均为 0px，行操作均留在行边界内。方向键选择「高」后焦点回到原控件，预算可以显示自动，560×420 的模型编辑窗口开启思考字段时横向溢出为 0px。
- Gemini GenerateContent 实测使用现有测试凭据及一个最小文本请求。直连在 HTTP 响应前超时，经本机代理重试收到 HTTP 402，未取得模型输出。上面的请求体矩阵和回环通过模拟响应验证 API 契约。
- 全量 JavaScript 测试 6,230 项通过、2 项跳过。Rust Pi 传输测试 43 项通过、2 项忽略。生产构建与文档检查通过。

## 范围与估时

预估 **5–8 个工作日**，以一名开发者完成为基准：能力契约和目录贯通 1–2 天；内置目录模型与协议请求适配 1–2 天；自定义能力编辑 / 声明式参数映射 2–3 天；连接测试、兼容回归、视觉验收和文档收尾 1 天。估时不包含等待第三方账号或供应商端点可用的时间。

本任务不新增聊天 composer 的会话级思考强度切换器；它交付 AI 设置里的每模型配置，并让已有请求入口消费该配置。新聊天交互可由后续独立任务决定。
