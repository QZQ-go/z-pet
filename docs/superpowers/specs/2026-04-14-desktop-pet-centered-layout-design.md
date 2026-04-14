# Desktop Pet Centered Layout Design

## 1. Goal

为 `z-pet` 建立一套新的长期布局规范：透明窗口不再围绕“桌宠贴底”构建，而是围绕“**中央舞台 + 外围安全区**”构建。

这一版的目标是把桌宠主视觉稳定放在透明窗口中部，并为缩放编辑条、视觉框、上下文菜单以及未来悬浮控件预留充足空间，使后续交互能力都建立在统一坐标契约之上，而不是继续叠加底边特例。

## 2. Scope

### In Scope

- 定义透明窗口内部的新布局契约
- 定义桌宠主体、视觉框、安全区、控件区之间的关系
- 定义窗口尺寸、主体目标尺寸与最小安全边距的规则
- 定义拖拽、命中检测、缩放编辑在新布局下应依赖的坐标基准
- 定义本次重构对现有模块边界和测试的影响

### Out of Scope

- 新增功能型菜单项
- 重做桌宠素材或动画资源
- 多桌宠、多窗口管理
- 独立布局编辑器或通用画布系统
- 改变 `petScale` 的持久化语义

## 3. Final Decision

这一版采用以下规范作为长期基线：

1. 透明窗口内部采用 **中央舞台 + 四边安全区** 的双层布局。
2. 默认安全区为 **四边统一 72px**。
3. 桌宠主体始终位于安全区的几何中心。
4. 桌宠主体的目标视觉占比约为透明窗口宽高的 **2/3**，但必须受安全区约束。
5. 缩放编辑条、视觉框、上下文菜单及未来控件不再依赖“底边贴附”规则，而统一依赖 **主体视觉框 + 安全区** 进行布局。

## 4. Current State

当前项目的相关实现仍然基于“桌宠贴底”假设：

- `src/styles.css` 中 `.pet-shell`、`.pet-stage`、`.pet-card__face` 以底部对齐为默认布局
- `.pet-image` 使用 `object-position: center bottom`
- `src/pet-geometry.ts` 的图片包含矩形按容器底边对齐计算
- `src/pet-hit-test.ts` 的交互映射同样按底边对齐推导
- `src/pet-app.ts` 的窗口缩放同步默认保持 `bottom-center` 锚点
- `src/styles.css` 中缩放操作条和视觉框相对桌宠底边定位

这意味着本次不是单纯的样式调整，而是一次 **布局契约重构**。

## 5. Design Principles

1. **安全区优先于视觉偶然性**。任何主体布局都不能挤占控件的最低生存空间。
2. **坐标系统一**。拖拽、命中检测、缩放编辑、视觉框和菜单必须共享同一套主体视觉框坐标基准。
3. **窗口表达舞台，不表达姿态**。透明窗口负责提供稳定空间，而不是把“贴底”这种视觉选择编码进窗口模型。
4. **控件与主体解耦**。控件停靠逻辑应锚定主体视觉框和安全区，而不是图像底边的历史实现。
5. **长期可扩展**。本次规范必须允许未来继续增加悬浮条、编辑提示和更多桌宠控制能力，而不反向破坏布局。

## 6. Layout Model

### 6.1 Window Zones

透明窗口内部划分为两类区域：

- **Safe Area**：四边预留的绝对安全边距，默认每边 `72px`
- **Central Stage**：扣除安全区后的中心区域，用于放置桌宠主体

可以抽象为：

```ts
interface PetWindowLayoutContract {
  safeInsetTop: 72;
  safeInsetRight: 72;
  safeInsetBottom: 72;
  safeInsetLeft: 72;
}
```

### 6.2 Subject Frame

桌宠主体不再等同于整个舞台 DOM，而是定义一个独立的 **subject frame（主体视觉框）**。

主体视觉框满足以下规则：

- 始终位于 Central Stage 几何中心
- 目标尺寸约为窗口宽高的 `2/3`
- 最终尺寸不得侵入 Safe Area
- 缩放时应保持中心稳定，而不是维持底边稳定

这意味着“桌宠可见主体”的定位规则，将从过去的 bottom-aligned 迁移为 center-aligned。

### 6.3 Control Region

所有临时或持续存在的交互控件都应被视为 **control region** 的消费者。control region 不单独定义为固定 DOM 节点，而是语义上指：

- Subject Frame 周围的安全缓冲空间
- Safe Area 内允许停靠控件的区域

第一版至少覆盖：

- 缩放视觉框
- 缩放编辑条（保存 / 取消 / 比例信息）
- 右键菜单

未来新增的编辑控件也必须落在这一约束内。

## 7. Interaction Contract

### 7.1 Dragging

窗口拖拽能力继续保留，但拖拽的判定不应依赖桌宠底边位置。

新规范要求：

- 拖拽热区基于主体及其允许交互的舞台区域定义
- 当主体在窗口中心时，拖拽行为仍应稳定成立
- 不能因为主体上下留白增多，就让大量无意义留白自动成为不合理拖拽热区

实现阶段可继续保留现有阈值式 `startDragging()` 方案，但需要按新的主体框重新校准可拖拽区域。

### 7.2 Hit Testing

命中检测必须从“底边对齐的图片映射”切换为“主体视觉框内的图片映射”。

