# Codebase Organization

> 状态：done
> 维护人：qzq
> 最后更新：2026-10-25
> 更新触发：同步 AI 唯一 Pi 执行层与前端 / native 目录职责；其余组织边界保持既有说明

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

`src/styles.css` 是全局样式聚合入口，只通过 `@import` 按 cascade 顺序引入 `src/styles/` 下的样式分片。实际样式按基础、主桌宠 stage、控制台、action editor、图库、playground、聊天、响应式覆盖与 motion keyframes 等 surface / domain 边界放在 `src/styles/*.css`。新增样式应优先进入对应分片；只有需要改变全局加载顺序或新增新的顶层样式边界时，才修改聚合入口。

当前 `src/` 的主要职责目录如下：

- `pet-app/`：主桌宠窗口装配层 helper，包括初始状态派生、初始渲染、DOM 元素收集、preferences snapshot 应用、runtime 创建接线、runtime preference sync、scale style、layout contract、window layout sync、control surface controller 及其 menu / resize / window action helper、chat action bridge、visual geometry 和窗口事件接线
- `console/`：独立控制台 surface，包括 markup 渲染、render model、section interaction context、导航、surface state、preferences state、AI settings state / wiring、suite / gallery / divider / action editor / persona / traits 面板交互、toast 和测试 helper
- `lab/`：Hatch / 桌宠实验室 authoring workspace 的冻结实现，承接历史生成任务、内部人设图 / 槽位素材 / 配置页、provider 凭据和安装前审阅 UI；当前不作为产品入口挂载，独立 `?view=lab` 仅作为开发 fallback / 历史验证入口保留
- `ai/`：AI Gateway、provider / model 连接绑定、Tauri runner、凭据边界、设置与连接诊断、聊天运行事件和 AI 动作意图 dispatcher；provider 执行由 native Pi 层与 `ops/pi/` worker 承接，前端不再保留 AI SDK 执行器
- `runtime/`：桌宠行为运行时、调度器、编排器、motion contract / lifecycle、renderer、stage、mode state、反馈语义和 hit test
- `state/`：preferences codec、defaults、sanitize、migration、service、service state、storage candidate、suite library / portable package helper、active suite package import / export facade、projection、appearance preferences 与 control surface settings 桥接
- `asset-store/`：appearance / slot binding 基础类型、asset registry、bundled asset catalog、installed asset store、app data asset store、Tauri app data driver、asset geometry、visual frame、image manager 和 geometry helper
- `suite/`：`.zpet` package manifest / bundle / archive / import / export / open / save、suite asset resolver、动作编辑 canonical model 与默认套组导入适配
- `shell/`：Tauri / browser 窗口 helper，包括主窗口、控制台窗口、聊天窗口和图库预览窗口的创建、聚焦、URL 与 fallback
- `chat/`：聊天窗口 UI、聊天 bootstrap、history store、session state / persistence / search controller、AI responder adapter、chat action event 和 runtime adapter
- `gallery/`：图库预览窗口 UI、图库 usage / membership 投影
- `playground/`：浏览器 playground shell、参考入口与交互蓝图；旧 design drafts 已退役。交互蓝图 renderer 同时由真实控制台复用
- `assets/`：Vite 静态图片资源目录，只放 WebP / SVG 等打包素材，不承接 TypeScript 领域代码

Tauri 侧当前以 `src-tauri/src/lib.rs` 作为 builder 与命令注册组合根，具体命令已拆入：

- `src-tauri/src/commands/window.rs`
- `src-tauri/src/commands/app_data_assets.rs`
- `src-tauri/src/commands/suite_package.rs`
- `src-tauri/src/commands/ai.rs` 与 `commands/ai/`：AI command facade、请求 registry / 取消、连接凭据与 Pi runtime / transport；`ops/pi/` 拥有随包 worker、model resolver 和 Pi SDK 适配
- `src-tauri/src/commands/chat_database.rs`
- `src-tauri/src/commands/hatch_tasks.rs`：Hatch task Tauri command facade，保留 command 参数解析、opaque taskId dispatch、低敏诊断和 snapshot / package bytes 返回边界。
- `src-tauri/src/commands/hatch_tasks/`：Hatch task 本地职责模块，承接 executor、pipeline、snapshot、task root / path safety、reference staging、markers、package open、cleanup、diagnostics 和主题化测试。
- `src-tauri/src/platform/macos.rs`

