# Codebase Organization

> 状态：done
> 维护人：qzq
> 最后更新：2026-11-29
> 更新触发：核实跨域依赖与 AST 门禁，收敛图库删除规划与动作能力词表的 owner
> Verified: 2026-11-29
> Code-Anchor: src/main.ts#loadViewBootstrap
> Code-Anchor: src/pet-app.ts#mountPetApp
> Code-Anchor: src/console/app.ts#mountPetConsoleApp
> Code-Anchor: src/chat/pet-chat-app.ts#mountPetChatApp
> Code-Anchor: src/state/pet-preferences-repository-service.ts#createPetPreferencesRepositoryService
> Code-Anchor: src/state/pet-gallery-batch-deletion.ts#planPetGalleryBatchDeletion
> Code-Anchor: src/suite/pet-action-capability-registry.ts#PET_ACTION_CAPABILITY_DEFINITIONS
> Code-Anchor: src/suite/pet-suite-model.ts#PetSuite
> Code-Anchor: src/suite/pet-suite-normalization.ts#sanitizeSuite
> Code-Anchor: src/suite/pet-suite-package-manifest.ts#parsePetSuitePackageManifestJson
> Code-Anchor: src/runtime/pet-runtime.ts#createPetRuntime
> Code-Anchor: src/assistant/assistant-app-tools.ts#createAssistantAppToolExecutor
> Code-Anchor: src/update/app-update-service.ts#createAppUpdateService
> Code-Anchor: src-tauri/src/lib.rs#run
> Code-Anchor: src-tauri/src/commands/policy.rs#authorize_command
> Code-Anchor: src-tauri/src/profile.rs#Profile
> Code-Anchor: src-tauri/src/commands/chat_database/connection.rs#chat_data_root

## 目标

这份文档回答的是：当前代码库已经如何按职责组织，以及后续维护时应如何判断“应该继续拆”还是“应该保留组合根”。

当前仓库已经完成了主要的目录收口：运行时、素材存储、套组包、状态、AI、壳层窗口、聊天、图库、playground、主桌宠 surface 和控制台 surface 都已经有稳定落点。后续维护重点不再是继续大拆，而是保持这些边界清楚、让新增代码优先进入已有职责目录。

## 当前组织事实

前端侧当前以 `src/main.ts` 作为唯一 Vite 入口，按 URL query 中的 `view` 做轻量路由，然后延迟加载各自 bootstrap：

- `src/bootstrap/main-pet-view.ts`：主桌宠窗口启动入口
- `src/bootstrap/console-view.ts`：独立控制台启动入口
- `src/bootstrap/chat-view.ts`：聊天窗口启动入口
- `src/bootstrap/gallery-preview-view.ts`：图库预览窗口启动入口
- `src/bootstrap/playground-view.ts`：浏览器 playground 启动入口
- `src/bootstrap/bootstrap-timeout.ts` 与 `src/bootstrap/default-pet-context.ts`：共享启动辅助

`src/styles.css` 是全局样式聚合入口，只通过 `@import` 按 cascade 顺序引入 `src/styles/` 下的样式分片。实际样式按基础、主桌宠 stage、控制台、action editor / authoring、图库、playground、聊天、响应式覆盖与 motion keyframes 等 surface / domain 边界放在 `src/styles/*.css`。新增样式应优先进入对应分片；只有需要改变全局加载顺序或新增新的顶层样式边界时，才修改聚合入口。

当前 `src/` 的主要职责目录如下：

