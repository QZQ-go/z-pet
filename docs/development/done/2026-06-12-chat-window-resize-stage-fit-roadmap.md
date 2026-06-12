# Chat Window Resize and Stage Fit Roadmap

> 类型：development task plan
> 创建日期：2026-06-12
> 状态：done
> 关联问题：`docs/issue/closed/2026-06-12-chat-window-resize-cropping-and-stage-fit.md`
> 相关调研文档：`docs/navigation/2026-06-12-cherry-studio-chat-resize-and-stage-fit-reference.md`
> 相关长期文档：`docs/product/AI桌宠聊天产品说明.md`、`docs/design/chat-window-ui-design.md`、`docs/design/ui-governance.md`
> 相关历史路线：`docs/development/done/2026-06-12-embedded-pet-stage-viewport-roadmap.md`、`docs/development/2026-06-10-chat-window-cherry-studio-sizing-roadmap.md`

## 背景

2026-06-12 用户复现了聊天窗口在矮宽比例下的布局问题：

- 左侧 `rail-stage` 桌宠舞台底部被裁切，桌宠主体、脚部或 floor / shadow 可能不可见。
- 聊天主工作区和 composer 也出现被裁剪或不可达风险。
- 问题触发于宽度仍然较充足、但高度明显降低的窗口形态，不属于普通窄窗口 responsive 问题。

上一轮 `Embedded Pet Stage Viewport and Diagnostics Roadmap` 已完成共享 `PetStageViewport` contract，解决了“放大窗口 -> 拖宽 rail -> 缩小窗口后沿用旧大尺寸”的尺寸事实来源问题。但新的 issue 说明，当前仍缺少产品级 resize strategy：

- `PetStageViewport` 可以诊断 `unfit`，但 rail-stage 还没有定义 `unfit` 时应继续缩小、compact、折叠还是阻止窗口继续缩小。
- 当前聊天窗口最小高为 `500px`，低于 Cherry Studio 等成熟聊天客户端常见的 `600px` 主窗口最小高。
- `z-pet` 还比普通聊天客户端多出全身桌宠舞台、floor / shadow、stage header、切换按钮和 macOS overlay titlebar safe area 等高度竞争项。

本路线用于把问题从“局部裁切修补”升级为稳定的聊天窗口 resize / stage fit 合同。

## 核心判断

本轮采用混合策略：

**宿主窗口先基于真机记录提高最小高度，聊天主工作区继续保持三段式滚动保护，rail-stage 在高度不足时主动从完整舞台降级为 compact / hidden，而不是展示被裁切的完整桌宠。**

三条原则：

1. 聊天核心功能优先：composer 必须可见、可 focus、可输入；消息区必须在 header 与 composer 之间独立滚动。
2. 桌宠陪伴感不能靠裁切维持：完整舞台下桌宠主体、脚部、floor / shadow 不得被 stage clip container 裁掉。
3. 高度不足应有明确状态：`full -> compact -> hidden`，必要时通过 rail view 切回 `history`，而不是只留下 debug 里的 `fit / unfit`。

## 目标

- 定义聊天核心可用合同，守住 header / messages / composer 三段式布局。
- 重新评估并提高 Tauri 聊天窗口最小高度，避免主聊天 surface 进入已知风险高度。
- 为 rail-stage 定义完整、临界和不足三档舞台行为。
- 让 rail-stage 的 stage fit 使用 contain 优先策略，避免 `minScale` 强行导致可见主体裁切。
- 把 floor / shadow / nudge 等 post-fit 空间纳入 viewport contract 或 stage 状态，而不是在 CSS 中二次推移主体。
- 补充真实素材 geometry 与最终 DOM 裁切诊断，避免 fallback bounds 过度乐观。
- 建立浏览器和 Tauri 真机 resize QA 矩阵，覆盖矮宽窗口和组合 resize 路径。
- 稳定后回填长期设计文档和 issue 状态。

## 非目标

