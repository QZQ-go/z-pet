ID: ZP-2026-0129
Kind: maintenance
Priority: P1
Title: AI 外部执行层与目录同步收敛实施计划
Owner: qzq
Created: 2026-10-18
Updated: 2026-11-03
Scope: ai, pi, provider-catalog, credentials, upstream-maintenance
Source: 用户要求桌宠专注自身逻辑，AI 尽量采用外部现成方案并减少维护
Children: ZP-2026-0036
Related: ZP-2026-0128, ZP-2026-0093, ZP-2026-0080, docs/KB/decisions/0003-pi-provider-and-credential-ownership.md

# AI 外部执行层与目录同步收敛实施计划

## 当前交接摘要

2026-11-03 后续归属同步：维护者确认将子任务 [0036](../invalid/ZP-2026-0036-pi-provider-credential-productization.md) 的旧组合范围归档为 invalid；本任务已交付的 provider 收敛成果与验收不变。残留明文凭据 IPC 由 [0165](../verifying/ZP-2026-0165-ai-plaintext-credential-ipc-retirement.md)独立承接，OAuth 按具体 provider 需求、系统存储按独立安全需求重新立项。历史规划中“0036 继续承接”的表述仅描述当时分工；CI 自动 PR / 目录热更不转入凭据清理范围。

截至 2026-10-22 晚，**默认切换与旧执行器退役已完成**：全部受支持 AI 路线（聊天、标题、图片、连接 probe、auth-status）在 macOS Apple Silicon / Windows x64 统一路由到 Pi worker；`ZPET_AI_BACKEND` 与 pi-runtime.json `backend` 回滚开关删除；`genai_transport/`、四种手写 native HTTP/SSE adapter、WebView AI SDK 执行器（`ai-sdk-text-stream-runner` 等）及其 npm / cargo 依赖全部删除；openai 家族图片与 openai-compatible 单模型 A/G 覆盖显式迁到 Pi（loopback fixture 确定性验收）。门禁全绿：npm test 359 文件 / 4,746 项通过、cargo test 486 项通过、build（含 build:pi）与 docs:check 通过。详见下文“默认切换与旧执行器退役”章节。

补验项（均已完成）：Windows x64 当前 `z-pet-ci` NSIS 安装、随包 Pi/Node、WebView 启动与多实例验收已于 2026-10-21 通过；后续 Windows x64 随包 Pi worker 已用临时 Go workspace key、当前 Go Chat endpoint 和 `kimi-k3` 完成真实短文本请求。调查确认旧保存凭据返回 HTTP 401（直连 / 7890 代理相同），旧 `/zen/go/v1` endpoint 对新 key 返回 HTTP 410，当前 `/inference/go/openai/v1` 路由成功；未启用 Console PAYG 额外用量，本次不记为 Zen 钱包消费。临时 key 已撤销。具体边界见[本机报告](../../material/reports/pi-windows-x64-acceptance-2026-10-21.md)。同日 Windows x64 WebView 三进程全链路补验（loopback fixture，49 项断言、五次请求）也已跑通，并修复退役引入的自动标题 `missing-credential` 跨平台回归，见 [Windows WebView 报告](../../material/reports/pi-windows-x64-webview-e2e-acceptance-2026-10-21.md)。Go 订阅页面提示 2026-11-01 前需重新授权 Alipay。**2026-10-21 已补齐 Windows x64 已安装包内的真实 provider 回执**：release CI 验收包内经生产设置面板与生产聊天窗口，对真实 OpenCode Go 订阅端点完成 probe / 聊天 / 自动标题三次请求，全部唯一 `completed`，见[报告](../../material/reports/pi-windows-x64-live-chat-acceptance-2026-10-21.md)；同轮登记 Go 路线 16-token probe 对推理型模型（含当前默认 `kimi-k3`）必然失败的已知限制。官方 Anthropic 账号端点按下文决定暂缓。**openai 家族图片与单模型 A/G 覆盖的真实 provider 回执已于 2026-10-20 完成**，并在验收中发现、修复一处退役回归（单模型 A/G 覆盖被 worker / 前端绑定层误判 `unsupported-api`，请求不出站），见 [openai/A/G 真实回执报告](../../material/reports/pi-openai-ag-image-live-acceptance-2026-10-20.md)。**Google 官方端点已于 2026-10-20 用 AI Studio 免费层 key 完成图片回执补验**（聊天 / 图片路线可用；16-token probe 对默认思考的 Gemini 3.x 受 Pi 1.3.0 适配器限制，见 [官方 Google 端点验收报告](../../material/reports/pi-official-google-endpoint-acceptance-2026-10-20.md)）。回滚方式为回退整个已验收应用版本。上述补验均已完成；官方 Anthropic 账号端点经用户明确决定不测（豁免），本任务据此收尾。

**2026-10-21 macOS 侧退役后补验收已补齐**：WebView 三进程全链路 e2e 退役后重跑通过（含退役引入的自动标题 `missing-credential` 回归在 macOS 的修复验证）、随包 debug app 安装运行时自检 15 项通过、CI 身份 release `.app` 内真实 provider probe / 聊天 / 自动标题三次回执通过、退役放开的 A/G 单模型图片覆盖路线与受控工具真实回执通过，并修复两处 macOS 验收基础设施缺陷（Windows 写死的隔离目录用例、随包 Pi 资源路径）与一处 macOS 缺失断言（真实用户数据未被写入）。官方 Anthropic 账号端点经用户明确决定不测（豁免）。见[报告](../../material/reports/pi-macos-post-retirement-acceptance-2026-10-21.md)。

2026-10-22 完成 **P3 图片消息契约**。图片切片把 provider-neutral image parts 经 Rust 投影为 v6 worker 契约的 user 消息 `parts`（≤4 张、base64 ≤8 MiB/张，文本帧预算不含图片数据），worker 转 Pi image content 并显式声明模型 `input` 含 image 防 SDK 静默降级；anthropic / gemini 预设的图片聊天自动走 Pi 并在 macOS 用 Go 原生协议端点完成两家真实回执（模型准确识别合成测试图的左右色块颜色，证明图片真实到达）；诊断双侧省略图片 payload；顺带修复了仓库 olive/violet PNG fixture 的损坏。证据见 [图片切片报告](../../material/reports/pi-anthropic-gemini-image-slice-acceptance-2026-10-22.md)。

2026-10-21 完成 **P3 首个切片：Anthropic / Gemini 文本接入 Pi**。anthropic / gemini 预设的聊天、无工具标题、auth-status 与 16-token probe 共用 Pi resolver、连接认证与公开 Messages / GenerateContent SDK；Rust `supports_route` 扩展后聊天、标题、连接测试、auth-status 自动路由到 Pi，native 回滚保留。修复 Pi 1.3.0 两处 SDK 边界：anthropic 显式 reasoning "off" 产生 NaN thinking 预算（probe 改为省略、provider default 禁用思考），google 适配器拒绝 per-call fetch（单请求 worker 以同一引用替换模块级 `globalThis.fetch` 并在 turn 后恢复）。anthropic 端点 profile 精确转换 `/v1`（官方与镜像该形态的代理最终 URL 与 native 一致）；A/G 目录元数据合并要求转换后 base 与目录根精确相等。生产 worker 新增 31 个分发包并全部登记许可清单（共 36 个，资源 4.96→12.85 MB）。用户授权的 OpenCode Go key 在 macOS 通过构建产物 worker + 私有 Node 完成 Anthropic / Gemini 各三次真实有预算实测（probe 16 / 聊天 128 / 标题 128，全部唯一终态、exit 0、无泄漏），Gemini 前置的 workspace 训练授权开关由用户明确要求开启。证据与边界见 [P3 A/G 切片报告](../../material/reports/pi-anthropic-gemini-slice-acceptance-2026-10-20.md)。

本任务已完成：官方 Anthropic 账号端点经用户明确决定不测（豁免）。Windows x64 当前 NSIS 工件、随包资源、WebView 单实例检查与**已安装包内真实 provider 聊天**均已通过（后者见[报告](../../material/reports/pi-windows-x64-live-chat-acceptance-2026-10-21.md)）；随包 Pi worker 的 Go 订阅短文本回执由 worker harness 发起，不等同于应用内聊天，两者不再互相替代。openai 家族图片与单模型 A/G 覆盖的真实 provider 回执已补齐（2026-10-20，含 A/G 覆盖退役回归修复）。openai-compatible 单模型 A/G 覆盖与全部图片路线已随本轮退役显式迁到 Pi，不再保持独立 native 实现。

## 目标与衡量方式

- 桌面正式版最终只维护一个默认 AI 执行适配入口，协议、SSE、模型工具调用和 provider 认证细节跟随锁定的外部 SDK。
- 型号 / 能力目录通过上游数据自动生成或由上游 provider 提供，不再按季度手工重写模型 ID 大清单。
- z-pet 保留桌宠人格与上下文策略、会话用户数据、动作映射与最终裁决、工具权限、连接身份和凭据存储生命周期。通用 Agent loop 和模型通讯不在产品层重做。
- 每个迁移切片必须同时列出“接管什么”和“删除什么”；生产路径保留的 provider 私有补丁有来源、适用范围和退出条件。
- 不新建一个通用 AI 平台、不为目录维护专门搭建常驻服务、不同时长期维护 Pi / OpenCode 两套完整产品后端。

## 历史基线（2026-10-18—20）

- 原目录方案和日期见 [维护调查](../../material/reports/ai-provider-catalog-maintenance-research-2026-10-18.md)。26 个服务预设是产品配置，不等于 26 套协议；当前重复面主要在静态推荐、连接测试 / 发现、native / genai / AI SDK / Pi 路由并存。
- 当前工作区已锁定 Pi AI / Agent Core 1.3.0，相关升级在 [ZP-2026-0128](ZP-2026-0128-pi-sdk-upgrade.md) 验收阶段。该任务早期记录 24 项既有失败；2026-10-18 本方案提交前，共享工作区已重跑至 344 个文件、4,396 项通过 / 1 项跳过，构建与文档检查通过。旧失败不再作为本方案当前开工阻塞，但共享树结果不代替目标平台安装包或真实 provider 验收。
- 开工时 Pi worker 固定 Chat Completions，逐请求手工构造模型并传入 Key；2026-10-20 已收敛到共享 resolver / 临时连接认证与 Chat + 显式 Responses 公开 SDK。其余协议、图片和旧调用者仍按路线迁移，不能据此宣称单执行层目标完成。
- [ADR 0003](../../KB/decisions/0003-pi-provider-and-credential-ownership.md) 已确定把 provider catalog / wire / auth 实现交给 Pi；[ZP-2026-0036](../invalid/ZP-2026-0036-pi-provider-credential-productization.md) 仍未完成，需要按 API key 先行、可验收即删除重复实现的方式切片，避免与新方案平行重复建设。

