# 桌宠 Web Search 开源实现调查

调查日期：2026-09-19。用户目标：桌宠具备联网搜索，尽量开箱即用，不要求额外申请搜索 API Key；本轮继续实现和验证。实施由 [ZP-2026-0052](../../tasks/done/ZP-2026-0052-companion-web-search.md) 跟踪。

## 调查方法与版本

通过 GitHub 官方仓库 tree API 获取 HEAD SHA，再读取该 SHA 的源码。浏览器核对 Cherry Studio 仓库和 Exa 官方文档，并对 Exa 匿名入口发起一次真实搜索。源码临时副本不入库，以下永久链接可以重取。版本代表调查时事实，不代表这些项目未来行为。

| 项目 | 源码版本 | 主要观察 |
| --- | --- | --- |
| Cherry Studio | `6ae3b04f7aefb76f8828780b7f147960212f69ad` | 主进程 WebSearchService + provider driver，区分关键词搜索和 URL 提取；提供 Exa MCP 免 Key 路径 |
| OpenCode | `ae93d4afb3e414a541f520e062be924573b126e1` | 专用 websearch 工具；Exa / Parallel 托管 MCP；单独权限、超时与模型工具循环 |
| Open WebUI | `0a7c15832fb30b1903753e83f81dc7d27e5b0944` | 多搜索 provider，统一 SearchResult；DuckDuckGo/DDGS 与自建 SearXNG；搜索和页面读取分开 |
| OpenClaw | `10b13070c4afb9f4c5ecefab01212ef5511246d3` | 统一搜索结果与外部内容标识；搜索、抓取、浏览器分工；免 Key provider 显式选择 |

## 各项目的实现

### Cherry Studio：宿主服务与 provider 适配

`WebSearchService` 读取 provider 和执行配置，检查能力、Key、地址是否就绪，再调用对应 driver；结果后处理、压缩和 fallback 留在服务层。搜索 provider 不等同于聊天模型 provider。

`ExaMcpProvider` 在 Electron 主进程发 HTTP 请求，调用远端 `web_search_exa`；Key 可选，超时 25 秒，合并调用者取消信号。它兼容 SSE 与直接 JSON，并把文本块转换为标题、URL 和内容。调查时真实 Exa 返回 `Highlights:`，因此不能假定响应总以 `Text:` 开始，也不能只用空行分割文章后丢弃正文段落。

可借鉴 provider 与模型解耦、宿主网络边界、受控取消；首版无需复制整套多 provider 配置、压缩与降级系统。

