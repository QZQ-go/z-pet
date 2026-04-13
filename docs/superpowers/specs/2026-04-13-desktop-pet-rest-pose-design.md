# Desktop Pet Rest Pose Design

## 1. Goal

为 `z-pet` 增加一段更自然的静息动作节奏：桌宠在普通静息态停留约 10 秒后，随机切换到一种休息姿态约 2 秒，然后自动回到普通静息态。

这一版的目标不是引入完整动画状态机，也不是做连续帧动画，而是在当前“静息态 / 工作态”图片切换机制之上，补齐一个可扩展的短暂休息姿态能力。

## 2. Scope

### In Scope

- 接入两张新的休息姿态图片
- 仅在普通静息态下触发自动休息姿态
- 静息约 10 秒后随机进入一种休息姿态
- 休息姿态约 2 秒后自动回到普通静息态
- 静息等待时间与休息持续时间允许小幅随机波动
- 用户交互会打断静息等待与休息姿态
- 命中测试与当前展示姿态保持一致

### Out of Scope

- 工作态自动进入休息姿态
- 连续帧动画系统
- 多段动作编排器
- 基于配置面板的动作时长自定义
- 音效、特效或额外 UI 提示

## 3. Current State

当前项目与本需求直接相关的现状如下：

- `src/main.ts` 当前只加载 `pet-idle.png` 和 `pet-working.png`
- `src/pet-state.ts` 当前只定义 `idle | working` 两种模式
- `src/pet-runtime.ts` 当前只有点击桌宠时通过 `togglePetMode()` 在两种模式之间切换
- 项目里还没有自动动作调度、随机动作选择或 idle timeout 逻辑
- `src/pet-stage.ts` 当前按 `state.mode` 在前后两面之间显示两张图
- `src/pet-hit-test.ts` 当前也只为 `idle` / `working` 两种姿态建立 alpha hit-test raster

这意味着本需求需要同时扩展 **状态模型、素材接线、渲染策略、命中测试、运行时计时逻辑** 五条链路。

## 4. Design Principles

1. **休息姿态是静息态的短暂分支，不是长期主模式。** 它只从 `idle` 进入，并总是回到 `idle`。
2. **保留现有主交互语义。** 用户点击仍然是切换工作 / 非工作状态，不让休息逻辑改写已有点击心智。
3. **计时逻辑集中在 runtime。** 渲染层只负责“当前 mode 显示哪张图”，不承担动作调度职责。
4. **当前展示与命中测试必须一致。** 桌宠展示哪张图，hit-test 就应使用对应姿态素材。
5. **优先做最小可扩展方案。** 先支持两个休息姿态，为后续加入更多 idle 动作保留结构空间。

## 5. Behavior Design

### 5.1 State Model

建议将当前 `PetMode` 从：

```ts
type PetMode = 'idle' | 'working';
```

扩展为：

```ts
type PetMode = 'idle' | 'working' | 'rest-phone' | 'rest-tiptoe';
```

其中：

- `idle`：普通静息态
- `working`：工作态
- `rest-phone`：休息态 - 玩手机
- `rest-tiptoe`：休息态 - 踮脚

另外增加一个辅助判断，例如：

```ts
function isRestMode(mode: PetMode): boolean
```

用于 runtime 与渲染层判断“当前是否处于休息姿态”。

### 5.2 Timing Rules

只有在桌宠处于 `idle` 时，runtime 才会安排“进入休息姿态”的等待计时。

建议第一版使用如下节奏：

- 静息等待基准：`10s`
- 静息等待抖动：`±1.5s`
- 休息持续基准：`2s`
- 休息持续抖动：`±0.4s`

因此每轮节奏是：

1. 进入 `idle`
2. 启动一个带随机波动的 timeout
3. timeout 到达后，在 `rest-phone` / `rest-tiptoe` 中随机选一个
4. 再启动一个带随机波动的 timeout
5. timeout 到达后自动回到 `idle`
6. 重新开始下一轮 idle 等待

这种处理比固定 10 秒 / 2 秒更自然，也能避免桌宠动作看起来过于机械。

### 5.3 Random Selection

当 idle timeout 到达时，runtime 从两个休息姿态中随机选择一个：

- `rest-phone`
- `rest-tiptoe`

第一版不需要加入权重。默认等概率即可，后续如果发现某个姿态需要降低出现频率，再在运行时调度层加权重映射。

## 6. Interruption Rules

### 6.1 What Resets Idle Waiting

以下事件都应被视为“用户已打断当前静息节奏”，需要取消当前 idle 计时并重新安排：

- 用户点击桌宠
- 用户开始拖动窗口
- 用户打开右键菜单
- 用户进入尺寸编辑态

如果这些事件发生时桌宠已经处于休息姿态，则不等待休息自然结束，而是立即退出休息态。

### 6.2 Exit Behavior on Interruption

当桌宠处于 `rest-phone` 或 `rest-tiptoe` 时，如果发生任一打断事件：

1. 立即清除休息结束 timeout
2. 将模式恢复为 `idle`
3. 再根据后续真实状态决定是否重新开始 idle 计时

例如：

- 如果是点击桌宠并切换到 `working`，则不再安排 idle timeout
- 如果只是用户打开菜单又关闭并仍停留在 `idle`，则关闭后重新开始 idle timeout

### 6.3 Working Mode Boundary

`working` 不参与自动休息，也不会累计“休息倒计时”。

只有当桌宠重新回到 `idle`，才开始一轮新的静息等待。这保证“工作态”语义稳定，不会出现工作到一半突然切休息图的违和感。