## 推荐目标

推荐以现有私有 Node worker 为隔离边界，消费 Pi 的公开 provider / Models API 和同源模型目录，把 AI SDK、genai 和自写 wire adapter 逐条退役。OpenCode / Models.dev 作为上游目录及兼容变化的参考来源；“同步上游”优先定义为锁定 Pi 公开依赖和目录版本的升级，不是定期复制 OpenCode 内部 provider 源码。

**本次新增判断：不需要先做 OpenCode / Models.dev → Pi 转换器。** 核对 Pi v1.3.0 后发现，它的官方生成器已经读取 Models.dev、OpenRouter、Vercel AI Gateway 和 Radius，并处理协议、端点、thinking 与 compat 差异。直接用其生成后的目录，能把这部分兼容劳动一起交给上游。[P1][P2]

```mermaid
flowchart LR
  Pet[桌宠人格、历史、动作与权限] --> Gateway[z-pet AI Gateway 与窄适配器]
  Gateway --> Worker[现有私有 Node worker]
  Worker --> Pi[Pi Models 与 Agent Core]
  Pi --> Providers[外部模型服务]
  Shared[Models.dev 等公共事实] --> Catalog[Pi 官方生成目录与锁定版本]
  Catalog --> Pi
  Pi --> Events[统一文本、工具与终态事件]
  Events --> Pet
```

产品层不得依赖 Pi 内部类型；继续使用已有 `AiChatEvent`、provider-neutral message parts、`PetActionIntent` 和 Rust 工具 broker。能通过现有 contract 扩展的能力不另建通用插件框架。

## 实施切片与验收

### 开工批次与唯一归属

下面 P1—P4 是执行顺序；后面的 0—4 保留主题说明。绑定表中的 P2 / P3 同样指这里的执行批次。每批按路线可拆小 PR，不先创建大量空任务。

| 批次 / 归属 | 具体交付与允许变更 | 验收 / 可删除内容 | 后续依赖 |
| --- | --- | --- | --- |
| **P1 / 0036：目录与精确绑定** | 一份共享 preset→profile 表；已接入 Pi factory 目录；无 secret 的有界 DTO；`servicePresetId` 贯穿聊天、标题、设置调用；resolver 的明确协议与端点规则；worker 只读查询契约 | 26/26 映射测试、别名/套餐/自定义覆盖、目录缺项与离线、无 Key 的目录查询、两连接隔离通过；移除已由新入口替代的重复推荐定义。执行路由与用户设置文件不变 | 无新增产品选择；固定 Pi 1.3.0 与现有协议基线即可开发 |
| **P2a / 0036：兼容 Chat 文本闭环** | 私有 worker 注册共享 Pi Chat API 与匹配 factory；同连接 API key / keyless 适配；聊天、标题、auth-status、16-token probe 共用 resolver；Go / 自定义 / 本地端点先验收 | 原模型 ID、最终 URL、auth、tool/no-tool、取消、唯一终态、无环境凭据串用；按平台启用已验收路线。迁出对应独立 probe 分支；旧图片 / A/G 覆盖路径暂留 | P1；默认切换另需平台与真实连接证据 |
| **P2b / 0036：官方与兼容 Responses** | OpenAI 官方默认 Responses、xAI Responses、自定义 Responses；OpenRouter 保持旧默认 Chat，不因 Pi 目录改成 Messages | 标题无工具、Responses 非空文本及合法终态、单模型显式 Chat 覆盖、16-token 请求预算；移除已不再引用的桌面 SDK 分派。尚有生产调用者时不删除整个依赖 | P2a 的共同执行包装；可与剩余 Chat provider 验收并行 |
| **P3 / 0036 接入、0129 退役** | Anthropic / Gemini、图片和已有单模型 A/G 覆盖按实际路线迁移；共享原取消 / 权限 / 预算 / 诊断外壳 | 每个路线 PR 同时列接管与删除清单；旧 HTTP/SSE、genai、AI SDK 只在所有实际调用者及平台处置完成后删除。共享代码残留必须登记，不宣称全仓库为零 | 每路线对应 P2 基础；不等待 OAuth |
| **P4 / 0129：上游维护入口** | 一个可本地重复执行的升级检查脚本，生成版本、目录、API/端点、工件/许可差异；复用 Gitea 的周检与候选升级 PR | 固定输入可复现；无变化不产生重复 PR；失败保留旧锁版；无需模型 Key；无 CI 写权限时交付同格式报告与手动命令并注明未启用自动 PR | P1 目录工件和 P2/P3 contract 成形；不阻塞执行迁移 |

P1 只改目录读取与候选合成，不做设置页视觉重设计。涉及设置行为仍遵守 UI workflow 的对应测试；默认模型、账号成员、手工覆盖和持久化来源语义不随查询改写。P2 覆盖的是 24 个预设的默认文本路线，P3 承接 Anthropic / Gemini 默认路线以及各预设的图片 / 特殊覆盖，不能把“24 项”当作全功能验收。

**P1 开始时的具体操作**：在 0036 标记 doing；建立共享绑定表与纯 resolver，先用当前 26 项保存配置作为 fixture，随后接入有界目录查询，再将调用端传参补齐；每一步保持既有默认执行不变。P1 的字段、文件落点和必须通过的回归见 0036“首批接口与实现约定”，执行者不再重新决定套餐匹配或 IPC 形态。

### 开发、默认切换、删除和发行的不同门禁

| 门禁 | 必须满足的证据 | 不应被误用为 |
| --- | --- | --- |
| 开发 / 合入 P1 | 固定 SDK / lock，26 项绑定与 contract fixtures，`npm test` / build / docs；新协议同包握手一致 | 等 Windows 实机或 OAuth 做完才允许写目录代码 |
| 每平台、每路线默认切换 | 该路线真实 SDK fixture、同最终 URL / model ID / Key 范围、实际新版应用包自检和有预算真实 provider 回执；无系统 Node 可运行 | SDK 有 factory 或模型在目录里就算支持 |
| 删除旧路线 | 全部生产调用者已迁移；图片 / 自定义协议 / 非目标平台残留逐项处置；取消/失败不跨后端重放；回滚已验收 | 新路线开发通过就先删除旧兼容路径 |
| 正式发行 | 当前发布清单、更新签名、平台安装与人工发行确认；沿用现有 macOS ad-hoc / Windows 发布政策 | 额外要求 Developer ID、公证或 Authenticode 才能开工 |

0128 的 Windows 新包、真实 Go smoke 等缺项分别阻止对应平台/路线的切换，不是 P1 全局阻塞。2026-10-18 的全量绿灯针对当时共享工作区；实施 PR 仍需在自身提交与 lock 上重跑，不沿用另一工作树结果。

### 本轮核心完成范围与后续范围

0129 核心完成需要 P1—P4 和正式支持平台的默认执行收敛 / 旧路径处置证据。0036 的 OAuth、OS secure backend 独立后续，目录热更及完整 OpenCode 替代也不属于核心完成前置；0036 如仍有这些未完切片，保持自己的真实状态，不随父任务自动关闭。

P4 的自动 PR 若受现有 CI 权限限制，可先完成可运行的本地维护入口，但仍把“定时自动 PR”列为明确未启用项，不能宣称全自动维护已完成。Linux / Windows ARM64 的源码兼容若仍引用旧 wire，记录调用者和复核点；核心可按支持范围验收，**全仓库自有 wire 为零**另须所有残留处置后才能宣称。

### 0. 固定迁移基线，限制新增维护面

交付：固定 Pi 1.3.0 基线与现有 26 个 preset 的绑定表；按平台记录 ZP-2026-0128 的剩余门禁。目录 / resolver / API key 开发可先行，某平台的默认切换与旧路径删除必须等待该平台安装包及对应 provider 验收。新增 provider 默认复用 Pi factory 或已有通用兼容 factory，不新增品牌专用 HTTP / SSE 实现。

绑定表至少记录 `servicePresetId → upstreamProviderId + api + endpointProfile + authPolicy`、已保存连接的迁移行为、支持的 text/image/tools、是否已实测，以及仍需 native 的明确原因。品牌名称不能作为唯一匹配条件。

必须保留现有产品身份：例如 Pi 的 `zai` factory 默认指向全球 Coding Plan，而 z-pet 的 `zai-glm` 是通用按量；四条 BigModel / Z.ai 路线必须精确区分，不能因同属 GLM 就改变用户套餐或凭据目的地。自定义 endpoint、无 Key 本地服务、单模型 API 覆盖也不能丢失。

退出条件：

- 已保存配置有确定的映射或明确保留原路线，无隐式 endpoint / protocol / default-model 更改。
- 本任务正式交付范围沿用 macOS Apple Silicon 与 Windows x64；macOS Intel 按现有产品约定不支持。本任务不扩展 Linux / Windows ARM64 Pi 资源，也不借收敛目标删除其仍可用的源码兼容路径；共享 wire 代码若被这些路径引用，登记有限例外，最终物理删除依赖单独的平台处置决定。
- 全量门禁与现有失败归属明确；不将上游 SDK 版本更新成功当作本阶段验收。

### 1. 接入 Pi 目录和连接解析，停止手抄型号

建议代码落点（新文件名是计划，不代表已经存在）：