- 不重做聊天消息、会话历史、附件、AI Gateway、provider 设置或聊天数据库。
- 不把聊天窗口改成通用 AI 工作台。
- 不移除 rail-stage 默认布局。
- 不恢复外置主桌宠 companion 路线。
- 不把聊天内桌宠舞台变成动作编辑器、素材设置面板或控制台入口。
- 不提交本地视觉 QA 截图。

## UI Shape Brief

```text
Surface lane: companion conversation workspace
Current object: 当前桌宠的聊天窗口与左侧 rail-stage 舞台
Primary user task: 在可 resize 桌面窗口中继续阅读、输入并看到当前桌宠陪伴表现
Main layout: 左侧可切换 rail-stage / history，右侧 header + scrollable messages + composer
Information hierarchy: composer 可达性 > 消息可读性 > 当前桌宠完整舞台 > compact presence
State expression: stage fit status、full / compact / hidden stage、debug-only diagnostics
Action area: composer send / stop；rail 右上角 stage/history toggle；窗口级 titlebar toolbar
Density budget: 保持 14px 聊天正文、两行 composer、252-276px history rail、约 328-352px stage rail
Card / surface budget: 不新增卡片堆；stage 仍是 rail 内容区里的安静舞台
Typography budget: 顶部身份区不是 hero；stage compact 状态不新增大文案
Anti-pattern to avoid: 裁切完整桌宠、让 composer 被挤出、靠截图物理像素判断真实 CSS 高度
Standalone QA URL: http://localhost:1420/?view=chat&chatLayout=rail-stage&debugStage=1
```

## Resize Contracts

### 聊天核心可用合同

聊天主工作区继续采用：

```text
header
messages: minmax(0, 1fr), overflow auto
composer
```

合同要求：

- chat shell / workspace / messages 必须处于 `min-height: 0` 的受控高度上下文中。
- composer 是底部固定 grid row / flex item，不被消息列表推走。
- 消息区是唯一主滚动层，不能让 document 或 chat shell 整体滚动来暴露 composer。
- 附件 tray、错误 notice、route menu 打开时，composer 仍需可见并可 focus。
- 有效内容高度低于合同底线时，优先阻止窗口继续缩小或进入 stage 降级，而不是静默裁切。

建议底线：

- 完整 rail-stage 模式 Web `innerHeight` 目标不低于 `520px`。
- Tauri `minHeight` 第一轮从 `500px` 提高到 `560px`；若后续 Tauri 真机记录显示 `outerHeight=560` 时 Web `innerHeight` 仍不足，或 stage / composer 仍进入风险区，再提升到 `600px`。

### rail-stage 舞台可用合同

完整舞台下必须满足：

- 可见 subject visual 不超出 stage runtime clip container。
- 脚部、floor / shadow 不被底部裁掉。
- `PetStageViewport` 输出 `fits: false` 时，UI 不继续展示一个明显被裁切的 full-stage。
- viewport 之后不再通过 CSS nudge / translate 把主体推入裁切区。
- geometry pending / failed 时使用保守 bounds，不比真实素材更乐观。

建议把状态拆成两层，避免和现有 `data-chat-sidebar-collapsed` 混淆：

- `data-chat-companion-stage-mode="full|compact|hidden"`：只表达舞台自身的完整、压缩或隐藏。
- `data-chat-rail-stage-view="stage|history"`：继续表达左侧 rail 当前展示舞台还是聊天记录。
- `data-chat-sidebar-collapsed="true|false"`：继续只表达整个历史 / 舞台 rail 是否被窗口级折叠。

建议舞台模式：

| 状态 | 触发 | 行为 |
| --- | --- | --- |
| `full` | stage host 高度足够，viewport `fits=true` 且未低于 full 舒适阈值 | 完整桌宠、floor、shadow、触摸反馈和右键菜单 |
| `compact` | 高度临界，或 contain scale 低于 full 舒适阈值但仍不裁切 | 继续 contain 缩小，弱化 / 隐藏 floor，保留小型 presence 和基本交互 |
| `hidden` | 高度严重不足，或 compact 仍会破坏 composer / 消息区 | 自动切回 `data-chat-rail-stage-view="history"` 或隐藏舞台，把聊天核心功能放到最高优先级 |

