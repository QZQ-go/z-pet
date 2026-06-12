# Embedded Pet Stage Viewport and Diagnostics Roadmap

> 类型：development task plan
> 创建日期：2026-06-12
> 状态：done
> 相关长期文档：`docs/design/chat-window-ui-design.md`、`docs/design/desktop-pet-ui-design.md`、`docs/design/ui-governance.md`、`docs/architecture/runtime/pet-runtime.done.md`、`docs/architecture/assets/pet-asset-geometry-boundary.done.md`
> 相关代码：`src/chat/pet-chat-companion-stage.ts`、`src/runtime/pet-stage.ts`、`src/runtime/pet-runtime-renderer.ts`、`src/styles/app-shell.css`、`src/styles/pet-stage.css`

## 背景

2026-06-12 在聊天窗口 `rail-stage` 布局中反复复现了一个桌宠舞台稳定性问题：

1. 用户把聊天窗口全屏或拉大。
2. 拖动聊天侧栏 resizer，把左侧桌宠舞台区域变宽。
3. 桌宠舞台内的桌宠随大 rail 放大。
4. 再把整个聊天窗口拖小。
5. 侧栏和窗口变小后，桌宠素材仍按旧的大尺寸显示，结果只露出头部或上半身。

已经尝试过局部修复：

- 监听 `window.resize` 后重新 clamp 侧栏宽度；
- 给 companion stage fit controller 增加更多 `ResizeObserver` 目标；
- 在 fit 计算中扣除 floor / nudge 空间；
- 用 CSS 给 rail-stage 的 subject frame 增加容器上限。

实际结果说明问题不是单一事件漏监听，而是当前 embedded pet stage 的尺寸事实来源不够收敛。聊天布局、侧栏宽度、CSS 变量、runtime subject frame、视觉边界和素材图片共同影响最终展示。外部窗口一旦经历全屏、侧栏拖拽和还原小窗等组合路径，舞台缺少一个独立、稳定、可诊断的 viewport contract。

## 核心判断

桌宠舞台应该是一个稳定组件，而不是聊天窗口 CSS 的副作用。

长期方向：

- 外部布局只提供一个可用矩形和少量模式参数。
- 舞台组件自己决定缩放、对齐、裁切安全区、地面和阴影。
- runtime 只负责视觉语义：当前显示哪个 visual slot、是否翻牌、播放哪个动作。
- 聊天布局、动作编辑、图库预览等 surface 不直接写 `--pet-scale`、`--pet-subject-frame-width` 或舞台内部定位变量。
- 所有嵌入场景共享同一套 viewport fit 和 diagnostics，而不是每个 surface 各自用 CSS / observer 拼一套。

## 临时改动处理

本路线创建时，上一轮无效或不足以解决根因的小修已撤回：

- 撤回聊天 app 中基于 `window.resize` / shell `ResizeObserver` 的侧栏宽度重算补丁；
- 撤回 companion stage fit controller 中对多个外层容器的临时观察和 `reservedBottom` 计算；
- 撤回相关“证明已修复”的回归测试，避免测试锁定错误架构。

保留一条低风险 CSS 安全护栏：

- `rail-stage` 下 `.pet-central-stage` 与 `.pet-subject-frame` 不再使用 `max-width: none` / `max-height: none`，改为 `max-width: 100%` / `max-height: 100%`。

这条保留的意义不是宣称已修复问题，而是阻止旧尺寸变量完全无上限撑破当前舞台容器。真正的稳定性仍由本路线后续的 Stage Viewport contract 解决。

## 目标

- 定义 `PetStageViewport` / `EmbeddedPetStageViewport` 的长期 contract。
- 把“桌宠如何稳定放进一个给定矩形”从聊天窗口里抽离成共享能力。
- 明确 viewport fit 消费的视觉边界来自 asset geometry snapshot，而不是聊天组件里的硬编码素材比例。
- 建立 stage layout diagnostics，能在用户截图以外拿到结构化尺寸事实。
- 用测试覆盖“窗口放大 -> 侧栏拖宽 -> 窗口缩小”这类组合路径。
- 在真实聊天窗口 `rail-stage` 中落地新 viewport，并保持动作、翻牌和 hit-test 边界不退化。
- 稳定后回填长期 design / architecture 文档。

## 非目标

- 不在本路线重做聊天消息、会话历史、AI Gateway 或 provider 设置。
- 不改变桌宠动作调度、duration、trigger binding 或 action group 语义。
- 不把聊天窗口改回外置主桌宠 handoff 路线。
- 不把桌宠舞台做成动作编辑器、素材设置面板或控制台入口。
- 不提交本地视觉 QA 截图。

## Stage Viewport Contract 草案

### 输入

候选类型：