| 位置 | 作用 | 减少的维护 |
| --- | --- | --- |
| `ops/pi/model-catalog.mjs` | 从已注册的 Pi provider 读取随包目录，输出无 secret 的 DTO、SDK 版本、目录生成时间、支持等级 | 替代多处手写型号与能力清单 |
| `ops/pi/model-resolver.mjs` | 由当前连接解析 Pi provider/model，保留 custom compatible 路径 | 移除 agent 内单条硬编码模型构造和品牌猜测 |
| `ops/pi/worker-input.mjs` / `worker-runtime.mjs` | 按0036的v7契约扩展catalog-list、auth-status、probe，chat保留现有事件；与native同包升级 | 不引入新的 HTTP 服务或额外 IPC 框架 |
| 在 `src/ai/` 新增 `ai-model-catalog.ts`（计划） | 消费宿主 DTO，合成目录、用户模型与候选展示 | WebView 不加载完整 Pi provider 包或私有类型 |
| `src/ai/ai-service-preset-catalog.ts` | 保留旧 ID 兼容、区域/套餐、本地服务、少量文案和绑定引用；由一份共享映射驱动前后端 | 不在 TS 与 worker 分别维护两套套餐/协议表 |

运行时只注册并打包经过接入验收的 provider factory；可以在开发期使用 `providers/all` 做差异分析，不应为了拉清单把全部 cloud SDK 加入生产 worker。每次扩大 factory 集合都更新 bundle 许可和体积清单。

初期目录随锁定 Pi SDK 发布，生产 worker 从已注册 provider factory 的 `getModels()` 读取模型。`getBuiltinModels` / `getBuiltinModelDataGeneratedAt` 位于 `providers/all`，留在构建或开发期生成目录来源信息与差异，避免生产为了读目录导入全量 factory。Pi 1.3.0 本次实际包含 42 个 provider、1,614 个 chat model，但这只是上游覆盖，不是 z-pet 支持承诺。[P1]

集合和来源分开：

- 公共目录负责可参考的模型事实；已添加、启用和默认模型继续属于用户。
- 旧推荐在迁移期只保留必要首配项；逐步取消每家都维护一长串“推荐型号”的要求。用户已用模型与最近选择优先显示，目录新增不自动设默认。
- Pi 聊天目录主要收录支持 tool calling 的模型；目录外的纯文本模型仍可手填或通过连接发现加入，不以目录缺失删除用户配置。
- 本地请求上限、上游模型容量、未知价格三者区分；不能把适配层占位的 0 价格显示为免费，也不能把当前 32K / 8192 本地限额冒充模型官方容量。

退出条件：同名模型跨供应商 / 套餐不串用，目录返回不包含凭据，刷新不更改用户成员/默认/手工字段；常规型号新增不再要求编辑 z-pet TS 型号数组。

### 2. 让聊天与设置使用同一 Pi 执行路径

先完成 API key / 无 Key 场景，不让完整 OAuth 产品化成为所有迁移的前置。继续复用现有 connection-scoped credential ref；由宿主解析或 broker 提供凭据，并接入同连接的受限临时 `CredentialStore` / auth adapter。仅在请求 options 传 Key 不足以供 `checkAuth()` 读取状态；无 Key 本地服务需显式 keyless auth 语义。worker 的 `authContext` 不自动继承用户全局 provider 环境或 CLI 文件。

推荐分两批交付：

1. **标准 API key 路线**：现有兼容 Chat Completions、OpenCode Go、自定义/本地服务，以及 OpenAI / OpenRouter 默认文本路由进入 Pi。OpenAI 官方 factory 使用 Responses，本批必须验收该协议，不为了迁移强制改成 Chat Completions。先移除对应桌面路径的 WebView AI SDK 执行与读 Key 依赖；标题等无工具请求仍必须无工具。
2. **其余多协议及多模态**：Anthropic Messages、Gemini、自定义 Responses / 单模型 API 覆盖与图片输入进入同一 provider resolver。普通对话直接使用 Pi Models 的完成/流接口，需要工具时使用已有 Agent Core；不另写 Agent loop。两种模式共用取消、预算、诊断和错误包装。

UI 的“凭据已配置”取自 Pi 认证配置检查；“连接测试成功”必须由同一实际模型、同一 endpoint、同一 auth、同一执行器发出有预算的无工具 probe。Pi `checkAuth()` 不验证网络可用，`getAvailable()` 不证明账号权益。测试保留目前费用提示，不在目录刷新时自动执行付费生成。[P1]

probe 共享聊天的 provider resolver、认证、取消、响应预算、诊断与错误归一化，使用固定测试 prompt，不附带聊天历史或工具。保留当前 `ai-connection-test-semantics.ts` 的 16-token 输出预算和真实终态判定；Responses 还需非空 assistant 文本。当前 worker 的 8192 硬编码上限须改为传递请求级预算，不能因为复用 worker 就扩大测试费用。

模型发现分成三种来源，界面不混称“全部可用”：Pi 随包公共目录；Pi 确实实现了 `refreshModels` 的动态目录；当前连接级 `/models` 候选。静态 Pi provider 的 `refresh()` 是 no-op，不能据此删除现有发现。确需保留的发现实现收敛为一个通用适配器，缺少支持的厂商仍允许手填，不另做每品牌爬虫。[P1]

单连接内按配置选择 provider；同一 provider 的不同连接隔离 Models/credential scope。请求开始前完成能力选择，开始后不自动重放到另一 backend。模型 ID 按用户设置原样发送，不从 ID 后缀猜 reasoning 参数或偷偷重试别名。

退出条件：

- text、image、tool/no-tool、cancel、错误终态与 response budget 在当前承诺范围内等价；图片不被悄悄降为文本，纯聊天不获得文件/终端工具。
- settings probe、聊天、标题、模型解析使用同一 provider 绑定；模型工具能力还需经过产品开关和宿主 allowlist。
- API key 不再通过桌面 WebView fallback 读回；已有两账号、无 Key 本地、自定义 endpoint、套餐路径均可用。
- 实际打包的 macOS / Windows WebView 完成验收，用户无需安装 Node。DComp 按仓库规则不作本任务默认门禁。

### 3. 删除旧执行实现，让维护面真正减少

每条路线通过上一阶段验收后即安排退役 PR，不等所有 OAuth 能力齐全。退役顺序及门槛：

| 待退役内容 | 退出条件 | 保留内容 |
| --- | --- | --- |
| 桌面 `ai-sdk-text-stream-runner.ts` / `ai-sdk-connection-test-runner.ts`、`ai-default-connection-test-runner.ts` 的 SDK 分派及对应 provider 依赖 | OpenAI / OpenRouter 等全部生产调用入口均走宿主 Pi，确认无其他产品引用 | 浏览器 smoke 用 fixture；不为了 demo 保留第二套正式聊天引擎 |
| native 独立 connection probe 实现 | Pi probe 覆盖当前状态、错误、预算和真实终态语义 | 原 command 名可作薄代理，避免大规模 UI 改造 |
| 四种手写 native provider HTTP / SSE adapter | 对应文本、图片、ID 保真、取消和工具切片通过 | native 生命周期、权限、持久化、脱敏及预算边界 |
| `genai_transport` 与 `genai` 依赖、相关重复 routing/fallback | 对应路线均已迁移，依赖引用清零，目标平台验收完成 | 明确列出的短期例外，不保留兜底所有未知情形的泛化入口 |
| 重复模型推荐、wire fixtures 与专属 parser 测试 | 新 contract 测试覆盖产品不变量，旧实现已不存在 | 少量实际 SDK + 确定性 HTTP fixture，以及必要真实供应商 smoke |

每个剩余例外必须记录具体连接/能力、上游问题或差异、复核条件和退出方式。默认在下一次 SDK 升级 PR 复核；连续两次仍无法退出时作明确选择：补上游、保留一个有限例外，或经产品决定缩小承诺，不能让例外无期限扩张。

迁移期可在请求前选择旧路线回滚；某路线已退役后通过回退整个已验收应用/worker版本处理，不能一边宣称只剩一个执行层，一边永久保留全部旧代码。任何凭据或用户配置格式变更须保持向后读兼容或提供已验证备份恢复。

### 4. 按真实需求接入 OAuth 和独立目录热更

两项各自验收，不捆绑到前三阶段。

**OAuth**：只为实际需要的订阅登录接入 Pi 的公开 login / refresh，z-pet 提供统一交互和 opaque typed secret 持久化。Pi 1.3.0 `CredentialStore` 实际接口为 `read/list/modify/delete`；`modify` 是唯一写路径。宿主 credential broker 必须使同连接多 worker 的 read-modify-write 原子串行，且删除/重新登录与刷新竞争可恢复；不能仅在单个 worker 放 mutex。通用 secure store 和旧文件迁移属于原 ZP-2026-0036，单独审查用户数据风险，不自己维护每家 refresh 算法。[P3]

**目录热更**：Pi 官方已有同源远端目录和版本化路由，后续优先复用该数据，避免从 Models.dev 重新翻译协议。建议 4 小时新鲜度、访问时后台检查、手动刷新、最后有效缓存与随包快照回退；网络不阻塞聊天和首屏。目录请求不携带模型服务 Key。[P4][P5]

具体门槛：

- 固定 SDK 版本参数，官方客户端通过 User-Agent 路由到版本化目录，z-pet 可显式发送 `pi-version=<locked-version>`；不默认获取只适配新 SDK 的模型。
- `types=chat` 选择的是 typed representation，并不保证只返回 chat，必须在本地过滤 type 并验证完整 schema。
- 上游远端模型可以包含新增 ID，但仅在当前已注册 provider、已支持 API、匹配的 endpoint profile 下进入执行目录。未知 api 不猜成 OpenAI；协议、endpoint、headers、auth 变化只进入差异，不能带着旧 Key 静默换目的地。
- `withRemoteCatalog` 目前是 coding-agent 内部模块，非稳定公开 export；`pi-ai` 没有完整远端 catalog validator 的公开入口。首选推动上游提供小型公开包/入口；若采用本地薄 fetch/cache/validator，固定来源和许可，不能深 import 未公开文件或搬入整套 coding-agent 只为读目录。
- 引用版本 + schema + ETag/Last-Modified + 摘要；校验失败保留旧数据；目录移除或不再收录不删除用户已保存模型。Pi Model 没有通用 lifecycle/status 字段，随包目录与远端 overlay 又采用合并，差集不能直接当作官方退役证据；只有取得明确来源才标“退役”。

