# Preferences / App State

> 状态：done
> 维护人：qzq
> 最后更新：2026-09-08
> 更新触发：偏好保存失败显式报错，成功持久化后才发布 service 快照

## 职责

`Preferences / App State` 负责回答三件事：

1. 哪些用户配置会被持久化并在下次启动时恢复
2. 这些配置在进入运行时或控制台前，如何被 default、sanitize、migrate
3. 多个窗口或多个编辑表面如何共享同一份配置事实
4. 桌宠套组数据、本机应用状态和本机凭据如何保持分层

它不是控制面本身，也不是运行时本身。它位于二者之间，负责把“存储中的配置”整理成“应用里可消费的配置”。

## 当前包含什么

当前 `PetPreferences` 是共享偏好设置的持久化入口，并且已经开始承接 suite library。它包含以下会被保存或投影的配置：

- `petScale`
- `schedulerConfig`
- `restConfig`（旧数据兼容投影；新保存 / 新导出的 suite schema 不再写入）
- `appearanceSources`
- `actionEditorActionGroupSettings`
- `actionGroupsV2`（动作组 v2 canonical storage，显式 `version: 2`）
- `createdActionGroups`
- `actionGroupMaterialPools`（v1 / legacy compatibility；由 `actionGroupsV2` 派生，旧命令通过更新边界写入 V2）
- `galleryItems`（长期应视为 active suite gallery space 的投影或旧数据迁移入口）
- `gallerySystemItemNames`
- `dividerPercent`
- `performancePowerMode`
- `rendererPreference`
- `localAppState.petWindowPosition`（旧版主桌宠窗口位置兼容字段；新事实源在 Host Shell 的 app local data `pet-window-state.json`，该字段仅作为迁移来源，不随套组导出）

其中 `PetPreferences.petScale` 表示用户明确保存的目标大小，也就是 `configuredPetScale`。它不是当前屏幕下实际显示出来的大小，也不是 resize 编辑态最大画布大小。`PetLocalAppState.petScale` 作为当前 active suite 的本机投影 / 兼容字段时同样只承接 configured scale，不能承接屏幕 clamp、窗口 resize echo 或编辑画布推导出来的 effective scale。存储 schema 仍兼容历史上大于 `100%` 的 scale 值，但主窗口 resize 当前只允许用户在 `50%` 到 `100%` 范围内编辑；历史较大值进入主窗口时会被临时投影到当前可编辑 / 可显示上限，只有用户明确保存 resize 才会把配置收敛到该范围。

这些字段的共同点是：

- 会被保存
- 可能被主桌宠窗口和独立控制台共享
- 会影响运行时、外观、布局或控制台展示

它们不是“控制台专属状态”，也不是“右键菜单专属状态”。引入桌宠套组后，其中一部分字段应属于 suite-scoped data，另一部分应保留为 app-scoped data；具体分层以 `pet-suite-profile-boundary.done.md` 与 `pet-suite-gallery-space.done.md` 为准。

特别地，长期事实源不应是“全局 `galleryItems`”。每只桌宠套组应拥有自己的 suite gallery space；顶层 `PetPreferences.galleryItems` 或 `PetLocalAppState.galleryItems` 只能作为当前 active suite 的投影、旧数据迁移来源或跨窗口 UI 同步辅助。

同样，长期事实源不应再是 suite-level `restConfig`。自动自由活动触发时机归 `PetSuite.schedulerConfig`；动作停留时长归动作组 `durationMs`；`PetPreferences.restConfig` 仅作为旧控制面桥接、旧存储和旧包读取的兼容投影。

动作组的 suite-scoped 事实源是 `actionGroupsV2`。存在有效 V2 时，读取直接从它派生动作组、用户组、移除列表和素材池兼容投影；旧字段不能覆盖 V2。当前 UI 的旧字段编辑命令统一经过 `updatePetActionGroupState` 更新 V2，再刷新消费投影；直接保存 preferences 时只把发生变化的旧字段作为兼容命令，显式 V2 更新优先。无关设置保存和新增动作不会重建已有素材身份、描述、权重或标签。切换套组使用目标套组自身的数据作为更新基准。

