# Pet Suite Gallery Space

> 状态：done
> 维护人：qzq
> 最后更新：2027-01-02（媒体库、短片与代表图的双向查询）
> 更新触发：套组图库、图库素材归属、套组导入导出、社区分享或素材替换入口变化

## 职责

`Pet Suite Gallery Space` 负责定义 `z-pet` 中每只桌宠的媒体库数据及其归属。控制台使用「媒体库」名称，内部 section ID 为 `gallery`，`galleryItems` 保存图片成员。

它回答下面这些问题：

1. 哪些图片成员与短片引用属于一只可分享桌宠套组
2. 已使用素材和候选替换素材如何共同构成套组图库空间
3. 套组图库空间如何随套组保存、复制、导入和导出
4. 它与系统内置素材、本机素材入口、installed asset store 和运行时图片解析之间如何分层

它不负责定义具体 UI 布局、社区市场、版权授权、图片编辑工具链、zip I/O 细节或运行时渲染规则。

## Product Source

产品层事实来源是 `docs/product/桌宠套组产品说明.md` 与 `docs/product/桌宠素材编辑流程.md`。

产品层已经明确：一只可分享桌宠不只是当前动作正在使用的若干图片，也可以携带作者提供的可替换候选素材。导入者应能在同一只桌宠的风格和素材边界内继续替换动作素材、调整动作组并形成自己的版本。

## 核心概念

### Suite Gallery Space

`Suite Gallery Space` 表示一只桌宠套组拥有的可分享图片库空间。

它是 suite-scoped data，随套组保存、切换、复制、导入和导出。它不是全局图库，也不是当前设备的所有素材集合。

### Used Asset

`Used Asset` 表示当前已经被套组实际引用的素材，例如：

- 某个 `appearanceRefs` 槽位正在使用的图片
- 动作编辑中某个动作组设置正在使用的图片
- 用户新增动作组中绑定的图片

这些素材决定导入后能否恢复当前桌宠表现，必须属于套组事实。

### Replacement Candidate Asset

`Replacement Candidate Asset` 表示作者明确放入套组图库空间、但当前不一定被任何动作组引用的候选素材。

它的价值是社区二创：导入者可以从同一套角色、画风和主题素材中替换动作图片，而不是只能使用原作者当前绑定的那几张图。

只要素材被纳入当前套组图库空间，即使暂时没有动作组引用它，它也应随套组导出。

### Suite Gallery Membership Ownership

图库成员的归属由它所在的套组决定。`PetGalleryItem.suiteId` 是归属标签，规范形态下必须等于所在套组的 `id`（`normalizeSuiteGalleryItems()` 在清洗与输入同步时统一补标）。应用内置小 Z 的图库由当前版本提供，可浏览、检索、查看详情，上传、重命名、移除和批量编辑仅面向用户套组。与内置小 Z 同名的导入副本按自己的本机 ID 独立管理图库。[内置身份边界](./builtin-default-pet.done.md)

因此：

- 写路径必须以目标套组身份写入成员（`updateSuiteGalleryItemsById()` / `updateActiveSuiteGalleryItems()`），不接受裸 `updateActiveSuite()` 追加成员。
- 顶层 `galleryItems` / `localAppState.galleryItems` 只是 active suite 投影。旧数据仅允许按明确的归属标签补到已有用户套组。
- 历史污染按逐条证据修复：`src/state/pet-suite-gallery-contamination-repair.ts` 以显式 `SuiteGalleryContaminationEvidence`（目的套组、真实归属套组、成员 id、完整 asset ref、取证 revision）规划删除；形状匹配只产出 `contaminated-membership-suspected` 诊断，不构成删除授权。
- 应用计划时重新校验：真实归属套组仍拥有同一资产、目的套组没有外观 / 动作组（含 V2）/ 材质池及封面 / 头像 / 裁切源引用。复制 / 导入产生的合法共享成员因此始终保留。

### Avatar-derived Gallery Members

套组头像的成品图与裁切源图仍作为 user gallery membership 写入套组（`setActiveSuiteAvatar()`），因此参与引用统计、复制、导出和备份。展示层由 `createSuiteScopedGalleryItems()` 按本套组当前 `avatar.assetRef` 与 `avatar.source.assetRef` 过滤头像成品与头像专用裁切源，同时保留用作裁切源的外观与动作素材。图库与动作编辑器素材选择器共用同一规则。过滤只影响展示，不删除 membership，也只隐藏归属套组的当前头像衍生成员，其他套组中的同名成员不会被掩盖。

