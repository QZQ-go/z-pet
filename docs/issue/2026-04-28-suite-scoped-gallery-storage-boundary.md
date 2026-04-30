# Suite-scoped Gallery Storage Boundary Issue

> 状态：active
> 日期：2026-04-28
> 关联架构：`docs/architecture/assets/pet-suite-package-and-asset-store.md`、`docs/architecture/state/pet-suite-profile-boundary.md`、`docs/architecture/state/preferences-state.md`
> 触发场景：重复导入 `/Users/qzq/Desktop/Q版甘雨.zpet` 后，图库中出现多套内容相同的甘雨素材

## 2026-04-28 复核结论

本问题已按当前代码重新核验：问题真实存在，根因仍是“可见图库 membership 只有全局数组 + `suiteId` 过滤，而不是 suite 自己拥有素材空间”。

后续实现计划已更新到 `docs/superpowers/plans/2026-04-28-suite-scoped-gallery-storage.md`。实现时必须额外守住三条边界：

- `PetGalleryItem` 需要稳定 asset identity（例如 `assetId`）；不能继续用 `src` 作为删除 / 锁定主身份。
- 如果给 `PetSuite` 增加 `galleryItems`，必须把 `PetPortableSuite` 改为显式 export-safe schema，避免 `.zpet` 导出意外携带未使用的整套图库 membership。
- 删除保护必须同时考虑 `appearanceRefs` 和当前仍存在的 legacy `appearanceSources` 写入路径；否则动作编辑 picker 写入的素材可能漏判 active / locked。

## 已落地阶段

- Phase 2：`PetSuite.galleryItems` 已成为可见图库 membership 的事实来源。`PetPreferences.galleryItems` 与 `localAppState.galleryItems` 只保留为当前 active suite 的兼容投影。
- Phase 3：imported / user suite 的图库主列表不再把 active appearance fallback 当作普通图库素材渲染。active 或被引用状态改由 gallery usage state 表达。
- Phase 4：图库删除只移除未锁定的 active-suite membership，不删除 app data 文件。被 `appearanceRefs` 或 legacy `appearanceSources` 引用的素材会在 UI 中禁用删除，直到引用被解除。

## 现象

用户重复导入同一个甘雨 `.zpet` 套组后，控制台「图片库」里会出现多套视觉内容相同的素材。

当前本机数据已经能看到多个不同 `packageId` 的同内容 imported asset group，例如多组 `user:imported/imported-*-q/<asset-id>`，每组都包含同一批 9 张甘雨素材，并且对应素材的 `sha256` 相同。

这说明问题不只是 UI 平铺重复。底层 app data asset store 与 preferences 中已经把同一份包安装 / 追加成了多个本地身份。

## 用户预期

一个桌宠套组应拥有自己的素材空间。

这个素材空间可以包含：

- 当前动作组正在使用的素材；
- 已导入但暂时未被动作组使用的备用素材；
- 用户为这个套组额外上传、命名或整理的素材。

如果某张素材正在被动作组、外观槽位或当前运行时配置引用，图库应把它标记为 active / locked，并禁止删除。用户只有先解除动作组或外观引用，才能删除该素材。

不应通过额外生成一套可见 fallback / SYSTEM 素材来保护引用安全。

## 当前代码事实

### 1. Gallery 仍是全局集合

`src/pet-preferences.ts` 中同时存在：

- `PetPreferences.galleryItems`
- `PetPreferences.localAppState.galleryItems`

`sanitizePetPreferences()` 会从 `localAppState.galleryItems` 投影出顶层 `galleryItems`。`savePetPreferences()` 又通过 `synchronizeLocalAppStateInput()` 把顶层 `galleryItems` 镜像回 `localAppState`。

`src/pet-preferences-service.ts` 的 `setGalleryItems()`、`setGalleryItemUserImageName()` 也会同时写顶层和 `localAppState`。

因此，虽然 `PetGalleryItem` 有可选 `suiteId`，但图库事实仍然是一个全局数组，而不是 `PetSuite` 自己拥有的素材库。

### 2. Suite 只保存当前使用引用，不拥有图库空间

`PetSuite` 当前保存：

- `appearanceRefs`
- `appearanceSources`
- `actionEditorActionGroupSettings`
- `createdActionGroups`

它没有保存 suite-scoped gallery membership / material list。

这导致当前套组“实际使用哪些素材”与“这只套组素材库里有哪些素材”混在一起：前者在 suite refs 中，后者散落在全局 `galleryItems` 中靠 `suiteId` 过滤。

### 3. `.zpet` 导入同时追加 suite 与全局 gallery

`src/pet-suite-package-import.ts` 当前导入流程会：

