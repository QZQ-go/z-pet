# z-pet 架构总览

> 状态：done
> 维护人：qzq
> 最后更新：2026-11-28
> 更新触发：核对正式 / 辅助 / 冻结入口、native 持久化与窗口权限边界
> Verified: 2026-10-07
> Code-Anchor: `src/main.ts#loadViewBootstrap`
> Code-Anchor: `src/state/pet-preferences-repository-service.ts#createPetPreferencesRepositoryService`
> Code-Anchor: `src/runtime/pet-runtime-contract.ts#PetRuntimeSnapshot`
> Code-Anchor: `src/chat/pet-chat-bootstrap.ts#mountDefaultPetChatApp`
> Code-Anchor: `src-tauri/src/commands/policy.rs#authorize_command`

## 一句话概括

`z-pet` 是一个基于 Tauri 的桌面宠物应用：同一套前端代码承载主桌宠视图、独立控制台视图、AI 聊天视图与图库预览视图；桌宠行为由前端运行时驱动；独立控制台作为当前默认的长期 authoring 表面，承接当前桌宠套组中动作组层级的稳定编辑投影、套组导入和 AI 设置；每个桌宠套组拥有自己的可分享图库空间，用于保存已使用素材和作者提供的可替换候选素材；跨窗口共享的用户配置与套组数据由应用状态 / 偏好设置边界统一承接；原生窗口能力由 Tauri 壳层提供。App 内桌宠实验室产品入口已冻结并隐藏，桌宠生成路线短期转向外部 Agent skill / toolchain 生成 `.zpet` 后再导入。

当前架构范围只承诺桌面端宿主与桌面窗口体验。浏览器入口用于开发预览、playground 和局部排查；窄 viewport 适配用于桌面窗口缩放时保持可读，不代表移动端浏览器或移动端壳层是正式运行目标。

## 当前整体结构

当前代码可以分成六层：

1. 入口装配层：决定当前启动主桌宠、控制台、AI 聊天、图库预览还是浏览器 playground
2. 应用状态 / 偏好设置层：负责持久化配置、套组数据空间、默认值、约束与跨窗口共享
3. 桌宠运行时：决定桌宠当前行为、动作节奏和素材切换
4. 控制面：把用户操作或宿主操作翻译为命令、导航入口与长期 authoring 表面
5. Tauri 壳层：提供窗口和原生命令能力
6. 本机诊断：保存低敏本机诊断，提供 renderer recent buffer、native diagnostics SQLite / fallback ring buffer、producer、redaction 与控制台文件导出入口

`AI Gateway` 已作为独立扩展边界落地第一阶段聊天接入，但不属于桌宠主运行链路；主运行时只消费规范化后的聊天事件或后续动作意图信号。模型原生 tool/function calling、structured JSON、MCP 或 OpenClaw 等外部输入都必须先收口成应用级事件或 `PetActionIntent`，再进入受控的 dispatcher / scheduler / orchestrator 链路。

## 主链路

`index.html` -> `src/main.ts` -> `src/bootstrap/*-view.ts` -> 根据 `view` 参数选择：

- 无 `view`：进入 `src/pet-app.ts`，作为主桌宠窗口装配入口
- `view=console`：进入 `src/bootstrap/console-view.ts`，再装配 `src/bootstrap/console-app.ts` / `src/console/app.ts`，作为独立控制台窗口装配入口
- `view=chat`：进入 `src/bootstrap/chat-view.ts`，再装配 `src/chat/pet-chat-bootstrap.ts` / `src/chat/pet-chat-app.ts`，作为 AI 聊天窗口装配入口；它消费 `AI Gateway` 输出的规范化聊天事件，不拥有 provider、凭据或运行时动作调度
- `view=gallery-preview`：进入 `src/bootstrap/gallery-preview-view.ts`，再装配 `src/gallery/pet-gallery-preview-app.ts`，作为独立图库预览入口；它只承接图库图片详情、缩放、命名编辑与跨窗口同步
- `view=quick-input`：进入 `src/bootstrap/quick-input-view.ts`，承接桌面快速输入；会话与回复最终复用聊天域，不另建消息事实源
- `view=assistant-space`：进入 `src/bootstrap/assistant-space-view.ts`，承接桌宠助理 workspace 的文件 / 权限设置；工具授权与执行仍归 `src/assistant/` 和 native assistant boundary
- `view=pet-resize-editor`：进入 `src/bootstrap/resize-editor-view.ts`，承接独立缩放编辑辅助窗口，通过显式 handoff 回传布局参数
- `view=playground`：进入 `src/bootstrap/playground-view.ts`，再装配 `src/playground/pet-playground-app.ts`，作为浏览器隔离的 UI / demo 试验场；它不是正式桌宠运行时或长期 authoring 表面，不能反向定义 runtime、suite、preferences 或 control surface 的 canonical contract