来源：[搜索服务](https://github.com/CherryHQ/cherry-studio/blob/6ae3b04f7aefb76f8828780b7f147960212f69ad/src/main/services/webSearch/WebSearchService.ts)、[Exa MCP driver](https://github.com/CherryHQ/cherry-studio/blob/6ae3b04f7aefb76f8828780b7f147960212f69ad/src/main/services/webSearch/providers/mcp/ExaMcpProvider.ts)、[工具入口](https://github.com/CherryHQ/cherry-studio/blob/6ae3b04f7aefb76f8828780b7f147960212f69ad/src/main/ai/tools/adapters/aiSdk/builtin/WebSearchTool.ts)。

### OpenCode：轻量搜索工具接入已有 Agent

`websearch` 先展示查询和 provider 元数据，走独立 `websearch` 权限，再请求搜索服务，返回内容给模型继续处理。调查版本同时支持 Exa 与 Parallel：环境覆盖和运行时 flag 可以指定，否则按 session checksum 选择；不能沿用旧印象写成“始终只用 Exa”。

`mcp-websearch.ts` 使用 HTTP JSON-RPC `tools/call`，接受 JSON 或 SSE。Exa 默认 URL 不含 API Key，Parallel 同样有匿名入口。调用 timeout 为 25 秒。`webfetch` 是另一个工具，页面读取并非搜索的隐式无界扩展。

可借鉴“已有工具循环 + 固定搜索服务”的小切片；z-pet 首版明确 Exa，避免照搬 A/B 选择、转发 session/model 元数据或失败时静默改投其他服务。

来源：[websearch](https://github.com/anomalyco/opencode/blob/ae93d4afb3e414a541f520e062be924573b126e1/packages/opencode/src/tool/websearch.ts)、[MCP HTTP adapter](https://github.com/anomalyco/opencode/blob/ae93d4afb3e414a541f520e062be924573b126e1/packages/opencode/src/tool/mcp-websearch.ts)、[webfetch](https://github.com/anomalyco/opencode/blob/ae93d4afb3e414a541f520e062be924573b126e1/packages/opencode/src/tool/webfetch.ts)。

### Open WebUI：多来源与可重复的研究循环

后端将 provider 结果归一为 link/title/snippet。DuckDuckGo 路径通过 Python `ddgs` 调用，显式处理代理，backend 默认 auto，不能理解成永远只访问 DuckDuckGo。SearXNG 路径请求已配置实例的 JSON search 接口。

官方 Agentic Search 文档把 `search_web` 与 `fetch_url` 分开，让模型根据已返回材料继续搜索或读页面。我们可复用这一工具分工；现有 Pi 已有循环，无需先接向量库或另建 RAG 系统。SearXNG 不要 Key，但仍需实例部署、JSON format 配置和运维，不符合普通桌宠用户的零配置首选。

来源：[结果类型](https://github.com/open-webui/open-webui/blob/0a7c15832fb30b1903753e83f81dc7d27e5b0944/backend/open_webui/retrieval/web/main.py)、[DDGS](https://github.com/open-webui/open-webui/blob/0a7c15832fb30b1903753e83f81dc7d27e5b0944/backend/open_webui/retrieval/web/duckduckgo.py)、[SearXNG](https://github.com/open-webui/open-webui/blob/0a7c15832fb30b1903753e83f81dc7d27e5b0944/backend/open_webui/retrieval/web/searxng.py)、[Agentic Search 官方文档](https://docs.openwebui.com/features/chat-conversations/web-search/agentic-search/)。

### OpenClaw：搜索、网页读取和浏览器是三种能力

官方文档明确搜索是轻量 HTTP 工具；动态页面或已登录站点交给 browser，已知 URL 交给 web_fetch。搜索结果区分结构化链接列表、带引用回答和错误，外部内容带不可信标识；还具备查询缓存。免 Key provider 包含 DuckDuckGo、Parallel Free 等，但不会因为没有付费 Key 就自动选中它们，provider 选择本身影响查询发给谁。

DuckDuckGo 被明确标为非官方 HTML 接入，可能遇到站点变化与反自动化限制；它适合作为未来可选方案，不作为首版唯一基础。z-pet 沿用任务级明确授权，并在审批展示 Exa 与查询；不复制整个插件 provider 系统。

来源：[固定版本 Web Search 文档](https://github.com/openclaw/openclaw/blob/10b13070c4afb9f4c5ecefab01212ef5511246d3/docs/tools/web.md)、[Web Fetch](https://github.com/openclaw/openclaw/blob/10b13070c4afb9f4c5ecefab01212ef5511246d3/docs/tools/web-fetch.md)、[DuckDuckGo 官方说明](https://docs.openclaw.ai/duckduckgo-search)。

## 免 Key 路线比较

| 路线 | 普通用户额外准备 | 优点 | 首版判断 |
| --- | --- | --- | --- |
| Exa 托管 MCP | 无搜索 Key / 登录 | 官方匿名模式，已有桌面 Agent 实例，返回链接与摘录 | 默认来源；明确免费限流，不承诺无限或永久免费 |
| Parallel Free MCP | 无搜索 Key | 同类托管搜索，OpenCode / OpenClaw 有接入 | 留作后续显式可选；本轮未作真实请求验收 |
| DuckDuckGo HTML / DDGS | 不要 Key，需解析/依赖 | 无账号门槛 | 页面结构、挑战页、网络限制增加维护成本 |
| 自建 SearXNG | 需要部署或指定实例 | 自控检索后端，可选上游引擎 | 高级配置后续项，不能把公共实例当可靠默认服务 |
| Tavily / Brave / Exa API | 搜索 Key | 结构化参数和账户额度 | 与本轮免 Key 优先不一致，预留适配边界即可 |
| 模型原生搜索 | 特定模型与接口 | 模型协议可自带引用 | 不能普遍覆盖用户已有 compatible 聊天连接 |

Exa 官方说明明确有 Keyless、OAuth、API key 三种模式；匿名模式有速率限制。该事实只支持“无需另配搜索 Key”，不支持“离线搜索”“所有网络都可用”或“无服务成本”。[官方 Exa MCP 文档](https://exa.ai/docs/reference/exa-mcp)（页面显示 2026-09-16 更新；2026-09-19 核对）。

## 对 z-pet 的落地结论

用户已确认继续实现免 Key 搜索。首版沿用当前受支持的 macOS Apple Silicon、Chat Completions 纯文本 Pi 助理路由：

- 模型只看 `web_search({query,numResults?})`，Rust 宿主拥有固定 Exa 地址、网络、取消、授权与记录；搜索不借用文件 path 校验，不让模型选择 endpoint。
- Pi 工具与文件操作共享总预算，搜索另有小预算；结果保留查询、provider、搜索时间、摘录、实际 URL 和截断状态。搜索时间不是文章发布日期。
- 需审批模式首次展示本任务查询和 Exa，批准后复用本任务搜索授权；完全开放直接执行。拒绝后不能经终端绕行。查询不附带整段对话、文件正文或 LLM Key。
- 使用既有工作状态和停止行为；回答通过已有 Markdown 链接引用实际来源。首版不新增来源数据库、浏览器自动化、任意 URL 抓取或多 provider 设置页。
- 超时、限流、协议错误与空结果分别处理；失败不得伪装成成功搜索。外部内容仅作为材料，不得覆盖用户指令或申请权限。

这是有边界的公共搜索首版；长文章全文读取、精确日期/地域筛选、中文检索质量对比与更多模型协议继续按独立切片验证。

## 网络验证证据

2026-09-19 17:22（Asia/Shanghai），对 `https://mcp.exa.ai/mcp` 发 JSON-RPC `tools/call`，工具 `web_search_exa`，query 为公开词组 `Tauri 2 official documentation`，numResults=3，contextMaxCharacters=6000。未发送 API Key、账号凭据、用户文件、聊天记录或用户模型配置。

结果：HTTP 200，`text/event-stream`；返回三个 Tauri 官方来源（`/start/`、`/start/create-project/`、`/develop/`），带 Title/URL/Highlights。服务端 searchTime 约 819ms，不等同端到端耗时。临时原始响应保存在本机 `/tmp/zpet-web-search-research/`，可清理且不作为永久证据；此处保留可复现参数与观察结论。一次成功不证明长期稳定性、区域可达性或免费额度大小。

同日补测中文 query `Tauri 2 官方 中文 文档`：curl 请求 HTTP 200，返回两个 Tauri 官方中文页面及一个第三方中文站；这只是中文检索可用性样本，不是质量基准。Python urllib 同参数请求曾返回 403，随后使用实际 Rust reqwest adapter 补验成功：公开查询“Tauri 官方文档”返回 3 条官方来源，约 1.7 秒且无截断。该结果验证本机原生路线，不能保证所有网络环境。

设计参考与实现独立完成，不将各项目源文件拷入本仓库。上游依赖、协议或托管政策变化需重新核对。