1. 解析 `.zpet` archive；
2. 把 package assets 安装为 `user:imported/<package-id>/<asset-id>`；
3. 把 package refs 重写成本机 user refs；
4. 通过 `importPetSuitePackage()` 追加一个新 suite；
5. 通过 `createImportedSuiteGalleryItems()` 生成一批 `PetGalleryItem`；
6. 把这些 gallery items 追加到 `preferences.galleryItems` 和 `preferences.localAppState.galleryItems`。

也就是说，导入包既创建 suite，又污染全局图库集合。重复导入时，如果 `packageId` 不同，就会得到另一批视觉相同但身份不同的 assets / gallery items / suite。

### 4. SYSTEM / fallback 是派生展示，不是素材库事实

`src/pet-console-app.ts` 的 `createSystemGalleryItems()` 会从当前 active appearance 派生 system gallery cards。

这些 system cards 的设计初衷是让当前运行时使用的素材在图库 / picker 中有可见 fallback。但它们不是持久化的 gallery item，也不属于当前 suite 的素材空间。

当 active appearance 已经引用了 imported user asset 时，再把它派生成 SYSTEM card，就会让同一张图看起来像两套素材：

- 一套 user/imported gallery item；
- 一套由 active appearance 派生出来的 SYSTEM fallback item。

这属于显示层兜底和素材管理视图混用。

### 5. 删除与锁定语义尚未实现

`src/pet-console-app.ts` 目前只对 user gallery card 渲染 `data-gallery-action="delete"`，点击后只显示“暂不支持删除”的 toast。

当前没有：

- gallery item 删除服务；
- asset 引用扫描；
- active / locked badge；
- 引用中素材的删除保护；
- 无引用孤儿素材的安全清理流程。

动作编辑 picker 中已有 current / applied 的临时 UI 状态，但它还没有提升为图库素材级引用状态。

## 根因分类

这不是单一渲染 bug，而是数据边界错位。

### 架构层根因

可见图库空间没有真正归属于 suite。当前实现用全局 `localAppState.galleryItems` 加可选 `suiteId` 来模拟 suite 过滤。

### 导入层根因

`.zpet` 导入把 package assets 安装成新的本机 `packageId`，再追加 suite 和全局 gallery items。重复导入同一包时，如果没有稳定内容身份或 package membership 去重，就会不断增加视觉相同的新素材集。

### 展示层根因

图库面板把 user gallery items 与 active appearance 派生出的 system fallback items 平铺在一起。fallback 保护运行时安全的职责，被暴露成了素材管理列表中的另一套素材。

### 删除层根因

没有 asset reference / usage graph，因此无法表达“这张图正在被动作组使用，不能删”。缺少这个锁定模型后，系统只能依赖 fallback 可见项来避免引用断裂，这进一步放大了重复展示。

## 正确目标模型

长期模型应拆成三层：

```text
PetSuite
  owns visible gallery membership / material list
  owns appearanceRefs / action group refs

Installed Asset Store
  owns physical files / src / sha256 / mime / size
  can dedupe storage by content where safe

Runtime Projection
  resolves current suite refs into runtime-facing image src
  never owns package import or gallery membership
```

### Suite gallery membership

每个 suite 应拥有自己的素材列表，例如长期可演化为：

```ts
interface PetSuite {
  // existing suite fields...
  galleryItems: PetSuiteGalleryItem[];
}

interface PetSuiteGalleryItem {
  id: string;
  assetRef: SuiteAssetRef;
  name: string;
  originalImageName: string;
  createdFrom?: "import" | "upload" | "system-copy";
}
```

具体字段可以调整，但核心原则是：**图库 membership 属于 suite，底层 asset 文件属于 asset store**。

### Active / locked 状态

图库卡片的状态应由引用扫描派生：

- `active`：当前 active suite 的某个动作组 / appearance slot 正在使用该素材；
- `locked`：该素材被任意 suite 的 refs 引用，不能删除底层 asset；
- `deletable`：未被当前 suite refs 引用，可以从当前 suite gallery 移除；
- `orphan`：没有任何 suite membership 且没有任何 refs，可作为后续清理候选。

删除 gallery item 时，应优先删除当前 suite 的 membership；只有当没有任何 membership 或 refs 引用该底层 asset 时，才允许清理 app data 文件。

### Fallback 策略

Fallback 不应作为常规图库素材显示。

如果某个动作组引用的 asset 不在当前 suite gallery 中，UI 可以选择：

1. 在迁移时自动把该 asset 补入当前 suite gallery，并标记 active；或
2. 在图库 / picker 中显示一个只读的“引用中但未收纳”条目。

但不应长期生成一套 SYSTEM 可见素材与 user 素材并列。

## 分期修复建议

### Phase 1：冻结继续恶化并修复重复导入入口

