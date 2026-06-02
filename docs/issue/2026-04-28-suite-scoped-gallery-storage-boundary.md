# Suite-scoped Gallery Storage Boundary Issue

> 状态：active（暂缓开发；剩余历史重复数据清理）
> 日期：2026-04-28
> 关联架构：`docs/architecture/assets/pet-suite-package-and-asset-store.done.md`、`docs/architecture/state/pet-suite-profile-boundary.done.md`、`docs/architecture/state/preferences-state.done.md`
> 触发场景：重复导入 `/Users/qzq/Desktop/Q版甘雨.zpet` 后，图库中出现多套内容相同的甘雨素材

## 2026-05-13 产品决策：暂缓开发 Phase 5

当前不应继续开发 Phase 5。

这份 issue 仍应保留为 active，因为历史重复导入造成的重复 imported suites / imported asset groups 还没有治理完。但从当前产品阶段看，Phase 5 应被定位为“历史数据治理 / 分享体验正式化前的维护项”，而不是当前桌宠主线必须立即投入的功能开发。

原因：

- 当前已经堵住继续恶化的入口：重复导入同内容 `.zpet` 且已有匹配 imported suite 时，不再继续追加新的 suite / gallery membership。
- 当前产品最关键的 suite-scoped gallery 心智已经成立：每只桌宠套组拥有自己的图库空间，且这个空间随套组保存、复制、导入和导出。
- 剩余问题主要影响历史本机数据的整洁度，而不是阻塞动作 authoring、套组管理、AI 个性或聊天生命感等当前核心产品形态继续推进。
- 过早做通用 storage-level dedupe 容易把“底层文件内容相同”和“用户作品身份相同”混为一谈；两只不同桌宠可以共享相同素材，但不一定是同一只重复桌宠。
- 重复导入同一个 `.zpet` 不应成为“复制套组”的产品入口。如果用户想复制一只桌宠，应使用 suite duplicate；重复导入同一文件更适合按幂等导入或历史清理处理。

因此，短期只保留现有护栏和文档记录，不新增迁移脚本、自动合并、启动时清理或 storage-level dedupe。

后续重新启动 Phase 5 的合适时机：

- 导入 / 导出 / 分享体验准备进入更正式的用户使用阶段；
- 套组管理表面已经具备足够稳定的查看、复制、删除和恢复路径；
- 需要把已有测试数据或早期用户数据清理成可解释状态；
- 已经能向用户清楚展示“疑似重复导入的套组”，并允许用户预览、保留、合并或忽略。

未来如果实现 Phase 5，应优先做成可预览、保守、可恢复的维护入口，而不是启动时自动删除。判断重复时应优先比较 package provenance、manifest asset hash set、suite 名称、gallery membership 和用户是否已经改名 / 编辑 / 独立引用；只有极高置信度、未编辑、无引用差异的候选，才适合提供快速清理。

## 2026-05-09 复核结论

本问题的大部分架构边界已经落地：`PetSuite.galleryItems` 已成为 suite-owned gallery membership；portable manifest / import / export 已包含 suite gallery space；控制台图库主列表按 active suite 投影；删除入口已经从“暂不支持”升级为删除当前 suite membership，并通过 usage state 禁用被引用素材。

当前仍保留为 active 的原因是：历史重复导入造成的已存在重复 suites / imported asset groups 尚未做一次性迁移、合并或清理。后续工作应集中在 Phase 5 的历史数据治理，而不是继续把 suite gallery ownership 当作未落地前提。

当前已经守住的关键边界：

- `PetGalleryItem` 已有 `assetId` 可作为 installed user asset 的稳定身份；兼容期仍保留 `src` 回退。
- `PetSuite` 与 `PetPortableSuite` 都包含 `galleryItems`，`.zpet` manifest 也显式包含 suite gallery membership。
- 删除保护已经通过 `collectGalleryAssetUsage()` / `resolveGalleryItemUsage()` 扫描 suite refs，并在控制台中显示 locked 状态与具体引用来源。
- `.zpet` 重复导入同内容包且已存在匹配 imported suite 时，会直接返回当前 preferences，避免继续追加新的可见素材空间。

## 已落地阶段

- Phase 1：重复导入入口已加护栏；同内容 package 已存在匹配 imported suite 时不再追加新 suite / gallery membership。
- Phase 2：`PetSuite.galleryItems` 已成为可见图库 membership 的事实来源。`PetPreferences.galleryItems` 与 `localAppState.galleryItems` 只保留为当前 active suite 的兼容投影。
- Phase 3：imported / user suite 的图库主列表不再把 active appearance fallback 当作普通图库素材渲染。默认系统素材只在默认套组主图库或 picker fallback 中出现，active / locked 状态由 gallery usage state 表达。
- Phase 4：图库删除只移除未锁定的 active-suite membership，不删除 app data 文件。被 suite refs 或 gallery membership 引用的素材会在 UI 中禁用删除，并说明具体动作组或外观槽位来源，直到引用被解除；app data asset store 另有 orphan GC 边界处理未引用文件。