状态阈值应由 DOM rect 和 viewport fit 结果共同驱动，不只按窗口外框像素判断。`hidden` 不等同于 sidebar collapsed；它可以只把 rail 内容切回 history-first，并保留用户手动回到舞台的入口。

## 推荐代码落点

- `src/shell/pet-chat-window.ts`：聊天窗口默认 / 最小 / 最大尺寸。
- `src-tauri/src/platform/windowing.rs`：系统级入口 / native recovery surface 的聊天窗口尺寸同步。
- `src/chat/pet-chat-companion-stage.ts`：rail-stage fit policy、stage 状态投影、diagnostics。
- `src/runtime/pet-stage-viewport.ts`：新增或扩展 minScale policy / contain-first 行为。
- `src/runtime/pet-stage-viewport.test.ts`：fit policy 单元测试。
- `src/runtime/pet-stage-diagnostics.ts`：最终裁切诊断字段补充。
- `src/styles/app-shell.css`：聊天 shell grid、rail-stage stage host、floor / nudge 约束。
- `src/styles/chat.css`：stage / history toggle、compact stage、窄窗口和矮窗口 fallback。
- `src/chat/pet-chat-app.test.ts`、`src/chat/pet-chat-companion-stage.test.ts`、`src/styles-chat.test.ts`：DOM contract 和样式契约测试。

## 波次计划

### Wave 0：真实尺寸基线与合同确认

状态：已完成首轮基线确认；Tauri 真机 `outerHeight -> innerHeight` 记录仍需在最终 QA 中补齐。

目标：

- 记录当前 Tauri 与浏览器在默认、最小、矮宽窗口下的真实尺寸事实。
- 确认 `outerSize`、`innerWidth / innerHeight`、`visualViewport`、macOS overlay titlebar safe area 和 DOM rect 的差异。
- 明确 `500px` 最小高在 Tauri 真机里是否会把 Web 内容区推入风险高度。
- 确认当前 stage unfit 和 composer 可达性的复现路径。

验收：

- 记录至少这些场景：
  - Tauri 默认 `1040 x 640`
  - Tauri 历史最小 `760 x 500`
  - Tauri 新最小 `760 x 560`
  - 浏览器 `1020 x 520`
  - 浏览器已知风险 `1040 x 440`
  - `wide -> rail drag wider -> shrink height`
- 每条记录包含：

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
```

- 不提交截图。

首轮记录（2026-06-12，本地浏览器 DOM QA，DPR 1，入口 `http://127.0.0.1:1420/?view=chat&chatLayout=rail-stage&debugStage=1`）：

| 场景 | 结果 |
| --- | --- |
| `1040 x 640` 默认浏览器窗口 | composer 可见，messages 独立滚动，stage `fit / height`，scale 约 `0.933`，底部 overflow `0px` |
| `760 x 500` 历史最小浏览器窗口 | composer 可见，stage `fit / height`，scale 约 `0.630`，但接近 `minScale` 风险边缘 |
| `1020 x 520` 矮宽压力 | composer 可见，stage `fit / height`，scale 约 `0.674`，无底部 overflow |
| `1040 x 440` 浏览器风险区 | composer 仍可见，但 stage `unfit`，scale 被 `0.620` minScale 卡住，主体 / 图片底部 overflow 约 `57-59px` |
| `2034 x 1358` Retina 截图等效参考 | 若按 DPR 2 约等于 CSS `1017 x 679`，浏览器未复现裁切；说明后续 Tauri QA 必须记录真实 `innerHeight` / DOM rect，不能只按截图物理像素判断 |

结论：主聊天工作区三段式滚动保护方向正确；旧 `500px` 合同太贴近 rail-stage `minScale` 边缘，且浏览器 `440px` 风险区已确认会发生 stage unfit 后继续投影导致裁切。因此 Wave 1 采用 `560px` 作为宿主最小高度第一轮收敛值，Wave 2-4 继续处理浏览器 debug / 小屏 fallback 下的 stage compact / hidden 行为。

### Wave 1：提高宿主聊天窗口最小高度

状态：已完成第一轮实现，采用 `560px`。

目标：