```ts
interface PetStageViewportInput {
  viewportWidth: number;
  viewportHeight: number;
  subjectBaseWidth: number;
  subjectBaseHeight: number;
  visualBounds: {
    leftRatio: number;
    topRatio: number;
    rightRatio: number;
    bottomRatio: number;
  };
  visualGeometryStatus?: "ready" | "fallback" | "pending" | "failed";
  minScale: number;
  maxScale: number;
  fitMode: "contain";
  anchor: "bottom-center" | "center";
  reservedInsets?: {
    top?: number;
    right?: number;
    bottom?: number;
    left?: number;
  };
}
```

输入约束：

- `subjectBaseWidth` / `subjectBaseHeight` 默认应来自 `PET_STAGE_BASE_WIDTH_PX` / `PET_STAGE_BASE_HEIGHT_PX`，但 contract 不应把常量藏在算法内部，方便后续其它舞台或 preview 明确传入。
- `visualBounds` 是相对 subject frame 的比例边界，长期来源应是 `PetAssetGeometrySnapshot.geometry` 里的透明视觉边界；在 geometry pending / failed 时可以使用 full-frame fallback 或上一帧 ready geometry，但不能在聊天组件中继续硬编码某个素材的视觉比例。
- `visualGeometryStatus` 用来诊断当前 fit 是基于精确几何、fallback 几何、pending 保底还是失败保底；它不直接决定 UI 隐藏。

### 输出

候选类型：

```ts
interface PetStageViewportLayout {
  availableRect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  scale: number;
  subjectFrameWidth: number;
  subjectFrameHeight: number;
  offsetX: number;
  offsetY: number;
  visualRect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  fits: boolean;
  overflow: {
    x: boolean;
    y: boolean;
  };
  isConstrainedBy:
    | "width"
    | "height"
    | "min-scale"
    | "max-scale"
    | "unfit";
  unfitReason?: "invalid-viewport" | "invalid-visual-bounds" | "viewport-too-small";
}
```

### 规则

- `fitMode: "contain"` 必须在可 fit 时保证 visual rect 不超出 viewport 的可用区域。
- 外部窗口变小，viewport 输出必须同步变小；外部窗口变大，可以平滑放大但不能超过 `maxScale`。
- `minScale` 不能强行导致 visual rect 溢出；如果最小尺度也放不下，应输出 `fits: false`、`isConstrainedBy: "unfit"`、`overflow` 和 `unfitReason`，而不是静默裁切。
- floor / shadow / nudge 属于 stage 内部附属物，应通过 `reservedInsets` 或 stage 内部布局处理，不由聊天 CSS 单独推导。
- CSS 变量只是输出投影，不是事实来源。
- `availableRect` 必须反映扣除 `reservedInsets` 后的可用矩形，diagnostics 与 DOM health snapshot 均以它作为 overflow 判定基准。
- viewport 算法只处理几何 fit，不读取 DOM、不查询 computed style、不直接决定 runtime visual slot。

## Diagnostics Contract 草案

### Stage Fit Trace

每次 viewport 重新计算时记录一条结构化 trace。默认关闭，仅在 debug flag 或本地诊断复制时启用。

候选字段：

```ts
interface PetStageFitTraceEntry {
  timestamp: number;
  surface: "chat-rail-stage" | "action-preview" | "gallery-preview" | "main-pet";
  reason:
    | "mount"
    | "resize-observer"
    | "sidebar-drag"
    | "window-resize"
    | "visibility-change"
    | "manual-debug";
  viewportRect: RectLike;
  runtimeRect?: RectLike;
  subjectFrameRect?: RectLike;
  imageRect?: RectLike;
  visualRect?: RectLike;
  visualGeometryStatus?: PetStageViewportInput["visualGeometryStatus"];
  previousScale?: number;
  nextScale: number;
  fits: boolean;
  constrainedBy: PetStageViewportLayout["isConstrainedBy"];
  unfitReason?: PetStageViewportLayout["unfitReason"];
  overflow: {
    subjectFrame: boolean;
    image: boolean;
    visual: boolean;
  };
}
```

### Layout Health Snapshot

提供纯函数或小型 collector，测试和运行时共用：

```ts
interface PetStageLayoutHealthSnapshot {
  shellRect?: RectLike;
  containerRect: RectLike;
  runtimeRect: RectLike;
  subjectFrameRect: RectLike;
  imageRect?: RectLike;
  visualRect?: RectLike;
  scale: number;
  cssVariables: {
    "--pet-scale"?: string;
    "--pet-subject-frame-width"?: string;
    "--pet-subject-frame-height"?: string;
    "--pet-chat-companion-fit-width"?: string;
    "--pet-chat-companion-fit-height"?: string;
    "--pet-chat-companion-fit-scale"?: string;
  };
  overflow: {
    documentX: boolean;
    runtimeX: boolean;
    runtimeY: boolean;
    visualX: boolean;
    visualY: boolean;
  };
}
```