历史 `view=console&section=lab` 当前回落到控制台默认 section，不再作为产品入口。独立 `view=lab` 可作为开发 fallback / 局部验证入口保留，但默认产品入口不再创建独立 Lab 窗口，也不在控制台侧边栏暴露 Lab section。

`view=story` 对应的故事代码和存档保留，但产品线已通过 `src/story/pet-story-feature.ts` 冻结，用户菜单和原生窗口创建入口关闭（[ADR 0007](../KB/decisions/0007-freeze-story-product-line.md)）。`console-smoke`、`chat-transport-smoke`、`e2e-preferences`、`e2e-ai-persistence` 是验证入口，不能作为正式产品 surface 或权限模板。

主桌宠窗口内部会把控制入口、应用状态、运行时、窗口控制器与视觉框架控制器组合起来；独立控制台窗口则以应用状态 / 偏好设置边界中整理出的当前激活套组为共享配置来源，负责当前桌宠长期定制，并承接动作组层级当前稳定开放的编辑范围：素材、时长与动作模板。AI 聊天、图库预览和 playground 都是辅助入口：前两者是可由主窗口或控制台打开的独立 surface，playground 仅服务开发期隔离验证。

## 核心模块

### App State / Preferences

负责“哪些用户配置会被保存、哪些数据属于当前桌宠套组、如何被约束、如何在多个界面之间共享”。

当前主要代码位置：

- `src/state/pet-preferences.ts`
- `src/state/pet-preferences-repository.ts`（repository / revision / CAS 契约）与 `pet-preferences-tauri-repository.ts`（用户 profile 数据实现）、`pet-preferences-repository-service.ts`（异步 service）+ `pet-preferences-service-operations.ts`（局部 mutation 层）、`pet-preferences-bootstrap.ts`（各窗口统一 bootstrap）
- `src/state/pet-preferences-legacy-recovery.ts` 与 `src/console/legacy-recovery-panel.ts`（legacy 候选留档与控制台恢复入口）
- `src/state/pet-preferences-inline-image-migration.ts`（data URL 内联图片迁移到 asset store）
- `src-tauri/src/commands/preferences.rs`（native repository 命令）
- `src/state/pet-appearance-preferences.ts`
- `src/console/app.ts`

长期目标不是让这些文件继续共同拥有整份配置对象，而是逐步收敛成：

- 持久化编解码与 native repository 边界（revision / CAS / 幂等回执）
- 桌宠套组 / 本机应用状态 / 本机凭据的分层边界
- 套组图库空间 / 本机素材浏览偏好 / 系统内置素材的分层边界
- 默认值 / sanitize / migration 边界
- 应用内订阅与更新边界

### Pet Runtime

负责“桌宠现在应该表现成什么样”。

当前主要代码位置：

- `src/runtime/pet-runtime.ts`
- `src/runtime/pet-runtime-renderer.ts`
- `src/runtime/pet-runtime-contract.ts`
- `src/runtime/pet-state.ts`
- `src/asset-store/pet-appearance.ts`
- `src/runtime/pet-stage.ts`

运行时只消费已经整理好的配置，不直接拥有偏好设置的存储流程。

### Control Surface

负责“外部怎么向桌宠发命令或进入某个控制界面”。

当前主要代码位置：

- `src/pet-app/control-surface.ts`
- `src/console/app.ts`
- `src/shell/pet-console-window.ts`
- `src/pet-app.ts`

控制面负责菜单、控制台导航、临时编辑入口与动作分发；其中独立控制台是当前默认的长期 authoring 表面，但控制面本身不应承担整份偏好设置对象的长期所有权，也不拥有桌宠整体行为主线。

### Host Shell

负责“前端怎么获得桌面窗口能力”。

详细边界见 `docs/architecture/host-shell-windowing.done.md`。

当前主要代码位置：

- `src/shell/pet-window.ts`
- `src/shell/pet-console-window.ts`
- `src/shell/pet-chat-window.ts`
- `src/shell/pet-gallery-preview-window.ts`
- `src-tauri/src/commands/window.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/tauri.conf.json`
- `src-tauri/capabilities/default.json`