- 基于 Wave 0 首轮记录，将聊天窗口最小高度从 `500px` 提高到 `560px`。
- 同步前端 helper 与 Rust native helper，避免系统级入口和前端入口再次漂移。
- 保持默认 `1040 x 640` 和最大 `1080 x 780` 的现有方向。

候选实现：

```text
PET_CHAT_WINDOW_MIN_WIDTH = 760
PET_CHAT_WINDOW_MIN_HEIGHT = 560
```

决策记录：

- 采用 `560`，因为浏览器 `500px+` 有效高度下 composer 与 messages 合同仍成立，但旧 `500px` 对 rail-stage 完整舞台过于贴近 `minScale` 边缘。
- 前端 `src/shell/pet-chat-window.ts` 与 Rust `src-tauri/src/platform/windowing.rs` 已同步到 `PET_CHAT_WINDOW_MIN_HEIGHT = 560`。
- 小屏可用高度不足以容纳默认 `1040 x 640` 时，初始尺寸仍按现有 screen clamp 缩小，但不能低于新 `minHeight`。
- 若后续 Tauri 真机 `outerHeight=560` 仍让 Web `innerHeight` 低于完整 rail-stage 目标，或 composer / stage 进入风险区，再提升到 `600`。

验收：

- `npx vitest run src/shell/pet-chat-window.test.ts`
- `cargo test chat_window_config_matches_frontend_helper_contract --manifest-path src-tauri/Cargo.toml`
- 系统级入口、右键菜单入口、前端 fallback 打开的尺寸合同一致。
- 13 / 14 英寸 MacBook 可用屏幕下仍可打开并完整显示默认窗口。

### Wave 2：Stage Viewport 支持 rail-stage contain 优先

状态：已完成算法层实现；rail-stage 显式接入留到 Wave 3。

目标：

- 为 `PetStageViewport` 增加 rail-stage 可用的 minScale 策略。
- 避免 `minScale` 在过矮容器中强行投影导致可见主体裁切。
- 保留其它 surface 可以选择严格 `report-unfit` 的能力。

候选类型：

```ts
type PetStageViewportMinScalePolicy =
  | "report-unfit"
  | "prefer-contain";
```

行为：

- `report-unfit`：保持当前语义，contain scale 低于 `minScale` 时输出 `fits=false`、`isConstrainedBy="unfit"`。
- `prefer-contain`：rail-stage 可继续缩小到 contain scale，输出 `fits=true` 且不产生 visual overflow；同时给下游 `isBelowMinScale: true` 标记“低于 full 舒适阈值”。
- `isConstrainedBy` 继续表达几何约束来源（`width` / `height` / `max-scale` / `unfit`），不要把 compact 候选塞进这个字段导致语义混杂。

验收：

- `npx vitest run src/runtime/pet-stage-viewport.test.ts`
- 测试覆盖极矮 viewport 下 `prefer-contain` 不产生 visual overflow。
- 测试覆盖极矮 viewport 下 `prefer-contain` 会输出 compact 候选字段。
- 测试覆盖 `report-unfit` 仍保留旧行为。
- Wave 2 只验收 viewport 算法层不裁切；最终 DOM 不裁切仍依赖 Wave 4 移除 post-fit translate / nudge 裁切来源。

验证记录：

- 2026-06-12：`npx vitest run src/runtime/pet-stage-viewport.test.ts` 通过，覆盖默认 `report-unfit`、显式 `report-unfit`、`prefer-contain` 低于 `minScale` 时无 visual overflow 且输出 `isBelowMinScale=true`。

### Wave 3：rail-stage full / compact / hidden 状态机

状态：已完成基础状态机与视觉投影；自动切回 history-first 的更强联动保留为后续增强。

目标：

- 在聊天 companion stage 中投影 `data-chat-companion-stage-mode="full|compact|hidden"`。
- 高度不足时从完整舞台降级，不再把 `unfit` 只作为 debug attribute。
- compact 状态优先保留当前桌宠 presence，而不是完整 floor 舞台。
- 当需要 history-first 时，通过 `data-chat-rail-stage-view="history"` 表达，不复用 `data-chat-sidebar-collapsed`。

