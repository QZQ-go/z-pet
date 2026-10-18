# 模型供应商与模型目录维护机制调查

核对日期：2026-10-18（Asia/Shanghai）。本文记录当前实现、外部源码证据和维护建议；建议尚未形成实施决定。

后续方案：用户已确认 AI 尽量外部化、减少自有维护的产品原则。进一步核对发现 Pi 自身已整合 Models.dev 等来源，因此实施建议收敛为直接使用 Pi 同源目录与执行能力，避免另写目录转换器；具体切片、旧执行层退役和同步门禁见 [ZP-2026-0129](../../tasks/proposed/ZP-2026-0129-ai-upstream-runtime-convergence.md)。本文保留初轮调查时点，下面的目录 overlay 建议不代表要再自建一条与 Pi 平行的数据管线。

## 结论

z-pet 当前采用人工调研和编辑的 service preset / 推荐模型快照，以及连接级 `/models` 候选发现。OpenBitFun 和 OpenCode 则消费共享模型元数据，再保留各自的协议适配、端点、认证和产品规则。共享数据源 Models.dev 本身采用人工 TOML、供应商同步器、Agent 补资料、PR 校验及有条件自动合并的混合机制。

可持续的方向是：公共模型资料交给共享目录，z-pet 维护小规模产品覆盖和已验证的接入边界；账户发现、用户已添加模型与公共目录保持独立。目录存在不等于账号有权调用，也不等于 z-pet 的当前 transport 已支持模型宣称的全部能力。

## 证据范围与版本

- z-pet：已提交基线 `dd55b432e`，同时只读核对工作区。两个 catalog 和发现实现无未提交差异；其他 AI 设置 UI、测试、架构文档已有并行修改，未纳入本次历史判断。
- OpenBitFun：GitHub API `releases/latest` 为 v1.0.6，2026-10-15 19:22:37（UTC+8），固定 `6025842531d6240afdf97b2a53728be048293968`。当日 main 为 `18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a`；本文涉及的 provider overlay、provider catalog、reasoning catalog、Models.dev service、快照脚本、provenance 六个关键文件与发行版逐字节一致。[B1]
- OpenCode：GitHub API 最新发行版 v1.19.3，2026-10-16 20:31:52（UTC+8），固定 `e3c4eb242585dcd77be1a867391b7c25fd47ce52`；当日 dev 为 `da9d436c36e0145110531ffcd7b15e50016fdd82`，两者刷新实现有差异。[C1][C2]
- Models.dev：当日 dev 固定 `3a21afab82e649725a94235d06603d16d5866bde`。[M1]
- 方法：Git 历史、项目代码、官方 GitHub API / raw 源码只读检查；没有对全部供应商进行带 Key 的可用性测试，也没有运行上游安装包。临时下载只作核对，持久证据以以下固定 SHA 链接为准。

## 我们之前怎么做

### 时间线

| 日期（UTC+8） | 提交 | 内容 |
| --- | --- | --- |
| 2026-05-05 | `9be9b0f6` | 首次 provider catalog |
| 2026-05-18 | `7fbe333d` | 模型发现管理 |
| 2026-05-21 | `d9eab302` | service preset 分层与 OpenCode Go |
| 2026-06-01 | `a6c9638e` | DeepSeek、Qwen、Moonshot、SiliconFlow |
| 2026-06-03 | `b8481d62`、`1f34fb0e`、`ad342181` | Groq 等、四种本地服务、智谱 / 火山 / 百度 / 腾讯 |
| 2026-09-27 | `13928a43`、`b9a377fc` | OpenCode Go 推荐更新与旧别名修复 |
| 2026-09-28 | `96d95bb0` | 候选发现、能力 unknown、目录版本与验证区分 |
| 2026-09-29 | `3a842d97` | BigModel / Z.ai 通用与 Coding Plan 四路线 |

因此，批量补供应商主要发生在 6 月 1—3 日；9 月底仍做过局部更新。当前全局推荐版本 `2026-09-28.2` 不代表每家服务商的每个模型都在该日重新验证。

### 人工维护流程与当前组成