### Local Diagnostics

负责“开发者或 Agent 如何在不打开 DevTools 的情况下导出最近本机排障上下文”。

详细边界见 `docs/architecture/local-diagnostics.done.md`。本机诊断只保存低敏摘要，覆盖 renderer 全局异常、renderer producer、native command 失败摘要与 AI chat trace 独立导出分组；native 侧事件优先保存到 app local data 的 `diagnostics/diagnostics.sqlite`，并在 SQLite 不可用时回退进程内 ring buffer。它不保存远程遥测、provider raw payload、用户完整聊天内容、API key、完整本机路径或 bytes。

当前主要代码位置：

- `src/diagnostics/local-diagnostics.ts`
- `src/diagnostics/local-diagnostic-producer.ts`
- `src/diagnostics/local-diagnostics-report.ts`
- `src-tauri/src/commands/diagnostics.rs`
- `src-tauri/src/commands/diagnostics_database/`
- `src/console/app.ts` 的本机诊断导出与清除入口

### AI Gateway

负责 AI 接入边界。当前已落地文本聊天、provider registry、credential boundary 和控制台 AI 设置；模型 HTTP / SSE 协议自 ZP-2026-0129 起统一收敛到 Pi 执行层，不再维护自有 wire adapter 或 WebView AI SDK fallback。它必须保持独立，避免 AI 逻辑直接混入运行时、普通偏好设置层和窗口层。

AI Gateway 采用 provider registry + provider transform 路线；provider 私有协议、API key / token 和流式响应解析收口在 AI Gateway、Rust 宿主边界与 Pi 私有 Node worker 中，再输出应用级聊天事件给 UI 和运行时。

当前主要代码位置：

- `src/ai/ai-provider-registry.ts`
- `src/ai/ai-gateway.ts`
- `src/ai/ai-gateway-service.ts`
- `src/ai/ai-model-routing.ts`
- `src/ai/ai-credential-store.ts`
- `src/ai/ai-tauri-credential-persistence.ts`
- `src/ai/ai-settings-store.ts`
- `src/ai/ai-persistence-bootstrap.ts`：AI settings / credential store 的统一 bootstrap 状态机（ready / degraded、晚到恢复、retry、窗口级共享与显式 browser-local 通道，ZP-2026-0084）
- `src/chat/pet-chat-ai-responder.ts`
- `src/chat/pet-chat-history-store.ts`
- `src/chat/conversation-store.ts`
- `src/chat/conversation-memory-store.ts`
- `src/chat/conversation-tauri-sqlite-store.ts`
- `src/chat/conversation-sqlite-schema.ts`
- `src/chat/pet-chat-app.ts`
- `src/console/app.ts` 的 `AI 设置` section
- `src-tauri/src/commands/ai.rs` 的 AI local credentials command 与 legacy keychain command
- `src-tauri/src/commands/chat_database.rs` 的聊天 SQLite 初始化、migration 与领域 CRUD command

## 关键依赖规则

- `src/main.ts` 只负责入口选择，不承担业务决策；新增 `view` 先在 `src/bootstrap/` 形成明确入口，再在本总览中说明长期边界，尤其要区分正式 surface、辅助 surface 与开发期 playground
- `App State / Preferences` 负责共享配置的读写、默认值、套组数据空间与跨窗口同步边界
- `Pet Runtime` 决定模式、动作、休息循环和素材切换
- `Control Surface` 只表达命令、导航和 authoring 入口，不直接决定桌宠内部行为或整体行为主线
- `Host Shell` 只暴露窗口与原生命令，不承载桌宠领域逻辑
- `AI Gateway` 输出应用级聊天事件与意图，交由聊天 / 助理宿主适配器执行；AI 密钥、令牌和账号凭据不属于可导出的桌宠套组，provider 私有 stream 不应穿透到运行时

## 当前代码地图

### 入口与装配