## 剩余问题

- Phase 5 尚未完成：需要识别旧数据中同名 / 同 manifest asset hash set 的重复 imported suites。
- 对重复 imported asset groups 做 storage-level dedupe 前，仍需要确认没有用户自定义命名、独立使用或历史引用差异。
- 若要提供一键清理，应优先做成可预览、可撤销或至少保守的维护入口，而不是启动时自动删除。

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

### 1. Gallery membership 已归属 suite

`src/pet-preferences.ts` 中的 `PetSuite.galleryItems` 是当前 suite-owned gallery membership 的事实位置。

顶层 `PetPreferences.galleryItems` 和 `PetPreferences.localAppState.galleryItems` 仍存在，但它们现在是 active suite 的兼容投影、旧数据迁移来源或 UI 同步辅助，不再是跨套组全局图库事实。

`src/pet-preferences-service.ts` 的 `setGalleryItems()`、`setGalleryItemUserImageName()` 和 `deleteGalleryItem()` 都通过 `updateActiveSuiteGalleryItems()` 写回 active suite，再同步 active suite 投影。

### 2. Suite 已拥有图库空间

`PetSuite` 当前保存：

- `appearanceRefs`
- `appearanceSources`
- `actionEditorActionGroupSettings`
- `actionGroups`
- `createdActionGroups`
- `removedActionEditorActionGroupIds`
- `galleryItems`
- `aiPersona`

这意味着“这只套组实际使用哪些素材”和“这只套组素材库里有哪些候选素材”已经可以同时归属于 suite。

### 3. `.zpet` 导入恢复 suite gallery membership

`src/pet-suite-package-import.ts` 当前导入流程会：

1. 解析 `.zpet` archive；
2. 检查同内容 package assets 是否已安装，并在已有匹配 imported suite 时直接返回当前 preferences；
3. 把 package assets 安装为 `user:imported/<package-id>/<asset-id>`；
4. 把 appearance refs、动作组 refs 与 gallery item refs 重写成本机 user refs；
5. 通过 `importPetSuitePackage()` 追加一个新 suite；
6. 通过 `createImportedSuiteGalleryItems()` 把 manifest 中的 suite gallery membership 恢复到新 suite。

导入包不再把素材追加成一个独立全局图库集合。

### 4. SYSTEM / fallback 已收窄为展示兜底

`src/pet-console-app.ts` 的主图库使用 active suite 的 `galleryItems`。默认系统素材只在默认套组主图库或动作编辑 picker fallback 中出现。

当 imported / user suite 使用 user asset 时，图库不再额外平铺一套由 active appearance 派生的 SYSTEM fallback card 来代表同一张图。

### 5. 删除与锁定语义已落地第一层

`src/pet-console-app.ts` 会为 user gallery card 渲染删除菜单；被引用素材显示 locked badge、具体引用来源，并禁用删除。

`src/pet-preferences-service.ts` 的 `deleteGalleryItem()` 会先用 usage state 判断 locked，只有未锁定时才移除 active suite gallery membership。

`src/pet-app-data-asset-store.ts` 提供 `collectAppDataAssetReferenceCounts()` 与 orphan GC 入口，用于后续清理未被 suite appearance / gallery membership / legacy src 字段引用的 app data asset 文件。

## 原始根因分类（已大部分修复）

这不是单一渲染 bug，而是数据边界错位。

### 架构层根因

原始问题是可见图库空间没有真正归属于 suite，而是用全局 `localAppState.galleryItems` 加可选 `suiteId` 来模拟 suite 过滤。当前已通过 `PetSuite.galleryItems` 收口。

### 导入层根因

原始问题是 `.zpet` 导入把 package assets 安装成新的本机 `packageId`，再追加 suite 和全局 gallery items。当前重复导入入口已加同内容包识别和匹配 imported suite 护栏；历史重复数据仍待迁移处理。

### 展示层根因

原始问题是图库面板把 user gallery items 与 active appearance 派生出的 system fallback items 平铺在一起。当前 imported / user suite 主图库已不再平铺 active appearance fallback。

### 删除层根因

原始问题是没有 asset reference / usage graph，因此无法表达“这张图正在被动作组使用，不能删”。当前已经有 suite refs usage state、locked UI 和 membership 删除护栏；底层文件清理继续由 app data asset store 的引用计数 / GC 边界承接。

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