`src-tauri/src/commands/chat_database.rs` 是聊天 SQLite 持久化的 command facade：负责保留 `#[tauri::command]` 表面、解析 command payload、打开已迁移数据库连接、调用 repository / storage helper，并在失败时写入 native command diagnostics。实际数据库实现按局部职责拆入 `src-tauri/src/commands/chat_database/`：

- `schema.rs`：schema version、DDL migration registry、migration runner 和 chat meta 读写
- `connection.rs`：app data chat root、database path、SQLite open / initialize 和唯一 id helper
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

后续聊天改动应优先按职责落到已有模块：session / message model 与兼容投影进入 `pet-chat-session-state.ts`，线性历史 guard 进入 `conversation-linear-history.ts`，消息级 session mutation 进入 `pet-chat-session-actions.ts`，会话菜单 / 重命名 / 删除确认状态进入 `pet-chat-session-dialog-state.ts`，`ConversationStore` 写入进入 `pet-chat-persistence-controller.ts`，session search 状态与过滤进入 `pet-chat-session-search.ts`，companion stage mount / handoff listener / presence command listener 进入 `pet-chat-companion-stage-lifecycle.ts`，attachment draft 到消息附件的转换进入 `pet-chat-attachment-flow.ts`，AI history / image parts / request summary 投影进入 `pet-chat-ai-message-projection.ts`，runtime status 类型 / 文案 / 推导进入 `pet-chat-runtime-status.ts`，assistant message / error message mutation 与低敏 failure metadata 进入 `pet-chat-reply-message.ts`，AI reply reducer、真实 / 模拟回复 orchestration、responder request assembly 和 provider-unavailable catch fallback 进入 `pet-chat-reply-controller.ts`，标题兜底与生成 task 进入 `pet-chat-title-task.ts`，AI lifecycle / presence trace input 进入 `pet-chat-lifecycle-events.ts`，AI settings / route capability / model switch state 进入 `pet-chat-ai-routing-state.ts`，emotion / action suggestion action event persistence 进入 `pet-chat-action-event-persistence.ts`。只有装配顺序、DOM 事件绑定和跨模块 glue code 应继续留在 `pet-chat-app.ts`。

## 兼容入口

部分旧路径仍作为 re-export 层存在，用来降低迁移风险和保持测试 / 外部引用稳定：

- `src/pet-console-app.ts` -> `src/console/app.ts`
- `src/pet-console-bootstrap.ts` -> `src/bootstrap/console-view.ts` 或控制台 bootstrap 相关实现
- `src/pet-control-surface.ts` -> `src/pet-app/control-surface.ts`
- `src/pet-layout.ts` -> `src/pet-app/layout.ts`
- `src/pet-appearance.ts` -> `src/asset-store/pet-appearance.ts`

这些文件不应重新承接实现。若后续所有引用都已经迁移完，可以在单独清理提交中删除兼容层；不要把删除兼容层和行为改动混在同一轮。

## 测试组织

测试总体已经跟随 surface / domain 共置：

- 主桌宠装配、control surface、layout、runtime projection、window layout、runtime sync、visual geometry 等测试位于 `src/pet-app/`
- 控制台 app、render model、section interaction context、navigation、surface state、preferences state、AI settings、suite / gallery / action editor / traits / toast 等测试位于 `src/console/`
- 聊天窗口相关测试位于 `src/chat/`
- 图库预览和图库导入 / usage 测试位于 `src/gallery/`
- Lab / Hatch authoring workspace 测试位于 `src/lab/`；控制台只测试冻结后的历史 Lab route 会回落到默认 section
- playground 测试位于 `src/playground/`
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