### System Gallery Asset

`System Gallery Asset` 表示应用内置、由 system registry 提供的素材。它可以出现在套组图库空间中作为可选项，但套组只保存稳定 system asset id，不复制应用 bundle 中的真实文件。

### Local Source Asset

`Local Source Asset` 表示用户从本机上传、reimport、拖拽或后续素材管理入口选择的原始素材来源。它本身不是可分享套组事实。只有当它被安装为 user asset 并加入某个 suite gallery space 后，才成为该套组的一部分。

### 短片投影

媒体库、套组短片计数和动作选片器共用 V2 动作素材的 `clipRef` 与 `suite.clips` 查询。查询只接受活动动作组和槽位兼容的短片，保留停用的素材和短片绑定。媒体库与计数按套组内的短片 ID 去重。选片器保留同一短片在不同动作中的名称和代表图，按套组区分来源。

代表图通过素材的 `assetRef` 关联到各段短片。已收录图片提供双向入口。只作为外观或动作引用的代表图可以从短片详情只读查看，打开图片窗口时使用空成员 ID。

`galleryItems` 只保存图片。短片分页随动作绑定按 v4 包规则保存、复制和分享，不进入图片计数、图片分页或图片批量选择。短片预览与引用浏览使用只读投影，绑定写入仍由动作编辑负责。

## 数据归属

### Suite-scoped Data

以下内容属于套组图库空间：

- 套组图库条目 membership
- 图库条目的用户可见名称、排序和预览所需的稳定元数据
- 图库条目对应的 `SuiteAssetRef`
- 当前被动作组或外观槽位使用的 user/imported assets
- 作者放入图库但暂未被使用的候选 user/imported assets

### App-scoped Data

以下内容不属于套组图库空间：

- 当前 active suite id
- 媒体库类型、来源与引用筛选、搜索关键字、滚动位置、最近打开的预览窗口状态
- 上传中、导入中、拖拽中、重命名表单草稿等临时 UI 状态
- 用户本机所有素材的管理偏好

### System-scoped Data

以下内容属于系统共享层：

- built-in assets
- system gallery item 默认名称和默认排序
- 内置小 Z 随应用升级刷新的素材来源

系统素材可以被套组引用，但不因为出现在某个 suite gallery space 中而变成该套组私有文件。

## 与 `.zpet` 包的关系

`.zpet` 分享包应恢复两类事实：

1. 当前桌宠表现：动作组、外观槽位、节奏和其他 suite metadata
2. 当前套组图库空间：已使用素材和作者提供的候选替换素材

因此，导出包不应只收集当前动作实际引用到的 user asset。它应收集当前 suite gallery space 中所有非系统素材；旧数据兼容窗口内，仍可补充收集“被动作实际引用但还没有图库条目”的 user asset，并在归一化诊断中标记该迁移路径。新写入和归一化后的 canonical suite 不应继续产生这种孤立状态。

长期 manifest 中应显式包含 suite gallery membership。每个图库条目应指向稳定资产引用：

```ts
type SuiteGalleryAssetRef =
  | { type: "system"; assetId: string }
  | { type: "package"; assetId: string }
  | { type: "user"; assetId: string };
```

其中：

- 导出包内的非系统素材应写成 `package` ref，并在 `assets/` 中提供真实 payload。
- 导入后 `package` ref 应安装为新的本机 `user:imported/<package-id>/<asset-id>` ref。
- system ref 保持 system asset id，不重复打包真实文件。

## 导出边界

导出当前套组时：

1. 读取 active suite。
2. 读取 active suite 的 gallery items。
3. 收集 gallery items 中所有非系统 asset refs。
4. 对旧数据兼容路径，补充收集动作组、外观槽位或 created action group 实际引用但缺失 gallery item 的 user refs；canonical suite 必须先完成 membership convergence。
5. 对 system refs 写入稳定 system asset id。
6. 对 user/imported refs 从 installed asset store 读取文件并写入 package `assets/`。
7. 排除本机窗口状态、图库浏览偏好、临时 UI 草稿、本机私有路径和敏感凭据。