候选规则：

- `full`：`fits=true`，scale >= 舒适阈值，composer contract 通过。
- `compact`：contain 后不裁切，但 scale 低于舒适阈值、viewport 输出 compact 候选字段，或 stage host 高度不足以显示完整 floor。
- `hidden`：compact 后仍会影响 composer / messages，或有效高度低于严重阈值。

候选视觉：

- compact 下可隐藏或缩短 floor / shadow。
- compact 下不新增局部工具栏、不新增解释文案。
- hidden 下自动切回 history-first，保留用户手动回到舞台的入口；如果仍不足则继续保持舞台隐藏，但不要把整个 sidebar 误标为 collapsed。

验收：

- `npx vitest run src/chat/pet-chat-companion-stage.test.ts src/chat/pet-chat-app.test.ts`
- DOM attribute 能反映 stage 模式。
- `data-chat-companion-stage-mode`、`data-chat-rail-stage-view` 和 `data-chat-sidebar-collapsed` 三者语义互不覆盖。
- 切换 history / stage、折叠 sidebar、窗口 resize 后状态会重新计算。
- 触摸反馈、右键菜单和 runtime bridge 在 full / compact 下仍使用同一套聊天态 Presence 边界。

实现记录：

- rail-stage 已显式使用 `minScalePolicy: "prefer-contain"`，`PetStageViewport` 低于 `minScale` 时通过 `isBelowMinScale` 驱动 `data-chat-companion-stage-mode`。
- `full`：viewport fit 且 scale 未低于 full 舒适阈值。
- `compact`：viewport fit、低于 full 舒适阈值但仍高于隐藏阈值；CSS 弱化 / 缩短 floor。
- `hidden`：viewport 仍不 fit 或 contain scale 低于隐藏阈值；CSS 隐藏 runtime / floor，但不把 `data-chat-sidebar-collapsed` 误标为 `true`。
- 当前实现先完成 stage 自身模式投影；自动切 `data-chat-rail-stage-view="history"` 需要和聊天 app view state 更深联动，保留到 Wave 4/6 QA 后按实际风险决定是否继续推进。

验证记录：

- 2026-06-12：`npx vitest run src/chat/pet-chat-companion-stage.test.ts src/chat/pet-chat-app.test.ts src/styles-chat.test.ts` 通过。

### Wave 4：移除 post-fit 裁切来源

状态：已完成第一轮收口。

目标：

- 取消 rail-stage 下独立 CSS nudge，或把它并入 viewport input 的 reserved insets。
- floor / shadow / bottom safety 与 viewport fit 使用同一份尺寸事实。
- viewport 输出后 CSS 不再二次移动主体造成裁切。
- 完成 Wave 2 算法层不裁切到最终 DOM 不裁切的闭环。

候选实现：

- 移除或归零 `--pet-chat-rail-stage-nudge-y`。
- 将 floor / shadow 所需空间折算为 `reservedInsets.bottom`。
- compact 模式下降低 / 隐藏 floor，并同步减少 reserved bottom。

验收：

- `npx vitest run src/styles-chat.test.ts src/styles.test.ts`
- `debugStage=1` 的 final clip overflow 与 viewport fit status 一致。
- `1040 x 440` 下不会出现 viewport 认为 fit、DOM 最终视觉却被 CSS translate 裁掉的情况。
- `1040 x 440` 下 rail-stage 不展示被底部裁掉的 full-stage，应进入 compact 或 hidden。

实现记录：

- rail-stage `--pet-chat-rail-stage-nudge-y` 已归零；viewport 输出后的 CSS fallback 不再额外下推主体。
- rail-stage fit input 改为独立 `reservedInsetTopRatio` / `reservedInsetBottomRatio`，bottom safety 明确纳入 viewport available rect，用于承接 floor / shadow 空间。
- `PetStageViewport` overflow 判定加入极小 epsilon，避免 contain 贴边时被浮点尾差误判为 overflow。
- compact / hidden floor runtime CSS 已纳入样式契约测试。

验证记录：

