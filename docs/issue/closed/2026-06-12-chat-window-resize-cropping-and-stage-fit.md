# Chat Window Resize Cropping and Stage Fit Issue

> 状态：closed（已通过 `docs/development/done/2026-06-12-chat-window-resize-stage-fit-roadmap.md` 收口）
> 日期：2026-06-12
> 关联产品 / 设计 / 开发记录：`docs/product/AI桌宠聊天产品说明.md`、`docs/design/chat-window-ui-design.md`、`docs/development/done/2026-06-12-embedded-pet-stage-viewport-roadmap.md`、`docs/development/done/2026-06-12-chat-window-resize-stage-fit-roadmap.md`
> 触发场景：聊天窗口被调整到矮宽比例后，左侧 rail-stage 桌宠舞台被裁切，同时聊天主工作区 / composer 可用区域也出现裁剪或不可达风险

## 现象

用户在 2026-06-12 复现了两张接近宽矩形的聊天窗口截图：

- 图 1：`2042 x 1734`，左侧桌宠主体基本完整展示，聊天区和 composer 仍可用。
- 图 2：`2034 x 1358`，宽度接近但高度减少约 22%，左侧桌宠舞台底部被裁切；同时聊天窗口本身也出现被裁剪的现象，影响到聊天工作区 / 输入区的产品功能可达性。

这说明问题不只是 embedded pet stage 的观感瑕疵，而是聊天窗口整体 resize 策略在矮宽窗口下没有守住最小可用布局。桌宠舞台被裁切会影响陪伴感；聊天主工作区或 composer 被裁切则会直接影响发送消息、查看上下文和继续对话。

## 当前判断

上一轮 `Embedded Pet Stage Viewport and Diagnostics Roadmap` 已经把 rail-stage 接入 `PetStageViewport` contract，但这条路线更关注“桌宠视觉 rect 是否 fit 到 runtime”，没有完整覆盖“聊天窗口整体在被用户拉伸后的最小可用布局”。

当前问题应升级为聊天窗口 resize / layout strategy 问题，至少包含两层：

1. rail-stage 内嵌桌宠舞台在矮宽窗口下不得裁切可见主体、floor 或阴影。
2. 聊天工作区必须保留可用消息区和 composer；当高度不足时，应明确选择压缩、滚动、折叠或约束窗口最小尺寸，而不是静默裁掉关键功能区。

## 关闭结论（2026-06-12）

本问题已通过 `Chat Window Resize and Stage Fit Roadmap` 收口：

- 聊天窗口前端 helper 与 Rust native helper 的最小高度从旧 `500px` 提高到 `560px`，并由 `src/shell/pet-chat-window.test.ts` 与 `chat_window_config_matches_frontend_helper_contract` 覆盖一致性。
- `PetStageViewport` 支持 `minScalePolicy: "prefer-contain"`；聊天 rail-stage 在低于 full 舒适阈值时继续 contain 缩小并投影 `isBelowMinScale`，不再用 `minScale` 强行展示会裁切的 full-stage。
- 聊天 companion stage 投影 `data-chat-companion-stage-mode="full|compact|hidden"`，并保持它与 `data-chat-rail-stage-view`、`data-chat-sidebar-collapsed` 语义分离。
- rail-stage 的 post-fit `--pet-chat-rail-stage-nudge-y` 已归零，floor / shadow 所需底部安全空间纳入 viewport reserved insets，避免 viewport 算法认为 fit 后 CSS 再次下推主体。
- stage diagnostics 已补 `clipContainerRect`、`postTransformVisualRect`、`finalClipOverflow`、`isBelowMinScale`、`stageMode` 与低敏 `chatCore` 可达性字段，不记录素材 URL、本机路径、聊天正文、provider payload 或凭据。
- `docs/design/chat-window-ui-design.md` 已回填最小尺寸、stage 降级和 resize 合同；runtime / asset geometry 架构文档已保持 `PetStageViewport` 与 geometry fallback 的长期边界。

