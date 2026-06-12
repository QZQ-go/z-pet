# Chat Window Resize Cropping and Stage Fit Issue

> 状态：active（待下一轮调查；已确认影响产品功能）
> 日期：2026-06-12
> 关联产品 / 设计 / 开发记录：`docs/product/AI桌宠聊天产品说明.md`、`docs/design/chat-window-ui-design.md`、`docs/development/done/2026-06-12-embedded-pet-stage-viewport-roadmap.md`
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

## 验收标准

- [ ] 在类似图 2 的矮宽窗口中，composer 可见且可输入。
- [ ] 消息区不会被窗口底部静默裁切；高度不足时消息区自己滚动。
- [ ] rail-stage 桌宠主体、脚部、floor / shadow 不被裁切；空间不足时进入压缩或折叠策略。
- [ ] 浏览器 QA 覆盖默认尺寸、最小尺寸、矮宽尺寸和 `wide -> drag rail -> shrink height` 路径。
- [ ] diagnostics 能区分 viewport 算法 fit、CSS post-transform 后 fit、真实裁切层 fit 和 composer 可达性。
- [ ] 如调查 Cherry Studio，结论沉淀到本 issue 或 `docs/navigation/`，再决定是否创建 development roadmap。

## 当前代码入口

- `src/shell/pet-chat-window.ts`：Tauri 聊天窗口默认尺寸与最小尺寸。
- `src/chat/pet-chat-layout.ts`：rail-stage / classic 聊天布局 DOM。
- `src/chat/pet-chat-app.ts`：rail-stage view state、sidebar resize、companion stage shell 渲染。
- `src/chat/pet-chat-companion-stage.ts`：embedded stage mount、fit、diagnostics。
- `src/runtime/pet-stage-viewport.ts`：PetStageViewport contain 算法。
- `src/runtime/pet-stage-diagnostics.ts`：stage fit trace 与 health snapshot。
- `src/styles/app-shell.css`：聊天 shell grid、rail-stage stage CSS 和 companion stage runtime 约束。
- `src/styles/chat.css`：聊天窗口消息区、composer、rail-stage header / panel 和 responsive 规则。
