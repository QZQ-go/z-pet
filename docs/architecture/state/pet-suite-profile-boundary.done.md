# Pet Suite / Profile Boundary

> 状态：done
> 维护人：qzq
> 最后更新：2026-11-29（ZP-2026-0185.2：套组模型与偏好快照的单向依赖）
> 更新触发：桌宠套组、套组图库空间、套组切换、套组导入导出、跨用户分享、头像展示身份、AI 配置或敏感凭据边界变化
> Verified: 2026-11-29
> Code-Anchor: src/suite/pet-suite-model.ts#PetSuite
> Code-Anchor: src/suite/pet-suite-normalization.ts#sanitizeSuite
> Code-Anchor: src/state/pet-preferences-suite-library.ts#sanitizeSuiteLibrary
> Product-Decision: 新的内置小 Z 所有权目标见 [ADR 0020](../../KB/decisions/0020-app-owned-default-xiaoz.md)；本文相关的 template-seeded 工作副本段落记录当前实现，待 [ZP-2026-0238](../../tasks/ready/ZP-2026-0238-app-owned-default-xiaoz.md) 完成后回填

## 职责

`Pet Suite / Profile Boundary` 负责定义 `z-pet` 中“可分享的一只桌宠”和“本机应用状态”之间的长期技术边界。

它回答下面这些问题：

1. 哪些数据属于一只可切换、可导入导出的桌宠套组
2. 哪些数据只能留在当前用户设备或当前应用会话中
3. 套组导入、导出、复制和切换时，各层应如何保持边界
4. AI 个性配置与本机敏感凭据如何拆分

它不负责定义具体 UI 布局、公开分享市场、云同步协议或某个 provider 的私有 AI 通信细节。

## Product Source

产品层事实来源是 `docs/product/桌宠套组产品说明.md`。

架构层必须保持与该产品定义一致：桌宠套组是一只可切换、可编辑、可导入导出、可分享的完整桌宠，而不是若干全局偏好设置的临时集合。

## 核心概念

### Pet Suite

`Pet Suite` 表示一只完整桌宠的可持久化、可切换、可分享数据空间。

套组应承接“这只桌宠是谁、长什么样、怎么动、如何表达个性”的长期事实。它至少应覆盖：

- 桌宠名称与可展示身份
- 桌宠头像与展示形象
- 动作组卡片的编辑结果
- 用户新增的动作组
- 动作素材替换结果
- 套组图库空间，包括已使用素材和作者提供的可替换候选素材
- 与桌宠表现相关的节奏设置
- 未来可分享的 persona、prompt、非 provider 绑定的回复能力倾向等非敏感 AI 个性配置

### Local App State

`Local App State` 表示当前设备或当前会话上的应用状态。

它不属于可分享套组，不应随导出文件流向其他用户。典型例子包括：

- 窗口位置与窗口尺寸
- 控制台最近打开的 section
- 临时表单草稿
- 上传中、导入中、菜单开关等瞬时 UI 状态
- 本机 provider 连接状态

### Local Credentials

`Local Credentials` 表示只属于当前用户本机的敏感信息。

它必须独立于可分享套组保存和处理，不能通过套组导出传播。典型例子包括：

- API key
- access token
- 账号凭据
- 本机私有路径
- 用户未明确选择分享的私密上下文

### Portable Suite Package

`Portable Suite Package` 表示导出后的套组分享包。

它应能恢复一只桌宠的核心表现，但不得携带本机敏感凭据。导入时应创建本地新套组，而不是覆盖已有套组。

## 数据归属边界

长期上，数据应按下面的归属拆分：

### Suite-scoped Data

随套组切换、复制、导入和导出的数据：

- 桌宠名称
- 头像和展示形象
- 动作组设置
- 用户新增动作组
- 已应用到动作组的素材替换
- 套组图库 membership，以及其中已使用和候选替换的非系统素材引用
- 与桌宠表现相关的节奏偏好
- 非敏感 persona / prompt / 回复能力倾向
- 聊天舞台展示覆盖（`PetSuite.chatStage`：scale multiplier + 归一化 offset，由 [ZP-2026-0075](../../tasks/done/ZP-2026-0075-chat-companion-stage-presentation.md) 引入；只保存归一化值，不携带 CSS 像素、窗口尺寸、DPR 或本机路径）