新规范要求：

- 图片包含矩形的定位基于 Subject Frame，而非 card 底边
- `resolveContainedImageRect()` 与 `pet-hit-test` 的坐标推导保持一致
- 控件与主体之间的留白区域不应被误判为宠物实体可点击区域

### 7.3 Resize Editing

缩放编辑态不再默认围绕桌宠底边展开，而应围绕 Subject Frame 展开。

新规范要求：

- 视觉框包裹 Subject Frame，而不是贴住过去的底边图片区域
- 编辑条停靠在 Subject Frame 外缘与 Safe Area 之间的可用空间内
- 缩放时主体中心保持稳定
- 若窗口尺寸需要跟随缩放变化，窗口同步策略也应以主体中心为主要视觉参考，而不是只保 bottom-center

## 8. Sizing Strategy

### 8.1 Persistent Value

`petScale` 继续作为唯一持久化尺寸值，不引入独立的 width / height 持久化。

### 8.2 Window and Subject Relationship

窗口尺寸与主体尺寸的关系改为：

```ts
windowSize = subjectFrameSize + safeInsets + requiredControlAllowance
```

其中：

- `subjectFrameSize` 由基准尺寸和 `petScale` 推导
- `safeInsets` 由布局契约固定提供
- `requiredControlAllowance` 是对编辑态控件最小生存空间的显式约束，而不是偶然从底部 margin 挤出来的空间

### 8.3 Scale Behavior

缩放时仍保持等比，不改变 `petScale` 的语义；但视觉稳定点从“底边稳定”迁移为“主体中心稳定”。

## 9. Module Impact

预计主要影响以下模块：

- `src/styles.css`
  - 从底部对齐迁移到中心舞台 + 安全区布局
  - 为 Subject Frame、Safe Area、控件停靠建立新的样式变量和定位规则
- `src/pet-stage.ts`
  - 渲染结构需显式区分 shell、central stage、subject frame、control overlays
- `src/pet-app.ts`
  - 窗口布局计算需从“贴底舞台”模型迁移到“主体中心 + 安全区”模型
  - 编辑态布局同步需改为以 Subject Frame 为驱动
- `src/pet-window.ts`
  - 窗口尺寸同步锚点需要重新评估，新增或替换以中心稳定为导向的策略
- `src/pet-geometry.ts`
  - 图片包含矩形从底边对齐迁移到主体框对齐
- `src/pet-hit-test.ts`
  - 交互命中区域需与新的 Subject Frame 几何保持一致
- `src/pet-control-surface.ts`
  - 编辑条、视觉框、拖拽与缩放交互区域需基于新布局模型重建

## 10. Data Flow

布局相关数据流应统一为：

1. `petScale` 决定 Subject Frame 的基准尺寸
2. 布局契约提供 Safe Area 和 control allowance
3. 布局计算层产出：
   - Subject Frame rect
   - Control anchor points
   - Window target size
4. 渲染层根据这些结果绘制桌宠、视觉框和控件
5. 命中检测与拖拽逻辑复用同一份 Subject Frame 几何数据

禁止继续由各模块各自推导“桌宠位置”。

## 11. Error Handling

- 当窗口尺寸不足以同时满足主体最小尺寸与安全区时，应优先保证布局不重叠，并回退到安全缩放范围
- 当 `petScale` 导致主体侵入安全区时，应进行 clamp，而不是允许控件与主体互相覆盖
- 当编辑控件无法在当前安全区内完整展示时，应优先触发重排，而不是直接溢出到窗口外
- 当几何数据加载失败时，应回退到默认主体框比例，但仍遵守中心布局契约

## 12. Testing and Verification

实现完成后至少验证以下内容：

1. 桌宠在默认态位于透明窗口视觉中心，而不是底部
2. 四边安全区在默认态和编辑态都被保留
3. 缩放视觉框始终包裹主体视觉框，并与主体对齐
4. 编辑条不会因主体居中而与主体重叠或溢出窗口
5. 右键菜单在新布局下仍能完整显示
6. 拖拽桌宠时窗口拖动行为稳定，不因上下留白而异常
7. 命中检测与真实可见桌宠区域一致，不会把留白误判为宠物实体
8. 缩放时主体中心视觉稳定，不再默认维持底边稳定
9. `npm test` 通过
10. `npm run build` 通过

## 13. Risks

### 13.1 Legacy Bottom-Aligned Assumptions

当前多个模块默认“图像贴底”。如果只改 CSS 而不改几何与 hit-test，最终会出现控件位置正确但命中区域错位的问题。

### 13.2 Window Anchor Regression

现有窗口缩放策略默认保 `bottom-center`。若不调整锚点策略，主体居中后缩放过程会产生明显的视觉漂移。

### 13.3 Overlay Crowding

即使有安全区，若编辑态控件仍沿用旧的底部停靠策略，也会在主体居中后产生视觉拥挤或遮挡。

## 14. Final Decision Summary

这一版正式采用以下布局规范：

- 透明窗口内部采用 **中央舞台 + 四边统一 72px 安全区**
- 桌宠主体始终居中于安全区
- 主体视觉目标尺寸约为窗口宽高的 **2/3**
- 所有交互控件锚定 **主体视觉框 + 安全区**
- 后续布局、命中、拖拽、缩放一律围绕 Subject Frame 坐标系演进