最终浏览器 DOM QA（2026-06-12，DPR 1，入口 `http://127.0.0.1:1421/?view=chat&chatLayout=rail-stage&debugStage=1`；`1420` 被已有主仓库 Vite 进程占用，本 worktree 使用 `1421` 临时端口；不提交截图）确认：

| Viewport / 路径 | composer | stage | scale | image / subject 底部溢出 |
| --- | --- | --- | ---: | ---: |
| `1040 x 640` | 可见，可输入 | `fit / full` | `0.868` | `0px` |
| `760 x 560` | 可见，可输入 | `fit / full` | `0.707` | `0px` |
| `1020 x 520` | 可见，可输入 | `fit / full` | `0.627` | `0px` |
| `1040 x 440` | 可见，可输入 | `fit / compact` | `0.466` | `0px` |
| `1200 x 640 -> rail resize 352px -> 1040 x 440` | 可见，可输入 | `fit / compact` | `0.466` | `0px` |
| `1040 x 440` composer 四行草稿 | 可见，可输入 | `fit / compact` | `0.466` | `0px` |

验证：

- `npm test`：通过，178 个测试文件、1653 个用例。
- `cargo test chat_window_config_matches_frontend_helper_contract --manifest-path src-tauri/Cargo.toml`：通过。
- `npm run build`：通过。

未执行项与剩余风险：

- 本轮没有自动执行 Tauri 真机 `outerSize -> innerSize / visualViewport` 记录；当前仓库没有现成 Tauri 尺寸诊断命令，且 `1420` 已被主仓库 Vite 进程占用。配置层一致性已由 Rust / 前端测试覆盖；如果后续仍出现 macOS overlay titlebar 口径差异，应按 roadmap 的尺寸模板补一条真机记录。
- 当前真实素材 geometry 仍未从 visual slot asset snapshot 接入聊天 rail-stage；现阶段使用保守 fallback bounds 并通过 diagnostics 标记 `visualGeometryStatus: "fallback"`。这不是本 issue 的阻塞项，后续可作为 asset geometry 增强继续推进。

## 调查记录（2026-06-12）

### Cherry Studio 对照

本轮通过 `127.0.0.1:7890` 代理重新克隆 Cherry Studio 当前源码到本机临时目录 `/tmp/cherry-studio-investigation`，调查 HEAD 为 `628d5aa`（2026-06-12，`Daily Auto I18N Sync: Jun 12, 2026 (#16001)`）。此前已有 `docs/navigation/2026-06-10-cherry-studio-chat-window-sizing-reference.md` 可复用，本轮重点复核窗口最小尺寸和矮窗口下的布局策略。

关键事实：

- Cherry Studio 主窗口常量仍为 `MIN_WINDOW_WIDTH = 960`、`SECOND_MIN_WINDOW_WIDTH = 520`、`MIN_WINDOW_HEIGHT = 600`，位置在 `src/shared/config/constant.ts`。
- main window registry 把主窗口 `width / height / minWidth / minHeight` 都设置为 `960 x 600`，位置在 `src/main/core/window/windowRegistry.ts`。
- `MainWindowService` 使用 `electron-window-state` 记住用户窗口尺寸，但 reset minimum size 时会恢复 `960 x 600`；renderer 也可以通过 IPC 动态调整最小尺寸。
- renderer 根布局使用 `body { min-height: 100vh; overflow: hidden; }`，home/chat 主容器使用 `flex: 1`、`min-height: 0`、`overflow: hidden`。
- 输入区 `InputbarCore` 使用 `rows={2}`、`autoSize={ minRows: 2, maxRows: 20 }`，textarea `line-height: 1.4`，bottom bar 固定 `40px` 且 `flex-shrink: 0`。

对 `z-pet` 的直接启发不是照抄 Cherry 的像素，而是：成熟桌面聊天主窗口通常不会允许主聊天 surface 低于 `600px` 高；输入区和工具条保留固定可达性，消息列表在剩余空间里滚动。

### z-pet 修复前实现事实

当前 `src/shell/pet-chat-window.ts` 已把聊天窗口默认 / 上限校准为：