这项能让用户不升级 z-pet 也看到兼容新型号，但不更新可执行代码。新增协议/factory仍需要受测的应用升级。若热更 wrapper 演变成大型 model 转换器，停止扩展，继续锁版目录与上游 PR 路线。

## 定期同步到底同步什么

建议采用一个维护脚本入口与一个合并中的更新 PR，复用仓库 Gitea CI，不新增常驻后台服务。以下为建议配置，本轮不创建自动任务或 CI 凭据。

| 频率 | 动作 | 交付 |
| --- | --- | --- |
| 每周一 10:00（Asia/Shanghai）及发版前手动触发 | 检查 Pi 稳定版，使用版本号与 lock integrity 固定依赖；同时读取 OpenCode 稳定版变更，标记值得回补的接入差异 | 一个候选升级 PR，没变化不通知 |
| 每次候选升级 | 同步 pi-ai / pi-agent-core 兼容版本、生成新旧 provider/model/API 差异；检查 bundle 实际依赖、Node兼容、许可和运行资源 manifest | 可重复构建的候选资源与验收结果 |
| 开启目录热更后 | 客户端按锁定 Pi 版本取兼容目录，4 小时新鲜度；SDK版本仍不变 | 只更新本地目录缓存，不自动启用模型 |
| 每次遇到 provider 特例 | 优先修正接入配置或提交上游；临时本地补丁登记复核/退场条件 | 小范围可追溯例外 |

只有已发布版本进入依赖候选，绝不运行时 `npm install latest`，不定时 cherry-pick OpenCode 内部文件，不自动跟随 dev。OpenCode 变更是比较信号，模型执行和数据主链仍为 Pi；相同能力不分别接两家目录再让应用处理冲突。

脚本预期输出：旧/新 SDK 版本、目录生成时间、模型新增/移除或不再收录/元数据变化、API / endpoint / auth 相关变化、工件和许可差异、测试结果、人工核验项；官方退役另附证据。CI PR 写权限与 Secret 由维护者按现有治理配置；缺少写权限时先输出同格式报告和本地可运行命令，不为此修改仓库权限。

升级门禁：`npm test`、`npm run build`、`npm run docs:check`，相关 native/worker contract，目标平台安装包自检。真实付费 provider smoke 复用既有受控验收和明确预算，不因每周检查而自动使用用户 Key。API/认证/端点变化要有针对性验收；全量门禁未绿不自动合并。

## 为什么暂不把完整 OpenCode 设为默认引擎

这不是因为已经用了 Pi 就不能换，而是当前证据显示它会引入另一组需要 z-pet 维护的产品边界。固定 OpenCode v1.19.3 有可用的 `serve` + 官方 HTTP/SDK，可接管更多目录、认证和执行；但它不是只有模型调用的轻库。[O1]

- 自定义 `agent.prompt` 可替换 coding prompt，但请求仍注入环境和指令；message.system 只是追加。压缩、标题等内部调用也需验证普通陪伴语义。[O2]
- 自定义 config directory 不是完整隔离；系统 managed 配置仍可覆盖，`PURE` 也不等于不加载所有本地工具。用户已有 OpenCode 配置与插件不能悄悄影响桌宠。[O3]
- OpenCode 自己持有会话和 auth store，会新增与 z-pet 历史、备份、删除、多账号与 token 生命周期的适配；不能因它有 OAuth 就认为应用数据责任消失。
- MCP 可以接桌宠工具，但该版本向 MCP 发送 name/arguments，不带可信 session/pet/call 身份；动作归属、取消和去重还需要宿主绑定。[O4]
- 带来新的服务进程、端口/鉴权、跨平台二进制分发与数据库升级/回滚面，不能长期与 Pi 两套并行。

推荐先完成 Pi 单执行层收敛。只有 Pi 仍无法提供必需能力，且 OpenCode 有公开、稳定的隔离/扩展边界时，才启动限量替代 PoC：纯陪伴真实出站 prompt、双账号隔离、图片、一项受控桌宠工具、取消不重复执行、会话删除/恢复、macOS/Windows随包运行、升级回滚全部验证。若必须持续 fork OpenCode 的配置/session/provider 内核才能达标，就不满足减负目标。通过后再选择替换 Pi，不能增加第五条永久生产路径。

使用 OpenCode 时只通过公开 HTTP/SDK；其 core 包和 provider 内部源码不作为独立稳定 SDK。ACP 面向完整 agent，不能天然消除上述陪伴产品适配问题。[O1]

## 最终验收清单

- [x] 正式桌面支持范围内，普通聊天、标题、图片、受控工具和连接 probe 进入同一个上游执行层。（macOS 与 Windows x64 的聊天 / 标题 / probe / 图片真实回执见各轮报告；受控工具真实回执 2026-10-21 `go-tool`：两次 HTTP 200、恰好一次 `read`、随机内容完整回传、唯一 `completed`）
- [x] 正式支持平台的默认执行不再经过自有 provider wire/SSE；仍被其他平台或兼容路线引用的代码逐项记录调用者、范围、证据与退出条件。存在残留时不宣称“全仓库 wire 为零”，未登记的生产兜底不能通过验收。（退役已删除 `genai_transport`、四种手写 native adapter 与 WebView AI SDK 执行器及其依赖；Linux / Windows ARM64 源码兼容随删除消失，按任务范围裁决不承诺）
- [x] 新型号常规进入流程是更新上游目录/SDK，不是修改 TS 推荐数组、Rust parser 和前端特例。（P1 随包目录 + `ops/pi/upstream-check.mjs` 候选升级检查，自动 PR 仍未启用并已登记）
- [x] 用户原 connectionId、modelId、endpoint、套餐、手填覆盖和会话归属保持；同名跨账号隔离，不导入用户 CLI 的隐式凭据。（26 项绑定表与别名 / 套餐 / 自定义覆盖边界测试；隔离验收断言生产身份数据未被写入）
- [x] 断网、目录坏数据、Key 失效、轮次取消、进程崩溃和升级失败可恢复，已开始请求不跨引擎重放。（离线与目录边界测试、e2e 取消 / 503 失败终态与不重放断言；升级失败回滚 = 回退整个已验收应用版本）
- [x] 桌宠 persona、emoji、PetActionIntent、动作调度、工具权限、记忆与用户数据策略仍由 z-pet 决定。（本任务未改动这些产品所有权，e2e 覆盖表情反馈 stage 与工具 schema 边界）
- [x] 依赖/工件/许可/安装包与工程门禁通过，已删除的实现和测试不再被构建、路由或文档暗中引用。（36 个分发包许可 / integrity 清单、macOS 与 Windows x64 门禁、文档引用同步更新）

维护指标按每个 PR 记录：生产执行层数量、自有 wire adapter 数量、供应商专属 override 数量、手写型号数量、一次 SDK 升级需人工修改的文件/原因。目标是后续更新以依赖锁和生成产物为主，而不是承诺“永远零维护”。

## 任务与决策归属

- 本任务是整体实施与退役计划，已完成并进入 `done/`：P1—P4 与默认切换 / 退役实现已完成，openai 家族图片与单模型 A/G 覆盖的真实 provider 回执已补齐（2026-10-20，含 A/G 覆盖退役回归修复）；Windows x64 NSIS / 私有运行时 / WebView 多实例验收已通过，且随包 Pi worker 已通过当前 Go 订阅 endpoint 完成 `kimi-k3` 短文本真实请求（该 harness 回执不是 WebView 内 provider 聊天，与同日跑通的 Windows WebView 三进程全链路 fixture 验收互补，后者同时修掉一处退役引入的自动标题跨平台回归）；**2026-10-21 已安装 release CI 验收包内的真实 provider probe / 聊天 / 自动标题回执已补齐**，同轮登记 Go 16-token probe 对推理型模型的已知限制，见[报告](../../material/reports/pi-windows-x64-live-chat-acceptance-2026-10-21.md)；旧本机 key 对新 endpoint 曾 HTTP 401，另有旧 `/zen/go/v1` 返回 HTTP 410，旧地址迁移与当前端点依据见[报告](../../material/reports/pi-windows-x64-acceptance-2026-10-21.md)。控制台 Go 订阅提示 2026-11-01 前重新授权 Alipay。官方 Anthropic 端点按既有决定暂缓（Google 官方端点已完成，probe 限制待决）。**2026-10-21 macOS 侧退役后补验收已补齐**（WebView e2e 重跑、随包 app 自检、CI 身份 release 包内真实 provider 三次回执、A/G 单模型图片覆盖路线回执；见[报告](../../material/reports/pi-macos-post-retirement-acceptance-2026-10-21.md)）。0036 的 P1—P3 切片已随本轮全部执行完毕。后续按实际独立验收需要拆分，不一次创建大量空子任务。
- ZP-2026-0036 继续作为 provider/credential 接入切片的唯一现有任务，更新其过时基线；不要另建同职责的凭据系统。OAuth、secure store不阻塞前期API key执行收敛。
- Pi 收敛落实 ADR 0001 / 0003，不推翻桌宠产品所有权；采用 Pi 同源目录也与“provider/model目录归Pi”一致。若完整 OpenCode/ACP 替代成为默认，另行记录替代 ADR，保留旧决策追溯。
- 文档落地时同步 AI Gateway、provider integration/configuration、credential boundary、Pi execution 和运行资源说明；已完成历史报告保留原时点，不把未来方案写成 done 事实。

## 本轮实现与核验

### 2026-10-21 macOS 侧退役后补验收（本机时钟）