`createdActionGroups`、`actionEditorActionGroupSettings`、`removedActionEditorActionGroupIds`、`appearanceRefs` 和 `actionGroupMaterialPools` 仍会被读取和保存，用于旧 preferences、旧 `.zpet` v1 manifest 和当前消费接口。只有缺少 V2 的旧数据才从这些字段构造动作组模型；已经存在的 V2 素材池不会被系统默认素材自动补全。仅有 URL 的旧单图仍通过 `appearanceSources` / `imageSrc` 兼容解析。本次不升级公开包版本，也不迁移图片文件；运行时继续优先消费 V2 adapter 产生的统一投影。

`performancePowerMode` 和 `rendererPreference` 都是 app-scoped 本机体验偏好，不属于 suite-scoped data，也不随 `.zpet` 套组导出。`performancePowerMode` 只表达当前 WebView / runtime profile 的默认或低功耗视觉策略；`rendererPreference` 只表达用户是否选择 Windows experimental native layered renderer。二者不能互相推导：保存 `low-power` 不应自动切换 renderer，保存 experimental native renderer 也不应改写套组、动作组、素材、缩放或位置事实。native renderer 初始化失败时仍必须由 Host Shell / renderer controller fallback 到 WebView，而不是由 preferences 层清空用户设置。

## 当前代码位置

- `src/state/pet-preferences.ts`：持久化读取 / 保存和 public re-export 聚合入口
- `src/state/pet-preferences-types.ts`：`PetPreferences`、`PetSuite`、图库项、套组 package 等 schema / type 定义与共享常量
- `src/state/pet-preferences-sanitizers.ts`：偏好设置 clamp、sanitize 与旧字段兼容 helper
- `src/state/pet-preferences-defaults.ts`：默认 preferences 创建入口
- `src/state/pet-preferences-migration.ts`：preferences sanitize / migration assembly 入口
- `src/state/pet-preferences-suite-package.ts`：active suite package import / export façade
- `src/state/pet-preferences-suite-library.ts`：suite library sanitize、旧图库迁移、suite clone helper 与 portable `.zpet` package codec
- `src/state/pet-preferences-projection.ts`：active suite 投影、local app state sanitize 与保存前 local app state 同步 helper
- `src/state/pet-preferences-storage.ts`：持久化 JSON 兼容解析、旧字段 migration candidate 组装与保存前 candidate 组装 helper
- `src/state/pet-preferences-service.ts`：in-memory preferences service，持有当前解析后的共享配置快照并提供订阅、局部更新和写回入口
- `src/state/pet-preferences-service-state.ts`：preferences service 内部的 active suite 更新、复制、删除、图库投影与 snapshot clone helper
- `src/suite/pet-action-group-updates.ts`：动作组兼容命令到 V2 的更新边界，以及 V2 到旧消费字段的投影
- `src/state/pet-appearance-preferences.ts`：appearance override 的共享辅助
- `src/pet-app.ts`：主窗口侧对共享偏好设置的加载、监听与回流
- `src/console/app.ts`：控制台侧对共享偏好设置的编辑与回流
- `src/state/pet-control-surface-settings.ts`：主窗口内嵌设置残留路径的桥接协作者

## 当前边界判断

当前项目已经有一个明确的共享配置入口：`src/state/pet-preferences.ts`。它在“读取 / 保存 / public re-export”这一层是统一的，这是当前架构的优点。当前也已经形成 `src/state/pet-preferences-service.ts` 作为 in-memory service，并把 service 内部的 active suite 状态 helper 下沉到 `src/state/pet-preferences-service-state.ts`，suite library / portable package helper 下沉到 `src/state/pet-preferences-suite-library.ts`，active suite / local app state projection helper 下沉到 `src/state/pet-preferences-projection.ts`，storage candidate helper 下沉到 `src/state/pet-preferences-storage.ts`，default preferences 下沉到 `src/state/pet-preferences-defaults.ts`，sanitize / migration assembly 下沉到 `src/state/pet-preferences-migration.ts`，active suite package import / export façade 下沉到 `src/state/pet-preferences-suite-package.ts`。

但当前代码仍然存在一个需要持续收敛的问题：