这些数据共同定义一只桌宠的身份和表现，应被视为套组事实。

头像归属属于 suite-scoped。当前实现使用独立的 `PetSuite.avatar` 资产引用和 crop 元数据；新安装的包缺少头像时，从套组自己的待机素材生成一次。已安装套组只显示自己的头像，手动清除和备份恢复均保留空态。头像成品与 source 随套组复制、分享包、备份和 GC 生命周期处理，旧 `aiPersona.identity.avatarSrc` 只作为可重试迁移输入。实现记录见 [ZP-2026-0071](../../tasks/done/ZP-2026-0071-suite-avatar-crop-and-portability.md)。

### App-scoped Data

留在当前应用或当前设备的数据：

- 当前激活的套组 ID
- 窗口布局、控制台布局、最近打开位置
- 全局图库浏览偏好或本机资源管理偏好
- 导入导出流程中的临时状态

这些数据描述的是“当前应用如何使用套组”，而不是“套组本身是什么”。

### Credential-scoped Data

只能留在本机凭据边界的数据：

- provider API key
- access token
- refresh token
- 账号认证信息
- 本机私有路径和环境相关密钥

这些数据即使与某个套组的 AI 能力有关，也不能成为可分享套组包的一部分。

## 与 Preferences / App State 的边界

`state/` 负责偏好快照、revision 和跨窗口共享。`PetSuiteLibrary` 保存本机套组集合和当前激活 ID，`PetPreferences` 持有该库、active suite 投影、本机偏好与恢复快照。`src/state/pet-preferences-repository-service.ts` 提供快照、订阅和提交入口。

`suite/` 定义单个 `PetSuite` 及其身份、素材引用、动作、默认模板和兼容规范化规则。`state/` 通过类型导入组合快照，通过值导入执行规范化和投影。包暂存、导出与安装留在 `suite/`，由调用方提供用来读写快照及导入日志的接口。生产代码的导入检查覆盖类型和值两种依赖。

## 与 Pet Runtime 的边界

运行时不拥有套组，也不读取套组存储结构。

当用户切换套组后，应用状态层应把当前激活套组整理成 runtime-facing config，再交给运行时消费。运行时仍然只关心：

- 当前可用的外观配置
- 当前动作组对 runtime 的投影
- 节奏、时长和可执行动作选择
- 与当前行为表现有关的应用级信号

运行时不应理解导入文件、套组列表、active suite 字段、AI provider 凭据或本机 profile 结构。

## 与 Action Editor / Action Group 的边界

动作编辑编辑的是当前激活套组中的动作组投影。

`src/suite/pet-action-editor-model.ts` 的长期职责仍应是把套组中与动作组相关的数据投影成控制台可编辑、可预览、可摘要的模型。它不应升级为套组总模型，也不应拥有套组导入导出、AI 凭据或本机应用状态。

动作组的长期 contract 仍由 `docs/architecture/runtime/pet-action-group-contract.done.md` 约束；动作编辑只能消费和投影动作组字段，不能反向定义套组全量 schema。

## 与 Gallery / Assets 的边界

图库负责素材浏览、命名和选择；套组负责承接“当前这只桌宠自己的素材空间”。更细的 suite-owned gallery space 边界由 `docs/architecture/state/pet-suite-gallery-space.done.md` 定义。

当前 `src/asset-store/pet-bundled-assets.ts` 是系统内置素材来源，用户图库数据通过偏好设置参与控制台和预览窗口展示。未来导出套组时，架构上必须避免只导出本机图库引用而不导出可恢复的素材内容或可解析的系统素材引用；也必须避免只导出当前动作实际使用的素材而遗漏作者明确放入套组图库的候选替换素材。

长期边界应是：

- 系统内置素材可以通过稳定语义引用恢复
- 用户自定义素材如果已经被套组使用，或已经加入套组图库空间，应在导出包中具备可恢复路径
- 图库本身不应成为套组管理器；suite gallery space 才是“哪些候选素材属于这只桌宠”的事实来源
- 套组导入不应污染用户现有图库命名或覆盖已有素材，除非用户明确执行合并类操作

## 与 Control Surface 的边界

控制面负责入口、导航和命令分发，不拥有套组事实。

