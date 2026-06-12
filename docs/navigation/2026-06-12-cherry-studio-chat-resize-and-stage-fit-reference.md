# Cherry Studio Chat Resize and Stage Fit Reference

> 类型：navigation research report
> 调查日期：2026-06-12
> 适用范围：为 `z-pet` 聊天窗口在矮宽 resize、composer 可达性、消息区滚动和左侧 rail-stage 桌宠舞台 fit 方向提供外部成熟客户端对照
> 状态：research
> 关联问题：`docs/issue/closed/2026-06-12-chat-window-resize-cropping-and-stage-fit.md`
> 前置调研：`docs/navigation/2026-06-10-cherry-studio-chat-window-sizing-reference.md`

## 结论摘要

这轮调研不重复 2026-06-10 已经完成的“默认尺寸 / 字号 / 侧栏宽度”对标，而是聚焦一个更窄的问题：**成熟桌面聊天客户端如何避免用户把窗口拉到破坏聊天主功能的高度，以及 z-pet 因为额外承载桌宠舞台，还缺哪些 resize contract。**

Cherry Studio 当前源码显示，它不是靠复杂的矮窗口 responsive 来兜底聊天主功能，而是先用宿主窗口最小高把主聊天 surface 锁在 `600px` 以上，再在 renderer 内用 `min-height: 0`、`overflow: hidden`、消息列表独立滚动和 inputbar `flex-shrink: 0` 保证 composer 不被消息区或侧栏挤掉。

对 `z-pet` 的关键启发是：

- `z-pet` 当前聊天窗口最小高是 `500px`，比 Cherry Studio 低 `100px`；但 `z-pet` 还比 Cherry Studio 多了左侧桌宠舞台、floor / shadow、stage header、舞台切换按钮、Tauri overlay titlebar safe area 等高度竞争项。
- `z-pet` 主聊天工作区的三段式结构方向正确，问题重点不应只盯 composer CSS；更危险的是 rail-stage 在有效高度不足时继续展示完整桌宠，且 `minScale` / post-fit translate / floor 仍可能产生裁切。
- Cherry Studio 的策略是“禁止主窗口低于成熟聊天最低高度 + 内容区滚动”；`z-pet` 需要在这个基础上新增一条自己的策略：“低于完整舞台可用高度时，舞台必须 compact / collapse / prefer-contain，而不是裁掉桌宠主体”。
- 下一轮开发前应先定义两份 contract：聊天核心可用 contract 和 rail-stage 舞台可用 contract。前者保护 header / messages / composer；后者保护 subject visual / floor / shadow，空间不足时明确降级。

## 调查来源

Cherry Studio 源码：

- 仓库：`https://github.com/CherryHQ/cherry-studio`
- 本地调查副本：`/tmp/cherry-studio-chat-fit-2026-06-12`
- 调查 HEAD：`344b40a`
- HEAD 日期：2026-06-12
- HEAD 标题：`feat(ai-stream): stream steer queue (#15935)`

重点查看文件：

- `/tmp/cherry-studio-chat-fit-2026-06-12/src/shared/config/constant.ts`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/main/core/window/windowRegistry.ts`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/main/services/MainWindowService.ts`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/renderer/assets/styles/index.css`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/renderer/assets/styles/responsive.css`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/renderer/pages/home/HomePage.tsx`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/renderer/pages/home/Chat.tsx`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/renderer/pages/home/V2ChatContent.tsx`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/renderer/pages/home/Messages/Messages.tsx`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/renderer/pages/home/Messages/shared.tsx`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/renderer/pages/home/Messages/ChatVirtualList.tsx`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/renderer/pages/home/Inputbar/Inputbar.tsx`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/renderer/pages/home/Inputbar/components/InputbarCore.tsx`
- `/tmp/cherry-studio-chat-fit-2026-06-12/src/renderer/pages/home/Tabs/index.tsx`

