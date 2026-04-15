# Divider Adjustment Console Design

## 1. Goal

将“分割线调整”功能从主桌宠窗口的内嵌设置面板迁移到独立控制台（console）中，并恢复右键菜单里的 **设置** 动作为“打开 console”。

这一版只覆盖：

- 恢复设置入口到 console
- 在 console 侧边栏新增 **分割线调整** 入口
- 在对应页面中提供一个单滑块百分比配置
- 将该百分比持久化到本地偏好设置

这一版仍然 **不** 把该百分比接入桌宠运行时逻辑、命中区域、渲染裁剪或其他接口。

## 2. Scope

### In Scope

- 右键菜单点击 **设置** 后重新打开 `view=console` 控制台窗口
- console 侧边栏新增独立入口：`分割线调整`
- 新增一个独立 console 页面用于设置分割线百分比
- 页面提供一个 `0–100` 的单滑块输入
- 页面实时显示：
  - `头部区域：X%`
  - `其他区域：100 - X%`
- 使用现有偏好设置流转，把该值存入本地配置
- 为 console 导航、偏好设置、页面展示与交互补充测试

### Out of Scope

- 主桌宠窗口继续保留分割线调整的内嵌设置入口
- 把该配置并入现有 `参数管理 / RUNTIME` 页面
- 将该百分比接入 hit test、运行时调度、几何边界或素材渲染
- 设计复杂预览图、身体示意图、双滑块或多段比例配置

## 3. Final Decision

最终采用以下方案：

1. **设置入口恢复**：主桌宠窗口右键菜单中的 `设置` 动作重新打开独立 console。
2. **console 新增模块**：在现有 console 侧边栏中新增第四个入口 `分割线调整`。
3. **独立页面承载**：`分割线调整` 不与 `参数管理` 混用，而是作为独立页面呈现。
4. **最小交互模型**：页面只提供一个滑块和两行派生文案。
5. **本地偏好设置复用**：继续复用 `PetPreferences` 本地存储，不引入新的设置存储体系。

## 4. Current State

当前项目与此需求相关的现状如下：

- `src/pet-console-app.ts` 通过 `PET_CONSOLE_SECTIONS` 定义 console 侧边栏入口，当前只有三个 section：
  - `overview`
  - `assets`
  - `parameters`
- `src/pet-console-window.ts` 负责打开或复用 `view=console` 控制台窗口
- `src/pet-control-surface.ts` 当前的 `handleSettingsAction()` 在 `settingsPanel` 存在时优先打开主窗口内嵌设置面板，导致右键 `设置` 不再打开 console
- `src/pet-preferences.ts` 已经具备 `dividerPercent` 偏好字段，可作为该页面的本地配置来源

## 5. Design Principles

1. **恢复用户已有心智模型**：`设置` 就是进入独立 console，而不是切到主窗口局部面板。
2. **导航可发现性优先**：既然用户明确要求通过侧边栏进入，就应给予独立侧边栏项，而不是藏在现有页面中。
3. **范围保持最小**：这次只做 console 导航与页面，不补运行时逻辑。
4. **偏好设置单一来源**：继续沿用 `PetPreferences` 作为唯一真源。
5. **与现有 console 风格一致**：新增页面应沿用当前 console 的 warm surface、卡片区块与侧边栏语言。

## 6. Console Navigation Design

### 6.1 Sidebar Entry

在 `src/pet-console-app.ts` 的 `PET_CONSOLE_SECTIONS` 中新增一个 section：

- `id`: `divider`
- `eyebrow`: 可沿用简短系统标签，例如 `SETTINGS`
- `title`: `分割线调整`
- `description`: 简述该页面用于配置桌宠头部与其他区域的分界比例

新增后，console 侧边栏将从 3 项扩展为 4 项：

1. 概览
2. 图片管理
3. 参数管理
4. 分割线调整

### 6.2 Routing Behavior

新增 `divider` section 后：

- 侧边栏点击应切换到 `divider` 页面
- 概览页中的入口卡片列表也应自动包含 `分割线调整`
- 页面切换机制继续复用当前 `[data-console-target]` 驱动方式，不引入新的路由架构

## 7. Settings Entry Restoration

### 7.1 Main Window Behavior

主桌宠窗口右键菜单中的 `设置` 行为应恢复为：

- 打开或聚焦 console 窗口
- 不再优先打开主窗口中的内嵌 `.pet-settings-panel`

### 7.2 Embedded Panel Scope

本次设计不要求立刻彻底删除主窗口中的内嵌设置面板结构，但它不应再成为 `设置` 菜单动作的默认结果。

