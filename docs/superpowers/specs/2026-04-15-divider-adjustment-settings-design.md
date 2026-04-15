# Divider Adjustment Settings Design

## 1. Goal

在 `z-pet` 现有设置面板中新增一组 **分割线调整** 配置，让用户可以用一个简单的滑块定义桌宠身上分割线的位置，并把这个百分比持久化到本地偏好设置中。

这一版只覆盖 **界面展示 + 本地保存**，不把该百分比接入命中区域、渲染裁剪或任何运行时逻辑。

## 2. Scope

### In Scope

- 在现有设置面板中新增 `分割线调整` 分组
- 提供一个 `0–100%` 的单滑块调整控件
- 实时展示：
  - `头部区域：X%`
  - `其他区域：100 - X%`
- 在本地偏好设置中保存该百分比
- 为该百分比提供默认值、读取、校验与重置行为
- 为设置面板与偏好设置增加对应测试

### Out of Scope

- 将该百分比接入桌宠运行时逻辑
- 新增任何后端接口、Tauri 命令或外部存储
- 新增双滑块、图片预览、可视化标尺或复杂交互稿
- 修改控制台窗口（`view=console`）的参数管理界面

## 3. Final Decision

这一版采用以下设计作为基线：

1. 在主桌宠窗口的现有设置面板内新增一个 `pet-settings-panel__section`。
2. 该分组标题为 **分割线调整**。
3. 分割线位置由 **单滑块** 控制，值域为 `0` 到 `100`。
4. UI 中同时展示“头部区域”和“其他区域”两行百分比，其中其他区域始终由 `100 - dividerPercent` 推导，不单独保存。
5. 偏好设置中只新增一个持久化字段，用于保存分割线百分比。

## 4. Current State

当前项目已经存在一套本地偏好设置流转：

- `src/pet-preferences.ts` 负责偏好设置的读取、校验与保存，存储键为 `z-pet:preferences`
- `src/pet-stage.ts` 已定义主桌宠窗口内的设置面板结构
- `src/pet-control-surface.ts` 负责把设置面板中的输入控件与偏好设置写回逻辑连接起来
- 当前设置面板已经包含“摸鱼节奏”和“角色素材”等分组，说明新增一个同级分组是现有模式内的扩展，而不是新的架构方向

## 5. Design Principles

1. **单一控制源**。界面只暴露一个滑块，避免两个百分比互相打架。
2. **当前范围最小化**。本次不引入图形预览或运行时联动，保证需求收敛。
3. **沿用现有设置模式**。复用已有分组结构、输入绑定方式和偏好设置存储路径。
4. **数据关系明确**。持久化只保存 `dividerPercent`，派生文案由此计算。
5. **后续可扩展**。未来若需要把该百分比接入 hit test 或渲染逻辑，不必重新设计设置数据结构。

## 6. UI Design

### 6.1 Placement

新分组放在 `src/pet-stage.ts` 的设置面板中，作为一个新的 `<section class="pet-settings-panel__section">`。

推荐放置顺序：位于“摸鱼节奏”和“角色素材”之间，使参数型设置集中在一起。

### 6.2 Content Structure

该分组至少包含以下元素：

- 分组标题：`分割线调整`
- 一段简短说明：用于说明该设置定义的是桌宠身体上的分割线位置，当前仅本地保存
- 一个滑块控件：`0–100`
- 一行实时文本：`头部区域：X%`
- 一行实时文本：`其他区域：100 - X%`

### 6.3 Interaction Contract

- 用户拖动滑块时，滑块值即时更新
- 两行百分比文案即时同步更新
- 当用户完成当前设置操作并触发既有保存路径时，最新值写入本地偏好设置
- 当设置面板重新打开或应用重新启动时，控件应回显已保存值
- 当用户执行现有“恢复默认设置”动作时，该百分比应恢复到默认值

## 7. Data Model

在现有 `PetPreferences` 上新增一个数值字段，例如：