`z-pet` 对照文件：

- `docs/product/AI桌宠聊天产品说明.md`
- `docs/design/chat-window-ui-design.md`
- `docs/development/done/2026-06-12-embedded-pet-stage-viewport-roadmap.md`
- `docs/issue/closed/2026-06-12-chat-window-resize-cropping-and-stage-fit.md`
- `src/shell/pet-chat-window.ts`
- `src-tauri/src/platform/windowing.rs`
- `src/chat/pet-chat-layout.ts`
- `src/chat/pet-chat-app.ts`
- `src/chat/pet-chat-companion-stage.ts`
- `src/runtime/pet-stage-viewport.ts`
- `src/styles/app-shell.css`
- `src/styles/chat.css`

## Cherry Studio 的 resize 防线

### 1. 宿主窗口先阻止过矮高度

Cherry Studio 的主窗口常量仍是：

```ts
export const MIN_WINDOW_WIDTH = 960
export const SECOND_MIN_WINDOW_WIDTH = 520
export const MIN_WINDOW_HEIGHT = 600
```

主窗口 registry 将 main window 的 `width / height / minWidth / minHeight` 都设置为 `960 x 600`。`MainWindowService` 使用 `electron-window-state` 记住用户窗口大小，但 reset minimum size 时恢复 `960 x 600`。renderer 可以在 sidebar 隐藏时把最小宽度改成 `520`，但高度仍保持 `600`。

这说明 Cherry Studio 对主聊天窗口采取的是硬防线：**主聊天 surface 不进入 500px 或 440px 这类高度区间。**它没有把所有矮窗口风险都交给 CSS 自己处理。

### 2. 根布局不允许页面整体滚动

Cherry Studio renderer 根布局：

- `html, body, #root` 为 `height: 100%; width: 100%; margin: 0`;
- `body` 是 flex 容器，`min-height: 100vh`，`overflow: hidden`;
- `#root` 是 flex row，承接整个窗口。

这意味着外层页面不会因为内部聊天内容变高而出现全局滚动。窗口高度不足时，必须由内部明确的滚动容器吸收，而不是让 composer 被页面底部裁走。

### 3. Home / Chat 主链路使用 min-height: 0

HomePage 的关键结构是：

```text
Container
  ContentContainer
    HomeTabs
    Chat
```

相关容器都使用 `display: flex`、`flex: 1`、`min-height: 0`、`overflow: hidden`。`Chat` 根节点是 `flex min-h-0 flex-1 flex-col overflow-hidden`，`chat-main` 也是 `flex h-full min-h-0 flex-1 flex-col justify-between`。

这个组合的意义是：header、messages、inputbar 都被约束在一个明确的 flex 高度上下文里；中间区域可以缩小和滚动，底部 inputbar 不需要和整个 document 抢空间。

### 4. 消息区是唯一主滚动层

`MessagesContainer` 是：

```text
display: flex;
flex: 1;
flex-direction: column;
height: 100%;
min-height: 0;
overflow: hidden;
```

真正滚动由 `ChatVirtualList` 的 scroller 承接：

```text
overflowY: auto;
overflowX: hidden;
position: relative;
```

`V2ChatContent` 则把消息区和输入栏放进：

```text
div.flex.min-h-0.flex-1.flex-col.justify-between
  Messages
  Inputbar
```

因此，消息再多也只增加 virtual list 的 scrollHeight，不会把 inputbar 推到窗口外。

### 5. Inputbar 明确作为底部固定可达区

Cherry Studio inputbar 的行为不是 sticky CSS，而是 flex 结构上的底部固定项：

- `InputbarCore` 外层 `NarrowLayout` 设置 `width: 100%; flexShrink: 0`;
- 外层 Container padding 为 `0 18px 18px 18px`;
- inputbar container `border-radius: 17px`，`padding-top: 8px`;
- textarea `rows={2}`，`autoSize={ minRows: 2, maxRows: 20 }`；
- textarea `line-height: 1.4`，字号来自 `chat.message.font_size`，默认 `14px`；
- bottom bar 高度固定 `40px`，`flex-shrink: 0`。