如果实现时为了减少混乱需要移除或弱化该入口相关路径，可以作为本次修正的一部分；但目标不是扩展主窗口内嵌面板，而是把设置入口收拢回 console。

## 8. Divider Page Design

### 8.1 Page Structure

`分割线调整` 页面应采用 console 现有页面风格，包含一个主卡片区域，内容至少包括：

- 页面 eyebrow（可选）
- 页面标题：`分割线调整`
- 一段简短说明文字，说明该设置定义桌宠身体上的分界比例，当前只保存到本地
- 一个滑块控件：`0–100`
- 一行输出：`头部区域：X%`
- 一行输出：`其他区域：100 - X%`
- 一段补充提示，明确该配置暂未接入运行时行为

### 8.2 Interaction Contract

- 用户拖动滑块时，数值即时更新
- 两行输出即时刷新
- 页面初始加载时，应回显本地偏好设置中的保存值
- 若本地无值，则回显默认值
- 如果存在恢复默认设置动作，恢复后应回到默认值

## 9. Data Model

继续使用现有偏好设置模型中的 `dividerPercent`：

```ts
interface PetPreferences {
  petScale: number;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  dividerPercent: number;
}
```

说明：

- `dividerPercent` 表示头部区域占比
- 其他区域始终由 `100 - dividerPercent` 推导
- 不新增第二个持久化字段

## 10. Defaults and Validation

### 10.1 Default Value

默认值沿用当前偏好设置设计：

```ts
const DEFAULT_DIVIDER_PERCENT = 50;
```

### 10.2 Validation

继续沿用现有偏好设置约束：

- 非数字值回退到默认值
- 小于 `0` clamp 到 `0`
- 大于 `100` clamp 到 `100`
- 使用整数值即可，不需要额外精度设计

## 11. Module Impact

预计影响如下模块：

- `src/pet-control-surface.ts`
  - 恢复右键 `设置` 打开 console 的路径
- `src/pet-app.ts`
  - 移除或停用当前把 `设置` 动作导向内嵌 settings panel 的主流程接线
- `src/pet-console-app.ts`
  - 新增 `divider` section
  - 渲染 `分割线调整` 页面
  - 绑定滑块与输出文本
  - 读取/保存 `dividerPercent`
- `src/pet-console-window.ts`
  - 一般不需要新增功能，但相关测试会重新成为主入口断言的一部分
- `src/pet-preferences.ts`
  - 继续作为偏好设置真源；若已支持 `dividerPercent`，本次不应重复设计存储结构

## 12. Data Flow

目标数据流如下：

1. 用户右键桌宠，点击 `设置`
2. 主窗口控制面打开或聚焦 console
3. console 进入默认 section（保持现有默认即可）
4. 用户点击侧边栏 `分割线调整`
5. console 从 `loadPetPreferences()` 读取当前 `dividerPercent`
6. 页面回显当前值与两行派生文案
7. 用户调整滑块后，值通过 `savePetPreferences()` 写回本地存储
8. 下次进入 console 时继续回显该值

## 13. Testing and Verification

实现后至少需要验证：

1. 右键 `设置` 再次打开 console，而不是主窗口内嵌设置面板
2. console 侧边栏从 3 项变为 4 项，并包含 `分割线调整`
3. 概览页入口卡片同步出现 `分割线调整`
4. 切换到 `分割线调整` 页面后，出现滑块与两行百分比输出
5. 默认值显示为 `50 / 50`
6. 调整滑块后，输出即时变成对应比例
7. 重新加载后，值仍然保留
8. `npm test` 中与 console / pet-app / preferences 相关测试通过
9. `npm run build` 通过

## 14. Risks

### 14.1 Entry-Point Drift

如果只新增了 console 页面，但没有恢复右键 `设置` 的 console 打开路径，用户仍会误以为功能不存在。

### 14.2 Dual-Surface Confusion

如果主窗口内嵌设置面板继续抢占入口，同时 console 又新增了分割线页面，用户会看到两个设置表面，认知冲突很强。

### 14.3 Navigation Contract Mismatch

`src/pet-console-app.test.ts` 当前锁定的是三项导航。新增第四项后必须同步更新测试，否则会出现实现已变但测试语义仍停留在旧结构的问题。

## 15. Final Decision Summary

这次修正版设计最终定为：

- 恢复右键 `设置` 打开独立 console
- 在 console 侧边栏新增独立入口 **分割线调整**
- 以独立 console 页面承载单滑块百分比设置
- 实时显示头部/其他区域比例
- 使用本地偏好设置保存 `dividerPercent`
- 不接入运行时行为，只做设置入口与本地配置