目标：同一 `.zpet` 重复导入不再产生新的可见素材集。

建议：

- 以 package manifest assets 的 `sha256 + mime + size + package asset id` 识别同包；
- 已存在同包 suite / gallery membership 时，导入应返回已有结果或提示已导入；
- 避免继续追加新的 `user:imported/<new-package-id>/...` 与 `suite-N-gallery-*`；
- 对已有重复数据暂不自动删除，避免误删用户内容。

验证方向：

- 重复导入同一 archive 不新增 suite；
- 重复导入同一 archive 不新增 gallery items；
- 重复导入同一 archive 不新增 app data asset writes。

### Phase 2：引入 suite-scoped gallery membership

目标：让每个 suite 真正拥有自己的图库素材空间。

建议：

- 在 `PetSuite` 中引入 suite-scoped gallery 字段或等价 membership 表；
- `.zpet` 导入只向新 suite 的 gallery membership 写入素材；
- 上传素材时默认写入当前 active suite 的 gallery；
- `PetPreferences.localAppState.galleryItems` 逐步降级为 legacy / migration 输入，不再作为图库事实来源。

验证方向：

- 切换 suite 后只显示该 suite 的 gallery；
- 未使用素材仍可存在于当前 suite gallery；
- 导入包不污染其他 suite 的 gallery；
- 复制 suite 时复制 membership，但不复制底层文件。

### Phase 3：移除可见 SYSTEM fallback 套组

目标：把 active appearance fallback 从“可见素材集”改为“引用状态 / 只读提示”。

建议：

- 图库主列表不再平铺 `createSystemGalleryItems(active appearance)` 生成的所有卡片；
- system built-in assets 只在默认系统素材库或 picker fallback 中出现；
- 如果当前 refs 使用某 asset，则在对应 suite gallery item 上显示 active / locked；
- 只有缺失 membership 的引用才显示只读 fallback，而不是整套 SYSTEM 素材。

验证方向：

- 同一 `src` 不会以 user + SYSTEM 两张卡重复出现；
- active suite 使用的图显示 active/locked；
- 默认系统素材仍可恢复 / 可选，但不污染 imported suite gallery。

### Phase 4：实现删除保护与引用扫描

目标：删除行为符合用户心智，且不破坏动作组。

建议：

- 增加引用扫描 helper，收集所有 suite 的 `appearanceRefs` 与未来 action-level refs；
- gallery card 渲染 active / locked badge；
- locked item 禁用删除，并解释“先解除动作组引用”；
- 未锁定 item 可从当前 suite gallery 删除；
- 底层 asset 文件只在无 membership 且无 refs 时进入清理候选。

验证方向：

- 被当前动作组引用的素材显示 active；
- 被任何 suite 引用的素材不可删除；
- 解除引用后可删除 membership；
- 删除未引用素材不会影响 runtime；
- 删除 suite 时不会误删其他 suite 仍引用的底层 asset。

### Phase 5：迁移已有重复数据

目标：清理历史导入造成的重复 visible material set，同时保留用户可恢复路径。

建议：

- 检测同一 suite name / manifest asset hash set 的重复 imported suites；
- 将重复 suite 标记为可清理候选，而不是自动删除；
- 对同 hash 的 imported asset groups 做 storage-level dedupe 前，先确认没有用户自定义命名或独立使用差异；
- 提供一次性维护入口或安全迁移脚本。

验证方向：

- 迁移前后 active suite 不变；
- 用户自定义命名不丢失；
- 被引用 asset 不丢失；
- 重复可见素材集可以被合并或隐藏为一个 canonical membership。

## 当前不应继续做的事

- 不应继续用 `src` 去重作为主要方案。它只能临时减少重复显示，不能解决身份、删除和迁移问题。
- 不应把 active appearance 生成的 fallback 当作图库事实。
- 不应在没有引用扫描的情况下实现真实删除。
- 不应直接清理 app data imported 文件夹中的重复包，除非先确认所有 suite refs 与 gallery membership 已迁移。

## 验证总清单

后续每期实现至少应覆盖：

- `.zpet` 重复导入不会增加重复素材空间；
- 每个 suite 只看到自己的 gallery；
- suite 内 unused materials 可以存在；
- 被动作组 / appearance 使用的素材显示 active / locked；
- locked 素材不可删除；
- 解除引用后才可删除；
- 删除 gallery membership 不等同于立即删除底层 asset 文件；
- 导出仍只打包当前 suite 实际需要恢复表现的 user assets。

## 非范围

本 issue 不直接处理：

- 在线市场、云同步或远程分享；
- 图片内容审核或授权；
- AI persona / prompt / credential 边界；
- Tauri 文件系统 staging 的完整回滚实现；
- 视觉样式细节。