同时，输入栏支持手动向上拖高 textarea，最大高度可到 `500px`。但由于主窗口最小高度是 `600px`，以及消息区是独立滚动层，扩展 inputbar 主要压缩消息区，而不是让 inputbar 自己消失。

### 6. 侧栏高度也被限定在窗口内

Cherry Studio 的 HomeTabs：

- 宽度为 `var(--assistants-width)`，默认 `275px`；
- 高度是 `calc(100vh - var(--navbar-height))`；
- `overflow: hidden`；
- 内部 `TabContent` 为 flex column，`overflow-y: hidden`。

侧栏隐藏时，renderer 把主窗口最小宽度降为 `520`，但不会降低最小高度。也就是说 Cherry Studio 的“侧栏收起”主要解决横向空间，不承担“矮高度继续完整展示”的责任。

## z-pet 当前对照

### 已经接近 Cherry Studio 的部分

`z-pet` 主聊天工作区当前方向是对的：

- `src/styles/app-shell.css` 中 `.pet-chat-workspace` 使用 `grid-template-rows: auto minmax(0, 1fr) auto`；
- `.pet-chat-messages` 是独立滚动区；
- `.pet-chat-composer` 位于底部 grid row；
- `src/shell/pet-chat-window.ts` 和 `src-tauri/src/platform/windowing.rs` 已同步默认 `1040 x 640`、最大 `1080 x 780`；
- 字号和 composer 密度已经接近 Cherry Studio：主消息 / textarea 约 `14px`，composer 起步两行。

因此下一轮不应把问题理解成“聊天主工作区完全没有成熟布局”。它已经有成熟聊天客户端常见的 header / scrollable messages / composer 三段式骨架。

### 明显低于 Cherry Studio 的防线

`z-pet` 当前聊天窗口最小尺寸是：

```text
760 x 500
```

Cherry Studio 主窗口最小高是 `600`。这个差距不是单纯 100px，而是产品复杂度差距叠加后的风险：

- Cherry Studio 没有左侧全身桌宠舞台；
- `z-pet` rail-stage 有桌宠 runtime、floor / shadow、rail mode header、sidebar actions、macOS overlay safe top；
- `z-pet` 还要求桌宠主体、脚部、floor / shadow 都不被裁切；
- 用户截图显示的问题发生在矮宽形态，正好是“宽度还够、高度先不够”的典型舞台 fit 压力。

所以，`z-pet` 如果继续保留 `500px` 最小高，就不能再假设完整 rail-stage 一定可展示。它需要低高度下的舞台降级策略。

### rail-stage 的额外高度竞争

当前 rail-stage 的高度竞争来自多层：

- `.pet-chat-sidebar__actions` 顶部新建 / 搜索按钮区；
- `.pet-chat-rail-mode-header`；
- `.pet-chat-history__stage-panel`；
- `.pet-chat-companion-stage`；
- `.pet-chat-companion-stage__runtime`；
- `.pet-chat-companion-stage__floor`；
- `PetStageViewport` 输出的 subject frame；
- `.pet-central-stage` 上的 post-fit `translate`；
- CSS fallback nudge：`--pet-chat-rail-stage-nudge-y: clamp(12px, 2vh, 22px)`。

Cherry Studio 的侧栏主要是列表和导航，不承载一个必须完整显示的视觉主体。`z-pet` 不能只学习 Cherry Studio 的侧栏宽度或字号，还必须单独定义“舞台在侧栏高度不足时怎么办”。

### Stage Viewport 已经解决 stale size，但还没有定义产品级 unfit 行为

`docs/development/done/2026-06-12-embedded-pet-stage-viewport-roadmap.md` 已经把旧问题从“窗口缩小后沿用旧大尺寸”推进到共享 `PetStageViewport` contract。