- [x] 工程门禁（macOS Apple Silicon，私有 Node 24.21.0，基线 `991a72ff`）：`npm test` 362 文件 / 4,828 项通过；`cargo test` 487 通过 / 7 忽略 / 0 失败；`npm run build`（含 build:pi）、`npm run docs:check`、`git diff --check` 通过。首轮 `npm test` 有 1 项失败：`ops/run-pi-live-webview-e2e.test.mjs` 的隔离目录用例把 Windows `AppData` 路径写死，在 macOS 必然失败（该用例此前只在 Windows 运行过），已按平台修正。
- [x] **退役后重跑 WebView 三进程全链路 e2e**（`npm run ops:pi-responses-webview-e2e`，隔离标识 `com.qzq.zpet.pi-responses-1792591763132`）：`outcome=pass`，runner 19/19、保存 8/8、运行 33/33、冷启动 8/8，五次 fixture 请求（probe 16/0、chat 8192/31、title 8192/0、cancel client-aborted、failure 503）；诊断 `pi-only` 且五请求各唯一终态；24 文件 / 842,678 字节扫描 0 命中。**退役引入的自动标题 `missing-credential` 回归在 macOS 已验证修复**（标题请求出站 `completed`、`titleSource=ai-generated`、冷启动原样恢复）。
- [x] 随包 app 安装运行时自检：debug `z-pet.app` 上 `check-installed-runtime.mjs` 15 项全通过（darwin、node 24.21.0、36 包；checkout 外启动、无系统 Node、PATH / NODE_OPTIONS 污染、损坏或架构错误的私有 Node、旧 SDK 版本、缺包无 checkout 回退）。Tauri 仅在 app 产出后的 updater 签名步骤因本机缺私钥报错，与 Windows 同一边界。
- [x] **已构建 app 包内真实 provider 验收（macOS 首次）**：CI 身份 release `z-pet-ci.app`（`--emit-config` 生成配置，生产配置与正式身份未改写）内经生产设置面板与生产聊天窗口发出恰好三次真实请求（16-token probe、一次聊天、一次自动标题），全部唯一 `completed`、`backend` 仅 `pi`、`titleSource=ai-generated`；runner 23/23，save / run / reopen 各 7/7；隔离数据与报告扫描 0 命中，真实 `com.qzq.zpet` 运行前后快照一致。
- [x] 退役放开的 A/G 单模型图片覆盖路线真实回执（同一 Go 连接、模型级协议覆盖）：anthropic `claude-haiku-5-5` 与 gemini `gemini-4-argon-contributor` 各一次 `completed`（128 token 预算、网关原生协议端点），回复同时含合成图左右两色、`imageParts=1`、零工具、无泄漏；gemini 首轮 60 s 超时后复测 49 s 成功（既有登记的 IPv6 抖动）。
- [x] 受控工具真实回执（退役后）：`deepseek-v4.1-flash` 经随包 worker 声明 12 个工具，恰好一次 `read` 调用，随机合成文件内容完整回传，两轮各 HTTP 200、唯一 `completed`、exit 0、无泄漏。
- [x] 本轮 ops 修复：`resolvePiArtifactDirectory`（macOS 随包 Pi 资源在 `Contents/Resources/pi`，报告恢复工件哈希）与 macOS `storage:production-identity-unmodified` 运行前后快照检查（真实 `com.qzq.zpet` 178 文件 / 72,704,627 字节运行前后一致），含 3 项单测。
- [x] 官方 Anthropic 账号端点：用户明确决定不测（豁免），不作为本任务门禁；openai 家族图片路线退役后的新真实回执未在本轮重取，仍以 2026-10-20 报告为准。
- 证据见 [macOS 退役后补验收报告](../../material/reports/pi-macos-post-retirement-acceptance-2026-10-21.md)。

### 2026-10-21 已安装包内真实 provider 聊天验收（Windows x64）

- [x] 新增 `pi-live-*` 隔离验收路径：`src/bootstrap/e2e-pi-live-view.ts`（生产设置面板保存连接、生产「测试」按钮 probe、默认聊天与自动标题模型选择）、`src/bootstrap/e2e-pi-live-chat.ts`（生产聊天窗口发一条真实消息并核对终态与标题）与 `ops/run-pi-live-webview-e2e.mjs`（生成验收包配置、安装 / 卸载 NSIS、预置隔离凭据、执行三动作、核对低敏证据与泄漏扫描）。
- [x] release 门禁按验收身份收窄：`pi-live-*` 在 release 下需要 `ZPET_PI_LIVE_ACCEPTANCE=1` 且应用身份为 `com.qzq.zpet.ci`；正式身份 `com.qzq.zpet` 仍拒绝，debug 行为不变；前端再校验隔离身份、OpenCode Go 订阅端点与显式模型。属安全相关边界调整，PR 需人工确认。
- [x] 结果：release CI 验收包内三次真实请求（16-token probe、一次聊天、一次自动标题）全部唯一 `completed`，回复与标题落库并可见、唯一聊天开始、无自动重试与跨后端重放；runner 24/24、每动作 7/7，连续两次 `pass`。见[报告](../../material/reports/pi-windows-x64-live-chat-acceptance-2026-10-21.md)。
- [x] 登记已知限制：Go 路线 16-token probe 对推理型模型（含当前默认 `kimi-k3`）必然 `missing-final-text`，验收模型改用 `qwen3.8-flash`；候选处置为放宽该类模型 probe 预算或等上游修复，下一次 Pi SDK 升级 PR 复核。
- [x] 门禁（本机 Windows x64）：`npm test` 360 文件 / 4,801 项通过 / 10 跳过；`npm run build`、`npm run docs:check`、`git diff --check` 通过；`cargo test` 486 通过 / 7 忽略 / 10 失败（Windows 未开开发者模式的 symlink 越权平台事实，与本轮改动无关）。
- [x] 官方 Anthropic 账号端点：用户明确决定不测（豁免），不作为本任务门禁。

### 2026-10-22 默认切换与旧执行器退役

- [x] 全局默认路由到 Pi（macOS + Windows 同步）：`pi_runtime.rs` 删除 `ZPET_AI_BACKEND` env 与 pi-runtime.json `backend` 回滚开关（`Backend` enum 删除，`enabled()` = `supported_platform()`，`assistant_allowed()` 删除，config 移除 `deny_unknown_fields` 使旧字段被忽略）；`pi_transport.rs` 放开 openai-compatible 单模型 A/G 覆盖路由与全部受支持格式图片路由，删除 Responses opt-in（`assistant_route_allowed`）与 `start_text_stream` wrapper；streaming 层 Pi 不可服务时 fail-fast，不再回退 genai / native。
- [x] routing 归一：`resolve_native_ai_api_format` openai→openai-responses、openrouter→openai-chat-completions、A/G legacy fallback→各家协议，`ai-sdk-adapter-fallback` 输出消灭；删除 wire 专属判定函数。
- [x] 删除旧执行器（Rust）：`genai_transport/`、`streaming/genai.rs`、`streaming/tests.rs`、`providers/`（四种手写 HTTP/SSE adapter）与 `pet_actions.rs` 删除；`types.rs` 删约 264 行 native wire 类型；chat.rs / connection_tests.rs 的 native complete 分支与 4 个 native probe 函数删除，missing-base-url 诊断保留，keyless probe 放开到 A/G 覆盖；新建 `loopback_tests.rs` 共享 loopback 测试工具。Cargo.toml 删 `genai`、`futures-util`。约 60 个 native/genai/probe 测试块删除（tests.rs 4140→1320 行），5 个断言反转的旧边界测试更新为新语义。
- [x] 删除旧执行器（前端）：`ai-sdk-text-stream-runner(.test).ts`、`ai-sdk-connection-test-runner(.test).ts`、`ai-default-connection-test-runner(.test).ts`、`pet-action-tool-schema(.test).ts` 删除；`ai-model-routing.ts` 重写为 native-only transport（openai→Responses、openrouter→Chat 默认，vision 全部 metadata 驱动）；`ai-tauri-text-chat-runner` 删 fallback 通道；`ai-gateway-service` 明文 key 读回移除（storedKey 恒 undefined）、testConnection 直连 Tauri runner；`conversation-title-generator` key 读回删除；provider bindings / catalog / preset catalog 的 fallback 格式与 `adapterPackage` 字段删除；package.json 删 7 个依赖（`ai`、`@ai-sdk/openai|anthropic|google|openai-compatible`、`@openrouter/ai-sdk-provider`、`@ai-sdk/alibaba`）与 `dev:pet:pi` / `dev:pet:agent:pi` 脚本，lock 同步（removed 17 packages）；`launch-dev-pet.mjs` 删 `--ai-backend` 参数、`ZPET_PI_NODE` 校验改为无条件。约 40 个测试断言更新。
- [x] worker 侧：model-resolver / auth-status-worker / model-catalog-worker / probe-worker 的 `API_FORMATS` 删 `ai-sdk-adapter-fallback`；agent.mjs 校验列表同步；`defaultApiFormat("openai")`→openai-responses，`isApiCompatible` fallback 分支删除。
- [x] 文档同步：overview、ai-gateway、ai-provider-integration、pi-execution-layer、companion-chat-framework、ops/pi/README、0036 及历史 done 任务死引用按单执行层现状更新。
- [x] 门禁：`npm test` 359 文件 / 4,746 项通过 / 1 跳过；`cargo test` 486 项通过 / 7 忽略（删测试后减少合理）；`npm run build`（含 build:pi + tsc + vite）、`npm run docs:check`、`git diff --check` 通过。
- [x] Windows x64 当前 NSIS `z-pet-ci` 安装包、Pi/Node 资源哈希、无系统 Node 的 worker 握手、WebView 启动 / 隐藏恢复 / 并发单实例与卸载检查通过（2026-10-21）。Tauri 只在 NSIS 完成后的 updater 签名步骤因本机缺少私钥报错；未验收更新签名或发行签名。详见[Windows 报告](../../material/reports/pi-windows-x64-acceptance-2026-10-21.md)。
- [x] Windows x64 随包 Pi worker 真实 provider 回执：以当前 Go 订阅 endpoint `/inference/go/openai/v1`、Go workspace 临时 key、`servicePresetId: opencode-go` 和官方模型 `kimi-k3` 获得非空 `OK`、唯一 `completed`、exit 0；旧 `/zen/go/v1` 返回 HTTP 410，原保存 key 对新路由直连及 7890 代理均 HTTP 401。临时 key 已撤销，未启用 PAYG extra usage；报告明确该请求由 bundled worker harness 发起，不是已安装 WebView 内的聊天。
- [x] openai 家族图片与单模型 A/G 覆盖的真实 provider 回执（2026-10-20，见[报告](../../material/reports/pi-openai-ag-image-live-acceptance-2026-10-20.md)）；Google 官方图片回执也已有报告。Linux / Windows ARM64 源码兼容随旧 wire 删除消失，按任务范围裁决不承诺；回滚 = 回退整个已验收应用版本。
- [x] 官方 Anthropic 账号端点：用户明确决定不测（豁免），不作为本任务门禁。