兼容旧版图库与浏览器预览保存的 PNG / WebP Data URL 时，导出服务直接读取图片 payload 并生成 package ref。没有稳定素材引用、也无法恢复为有效包内图片的图库条目会使导出失败，不能静默省略。内置图库条目同时兼容原始 system asset id 与 `system:` 前缀形式。

导出包的素材边界是“当前套组图库空间”，不是“用户本机全局图库”，也不是“仅当前动作正在使用的素材”。

## 导入边界

导入 `.zpet` 时：

1. 校验 archive、manifest、资源路径、mime、大小和 hash。
2. 将 package assets 安装到 app data asset store，生成新的本机 user asset ids。
3. 将 manifest 中 suite gallery items 的 package refs 重写为新 user refs。
4. 创建新的本地 suite，并把导入包中的 gallery membership 放入该 suite。
5. 不覆盖已有 suite，不污染已有 suite gallery space，不改变 active suite，除非后续产品明确要求自动切换。

导入后，导入包中的素材可以作为 imported asset pack 出现在用户界面中，但它们默认归属于新建 suite 的图库空间，不应被自动合并进其他套组。

## 与动作编辑的关系

动作编辑只编辑当前活动的用户套组。内置小 Z 的图库可供隔离预览使用。

素材替换入口应优先从当前 suite gallery space 提供候选素材。用户选择某张图后，动作编辑把结果写回当前 suite 的 action group / appearance refs；图库空间本身继续作为这只桌宠的可替换素材池存在。

如果用户从系统图库或本机素材入口添加新图片，控制台应把“加入当前套组图库”表达为明确动作，而不是把本机所有素材自动变成当前 suite 的一部分。

## 与 Package / Asset Store 的关系

`docs/architecture/assets/pet-suite-package-and-asset-store.done.md` 负责 `.zpet` 包格式、asset payload、installed asset store、hash 校验和 Tauri app data 文件边界。

本文只定义 gallery membership 和数据归属：哪些图库条目属于 suite，哪些素材应随 suite package 收集，以及导入后如何恢复为新 suite 的图库空间。

## 与 Preferences / App State 的关系

`Preferences / App State` 可以保存 suite library、active suite 投影和兼容旧字段，但长期事实源应是 `PetSuite.galleryItems` 或后续等价的 suite-scoped gallery membership。

顶层 `PetPreferences.galleryItems` 或 `PetLocalAppState.galleryItems` 只能作为 active suite 的投影、兼容旧数据的迁移来源或 UI 同步辅助，不应重新成为全局图库事实源。

`attachLegacyGalleryItemsToSuites()` 跳过内置套组。即使旧条目带有 `suiteId: "default-suite"`，清洗时也只使用随包提供的内置图库。无主条目不迁移，规范快照不保留无主成员。

## 与 Runtime 的关系

Runtime、orchestrator、scheduler、image manager 和 renderer 不理解 suite gallery space。

当 active suite 改变或用户替换动作素材后，应用状态层先把 suite gallery refs 与 appearance/action refs 解析成 runtime-facing image URLs，再交给运行时消费。

## 当前代码位置

当前相关代码位置：