### Ring Buffer 与复制入口

- 本地保留最近 100 条 stage fit trace。
- 默认不输出到生产 console。
- debug flag 候选：`?debugStage=1` 或 `localStorage["z-pet.debugStage"] = "1"`。
- Debug overlay 只显示短状态：`scale`、viewport 宽高、overflow 状态、最近 reason。
- 提供复制 diagnostics JSON 的内部入口，优先放在开发/debug 模式，不进入普通用户主层。
- diagnostics 只能采集白名单 CSS 变量和结构化 rect 数值；禁止直接 dump computed style、DOM outerHTML、图片 data URL、asset URL、本机绝对路径、provider payload、聊天正文或凭据。

## 推荐代码落点

- `src/runtime/pet-stage-viewport.ts`：纯 fit 算法和类型。
- `src/runtime/pet-stage-viewport.test.ts`：算法测试。
- `src/runtime/pet-stage-diagnostics.ts`：health snapshot、trace entry、ring buffer。
- `src/chat/pet-chat-companion-stage.ts`：消费 viewport contract，不再自行散落 fit 算法。
- `src/styles/pet-stage.css`：保留通用 stage 结构和 CSS 变量投影。
- `src/styles/app-shell.css` / `src/styles/chat.css`：只提供外部容器，不定义桌宠内部缩放事实。
- 后续如果动作编辑 / 图库预览接入，应复用同一 viewport helper。

## 波次计划

### Wave 0：诊断基线与失败路径记录

状态：已完成。

目标：

- 在不继续声称修复的前提下，记录当前失败路径的尺寸事实。
- 明确现有聊天 rail stage 中哪些 CSS 变量、DOM rect 和 observer 事件参与尺寸计算。
- 明确当前 visual bounds 是硬编码比例、DOM 观测结果、还是 asset geometry / fallback geometry。
- 保留当前 CSS 安全护栏，但不扩大临时补丁。

验收：

- 用 debug-only 脚本或临时本地手段记录一次复现路径：
  `large window -> drag rail wider -> shrink window`。
- 记录至少这些字段：window size、history rail rect、runtime rect、subject frame rect、image rect、`--pet-scale`、`--pet-subject-frame-*`、overflow 状态。
- 记录 visual bounds 来源、geometry status 和白名单 CSS 变量；不得记录素材 URL、data URL、本机路径、聊天正文或 provider 数据。
- 不提交截图 baseline。

记录：

- 诊断基线通过 Wave 3 的 debug-only browser QA 采集，入口为 `?view=chat&chatLayout=rail-stage&debugStage=1`。
- 已记录 window / viewport size、stage host / runtime / subject frame / image / visual rect、`--pet-scale`、`--pet-subject-frame-*`、`--pet-stage-offset-*`、fit status、constrained by、geometry status 和 overflow 状态。
- 当前 visual bounds 来源为 `DEFAULT_PET_VISUAL_GEOMETRY.bounds` fallback；geometry status 在聊天 rail-stage 诊断中标记为 `fallback`，后续如接入 asset geometry ready snapshot 应继续沿用同一 viewport contract。
- 未提交截图 baseline，未记录素材 URL、data URL、本机路径、聊天正文或 provider 数据。

### Wave 1：抽出纯 Stage Viewport 算法

状态：已完成。

目标：

- 新增 `pet-stage-viewport.ts`，把 fit 计算从聊天组件中抽离。
- 明确 visual bounds 来源、reserved insets、anchor、min / max scale、fits / overflow 和 constrained / unfit reason。
- 用纯单元测试覆盖宽度限制、高度限制、极窄容器、极矮容器、窗口缩小、max scale、min scale 放不下和 invalid viewport / bounds。

验收：

- `npx vitest run src/runtime/pet-stage-viewport.test.ts`（2026-06-12 通过）
- 测试包含“先大 viewport 后小 viewport，输出 scale 必须变小”的确定性用例。
- 测试包含“minScale 也放不下时不静默裁切，而是输出 `fits: false` 和 `unfitReason`”的确定性用例。
- 测试使用传入的 visual bounds 计算 visual rect，不依赖聊天组件当前的硬编码视觉比例。
- 不改聊天 UI 行为，除非只是接入类型或无行为 helper。

### Wave 2：Diagnostics 底座

状态：已完成。

目标：

- 新增 stage fit trace 和 health snapshot。
- 支持 ring buffer。
- 支持 debug flag 下收集，不默认打 console。
- 提供测试复用的 overflow 判定。

验收：

- `npx vitest run src/runtime/pet-stage-diagnostics.test.ts`（2026-06-12 通过）
- health snapshot 能判定 subject / image / visual 是否溢出 runtime。
- trace entry 不包含 API key、本机敏感路径、asset URL / data URL、provider payload 或聊天正文。
- diagnostics collector 只输出白名单 CSS 变量；测试覆盖非白名单变量不会被复制。