- 默认：`1040 x 640`；
- 最小：`760 x 500`；
- 最大：`1080 x 780`；
- 目标比例：`1.625`；
- 小屏宽度按可用屏幕 `0.92` clamp。

当前 `src/styles/app-shell.css` 的聊天主工作区使用 `grid-template-rows: auto minmax(0, 1fr) auto`，消息区 `.pet-chat-messages` 是 `overflow: auto`，composer 是固定底部 grid row。也就是说，在浏览器有效 viewport 足够时，主聊天区本身具备“header / messages / composer”三段式保护。

左侧 rail-stage 的高度竞争来自：

- `.pet-chat-sidebar__actions` 顶部新建 / 搜索按钮区；
- `.pet-chat-rail-mode-header`；
- `.pet-chat-companion-stage`；
- `.pet-stage--embedded` 和 viewport 输出的 subject frame；
- `CHAT_COMPANION_STAGE_FIT.minScale = 0.62`；
- `DEFAULT_PET_VISUAL_GEOMETRY.bounds` fallback；
- CSS post-fit `translate: var(--pet-stage-offset-x, var(--pet-chat-rail-stage-nudge-x)) var(--pet-stage-offset-y, var(--pet-chat-rail-stage-nudge-y))`。

### 浏览器 DOM QA

入口：`http://127.0.0.1:1420/?view=chat&chatLayout=rail-stage&debugStage=1`；DPR：1；日期：2026-06-12。本轮只记录 DOM / overflow 指标，不提交截图。

| Viewport | composer | messages 高度 | stage fit | stage scale | image / subject 底部溢出 |
| --- | --- | ---: | --- | ---: | ---: |
| `1040 x 640` | 可见，`y=509-620` | `418.5px` | `fit / height` | `0.933` | `0px / 0px` |
| `760 x 500` | 可见，`y=369-480` | `278.5px` | `fit / height` | `0.630` | `0px / 0px` |
| `1017 x 679` | 可见，`y=548-659` | `457.5px` | `fit / height` | `1.017` | `0px / 0px` |
| `2034 x 1358` | 可见，`y=1227-1338` | `1136.5px` | `fit / width` | `1.202` | `0px / 0px` |
| `1020 x 520` | 可见，`y=389-500` | `298.5px` | `fit / height` | `0.674` | `0px / 0px` |
| `1040 x 440` | 可见，`y=309-420` | `218.5px` | `unfit` | `0.620` | `58.9px / 57.2px` |

这轮浏览器 QA 没有在当前 Tauri 最小合同附近的 `760 x 500` 或 `1020 x 520` 复现 composer 裁切；消息区也按预期在 header 和 composer 之间滚动。真正稳定复现的是当有效 CSS viewport 高度下降到约 `440px` 时，rail-stage 进入 `unfit`，但仍投影 `0.62` minScale，导致主体 / 图片底部被 stage clip container 裁切。

用户截图的像素尺寸如果是 macOS Retina 物理像素，`2034 x 1358` 可能约等于 CSS `1017 x 679`，该尺寸在浏览器里没有复现裁切；如果截图包含外层截图缩放、Tauri 内容区小于截图框、系统 titlebar / overlay / 截图裁边或窗口实际 CSS viewport 低于 `500px`，就仍可能落入上述 `unfit` 风险区。因此后续不能只用截图像素判断，应把 Tauri 内容区 `innerWidth / innerHeight` 和 DOM rect 一起记录。

### 本轮结论

1. 主聊天工作区当前 CSS 结构方向正确：composer 是底部 row，消息区独立滚动；在 `500px+` 有效高度下没有观察到 composer 不可达。
2. 左侧 rail-stage 的真正危险点是“有效高度不足时 minScale 继续投影”，不是 observer 没重新计算。
3. Cherry Studio 的 `600px` 最小高说明 `z-pet` 当前 `500px` 最小高偏激进；考虑 `z-pet` 额外承载桌宠舞台，后续应重新评估是否提高 Tauri 最小高，或在低于某个高度时自动进入 compact / collapsed stage。
4. 用户报告仍应视为有效产品问题，因为 Tauri 内容区、macOS overlay、DPR 和截图尺寸之间可能不一致；后续验收必须记录真实 `window.innerHeight`、`visualViewport.height`、窗口外框尺寸、composer rect 和 stage final clip rect。

