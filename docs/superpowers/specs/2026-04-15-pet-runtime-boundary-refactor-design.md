# Pet Runtime Boundary Refactor Design

## 1. Goal

为 `z-pet` 当前桌宠运行时建立与既有设计文档一致的长期内部边界：把当前混在 `src/pet-runtime.ts` 中的**调度职责**、**编排职责**和**图片解析职责**拆开，同时保持现有用户可见行为不变。

这次重构的目标不是改变产品表现，而是把现有 `idle / working / rest-phone / rest-tiptoe`、休息循环、flip 表现、偏好同步和控制台能力迁移到更清晰的运行时结构上，使后续扩展不会继续把所有领域逻辑塞回一个大文件。

## 2. Scope

### In Scope

- 把当前 runtime 内部拆分为 `scheduler`、`orchestrator`、`image manager` 三类职责
- 让 `src/pet-runtime.ts` 退化为 façade / composition root
- 建立运行时内部的数据流：触发意图 -> 编排结果 -> 图片快照 -> DOM 应用
- 让 hit-test 通过图片管理器提供的解析事实访问命中图资源
- 为后续扩展反馈态、AI busy/idle 信号、更多素材绑定保留稳定边界

### Out of Scope

- 改变现有 `PetMode` 枚举值
- 改变桌宠现有视觉表现、交互结果或定时参数语义
- 重做控制台 UI、窗口能力封装或 Tauri 壳层
- 引入新的持久化格式
- 引入新的业务行为或动画资源

## 3. Existing Problems

当前实现已经有一部分正确抽象，但边界仍然混杂：

- `src/pet-appearance.ts` 已经有 `PetVisualSlot`、`PetAssetKey`、`PetAppearanceConfig` 等数据模型
- `src/pet-runtime.ts` 同时承担了：
  - idle/rest 定时与回退
  - 行为态切换
  - flip 过渡
  - 按 mode 直接解析图片 `src`
  - 调度打断与重排
- `src/pet-hit-test.ts` 自己按 mode 解析资源，事实来源没有完全经过 image manager boundary
- `src/pet-app.ts` 与 `src/pet-runtime.ts` 之间的契约偏“命令式大杂烩”，不利于继续扩展

这意味着当前代码虽然能工作，但还没有真正落到三份设计文档要求的职责边界上。

## 4. Final Decision

本次采用 **运行时内核分层** 方案：

1. 保持 `mountPetApp()`、`pet-control-surface`、`pet-window`、`pet-console-app` 的外部行为不变
2. 在 runtime 内部拆出：
   - `pet-scheduler.ts`
   - `pet-orchestrator.ts`
   - `pet-image-manager.ts`
3. `pet-runtime.ts` 只保留协作、DOM 应用与外部命令入口
4. `pet-hit-test.ts` 不并入 image manager，但资源事实必须经 image manager 统一提供

## 5. Design Principles

1. **行为不变，职责重组。** 本次重构只改代码边界，不改产品行为。
2. **Scheduler 管时机，不管怎么演。** 它只输出触发意图与回退意图。
3. **Orchestrator 管语义组织，不管具体资源。** 它只决定行为态、过渡和回退上下文。
4. **Image Manager 管图片事实，不管行为裁决。** 它把视觉语义解析成统一快照。
5. **Render 与 hit-test 共用同一图片事实来源。** 不再允许各自单独推导资源路径。

## 6. Module Boundaries

### 6.1 Pet Scheduler

新增 `src/pet-scheduler.ts`，负责：

- 判断当前是否允许自动进入 rest cycle
- 安排 idle wait
- 安排 rest duration
- 响应 interrupt / refresh / config update
- 在定时到点后向上游发出调度意图

它不负责：

- 选择具体视觉资源
- 直接操作 DOM
- 直接决定 flip 样式类

第一版仍然保留当前行为模型：

- `idle` 时等待 `idleRestDelayMs ± jitter`
- 到点后请求进入 `rest-phone` 或 `rest-tiptoe`
- 停留 `restDurationMs ± jitter` 后请求回到 `idle`

### 6.2 Pet Orchestrator

新增 `src/pet-orchestrator.ts`，负责：

- 接收 scheduler 或 UI 命令触发的语义意图
- 维护当前 behavior state
- 生成 transition plan
- 维护 return context
- 输出当前应表达的 visual slot

第一版不引入复杂状态树，而是围绕当前四个 mode 建立小模型：

- `idle`
- `working`
- `rest-phone`
- `rest-tiptoe`

当前 click toggle 的既有规则保留，但不再由 runtime 直接“裸 setMode”。

### 6.3 Pet Image Manager

新增 `src/pet-image-manager.ts`，围绕现有 `src/pet-appearance.ts` 数据模型封装服务边界，负责：

- 保存当前 `PetAppearanceConfig`
- 按 `PetVisualSlot` 解析 `PetResolvedAppearanceSnapshot`
- 向 render 和 hit-test 暴露同一份解析结果
- 在 appearance 更新时统一失效并刷新事实来源