当前关键事实是：

- viewport 算法可以输出 `fits: false`、`isConstrainedBy: "unfit"` 和 overflow；
- debug QA 已经发现 CSS viewport 约 `1040 x 440` 时 rail-stage 会进入 `unfit`；
- unfit 时当前仍按 `minScale = 0.62` 投影，导致主体 / 图片底部有裁切风险；
- 当前视觉 bounds 仍可能使用 `DEFAULT_PET_VISUAL_GEOMETRY.bounds` fallback；
- viewport 输出之后 CSS 仍可能通过 translate / nudge 改变最终视觉位置。

这说明下一步的核心不是“继续加 resize observer”，而是定义 `unfit` 的产品行为：继续缩小、进入 compact stage、折叠舞台、隐藏 floor，还是提高窗口最小高。

## 核心差距表

| 维度 | Cherry Studio | z-pet 当前 | 差距判断 |
| --- | --- | --- | --- |
| 主窗口最小高 | `600px` | `500px` | z-pet 高度防线更激进，但承载内容更多 |
| 过矮窗口策略 | 宿主层阻止主窗口低于 600 | 允许 500，浏览器 debug 可测到 440 风险区 | z-pet 需要明确 500 以下或有效内容高不足时的降级 |
| 根滚动 | body / root overflow hidden | chat shell overflow hidden | 方向一致 |
| 消息区 | virtual list 独立滚动 | `.pet-chat-messages` 独立滚动 | 方向一致，后续需 Tauri 真机验证 |
| composer | flex 底部项，`flex-shrink: 0` | grid 底部 row | 方向一致 |
| 侧栏高度 | 列表 / tab，窗口内 overflow hidden | 列表 + 全身桌宠舞台 | z-pet 需要额外 stage fit contract |
| 侧栏隐藏 | 降低最小宽度，不降低最小高 | 折叠 sidebar / presence | z-pet 应区分“横向折叠”和“高度不足折叠” |
| 视觉主体裁切 | 无全身视觉主体 | rail-stage 主体 / floor / shadow 可能裁切 | z-pet 独有风险 |
| unfit 诊断 | 不需要 stage unfit | 已有 viewport unfit / diagnostics | 需要把诊断转成产品行为 |

## 对下一轮开发的建议 contract

### 1. 聊天核心可用 contract

这条 contract 对齐 Cherry Studio，保护聊天主功能：

- Tauri 内容区有效高度应记录 `window.innerHeight`、`visualViewport.height`、chat shell rect，而不是只看截图物理像素。
- Header、messages、composer 必须在同一个受控高度上下文中。
- Composer 必须可见、可 focus、可输入、发送按钮可达。
- 消息区只在自身内部滚动，不能把 composer 推出窗口。
- 附件 tray、错误 notice、route menu 打开时也不能让输入区不可达。
- 如果有效高度低于 contract，应优先阻止窗口继续缩小，或进入明确 compact 布局，而不是静默裁切。

候选底线：

- 完整 rail-stage 模式的有效内容高度不应低于 `500px`；
- 若 Tauri 真机显示 `minHeight: 500` 的外框会让 Web 内容区低于 500，应提高 Tauri min height；
- 应评估把聊天窗口最小高提高到 `560` 或 `600`，再用 13/14 英寸 MacBook 可用屏幕验证。

### 2. rail-stage 舞台可用 contract

这条 contract 是 `z-pet` 相比 Cherry Studio 必须新增的：

- 完整舞台状态下，桌宠 subject visual、脚部、floor / shadow 都不得被 stage clip container 裁切。
- `PetStageViewport` 输出 `fits: false` 时，UI 不应继续展示一个明显被裁的完整舞台。
- post-fit nudge / translate / floor 尺寸必须进入同一 contract；viewport 算法之后不应再通过 CSS 把主体推到裁切区。
- visual bounds 应尽量来自当前素材 geometry snapshot；fallback bounds 要保守，不能比真实素材更乐观。
- 低高度时需要明确状态机：`full-stage -> compact-stage -> history-first/collapsed`，而不是只有 `fit/unfit` 诊断属性。

