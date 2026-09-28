# 智谱 ZCode 连接与 Provider 配置调查

> 类型：外部方案与产品调查；本报告是 [ZP-2026-0090](../../tasks/verifying/ZP-2026-0090-zcode-zhipu-account-and-coding-plan-route.md) 的证据输入，不构成已批准的架构决策。
> 核对日期：2026-09-28（UTC+8）。所有结论来自当日获取的官方文档与固定 tag 源码，未安装 ZCode、未注册智谱账号、未发起真实账号登录或计费请求。

## 调查问题

z-pet 需要为智谱 GLM 提供可理解的连接路径，并把 ZCode 的首启账号连接、Coding Plan / 通用 API 区分和远端模型权限机制核对成可引用的外部事实，避免把 ZCode 的桌面账号服务误当成 z-pet 的运行时依赖（见 [ZP-2026-0092](../../tasks/verifying/ZP-2026-0092-ai-provider-benchmark-and-documentation-baseline.md)）。

## 调查快照

| 来源 | 固定版本 / 时点 | 说明 |
| --- | --- | --- |
| [ZCode 官方文档：连接模型与套餐](https://zcode.z.ai/cn/docs/configuration) | 在线文档，2026-09-28 核对；页面截图文件名含 20260610–20260828 日期，可作内容时点旁证 | 首启入口、BigModel / Z.ai 连接、API Key、自定义供应商、能力判定与代理范围 |
| [ZCode 官方文档：开始使用](https://zcode.z.ai/cn/docs) | 在线文档，2026-09-28 核对 | 产品定位（Agentic Development Environment）、核心能力与订阅权益表述 |
| [zai-org/ZCode 开源仓库](https://github.com/zai-org/ZCode) | tag [`v3.14.3`](https://github.com/zai-org/ZCode/tree/v3.14.3) = commit [`29628c9acdb8`](https://github.com/zai-org/ZCode/commit/29628c9acdb81b703bbd4080c207a0e7ce5e276e)（作者日期 2026-09-23），Apache-2.0，仓库创建于 2026-09-20 | 客户端（Electron）、后端、Web、共享 UI、Agent CLI / TUI 源码；`pnpm` monorepo |
| [内置 Provider 目录](https://github.com/zai-org/ZCode/blob/v3.14.3/config/provider/zcode-builtin.json) | 同上 tag；`schemaVersion: 1`、`revision: 30` | 随客户端分发的 provider / model 模板事实 |
| [Provider 配置源码](https://github.com/zai-org/ZCode/tree/v3.14.3/packages/provider) | 同上 tag | 内置目录、个人配置与账号权益三层 overlay 的实现 |

仓库溯源限制：zai-org/ZCode 的 Git 历史只有 3 个提交（2026-09-20 `Initial commit` 与 `feat: open source`、2026-09-23 `feat: update v3.14.3`），没有开源之前的开发历史；仓库于 2026-09-20 创建并开源（同期媒体广泛报道的“静默上传”风波与整改开源），本报告不依赖对该事件的任何判断，只使用仓库与文档当前内容。

## 可核对的外部事实

### 首启与配置入口

- 首次启动且尚无可用模型时，欢迎页提供三个入口：**连接 Z.ai 继续使用**、**连接 BigModel 继续使用**、**使用 API Key**。前两条弹出平台授权窗口，等待认证通过后自动绑定账号；第三条直接进入模型供应商配置。
- 已进入应用后，配置入口在对话框模型选择器底部「管理模型」，进入 设置 → 模型设置 面板。
- 供应商页右上角可在「编程套餐」（账号绑定）与「API Key」两种连接方式之间切换；团队套餐按组织显示为独立条目，席位管理必须到 BigModel 网页端完成；应用内可浏览、订购套餐并查看额度。

来源：[官方配置文档](https://zcode.z.ai/cn/docs/configuration)。

### BigModel（国内）/ Z.ai（海外）endpoint 区分

- **Coding Plan 专属 endpoint（OpenAI 协议）**：BigModel 为 `https://open.bigmodel.cn/api/coding/paas/v4`，Z.ai 为 `https://api.z.ai/api/coding/paas/v4`。官方明确这两个地址**不能**替换为通用 endpoint（`https://open.bigmodel.cn/api/paas/v4` / `https://api.z.ai/api/paas/v4`）。
- **资源包 / 充值余额场景**应使用 OpenAI 协议通用 endpoint；Anthropic 接口只有在账号**从未购买过 Coding Plan** 且已获得额外加白时才会消耗余额，购买过套餐的账号（无论是否用完、是否到期）不会从余额扣费。也就是说，账号购买历史会改变同一 Anthropic 端点的计费行为，这是智谱账号体系的事实，不是协议层可探测的差异。
- 开源仓库内置模板与文档口径存在一条值得注意的差异：v3.14.3 内置目录中 `zai-api` / `bigmodel-api`（Coding Plan，access type `zhipu-coding-plan-api-key`）绑定 `anthropic-messages` 协议与 `https://api.z.ai/api/anthropic` / `https://open.bigmodel.cn/api/anthropic`；`zai-standard-api` / `bigmodel-standard-api`（普通 API key）绑定 `openai-chat-completions` 与 `.../api/paas/v4`。即 Coding Plan 在产品内存在「账号套餐走 Anthropic 兼容端点」与「API Key 手动填写 OpenAI 兼容 coding 端点」两条官方接线，文档页描述的是后者。
- 内置 Coding Plan 模板只附带 `GLM-5.3`、`GLM-5.3-Flash` 两个内置模型 ID；标准 API 模板附带 24 个内置模型 ID（21 个 GLM 系列加 `codegeex-4`、`charglm-4`、`emohaa`，2026-09-29 复核）。同一份目录还包含 OpenCode Go / Zen 的六个模板（例如 `openai-chat-completions` + `https://opencode.ai/zen/go/v1`），说明 ZCode 也把 OpenCode 订阅入口当作普通兼容服务管理。

来源：[官方配置文档](https://zcode.z.ai/cn/docs/configuration)、[zcode-builtin.json](https://github.com/zai-org/ZCode/blob/v3.14.3/config/provider/zcode-builtin.json)。

### 模型权限与能力事实来源

- 官方文档反复强调「可用模型以账号权限和供应商返回的模型列表为准」：账号连接后按权益返回模型，API Key 模式也可点击「添加模型」补充。
- Coding Plan 内置模型的**上下文窗口由服务端统一下发**，本地修改会在下一次同步时恢复为官方值（官方说明这是有意设计）；自定义供应商的模型上下文窗口可本地修改；名称以 `[1m]` 结尾的模型固定按 1M 上下文处理。
- 图片输入能力判定为三态：**支持**（保留并发送）、**不支持**（请求前移除图片数据并以文字提示替代）、**能力未知**（不提前拦截，由服务端最终裁决，可能直接报错）。模型 ID 参与能力匹配但不是唯一依据：同一个 GLM 模型经不同供应商或协议接入，判定结果可能不同。
- 思考强度按模型实际能力显示不同档位，并按协议转换参数（OpenAI 兼容接口用顶层 `reasoning_effort`，Anthropic 兼容接口用 `thinking` / `effort`）；同名模型的第三方部署可能只接受更低档位（文档举例 DeepSeek V4 官方端点接受 `max`，部分第三方部署只接受 `xhigh` 及以下，选最高档返回 400）。

来源：[官方配置文档](https://zcode.z.ai/cn/docs/configuration)。

### Provider 配置分层与凭据边界（源码）

- Provider 配置分三层：随客户端分发的 `zcode-builtin` 目录、用户 personal providers，以及由账号事实投影出的第三层 account overlay。`sources.ts` 注释明确：**overlay 只保存账号权益约束（models）；Token、API Key、Header 与账号身份不得写入 Config**。
- 账号事实未到达时，基于内置目录生成 fail-closed 的 unentitled overlay（`zhipu-account` access 默认 `entitled: false`），不会把未确认的账号当成可用。
- 账号 provider 状态机为 `available / pending / unavailable / unknown` 加 `entitled` 与 `unavailableReason`；`unknown` 沿用上一轮展示事实，避免一次网络抖动把「明确无权益」降级成原因未知；账号 / 组织身份变化会禁止沿用旧快照。
- 用户侧本地配置文件为 `~/.zcode/v2/config.json`；官方文档说明供应商 `options` 只识别 `apiKey`、`baseURL`、`apiKeyRequired`、`headers` 等连接参数，手动加入的其他字段（如 `reasoning_effort`）不会写入请求体，也不会有报错提示。
- 桌面端账号登录与后端服务请求**不走**应用内 HTTP 代理；模型 API、MCP、WebFetch、终端子进程、插件市场和应用内页面走代理；默认不读取系统 `HTTP_PROXY` / `HTTPS_PROXY` 环境变量；修改代理需重启。

来源：[account-provider-resolution.ts](https://github.com/zai-org/ZCode/blob/v3.14.3/packages/provider/src/account-provider-resolution.ts)、[sources.ts](https://github.com/zai-org/ZCode/blob/v3.14.3/packages/provider/src/sources.ts)、[官方配置文档](https://zcode.z.ai/cn/docs/configuration)。

## 对 z-pet 的适配边界

以下是与 [ZP-2026-0090](../../tasks/verifying/ZP-2026-0090-zcode-zhipu-account-and-coding-plan-route.md) 和 [ADR 0006](../../KB/decisions/0006-agent-product-benchmark-baseline.md) 对齐的推论，不是 ZCode 对 z-pet 的要求。

可借鉴（按 z-pet 自有框架重述）：

- 「编程套餐 / 通用 API」作为两个显式服务模式呈现，endpoint 与账号类型绑定展示，用户不靠隐藏字段猜测地址。
- 账号 / 远端返回的模型权限只作为**候选事实**：默认不启用订阅外模型，能力未知保持三态表达。这与 z-pet 已落地的模型候选化（ZP-2026-0088）方向一致；ZCode 的 fail-closed account overlay 是同一原则在账号权益维度的实现。
- 图片能力「支持 / 不支持 / 能力未知」三态与请求前拦截策略，可与 z-pet 的 route-level vision 判定互相印证。
- Coding endpoint 不能与通用 endpoint 互换、同名模型在不同协议下能力判定不同，这两条应进入 z-pet 的连接诊断与错误提示语料。

不可照搬：

- OAuth / 账号授权窗口、编程套餐绑定、应用内购套餐、额度与用量展示、团队席位管理：这些是智谱账号服务与商业能力。z-pet 当前没有 OAuth，是否引入由 ZP-2026-0090 单独决策记录确认，不因 API Key 路线实现而隐式承诺。
- `~/.zcode/v2/config.json` 与 ZCode 桌面运行时的任何本机状态：不是 z-pet 的配置或凭据来源；对应地，z-pet 的 `~/.zpet/credentials.json` 也不对 ZCode 开放。
- 服务端统一下发 Coding Plan 内置模型上下文窗口的机制：z-pet 不运营模型服务，模型 metadata 只能来自远端发现与显式确认，不能伪造服务端权威。
- Anthropic 端点按账号购买历史计费的加白规则：属智谱账号体系事实，z-pet 只需在错误类别与修复建议中区分 endpoint 与账号类型，不实现计费判断。

## 局限

- 官方在线文档未提供可固定的版本号，只能记录核对时间；页面截图文件名（20260610–20260828）表明内容至少更新至 2026-08。
- 未安装 ZCode、未注册 BigModel / Z.ai 账号、未实测 OAuth 流程或任何 endpoint；所有交互描述来自官方文档文字与截图，源码结论来自 v3.14.3 静态阅读。
- 智谱 API、模型与套餐变化很快（体验额度、积分制、模型清单在 2026-08 至 2026-09 间多次调整）；引用本文任何数值前需按任务需要复核官方页面。
- 开源仓库自 2026-09-20 才存在且无更早历史，无法用 Git 历史追溯实现演变；后续版本可能改变内置目录结构（`revision` 字段即为目录版本号）。
- 本报告不批准任何运行时依赖、OAuth 引入、默认 backend 变更或公开发行事项。