### 2026-10-22 P3 图片消息契约与跨层传递

- [x] v6 worker 契约扩展：user 消息可选 `parts`（`text` / `image{mimeType,data}`），仅 user 角色允许 parts、image-only 轮次允许空 content；≤4 张图、单张 base64 ≤8 MiB、单消息 parts ≤16；文本帧预算保持 512 KiB（图片 data 置空后计量），worker 输入行预算独立放大到文本帧 + 4×8 MiB。
- [x] Rust `pi_transport`：新增 `supports_chat_request`（流式 / 非流式入口共用，图片仅对 anthropic / gemini 预设路线放行），`supports_request` 保留文本语义供 assistant 任务门控；消息投影保留 parts 顺序、复用 `validate_ai_chat_image_limits` / data URL 解码，请求预算改为 512 KiB 文本帧 + 实际图片字节。
- [x] worker `runTurn`：parts 转 Pi `TextContent` / `ImageContent`，请求含图时模型 `input: ["text","image"]` 防 Pi 1.3.0 `downgradeUnsupportedImages` 静默换占位文本；连续 user 合并保留 parts 顺序；`worker.request` 诊断只记 imagePartCount。
- [x] 诊断边界：worker `diagnosticBody` 对 anthropic base64 source / openai `image_url`·`input_image` / gemini `inlineData` 形态统一省略（对齐宿主 `without_images`），图片数据不进 stderr journal。
- [x] 回归：worker 侧 34 项 A/G 图片契约 + 真实 SDK fixture 出站断言（anthropic source.base64 / gemini inlineData、无占位降级、合并保序）；Rust 侧 38 项 pi_transport 测试（路由门控、投影、非法形态、图片预算）；完整 `npm test` 362 文件 / 4,773 项通过、1 项跳过，完整 Rust 580 项通过 / 13 项忽略，`npm run build`（含 build:pi 重建 worker）通过。
- [x] macOS 真实有预算回执（用户授权 OpenCode Go key，Go 原生协议端点）：anthropic `claude-haiku-5-5` 与 gemini `gemini-4-argon-contributor` 各一次 `completed`（128 token 出站预算），模型准确识别合成图左右色块（橄榄 / 紫），唯一终态、exit 0、零工具、无泄漏；坏图触发网关 400 "Could not process image" 被正确归一。顺带修复 `genai_transport` olive/violet PNG fixture 损坏（IDAT CRC 错误 + 尾部垃圾）。
- [x] openai 家族图片路线迁移与旧执行层退役（同日晚间完成，见上文“默认切换与旧执行器退役”）。
- [x] Windows x64 WebView 三进程全链路补验（2026-10-21，见[报告](../../material/reports/pi-windows-x64-webview-e2e-acceptance-2026-10-21.md)）。
- [x] 官方 Anthropic 账号端点：用户明确决定不测（豁免），不作为本任务门禁。

**官方端点实测暂缓决定（2026-10-22，用户确认）**：OpenCode Go 订阅 key（`oc_sk_`）只在 opencode.ai 网关有效，不能替代官方账号凭据；用户 vault 内其他供应商（DeepSeek 官方 / GLM Coding / Kimi Code / ICU 中转，ICU 仅 GPT 系 OpenAI 协议）也没有 Anthropic / Google 官方 key。后续路径：Google 官方端点可随时用 AI Studio 免费 key 补测（免费层足够一次 128-token 图片回执）；Anthropic 官方 API 需 console 充值（最低 $5），暂不为该门禁开消费。在此之前不宣称官方端点默认路线验收完成；Go 代理形态回执与"官方端点未实测"的既有口径保持不变。

### 2026-10-21 Windows x64 WebView 三进程全链路补验

- [x] 修复宿主 e2e 导航的平台 scheme：`src-tauri/src/lib.rs` 的四个 e2e 入口（chat-transport-smoke / preferences / IPC policy / AI persistence）原先把打包页硬编码为 `tauri://localhost/index.html`，而 Windows 的 WebView2 实际挂在 `http://tauri.localhost`；`tauri-runtime-wry` 对导航失败只写日志、不向调用方返回错误，于是 e2e view 从不执行、进程永不主动退出。新增 `app_page_base()` 按平台与 `cfg!(dev)` 统一生成基址。
- [x] 修复 runner 结果双载体：应用有意同时用 stdout 与 `ZPET_E2E_RESULT_FILE` 上报，Windows 上两者都到达，原「恰好一帧」判定把同一份结果算成重复帧。改为按载体收集：同一 payload 出现在两个载体算一个结果，同一来源重复上报或两处内容冲突仍然失败。
- [x] 修复 runner 隔离目录：`appData` 原先取 runner 自身 `LOCALAPPDATA`（真实用户目录），改为隔离 HOME 下的 Local AppData，并新增 Roaming AppData 供 `ai-settings.json`（Windows 的 AI 设置在 roaming，聊天历史与诊断在 local）。
- [x] 修复退役引入的跨平台回归：自动标题生成用同步 `getCredentialStatus()` 判断凭据，而该 ref 集合在非设置窗口（pet-chat / pet-quick-input / pet-story）按窗口白名单恒为空，标题请求从不出站、会话落库 `title_generation_error_code=missing-credential`。改为与聊天路径同一豁免——native credential boundary 下不把本地 ref 空值当作缺 Key，凭据仍由宿主解析、WebView 不读回明文。macOS 同样受影响，只是同一 e2e 自退役后未重跑。
- [x] 平台产物登记：WebView2 引擎目录（`webview2`）与 Windows 系统缓存（`AppData/Local/Microsoft`）作为平台产物单独登记，其余隔离 HOME 全量扫描；隔离数据清理改为带重试且失败不改变验收结论。
- [x] 结果：`npm run ops:pi-responses-webview-e2e` 在 win32/x64 上 `outcome=pass`，保存 / 运行 / 冷启动恢复 49 项断言与五次 fixture 请求（probe 16-token、chat 8192/31 tools、自动标题 8192/0 tools、cancel 主动断流、failure 503）全部通过；三档窗口横向溢出为 0，表情反馈 stage 序列与 `titleSource=ai-generated` 均成立。
- [x] 门禁（本机 Windows x64）：`npm test` 359 文件 / 4,767 项通过 / 10 跳过；`npm run build`、`npm run docs:check`、`git diff --check` 通过；`cargo test` 486 通过 / 7 忽略 / **10 失败**——失败全部是符号链接越权用例，原因是 Windows 未开开发者模式时创建 symlink 返回 `ERROR_PRIVILEGE_NOT_HELD (1314)`，与本轮改动无关，该平台事实本轮登记。
- 证据与边界见[报告](../../material/reports/pi-windows-x64-webview-e2e-acceptance-2026-10-21.md)：仍是 loopback fixture 与 debug 构建产物，不等于安装版内真实 provider 聊天。

### 2026-10-21 P3 Anthropic / Gemini 文本切片

- [x] worker / Rust 双侧放行 anthropic-messages 与 gemini-generate-content：v6/v7 请求契约、`supports_route`、probe / auth-status / 聊天 / 标题路由。
- [x] Pi 1.3.0 SDK 边界修复：anthropic 显式 reasoning off 的 NaN 预算防御（省略 + provider default）；google per-call fetch 拒绝（模块级 fetch 同引用替换 / 恢复，含默认 fetchImpl 情形）。
- [x] 端点 profile：anthropic 精确 `/v1` 转换保证最终 URL 与 native 一致；A/G 目录元数据合并要求 base 精确匹配；opencode.ai 域 session 头扩展。
- [x] 生产 worker 依赖登记：36 个分发包（新增 `@anthropic-ai/sdk`、`@google/genai` 及传递树），许可 / integrity / 确定性重建测试通过；资源 4.96→12.85 MB。
- [x] macOS 真实有预算实测：Anthropic / Gemini 各 probe 16 / 聊天 128 / 标题 128（Go 原生协议端点、用户授权 key），全部唯一终态、exit 0、无泄漏。
- [x] A/G 图片、单模型 A/G 覆盖迁移与旧执行层退役（2026-10-22 完成）。
- [x] Windows x64 WebView 三进程全链路补验（2026-10-21，见[报告](../../material/reports/pi-windows-x64-webview-e2e-acceptance-2026-10-21.md)）。
- [x] 官方 Anthropic 账号端点：用户明确决定不测（豁免），不作为本任务门禁。

### 2026-10-20 openai 家族图片与单模型 A/G 覆盖真实回执（含退役回归修复）

- [x] 发现并修复退役回归：openai-compatible 连接的单模型 A/G 协议覆盖（设置面板对 `providerId === "openai-compatible"` 连接的模型级兼容模式选项）在 10-20 默认切换后无法工作——Rust `supports_route` 与 UI 放行，但 worker `resolveModelRoute` / `isApiCompatible` 与前端 `resolveAiProviderBinding` / `isSupportedApiFormat` 把连接级协议判定套用到模型级覆盖上，判 `unsupported-api` 且请求不出站；聊天、标题、连接测试全部受影响。
- [x] 修复：`ops/pi/model-resolver.mjs` 与 `src/ai/ai-provider-bindings.ts` 按 `providerId === "openai-compatible"` 放行全部四种 wire format（对齐 Rust 路由门禁与设置 UI），品牌预设（openai / anthropic / gemini）协议家族隔离不变。
- [x] 测试：worker resolver 三 preset × A/G 覆盖放行 + 品牌预设拒绝；TS 绑定层同语义；Rust loopback `bundled_single_model_ag_overrides_share_the_compatible_connection_route` 覆盖 chat + probe 双协议出站（最终 URL、认证头、预算 8192/16、probe 无 thinking 字段）。
- [x] 真实回执（构建产物 worker + 私有 Node 24.21，修复后重建）：openai 家族图片 chat-completions（Go 网关 `deepseek-v4.1-flash`）与 responses（ICU `tokenadvent.com` `gpt-5.6-sol`）各一条；单模型 A/G 覆盖图片 anthropic（`claude-haiku-5-5`）/ gemini（`gemini-4-argon-contributor`）各一条；A/G 覆盖 16-token probe 各一条。全部唯一终态、exit 0、零工具、无泄漏，四条图片回复均准确识别合成图左右色块（橄榄 / 紫）。
- [x] 过程发现：128-token 预算对 reasoning 模型（`deepseek-v4.1-flash`）不足（思考 token 耗尽 → `length` 无文本），图片聊天回执改用 1024 出站预算；chat worker 要求宿主保持 stdin 打开（EOF = 所有者消失 → abort），operation worker 则读 stdin 到 EOF，验收脚本按此区分。
- 证据与边界见 [openai/A/G 真实回执报告](../../material/reports/pi-openai-ag-image-live-acceptance-2026-10-20.md)；官方 `api.openai.com` 端点未实测（与官方 Anthropic 端点同口径暂缓）。
- 时间口径登记：本轮实测与 git 提交的本机时钟为 2026-10-20；本任务文档早先记录将同一批 10-20 晚的退役工作标为 2026-10-21 / 2026-10-22，存在日期漂移，本轮不改写既有记录，仅登记供后续核对。