- `pet-app/`：主桌宠窗口装配层 helper，包括初始状态派生、初始渲染、DOM 元素收集、preferences snapshot 应用、runtime 创建接线、runtime preference sync、scale style、layout contract、window layout sync、control surface controller 及其 menu / resize / window action helper、chat action bridge、visual geometry 和窗口事件接线
- `console/`：独立控制台 surface。`section-contract.ts` 拥有 section metadata、导航分组与 active-section policy。`surface-state.ts` 拥有当前 section 和临时 Gallery state，`navigation.ts` 负责导航事件与切换副作用。`gallery-contract.ts` 拥有 Gallery filter 与 deletion request 类型。`app-render-model.ts` 组装 renderer view model，`app-rendering.ts` 与 `panels.ts` 拥有 markup，`app.ts` 是组合根。其他模块承接 preferences state、AI settings state / wiring、suite / gallery / divider / action editor / persona / traits 面板交互、toast 和测试 helper
- `lab/`：Hatch / 桌宠实验室 authoring workspace 的冻结实现，承接历史生成任务、内部人设图 / 槽位素材 / 配置页、provider 凭据和安装前审阅 UI；当前不作为产品入口挂载，独立 `?view=lab` 仅作为开发 fallback / 历史验证入口保留
- `ai/`：AI Gateway、provider / model 连接绑定、Tauri runner、凭据边界、设置与连接诊断、聊天运行事件和 AI 动作意图 dispatcher；provider 执行由 native Pi 层与 `ops/pi/` worker 承接，前端不再保留 AI SDK 执行器
- `runtime/`：桌宠行为运行时、调度器、编排器、motion contract / lifecycle、renderer、stage、mode state、反馈语义、hit test 和 runtime-facing projection contract
- `state/`：preferences / suite library 快照与 revision、跨窗口 service、存储编解码与迁移、active suite 投影、图库全库引用统计与删除规划、包导入导出的快照适配及 import journal
- `asset-store/`：appearance / slot binding 基础类型、asset registry、bundled asset catalog、installed asset store、app data asset store、Tauri app data driver、asset geometry、visual frame、image manager 和 geometry helper
- `suite/`：`PetSuite` schema、单套组规范化、默认模板、suite asset resolver、动作组 V2、routes 与动作能力词表，以及 `.zpet` DTO / manifest / archive / 安装流程
- `shell/`：Tauri / browser 窗口 helper，包括主窗口、控制台窗口、聊天窗口和图库预览窗口的创建、聚焦、URL 与 fallback
- `chat/`：聊天窗口 UI、聊天 bootstrap、history store、session state / persistence / search controller、AI responder adapter、chat action event 和 runtime adapter
- `gallery/`：图库预览窗口与上传适配
- `playground/`：浏览器 playground shell、demo registry、参考入口与交互蓝图 standalone adapter；旧 design drafts 已退役。正式 authoring feature 由 `action-authoring/` 拥有；旧 workflow 路径保留为兼容 re-export
- `action-authoring/`：正式动作 authoring feature，拥有 workflow view model、suite preview projection、workspace renderer / state、试演 session glue 与 action event contract；console 与 playground 都消费这套 API
- `assistant/`：渲染端助理空间、工具 client、记忆与文件操作 adapter；native task、授权和工作区事实由 `src-tauri/src/commands/assistant/` 持有
- `backup/`：用户 profile 备份 / 恢复编排和 browser / Tauri 适配；持久化布局与 native offline restore 由 profile architecture 和 `commands/profile_backup.rs` 定义
- `diagnostics/`：本机诊断事件 producer、renderer context 与低敏展示；native redaction / SQLite owner 位于 `commands/diagnostics.rs` 和 `commands/diagnostics_database/`
- `hatch/`：渲染端 authoring task contract / client；本机 task 执行由 native `commands/hatch_tasks/` 持有，制作工具链由外部 `z-pet-tool` 仓库持有
- `resize-editor/`：主桌宠窗口的独立缩放编辑 surface；窗口生命周期由 `pet-app/` 组合根接线
- `skills/`：渲染端 Skill contract、registry client 与导入 / 发现 adapter；canonical 本机 registry 位于 native `commands/skills.rs` 和 `commands/skills/`
- `story/`：冻结的历史叙事产品实现，仅保留现有 feature flag / 历史验证入口；当前产品路线由 ADR 0007 冻结
- `update/`：控制台可消费的 updater client、状态与展示模型；更新策略和安装状态机由 native `commands/app_update.rs` 持有
- `diagnostics/`、`backup/`、`assistant/` 等领域虽会由 surface 调用，但不因此把 surface 变成对应数据或策略的 owner
- `bootstrap/`：按 URL view 挂载 surface 的入口 adapter；`main.ts` 选择 bootstrap，不持有领域规则
- `styles/` 与 `assets/`：Vite cascade 分片和打包静态资源，不承接领域模型或运行时 TypeScript 逻辑
- 根目录 `pet-*.ts` 等历史入口：只在仍被调用时作为 facade / re-export；具体实现 owner 以对应领域目录为准

## 当前目录 owner 地图

下表以代码 / 持久化事实的 owner 为准。surface 负责页面和交互，adapter 负责连接宿主，组合根负责构造与生命周期；这些角色不自动取得被调用领域的数据 owner 身份。