未来套组切换、导入、导出、新建、复制、删除等入口可以由控制面或控制台承接，但最终事实应进入 `Preferences / App State` 的套组边界，而不是保存在控制面内部。

控制面可以表达：

- 用户要切换到哪个套组
- 用户要打开套组管理表面
- 用户要导入或导出当前套组
- 用户要进入当前套组的动作编辑编辑表面

控制面不应直接决定：

- 套组持久化 schema
- 导入导出的资源解析规则
- 当前套组如何投影给 runtime
- AI 凭据如何保存

## 与默认系统模板的边界

系统默认桌宠不应作为用户日常编辑对象直接暴露在 suite library 中。长期上，底层 `System Suite Template` 只负责 seed / reset；用户看到、编辑、导出和复制的是由模板生成的本地 working suite。

对本 profile boundary 来说，关键规则是：

- working suite 是普通 suite-scoped data；
- working suite 与 user/imported suite 使用同一个 `PetSuite` 模型；
- 用户编辑 working suite 不应修改底层系统模板；
- 恢复默认是用户显式动作，由 Preferences / App State 从系统模板重建 suite-scoped data；
- 应用升级可以更新系统模板，但不能静默覆盖用户已有 working suite。

更细的模板、恢复默认和 suite policy 边界由 `docs/architecture/state/default-suite-template-and-working-copy.done.md` 承接。

## 与 AI Gateway 的边界

AI 能力必须拆分为两类配置：

### Shareable AI Persona Config

可随套组切换、复制和导出的非敏感配置，例如：

- 桌宠名字
- 性格设定
- 偏好描述
- 角色提示词
- 非 provider 绑定的回复能力倾向
- 与这只桌宠表现相关的非敏感行为设定

### Local AI Credential Config

只保存在本机的敏感配置，例如：

- API key
- access token
- provider account credential
- 本机代理、路径或私有环境配置

`AI Gateway` 负责 provider 适配、请求响应规范化和应用级 AI 信号输出；它不应把 provider 私有协议泄漏给套组、运行时或控制面。套组可以携带角色和偏好，但不能携带密钥。

更细的 AI 边界由下面四篇文档承接：

- `docs/architecture/ai/ai-provider-integration.done.md`：provider / model / SDK adapter 接入路线
- `docs/architecture/ai/ai-pet-persona.done.md`：suite-scoped AI persona、prompt assembly 和非敏感人格配置边界
- `docs/architecture/ai/ai-credential-boundary.done.md`：API key、token 和本机凭据隔离规则
- `docs/architecture/ai/ai-chat-runtime-events.done.md`：聊天流式回复、情绪建议和动作建议的应用级事件边界

## 导入 / 导出边界

### Export

导出应从当前套组事实生成 portable package。

导出过程必须排除：

- 本机窗口和布局状态
- 临时 UI 草稿
- API key、token、账号凭据
- 本机私有路径
- 未加入当前 suite gallery space、也未被当前 suite 实际引用的本机临时资源

### Import

导入应创建本地新套组。

导入过程必须满足：

- 不覆盖现有套组
- 不破坏当前 active suite
- 对不兼容或损坏的包失败得安全
- 为导入内容生成本机可用的新身份
- 对缺失的本机 AI 凭据提供可恢复状态，而不是要求导入包携带原作者密钥

### Copy

复制本地套组应复制 suite-scoped data，包括套组图库 membership 与其中的非系统素材引用，但不复制本机临时状态或敏感凭据。复制后的套组应拥有独立身份，后续编辑不影响原套组。

### Switch

切换套组只改变当前激活套组，不应重置本机窗口状态，也不应让运行时直接读取套组原始存储。切换后应通过应用状态层重新投影 runtime-facing config。

## 顶层投影重派生不变量（跨套组泄漏防线）

`PetPreferences` 顶层持有 active suite 的投影副本，持久化经 `synchronizeSuiteLibraryInput` 以"顶层优先"合并回 active 套组。这个反向同步使得任何"改变 `activeSuiteId` 但顶层投影未按目标套组重派生"的提交都会把旧套组的数据写进新套组——ZP-2026-0067（scheduler/idle 配置）、ZP-2026-0071（头像）、ZP-2026-0079（人设）三次事故同根于此。不变量：

