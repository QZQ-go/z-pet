# AI Chat Companion Stage Roadmap

> 类型：development task plan
> 创建日期：2026-06-02
> 状态：done
> 前置文档：`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/runtime/pet-runtime.done.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-pet-action-intents.done.md`

## 背景

当前 AI 聊天窗口已经从早期验证表面演进为独立 `pet-chat` 窗口，具备会话历史、消息操作、AI Gateway responder、thinking presence、emoji 情绪路由和受控桌宠动作建议。

但当前窗口形态仍更接近普通聊天客户端：左侧是会话与功能入口，右侧是聊天正文。桌宠虽然会在聊天生命周期中产生动作反馈，但主要仍发生在桌面顶层主桌宠窗口里。用户会感觉文字对话在聊天窗口中发生，而桌宠本体在另一个地方做动作，两者之间仍有距离。

新的产品方向是：**打开 AI 聊天时，让桌宠从桌面进入聊天窗口右侧舞台；关闭聊天时，再回到原来的桌面位置。**

这个路线不是把系统原生窗口互相嵌套。更稳妥的实现方式是：

- 打开聊天时隐藏主桌宠 `main` 窗口；
- 在 `pet-chat` 窗口内挂载一个复用现有素材、动作和 runtime 语义的嵌入式桌宠舞台；
- 聊天期间将 presence / emotion / action feedback 优先路由到聊天内舞台；
- 聊天关闭时恢复主桌宠窗口及其桌面位置。

## 产品判断

聊天内桌宠舞台要解决的是陪伴感，而不是新增一个编辑面。

用户应感受到：

- “桌宠在这个聊天窗口里和我说话”；
- 思考、开心、困惑、害羞等反馈就在聊天上下文旁边发生；
- 关闭聊天后，桌宠自然回到桌面，不会消失或复制成两只；
- 未来多宠聊天时，右侧舞台可以更直观地承载不同桌宠的反馈。

第一版不追求复杂舞台编排。只要能稳定做到“主桌宠隐藏、聊天内可见、反馈在聊天内发生、关闭后恢复”，就已经成立。

## 目标

- 聊天窗口布局升级为三栏：会话栏、聊天区、桌宠舞台；
- 打开 `pet-chat` 时，桌面顶层主桌宠形象暂时隐藏；
- 聊天窗口右侧舞台显示当前激活桌宠，并复用当前套组素材、动作组、trigger binding 和 motion layer 表现；
- 聊天期间的 thinking presence、emoji emotion、结构化 action suggestion 和错误反馈优先驱动聊天内桌宠舞台；
- 关闭聊天窗口、聊天窗口异常销毁或应用恢复时，主桌宠窗口回到打开聊天前的位置；
- 保持 AI Gateway、Pet Runtime、Host Shell / Windowing 和 Preferences 的边界清晰。

## 非目标

- 不把主桌宠原生窗口嵌入 `pet-chat` 窗口；
- 不让两个完整桌宠 runtime 同时争夺同一只当前桌宠的可见反馈；
- 不在第一版实现多宠同屏编队、宠物间自动对话或复杂镜头调度；
- 不把右侧桌宠舞台做成动作编辑、素材替换或控制台；
- 不让聊天窗口直接读取或保存 API key、本机敏感路径或 provider 原始响应；
- 不绕过 trigger binding、runtime command、duration、fallback 和回到 idle 的既有规则。

## 当前架构基础

现有代码已经提供了几块可复用基础：

- `src/shell/pet-chat-window.ts`：独立 `pet-chat` 窗口创建、聚焦和尺寸策略；
- `src/chat/pet-chat-app.ts`：聊天 UI 主装配点，适合增加右侧舞台区域；
- `src/bootstrap/chat-view.ts`：聊天窗口挂载点，已经负责把聊天动作事件转给宿主；
- `src/pet-app.ts`：主桌宠 app 装配点，目前把 runtime、控制面、窗口布局、命中检测和右键菜单绑在一起；
- `src/runtime/pet-stage.ts` 与 `src/runtime/pet-runtime-renderer.ts`：桌宠舞台 DOM 与动画层结构；
- `src/pet-app/chat-action-bridge.ts`：主窗口内的聊天动作 runtime bridge；
- `src/chat/pet-chat-action-transport.ts`：聊天窗口和主窗口之间的受控事件 transport。