原路线明确要求：成熟客户端或网关目录提供种子 → 官方文档校验关键字段 → 可控 smoke test → 记录来源/日期的供应商矩阵 → 编辑 preset → 测试和文档回填。它是 Agent 分批推进的调研流程，没有形成按期运行的目录同步流水线。见 [原维护路线](../../development/done/ai-service-preset-expansion.md#核心工作范式)。

- [ai-provider-catalog.ts](../../../src/ai/ai-provider-catalog.ts)：5 个底层 provider 路线，包含通用 `openai-compatible`；不等于只有 5 个供应商品牌。
- [ai-service-preset-catalog.ts](../../../src/ai/ai-service-preset-catalog.ts)：26 个 service preset，手工维护名称、根地址、协议、认证策略、默认 / 推荐模型、发现策略和说明。首四家的部分推荐同时写在 provider catalog，存在重复维护。
- 19 个 preset 启用连接级模型发现，7 个当前禁用：Anthropic、Gemini、DeepSeek、DashScope、Perplexity、火山、腾讯。这只是当前实现选择，不能据此判断厂商今天是否提供发现 API。
- [native discovery](../../../src-tauri/src/commands/ai/discovery.rs) 使用当前连接和凭据获取 `/models`；[UI controller](../../../src/console/ai-settings-model-discovery-controller.ts) 在表单流程中自动触发一次或手动刷新，结果进入候选，新增模型不自动启用，失败不删除已有模型。它不会更新供应商品牌菜单。
- [目录发现记录](../../../src/ai/ai-model-discovery.ts) 保存时间、状态和模型 ID 摘要；没有发现 Models.dev 接入、目录生成器、按期差异 PR 或过期提醒。现有测试能验证本地行为一致性，不能自动发现厂商新型号、定价或套餐改变。

9 月底已有一次相关治理：[ZP-2026-0088](../../tasks/done/ZP-2026-0088-ai-model-catalog-discovery-and-capability-safety.md)。

## OpenBitFun：共享模型资料，加项目自己维护的覆盖

1. **供应商菜单仍由项目控制。** `providers.json` 当前包含 15 个产品 preset；维护显示顺序、名称、地区、Key 要求、端点、协议、可信别名、精选推荐及外部 provider ID 映射。解析器从 overlay 的 providers 生成菜单，不把 Models.dev 中所有新供应商自动加入产品。[B2][B3]
2. **模型事实来自 Models.dev。** 对绑定的 provider 读取模型和能力等元数据。有可用目录时，精选清单主要影响推荐和排序，不把目录中已不存在的旧推荐重新塞回来；显式退役模型被过滤。`curated` 模式及 `additional_models` 仍保留产品补充入口。[B3]
3. **运行时自动刷新，有离线回退。** 先读最后有效缓存或随包快照；访问目录会安排后台新鲜度检查，缓存 TTL 为 6 小时。后台检查节流 60 秒、网络刷新尝试节流 5 分钟，支持手动刷新。刷新失败保留最后有效数据；60 秒检查节流不等于每分钟下载，更不等于独立的每分钟定时器。[B4][B5]
4. **随包快照有生成脚本。** `pnpm run models-dev:update` 获取上游 JSON，裁剪绑定供应商 / 必要字段，更新摘要、来源 revision、抓取时间、覆盖数量和许可证记录；`models-dev:check` 验证快照完整性。当前 provenance 的源数据抓取时间仍为 2026-09-12；运行时目录新鲜度与安装包快照年龄是两回事。检查当日 workflow 未找到直接执行快照更新的定时任务，不能把校验命令当成自动更新。[B6][B7]

## OpenCode：目录消费与接入实现分层

OpenCode 也不需要自己枚举和手抄全部型号：公共目录通过 Models.dev 体系供给，provider/plugin/SDK、认证、兼容参数和用户覆盖由应用维护。当前默认目录服务为 `models.opencode.ai/api.json`。[C1][C2][C3]

| 版本 | 启动数据 | 在线刷新 |
| --- | --- | --- |
| v1.19.3（已发布） | 自定义文件或磁盘缓存 → 构建注入快照 → 在线回退 | 后台立即尝试；随后每 60 分钟轮询。缓存新鲜度门槛为 5 分钟 |
| 2026-10-18 dev | 自定义文件 → KV 缓存 → 提交到仓库的 snapshot.txt | 后台立即尝试；随后每 5 分钟轮询；数据摘要不变时不广播更新 |

这里必须区分 TTL 和轮询周期，也不能把 dev 新机制描述成已发布行为。[C1][C2]

当前 dev 还对 Ollama、LM Studio、vLLM 做专门的实际模型发现，普通兼容供应商可以通过配置列出 / 覆盖模型；不能理解为应用对所有供应商统一抓 `/models`。配置层支持自定义 provider、模型和选项，但共享目录本身不替代认证或账号权限。[C3]

## Models.dev 自己是不是手工维护

**它是混合维护体系。**

- TOML 是可审查的数据源：`models/` 保存共享模型事实，`providers/` 保存供应商接入信息及定价、限制等覆盖；通过 `base_model` 复用基础资料，provider 覆盖优先。社区 / 维护者可提交 PR。[M1]
- `sync-models.yml` 每小时第 17 分钟运行供应商同步器，抓取 API 或官方资料、执行校验、更新供应商独立 PR；符合判定规则的变化可自动 squash merge。当前有 232 个 provider.toml、44 个注册同步目标（43 个实现模块），不能说所有供应商都已自动维护。[M2][M3]
- 自动合并有边界：例如新增超过 10 个、删除超过 10 个、增删总计超过 15 个、特定供应商删除或未评审 reasoning 数据等，需要人工审查。[M4]
- 缺模型问题还可以触发 Issue Fixer，让 Agent 调研并修改最小 TOML 集合，再由工作流开 PR；不是直接把未审核抓取文本灌进目录。[M5]
- 自动化不是万能。OpenAI 同步器明确禁止自动新建及按未返回结果删除模型，因为账号 `/v1/models` 的 ID 集合不足以推断生命周期、能力和定价；Google 也保留相应人工数据边界。[M6]

因此，共享目录把大量重复劳动集中起来并自动化，但仍需要贡献者校验和应用自己的接入维护。

## 对 z-pet 的建议（待确认）

建议采用以下职责划分：

| 数据 / 规则 | 所有者与更新方式 |
| --- | --- |
| 模型名称、上下文、模态、价格、退役信息 | Models.dev 等共享目录；保留来源、revision、获取时间和未知值 |
| 支持哪些品牌 / 套餐、endpoint、协议、认证、特殊 headers、少量推荐 | z-pet 产品 overlay；变更经针对性核验与 PR |
| 当前连接返回的模型候选 | 已有连接级发现，不能当作完整权限或成功保证 |
| 已添加 / 启用模型、默认模型、私有 endpoint、手工覆盖 | 用户配置；目录更新不替用户更改 |

最小实施顺序：

1. 先做**开发期同步和差异报告**：明确 service preset 到上游 provider 的映射，生成带版本/摘要的快照与新增、变化、退役报告。第一阶段可每周或发版前运行，自动开可审查 PR，仍随应用发布；这是建议节奏，不是现有任务。
2. 将公共元数据、精选推荐、连接发现缓存、用户覆盖拆开；用只读 resolver 合成界面，消除重复推荐定义。展示字段按显式用户覆盖、连接返回、可信公共事实分层补全，不使用一个简单对象 spread 混合所有来源。
3. 需要让用户不升级应用也看到新模型时，再加**运行时更新、缓存、schema 校验、失败回退和手动刷新**。可参考 OpenBitFun 的 6 小时新鲜度策略，不需要为了型号变化照搬 OpenCode dev 的 5 分钟轮询。

关键边界：

- `providerId=openai-compatible` 不可作为品牌匹配主键；必须显式映射 servicePreset、完整规整 endpoint 路径、协议、套餐和模型 ID。BigModel 普通 / Coding、直连与 OpenRouter 同名模型不能随意互用能力资料，自定义中转不能因模型名相同就继承官方事实。
- 公共目录中的新 endpoint、auth 或默认值不得自动改写已有连接；新供应商只能进入候选差异报告，不自动扩大 z-pet 的支持承诺。
- 上游新增不自动启用，上游删除不删除用户模型；推荐、公共完整目录、账号候选、已添加模型是不同集合。
- 模型宣称支持 vision/tools 仍需经过 z-pet 当前路由与产品能力约束；未知能力和实测成功应继续区分。
- 当前发现 controller 会把含 `undefined` 的字段交给 `ensureModelMetadata`，其对象合并可能覆盖既有手工字段；这是静态代码检查发现的迁移风险，尚未专项复现。引入后台目录前需要明确字段来源和覆盖规则，不能把现有发现合并函数直接用于热更新。见 [controller](../../../src/console/ai-settings-model-discovery-controller.ts)、[model manager](../../../src/console/ai-settings-model-manager-interactions.ts)、[路由能力](../../../src/ai/ai-model-routing.ts)。

本轮产出限于调查记录；未修改供应商配置、运行时代码或定时任务。

## 固定外部来源

- [B1] [OpenBitFun v1.0.6 release](https://github.com/GCWing/OpenBitFun/releases/tag/v1.0.6)。
- [B2] [OpenBitFun provider overlay](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/shared/ai-provider-catalog/providers.json)。
- [B3] [provider catalog 合成，77 / 364 行起](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/crates/assembly/core/src/infrastructure/ai/provider_catalog.rs#L77)。
- [B4] [Models.dev cache / refresh service，19 / 137 / 201 行起](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/crates/services/services-integrations/src/models_dev.rs#L19)。
- [B5] [目录消费时后台检查，255 行起](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/crates/assembly/core/src/infrastructure/ai/reasoning_catalog.rs#L255)。
- [B6] [快照更新与校验脚本](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/scripts/update-models-dev-snapshot.mjs)。
- [B7] [快照 provenance](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/crates/services/services-integrations/assets/models-dev.provenance.json)、[当日 workflows](https://github.com/GCWing/OpenBitFun/tree/18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a/.github/workflows)。
- [C1] [OpenCode v1.19.3 loader，160 行起](https://github.com/anomalyco/opencode/blob/e3c4eb242585dcd77be1a867391b7c25fd47ce52/packages/core/src/models-dev.ts#L160)、[构建快照注入，192 行起](https://github.com/anomalyco/opencode/blob/e3c4eb242585dcd77be1a867391b7c25fd47ce52/packages/opencode/script/build.ts#L192)。
- [C2] [OpenCode 当日 dev loader，280 行起](https://github.com/anomalyco/opencode/blob/da9d436c36e0145110531ffcd7b15e50016fdd82/packages/core/src/models-dev.ts#L280)、[snapshot 更新脚本](https://github.com/anomalyco/opencode/blob/da9d436c36e0145110531ffcd7b15e50016fdd82/packages/core/script/update-models-snapshot.ts)。
- [C3] [OpenCode 当日 dev provider 配置与发现文档](https://github.com/anomalyco/opencode/blob/da9d436c36e0145110531ffcd7b15e50016fdd82/services/www/src/docs/content/providers.mdx)、[provider plugin 层](https://github.com/anomalyco/opencode/tree/da9d436c36e0145110531ffcd7b15e50016fdd82/packages/core/src/plugin/provider)。
- [M1] [Models.dev 数据结构与贡献说明](https://github.com/anomalyco/models.dev/blob/3a21afab82e649725a94235d06603d16d5866bde/README.md#L60)。
- [M2] [Models.dev hourly sync workflow](https://github.com/anomalyco/models.dev/blob/3a21afab82e649725a94235d06603d16d5866bde/.github/workflows/sync-models.yml)。
- [M3] [注册同步目标](https://github.com/anomalyco/models.dev/blob/3a21afab82e649725a94235d06603d16d5866bde/packages/core/src/sync/index.ts#L193)。
- [M4] [自动合并边界](https://github.com/anomalyco/models.dev/blob/3a21afab82e649725a94235d06603d16d5866bde/packages/core/src/sync/auto-merge.ts#L44)。
- [M5] [Issue Fixer workflow](https://github.com/anomalyco/models.dev/blob/3a21afab82e649725a94235d06603d16d5866bde/.github/workflows/issue-fixer.yml#L43)。
- [M6] [OpenAI sync 数据边界](https://github.com/anomalyco/models.dev/blob/3a21afab82e649725a94235d06603d16d5866bde/packages/core/src/sync/providers/openai.ts#L54)、[Google sync](https://github.com/anomalyco/models.dev/blob/3a21afab82e649725a94235d06603d16d5866bde/packages/core/src/sync/providers/google.ts)。