- `src/main.ts`：只做 `view` 路由，把主桌宠、控制台、AI 聊天、图库预览、quick input、assistant space、resize editor 与浏览器 playground 分派到对应 `src/bootstrap/*-view.ts`，另保留冻结 / 验证入口
- `src/bootstrap/*.ts`：入口装配层，收口 view 路由后的延迟加载、共享上下文与辅助参数
- `src/pet-app.ts`：主桌宠的组合根，负责连接运行时、控制入口、窗口控制、视觉框架控制器与偏好设置回流
- `src/console/app.ts`：独立控制台界面的交互装配入口，作为当前默认的长期 authoring 表面，负责跨面板状态串联、偏好设置订阅与控制台各 panel helper 的组合
- `src/lab/app.ts`：Hatch / 桌宠实验室 authoring workspace 的冻结实现；当前不再由控制台产品导航挂载，独立 `view=lab` 仅保留为开发 fallback / 历史验证入口
- `src/console/action-editor.ts`：控制台动作编辑面板 helper 聚合入口，保留 picker page 与 panel state 推导，并通过共置模块 re-export once preview lifecycle、图片 picker、素材池、创建动作组表单、动作组卡片列表和 trigger field helper
- `src/console/action-editor-panel.ts`：控制台动作编辑面板交互 helper，承接 assets 页状态机、动作组卡片设置保存和图库 catalog 适配
- `src/console/action-editor-create-group-panel.ts`：控制台动作编辑创建动作组支线交互 helper，承接创建动作组入口、表单、create-group picker、提交与偏好写回
- `src/console/ai-settings.ts`：控制台 AI 设置面板 HTML 聚合入口，保留 `renderAiSettingsPanel` 页面组合，并通过共置模块承接 diagnostics、配置卡片、模型 selector、连接表单 dialog 与渲染共享 helper
- `src/console/ai-settings-panel.ts`：控制台 AI 设置面板交互装配入口，承接 DOM 事件编排、配置保存 / 激活 / 删除、连接测试与本机 key 写入 glue code；form draft、模型管理、select menu 与连接测试 helper 已下沉到 `src/console/ai-settings-*.ts`
- `src/console/divider-panel.ts`：控制台高级分割线校准 helper，承接 `高级 → 桌宠交互` 设置行渲染、二级窗口生命周期、参照区拖拽、键盘调整、ARIA 标签同步与拖拽清理
- `src/console/gallery-panel.ts`：控制台图库面板交互 helper，承接图库详情预览、上传、删除与菜单收合
- `src/console/panels.ts`：控制台套组、图库、导航与动作预览等面板级 HTML / view model helper
- `src/console/persona.ts`：控制台桌宠属性面板 helper，承接 AI persona 与 traits draft 的双向转换、性格摘要与 traits 面板渲染
- `src/console/traits-panel.ts`：控制台桌宠属性面板交互 helper，承接 traits 控件读写、AI persona 写回与面板摘要同步
- `src/console/rendering.ts`：控制台共享的 HTML escape 与时长格式化等基础渲染辅助
- `src/console/suite-panel.ts`：控制台套组面板交互 helper，承接套组导入、导出、切换、删除确认与菜单收合
- `src/console/suite-package-actions.ts`：控制台默认 `.zpet` 套组包导入导出适配与浏览器下载 helper
- `src/diagnostics/local-diagnostics.ts`、`src/diagnostics/local-diagnostic-producer.ts`、`src/diagnostics/local-diagnostics-report.ts`：本机诊断 store、producer helper、native diagnostics SQLite status adapter 与控制台报告生成入口
- `src/chat/pet-chat-app.ts`：AI 聊天窗口 UI，作为聊天 surface 消费规范化聊天事件；会话栏通过 `ConversationStore.searchMessages()` 搜索本机消息内容但不接触 SQL；provider、凭据和连接诊断边界仍归 `AI Gateway` 与控制台 AI 设置承接
- `src/gallery/pet-gallery-preview-app.ts`：独立图库预览界面
- `src/playground/pet-playground-app.ts`：浏览器隔离 playground shell，只承载临时 UI demo、样式验证和小交互试验，不作为生产运行时入口或默认 authoring 表面

### 应用状态与偏好设置