## 7. Rendering Strategy

当前 `src/pet-stage.ts` 通过前后两面切换 `idle` / `working` 两张图。为了支持更多姿态，建议将渲染方式调整为：

- 保留 `.pet-card` 作为桌宠点击区域
- 取消“前后两面翻牌是唯一渲染模型”的假设
- 改为根据 `state.mode` 直接选择当前要显示的单张素材

更直接地说，渲染层应从“两个面互斥显示”演进为“一个 mode 对应一张当前图片”。

这样做的好处是：

- 新增姿态时不需要继续堆叠更多 front/back 结构
- mode 和渲染映射关系更直接
- 后续加入更多 idle/rest/特殊动作时更容易扩展

## 8. Hit Test Strategy

`src/pet-hit-test.ts` 当前按 `idle` / `working` 加载 alpha raster。实现阶段需要同步扩展为按完整 `PetMode` 建立 raster 映射。

例如：

```ts
const rasterPromises: Record<PetMode, Promise<AlphaRaster | null>> = {
  idle: ...,
  working: ...,
  'rest-phone': ...,
  'rest-tiptoe': ...,
};
```

这样桌宠在休息姿态下的点击穿透区域才会与当前图片轮廓一致，避免视觉上明明看起来是踮脚或玩手机，命中区域却仍按旧图计算。

## 9. Runtime Strategy

### 9.1 Runtime Ownership

自动进入休息姿态的调度应由 `src/pet-runtime.ts` 统一管理，因为它已经是当前状态切换与交互联动的核心位置。

建议 runtime 新增：

- 一个 idle timeout：负责“等待进入休息态”
- 一个 rest timeout：负责“等待从休息态返回 idle”
- 一组 helper：负责安排、取消、重排这两个 timeout

### 9.2 Suggested Runtime Helpers

第一版可以围绕以下职责设计 helper：

- `scheduleIdleRestTransition()`
- `scheduleRestReturn()`
- `cancelIdleRestTransition()`
- `cancelRestReturn()`
- `setMode(nextMode)`
- `interruptRestCycle()`

这些函数名在实现阶段可以微调，但职责边界应保持：

- **状态切换** 与 **timeout 编排** 分离
- **交互打断** 有独立入口
- **渲染同步** 通过统一的 mode 更新流程完成

## 10. Asset Wiring

新增素材来源是：

- `/Users/qzq/Pictures/智能抠图输出/Q版小舞（休息态-玩手机）-智能抠图.png`
- `/Users/qzq/Pictures/智能抠图输出/Q版小舞（休息态-踮脚）-智能抠图.png`

实现阶段需要把素材拷贝/接入到项目资源目录，并在 `src/main.ts` 一并导入。

推荐形成这样的输入结构：

```ts
mountPetApp(app, {
  idleAssetUrl,
  workingAssetUrl,
  restPhoneAssetUrl,
  restTiptoeAssetUrl,
});
```

这样 `mountPetApp()` 与后续 `renderPetStage()` / `createAlphaHitTester()` 都可以基于显式命名参数接线，不必依赖隐式顺序数组。

## 11. File Impact

预计主要影响以下文件：

- `src/main.ts`
  - 导入两张新的休息姿态素材
  - 把四张图一起传入 `mountPetApp()`
- `src/pet-app.ts`
  - 扩展 `MountPetAppOptions`
  - 将新素材同时传入 stage 渲染与 alpha hit-test
- `src/pet-state.ts`
  - 扩展 `PetMode`
  - 增加休息态辅助判断
- `src/pet-stage.ts`
  - 将当前按 front/back 切换的渲染模型扩展为按 `mode` 选图
- `src/pet-hit-test.ts`
  - 将 hit-test raster 从两态扩展为四态
- `src/pet-runtime.ts`
  - 增加 idle / rest timeout 调度与交互打断逻辑

如果实现时发现当前 front/back DOM 结构改造幅度较大，也允许同步精简 stage 结构，只要保持现有测试与交互语义清晰即可。

## 12. Error Handling

- 如果某张休息素材加载失败，hit-test 仍应回退到 card bounding box 判定，不应导致运行时崩溃
- 如果 runtime timeout 被重复调度，必须先清理旧 timeout，避免多次触发状态回切
- 如果用户在休息态中连续进行多次交互，runtime 应保持幂等，不出现“回切两次”或 class 残留
- 如果静息随机值生成结果越界，应被约束在预设时间范围内

## 13. Testing Expectations

实现阶段至少应覆盖以下验证点：

- `PetMode` 新增休息态后，渲染层能正确显示对应素材
- 处于 `idle` 时会安排进入休息态的 timeout
- 到达 idle timeout 后会随机进入一个休息态
- 到达 rest timeout 后会自动回到 `idle`
- `working` 态不会安排自动休息
- 点击、拖动、菜单打开、尺寸编辑会打断休息链路
- hit-test 在休息态下使用对应姿态素材

## 14. Recommended Implementation Direction

推荐采用“**扩展主状态枚举 + runtime 统一调度**”的方案，而不是额外挂一个临时 overlay 状态，也不是只在视图层做替图。

原因是这一方案最符合当前代码边界：

- `pet-state.ts` 负责状态定义
- `pet-runtime.ts` 负责状态变化与节奏控制
- `pet-stage.ts` 负责按状态渲染
- `pet-hit-test.ts` 负责按状态命中测试

这让“当前显示什么”和“当前逻辑处于什么姿态”保持一致，也为后面继续加更多桌宠动作保留了清晰的扩展路径。