| 目录 / surface | canonical owner 与 public entry | 组合 / 持久化 | 上下游、测试与状态 |
| --- | --- | --- | --- |
| `bootstrap/`, `main.ts` | `main.ts#loadViewBootstrap` 选择 bootstrap；`bootstrap/` 提供各 view entry | 无业务持久化；surface 各自 mount | 下游是正式 surface 与开发 view；测试覆盖入口路由。正式启动 adapter |
| `pet-app/`, `pet-app.ts` | `pet-app.ts#mountPetApp` 与 `pet-app/` 主桌宠装配 helpers | 主窗口 composition root；通过 preferences repository / runtime client 接线 | 下游 runtime、state、asset-store、shell；共享 runtime projection 编译器也由 Console、聊天舞台和动作试演使用。主桌宠回归在 `pet-app/`。正式 surface |
| `console/` | `console/app.ts#mountPetConsoleApp`。section metadata 与导航 policy 由 `section-contract.ts` 持有。Gallery filter / deletion request 类型由 `gallery-contract.ts` 持有 | `surface-state.ts` 持有当前 section 与 transient Gallery state。`app-render-model.ts` 组装 renderer view model。`app-rendering.ts` / `panels.ts` 拥有 markup。`app.ts` 是 composition root | 下游 state、suite、action-authoring、gallery、AI、assistant、skills、update、shell。state 不依赖 markup renderer，AST boundary test 区分 contract 的 type / value import。测试共置 `console/`。正式 surface |
| `chat/` | `pet-chat-app.ts#mountPetChatApp`；会话模型与 persistence controller | chat composition root；桌面会话由 native SQLite store 持久化，浏览器使用 sandbox / memory adapter | 下游 AI、assistant、state、shell、runtime projection；测试共置 `chat/`。正式 surface |
| `runtime/` | `pet-runtime.ts#createPetRuntime`、runtime contract / projection type / scheduler / renderer | 不拥有用户持久化；消费由 `pet-app/runtime-projection.ts` 组装的 runtime projection | 下游 asset-store、state 与 suite contracts；不依赖 surface 或 pet-app。测试共置。正式领域 |
| `state/` | `pet-preferences-types.ts`、`pet-preferences-repository.ts` 和 `pet-preferences-repository-service.ts#createPetPreferencesRepositoryService` | 拥有 `PetPreferences` / `PetSuiteLibrary` 快照、active suite 投影、revision / CAS、图库全库 usage / deletion planning 与导入日志；桌面持久化由 profile/native repository 承接 | 下游 suite、runtime、asset-store、AI 人格与角色资料契约，以及窄宿主适配；测试共置。正式用户状态领域 |
| `suite/` | `pet-suite-model.ts`、`pet-suite-normalization.ts#sanitizeSuite`、`pet-action-group-v2.ts`、`pet-action-routes.ts`、`pet-suite-package-manifest.ts#parsePetSuitePackageManifestJson` | 拥有单套组模型与不变量、动作能力词表、触发语义与包契约，提供包读取、校验、暂存、导出和安装流程 | 下游 asset-store、runtime action contract 和少量 shell command adapter。包相关流程由调用方提供偏好与日志接口；测试共置。正式领域 |
| `asset-store/` | asset registry / store / geometry 与 image manager API | user assets 由 profile 的 assets 区及 native app-data adapter 持久化 | 下游由 runtime、suite、gallery、surface 消费；测试共置。正式领域 / I/O adapter |
| `gallery/` | preview surface 与 upload adapter | 套组成员记录由 suite 模型定义，state 持有跨套组引用与删除规划，asset-store 持有图片资源 | 下游 state 偏好入口、suite 图库项类型、asset-store 与 shell；测试共置。正式辅助 surface |
| `ai/` | AI Gateway、provider / model / credential persistence、routing contracts、人格与角色资料契约 | 桌面凭据与 AI settings 由 user profile persistence adapter 处理 | Gateway、dispatcher 与 emoji 映射复用 suite 动作能力词表，聊天、助理和控制台消费 AI 服务。provider 执行在 Pi host runtime。测试共置。正式领域 / adapter |
| `assistant/` | renderer client、app tool executor、workspace / memory adapter | task / approval / workspace authority 在 native assistant commands；profile 与 AppLocalData 分别持有用户工作区和 transient Hatch jobs | 下游 state、AI、suite、skills、shell；测试共置。正式 capability surface / adapter |
| `skills/` | Skill contract、registry client / discovery adapter | canonical registry 位于 profile skills root，由 native `commands/skills/` 持久化 | 下游 assistant、chat、console；测试共置。正式领域 / adapter |
| `hatch/` | 前端 Hatch task / package contract 与 client | native `commands/hatch_tasks/` 执行任务；authoring 工具链在独立 `z-pet-tool` | 下游 assistant / suite / shell；测试共置。正式 authoring integration |
| `backup/` | renderer backup orchestration / adapters | profile export / restore 与用户数据布局以 native profile / backup service 为准 | 下游 state、AI settings、suite package 与 shell；测试共置。正式用户数据能力 |
| `diagnostics/` | renderer event producer / presentation context | native diagnostics facade / database 负责 redaction、SQLite 和 retention | 多个业务领域可产生日志；测试共置。正式本机诊断服务 |
| `update/` | renderer updater client、state / presentation model | native `commands/app_update.rs` 持有更新策略和安装状态机 | console 调用，host adapter 执行；测试共置。正式服务 |
| `shell/` | Tauri / browser invoke、窗口、跨窗口 event adapters | 不拥有各业务域数据；调用 native command / window API | 由各 surface 与少量 package adapters 调用。正式 host adapter |
| `resize-editor/` | 独立 resize editor surface | `pet-app/` 接线跨窗生命周期；draft / commit 通过 preferences owner | 下游 shell、state、asset geometry；测试共置。正式辅助 surface |
| `action-authoring/` | workflow view model、suite preview projection、workspace renderer / state、action event contract | 由正式 console 与 playground demo registry 消费；不拥有用户持久化 | 测试共置；正式 authoring feature。复用少量 console HTML / select / header-action primitives 的例外已保留在代码中 |
| `playground/` | browser demo registry、reference frame 与 standalone demo adapter | 独立 bootstrap；不持有 canonical 用户数据 | 测试共置；开发 / review surface，依赖 action-authoring API |
| `lab/` | Hatch / 桌宠实验室冻结实现 | 不在当前产品入口挂载；`?view=lab` 为开发 fallback / 历史验证 | 独立测试；冻结 surface |
| `story/` | ADR 0007 冻结的叙事实现 | 未进入当前产品路线 | 历史验证 / feature flag；冻结领域 |
| `styles/`, `assets/` | CSS cascade fragments 与静态图片资源 | Vite 构建期聚合，无领域持久化 | 被正式和开发 surface 消费。构建资源 |

Tauri command facade 保留 IPC payload、command policy 和 host 调用边界；各表中的 profile / SQLite / install state owner 决定 canonical 存储。`src-tauri/src/lib.rs` 是唯一 builder、setup 和 `generate_handler!` command registry。`commands/policy.rs` 与 `contracts/tauri-command-policy.v1.json` 拥有 origin / caller ACL，`profile.rs::Profile::detect` 拥有 canonical profile path resolution。