- `src/state/pet-preferences.ts`：public re-export 聚合入口；类型、默认值、sanitize、migration、service state、suite library、package facade、projection 与 storage helper 已下沉到 `src/state/`
- `src/state/pet-preferences-repository.ts`：repository 接口与 revision / CAS / operationId / legacy 候选契约
- `src/state/pet-preferences-repository-engine.ts`：repository 语义纯函数基线（fake / browser sandbox 共用）
- `src/state/pet-preferences-tauri-repository.ts`：Tauri 用户 profile 数据实现（`~/.zpet/data/suite-library/preferences.json`，由 `src-tauri/src/profile.rs` 解析，invoke `preferences_*` 命令）
- `src/state/pet-preferences-browser-sandbox-repository.ts`：纯浏览器开发页的隔离 sandbox（独立 localStorage key，不是桌面事实源）
- `src/state/pet-preferences-repository-service.ts`：异步 repository service——保存成功后才发布内存快照；提供 snapshot / revision / subscribe / submit
- `src/state/pet-preferences-service-operations.ts`：结构化局部 mutation（目标套组固定、registry sanitize、冲突重算）
- `src/state/pet-preferences-bootstrap.ts`：各窗口统一 bootstrap（repository 选择、legacy 初始化、内联图片收敛、needs-selection）
- `src/state/pet-preferences-legacy-candidate.ts` / `pet-preferences-legacy-recovery.ts` / `pet-preferences-inline-image-migration.ts`：legacy 候选纯函数边界、控制台恢复域层、data URL 图片迁移
- `src/state/preferences-legacy-boundary.test.ts`：静态边界检查——桌面 runtime 禁止 import Storage 版 preferences API
- `src/state/pet-preferences-service.ts` / `pet-preferences-service-state.ts`：legacy in-memory service（storage 版；新代码走 repository service + operations）
- `src/state/pet-appearance-preferences.ts`：主窗口与控制台共享的素材覆写辅助
- `src/pet-app/layout.ts`：主窗口布局合同与窗口尺寸推导；`src/pet-layout.ts` 仅保留旧路径兼容 re-export

后续维护桌宠套组时，应继续沿用 `docs/architecture/state/pet-suite-profile-boundary.done.md` 与 `docs/architecture/state/pet-suite-gallery-space.done.md` 的分层：套组数据和套组图库空间随桌宠切换、复制、导入和导出；窗口布局、主桌宠窗口位置、临时 UI 草稿、本机图库浏览偏好和敏感凭据留在本机应用状态或凭据边界。

### 运行时与渲染

- `src/runtime/pet-runtime.ts`：运行时核心，处理模式切换、休息循环、交互性同步与运行时命令
- `src/runtime/pet-runtime-renderer.ts`：运行时渲染器，负责舞台 class、双面翻牌与当前可见素材同步
- `src/runtime/pet-runtime-contract.ts`：运行时命令与默认节奏配置
- `src/runtime/pet-state.ts`：桌宠模式模型
- `src/runtime/pet-stage.ts`：舞台 DOM 渲染
- `src/runtime/pet-hit-test.ts`、`src/asset-store/pet-geometry.ts`：命中区域与视觉几何辅助
- `src/asset-store/pet-appearance.ts`：素材条目、slot binding 与按模式解析素材的基础契约；`src/pet-appearance.ts` 仅保留旧路径兼容 re-export
- `src/runtime/pet-feedback-target.ts`：把点击位置翻译为反馈语义目标
- `src/asset-store/pet-visual-frame.ts`：管理视觉边界异步加载与 resize overlay 对齐

### 控制与导航入口