### 2026-10-20 Google 官方端点补验（AI Studio 免费层）

- [x] 图片回执：gemini 预设图片聊天经构建产物 worker + 私有 Node 24.21 到官方 `generativelanguage.googleapis.com/v1beta`，`gemini-3.5-flash`（官方回报 `modelVersion` 3.6-flash）/ 128-token 出站预算，回复准确识别合成图左侧橄榄（黄绿）与右侧紫，唯一终态 `completed`、exit 0、零工具、无泄漏。
- [x] 凭据：AI Studio 免费层新项目 `z-pet-audit` + 新 key（AQ. 前缀，仅存本机私有目录，不入库）；账号旧付费项目（预付款耗尽 HTTP 402）与其自 2026-06-19 停用的无限制 key 已排除，不用于验收。
- [x] 差异记录：官方根域 baseUrl（无 `/v1beta`）触发 Google 前端空 404——与 native 时代要求一致，生产留空默认由 Rust 规范化提供带版本地址，非 Pi 迁移回归；16-token probe 对默认思考的 Gemini 3.x 无法产出文本（`MAX_TOKENS` 无 assistant 文本，语义正确判失败），根因是 Pi 1.3.0 google 适配器在 `thinking.enabled=false` 时不发送 `thinkingConfig`，curl 已证明 `thinkingConfig.thinkingBudget=0` 可完全关闭思考。
- [x] probe 已登记为已知限制（2026-10-20 用户决定）：官方 Gemini 3.x 的 16-token probe 在 Pi 1.3.0 下无法产出文本属上游适配器限制（`thinking.enabled=false` 不发 `thinkingConfig`），不阻塞本任务的官方端点验收；保留上游修复与 z-pet 放宽该类模型 probe 预算两个候选，下一次 Pi SDK 升级 PR 复核。官方 Anthropic 端点仍按暂缓决定不推进。
- 证据与边界见 [官方 Google 端点验收报告](../../material/reports/pi-official-google-endpoint-acceptance-2026-10-20.md)。

### 2026-10-20 诊断闭环与 Responses 切片

- [x] operation 私有详细诊断、同 requestId / owner、凭据脱敏、ready / terminal / exit 校验和取消回收。
- [x] DeepSeek 与 OpenCode Go 实际 16-token probe 成功；不提高预算，不把 reasoning-only / HTTP 200 当成功。
- [x] custom Responses 的 chat / title / auth / probe 共用实现；真实 SDK fixtures、宿主 loopback 与三次有预算实网验收完成。
- [x] 显式 OpenAI Chat / Responses 配置可选择并保存；连接身份、credentialRef、wire model 与默认选择不丢失。
- [x] macOS 专用 Pi / Responses WebView：保存 → 冷启动 → probe → 聊天 / 自动标题 → 冷启动恢复；表情、取消、503 失败与不重放通过。
- [x] 全 provider 默认切换及其后旧执行层删除（2026-10-22 完成）；Windows x64 WebView 三进程实测补验已于 2026-10-21 跑通。

接管 / 删除 / 保留调用者清单与早先实网证据见 [切片报告](../../material/reports/pi-responses-slice-acceptance-2026-10-20.md)；专用 WebView 方法、最终工件与工程门禁见 [WebView 报告](../../material/reports/pi-responses-webview-acceptance-2026-10-20.md)。以下为按时点追加的历史记录；早期“仍待接回 / probe 失败”不覆盖当前摘要。

### 历史推进记录

- `src/ai/ai-provider-bindings.json`、`ai-provider-bindings.ts` 和 `ops/pi/model-resolver.mjs` 现在共同覆盖 26 个 preset；未知 preset / API、provider mismatch、keyless compatible 和四条 GLM / Z.ai 套餐路线有边界测试。
- `ops/pi/model-catalog.mjs` 与 protocol-7 `model-catalog-worker.mjs` 提供无密钥、稳定排序、revision/profile/filter 绑定的分页 DTO；`npm run build:pi` 在构建期生成 `model-catalog-data.json`，运行时不导入 `providers/all`。
- `ai_get_model_catalog` 与 `ai-tauri-model-catalog-runner.ts` 接入窄目录查询；普通聊天协议仍为 v6，`servicePresetId` 已贯穿 Tauri 文本 / 流式 Pi 请求并保留旧调用兼容。
- `ops/pi/upstream-check.mjs` 和 `npm run ops:pi-upstream-check` 提供离线候选快照、schema envelope 校验、锁文件随机临时名原子更新、可创建父目录的 nested report、差异报告和无重复 PR 判定；CI 自动建 PR 仍未启用。
- P2a 契约基础已打包：`operation-worker.mjs`、`auth-status-worker.mjs`、`probe-worker.mjs` 使用 `operationProtocolVersion: 7`；Rust 独立 ready 5 秒、auth-status 执行 5 秒、probe 执行 30 秒，并严格要求 ready + 单一 operation frame、request/operation 匹配、EOF 与 exit 0。Pi 已接管的兼容 Chat auth-status 会将当前 key 限定在一次性 stdin 的临时 CredentialStore 中供 `checkAuth()` 读取，`none` 不转发 key；probe 的自定义兼容路线显式传递 `credentialPolicy`。合法请求失败只返回有限 `error` frame，未知错误归一为 `provider-unavailable`，不带 message、status 或 secret；当前仍不能据此宣称 P2a 闭环。
- 本轮针对性 worker / runner / TypeScript / Rust 和 Pi 构建测试均通过；最终私有 Node 24.21 下完整 `npm test` 为356个文件 / 4,633项通过 / 无跳过，完整 Rust 测试为563项通过 / 13项忽略；另4项原生确定性 ignored loopback显式通过。最终 `npm run build` 及修复后 macOS 调试包15项自检通过。有限真实 provider 与新版 macOS 工件已取得证据，但 P2a/P2b/P3 完整路线、Windows 和旧实现删除仍未完成，任务保持 doing。
- 2026-10-19 实现在 `dev` 提交：P1 为 `5b5623ed`，P4 为 `dde71ae7`；提交前重跑上述门禁，并实测 `npm run ops:pi-upstream-check` 对相同快照返回 `no-change` 且不改写锁文件。
- 后续真实验收修复和新版 macOS 调试包证据见 [2026-10-19 报告](../../material/reports/pi-convergence-live-acceptance-2026-10-19.md)。私有 Node 的真实集成覆盖替代早先系统 Node 22.15 提前跳过的结果，不能再将该入口标为本轮未验收。
- 2026-10-19 后续提交：`c4923504` 接入设置页连接认证状态入口，并以 `configured` / `missing` / `unavailable` 三态展示宿主返回值；新增设置面板、runner、应用状态和 Tauri 边界的定向回归，共 113 项通过。该提交本身不改变默认 `ai_test_connection` 路由，也不把配置状态宣称为 Pi `checkAuth()` 或网络连通性证明。随后本轮工作将已被 Pi 接管的兼容 Chat 路线接到 protocol-7 probe；`8c5221b5` 整理 AI 服务编辑弹窗布局；这些提交均属于当前 `dev` 工作区提交。
- 2026-10-19 继续核验时完整 `npm test` 曾在当前会话超过观察窗口而无终态输出，不能把该次超时当作通过或失败证据；后续已重新运行并记录明确终态。P2a 仍未闭环：chat/title 共享 resolver 复用、probe 诊断完整回接、不同 provider 的 16-token 真实兼容性、Windows 证据及旧 native 路线退役仍待完成。
- 2026-10-19 运行时继续推进提交 `e862b6ec`：构建期目录快照新增受限的 `reasoning`、`compat`、`thinkingLevelMap` 执行元数据；Pi turn 仅在精确 `servicePresetId`、`catalogProviderId`、模型 ID 与 API 匹配时合并，未命中保持原兼容模型。16-token probe 显式请求 `reasoning: "off"`，DeepSeek loopback 验证发出 `thinking: { type: "disabled" }`；OpenCode Go 的目录/API 不匹配验证不会猜测 thinking 字段。当前定向 Pi 测试 16 文件 / 340 项通过。
- 同日重新运行完整 `npm test`：356 个测试文件、4,639 项通过、1 项跳过；`npm run build` 通过。该提交只改善探针兼容元数据；随后默认 `ai_test_connection` 接入在本轮完成，仍不把 loopback 证据升级为真实 provider 或 Windows 验收。
- 2026-10-19 后续切片：`src-tauri/src/commands/ai/connection_tests.rs` 在 Pi runtime 已接管且路线满足兼容 Chat contract 时调用 protocol-7 `probe`，沿用 service preset、credential policy、base URL 和模型 ID；成功终态只生成无状态码的连接诊断，失败保留 Pi 脱敏错误类别。非 Pi 路线继续走既有 native probe，旧调用和无 Pi runtime 环境不改变。随后 `ai_get_auth_status` 对同一兼容 Chat 范围通过一次性 stdin 临时 CredentialStore 调用 Pi `checkAuth()`，`none` policy 不传 key；结果和诊断不含 secret。定向 Rust connection-test 回归 13 项通过；用用户授权的 OpenCode Go key 对 `kimi-k3` 的固定 16-token bundled probe 仍以 `provider-unavailable` 失败，未打印 key；同凭据的普通短文本与受控读取通过，见脱敏报告。该切片不等于 P2a 闭环：聊天与 probe 仍未共用完整 auth adapter，Windows 和其他 provider 路线仍待验收。
- 2026-10-20 继续收敛认证边界：新增 `ops/pi/connection-auth.mjs`，聊天 worker 与 auth-status worker 共用 provider-scoped 临时 `CredentialStore` / API-key resolver；聊天请求不再通过 `streamSimple` options 绕过该 resolver，keyless 仍仅使用内部占位并在 fetch 边界移除 Authorization。新增共享适配器隔离、无 ambient credential、keyless 语义回归；Pi worker 定向 90 项测试通过，`npm run build:pi` 通过。该切片仍不等于共享 model resolver 或 P2a 完成。
- 2026-10-20 继续收敛执行边界：聊天 worker 通过共享 `model-resolver.mjs` 按 `servicePresetId` 解析 provider / API / wire model，再与 probe 的同一 resolver 复用；未知 preset、provider mismatch、协议不匹配和必填凭据缺失在出站前失败，不从 endpoint 或模型名猜测。probe operation error 仅允许回接 100—599 的 HTTP 状态码，Rust 严格校验后填入既有连接诊断 `statusCode`，不携带原始响应或 secret；worker / Rust 定向合同测试通过。P2a 仍未完成完整标题、诊断和真实平台矩阵验收。
- 2026-10-20 本轮继续贯通共享边界：协议 v6 的聊天与标题请求现在显式传递 `credentialPolicy`，由同一 provider-scoped auth adapter / `model-resolver.mjs` 解释；`none` 在出站边界保持无 `Authorization`。probe 将同一解析输入传入共享 `runTurn`，避免 keyless preset 被二次解析为 required；auth-status 先规范化 legacy provider，再按解析后的上游 provider 隔离临时凭据。`ai_test_connection` 的成功、失败和有限 HTTP 状态现在写入低敏 `ai-connection-test` 摘要，不写正文、URL 凭据或原始错误；operation worker 的详细 stderr / 完整 trace 仍待后续接回。P2a 仍未完成真实平台矩阵、其他协议切换和旧 native 路线退役。