主要工程挑战是把“桌面主窗口使用的完整桌宠 app”拆出一个“聊天内只负责展示和反馈的 embedded pet stage”，同时处理主窗口隐藏和恢复。

## 推荐交互链路

打开聊天：

```text
main window control surface
  -> openPetChatWindow()
  -> create/focus pet-chat
  -> request main pet visual handoff
  -> wait for companion-stage-ready from pet-chat
  -> hide main window only after embedded stage is ready
```

聊天中：

```text
Chat lifecycle / AI action event
  -> active companion stage router
  -> embedded pet runtime stage in pet-chat
  -> suite trigger binding / runtime command
  -> visible pet feedback inside chat window
```

关闭聊天：

```text
pet-chat close / destroyed / recovery event
  -> restore main window visibility
  -> restore saved main window position
  -> main pet resumes idle or safe current state
```

如果聊天内舞台尚未 ready，主窗口不应提前隐藏。这样可以避免打开聊天失败时桌宠凭空消失。

## 关键设计点

### Handoff 状态机与 ready 协议

聊天舞台交接需要有一个明确的 shell 级状态机，避免每个窗口各自理解“ready”和“恢复”：

```text
desktop
  -> handoffPending
  -> chatStageActive
  -> recovering
  -> desktop
```

第一版推荐语义：

- `desktop`：主桌宠窗口可见，AI feedback 默认由主窗口 runtime bridge 承载；
- `handoffPending`：`pet-chat` 已创建或已聚焦，但主桌宠窗口仍保持可见；
- `chatStageActive`：`pet-chat` 已发出 `companion-stage-ready`，主桌宠窗口可以隐藏，AI feedback target 切到聊天内舞台；
- `recovering`：`pet-chat` close / destroyed / error / ready timeout 触发恢复，shell controller 尝试恢复主桌宠窗口；
- 回到 `desktop` 后，主窗口恢复可见，feedback target 回到主窗口 runtime bridge。

`companion-stage-ready` 不能只表示聊天 DOM 已挂载，而应表示右侧 embedded stage 已经拿到当前桌宠快照、渲染出可见主体，并且 runtime adapter 可以接收至少 idle / thinking feedback。对应失败路径应有 `companion-stage-failed` 或 timeout，失败时不得隐藏 `main`。

恢复责任应由 main / shell 侧 handoff controller 持有，而不是只依赖 `pet-chat` 在关闭时主动通知。`pet-chat` 可以发出 ready / failed / closing 事件，但 main / shell controller 仍需要监听窗口 close / destroyed / error 和 ready timeout，作为恢复主桌宠的最终兜底。

### 单一可见性

同一只当前桌宠在聊天期间只能有一个完整可见形象。

第一版推荐：

- `pet-chat` 舞台 ready 前，主桌宠保持可见；
- `pet-chat` 舞台 ready 后，隐藏 `main` 窗口；
- `pet-chat` 关闭或不可用时，恢复 `main` 窗口；
- 如果恢复失败，应至少保留可重试入口或诊断 trace，不能静默丢失。

### Runtime 所有权

不要让主窗口 runtime 和聊天内 runtime 同时响应同一批 AI 反馈事件。

可以选择两种实现路线：

- 路线 A：聊天内创建 embedded runtime，聊天打开期间 AI feedback target 切到 `pet-chat`；
- 路线 B：主窗口 runtime 继续拥有行为状态，但输出快照同步到聊天舞台。

第一版更推荐路线 A。它和现有 DOM / CSS runtime 渲染结构更贴近，实现路径更直接。需要额外保证聊天打开期间主窗口 bridge 不再消费或执行同一批反馈。

路线 B 长期更像“单 runtime 多 renderer”，但会要求抽象 runtime snapshot、跨窗口同步和 render ownership，第一版成本更高。

### Embedded Pet Stage 范围

聊天内桌宠舞台第一版只需要：