- `src/state/pet-preferences.ts`：当前 `PetSuite.galleryItems`、`PetGalleryItem`、suite library 和 package import/export 的主要事实位置；`PetPortableSuite` 已包含 suite gallery membership，并由 `exportActivePetSuitePackage()` / `importPetSuitePackage()` 保留。
- `src/state/pet-preferences-service.ts`：当前 `updateActiveSuiteGalleryItems()` 会把图库变更写回 active suite，并同步 active suite 投影。
- `src/state/pet-preferences-service-operations.ts`：`setActiveSuiteAvatar()` 经 `updateActiveSuiteGalleryItems()` 写入头像成品 / 裁切源成员，成员在写入时打上目标 `suiteId`。
- `src/suite/pet-suite-normalization.ts` 的 `sanitizeSuite()` 用 `normalizeSuiteGalleryItems()` 按「归属即所在套组」补标。旧偏好投影的成员迁移经 `src/state/pet-preferences-suite-library.ts#attachLegacyGalleryItemsToSuites`。
- `src/state/pet-suite-gallery-contamination-repair.ts`：已确认证据的残留修复规划、疑似诊断与提交身份；`src/state/pet-preferences-bootstrap.ts` 在 `convergeSuiteGalleryCatalog()` 之前用 raw repository 快照规划并经 CAS 提交，提交回读确认后才发布成功诊断。
- `src/gallery/pet-gallery-upload.ts` 在安装首个素材前校验整批成员的目标 ID，拒绝无归属或指向内置小 Z 的上传。桌面上传串行安装到 app data asset store，保存 `user:upload/` 引用与本机图片 URL，非 PNG / WebP 图片先解码为 PNG。浏览器预览保留 Data URL fallback。同批失败会回滚已安装素材，重叠上传通过队列避免覆盖素材索引。
- `src/console/gallery-panel.ts`：上传开始时固定目标 suite id，完成后通过 `prependSuiteGalleryItems()` 把新图片按本批顺序置于该套组最新图库的首位；用户期间切换套组不会把图片写入另一只桌宠。其他需要保留历史顺序的合并路径继续使用 `appendSuiteGalleryItems()`。
- `src/console/panels.ts` 的 `createSuiteScopedGalleryItems()` 投影套组图片，并过滤当前头像的成品与专用裁切源。媒体库与动作编辑器的图片选择器共用该入口。
- `src/console/clip-catalog.ts` 聚合套组短片与引用。`clip-poster.ts` 从分页绘制真实片内帧，`gallery-clip-detail.ts` 和 `gallery-clip-player.ts` 承接详情与播放状态。
- `src/console/surface-state.ts`：`gallerySourceFilter` 初始值为 `all`；选择只存在于当前控制台会话，不写入偏好。
- `src/suite/pet-suite-package-manifest.ts`：当前 portable manifest 已包含 suite gallery membership，并会把 gallery item 中的 user refs 重写为 package refs。
- `src/suite/pet-suite-package-export.ts`：当前 export 服务会收集 active suite gallery space 中的 user/imported assets，并把 appearance refs、动作组 refs 与图库 refs 统一打包为 portable package assets。
- `src/suite/pet-suite-package-import.ts`：当前 import 服务会把 manifest 中的 gallery items 恢复到新导入 suite 的 gallery membership，并把 package refs 重写成本机 user refs。
- `src/console/gallery-panel.ts` 将当前套组图片与短片合成媒体库列表。系统原图保留锁定状态，批量选择和移出以用户套组的图片成员为范围。
- `src/gallery/pet-gallery-preview-app.ts` 接收带 `suiteId` 的独立窗口载荷，实际可写性仍按当前活动身份校验。浏览序列沿用发起套组，切到其他套组后关闭命名编辑。内置系统项采用官方原名。

## Non-goals

本文档不定义：

- 全局素材管理器或社区市场
- 图片编辑、抠图、批量生成或版权审核流程
- 真实 zip reader/writer、hash 计算或 Tauri 文件系统 API
- 具体 UI 布局、按钮位置或视觉样式
- 引用计数、去重、垃圾回收和删除确认策略

## Invariants

长期维护时必须守住以下规则：

- 每个 suite 拥有自己的 gallery space。
- 每个 gallery 成员都带有等于所在套组的 `suiteId`；没有无主成员。
- 内置小 Z 的图库始终取自当前应用资源，排除无主条目和旧工作副本投影。
- 历史污染的删除必须依据逐条证据；形状匹配只产生诊断。
- Suite gallery space 可以包含未被动作组使用、但作者明确放入作为可替换候选的素材。
- 当前头像的成品与裁切源仍属于套组图库 membership，展示层隐藏头像成品与专用裁切源。
- `.zpet` export 应包含当前 suite gallery space 中所有非系统素材。
- `.zpet` import 应创建新 suite gallery space，不污染已有 suite。
- System assets 通过 system asset id 恢复，不复制进每个 package。
- 本机全局图库浏览状态、临时 UI 状态和敏感凭据不属于 suite gallery space。
- Runtime 不读取 gallery membership，也不理解 package 或 asset store。
- 媒体库上传入口只接收图片。成品短片随动作绑定进入套组，沿用 v4 包与解绑规则。

## Related Docs

- `docs/product/桌宠套组产品说明.md`
- `docs/product/桌宠素材编辑流程.md`
- `docs/architecture/state/pet-suite-profile-boundary.done.md`
- `docs/architecture/state/preferences-state.done.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
- `docs/architecture/assets/pet-image-manager-design.done.md`
- `docs/architecture/runtime/pet-action-group-contract.done.md`