## 来源与核验

核验日期 2026-10-18（UTC+8）。Pi 官方源码固定 v1.3.0 / `71023aec1546d6d677a65669c5665c0927ce0dd0`；本机已安装同版本 pi-ai/pi-agent-core。OpenCode 固定 v1.19.3 / `e3c4eb242585dcd77be1a867391b7c25fd47ce52`。当前目录请求只读，无用户 Key；没有运行完整 OpenCode 原型，未把源码可行性当作已通过实机验收。

- [P1] [Pi AI provider/Models、动态目录和认证契约](https://github.com/earendil-works/pi/blob/71023aec1546d6d677a65669c5665c0927ce0dd0/packages/ai/README.md)、[公开 Models 类型](https://github.com/earendil-works/pi/blob/71023aec1546d6d677a65669c5665c0927ce0dd0/packages/ai/src/models.ts)。本机快照生成时间为 2026-10-15T19:00:55.287Z；静态 provider 不自动刷新。
- [P2] [Pi 官方模型生成器](https://github.com/earendil-works/pi/blob/71023aec1546d6d677a65669c5665c0927ce0dd0/packages/ai/scripts/generate-models.ts)、[官方目录发布工作流](https://github.com/earendil-works/pi/blob/71023aec1546d6d677a65669c5665c0927ce0dd0/.github/workflows/publish-model-catalog.yml)。
- [P3] [Pi CredentialStore 类型](https://github.com/earendil-works/pi/blob/71023aec1546d6d677a65669c5665c0927ce0dd0/packages/ai/src/auth/types.ts)。
- [P4] [Pi coding-agent 内部远端目录包装](https://github.com/earendil-works/pi/blob/71023aec1546d6d677a65669c5665c0927ce0dd0/packages/coding-agent/src/core/remote-catalog-provider.ts)、[ModelRuntime](https://github.com/earendil-works/pi/blob/71023aec1546d6d677a65669c5665c0927ce0dd0/packages/coding-agent/src/core/model-runtime.ts)。不把内部 loader 当公开 API，不只为读目录引入完整 coding-agent。
- [P5] [Pi 目录表示与版本路由](https://github.com/earendil-works/pi/blob/71023aec1546d6d677a65669c5665c0927ce0dd0/scripts/model-catalog-protocol.ts)、[最低客户端版本](https://github.com/earendil-works/pi/blob/71023aec1546d6d677a65669c5665c0927ce0dd0/scripts/publish-model-catalog.mjs)。当日读取带 `pi-version=1.3.0` 的 OpenAI typed shard 成功，含 45 条模型，返回 ETag 和 Last-Modified；不代表其他 shard 已逐一验收。
- [O1] [OpenCode server](https://github.com/anomalyco/opencode/blob/e3c4eb242585dcd77be1a867391b7c25fd47ce52/packages/web/src/content/docs/server.mdx)、[SDK 启动 helper](https://github.com/anomalyco/opencode/blob/e3c4eb242585dcd77be1a867391b7c25fd47ce52/packages/sdk/js/src/v2/server.ts)、[core package](https://github.com/anomalyco/opencode/blob/e3c4eb242585dcd77be1a867391b7c25fd47ce52/packages/core/package.json)。
- [O2] [OpenCode prompt 合成](https://github.com/anomalyco/opencode/blob/e3c4eb242585dcd77be1a867391b7c25fd47ce52/packages/opencode/src/session/llm/request.ts#L57)、[环境注入](https://github.com/anomalyco/opencode/blob/e3c4eb242585dcd77be1a867391b7c25fd47ce52/packages/opencode/src/session/system.ts#L69)。
- [O3] [OpenCode managed 配置](https://github.com/anomalyco/opencode/blob/e3c4eb242585dcd77be1a867391b7c25fd47ce52/packages/opencode/src/config/config.ts#L530)、[工具发现](https://github.com/anomalyco/opencode/blob/e3c4eb242585dcd77be1a867391b7c25fd47ce52/packages/opencode/src/tool/registry.ts#L184)。
- [O4] [OpenCode MCP 工具调用](https://github.com/anomalyco/opencode/blob/e3c4eb242585dcd77be1a867391b7c25fd47ce52/packages/opencode/src/mcp/catalog.ts#L42)、[可信 tool hook](https://github.com/anomalyco/opencode/blob/e3c4eb242585dcd77be1a867391b7c25fd47ce52/packages/opencode/src/session/tools.ts#L393)。

本轮经运行时边界、目录同步两路只读复核，修正了 OpenAI Responses 分期、目录按需导入、认证状态接线和 probe 预算。已生成任务索引，`npm run docs:check` 与 `git diff --check` 通过。方案初稿仅验证源码/API事实与文档引用，实际迁移、上游升级自动化、OAuth与热更验收均属于后续切片。

2026-10-18 初稿提交 `8bc4bc88` 前验证：当时共享工作区 `npm test` 通过（344 个测试文件；4,396 项通过、1 项跳过），`npm run build` 通过（含 Pi worker 打包、TypeScript 和 Vite；保留既有大 chunk 提示），文档与 diff 检查通过。此结果不替代目标平台安装包或真实 provider 验收；该提交仅包含本方案、目录维护调查、0036 事实修订及相关索引，并行 UI / 记忆调研改动不纳入。

2026-10-18 实施规划轮验收：目录映射、运行时边界、平台与退役门禁经三路只读复核；补齐 keyless、unknown 元数据、分页 cursor、请求归属及成功终态约束。程序比对确认 0036 表中 26 个 preset ID 与当前源码逐项、同序、无重复对应；0129 唯一状态位置已移至 ready，索引和引用已更新。`npm run docs:index`、`npm run docs:check` 与工作区 / 暂存区 `git diff --check` 通过。本轮仅修改规划文档，未重跑运行时代码测试或构建，不把初稿的验证结果记为后续实现证据。

2026-10-18 用户要求提交后，在当前 `dev` 工作区补跑提交门禁：`npm test` 通过（344 个测试文件，4,396 项通过、1 项跳过），`npm run build` 通过（含 Pi 打包、TypeScript 与 Vite，保留既有大 chunk 提示），`npm run docs:check` 与 diff 检查通过。提交范围仅为本轮实施规划、任务状态、关联索引 / 引用及 0128 验收基线说明；不表示执行迁移或真实 provider 验收已完成。

## 收尾记录

2026-10-21（本机时钟）收尾。P1—P4 全部交付：随包 Pi 目录与绑定表、共享 resolver / 认证、协议 v6 聊天与 v7 operation 契约、默认切换与旧执行器（`genai_transport`、四种手写 native wire adapter、WebView AI SDK 执行器及其依赖）退役、`ops/pi/upstream-check.mjs` 候选升级检查。平台与真实 provider 证据：macOS Apple Silicon 与 Windows x64 的安装包 / 随包运行时自检、WebView 全链路 e2e、CI 身份包内真实 probe / 聊天 / 自动标题、图片与受控工具真实回执均已通过，见各轮报告与[macOS 退役后补验收报告](../../material/reports/pi-macos-post-retirement-acceptance-2026-10-21.md)。工程门禁：macOS `npm test` 362 文件 / 4,828 项、`cargo test` 487 通过 / 7 忽略 / 0 失败、`npm run build`、`npm run docs:check`、`git diff --check` 通过。

明确豁免：官方 Anthropic 账号端点由用户决定不测（需 console 充值），不作为门禁；官方 Google 端点已用免费层 key 完成图片回执。未启用项：`ops/pi/upstream-check.mjs` 的 CI 自动 PR、目录热更与 OAuth 属于 ZP-2026-0036 或后续任务，不在本任务范围。回滚方式为回退整个已验收应用版本。ZP-2026-0036 保持自身真实状态，不随本任务关闭。