```ts
interface PetPreferences {
  petScale: number;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetAppearanceMode, string>>;
  dividerPercent: number;
}
```

说明：

- `dividerPercent` 表示头部区域占比
- 取值范围为 `0` 到 `100`
- “其他区域”不持久化，始终由 `100 - dividerPercent` 推导

## 8. Defaults and Validation

### 8.1 Default Value

需要为该字段提供一个默认值。由于当前尚未接入实际业务逻辑，这个默认值的目标是提供一个稳定、可理解的初始界面，而不是表达精确美术语义。

本设计将默认值定为：

```ts
const DEFAULT_DIVIDER_PERCENT = 50;
```

### 8.2 Sanitization

在 `src/pet-preferences.ts` 中沿用现有风格，对该字段进行数值校验：

- 非数字值回退到默认值
- 小于 `0` 的值 clamp 到 `0`
- 大于 `100` 的值 clamp 到 `100`
- 如有必要，可对小数进行标准化；若现有控件本身只输出整数，则保存整数即可

## 9. Module Impact

预计需要修改以下模块：

- `src/pet-stage.ts`
  - 新增“分割线调整”分组及滑块/文案 DOM
- `src/pet-control-surface.ts`
  - 读取该控件
  - 更新实时文案
  - 将值并入当前偏好设置写回路径
  - 在重置和面板初始化时同步回显
- `src/pet-preferences.ts`
  - 扩展 `PetPreferences`
  - 增加默认值与 sanitize 逻辑
  - 让 `loadPetPreferences` / `savePetPreferences` 读写该字段
- 相关测试文件
  - 验证默认值、持久化和 UI 回显

## 10. Data Flow

新增字段后的数据流应为：

1. `loadPetPreferences()` 读取本地存储
2. 若 `dividerPercent` 缺失或非法，则回退到默认值并完成 sanitize
3. 设置面板初始化时，将该值写入滑块和文案
4. 用户调整滑块后，控制面层更新当前内存态
5. 触发现有偏好设置保存路径时，通过 `savePetPreferences()` 将该值存回 `z-pet:preferences`
6. 后续再次加载时，界面回显同一个值

## 11. Error Handling

- 本地存储中字段缺失：回退到默认值
- 本地存储 JSON 非法：沿用现有偏好设置整体回退逻辑
- 字段类型错误或超出范围：sanitize 后再进入 UI
- 当滑块元素未找到时，实现层应避免抛出破坏整个控制面的异常，而应保持其他设置项可继续工作

## 12. Testing and Verification

实现完成后至少验证以下内容：

1. 设置面板中出现新的“分割线调整”分组
2. 滑块默认显示为 `50%`
3. 调整滑块后，`头部区域` 与 `其他区域` 文案同步变化
4. 保存后重新加载，滑块和文案回显已持久化值
5. 执行恢复默认设置后，该值回到 `50%`
6. 非法存储值会被 clamp 或回退，不会导致设置面板失效
7. `npm test` 通过
8. `npm run build` 通过

## 13. Risks

### 13.1 Terminology Ambiguity

“头部区域”和“其他区域”是界面术语，不代表当前运行时已经真的按这个边界切分素材或命中区域。若文案不说明“当前仅保存设置”，用户可能误以为功能已经生效。

### 13.2 Reset Path Drift

如果只补读写逻辑而漏掉“恢复默认设置”路径，会出现界面可保存但重置不完整的问题。

### 13.3 Shared Preferences Shape

`PetPreferences` 是共享数据结构。新增字段时必须保证旧存档能平滑读取，不能因为历史存储缺少该字段而报错。

## 14. Final Decision Summary

这一版正式采用以下方案：

- 在主桌宠窗口设置面板新增 **分割线调整** 分组
- 使用 **单滑块** 控制 `dividerPercent`
- 实时显示 **头部区域 X% / 其他区域 100 - X%**
- 将该值持久化到本地偏好设置 `z-pet:preferences`
- 当前仅提供界面与本地存储，不接入其他运行时逻辑