候选策略：

- 高度足够：完整 rail-stage；
- 高度临界：prefer-contain，允许继续缩小到比当前 `0.62` 更小，但设置可读/可触摸底线；
- 高度不足：compact stage，只保留小型桌宠 presence 或 floorless/summary 状态；
- 高度严重不足：自动切回聊天记录 / 折叠舞台，把聊天工作区优先级放到最高。

### 3. 窗口最小尺寸策略

Cherry Studio 的 600px 最小高说明成熟桌面聊天 surface 通常不鼓励进入超矮模式。`z-pet` 有三种候选路线：

| 路线 | 做法 | 优点 | 风险 |
| --- | --- | --- | --- |
| 提高最小高 | `500 -> 560/600` | 最接近 Cherry Studio，减少复杂 compact 状态 | 小屏幕可用性要验证 |
| 保留 500 + 舞台降级 | 500 仍允许，但 stage 低于阈值 compact/collapse | 保持小窗灵活 | 需要新增状态和视觉设计 |
| 混合策略 | 默认完整模式要求 560/600，强制小屏时允许 compact | 最符合桌面真实差异 | 需要 Tauri 内容区诊断支持 |

不建议的路线：

- 继续允许有效内容高度约 `440px` 时展示完整 rail-stage。
- 只依赖 `minScale = 0.62`，在 unfit 时接受底部裁切。
- 只用截图物理像素判断是否复现，不记录 Tauri inner size 和 DOM rect。

## 下一轮验证矩阵

建议下一轮实现前先用本矩阵补真实事实：

| 场景 | 必记指标 | 目标判断 |
| --- | --- | --- |
| Tauri 默认 `1040 x 640` | outerSize / innerSize / visualViewport / shell rect / composer rect / stage rect | 默认完整可用 |
| Tauri 最小 `760 x 500` | 同上 + stage fit status / final clip overflow | 判断 500 是否足够完整舞台 |
| Tauri 矮宽模拟 `1020 x 520` | 同上 | 接近用户风险图的 CSS 口径 |
| 浏览器 `1040 x 440` | stage unfit / final image overflow / composer rect | 保留已知风险回归 |
| wide -> rail drag wider -> shrink height | sidebar width / workspace width / stage scale / visual overflow | 验证组合路径 |
| 附件 + 错误 notice + route menu | composer 总高度 / route menu 边界 | 验证 composer 可达性 |

每条记录至少包含：

```text
date:
entry:
DPR:
outerSize:
innerWidth / innerHeight:
visualViewport width / height:
chat shell rect:
workspace rect:
messages rect / scrollHeight / clientHeight:
composer rect:
rail rect:
stage host rect:
stage fit status / constrainedBy / scale:
subject rect:
image rect:
visual rect:
final clip overflow:
人工观察:
```

## 文档落点建议

- 本文只作为 `navigation` 证据层，不直接承诺实现。
- 当前问题已关闭并保留在 `docs/issue/closed/2026-06-12-chat-window-resize-cropping-and-stage-fit.md`。
- 提高最小窗口、加入 compact stage 和调整 viewport policy 的实现已收口到 `docs/development/done/2026-06-12-chat-window-resize-stage-fit-roadmap.md`。
- compact stage 与聊天窗口 resize 合同已回填到 `docs/design/chat-window-ui-design.md`；后续复查应以长期设计 / 架构文档为当前事实源，本文只保留 Cherry Studio 对照证据。
- 如果 viewport policy 或 geometry source 发生长期变化，应回填 `docs/architecture/runtime/` 或 `docs/architecture/assets/` 对应文档。