- 渲染当前桌宠素材；
- 消费当前套组 action groups、trigger bindings、selected applied actions 和 appearance；
- 支持待机、thinking、emoji emotion、action suggestion、error fallback 等临时动作；
- 支持窗口尺寸变化下的稳定居中和底部对齐；
- 保持 motion layer contract 与主桌宠一致。

第一版不需要：

- 右键菜单；
- 桌宠拖拽；
- click-through / hit-test；
- resize 编辑；
- 素材设置面板；
- 控制台入口。

实现上不应直接把 `renderPetStage` 生成的完整桌面 DOM 原样塞进聊天窗口。当前完整 stage 包含 context menu、settings panel、resize overlay 和桌面 drag region 等桌面专属元素。更推荐先抽出更小的 subject renderer，例如 `renderEmbeddedPetStage` / `renderPetSubjectStage`，复用 motion layer、pet card、image face 和 runtime renderer contract，但不输出桌面控制面。

### 状态快照来源

聊天内 stage 的第一版状态来源应保持简单、可追踪：

- 打开聊天时，从 main / default bootstrap context 取得当前激活桌宠的 appearance、installed asset registry、preferences snapshot、action groups、trigger bindings 和 selected applied actions；
- 这些快照作为 embedded stage 初始化输入，不在 `pet-chat` 中另起一套持久化事实来源；
- 第一版不要求聊天打开期间实时响应套组切换。如果后续需要支持打开聊天时切换套组，必须新增显式 snapshot update 事件，而不是让聊天窗口直接读取或保存新的套组事实；
- Wave 2 的“当前套组切换后可消费”验收默认指切换套组后重新打开或重新初始化聊天 stage，而不是同一聊天窗口内的热切换。

### 窗口恢复

主桌宠恢复需要处理三类情况：

- 用户正常关闭聊天窗口；
- 应用或系统触发窗口销毁；
- 打开聊天失败或 embedded stage 初始化失败。

恢复时应优先使用主桌宠窗口已有的 shell 级位置状态，不在聊天窗口里持久化新的桌面坐标事实来源。

## 分波次实现

### Wave 0：文档、截图和技术 Spike

状态：done（2026-06-02）。

目标：

- 固定产品形态：三栏聊天窗口、右侧桌宠舞台、桌面主宠隐藏/恢复；
- 对当前聊天窗口和主桌宠窗口做一轮截图或手工记录；
- 验证 Tauri `main` 窗口能从 `pet-chat` 或 shell controller 安全 hide/show；
- 验证 `pet-chat` close/destroyed 事件能触发恢复逻辑。

验收：

- 本 development roadmap 已列入 `docs/development/README.md` Active；
- `docs/product/AI桌宠聊天产品说明.md` 已记录聊天内桌宠舞台的长期产品判断；
- 明确第一版采用路线 A 或路线 B；
- 有一条最小技术验证记录说明 hide/show/close 事件是否可靠。

落地记录（2026-06-02）：

- 产品形态已固定为“三栏聊天窗口 + 右侧桌宠舞台 + 桌面主宠隐藏/关闭恢复”；该判断已同步到 `docs/product/AI桌宠聊天产品说明.md`。
- 本路线已列入 `docs/development/README.md` Active。
- 第一版采用路线 A：聊天内创建 embedded runtime，聊天打开期间 AI feedback target 切到 `pet-chat`；主窗口 runtime bridge 在 `chatStageActive` 期间不再消费同一批聊天反馈。
- 当前截图 / 手工记录基线：`pet-chat` 仍是两栏聊天客户端，主桌宠反馈主要由桌面顶层 `main` 窗口承载；右侧 companion stage 尚未装配。
- 最小技术 spike 结论：`src/shell/pet-chat-window.ts` 已能创建或聚焦 label 为 `pet-chat` 的独立窗口；`src-tauri/capabilities/default.json` 已把 `main` 与 `pet-chat` 放在同一 capability，并允许 `show`、`setFocus`、`close`、`emit`、`listen`、`setPosition` 和 `setSize`。这说明 close/listen 恢复链路具备基础权限条件。当前 capability 尚未授权 `hide` / `isVisible`，`src/shell/pet-window.ts` 也只有 `showWindow`、没有 `hideWindow` 封装；因此 Wave 1 在生产路径隐藏 `main` 前必须补齐权限、封装和测试。直到 `companion-stage-ready` 协议落地，打开聊天时不得默认隐藏主桌宠。