- `src/pet-app/control-surface.ts`：右键菜单、缩放编辑、设置入口、动作分发与主窗口控制入口装配；`src/pet-control-surface.ts` 仅保留旧路径兼容 re-export
- `src/shell/pet-console-window.ts`：打开或聚焦独立控制台窗口
- `src/shell/pet-lab-window.ts`：实验室入口兼容 helper；当前无用户可见入口调用，若被历史代码调用也只打开默认控制台
- `src/shell/pet-chat-window.ts`：打开或聚焦 AI 聊天窗口
- `src/shell/pet-gallery-preview-window.ts`：打开或聚焦图库预览窗口
- `src/playground/pet-playground-app.ts`：浏览器 playground 入口；不由 Tauri window helper 打开，也不属于控制面默认导航目标
- `src/pet-app.ts`：把主窗口控制入口接到运行时与共享配置
- `src/console/app.ts`：独立控制台窗口的长期 authoring 交互装配
- `src/console/action-editor.ts`：控制台动作编辑面板聚合入口，具体卡片、picker、创建动作组、素材池、trigger field 与 preview 生命周期 helper 已拆入 `src/console/action-editor-*.ts`
- `src/console/action-editor-panel.ts`：控制台动作编辑面板的 assets 页状态机、卡片设置保存与图库 catalog 适配 helper
- `src/console/action-editor-create-group-panel.ts`：控制台动作编辑创建动作组支线的入口、表单、picker 与提交 helper
- `src/console/ai-settings.ts`、`src/console/ai-settings-panel.ts`：控制台 AI 设置渲染与交互聚合入口，复杂 render / draft / model manager / connection test helper 已拆入 `src/console/ai-settings-*.ts`
- `src/console/gallery-panel.ts`：控制台图库面板预览、上传、删除与菜单交互 helper
- `src/console/panels.ts`：控制台 suite / gallery / nav 等已下沉的面板渲染 helper
- `src/console/suite-panel.ts`：控制台套组面板导入 / 导出 / 切换 / 删除交互 helper
- `src/console/traits-panel.ts`：控制台桌宠属性面板控件读写和 AI persona 写回 helper
- `src/chat/pet-chat-app.ts`：AI 聊天窗口 UI，消费规范化聊天事件
- `src/chat/pet-chat-ai-responder.ts`：聊天 UI 到 AI Gateway 的 responder 适配层
- `src/chat/pet-chat-history-store.ts`：旧 Storage 历史编解码与浏览器预览边界；桌面聊天事实源由 `ConversationStore` 的 native SQLite 实现承接，详细持久化边界见 `docs/architecture/ai/chat-persistence-boundary.done.md`
- `src/chat/conversation-store.ts`：聊天域的 Promise 型 typed repository API，隔离 UI / adapter 与底层 SQL
- `src/chat/conversation-memory-store.ts`：无 native 依赖的 ConversationStore memory implementation，用于 contract tests 与异步接入过渡
- `src/chat/conversation-tauri-sqlite-store.ts`：renderer 侧 Tauri SQLite driver 与 ConversationStore adapter，只调用领域 command，不暴露 SQL
- `src/chat/conversation-sqlite-schema.ts`：renderer 侧 schema registry 镜像，用于 contract / schema 边界测试；native schema 执行事实仍由 Tauri command 承接

### Tauri 壳层

- `src/shell/pet-window.ts`：前端侧窗口控制器封装
- `src/shell/pet-console-window.ts`、`src/shell/pet-chat-window.ts`、`src/shell/pet-gallery-preview-window.ts`：独立窗口创建、聚焦与浏览器 fallback
- `src/shell/pet-lab-window.ts`：实验室入口兼容 helper，不创建独立窗口；当前仅保留给开发 fallback / 历史测试，不应重新接入用户菜单
- `src-tauri/src/lib.rs`：Tauri 命令注册入口，并在 setup 附近初始化主桌宠可见性 reason 与系统级常驻入口
- `src-tauri/src/platform/tray.rs`：系统菜单栏 / 托盘 recovery surface 的原生菜单注册、稳定 item id 解析与事件分派
- `src-tauri/src/platform/windowing.rs`：Rust 侧窗口 helper，负责系统级入口可用的显示 / 隐藏主窗口、打开聊天、打开控制台、打开 AI 设置、聊天 companion stage 原生 handoff 监听和可见性 reason
- `src-tauri/src/commands/window.rs`：原生 app 激活、光标位置与应用退出等窗口相关原生命令
- `src-tauri/src/commands/presence.rs`：主桌宠可见性 reason command，供聊天 handoff 与系统级入口共享 `visible` / `hidden-by-user` / `hidden-by-chat-handoff`
- `src-tauri/src/commands/policy.rs`：native IPC 的 command / window label 授权与路径授权；`src/shell/tauri-command-policy.ts` 承接前端规范化错误
- `src-tauri/src/commands/chat_event_relay.rs`：聊天与快速输入之间的 typed native 事件转发；不能把普通 renderer emit 当作授权命令
- `src-tauri/src/commands/app_data_assets.rs`：app data asset 文件与 staging 相关命令
- `src-tauri/src/commands/suite_package.rs`：suite package 文件读写命令，并在失败时写入低敏 native diagnostics 摘要
- `src-tauri/src/commands/diagnostics.rs`：native 本机诊断 facade、redaction、SQLite 优先写入、fallback ring buffer 与 append/list/clear/status command
- `src-tauri/src/commands/diagnostics_database/`：diagnostics SQLite schema、migration、event CRUD、retention、status 与测试
- `src-tauri/src/commands/ai.rs`：AI credential、连接测试与文本聊天命令
- `src-tauri/src/commands/chat_database.rs`：聊天数据库 app local data 路径、SQLite migration、会话 / 消息 / active session / 搜索领域 command；不存储凭据、provider 原始响应或 raw stream chunk
- `src-tauri/tauri.conf.json`：主桌宠窗口透明、无边框、置顶、尺寸与 asset protocol 配置
- `src-tauri/capabilities/default.json`：只声明 `main` 窗口能力；控制台、聊天、图库预览、quick input、resize editor、Lab、story 和 assistant space 由各自 capability 文件隔离，最终窗口范围以 `src-tauri/tauri.conf.json` 与 capability JSON 为准

