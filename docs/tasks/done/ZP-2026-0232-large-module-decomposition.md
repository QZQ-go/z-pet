ID: ZP-2026-0232
Kind: maintenance
Priority: P1
Title: 分步拆分聊天窗口、桌宠窗口、Pi 与助理等大模块
Created: 2026-12-28
Updated: 2026-12-28
Scope: chat, pet-app, windowing, pi, assistant, action-authoring, console, runtime
Source: 维护者要求把大文件审查结论整理成可分轮交接的重构任务
Related: ZP-2026-0195, ZP-2026-0223, ZP-2026-0225, ZP-2026-0226, ZP-2026-0231

# 分步拆分聊天窗口、桌宠窗口、Pi 与助理等大模块

## 当前交接摘要

四轮 20 步已分别提交。macOS arm64 的完整聊天和聊天分支 WebView 验收、隔离桌宠覆盖层与小窗验收、前端全量门禁、Rust 定向测试及 Windows x64 Rust 交叉检查均已通过。当前代码位置见[代码组织](../../architecture/codebase-organization.done.md#保留的组合根)，各阶段记录和实机验证范围见文末。

## 目标和边界

让每块业务规则与它维护的状态、清理逻辑和测试放在一起。窗口入口保留依赖创建、挂载顺序、跨模块协调和卸载。**拆完后，改一条局部规则应当能在对应模块及其测试内完成。**

- 保留现有公开导出、调用参数、DOM 交互、持久化格式、IPC 和 worker 协议。沿用已有模块，下面的新文件名仅为建议。禁止把整个挂载函数的变量装进共享可写对象，或通过成批 getter / setter 把状态管理留在原处。
- 每步先跑现有用例。缺少关键回归时，先为现有行为补测试，再移动实现并删除旧实现。一个提交聚焦一项职责，避免混入格式化、功能变更或依赖升级。发现独立缺陷时记录复现条件，另行处理。
- 本任务不调整凭据、权限策略、数据布局、发布流程或渲染模式。若确需改变这些边界，单列风险并按仓库规则由维护者确认。无需为行数目标拆散核心状态机，也不增加文件长度门禁。

## 第一轮　聊天窗口

审查基线 `bb9a4616` 下，[pet-chat-app.ts](../../../src/chat/pet-chat-app.ts) 共 5,442 行，`mountPetChatApp` 占 4,922 行，直接声明 178 个内部函数。[集成测试](../../../src/chat/pet-chat-app.test.ts) 共 7,038 行。以下行号仅用于识别首步的分散入口。

保留 `mountPetChatApp` 和 `PetChatAppController`。桌面真实轮次继续由宿主执行。视图销毁时解除订阅并释放视图资源，切换会话不停止后台回复。沿用 [PetChatExecutionOwner](../../../src/chat/pet-chat-execution-owner.ts) 的共享状态，不在新模块复制会话、草稿或轮次。参见[会话生命周期](../../architecture/ai/conversation-execution-lifecycle.done.md)和[持久化边界](../../architecture/ai/chat-persistence-boundary.done.md)。

### 1A　第一份可独立交付的改动

在 `src/chat/` 下新建 `pet-chat-stage-adjustment.ts`，由它管理舞台调整。此步只动调整交互及其接线，发送、选模、历史和宿主订阅保持原样。

1. 从 `displayedChatStageDraft` 到 `moveChatStage`（974–1147）找出预览、缩放、移动、重置、取消和保存逻辑。把已存配置、草稿、编辑套组、编辑版本、拖动及保存状态（618–631）与调整面板渲染一起归入新模块。
2. 检查 `bindCompanionPresenceInteractions`、侧栏折叠、Escape、`setCompanionStagePreferences` 和 `teardownView`。通过明确的开始、取消、同步偏好和释放操作接入窗口。保留已有监听解绑机制、拖动后的点击抑制和[舞台挂载生命周期](../../../src/chat/pet-chat-companion-stage-lifecycle.ts)。
3. **验收**　未配置时自动定位不写入。键盘和拖动预览可取消，保存失败后草稿可重试。A 套组保存期间切到 B，迟到结果至多更新 A 的配置，不能改写 B 的画面。重复渲染后单击保存仍只调用一次，卸载后旧回调不刷新视图。

在仓库根目录运行以下命令。2026-12-28 在 `bb9a4616`、macOS、Node 24.21.0 上实跑 3 个文件、147 项通过。新增或移动测试后按用例覆盖核对，数量仅供对照。

```sh
npx vitest run src/chat/pet-chat-stage-adjustment.test.ts src/chat/pet-chat-companion-stage-lifecycle.test.ts src/chat/pet-chat-app.test.ts
```

### 1B–1I　按职责继续

表中测试位于 `src/chat/`，文件名省略前缀 `pet-chat-` 和后缀 `.test.ts`。每步同时保留从真实挂载入口验证的用例，先做局部提取，最后收拢视图接线。

| 步骤 | 从哪里拆，状态归谁 | 必须保持的行为 | 定向测试 |
| --- | --- | --- | --- |
| 1B 模型就绪 | 从 `getReadiness`、`refreshReadiness`、`prepareChatSubmission` 提取检查状态与异步版本。复用 `pet-chat-ai-routing-state.ts` 和 AI 层的模型池规则 | 同名模型按账号区分，旧检查结果不覆盖新选择。配置失效阻止发送并保留草稿，状态不变时不重建输入框 | `readiness`、`model-selection` |
| 1C 从连接进入聊天 | 从 `applyConnectionIntent`、`commitConnectionIntent` 提取等待、选模、提交、去重与回滚。保留 `pet-chat-connection-intent.ts` 的解析职责 | 同一请求只应用一次。拒绝或保存失败保留原会话，迟到失败不能撤销新窗口的选择 | `connection-entry`、`connection-intent` |
| 1D 宿主快照 | 先提取 `mergeHostedTurns` 和快照差异计算，再收拢 `applyHostedSnapshot`、未读回执及 `queueHostedHistoryRead`。复用 `pet-chat-hosted-turns.ts` | 同一次尝试去重，工作过程跟随自己的回复。后台完成不抢焦点，刷新末页保留已加载的早期消息，旧套组结果失效 | `hosted-turns`、`hosted-default`、`work-timeline` |
| 1E 历史与定位 | 由导航模块管理 `hydrateDualHistory`、`navigate`、`showEarlier` 的导航序号、页游标和阅读位置。活动会话切换保持单一入口 | 搜索定位到原消息，旧请求晚到不跳转。快捷输入不覆盖独立对话草稿，删除主聊天不新建无关对话 | `unified-history`、`locate`、`companion-timeline` |
| 1F 发送 | 拆出 `submitMessage`、`submitHostedChat` 的准备、附件保存、失败写入重试及提交。复用现有附件和持久化模块 | 异步返回后复核原套组、会话、草稿、附件和模型。失败保留草稿，只重试当前会话，不重复发送，宿主失败不切到本地执行 | `attachment-flow`、`persistence-controller`、`hosted-default`、`app` |
| 1G 消息操作 | 从 `retryFromMessage`、`saveMessageEditing`、`forkFromMessage` 提取操作流程。复用消息操作和线性历史判断 | 编辑、重试指向原消息和尝试，主聊天不能分支，未读至末页不能重写历史，停止只影响指定轮次 | `message-actions`、`message-editing`、`linear-history`、`unified-history` |
| 1H 视图与事件 | 按历史栏、输入框、消息区分开 `render`、`bindHistory`、`bindComposer` 和对应解绑。沿用已有 layout、message、composer 渲染函数 | 流式更新不替换输入节点，焦点、中文输入、滚动位置和舞台保持稳定。重挂后快捷键只触发一次 | `app`、`layout-variant`、`message-rendering`、`sidebar-resize` |
| 1I 测试收尾 | 1A–1H 随实现迁移对应断言。最后按场景整理 `pet-chat-app.test.ts`，提取无共享可变状态的夹具，保留跨模块集成场景 | 测试可独立运行，DOM 文件保留 jsdom 标记，清理计时器、监听和控制器。核对迁移前后的用例名及断言，不能只看总数 | `npx vitest run src/chat/` |

**第一轮完成条件**　入口可以顺序读出控制器装配与释放关系，业务模块能单独验证过期结果和错误路径。保留跨模块的并发会话、切宠、草稿恢复及流式输入回归。用 `npm run ops:hosted-chat-webview-e2e` 验证窗口重开和接续，涉及分支时运行 `npm run ops:hosted-fork-webview-e2e`。记录实际平台和未覆盖项。

## 第二轮　桌宠主窗口与覆盖层

参照[宿主窗口架构](../../architecture/host-shell-windowing.done.md)和[运行时命中规则](../../architecture/runtime/pet-runtime.done.md#webview-透明像素命中与输入同步)。前后端分开提交，沿用现有 IPC。

| 步骤 | 拆分范围 | 验收 |
| --- | --- | --- |
| 2A 前端覆盖层 | 从 [pet-app.ts](../../../src/pet-app.ts) 提取 `pollCursor`、`renewLease`、`refreshOverlayWorkArea` 和卸载清理，放入 `src/pet-app/` | 仅在光标采样仍有效且需要交互时续租。隐藏时暂停续租，卸载时清除定时器和监听并释放租约。跨屏拖动时坐标连续，过期结果不覆盖当前屏幕 |
| 2B 宿主覆盖层 | 从 [windowing.rs](../../../src-tauri/src/platform/windowing.rs) 提取 `PetOverlayState`、输入看门狗、工作区同步与会话校验 | 页面重载淘汰旧会话，租约过期恢复点击穿透。保留默认覆盖层和小窗回退 |
| 2C 窗口交接 | 分别收拢 Rust 聊天显隐交接与前端缩放编辑窗的握手、超时、取消和恢复。保留窗口创建入口 | 旧交接回执不影响新窗口。取消缩放恢复原位置，聊天收起和重开不会留下重复桌宠 |

定向运行 `npx vitest run src/tauri-config.test.ts src/pet-app/ src/shell/pet-resize-editor-window.test.ts src/resize-editor/app.test.ts src/runtime/pet-runtime-hit-test.test.ts` 和下方窗口 Rust 测试。[配置测试](../../../src/tauri-config.test.ts)按源码检查 `build_tool_window` 与拖放设置，移动实现时保持断言有效。用隔离 WebView 覆盖层和小窗复核透明区点击、拖动中断、隐藏恢复和聊天交接，参照 [ZP-2026-0231 的真实点击方法](../verifying/ZP-2026-0231-free-activity-clips-roadmap.md)。

## 第三轮　Pi 传输和 worker

先读 [Pi 执行层](../../architecture/ai/pi-execution-layer.done.md)。固定输入和模拟响应可验证这轮行为，无需真实订阅。

| 步骤 | 拆分范围 | 验收 |
| --- | --- | --- |
| 3A 上下文计算 | 从 [agent.mjs](../../../ops/pi/agent.mjs) 提取输出预算、中文估算、历史投影估算和保留量计算 | 相同输入下主聊天与独立对话的触发条件、切点、输出预留不变，工具调用与结果仍配对 |
| 3B 摘要和调用 | 提取 `summaryStreamFn`、`summarizeCompaction`，再分离请求适配与事件转发。保留 `runTurn` 的公开接口及执行顺序 | 摘要失败沿用原降级行为，取消和超时按原路径清理。摘要与主请求的预算、诊断归属互不污染 |
| 3C Rust 传输 | 从 [pi_transport.rs](../../../src-tauri/src/commands/ai/pi_transport.rs) 依次分离一次性操作、协议帧与工具结果校验、流式进程管理。保留原模块的调用入口 | 协议版本、帧大小限制、握手、错误映射、提交顺序和取消后子进程回收不变。普通 worker 与会话 worker 仍各用原入口 |

定向运行 `npx vitest run ops/pi/`、`npm run build:pi` 和下方 Pi Rust 测试。检查[构建脚本](../../../ops/pi/build-runtime.mjs)的五个入口都能打包，新增本地依赖由构建生成清单，不手改生成物。保留 `ai.rs` 引用的协议常量和测试导出。

## 第四轮　助理工具、控制台和运行时

各项可独立交付。优先做下一次功能改动会触及的模块。

| 步骤 | 拆分范围 | 验收 |
| --- | --- | --- |
| 4A 助理任务 | 从 [assistant/mod.rs](../../../src-tauri/src/commands/assistant/mod.rs) 分离套组交接，再分离文件操作准备。保留命令入口和任务锁所有权 | 切宠期间准入、精确停止、失败解除和并发顺序不变。保留[工作空间边界](../../architecture/ai/companion-assistant-workspace.done.md)与 `policy.rs` 的命令覆盖检查 |
| 4B 应用工具 | 对 [app_tools.rs](../../../src-tauri/src/commands/assistant/app_tools.rs) 的 `ParsedAppTool::new` 和 `valid_result` 按工具族成对提取入参与结果校验，先选一族验证 | 合法与非法样例的结论相同，未知字段、大小限制、错误码、审计和调度规则不变 |
| 4C 交互蓝图 | 将 [工作区](../../../src/action-authoring/action-workflow-workspace.ts) 的 `renderInspector` 及关联控件与画布手势分别提取 | 控制台和 playground 共用同一实现。缩放、拖动、选择、试演和取消一致，保留跨域导入限制 |
| 4D AI 设置 | 从 [ai-settings-panel.ts](../../../src/console/ai-settings-panel.ts) 提取表单校验，再整理对话框焦点与草稿生命周期 | 编辑、取消、保存失败、删除模型和键盘焦点行为一致，不改变凭据读写或删除范围 |
| 4E 运行时 | 从 [pet-runtime.ts](../../../src/runtime/pet-runtime.ts) 提取素材洗牌及指定素材选择，再检查光标命中同步与 2A 的分工。保留统一的 `dispatch` | 一轮洗牌无重复，指定素材和试演不消耗桌面随机池。隐藏或拖动中断短片后正常恢复调度 |

4A–4B 运行下方助理 Rust 测试和 `npx vitest run ops/pi/app-tools.test.mjs src/assistant/`。4C–4E 按范围运行 `npx vitest run src/action-authoring/ src/playground/ src/console/ai-settings-panel.test.ts src/console/ai-settings-editor-workflow.test.ts src/console/ai-settings-provider-delete.test.ts src/runtime/ src/module-boundaries.test.ts`。不得通过扩大导入白名单或删断言让回归通过。

## 共同验收与交接

所有命令从仓库根目录执行。涉及 Rust 时按改动选择对应行，核对筛选命中了预期测试。下列命令适用于 macOS，Windows 按[发行检查清单的仓库通用门禁](../../ops/release-checklist.md)先生成测试二进制并放置清单，再向二进制传入相同筛选词。

```sh
cargo test --manifest-path src-tauri/Cargo.toml --lib -- platform::windowing:: commands::window::
cargo test --manifest-path src-tauri/Cargo.toml --lib -- commands::ai::pi_transport:: commands::ai::streaming::
cargo test --manifest-path src-tauri/Cargo.toml --lib -- commands::assistant:: commands::policy:: commands::ai::streaming::pi::assistant_integration::
```

- **每次交接**　更新顶部摘要、`Updated` 和下表，写明已完成的编号、变更位置、实际执行的命令与结果、未覆盖场景和下一步。跨会话只续做未完成项。出现行为差异时先定位本步改动，必要时单独回退该提交，保留其他工作。
- **每次提交前**　按变更更新[代码组织](../../architecture/codebase-organization.done.md)及对应长期架构文档。移动声明时检索 `Code-Anchor` 和源码断言，尤其是 `switchActiveSession`、`assistant_stop_task`、`dispatchClickAtPoint`。运行 `npm run docs:index`，串行通过 `npm test`、`npm run build`、`npm run docs:check`，检查 `git diff --check`。
- **界面与桌面**　涉及渲染或交互时按 [UI 工作流](../../../.agents/skills/z-pet-ui-workflow/SKILL.md)做视觉回归。桌面使用 `npm run dev:pet:agent` 或 `npm run dev:pet:agent:small`，不写日常 profile。记录平台、场景和观察结果，无需提交本机截图。默认只验 WebView。
- **收尾**　四轮实现完成后移到 `verifying/`。逐项核对测试与实机证据，确认长期文档和索引已同步，再移入 `done/`。缺少的验证明确留待补验，不用文件行数下降代替行为验收。

## 交付记录

| 日期 | 步骤与依据 | 已核实 | 下一步 |
| --- | --- | --- | --- |
| 2026-12-28 | 建档，基线 `bb9a4616` | 1A 改动前三份测试共 147 项通过，尚无重构交付 | 1A |
| 2026-12-28 | 1A 拆分舞台调整状态、面板及预览交互 | macOS arm64，Node 24，指定 3 个聊天测试文件共 149 项通过。补验重复渲染后单次保存和卸载后的迟到回执 | 1B，第一轮完成后集中跑 WebView |
| 2026-12-28 | 3A 拆出 `ops/pi/context-budget.mjs` | macOS arm64，Node 24，拆分前后 Pi 定向测试 22 文件 716 项通过 | 3B 摘要与请求 |
| 2026-12-28 | 2A 将前端覆盖层的光标采样、工作区、拖动锚点和输入租约迁入 `overlay-controller.ts` | macOS arm64，Node 24，覆盖层定向测试 42 文件 472 项通过，新增跨屏连续与卸载迟到工作区回执用例 | 2B，第二轮结束复核实机 |
| 2026-12-28 | 1B 模型就绪和检查版本迁入 `pet-chat-readiness.ts` | macOS arm64，Node 24，readiness、model-selection 和真实挂载共 147 项通过 | 1C |
| 2026-12-28 | 1C 连接入口的等待、模型选择、去重与回滚迁入 `pet-chat-connection-entry.ts` | macOS arm64，Node 24，connection-entry、connection-intent 和真实挂载共 176 项通过 | 1D |
| 2026-12-28 | 4A 助理套组交接与文件操作准备 | macOS arm64，Rust 定向前后共 251 项通过、16 项忽略。助理与应用工具 JS 定向共 419 项通过 | 4B |
| 2026-12-28 | 2B 宿主覆盖层状态、工作区、会话与看门狗 | macOS arm64，窗口 Rust 定向 42 项通过，含新页面使旧会话失效 | 2C |
| 2026-12-28 | 3B 提取摘要、请求适配和事件转发 | macOS arm64，Node 24，Pi 定向 22 文件 716 项通过，`npm run build:pi` 构建五个入口 | 3C |
| 2026-12-28 | 3C 拆分一次性调用、协议、工具校验与流式管理 | macOS arm64，Pi 传输与流式 Rust 定向 69 项通过、16 项忽略；打包 worker 的三个可选 loopback 测试串行通过，其中诊断断言并发运行有一次未收到 stderr，隔离重跑通过 | Windows 与真实模型服务未覆盖 |
| 2026-12-28 | 4B 按工具族成对下沉参数与结果校验 | macOS arm64，先验记忆工具 2 项，再验助理 Rust 定向 251 项通过、16 项忽略；应用工具与助理 JS 419 项通过 | 4C |
| 2026-12-28 | 2C 宿主聊天窗口显隐与留存，前端缩放预览、应用、取消及恢复 | macOS arm64，窗口 Rust 42 项通过；第二轮 JS 含 shell 交接共 485 项通过，新增过期预览回调用例所在文件 35 项通过 | 覆盖层及小窗实机回归 |
| 2026-12-28 | 4C 属性检查器和画布手势独立，控制台与 playground 共用工作区 | macOS Chrome DPR 1，控制台 `?view=console&section=blueprint` 和独立 playground `?view=playground&demo=action-orchestration-workflow&frame=standalone` 在 1100×760、820×620、560×420 前后溢出指标一致。实测选择、缩放、拖动、试演停止、Escape 及焦点恢复。Vitest 176 项及控制台补充 86 项通过 | 4D、4E |
| 2026-12-28 | 1D 宿主快照、去重、未读回执与队列迁入 `pet-chat-hosted-snapshot.ts` | macOS arm64，Node 24，hosted-turns、hosted-default、work-timeline 和挂载定向 169 项通过 | 1E |
| 2026-12-28 | 4D 拆分表单校验、对话框键盘接线及草稿生命周期 | macOS arm64，AI 设置及边界定向 15 文件 248 项通过。Chrome `?view=console-smoke&scenario=ai-overview` DPR 1，三档布局及草稿保留、恢复、丢弃前后一致，页面宽度与滚动宽度相等。基线与改动后均复现嵌套保留提示的 Tab 可至外表单、删除确认 Escape 未恢复触发按钮焦点 | 两个已有焦点问题独立于拆分 |
| 2026-12-28 | 1E 历史导航、分页与阅读位置迁入 `pet-chat-history-navigation.ts` | macOS arm64，Node 24，unified-history、locate、companion-timeline 拆分前 15 项，拆分后与真实挂载共 147 项通过 | 1F |
| 2026-12-28 | 1F 草稿校验、附件准备、写入重试及宿主提交迁入 `pet-chat-submission.ts` | macOS arm64，Node 24，附件、持久化、宿主、bootstrap 和真实挂载共 186 项通过 | 1G |
| 2026-12-28 | 4E 素材池分配、指定素材与现有洗牌迁入 `pet-runtime-material-selector.ts` | macOS arm64，运行时定向基线 518 项；含蓝图、playground 及边界的拆分后定向 716 项通过，新增拖动中断和定时恢复场景 | 第二轮桌面证据补记于收尾 |
| 2026-12-28 | 1G 消息编辑、重试、宿主分支和停止迁入 `pet-chat-message-operations.ts` | macOS arm64，Node 24，消息操作、线性历史、宿主及真实挂载定向 11 文件 174 项通过 | 1H |
| 2026-12-28 | 1H 历史栏、输入框、消息区的 DOM 接线与流式更新下沉 | macOS arm64，Node 24，集成快照聊天测试 64 文件 856 项通过。Chrome `?view=chat&assistantFixture=companion&summarized` DPR 1 三档前后指标相同，消息宽 749、493、536，均无横向溢出，搜索、Escape 与模拟 IME 确认后保留草稿 | 1I |
| 2026-12-28 | 1I 挂载集成测试分为 6 个文件，夹具按用例创建和销毁 | 132 个展开用例名及原 124 处测试声明、数据和断言逐一匹配；额外补验旧定位结果和宿主尾页刷新保留早期页，新增两例在基线和拆分版均通过 | 串行实机验收与归档 |


## 实机验收

- macOS 27.2.1 arm64，1920×1080 单显示器，DPR 2。隔离 WebView 覆盖层确认透明区真实鼠标按下与松开到达下层 AppKit 窗口、桌宠可拖动、隐藏时打断拖动后可恢复。冻结续租后宿主在最后一次续租 1545 ms 恢复穿透，同点下层窗口收到按下与松开。小窗取消缩放恢复相同坐标和尺寸，两种模式均可收起及重开保留聊天窗口。双屏抓取坐标与过期工作区回执由集成测试复核。窗口定向前端 43 文件 486 项通过，Rust 42 项通过，Windows x64 Rust 交叉检查通过。
- macOS Chrome 桌宠参考页在 1100×760、820×620、560×420，DPR 2，页面滚动宽高等于视口。四个缩放控制点均在可见区，真实素材可解码，取消缩放恢复原舞台。
- `npm run ops:hosted-chat-webview-e2e` 在 macOS arm64 使用隔离 WebView 与本地模拟模型通过。回执 `script-question-reopened`、`bubble-open-target`、`pet-switch`、`active-delete`、`force-quit-reopened`、`new-day` 和 `trip-located` 验证窗口重开与接续、精确定位、切宠、活跃对话删除、强退后的部分回复与跨日续聊。三档 WebView 同时核对输入框焦点及消息区宽度。首次超时由指针停在气泡内触发既有悬停暂停，移出气泡后全流程通过。
- `npm run ops:hosted-fork-webview-e2e` 在 macOS arm64 使用隔离 WebView 和本地模拟模型通过。验证八个崩溃恢复断点及四种投影重建，创建和重开分支未重复执行工具，删除来源后分支图片仍可读。三档 WebView 的消息区宽依次为 749、493、536，DPR 2。
- `cargo test --manifest-path src-tauri/Cargo.toml --lib -- platform::windowing:: commands::window:: commands::ai::pi_transport:: commands::ai::streaming:: commands::assistant:: commands::policy::` 最终定向回归 356 项通过、18 项默认忽略。另运行 3 项使用打包 worker 的助理回环用例通过，覆盖文件读取、工作生命周期、改名、命令失败与取消。
- 补验聊天舞台拖动预览取消后恢复原坐标，全组 10 项通过。依次核对 `switchActiveSession`、`assistant_stop_task`、`dispatchClickAtPoint` 仍满足长期文档锚点。

## 收尾记录

- 全量门禁在每次阶段提交前串行运行。最终 macOS arm64、Node 24.22.3 的 `npm test` 通过 469 文件、6765 项，1 项原有跳过；`npm run build`、`npm run docs:check`、`git diff --check` 通过。
- 长期实现入口同步至代码组织、聊天持久化、宿主窗口、Pi、助理工作空间、AI 设置、控制面与运行时架构。Windows 实机、物理双屏、DComp 和真实模型供应商未纳入这组实机验证；双屏事件由模拟用例覆盖，Windows 通过 Rust 交叉检查。