### Wave 1：窗口 handoff controller

状态：done（2026-06-02）。

目标：

- 为打开聊天和关闭聊天建立受控 handoff controller；
- 打开聊天时进入 `handoffPending`，等待 `companion-stage-ready` 后才允许隐藏 `main`；
- 关闭聊天时恢复 `main`；
- 打开失败、ready 超时或 close listener 失败时，主窗口保持或恢复可见。

建议改动：

- 扩展 `src/shell/pet-chat-window.ts` 的打开流程，增加 handoff options 或事件；
- 新增 shell / chat handoff helper，例如 `src/shell/pet-chat-handoff.ts`；
- 必要时补充 capability 权限，例如 hide / isVisible / listen close 相关权限；
- 给主桌宠 window controller 增加明确的 `hideWindow` / `showWindow` 封装，避免业务层直接散落 Tauri API。
- 在 Wave 1 中先落地 handoff 状态机、ready / failed / timeout 协议和恢复兜底；如果 Wave 2 的真实 embedded stage 尚未存在，不应把“隐藏 main”作为生产路径默认打开，只能使用测试 stub 验证时序。

验收：

- 重复点击“聊天”只聚焦同一个 `pet-chat`，不会重复隐藏/恢复；
- 聊天创建失败时，主桌宠仍可见；
- 正常关闭聊天后，主桌宠恢复到原桌面位置；
- ready timeout 或 stage failed 时，主桌宠保持可见，handoff 状态回到 `desktop`；
- 相关 shell helper 有单元测试覆盖。

建议测试：

```bash
npx vitest run src/shell/pet-chat-window.test.ts src/tauri-capabilities.test.ts
npm run build
```

落地记录（2026-06-02）：

- 新增 `src/shell/pet-chat-handoff.ts`，收口 `desktop -> handoffPending -> chatStageActive -> recovering -> desktop` 状态机。
- `openPetChatWindow()` 在创建或聚焦 `pet-chat` 后进入 `handoffPending` 并发出 `companion-stage-requested`；只有收到匹配 handoffId、且支持 idle / thinking 的 `companion-stage-ready` 后才隐藏 `main`。
- `companion-stage-failed`、`companion-stage-closing`、`tauri://destroyed`、`tauri://error`、ready timeout、global listener 注册失败和 chat window lifecycle listener 注册失败都会恢复或保持 `main` 可见。
- `src/shell/pet-window.ts` 已补齐 `hideWindow` / `isWindowVisible` 封装，`src-tauri/capabilities/default.json` 已补 `core:window:allow-hide` / `core:window:allow-is-visible`。
- 当前生产路径仍需要 Wave 2 发出真实 `companion-stage-ready` 才会隐藏主宠；Wave 1 测试通过 stub ready payload 验证时序。

### Wave 2：Embedded pet stage 装配

状态：done（2026-06-02）。

目标：

- 从主桌宠 app 装配中抽出可复用的 embedded pet stage；
- 在 `pet-chat` 中建立右侧 companion stage host，并渲染当前桌宠；
- 不引入右键菜单、拖拽、resize、hit-test 等桌面专属能力；
- 保持 motion layer 和素材解析与主 runtime 一致。

建议改动：

- 新增 `src/chat/pet-chat-companion-stage.ts` 或 `src/pet-app/embedded-stage.ts`；
- 抽出并复用 subject 级 renderer、`renderPetMotionLayerStack` / `createPetRuntimeRenderer` / runtime projection；
- 为 embedded stage 提供 no-op 或受限 window controller；
- 从 default bootstrap context 读取当前 appearance、installed asset registry 和 preferences snapshot；
- 增加聊天舞台 host 的最小 CSS，右侧区域固定最小宽度并在窄窗口下可折叠或下移为受控 fallback。完整视觉收口仍放在 Wave 4。