- 2026-06-12：`npx vitest run src/runtime/pet-stage-viewport.test.ts src/chat/pet-chat-companion-stage.test.ts src/styles-chat.test.ts src/styles.test.ts` 通过。

### Wave 5：真实素材 geometry 与最终裁切 diagnostics

状态：已完成低敏最终裁切 diagnostics；真实素材 geometry 优先级仍待后续接入 asset snapshot。

目标：

- rail-stage fit 优先消费当前 visual slot 的 asset geometry snapshot。
- pending / failed 时采用保守 fallback bounds。
- diagnostics 能区分 viewport 算法 fit、post-transform DOM fit 和真实裁切层 fit。

验收：

- diagnostics JSON 增加：
  - clip container rect
  - subject frame rect
  - image rect
  - visual rect
  - post-transform visual rect
  - final clip overflow
  - composer in viewport
  - messages scrollability
- 不记录素材 URL、data URL、本机路径、聊天正文、provider payload 或凭据。
- 几何 pending / failed 不会比真实素材更乐观地宣布 full-stage fit。

实现记录：

- diagnostics trace 增加 `clipContainerRect`、`postTransformVisualRect`、`finalClipOverflow`、`isBelowMinScale`、`stageMode` 和 `chatCore`。
- `chatCore` 只记录 `composerInViewport` 与 `messagesScrollable` 这类低敏布尔事实，不记录聊天正文、附件内容、provider payload 或凭据。
- chat rail-stage debug trace 在开启 `debugStage=1` 时采集 composer / messages DOM rect 与 scroll 度量，用于区分 stage 裁切和聊天核心可达性。
- 当前真实素材 geometry 仍未从 visual slot asset snapshot 接入；rail-stage 继续使用 `DEFAULT_PET_VISUAL_GEOMETRY.bounds` fallback，并通过后续 asset geometry 边界扩展。

验证记录：

- 2026-06-12：`npx vitest run src/runtime/pet-stage-diagnostics.test.ts src/chat/pet-chat-companion-stage.test.ts` 通过。

### Wave 6：QA 矩阵与长期文档回填

状态：已完成。

目标：

- 完成浏览器 resize QA，并用前端 / Rust 合同测试确认 Tauri 聊天窗口尺寸配置一致；Tauri 真机 outer / inner 记录若无法自动执行，则明确保留为后续人工补充风险。
- 回填长期设计文档中的 resize / stage fit 规则。
- 更新 issue 状态，完成后归档或标记剩余风险。

验收矩阵：

| 场景 | 目标 |
| --- | --- |
| `1040 x 640` 默认窗口 | 完整舞台、消息区和 composer 均可用 |
| `760 x 560` 新最小窗口 | composer 可输入，桌宠不裁切 |
| `1020 x 520` 矮宽压力 | full 或 compact，不裁脚，不遮 composer |
| `1040 x 440` 浏览器风险区 | 不展示被裁完整舞台，应 compact / hidden |
| `wide -> rail drag wider -> shrink height` | scale / mode 重新计算，不只露头 |
| 附件 + 错误 notice + route menu | composer 仍可达，route menu 不越界到不可用 |

文档回填：

- `docs/design/chat-window-ui-design.md`：记录最小尺寸、stage 降级和 resize 合同。
- `docs/issue/closed/2026-06-12-chat-window-resize-cropping-and-stage-fit.md`：补实现结论和验证记录。
- `PetStageViewport` minScale policy、reserved insets、diagnostics 和 asset geometry fallback 边界已在 `docs/architecture/runtime/pet-runtime.done.md` 与 `docs/architecture/assets/pet-asset-geometry-boundary.done.md` 中保持当前事实。
- 本文已移入 `docs/development/done/`，`docs/development/README.md` 已更新。

实现 / 回填记录：