- **任何改变 active suite 的提交（切换 / 新建 / 复制 / 删除回落 / 整库恢复），输入与存储基线两侧的顶层投影都必须完全按目标套组重派生**，目标套组没有的字段从顶层移除。
- 套组自有可选投影（同时在顶层与 `PetSuite` 驻留且可缺失）的权威清单是 `src/state/pet-suite-owned-projections.ts` 的 `SUITE_OWNED_OPTIONAL_PROJECTION_KEYS`（当前为 avatar / aiPersona / actionGroupsV2 / actionRoutes）。统一用 `stripSuiteOwnedOptionalProjections` / `deriveSuiteOwnedOptionalProjections`，不要手写字段别离。
- **新增"顶层 + 套组"双重驻留的可选字段会被 `tsc` 直接拦下**（`SUITE_OWNED_OPTIONAL_PROJECTION_COVERAGE` 编译期断言），必须显式登记进上述清单，或进 `ALWAYS_MATERIALIZED_PROJECTION_KEYS`（sanitize 保证每个套组都有具体值、`...targetSuite` 展开恒覆盖的字段）。归入后者时须同步维护物化测试。
- 新增改变 active suite 的操作不需要各自防护：recompute 先构造"未切换"的中间态，再经 `setActiveSuiteInPreferences` 显式切换（参见 `createSuite` / `deleteSuite`）；`createPetPreferencesSaveCandidate` 的跨套组合并守卫兜底覆盖直接整对象保存的调用方。
- 回归防线：`src/state/pet-preferences-service-operations.test.ts` 的矩阵测试（四投影 × 切换 / 新建 / 删除回落，用源套组专属标记区分"泄漏"与"默认值恰好相同"，复制为正向对照）与 `src/state/pet-suite-owned-projections.test.ts`。
- 套组数据出现他人内容时，先核对 `.zpet` 包本身是否已被污染：导出会把套组当时的人设/头像打进包，被污染套组导出的包会在每次重新导入时带回污染。

## 助理私人空间与本机身份

文件与笔记助理按本机 suiteId 关联独立 app data 目录，空间、任务记录和备份均不进入 `.zpet` 或 suite persona。新建、复制、默认模板副本与导入使用全新 UUID 身份；旧套组 ID 原位保留，改名不改变身份。删除后再次新建也不会复用旧 ID，从而避免重新关联保留的私人资料。

删除套组保留成果目录，确认界面提供“打开保留空间”；恢复与清理文件由用户显式处理。外部资源任务授权不跨任务、跨套组或导入继承。代码位于 `src/suite/pet-suite-local-id.ts` 和 `src-tauri/src/commands/assistant/`，详细边界见 [助理文件工作架构](../ai/companion-assistant-workspace.done.md)。

## 当前代码位置

当前套组实现已经落地在统一 suite library 模型上。相关现有边界如下：

- `src/suite/pet-suite-model.ts`、`src/suite/pet-suite-normalization.ts`：套组、素材引用、图库成员及单套组规范化。`src/suite/pet-chat-stage-profile.ts` 定义聊天舞台 profile。
- `src/state/pet-preferences-types.ts`、`src/state/pet-preferences-repository.ts`：套组库、偏好快照、revision、CAS 和回执契约。`src/state/pet-preferences-service-operations.ts` 负责套组 CRUD、激活切换、图库成员更新与动作写回。
- `src/pet-app.ts`：主桌宠窗口把 active suite 投影为 runtime-facing config。
- `src/console/app.ts`：控制台套组管理、动作编辑、图库展示、AI/persona 设置与 `.zpet` 导入导出入口。
- `src/suite/pet-action-group-v2.ts`、`src/suite/pet-action-routes.ts`：canonical 动作组与触发线路。`src/suite/pet-action-editor-model.ts` 提供控制台编辑投影。
- `src/suite/pet-suite-package-dto.ts`、`src/suite/pet-suite-portable.ts`：portable suite DTO 及兼容编解码。控制台和离线导入经 `src/state/pet-preferences-package-io.ts` 连接偏好快照。
- `src/suite/pet-suite-package-manifest.ts`、`src/suite/pet-suite-package-export.ts`、`src/suite/pet-suite-package-import.ts`：portable `.zpet` manifest、导出 archive、导入 staging 与 suite gallery membership 恢复边界。
- `src/asset-store/pet-app-data-asset-store.ts`、`src/asset-store/pet-tauri-app-data-asset-store.ts`、`src-tauri/src/commands/app_data_assets.rs`、`src-tauri/src/commands/window.rs`：app data asset store、Tauri 文件写入 / staging / asset protocol 与原生命令边界。
- `src/gallery/pet-gallery-preview-app.ts`：图库预览与命名写回。
- `src/asset-store/pet-bundled-assets.ts`：系统内置素材来源。
- `docs/architecture/ai/ai-gateway.done.md`：AI 接入总边界。
- `docs/architecture/ai/ai-provider-integration.done.md`：LLM provider 接入路线。
- `docs/architecture/ai/ai-pet-persona.done.md`：AI persona 与 prompt assembly 边界。
- `docs/architecture/ai/ai-credential-boundary.done.md`：AI credential-scoped data 边界。
- `docs/architecture/ai/ai-chat-runtime-events.done.md`：AI 聊天事件与运行时信号边界。