这里不会替换 `pet-appearance.ts`，而是把它从“工具函数集合”提升为 image manager 的底层纯数据模块。

### 6.4 Pet Runtime

`src/pet-runtime.ts` 重构后只保留：

- 创建并连接 scheduler / orchestrator / image manager
- 处理外部 `dispatch()` 命令
- 应用 transition plan 到 card/front/back image
- 同步 interactivity
- 维持现有 `attach()` 与 `syncInteractivityFromCursor()` 外部接口

它不再直接持有：

- rest cycle timeout 决策逻辑
- 行为态编排规则
- mode 到资源的直接解析规则

## 7. Proposed Contracts

### 7.1 Scheduler Output

```ts
export type PetSchedulerIntent =
  | { type: 'request-enter-rest'; target: 'rest-phone' | 'rest-tiptoe' }
  | { type: 'request-return-idle' };
```

### 7.2 Orchestrator Output

```ts
export interface PetTransitionPlan {
  from: PetMode;
  to: PetMode;
  visualSlot: PetVisualSlot;
  animateFlip: boolean;
  returnTo: PetMode | null;
}
```

### 7.3 Image Manager Output

```ts
export interface PetResolvedAppearanceSnapshot {
  slot: PetVisualSlot;
  assetKey: PetAssetKey;
  src: string;
  hitTestSrc: string;
}
```

这些契约的重点不是追求“大而全”，而是先把当前代码里已经存在、但尚未拆边界的事实显式化。

## 8. Data Flow

运行时内部数据流统一为：

1. 外部命令或定时到点进入 runtime
2. scheduler 先判断是否产生触发意图
3. orchestrator 把意图编排为 transition plan
4. image manager 根据 plan 的 `visualSlot` 解析 appearance snapshot
5. runtime 应用 snapshot 到 front/back image，并执行当前已有 flip 机制
6. hit-test 读取同一套 snapshot 对应的 `hitTestSrc`

禁止继续出现两条平行链路：

- 一条给 render 取资源
- 另一条给 hit-test 单独取资源

## 9. File Impact

### New Files

- `src/pet-scheduler.ts`
- `src/pet-scheduler.test.ts`
- `src/pet-orchestrator.ts`
- `src/pet-orchestrator.test.ts`
- `src/pet-image-manager.ts`
- `src/pet-image-manager.test.ts`

### Modified Files

- `src/pet-runtime.ts`
- `src/pet-runtime.test.ts`
- `src/pet-hit-test.ts`
- `src/pet-hit-test.test.ts`
- `src/pet-app.ts`
- `src/pet-runtime-contract.ts`

`src/pet-app.ts` 本次不做大面积重写，只做 runtime 装配适配。

## 10. Error Handling

- scheduler 定时器创建或取消失败时，不应破坏当前可见状态；至少要回退到“停止自动调度但允许手动切换”的安全状态
- orchestrator 收到无效切换请求时，应忽略并保留当前 behavior state
- image manager 遇到缺失 slot binding 或 asset 时，继续沿用 `pet-appearance.ts` 当前的显式错误行为，而不是静默降级
- hit-test 资源加载失败时，继续保留当前 fallback：退回 card rect 命中判断

## 11. Testing and Verification

实现完成后至少要覆盖以下验证：

1. scheduler 能在 `idle` 时安排 rest，并在 rest 结束后请求回到 `idle`
2. interrupt / refresh / config update 能正确取消并重建调度
3. orchestrator 对 click toggle 与 scheduler intent 都能产出正确 transition plan
4. image manager 对同一 slot 同时为 render 与 hit-test 提供一致解析结果
5. runtime 在 appearance 更新后仍能正确切图
6. runtime 的 flip 表现与当前一致
7. `npm test` 通过
8. `npm run build` 通过

## 12. Risks

### 12.1 Runtime Contract Drift

如果只拆文件，不先定义 scheduler/orchestrator/image manager 的输入输出契约，最终仍会形成新的“大 runtime”，只是代码分散了。

### 12.2 Hidden Behavior Changes

当前 `pet-runtime.ts` 中的时序和 UI 触发逻辑缠在一起。如果拆分时没有用测试锁住现行为，很容易在“看起来更干净”的同时引入节奏变化。

### 12.3 Dual Resource Resolution

如果 render 和 hit-test 继续各自调用 `resolveAssetForSlot()`，就算新建了 image manager 文件，也仍然没有实现设计文档要求的单一事实来源。

## 13. Final Decision Summary

这一版正式采用以下重构规范：

- 在不改变用户可见行为的前提下，拆出 `scheduler`、`orchestrator`、`image manager`
- `pet-runtime.ts` 只保留运行时 façade 与协作装配职责
- `pet-appearance.ts` 保持纯数据与纯解析工具角色，由 image manager 统一消费
- `pet-hit-test.ts` 保持独立实现，但资源事实必须通过 image manager 统一提供
- 后续所有新行为扩展都必须优先进入 scheduler/orchestrator/image manager 对应边界，而不是回流到装配层