| Native domain | owner / public entry | 数据 / 当前状态 |
| --- | --- | --- |
| preferences / suite library | `commands/preferences.rs`, `commands/preferences/store.rs` | profile `data/` 下 canonical preferences / suite library、revision CAS、import journal；正式 |
| profile / user data | `profile.rs::Profile`, `commands/user_profile.rs` | profile path 与 settings / assets / skills / conversations 分区；正式 |
| chat persistence | `commands/chat_database.rs`, `chat_database/` | profile `data/conversations/chat.sqlite`；正式 SQLite owner |
| assistant | `commands/assistant/mod.rs`, `commands/assistant/` | task / approval lifecycle、workspace、文件与 host capabilities；profile 用户资料加 AppLocalData transient jobs；正式 |
| skills | `commands/skills.rs`, `commands/skills/` | profile skills registry、发现、导入与 snapshot；正式 |
| updater | `commands/app_update.rs` | 更新状态机及 AppLocalData settings / install state；正式 |
| diagnostics | `commands/diagnostics.rs`, `diagnostics_context.rs`, `diagnostics_database/` | AppLocalData SQLite、redaction 与 retention；正式 |
| backup | `commands/backup.rs`, `profile_backup.rs` | 在线备份与停机 profile import / export；正式 |
| suite package / lifecycle | `commands/suite_package.rs`, `suite_lifecycle.rs` | package command facade 与生命周期协调；正式 |
| app data assets | `commands/app_data_assets.rs` | profile assets / attachment capability adapter；正式 |
| install / pet management | `commands/install_jobs.rs`, `pet_management.rs` | AppLocalData durable install queue / evidence 与管理收件箱；正式 |
| Hatch tasks | `commands/hatch_tasks.rs`, `hatch_tasks/` | AppLocalData task root、executor 与 pipeline；正式 authoring integration |
| AI / Pi | `commands/ai.rs`, `commands/ai/`, `ops/pi/` | command facade、request lifecycle、credentials / Pi transport 与 packaged worker；正式 |
| windows / presence / events | `commands/window.rs`, `presence.rs`, `chat_event_relay.rs` | window lifecycle、presence 和 authenticated cross-window event adapters；正式 host adapters |
| native pet surface | `commands/native_pet_surface.rs` | spike / acceptance surface，不是默认产品 renderer |
| python / authoring component / updater quiesce | `commands/python_runtime.rs`, `authoring_component.rs`, `update_quiesce.rs` | authoring runtime / component preparation 与更新前协调；host support adapters |
| e2e | `commands/e2e.rs` | debug / test instrumentation；开发用途 |

## 已核实的跨域依赖边

静态 import 方向描述代码引用，不代表每条引用都是 runtime value edge。下面列出当前实际存在且影响 owner 判断的边，依赖边界测试按 import kind 单独判断。

| 当前边 | 代码证据 | 解释 / 治理方向 |
| --- | --- | --- |
| `state → suite` | 类型依赖包括 `PetSuite`、动作组 V2、routes 与 portable DTO。值依赖包括单套组规范化、模板、迁移、投影及包暂存 / 导出 | `src/module-boundaries.test.ts` 拒绝 suite 到 state 的类型和值导入。在线安装由 `pet-app/install-executor.ts` 注入 suite 所声明的暂存、写入与 import journal 接口 |
| `console → action-authoring`, `playground → action-authoring` | `console/app-rendering.ts` / `app-section-interactions.ts` 使用 feature API；`playground/pet-playground-registry.ts` 注册 standalone adapter | 已完成首批 owner 收敛。feature 对少量 console markup / select primitives 有窄依赖，surface composition 与 suite / runtime model 均不转交给 console |
| `console state / navigation → section-contract`, `console Gallery state → gallery-contract` | `surface-state.ts`、`navigation.ts` 和 `panels.ts` 直接消费对应 contract。`section-contract-boundaries.test.ts` 用 TypeScript AST 检查 import 方向与 type / value kind | section metadata、导航 policy 与 Gallery filter / delete request shape 不再由 markup renderer 导出。surface state 不从 `panels.ts` 反向获取常量或类型，`panels.ts` 也不导入 surface state |
| `state ↔ runtime` | state 消费 runtime 节奏、动作模板、idle motion 与 performance 契约。runtime 的 `pet-runtime.ts` 和 `pet-feedback-target.ts` 读取 `state/pet-preferences.ts` 导出的分区默认值及夹取规则 | state 拥有持久化偏好范围，runtime 拥有配置消费与反馈命中语义。runtime 到 state 只放行这两条值依赖 |
| `suite → runtime` | 套组规范化、模板、portable DTO、包校验、编辑器模型消费 `pet-runtime-contract`、`pet-applied-actions`、`pet-motion-contract`、`pet-motion-lifecycle`、`pet-action-template-registry` 和 `pet-idle-motion-style` | runtime 持有动作时长、播放、模板及节奏契约。suite 据此规范化、校验并预览同一份动作定义。这六个模块允许类型和值依赖 |
| `runtime → suite` | `pet-runtime-contract.ts` 只取 `pet-trigger-semantics` 的 token 类型，`pet-runtime-projection.ts` 只取动作编辑器、route diagnostics、capability registry 的类型 | suite 持有触发与能力词表，runtime preview 用 editor 形状兼容内存编辑覆盖。AST 门禁限制为四条精确类型边。预览 DTO 的独立收敛见 [ZP-2026-0185.5](../tasks/deferred/ZP-2026-0185.5-runtime-preview-projection-contract.md) |
| `gallery → state` | `gallery/pet-gallery-preview-app.ts` 消费 `pet-preferences-types` 的类型和 `pet-preferences-bootstrap` 的值 | `state/pet-gallery-usage.ts` 和 `state/pet-gallery-batch-deletion.ts` 持有全库分析及删除规划。suite 定义单套组的 `PetGalleryItem`，Console 面板消费 state 的分析结果。AST 门禁只放行 Gallery 预览的两条边并禁止 `state → gallery` |
| `state → ai` 与 `suite → ai` | 仅复用 `ai/pet-ai-persona` 与 `ai/pet-knowledge-skill` 的类型、默认值、克隆和清洗规则 | AI 持有人格与角色资料契约，suite 持有字段的单套组模型，state 持有快照写入。禁止 `ai → state` |
| `ai → suite` | `ai-gateway.ts`、`pet-action-dispatcher.ts` 和 `emoji-emotion-router.ts` 从 `suite/pet-action-capability-registry.ts` 读取动作名称、token 或类型 | suite 拥有语义词表及路由诊断投影，聊天运行时适配器拥有情绪降级顺序。suite 对 AI 的反向引用仅限人格与角色资料契约，两组模块间无值依赖环 |
| `action-authoring → pet-app` | `action-authoring/pet-action-workflow-preview.ts` 通过 `pet-app/runtime-projection.ts` 编译动作试演数据 | pet-app 持有将 suite / preferences 编译为 runtime projection 的应用适配器。试演复用正式运行时的路由、可执行性与素材解析，AST 门禁只放行这一对模块的值边 |
| `state → shell` | `state/pet-preferences-bootstrap.ts` 调用 `shell/runtime-environment.ts` | 仅偏好启动可用此宿主检测选择 repository。旧 `pet-app/runtime-environment.ts` 保留兼容 re-export |
| `suite → shell` | `pet-suite-package-open.ts`、`pet-suite-package-save.ts` 各调用 `shell/tauri-command-policy.ts` | 仅包文件读写 adapter 复用规范化的宿主命令错误契约。domain schema、校验和转换不需要窗口组合层 |
| `state / suite → @tauri-apps` | state 的 repository、import journal、legacy recovery、service operations。suite 的包文件 open / save、安装 service、安装任务与套组管理 client | 现有 core、event、dialog 直接依赖按源文件、目标模块和类型／值逐条放行，避免通过 SDK 新增隐式宿主依赖。IPC caller policy 仍由 native command registry 与 policy contract 验证 |