## 分期状态与剩余建议

### Phase 1：冻结继续恶化并修复重复导入入口（已落地）

目标：同一 `.zpet` 重复导入不再产生新的可见素材集。

已落地：

- 以 package manifest assets 的 `sha256 + mime + size + package asset id` 识别同包；
- 已存在同包 imported asset 且已有匹配 imported suite 时，导入直接返回当前 preferences；
- 避免继续追加新的 `user:imported/<new-package-id>/...` 与重复 suite gallery membership；
- 对已有重复数据暂不自动删除，避免误删用户内容。

验证方向：

- 重复导入同一 archive 不新增 suite；
- 重复导入同一 archive 不新增 gallery items；
- 重复导入同一 archive 不新增 app data asset writes。

### Phase 2：引入 suite-scoped gallery membership（已落地）

目标：让每个 suite 真正拥有自己的图库素材空间。

已落地：

- 在 `PetSuite` 中引入 suite-scoped `galleryItems`；
- `.zpet` 导入会向新 suite 的 gallery membership 写入素材；
- 上传素材时默认写入当前 active suite 的 gallery；
- `PetPreferences.localAppState.galleryItems` 已降级为 legacy / migration 输入和 active suite 投影，不再作为图库事实来源。

验证方向：

- 切换 suite 后只显示该 suite 的 gallery；
- 未使用素材仍可存在于当前 suite gallery；
- 导入包不污染其他 suite 的 gallery；
- 复制 suite 时复制 membership，但不复制底层文件。

### Phase 3：移除可见 SYSTEM fallback 套组（已落地第一层）

目标：把 active appearance fallback 从“可见素材集”改为“引用状态 / 只读提示”。

已落地：

- imported / user suite 图库主列表不再平铺 `createSystemGalleryItems(active appearance)` 生成的所有卡片；
- system built-in assets 只在默认系统素材库或 picker fallback 中出现；
- 如果当前 refs 使用某 asset，则在对应 suite gallery item 上显示 locked；
- 只有缺失 membership 的引用才显示只读 fallback，而不是整套 SYSTEM 素材。

验证方向：

- 同一 `src` 不会以 user + SYSTEM 两张卡重复出现；
- active suite 使用的图显示 active/locked；
- 默认系统素材仍可恢复 / 可选，但不污染 imported suite gallery。

### Phase 4：实现删除保护与引用扫描（已落地第一层）

目标：删除行为符合用户心智，且不破坏动作组。

已落地：

- 增加 usage helper，收集 suite refs 并解析 gallery item locked 状态；
- gallery card 渲染 locked badge；
- locked item 禁用删除，并解释具体动作组或外观槽位来源；
- 未锁定 item 可从当前 suite gallery 删除；
- app data asset store 按 suite library 统计引用，未被 membership 或 refs 使用的底层 asset 文件可进入 GC 候选。

验证方向：

- 被当前动作组引用的素材显示 active；
- 被任何 suite 引用的素材不可删除；
- 解除引用后可删除 membership；
- 删除未引用素材不会影响 runtime；
- 删除 suite 时不会误删其他 suite 仍引用的底层 asset。

### Phase 5：迁移已有重复数据（剩余维护项）

目标：清理历史导入造成的重复 visible material set，同时保留用户可恢复路径。

建议：

- 检测同一 suite name / manifest asset hash set 的重复 imported suites；
- 将重复 suite 标记为可清理候选，而不是自动删除；
- 对同 hash 的 imported asset groups 做 storage-level dedupe 前，先确认没有用户自定义命名或独立使用差异；
- 提供一次性维护入口或安全迁移脚本；当前版本不提供普通用户可见的历史重复清理入口，也不做启动时自动清理。

验证方向：

- 迁移前后 active suite 不变；
- 用户自定义命名不丢失；
- 被引用 asset 不丢失；
- 重复可见素材集可以被合并或隐藏为一个 canonical membership。

## 当前不应继续做的事

- 不应继续用 `src` 去重作为主要方案。它只能临时减少重复显示，不能解决身份、删除和迁移问题。
- 不应把 active appearance 生成的 fallback 当作图库事实。
- 不应绕过已有引用扫描实现真实删除。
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
- 导出应打包当前 suite gallery space 中的非系统素材，并补充打包实际引用但缺少 gallery item 的 user assets。

## 非范围

本 issue 不直接处理：

- 在线市场、云同步或远程分享；
- 图片内容审核或授权；
- AI persona / prompt / credential 边界；
- Tauri 文件系统 staging 的完整回滚实现；
- 视觉样式细节。