验收：

- 聊天窗口右侧能显示当前桌宠全身图；
- 当前套组切换后，重新打开或重新初始化聊天 stage 时，素材和动作配置能被聊天内舞台消费；
- 基础 idle 动画和 motion presets 不漂移；
- 最小窗口宽度下聊天正文、composer 和桌宠舞台不重叠。

建议测试：

```bash
npx vitest run src/chat/pet-chat-app.test.ts src/pet-app/runtime-projection.test.ts src/runtime/pet-runtime-renderer.test.ts src/styles.test.ts
npm run build
```

落地记录（2026-06-02）：

- 新增 `renderPetSubjectStage()`，抽出 subject-only renderer，复用 motion layer、pet card、front/back face 和 runtime renderer contract，不输出右键菜单、拖拽、resize overlay 或设置面板。
- 新增 `src/chat/pet-chat-companion-stage.ts`，聊天内 stage 从当前 appearance + preferences snapshot 创建 embedded runtime，并消费 action groups、trigger bindings、selected applied actions、duration overrides、appearance 和 motion layer。
- `mountChatView()` 从默认桌宠 bootstrap context 读取 appearance / installed asset registry，并从本机 preferences 读取当前快照；新建 `pet-chat` 会通过 URL handoffId 让聊天内 stage 发出真实 `companion-stage-ready`。
- `mountPetChatApp()` 已渲染右侧 companion stage host；`src/styles/app-shell.css` / `src/styles/chat.css` 已将聊天窗口升级为三栏，并提供窄窗口下的下移 fallback。
- `createPetRuntimeRenderer()` 会保留 `pet-stage--embedded`，避免 runtime attach 后丢失聊天内舞台样式。

### Wave 3：AI feedback target 切换

状态：done（2026-06-02）。

目标：

- 聊天打开期间，presence / emotion / action feedback 优先驱动聊天内 embedded stage；
- 主窗口隐藏期间不再消费同一批 AI feedback；
- 关闭聊天后，feedback target 回到主窗口 runtime bridge。

建议改动：

- 为 `pet-chat-action-transport` 或上层 bridge 增加 active target 概念；
- `mountChatView` 在 embedded stage ready 后优先把 `onPresenceFeedback` / `onPetActionSuggested` 直接接到聊天内 runtime adapter；
- 如果 embedded stage 尚未 active，才允许沿用 transport 发往 `main` 的 fallback；
- 主窗口 bridge 在 `chatStageActive` 时忽略或不监听聊天 feedback，并记录低敏 ignored trace；
- 在现有 `pet-chat-action-events` 测试中补充 transport target / ack timeout / duplicate / target mismatch 覆盖；如果覆盖继续增长，再拆出独立 `pet-chat-action-transport.test.ts`；
- trace 中记录 `targetWindow: "pet-chat"` 或等价低敏字段，方便诊断。

验收：

- 用户发送消息后，thinking 动作出现在聊天右侧舞台；
- assistant emoji 触发的 emotion 动作出现在聊天右侧舞台；
- 结构化 action suggestion 如果当前路线启用，也出现在聊天右侧舞台；
- 主桌宠隐藏期间不会在后台重复执行同一动作导致恢复后状态错乱；
- 关闭聊天后，新一轮聊天或其他入口触发的动作仍能回到主桌宠。

建议测试：

```bash
npx vitest run src/chat/pet-chat-action-runtime-adapter.test.ts src/chat/pet-chat-action-events.test.ts src/pet-app/chat-action-bridge.test.ts src/chat/pet-chat-app.test.ts
npm run build
```

落地记录（2026-06-02）：