### AST 门禁覆盖

[`src/module-boundaries.test.ts`](../../src/module-boundaries.test.ts) 扫描 `src/` 中的 TypeScript / TSX，排除测试文件与声明文件。它将根目录的组合入口及兼容 re-export 映射回所属 surface，禁止 `runtime`、`state`、`suite`、`ai`、`asset-store` 导入 console、playground、bootstrap 与 pet-app，也禁止 `console → playground` 及 `suite → state`。action-authoring 对 Console 和 pet-app 的依赖仅放行相应 renderer primitives 与投影编译器的精确边，且禁止导入 bootstrap / playground。套组与偏好到 shell 的例外按源文件、目标模块及类型／值逐项判定。

AST 识别静态 import、`import = require()`、重导出、字面量动态 import 与 `import("…").Type`，混合声明按 type / value 分别判断。跨域路径按相对路径或 Vite 根路径归一化。门禁只检查可从语法确定的直接依赖。计算型 import、普通 `require()`、`import.meta.glob`、路径别名及传递依赖超出该检查范围。现有 glob 承载故事场景的静态图片。

全图复核也确认了以下有明确契约 owner 的依赖。它们分别服务素材、生成、诊断与窗口适配，本轮门禁保留对上表高风险方向的检查。

- suite 调用 asset-store 解析并写入素材。asset-store 引用 suite 的外观引用、裁切和包导出 driver 形状，格式与裁切定义由 suite 持有。asset-store 使用 runtime 的 `PetMode` 类型索引素材，runtime 通过 asset-store 读取展示帧。两条反向依赖均为类型。
- suite 校验 Hatch interaction profile，hatch client 只以类型引用 suite 的包导入结果。Hatch 定义生成输入与交互 profile，suite 定义安装结果。
- 聊天消费 AI 服务，AI Gateway 接收聊天 observability 的 trace 输入类型，由调用方提供 sink。diagnostics 的报告与聊天观测共享会话诊断形状，renderer diagnostic producer 由各 surface 消费。
- shell 的窗口与 handoff adapters 复用聊天、缩放编辑器的事件契约。native renderer spike 的 `PetControlSurface` 类型保留在实验入口，宿主检测直接由 shell 持有。

Tauri 侧当前以 `src-tauri/src/lib.rs` 作为 builder 与命令注册组合根，具体命令已拆入：