## 已知线索

### 1. rail-stage fit 仍有裁切风险

当前 `src/chat/pet-chat-companion-stage.ts` 的 `resolvePetChatCompanionStageFit()` 默认使用 `DEFAULT_PET_VISUAL_GEOMETRY.bounds` 作为 fallback visual bounds，而不是当前素材真实几何。若 fallback bounds 比实际素材更乐观，viewport 算法会认为可见主体已经放下，实际底部仍可能被容器裁掉。

当前 `CHAT_COMPANION_STAGE_FIT.minScale = 0.62`。当容器高度不足时，算法会进入 unfit，但仍投影 fallback minScale。对聊天内嵌舞台而言，这可能造成“宁可裁切也不继续缩小”的结果。

`src/styles/app-shell.css` 中 rail-stage 还存在 `--pet-chat-rail-stage-nudge-y`，并在 `.pet-central-stage` 上额外 translate。这个位移发生在 viewport 计算之后，可能让本来刚好 fit 的主体继续下移，导致脚部被裁切。

### 2. 聊天窗口缺少整体 resize 策略

当前 `rail-stage` 的左侧区域由会话 actions、stage panel header、companion stage runtime 和主聊天 workspace 共同竞争高度。图 2 说明当窗口高度减少时，现有 CSS / Tauri window min size / grid rows 的组合没有把产品关键区保护住。

需要重新确认：

- Tauri 聊天窗口最小尺寸是否足以覆盖当前真实 DOM 的最小可用高度。
- 浏览器预览尺寸、Tauri 窗口尺寸和 macOS titlebar overlay 安全区是否一致。
- 左侧 rail-stage 在矮宽窗口下应该压缩桌宠、折叠舞台、还是切换到聊天记录优先。
- 主聊天区在高度不足时 composer 是否始终可见，消息区是否独立滚动。

### 3. 当前 QA 尺寸覆盖不足

上一轮 viewport roadmap 记录了 `1040x640`、`900x560`、`760x500` 和一次 `wide -> rail drag wider -> shrink` 路径，但用户截图展示的是更宽、更矮的窗口形态。下一轮需要加入矮宽比例矩阵，而不是只覆盖默认窗口附近的 resize。

## 下一轮调查方向

下一轮应先调查 Cherry Studio 或类似成熟桌面聊天客户端的窗口拉伸策略，再决定 z-pet 的产品行为。

建议调查问题：

- 默认窗口尺寸、最小窗口尺寸、最大建议尺寸分别如何设置。
- 窗口变矮时，header、message list、composer、sidebar 谁保留固定高度，谁进入滚动。
- 左侧 sidebar / conversation list 在矮窗口下是否允许压缩、滚动、折叠或改变布局。
- composer 是否永远 sticky / visible，还是允许整体页面滚动。
- 是否禁止用户把窗口拉到破坏核心功能的尺寸。
- 是否存在宽屏和矮屏的不同断点，而不是只按宽度做 responsive。

文档放置建议：

- 当前问题记录和下一轮任务先保留在本 issue 中。
- 如果下一轮只是为了修当前问题，调查结论可以直接补充到本 issue 的“调查记录”小节。
- 如果 Cherry Studio 学习会形成可复用的外部策略对照，应新建 `docs/navigation/` 调查文档作为证据层。
- 如果已经决定实施，应再新建 `docs/development/` roadmap，避免把 issue 直接变成实现计划。

## 建议处理方向

### 1. 先定义聊天窗口最小可用布局合同

在设计 / 实现层明确：

- composer 必须可见且可输入。
- 消息区必须在 header 与 composer 之间滚动，不得被窗口底部裁掉。
- rail-stage 可压缩桌宠舞台，但不得裁切可见主体；若空间不足，应进入 compact / collapsed stage，而不是继续展示被裁掉的桌宠。
- 矮宽窗口应有单独验收，不只依赖 `max-width: 720px` 这类窄窗口断点。