- `src/pet-app.ts`、`src/console/app.ts` 和 `src/state/pet-control-surface-settings.ts` 仍然共同拥有整份偏好设置对象的不同片段
- 局部字段写回已优先经由 `src/state/pet-preferences-service.ts`，但主窗口和控制台仍会消费较宽的 preferences snapshot
- 某些 clamp / default helper 也被领域模块直接引用，导致“偏好设置 helper”与“领域规则 helper”开始混在一起
- 主桌宠窗口位置已经从偏好设置迁到 Host Shell app data；preferences 中的旧字段仍保留 sanitize 和 clone 支持，用于旧数据迁移与兼容读取
- 桌宠大小已经在主窗口装配层拆成 `configuredPetScale` 与 `initialEffectivePetScale`：前者来自 `PetPreferences.petScale` 并用于 resize 初始草稿和保存入口，后者由当前屏幕能力和主窗口用户可调上限 clamp 后用于首屏渲染、窗口布局同步和运行时显示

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

对于图库数据，这意味着 preferences service 可以提供 active suite gallery 的便捷读写入口，但写回必须落到当前 suite 的 gallery membership。窗口层、控制台和图库预览不应重新维护一份全局图库事实。

异步上传通过 `appendSuiteGalleryItems(suiteId, items)` 追加素材：表面层在开始上传时捕获目标套组 ID，服务在提交时读取该套组的最新 membership，保留已有同 ID 条目并追加新条目，不改变当前激活套组。目标套组已删除时显式报错，不能把素材写入另一个套组。

### 3. UI-Specific Editing State

负责：

- 控制台当前展开了哪个 section
- 当前表单草稿、上传中状态、菜单开关等临时 UI 状态
- 主窗口临时编辑态、缩放中状态等不应长期持久化的状态

它回答的是“当前界面怎么编辑”，而不是“最终要保存什么”。

### 4. Suite / Profile Boundary

负责：

- 区分 suite-scoped data、app-scoped data 和 credential-scoped data
- 区分 suite gallery space、全局素材浏览偏好和临时 UI 状态
- 确保导入、导出、复制和切换不会破坏本机已有套组
- 确保 API key、access token、账号凭据和本机私有路径不进入可分享套组

这一层的长期边界由 `docs/architecture/state/pet-suite-profile-boundary.done.md` 与 `docs/architecture/state/pet-suite-gallery-space.done.md` 定义。`Preferences / App State` 应承接它们的持久化和共享要求，但不应把本机凭据、本机全局图库浏览状态或临时 UI 状态误并入可导出套组。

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

## 保存失败契约

`savePetPreferences()` 只有成功写入存储才正常返回。写入或序列化失败时仍发送 `preferences-storage-write` 诊断，然后抛出 `PetPreferencesPersistenceError`；异常的 `cause` 保留原始错误，用户反馈使用固定文案，不能直接展示底层错误内容。

preferences service 的更新（包括旧窗口位置兼容入口）必须先完成持久化，再替换当前快照并通知订阅者。保存失败时 `getSnapshot()` 保留最后一次成功状态，不发布失败更新，也不在后续编辑中隐式应用它。下次编辑继续以最新持久化配置为基准。表面层负责捕获保存异常、显示失败反馈并保留可重试的编辑草稿，不能展示保存成功或把失败更新传入 runtime。

## 当前设置表面结论

当前仓库里，独立控制台是主要的长期设置表面；右键菜单中的 `Settings` 应优先把用户带去这个表面。右键菜单中的 `AI 设置` 是同一控制台的高频快捷入口，应直接打开 AI 分区，但不改变 AI 凭据与 provider 配置仍归本机设置边界承接的事实。

主窗口内嵌设置如果继续存在，应被视为：

- 局部桥接路径
- 过渡性入口
- 不与控制台争夺默认设置中心的辅助表面

## 维护检查点

更新本文档时，至少要核对以下事实是否仍然成立：

- `PetPreferences` 是否仍表示长期共享配置
- `src/state/pet-preferences.ts` 是否仍只承接 public re-export 与读取 / 保存装配入口
- 是否已经出现独立的 preferences service；若有，本文是否已写明它的职责
- 是否已经出现正式的 suite library；若有，本文是否已说明它与 `pet-suite-profile-boundary.done.md` 的关系
- `galleryItems` 是否仍只是 active suite gallery projection / migration helper，而不是重新变成全局图库事实源
- 控制台是否仍是主要的长期设置表面
- 是否仍存在局部 UI 状态被错误并入持久化配置的情况
- 是否仍能保证敏感 AI 凭据不进入可分享套组
- 运行时是否仍只消费整理后的配置，而没有重新依赖存储结构