- 新增 `src/chat/pet-chat-companion-stage-runtime-bridge.ts`，聊天内 companion stage ready 后可直接消费 thinking presence 与结构化 action suggestion，并通过 runtime command 驱动 embedded stage。
- `mountPetChatApp()` 会在右侧舞台挂载完成后优先把 `onPresenceFeedback` / `onPetActionSuggested` 路由到聊天内 runtime；embedded stage 不可用时才 fallback 到原有回调 / transport。
- `src/pet-app/chat-action-bridge.ts` 新增 `isChatStageActive` gate；当 handoff controller 处于 `chatStageActive` 时，主窗口 bridge 记录 low-sensitive ignored trace，不重复执行同一批聊天反馈。
- trace 已记录 `sourceWindow: "chat"` 与 `targetWindow: "pet-chat"`，覆盖 adapter dispatch 和 runtime command 两步，便于诊断 action unavailable / trigger disabled / runtime ignored。
- 验证：`npx vitest run src/chat/pet-chat-companion-stage-runtime-bridge.test.ts src/chat/pet-chat-companion-stage.test.ts src/chat/pet-chat-action-runtime-adapter.test.ts src/chat/pet-chat-action-events.test.ts src/pet-app/chat-action-bridge.test.ts src/chat/pet-chat-app.test.ts`、`npm run build`。

### Wave 4：聊天三栏布局与视觉 QA

状态：done（2026-06-02）。

目标：

- 将聊天窗口从两栏升级为三栏；
- 右侧舞台在桌面宽度下稳定可见；
- 窄窗口下提供明确 fallback，不造成内容重叠。

建议改动：

- 调整 `src/styles/app-shell.css` 中 `.pet-chat-shell` 的 grid；
- 调整 `src/styles/chat.css` 中消息区、composer、右侧 stage 的尺寸约束；
- `src/shell/pet-chat-window.ts` 适当提高默认宽度、最大宽度和最小宽度；
- 对 macOS overlay titlebar safe top 做回归检查。

验收：

- 目标桌面尺寸下首屏同时可见会话栏、聊天区和桌宠舞台；
- 最小窗口宽度下无文本重叠、按钮溢出、composer 被遮挡或桌宠压住消息；
- 右侧舞台不使用装饰性营销卡片，不把桌宠藏成小头像；
- Playwright / in-app browser 或手工截图完成桌面和窄窗口视觉 QA。

建议测试：

```bash
npx vitest run src/shell/pet-chat-window.test.ts src/chat/pet-chat-app.test.ts src/styles.test.ts
npm run build
```

落地记录（2026-06-02）：

- `pet-chat` 已在桌面宽度下呈现三栏：左侧会话栏、中间聊天区、右侧 companion stage；窄屏下切换为会话栏 / 聊天区 / 舞台纵向堆叠。
- 右侧 embedded stage 增加容器尺寸约束，`pet-stage` 与 `pet-subject-frame` 不再按固定 subject frame 宽度撑出右栏，避免 1280px 桌面视口下被裁切。
- in-app browser 视觉 QA：`1280x720` 下三栏无重叠、无水平滚动、companion stage ready，截图保存为 `/tmp/z-pet-chat-companion-desktop.png`；`520x720` 下窄屏 fallback 无重叠、无水平滚动、stage ready，截图保存为 `/tmp/z-pet-chat-companion-narrow.png`。
- 验证：`npx vitest run src/styles.test.ts src/chat/pet-chat-app.test.ts src/runtime/pet-stage.test.ts src/runtime/pet-runtime-renderer.test.ts`、`npm run build`。

### Wave 5：恢复兜底、诊断和文档回填

状态：done（2026-06-02）。

目标：

- 补齐异常关闭和恢复兜底；
- 在低敏 trace 中表达 feedback target 和 handoff 状态；
- 实现稳定后把长期边界回填到 architecture / design 文档。

建议改动：

- 记录 handoff start / ready / hidden / restored / failed 的低敏诊断；
- 在关闭聊天恢复失败时给出开发期可见日志或诊断入口；
- 更新 `docs/architecture/host-shell-windowing.done.md`；
- 如 embedded runtime 成为长期边界，更新 `docs/architecture/runtime/pet-runtime.done.md` 或新增相关 architecture 文档；
- 如三栏视觉成为稳定规范，更新 `docs/design/` 相关聊天窗口设计说明。

验收：

- 正常关闭、重复打开关闭、打开失败、ready 失败都有兜底测试或手工验证记录；
- 长期文档不再把 AI feedback 默认描述为只由主桌宠窗口承载；
- development 文档更新完成状态和落地说明。