## Non-goals

本文档不展开定义：

- 具体套组文件格式
- 具体压缩、打包或资源编码方式
- 公开市场、在线分享社区或云同步
- UI 布局、视觉样式或导入导出交互细节
- provider 私有 AI 协议
- 任何密钥托管、云端账号体系或远程同步安全模型

其中“可分享套组包如何携带素材、导入后如何安装到本机 asset store、suite 如何引用 system/user asset”的长期方案由 `docs/architecture/assets/pet-suite-package-and-asset-store.done.md` 承接。

## Invariants

长期维护时必须守住以下规则：

- 一个套组是一只完整桌宠，不是全局设置项集合
- 套组之间的数据空间必须独立
- 系统默认模板是 seed / reset 来源，不是用户日常编辑套组
- 导入套组默认创建新本地套组，不覆盖已有套组
- runtime 只消费整理后的 runtime-facing config，不读取套组原始存储
- action editor 只投影当前套组的动作组编辑面，不拥有套组全量事实
- control surface 只负责入口和命令，不拥有套组 schema
- gallery 负责素材选择和展示，suite gallery space 负责记录这只桌宠拥有的可分享素材空间
- AI persona / prompt / 非 provider 绑定的回复能力倾向可以属于套组，provider / model / baseURL / API key / token / credential 必须留本机
- 导出包不得携带敏感凭据、本机私有路径或临时 UI 状态

## 维护检查点

更新本文档时，至少要核对以下事实是否仍然成立：

- 是否已经出现正式的 suite library 或 profile service；若有，本文是否已补充代码位置
- `Preferences / App State` 是否仍是持久化、sanitize、migration 和跨窗口共享边界
- runtime 是否仍只消费整理后的配置
- action editor model 是否仍只负责动作组投影
- 导入导出是否仍不覆盖已有套组
- AI 凭据是否仍不随套组导出
- AI provider 私有协议、credential store 和聊天运行时事件是否仍分别遵守 AI Gateway 子文档
- 产品文档中的套组定义是否仍与本文一致

## Related Docs

- `docs/product/桌宠套组产品说明.md`
- `docs/architecture/state/default-suite-template-and-working-copy.done.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
- `docs/architecture/state/pet-suite-gallery-space.done.md`
- `docs/architecture/state/preferences-state.done.md`
- `docs/architecture/state/control-surface.done.md`
- `docs/architecture/runtime/pet-runtime.done.md`
- `docs/architecture/runtime/pet-action-group-contract.done.md`
- `docs/architecture/ai/ai-gateway.done.md`
- `docs/architecture/ai/ai-provider-integration.done.md`
- `docs/architecture/ai/ai-pet-persona.done.md`
- `docs/architecture/ai/ai-credential-boundary.done.md`
- `docs/architecture/ai/ai-chat-runtime-events.done.md`

### 聊天舞台编辑提交边界

`pet-chat-app.ts` 持有本窗口 preview draft；预览通过 companion stage controller 原位更新 fit，不写共享 snapshot。保存使用 `PetPreferencesOperations.setActiveSuiteChatStage(profile, capturedSuiteId)` 经 repository 提交，成功才退出，失败保留草稿。目标套组被删除返回 `target-suite-missing`，切换套组不会重定向已发起的提交。identity 保存为字段缺省；旧同步 service setter 保留兼容，但生产聊天入口使用异步 operations。