- 长期聊天设计文档已记录独立聊天窗口默认约 `1040 x 640`、最小约 `760 x 560`、最大约 `1080 x 780`，以及低于完整舞台可用高度时 rail-stage 应进入 compact / hidden，不能展示被裁切的完整桌宠。
- runtime 架构文档已把 `PetStageViewport` 记录为纯 viewport fit contract，并明确聊天窗口等外部 surface 只提交可用矩形、visual bounds 和 insets，不让 runtime 行为层理解 rail / sidebar / window CSS。
- asset geometry 架构文档已记录 `PetStageViewport` 消费 visual bounds / geometry status，当前聊天 rail-stage 先使用 `DEFAULT_PET_VISUAL_GEOMETRY.bounds` fallback，后续真实 visual slot asset geometry snapshot 只替换输入 bounds / status。
- issue 已移入 `docs/issue/closed/`，保留原始复现、调查、实现结论、QA 和剩余非阻塞风险。

浏览器 DOM QA 记录（2026-06-12，入口 `http://127.0.0.1:1421/?view=chat&chatLayout=rail-stage&debugStage=1`，DPR 1；`1420` 当时被已有主仓库 Vite 进程占用，因此本 worktree 使用 `1421` 临时端口；不提交截图）：

| 场景 | 结果 |
| --- | --- |
| `1040 x 640` 默认浏览器窗口 | composer 可见并在 viewport 内，messages 高约 `418.5px`，stage `fit / height`，mode `full`，scale `0.868`，image / subject bottom overflow `0px` |
| `760 x 560` 新最小浏览器窗口 | composer 可见并可输入，messages 高约 `338.5px`，stage `fit / height`，mode `full`，scale `0.707`，image / subject bottom overflow `0px` |
| `1020 x 520` 矮宽压力 | composer 可见并可输入，messages 高约 `298.5px`，stage `fit / height`，mode `full`，scale `0.627`，image / subject bottom overflow `0px` |
| `1040 x 440` 浏览器风险区 | composer 可见并可输入，messages 高约 `218.5px`，stage `fit / height`，mode `compact`，below min scale `true`，scale `0.466`，image / subject bottom overflow `0px`，不再展示被裁切的 full-stage |
| `1200 x 640 -> rail keyboard resize to 352px -> 1040 x 440` | rail 宽约 `352px` 后缩高，stage 重新计算为 `compact`，scale `0.466`，composer 仍可见，image / subject bottom overflow `0px` |
| `1040 x 440` composer 多行输入压力 | textarea 填入四行草稿后 composer 仍在 viewport 内，stage 保持 `compact`，image / subject bottom overflow `0px` |

补充说明：

- 当前本地默认状态没有可切换模型列表，因此 route menu 未渲染，浏览器 QA 未覆盖 route menu 打开态；`src/chat/pet-chat-app.test.ts` 已覆盖模型切换菜单的 DOM 行为，`npm test` 全量通过。
- Tauri 真机 `outerSize -> innerSize / visualViewport` 未在本轮自动执行：当前机器 `1420` 端口已有主仓库 Vite 进程占用，且仓库没有现成的 Tauri 尺寸诊断命令。本轮通过 Rust `ToolWindowKind::Chat` 合同测试和前端 `WebviewWindow` 创建参数测试确认 native / frontend 的 `760 x 560` 最小尺寸一致；后续如继续怀疑 macOS overlay titlebar 口径差异，可在真机临时打开 devtools 后按本路线的尺寸模板补记外框与 Web 内容区差异。

验证记录：

- 2026-06-12：`npm test` 通过，178 个测试文件、1653 个用例通过。
- 2026-06-12：`cargo test chat_window_config_matches_frontend_helper_contract --manifest-path src-tauri/Cargo.toml` 通过。
- 2026-06-12：`npm run build` 通过。

## 风险与注意事项

- 不要只根据用户截图物理像素判断 CSS viewport；必须记录 `innerHeight`、`visualViewport.height` 和 DOM rect。
- 不要只提高 `minHeight` 后宣称完成；仍需处理 rail-stage 在浏览器 debug / 小屏 fallback 下的 unfit 行为。
- 不要让 compact stage 变成第二控制面；它仍只是当前桌宠的聊天态 Presence。
- 不要让 stage 降级影响主桌宠 runtime 的动作语义、trigger binding 或 handoff 边界。
- 不要把 `docs/navigation/` 调研结论直接提升为长期事实；实现稳定后再回填 `docs/design/` 或 `docs/architecture/`。