## 当前架构判断

当前项目已经不再是“全部堆在 `src/pet-app.ts` 里”的原型形态，而是进入了“已有边界、持续把职责从组合根抽回协作者”的阶段。

当前最需要守住的维护原则是：

- 新的行为规则进运行时
- 新的渲染细节进运行时渲染器或图像相关协作者
- 新的控制入口进控制面
- 新的偏好设置结构、迁移与共享逻辑进应用状态 / 偏好设置层
- 新的桌宠套组、导入导出和敏感凭据分层规则遵守 `pet-suite-profile-boundary.done.md` 与 `ai-credential-boundary.done.md`
- 新的图库归属、可替换候选素材、套组分享素材边界遵守 `pet-suite-gallery-space.done.md` 与 `pet-suite-package-and-asset-store.done.md`
- 新的 LLM provider 接入遵守 `ai-provider-integration.done.md`，新的聊天流式状态和桌宠表现信号遵守 `ai-chat-runtime-events.done.md`
- 新的 AI 驱动桌宠动作、外部 agent 动作调用、MCP / OpenClaw 适配遵守 `ai-pet-action-intents.done.md`
- 新的桌面能力进 Tauri 壳层，并同步遵守 `host-shell-windowing.done.md` 的窗口 label、capability、系统级常驻入口与原生命令边界
- 新的本机诊断 producer 遵守 `local-diagnostics.done.md`，只写低敏摘要并走统一 redaction

不要重新把职责揉回装配文件，也不要再把“控制入口”“偏好设置存储”“运行时配置消费”混写成同一层。

## 代码组织事实

除了领域边界本身，当前代码目录已经基本按职责收口，长期维护重点是保持这些边界清楚，而不是继续做无差别大拆：

- `src/main.ts` 是唯一前端入口和轻量 view router，只负责选择正式、辅助或验证 surface 的 bootstrap
- `src/pet-app.ts` 是主桌宠窗口组合根，保留 `mountPetApp` 和装配顺序；主桌宠 helper 已下沉到 `src/pet-app/`
- `src/console/app.ts` 是控制台组合根，保留 `mountPetConsoleApp`、顶层状态创建、重绘和 teardown 接线；面板渲染、render model、section interaction context、局部状态 controller 与事件处理已下沉到 `src/console/`
- `src/state/pet-preferences.ts` 是 preferences 聚合入口；类型、默认值、sanitize、migration、service state、suite library、package facade、projection、storage helper 与 repository / service / operations / bootstrap / legacy 迁移体系均已下沉到 `src/state/`，持久化事实源见 `docs/architecture/state/preferences-state.done.md`
- `src-tauri/src/lib.rs` 是 Tauri builder 与 handler 注册组合根，具体命令在 `src-tauri/src/commands/*`

更完整的当前目录事实、组合根保留判断和后续维护触发条件见 `docs/architecture/codebase-organization.done.md`。

## Unified Action Item Baseline

围绕桌宠动作模板的长期技术基准应固定为：**动作模板在结构上使用一套扁平动作项 contract，由不同层在同一结构上附加各自需要的派生信息；系统默认待机之类的特殊项，通过显式语义标签表达，而不是通过独立数据形状表达。**

当前这条基准至少包含下面几条约束：

- playground review、action editor authoring preview、runtime consumption 应尽量围绕同一套动作项事实来源收敛；
- `idle` / 默认待机 / baseline 这类系统保底项，允许保留不可删除、默认归宿、兜底语义，但这些含义应来自显式元数据；
- 不允许继续把“普通动作模板”与“基线项”拆成两套互不兼容的长期 contract，只允许在同一扁平结构上区分 item role；
- `summary`、preview helper、runtime fallback 仍然可以是派生层，但不应反向定义 canonical item shape。

因此，后续若继续收口动作模板相关代码，目标不应是抹掉系统基线语义，而应是把系统语义收纳进统一动作项 contract 中，让不同表面共享结构、只分化解释。