### Wave 3：聊天 rail-stage 接入 Viewport Contract

状态：已完成。

目标：

- `src/chat/pet-chat-companion-stage.ts` 改为消费 `resolvePetStageViewportLayout`。
- 聊天 CSS 只负责提供外部容器和背景；舞台内部 scale / frame / offset 由 viewport output 投影。
- 外部窗口 resize、侧栏 resize、rail history/stage 切换都统一触发 viewport 重新计算。
- Debug flag 下能复制最近 stage diagnostics。

验收：

- 聚焦测试覆盖：
  - mount 后 fit；
  - 侧栏拖宽后 fit；
  - 拖宽后窗口缩小，scale 变小且 visual rect 不溢出；
  - stage hidden / history visible 时不把 scale 写成 0；
  - 重新显示 stage 后按当前容器重新 fit；
  - viewport output 投影到 DOM 后，subject frame rect、visible face/image rect、visual rect 和 diagnostics trace 使用同一份 layout 事实；
  - 当前可见素材的 hit-test / visual frame 几何继续和 subject frame 对齐，不回退成整张旧尺寸矩形。当前通过既有 runtime / visual geometry 测试与浏览器 QA 共同覆盖，未在本路线新增完整端到端命中测试。
- 浏览器 QA：
  - `1040x640`
  - `900x560`
  - `760x500`
  - 以及复现路径 `wide -> rail drag wider -> shrink`
- 记录 URL、viewport、DPR、DOM / overflow 度量和人工观察，不提交截图。
- `npm run build`（2026-06-12 通过）

浏览器 QA 记录（2026-06-12）：

- URL：`http://127.0.0.1:1420/?view=chat&chatLayout=rail-stage&debugStage=1`；DPR：1。
- `1040x640`：stage ready，fit status `fit`，constrained by `height`，`--pet-scale=0.933`；`documentX=false`，`runtimeInHost=false`，`visualInRuntime=false`；subject frame 因透明边界安全区可超出 runtime，但 visual rect 未溢出。
- `900x560`：stage ready，fit status `fit`，constrained by `height`，`--pet-scale=0.760`；`documentX=false`，`runtimeInHost=false`，`visualInRuntime=false`。
- `760x500`：stage ready，fit status `fit`，constrained by `height`，`--pet-scale=0.630`；`documentX=false`，`runtimeInHost=false`，`subjectInRuntime=false`，`visualInRuntime=false`。
- 复现路径：`1280x760` 宽窗口下拖动 sidebar resizer 后，stage host 宽度约 `420px`，`--pet-scale=1.192`，`visualInRuntime=false`；随后缩小到 `760x500`，`--pet-scale=0.630`，`documentX=false`，`runtimeInHost=false`，`subjectInRuntime=false`，`visualInRuntime=false`。人工观察：桌宠主体、floor 与聊天 composer 未互相遮挡，没有只露头或上半身的裁切现象。

### Wave 4：共享接入与长期文档回填

状态：已完成。

目标：

- 评估动作编辑 preview、图库 preview 或其它 embedded stage 是否应复用同一 viewport contract。
- 更新长期设计 / 架构文档。
- 把本 roadmap 移入 `docs/development/done/`。

验收：

- `docs/design/chat-window-ui-design.md` 明确聊天 stage 只消费稳定 viewport contract。
- 如抽象进入长期架构，新增或更新 `docs/architecture/runtime/**` / `docs/architecture/assets/**` 对应文档。
- `docs/development/README.md` Active / Done 状态同步。
- `npm run build`（2026-06-12 通过）

记录：

- 当前完成接入范围限定为聊天 `rail-stage` embedded stage；动作编辑 preview、图库 preview 仍保留现状，后续若出现相同 viewport 稳定性问题，应复用 `src/runtime/pet-stage-viewport.ts` 和 `src/runtime/pet-stage-diagnostics.ts`，不在本波次扩大 UI 行为面。
- 已回填 `docs/design/chat-window-ui-design.md`、`docs/architecture/runtime/pet-runtime.done.md`、`docs/architecture/assets/pet-asset-geometry-boundary.done.md`。
- 本 roadmap 已移入 `docs/development/done/`，并同步 `docs/development/README.md`。

## 风险与注意事项

- 不要把 debug overlay 做成普通用户功能。
- 不要把 diagnostics 变成全局高频 console log。
- 不要把聊天窗口的侧栏宽度策略误认为桌宠舞台的内部缩放策略。
- 不要绕过 `pet-runtime-renderer` 的翻牌和视觉语义 contract。
- hit-test、visual frame 和可见素材必须继续对齐；如果 viewport 改变 frame，后续命中几何也必须消费同一份结果。
