# Preferences / App State

> 状态：active
> 维护人：qzq
> 最后更新：2026-04-26
> 更新触发：偏好设置结构变化、桌宠套组 / profile 数据边界变化、设置入口变化、跨窗口同步方式变化、默认值 / sanitize / migration 规则变化

## 职责

`Preferences / App State` 负责回答三件事：

1. 哪些用户配置会被持久化并在下次启动时恢复
2. 这些配置在进入运行时或控制台前，如何被 default、sanitize、migrate
3. 多个窗口或多个编辑表面如何共享同一份配置事实
4. 桌宠套组数据、本机应用状态和本机凭据如何保持分层

它不是控制面本身，也不是运行时本身。它位于二者之间，负责把“存储中的配置”整理成“应用里可消费的配置”。

## 当前包含什么

当前 `PetPreferences` 仍是单份共享偏好设置，还没有正式的套组集合结构。它已经包含以下长期配置：

- `petScale`
- `restConfig`
- `appearanceSources`
- `actionEditorActionGroupSettings`
- `createdActionGroups`
- `galleryItems`
- `gallerySystemItemNames`
- `dividerPercent`

这些字段的共同点是：

- 会被保存
- 可能被主桌宠窗口和独立控制台共享
- 会影响运行时、外观、布局或控制台展示

它们不是“控制台专属状态”，也不是“右键菜单专属状态”。后续引入桌宠套组时，其中一部分字段应迁入 suite-scoped data，另一部分应保留为 app-scoped data；具体分层以 `pet-suite-profile-boundary.md` 为准。

## 当前代码位置

- `src/pet-preferences.ts`：持久化编解码、默认值、sanitize、兼容旧字段
- `src/pet-appearance-preferences.ts`：appearance override 的共享辅助
- `src/pet-app.ts`：主窗口侧对共享偏好设置的加载、监听与回流
- `src/pet-console-app.ts`：控制台侧对共享偏好设置的编辑与回流
- `src/pet-control-surface-settings.ts`：主窗口内嵌设置残留路径的桥接协作者

## 当前边界判断

当前项目已经有一个明确的共享配置入口：`src/pet-preferences.ts`。它在“读取 / 保存 / sanitize”这一层是统一的，这是当前架构的优点。

但当前代码仍然存在一个需要持续收敛的问题：

- `src/pet-app.ts`、`src/pet-console-app.ts` 和 `src/pet-control-surface-settings.ts` 仍然共同拥有整份偏好设置对象的不同片段
- 某些路径为了修改局部字段，需要手动保留无关字段
- 某些 clamp / default helper 也被领域模块直接引用，导致“偏好设置 helper”与“领域规则 helper”开始混在一起

因此，这一层当前是“已存在但尚未完全收拢”的边界，而不是已经完成的 service 层。

## 推荐的长期结构

长期上，这一层应逐步拆成三个稳定职责：

### 1. Persistence Codec

负责：

- JSON 读写
- schema version / migration
- 默认值与 sanitize

它回答的是“磁盘里怎么存、旧数据怎么兼容”，而不是“界面现在怎么编辑”。

### 2. In-Memory Preferences Service

负责：

- 持有当前解析后的共享配置快照
- 提供订阅、局部更新或 patch 风格更新入口
- 把变化广播给主桌宠窗口、控制台和其他消费者

它回答的是“应用里当前这一份共享配置是什么”。

引入桌宠套组后，这一层还应负责让主桌宠窗口、独立控制台和图库预览看到同一个 active suite 事实。消费者不应绕过 service 直接读取或拼装套组存储结构。

### 3. UI-Specific Editing State

负责：

- 控制台当前展开了哪个 section
- 当前表单草稿、上传中状态、菜单开关等临时 UI 状态
- 主窗口临时编辑态、缩放中状态等不应长期持久化的状态

它回答的是“当前界面怎么编辑”，而不是“最终要保存什么”。

### 4. Suite / Profile Boundary

负责：

- 区分 suite-scoped data、app-scoped data 和 credential-scoped data
- 确保导入、导出、复制和切换不会破坏本机已有套组
- 确保 API key、access token、账号凭据和本机私有路径不进入可分享套组

这一层的长期边界由 `docs/architecture/state/pet-suite-profile-boundary.md` 定义。`Preferences / App State` 应承接它的持久化和共享要求，但不应把本机凭据误并入可导出套组。

## 与 Control Surface 的边界

控制面负责：

- 接住用户动作
- 决定把用户带去哪个设置表面
- 触发命令或配置更新入口

偏好设置层负责：

- 决定哪些字段会被保存
- 约束和整理配置
- 让多个表面共享同一份配置事实

换句话说：

- `Control Surface` 回答“用户现在想做什么”
- `Preferences / App State` 回答“当前共享配置是什么”

## 与 Pet Runtime 的边界

运行时负责行为和视觉语义，不负责配置存储。

因此：

- 运行时消费的是已经整理好的 runtime config / appearance config / divider config
- 偏好设置层不应把 UI 表单结构直接塞给运行时
- 运行时也不应反向依赖存储 JSON 结构
- 套组切换后，应先由应用状态层整理为 runtime-facing config，再交给运行时消费

## 当前设置表面结论

当前仓库里，独立控制台是主要的长期设置表面；右键菜单中的 `Settings` 应优先把用户带去这个表面。

主窗口内嵌设置如果继续存在，应被视为：

- 局部桥接路径
- 过渡性入口
- 不与控制台争夺默认设置中心的辅助表面

## 维护检查点

更新本文档时，至少要核对以下事实是否仍然成立：

- `PetPreferences` 是否仍表示长期共享配置
- `src/pet-preferences.ts` 是否仍只承接编解码 / sanitize / migration
- 是否已经出现独立的 preferences service；若有，本文是否已写明它的职责
- 是否已经出现正式的 suite library；若有，本文是否已说明它与 `pet-suite-profile-boundary.md` 的关系
- 控制台是否仍是主要的长期设置表面
- 是否仍存在局部 UI 状态被错误并入持久化配置的情况
- 是否仍能保证敏感 AI 凭据不进入可分享套组
- 运行时是否仍只消费整理后的配置，而没有重新依赖存储结构