- `src-tauri/src/commands/window.rs`
- `src-tauri/src/commands/app_data_assets.rs`
- `src-tauri/src/commands/suite_package.rs`
- `src-tauri/src/commands/ai.rs` 与 `commands/ai/`：AI command facade、请求 registry / 取消、连接凭据与 Pi runtime / transport；`ops/pi/` 拥有随包 worker、model resolver 和 Pi SDK 适配
- `src-tauri/src/commands/chat_database.rs`
- `src-tauri/src/commands/hatch_tasks.rs`：Hatch task Tauri command facade，保留 command 参数解析、opaque taskId dispatch、低敏诊断和 snapshot / package bytes 返回边界。
- `src-tauri/src/commands/hatch_tasks/`：Hatch task 本地职责模块，承接 executor、pipeline、snapshot、task root / path safety、reference staging、markers、package open、cleanup、diagnostics 和主题化测试。
- `src-tauri/src/commands/preferences.rs` 与 `commands/preferences/`：profile preferences / suite-library repository、revision CAS、导入日志和空间保留 helper
- `src-tauri/src/commands/assistant/`：任务生命周期与工具执行入口；按文件 / shell / spaces / memory / inbox / image / web / app tools 拆分执行能力
- `src-tauri/src/commands/skills.rs` 与 `commands/skills/`：用户 Skill registry、发现、导入与聊天快照
- `src-tauri/src/commands/app_update.rs`：updater state machine、更新设置 / 安装状态及启动初始化
- `src-tauri/src/commands/backup.rs`、`profile_backup.rs`：运行时备份命令与停机 profile 导入 / 导出 CLI
- `src-tauri/src/commands/diagnostics.rs`、`diagnostics_context.rs`、`diagnostics_database/`：native diagnostic facade、上下文采集、脱敏存储与 retention
- `src-tauri/src/commands/install_jobs.rs`、`pet_management.rs`、`suite_lifecycle.rs`：安装任务与证据、外部管理收件箱、套组生命周期协调
- `src-tauri/src/commands/presence.rs`、`native_pet_surface.rs`、`chat_event_relay.rs`：宿主 presence / 原生桌面实验入口 / 跨窗口认证事件 adapter
- `src-tauri/src/commands/python_runtime.rs`、`authoring_component.rs`、`update_quiesce.rs`：authoring runtime 准备、构建期组件 facade 与升级前静默协调
- `src-tauri/src/profile.rs`：唯一用户 profile 路径解析；`profile::app_support` 是 Tauri AppData / AppLocalData 路径 adapter
- `src-tauri/src/platform/macos.rs`

`src-tauri/src/commands/chat_database.rs` 是聊天 SQLite 持久化的 command facade：负责保留 `#[tauri::command]` 表面、解析 command payload、打开已迁移数据库连接、调用 repository / storage helper，并在失败时写入 native command diagnostics。实际数据库实现按局部职责拆入 `src-tauri/src/commands/chat_database/`：

- `schema.rs`：schema version、DDL migration registry、migration runner 和 chat meta 读写
- `connection.rs`：canonical profile `data/conversations/chat.sqlite` root、database path、SQLite open / initialize 和唯一 id helper；附件以外的会话数据库不放在 AppLocalData
- `sessions.rs`：session CRUD、active session、标题来源和 session 存在性校验
- `messages.rs`：message append / update / compatible current pointer、message list / get、search、AI failure diagnostics 和 parent / cross-session validation
- `linear_history.rs` 与 `linear_history/`：顺序历史约束、原子尾部替换、显式分支、附件准备恢复，以及对应测试
- `reset_history.rs` 与 `reset_history/`：开发期旧聊天数据的一次性重置、固定文件目录清理与失败重试测试
- `action_events.rs`：pet action / emotion suggestion event append、list 和 get
- `attachments.rs`：message attachment metadata repository、attachment file write / resolve / delete 和 app data path safety 接线
- `sanitize.rs`：共享输入清洗、低敏 metadata 策略、pagination、timestamp、LIKE escaping、data URL / storage ref / path safety helper
- `rows.rs`：SQLite row mapper 与 mapped rows 收集
- `tests.rs`：聊天数据库 command / repository / storage 行为覆盖

## 保留的组合根

以下根文件保留不是未完成事项，而是当前设计选择。它们的共同职责是聚合依赖、建立运行时接线，并为旧路径提供稳定入口；只要它们不重新承接大段领域实现，就不需要为了“更薄”而继续拆。

### `src/main.ts`

`src/main.ts` 是前端唯一入口和 view router。它只负责读取当前 `view`、选择对应 bootstrap，并把 `#app` 交给具体 surface。业务逻辑、窗口实现、AI、运行时和控制台面板不应回流到这里。

后续只有当新增顶层 view、默认 view 规则变化，或启动错误处理策略变化时，才需要修改它。

### `src/pet-app.ts`

`src/pet-app.ts` 是主桌宠窗口的组合根。它保留 `mountPetApp`、主桌宠装配顺序和少量对外兼容导出；实际实现已经下沉到 `src/pet-app/`、`src/runtime/`、`src/asset-store/`、`src/state/` 与 `src/shell/`。

它可以继续保留以下职责：

- 创建初始 mount state，完成首屏 markup 写入
- 创建 runtime、preferences snapshot controller、control surface、visual geometry controller 和 window layout sync controller
- 串联 preferences 订阅、聊天动作桥、窗口事件、runtime attach 和 control surface attach
- 暴露历史入口仍需要的兼容 export，例如 layout contract、runtime projection 与 visual geometry 常量

后续只有当某段逻辑可以独立命名、独立测试，并且不是纯装配顺序本身时，才适合继续下沉到 `src/pet-app/`。

前端 WebView 覆盖层的光标采样、拖动坐标锚点、工作区刷新、输入租约及卸载统一由 `src/pet-app/overlay-controller.ts` 持有。