落地记录（2026-06-02）：

- `src/shell/pet-chat-handoff.test.ts` 已补充 `companion-stage-closing` 恢复覆盖，以及主窗口 restore 失败时记录低敏 warn diagnostic 的覆盖。
- handoff controller 现有测试覆盖正常 ready 后隐藏、stage failed、ready timeout、chat window destroyed、window lifecycle listener 注册失败、handoff 前主窗口不可见等兜底路径。
- `docs/architecture/host-shell-windowing.done.md` 已回填 `pet-chat` handoff controller、hide / isVisible capability 和 companion stage ready 后隐藏主窗口的长期窗口边界。
- `docs/architecture/runtime/pet-runtime.done.md` 与 `docs/architecture/ai/ai-chat-runtime-events.done.md` 已把 AI feedback target 从写死主窗口更新为 active target：`pet-chat` embedded runtime ready 时优先承载，否则 fallback 到 `main` runtime bridge。
- `docs/design/chat-window-ui-design.md` 已回填三栏聊天窗口、右侧 companion stage、窄屏底部舞台 fallback 和 embedded stage 尺寸约束。
- 验证：`npx vitest run src/shell/pet-chat-handoff.test.ts`。

## 建议文件落点

主要可能涉及：

- `src/shell/pet-chat-window.ts`
- `src/shell/pet-chat-window.test.ts`
- `src/shell/pet-window.ts`
- `src/chat/pet-chat-app.ts`
- `src/chat/pet-chat-app.test.ts`
- `src/bootstrap/chat-view.ts`
- `src/chat/pet-chat-action-transport.ts`
- `src/pet-app/chat-action-bridge.ts`
- `src/runtime/pet-stage.ts`
- `src/runtime/pet-runtime-renderer.ts`
- `src/styles/app-shell.css`
- `src/styles/chat.css`
- `src/styles.test.ts`
- `src-tauri/capabilities/default.json`

如果 Wave 2 发现 `mountPetApp` 拆分成本过高，可以先实现一个小型 embedded stage adapter，但必须复用 runtime contract 和 motion layer 语义，不能单独写一套和 runtime 漂移的动画规则。

## 测试与验证

每个实现波次至少运行相关单测和构建：

```bash
npm test
npm run build
```

涉及 Tauri 窗口 hide/show、close listener、真实窗口尺寸和 overlay titlebar 的波次，还需要补充桌面端手工验证：

- 从主桌宠右键菜单打开聊天；
- 确认主桌宠隐藏；
- 确认聊天右侧桌宠可见并能播放 thinking；
- 关闭聊天；
- 确认主桌宠回到原桌面位置；
- 重复打开/关闭三次；
- 在最小窗口宽度下检查布局无重叠；
- 在 provider 缺失或 responder 失败时检查桌宠不会永久消失。

## 风险与注意事项

- `main` 窗口隐藏前必须确认 `pet-chat` 舞台 ready，否则失败路径会让用户感觉桌宠丢了；
- Tauri capability 变更需要同步测试，不能只改前端；
- embedded stage 不能直接引用 `tools/z-pet-tool` 或素材生产子模块；
- 聊天内 stage 的 no-op window controller 不应误吞真实主窗口的 resize / position 持久化；
- 如果后续支持多宠，第一版 active target 设计不要写死成只能有一个全局 singleton，但当前实现仍应先服务当前激活桌宠；
- 所有 trace 和诊断仍必须低敏，不记录聊天正文、API key、本机完整素材路径或 provider 原始响应。

## 完成后的长期文档回填

实现稳定后至少回填：

- `docs/product/AI桌宠聊天产品说明.md`：如果产品范围或非范围变化；
- `docs/architecture/host-shell-windowing.done.md`：窗口 label、handoff、hide/show 权限和 close 恢复；
- `docs/architecture/runtime/pet-runtime.done.md`：如果 embedded stage 成为 runtime 的长期承载面；
- `docs/architecture/ai/ai-chat-runtime-events.done.md`：如果 feedback target 或 event transport contract 变化；
- `docs/design/`：如果三栏聊天视觉成为长期设计规范。