### 2. 调整 stage fit 为 contain 优先

聊天 rail-stage 中，当容器高度不足时，优先继续缩小或进入 compact 状态，而不是投影会裁切的 minScale。可考虑新增策略：

```ts
minScalePolicy: "prefer-contain" | "report-unfit"
```

rail-stage 使用 `prefer-contain`，动作编辑或主桌宠预览再按各自需求选择。

如果保持当前全局 `minScale` 语义，则 rail-stage 至少需要在 `data-pet-stage-fit-status="unfit"` 时隐藏 / 折叠舞台主体或切换 compact floor，而不是继续让被裁切的主体停留在用户可见区域。

### 3. 把 post-fit 位移纳入 viewport contract

取消 rail-stage 下独立的 CSS nudge，或把 nudge / floor / shadow 所需空间统一作为 `reservedInsets` 输入 viewport 算法。viewport 输出之后，CSS 不应再移动主体造成新的溢出。

### 4. 补真实几何和最终裁切诊断

从当前 visual slot 的 asset geometry snapshot 获取 bounds；pending / failed 时采用保守 bounds。diagnostics 需要新增最终裁切判定：

- clip container rect；
- subject frame rect；
- image rect；
- visual rect；
- post-transform visual rect；
- composer rect 是否在 viewport 内；
- message workspace 是否可滚动且未被遮挡。

### 5. 重新评估 Tauri 最小高度

基于本轮 Cherry Studio 对照和浏览器 QA，候选策略：

- 主窗口最小高从 `500` 小幅提高到 `520` 或 `560`，再用 Tauri 真机验证是否仍能覆盖 13/14 英寸 MacBook 的可用屏幕；
- 若保持 `500`，则把 `500px` 作为“完整 rail-stage 最小可用高度”，低于这个有效内容高度时 rail-stage 自动 compact / collapse；
- 不建议允许有效聊天内容区落到 `440px` 仍展示完整桌宠舞台，因为当前已经确定会进入 `unfit` 并裁切主体。

## 验收标准

- [x] 在类似图 2 的矮宽窗口中，composer 可见且可输入。
- [x] 消息区不会被窗口底部静默裁切；高度不足时消息区自己滚动。
- [x] rail-stage 桌宠主体、脚部、floor / shadow 不被裁切；空间不足时进入 compact / hidden 策略。
- [x] 浏览器 QA 覆盖默认尺寸、最小尺寸、矮宽尺寸和 `wide -> drag rail -> shrink height` 路径。
- [ ] Tauri 真机 QA 记录 `outerSize / innerSize / visualViewport / DOM rect`，确认 macOS titlebar overlay 与浏览器 viewport 口径差异。（本轮未自动执行，见关闭结论中的剩余风险。）
- [x] diagnostics 能区分 viewport 算法 fit、CSS post-transform 后 fit、真实裁切层 fit 和 composer 可达性。
- [x] Cherry Studio 调查结论已沉淀到本 issue 和 `docs/navigation/2026-06-12-cherry-studio-chat-resize-and-stage-fit-reference.md`，并通过 development roadmap 完成实施收口。

## 当前代码入口

- `src/shell/pet-chat-window.ts`：Tauri 聊天窗口默认尺寸与最小尺寸。
- `src/chat/pet-chat-layout.ts`：rail-stage / classic 聊天布局 DOM。
- `src/chat/pet-chat-app.ts`：rail-stage view state、sidebar resize、companion stage shell 渲染。
- `src/chat/pet-chat-companion-stage.ts`：embedded stage mount、fit、diagnostics。
- `src/runtime/pet-stage-viewport.ts`：PetStageViewport contain 算法。
- `src/runtime/pet-stage-diagnostics.ts`：stage fit trace 与 health snapshot。
- `src/styles/app-shell.css`：聊天 shell grid、rail-stage stage CSS 和 companion stage runtime 约束。
- `src/styles/chat.css`：聊天窗口消息区、composer、rail-stage header / panel 和 responsive 规则。