### `src/console/app.ts`

`src/console/app.ts` 是独立控制台的组合根。它保留 `mountPetConsoleApp`、控制台顶层状态创建、markup host / toast host 创建、全局 storage reload 接线和 active section 生命周期装配；面板渲染、render model、section interaction context、局部状态 controller 与交互处理已经拆入 `src/console/` 子模块。

它可以继续保留以下职责：

- 创建 preferences service、AI settings wiring、toast controller 和各类控制台 state
- 调用 `createConsoleRenderModel` 与 `renderConsoleMarkup` 生成当前 markup
- 在每次重绘前清理旧 section interactions，并重新挂载当前 section interactions
- 挂载控制台导航、storage 事件和 teardown 生命周期

后续只有当新增控制台 section 或跨 section 状态让 `mountPetConsoleApp` 重新变成业务总账本时，才需要继续拆分。

### `src/chat/pet-chat-app.ts`

`src/chat/pet-chat-app.ts` 是聊天窗口的组合根。它保留 `mountPetChatApp` public surface、聊天 surface 装配顺序、顶层 render 输入组织、DOM 事件绑定、session 切换接线、hydrate on demand 接线、composer / message action 接线、AI reply 启动接线和 companion stage 页面级接线；稳定的 session helper、session action helper、会话管理 transient state、持久化队列、session search 状态、companion stage mount lifecycle、attachment conversion、AI message projection、runtime status 推导、reply message mutation、AI reply lifecycle controller、标题生成 task、lifecycle trace input、AI routing state 和 action event persistence 已经下沉到 `src/chat/` 子模块。

它可以继续保留以下职责：

- 创建聊天窗口的顶层 controller、attachment draft、companion presence folded state、routing / companion menu 状态与 message edit transient state
- 调用 `renderPetChatLayout` 与 message / composer / session render helper 生成当前 markup
- 把 DOM 输入事件、对话框事件、消息操作、composer submit、AI reply controller 和 companion stage lifecycle 串联起来
- 协调 `ConversationStore` hydrate on demand 与 attachment source resolve，避免异步历史加载覆盖当前窗口内存态

后续聊天改动应优先按职责落到已有模块：session / message model 与兼容投影进入 `pet-chat-session-state.ts`，线性历史 guard 进入 `conversation-linear-history.ts`，消息级 session mutation 进入 `pet-chat-session-actions.ts`，会话菜单 / 重命名 / 删除确认状态进入 `pet-chat-session-dialog-state.ts`，`ConversationStore` 写入进入 `pet-chat-persistence-controller.ts`，session search 状态与过滤进入 `pet-chat-session-search.ts`，companion stage mount / handoff listener / presence command listener 进入 `pet-chat-companion-stage-lifecycle.ts`，舞台调整的面板、草稿、拖动和保存归 `pet-chat-stage-adjustment.ts`，attachment draft 到消息附件的转换进入 `pet-chat-attachment-flow.ts`，AI history / image parts / request summary 投影进入 `pet-chat-ai-message-projection.ts`，runtime status 类型 / 文案 / 推导进入 `pet-chat-runtime-status.ts`，assistant message / error message mutation 与低敏 failure metadata 进入 `pet-chat-reply-message.ts`，AI reply reducer、真实 / 模拟回复 orchestration、responder request assembly 和 provider-unavailable catch fallback 进入 `pet-chat-reply-controller.ts`，标题兜底与生成 task 进入 `pet-chat-title-task.ts`，AI lifecycle / presence trace input 进入 `pet-chat-lifecycle-events.ts`，AI settings / route capability / model switch state 进入 `pet-chat-ai-routing-state.ts`，模型池与凭据就绪检查以及提交前重检归 `pet-chat-readiness.ts`，emotion / action suggestion action event persistence 进入 `pet-chat-action-event-persistence.ts`。只有装配顺序、DOM 事件绑定和跨模块 glue code 应继续留在 `pet-chat-app.ts`。

从连接进入聊天的请求去重、选模和持久化回滚由 `pet-chat-connection-entry.ts` 维护，窗口组合根负责切换会话和重置视图。

助理模块的套组交接状态和文件操作准备分别由 `commands/assistant/suite_handoff.rs` 和 `file_operation.rs` 维护，`mod.rs` 保留命令入口和任务锁。

宿主 WebView 覆盖层的工作区、会话和输入看门狗归 `platform/windowing/pet_overlay.rs`。

Pi 传输门面在 `commands/ai/pi_transport.rs`，一次性调用、协议与工具结果校验、流式生命周期分别在相邻子模块。

宿主聊天窗口显隐与留存归 `platform/windowing/chat_handoff.rs`，前端缩放编辑握手及预览与恢复归 `src/pet-app/resize-editor-handoff.ts`。

蓝图工作区由 `action-workflow-workspace.ts` 装配，属性检查器与画布手势分别由 `blueprint-action-inspector.ts` 和 `action-workflow-canvas-gestures.ts` 负责；播放与持久化继续归工作区。

宿主快照、历史页合并、未读回执和异步尾页刷新由 `pet-chat-hosted-snapshot.ts` 维护，执行状态与表现仍经共享执行 owner 投影。

AI 设置组合入口在 `ai-settings-panel.ts`，表单校验、焦点及草稿生命周期分别在相邻模块中维护。

主聊天和独立对话的导航、分页、防止旧定位回执和阅读位置由 `pet-chat-history-navigation.ts` 管理，活动会话仍只有组合根的 `switchActiveSession` 入口。

聊天发送的草稿和附件准备、写入重试、提交身份校验由 `pet-chat-submission.ts` 负责。

同一运行时的动作素材池与洗牌状态归 `pet-runtime-material-selector.ts`，命中投影和短片调度仍经运行时统一 dispatch。

消息编辑、重试、分支和指定轮次停止由 `pet-chat-message-operations.ts` 维护，复用线性历史与会话持久化。

聊天视图中历史、输入框和消息的绑定分别在 `pet-chat-history-view.ts`、`pet-chat-composer-view.ts` 与 `pet-chat-message-view.ts`；布局焦点及滚动快照归 `pet-chat-layout-dom.ts`。

## 兼容入口

部分旧路径仍作为 re-export 层存在，用来降低迁移风险和保持测试 / 外部引用稳定：

- `src/pet-console-app.ts` -> `src/console/app.ts`
- `src/pet-console-bootstrap.ts` -> `src/bootstrap/console-view.ts` 或控制台 bootstrap 相关实现
- `src/pet-control-surface.ts` -> `src/pet-app/control-surface.ts`
- `src/pet-layout.ts` -> `src/pet-app/layout.ts`
- `src/pet-appearance.ts` -> `src/asset-store/pet-appearance.ts`
- `src/playground/pet-action-workflow-preview.ts`、`pet-playground-action-orchestration-workflow-demo.ts`、`pet-action-orchestration-workflow-view-model.ts`、`blueprint-action-inspector.ts`、`pet-action-workflow-dropdown.ts`、`pet-action-workflow-events.ts` -> `src/action-authoring/` feature owner
- `src/styles/playground-action-orchestration-workflow.css` -> `src/styles/action-authoring-workflow.css`

这些文件不应重新承接实现。若后续所有引用都已经迁移完，可以在单独清理提交中删除兼容层；不要把删除兼容层和行为改动混在同一轮。

## 测试组织

测试总体已经跟随 surface / domain 共置：

- 主桌宠装配、control surface、layout、runtime projection、window layout、runtime sync、visual geometry 等测试位于 `src/pet-app/`
- 控制台 app、render model、section interaction context、navigation、surface state、preferences state、AI settings、suite / gallery / action editor / traits / toast 等测试位于 `src/console/`
- 聊天窗口相关测试位于 `src/chat/`
- 图库预览和上传测试位于 `src/gallery/`，全库 usage 和删除行为由 `src/state/` 的 usage 与偏好服务测试覆盖
- Lab / Hatch authoring workspace 测试位于 `src/lab/`；控制台只测试冻结后的历史 Lab route 会回落到默认 section
- playground 测试位于 `src/playground/`
- 动作 authoring feature 测试位于 `src/action-authoring/`；playground registry adapter 测试仍位于 `src/playground/`
- 运行时核心测试位于 `src/runtime/`
- preferences / app state 测试位于 `src/state/`
- asset store / image manager / geometry 测试位于 `src/asset-store/`
- AI provider、凭据、gateway、连接诊断和动作意图测试位于 `src/ai/`
- Tauri Hatch task command 测试位于 `src-tauri/src/commands/hatch_tasks/tests.rs`，按 reference staging、executor / pipeline、snapshot / path safety、cleanup / package 和 diagnostics contract 分组。

根目录仍允许保留少量跨边界契约测试，例如 `src/pet-layout-contract.test.ts` 覆盖 `styles.css`、runtime stage 和 layout contract 之间的组合约束。只有当测试的主归属变得明确时，才需要迁移它。

## 后续维护判断

后续不再默认把“文件还可以更短”视为拆分理由。是否继续拆，应看是否触发了明确维护信号：

- 某个组合根重新开始承接领域规则，而不是只做装配接线
- 新增功能需要同时修改多个无关目录，说明边界可能漂移
- 某个模块无法用单测覆盖，因为职责混在 DOM、storage、runtime 或 provider 接线里
- 某个目录名已经不能解释新增文件为什么放在那里
- 旧 re-export 层开始新增实现代码
- 测试文件与被测职责分离，导致维护者需要靠记忆寻找测试
- `src/assets/` 被误用于 TypeScript 领域代码，而不是静态资源

触发上述信号时，优先做小步整理：命名清楚、移动到已有职责目录、补齐或迁移共置测试，再运行对应测试与 `npm run build`。不要为了目录美观重写行为，也不要把入口组合根拆到失去可读装配顺序。

## 非目标

这份文档不推动下面几件事：

- 不把仓库改成 monorepo
- 不把运行时、控制面或 AI 边界重写成另一套架构
- 不为了“目录好看”而改行为
- 不把 `src/assets/` 变成素材领域代码目录
- 不要求消灭所有组合根

## 维护原则

- 新文件按职责命名，而不是按“这坨东西以前放哪”命名
- 组合根保留装配顺序，领域规则下沉到对应目录
- 旧路径可以短期保留为 re-export，但不承接新实现
- 测试跟随职责共置；跨边界契约测试可以保留在根目录
- 文档状态应跟随当前代码事实；如果主要目录边界再次进入迁移期，再把本文件状态从 `.done.md` 调整为 `.doing.md` 或新增更具体的架构文档
