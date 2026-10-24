ID: ZP-2026-0144
Kind: bug
Priority: P1
Title: 套组头像图库成员跨套组泄漏修复与本机数据修复
Owner: qzq
Created: 2026-10-24
Updated: 2026-10-24
Scope: preferences, gallery, suites, package
Source: user-report（给流萤套组设置的头像出现在默认桌宠的图片库里）
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: ZP-2026-0119, ZP-2026-0126, ZP-2026-0071, ZP-2026-0079

# 套组头像图库成员跨套组泄漏修复与本机数据修复

## 当前交接摘要

2026-10-24：根因已定位，并用最小复现做了双向验证（成员条目不带 `suiteId` 会泄漏、补上 `suiteId` 即干净）。维护者确认本轮修 P0 + P1（写路径打标、归属自愈、收窄旧通道、加载时清理残留）并补回归测试；系统成员条目被 sanitize 丢弃的问题本轮不动，只登记口径。本次只建任务文档，未改代码。下一步按「实施顺序」落地并取证。

## 现象

给「Q版流萤」套组设置自定义裁切头像后，切回默认桌宠（猫娘小Z），默认套组的图片库出现两张名为 Avatar 的图片，其中一张带「使用中」徽标且无法移除。给其他非默认套组换头像也会复现同样的外溢。

## 根因

一句话：头像保存时写入的图库成员条目没有 `suiteId`（归属标签），而每次偏好提交都会运行的旧数据兼容逻辑把「没有 `suiteId` 的条目」判给了默认套组。

链路（按执行顺序）：

1. `src/console/traits-panel.ts` 裁切保存时构造图库成员（头像成品 `user:upload/avatar-<nonce>`，必要时再加裁切源 `user:upload/avatar-source-<nonce>`），只写 `id` / `assetRef` / `assetId` / `name` / `originalImageName` / `src`，**不写 `suiteId`**。
2. `src/state/pet-preferences-service-operations.ts` 的 `setActiveSuiteAvatar()` 用裸 `updateActiveSuite()` 追加成员，没有走会打标的 `updateSuiteGalleryItemsById()` / `updateActiveSuiteGalleryItems()`。
3. `src/state/pet-preferences-service-state.ts` 的 `updateActiveSuite()` 把套组补丁同时摊到顶层投影，于是顶层 `galleryItems` 出现无 `suiteId` 的条目。
4. 每次提交与加载都经过 `src/state/pet-preferences-migration.ts` 的 `sanitizePetPreferences()` → `src/state/pet-preferences-suite-library.ts` 的 `attachLegacyGalleryItemsToSuites()`：判定为 `item.suiteId === suite.id || (!item.suiteId && suite.id === DEFAULT_PET_SUITE_ID)`，无标签条目一律归给 `DEFAULT_PET_SUITE_ID`。
5. `src/state/pet-preferences-sanitizers.ts` 的 `sanitizeGalleryItems()` 原样保留「无标签」状态，缺口不会被自愈。

### 证据（2026-10-24）

- 本机 canonical（`~/Library/Application Support/com.qzq.zpet/state/preferences.json`）：`default-suite` 的 `galleryItems` 只有两条，正好是 `user:upload/avatar-…0q362x` 与 `user:upload/avatar-…g88hv0`；后者的资产 ID 与「Q版流萤」的 `avatar.assetRef` 完全一致。
- 同文件 `receipts`：revision 13 / 14 两次 `suite-field` 提交的 `targetSuiteId` 都是流萤套组，时间戳 `2026-10-24T01:03:59Z` / `01:04:10Z`，与两个 assetId 内嵌的 `Date.now()`（…839416 / …850255）逐一对应 —— 条目是给流萤创建的。
- 最小复现（假 repository + 真实 service，临时测试用后即删）：对非默认套组调用 `setActiveSuiteAvatar()`，成员条目不带 `suiteId` 时默认套组成员数 18 → 19（多出该头像）；同一条目补 `suiteId: "<目标套组>"` 后保持 18。
- 回灌校验：把真实 canonical 经 `parseStoredPetPreferencesCandidate` → `sanitizePetPreferences` 连跑两遍，成员数稳定在 2 / 36 / 34，说明污染一旦落盘不会自愈。
- 与 ZP-2026-0119 的关系：该任务「当前事实」记录过「本轮只核对代码，未复现套组图片泄漏」，本条即当时漏掉的路径。

## 影响面

- 默认套组的图片库、图库计数与套组卡片摘要被外来图片污染。
- 导出串包：`src/suite/pet-suite-package-export.ts` 打包当前套组图库空间的全部非系统素材，默认桌宠导出的 `.zpet` 会带上其他套组的头像。
- 被其他套组引用的条目在本套组被锁成「使用中」，用户无法手动移除（跨套组引用锁定是 ZP-2026-0119 已确认保留的产品行为）。
- 同一 `id` 的成员同时存在于两个套组；按 `id` 的重命名 / 移除只作用于激活套组，容易误操作。

## 已确认口径（2026-10-24，维护者确认）

1. 修 P0 + P1（写路径打标、归属自愈、收窄旧通道、加载时清理残留），并补回归测试。
2. 历史残留按「加载时幂等清理 + 诊断」处理，不等用户手删。
3. 系统成员条目（`createDefaultSystemSuiteGalleryItems()` 产出的 `default-suite-system-*`）被 sanitize 丢弃的问题本轮不动，只登记口径。
4. 独立建任务，不并入 ZP-2026-0119，也不与当前进行中的人设改动混提交。
5. 残留清理只处理「别的套组的头像（成品 / 裁切源）」这一种可判定残留；不做「未被本套组引用就删」的通用收敛，候选替换素材是合法数据。

## 修复方案

### P0-1 写路径打标

- `setActiveSuiteAvatar()` 改用与 `updateSuiteGalleryItemsById()` 同源的写入：成员条目在写入前打上目标 `suiteId`，顶层投影同步为同一批带标签条目。
- 保留现有 `assertCurrent()` 的套组切换保护；不改变裁切交互与资产安装顺序。

### P0-2 归属自愈

- `sanitizeSuite()` 在清洗之后按「归属即所在套组」给成员补 `suiteId`（复用 `normalizeSuiteGalleryItems()` 的语义），使无主条目在规范形态里不可能存在。

### P1-1 收窄旧数据通道

- `attachLegacyGalleryItemsToSuites()` 只在候选**没有 `suiteLibrary`**（真正的 pre-suite-library 旧数据）时才把无 `suiteId` 条目归给默认套组；已有套组库时无主条目不迁移。
- 两条 legacy 用例（`src/state/pet-preferences.test.ts` 中「maps legacy gallery items into the expanded metadata shape」与不接受不安全 src 的用例）都是「只有顶层 `galleryItems`、没有 `suiteLibrary`」的形态，应保持通过。

### P1-2 残留清理

- 在 `sanitizePetPreferences()` 的套组归一化阶段判定并移除：条目是**另一套组**的 `avatar.assetRef` 或 `avatar.source.assetRef`，且本套组没有任何引用（外观 / 动作组 / 材质池 / 本套组头像）指向该资产。
- 幂等；命中时沿用 `SuiteAssetCatalogDiagnostic` 记录诊断（新增诊断码，例如 `foreign-avatar-residue`），便于复盘。
- 保守增强（实现时二选一或叠加）：额外要求 `item.id === item.assetId` 且 `originalImageName` 为 `avatar.png` / `avatar-source.png`。

### 回归测试

- service 级：非默认套组调用 `setActiveSuiteAvatar()` 不改变其他套组的 `galleryItems`（`src/state/pet-preferences-service-operations.test.ts`）。
- 迁移级：无 `suiteLibrary` 的旧数据仍归入默认套组；有 `suiteLibrary` 时无主条目不迁移（`src/state/pet-preferences.test.ts`）。
- 清理级：含外来头像残留的套组经 sanitize 后被移除并产出诊断；合法候选素材不被误删。
- 展示级：`createSuiteScopedGalleryItems()` 的头像隐藏规则只对归属套组生效，跨套组残留不再漏出。
- 现有套组 / 图库 / 导出测试全绿。

## 实施顺序

1. P0-1 写路径打标 + service 级回归（先让「不再产生新泄漏」成立）。
2. P1-1 收窄通道 + 迁移级回归（让无主条目不再被判给默认套组）。
3. P0-2 归属自愈（让存量无主条目归位）。
4. P1-2 残留清理 + 诊断（清掉已经写进错误套组的成员）。
5. 同步长期文档（图库空间 / 套组包边界）与 ZP-2026-0119、ZP-2026-0126 的引用关系，跑 `npm test`、`npm run build`、`npm run docs:check`。

## 本机数据修复（一次性，不进代码）

- 先备份 `state/preferences.json` 与 `preferences.last-good.json`（含 revision watermark），放到 Git 忽略的备份目录。
- 依赖 P1-2 的清理在下次启动时自动生效；执行后复查 canonical：默认套组不再含 `user:upload/avatar-*` 成员，流萤套组仍保留头像与成员。
- 不删除 `pet-images/` 下的资产文件；`user:upload/avatar-…0q362x` 在修复后仅作为流萤套组的候选素材存在。

## 验收标准

- 给任意非默认套组保存头像后，其他套组的 `galleryItems` 不新增条目；默认套组图库不再出现外来头像。
- 已有残留经一次加载后清除，默认套组的图库、套组卡片计数与 `.zpet` 导出不再包含外来头像资产。
- 无 `suiteLibrary` 的 legacy 数据仍能迁移进默认套组。
- 头像裁切保存、头像清除、图库上传 / 移除、套组导入导出行为不变。
- `npm test`、`npm run build`、`npm run docs:check` 通过。

## 非目标

- 不改变跨套组引用锁定规则（ZP-2026-0119 已确认保留）。
- 不修默认套组系统成员条目被 sanitize 丢弃的问题（见「已知口径」，另立任务）。
- 不做「未被引用即清理」的通用图库收敛，不引入图库回收站或撤销。
- 不退役顶层 `galleryItems` / `localAppState.galleryItems` 投影通道。
- `PetGalleryItem.suiteId` 必填化，以及把「必需双重驻留字段」纳入 `src/state/pet-suite-owned-projections.ts` 的编译期护栏（本轮 P2 之外的收敛项）另立任务。

## 风险与回滚

- 残留清理规则过宽会删掉合法候选素材：用「另一套组头像 + 本套组零引用」双条件限制，并在诊断中记录被移除的 `assetId`；必要时先以「只记诊断」灰度一轮再打开清理。
- 归属自愈会改写存量条目的 `suiteId` 字段：写入前备份 canonical，异常可回滚到备份；该字段只影响归属判定，不参与运行时解析。
- 收窄旧通道会改变无主条目的历史行为：以两条 legacy 用例加一次真实旧数据回灌作为验证。

## 当前事实与入口

| 领域 | 事实 | 入口 |
| --- | --- | --- |
| 头像保存链路 | 裁切 → 安装 user asset → `setActiveSuiteAvatar(avatar, items)`；当前成员条目缺 `suiteId` | `src/console/traits-panel.ts`、`src/state/pet-preferences-service-operations.ts` |
| 图库写入助手 | `updateActiveSuiteGalleryItems()` / `updateSuiteGalleryItemsById()` 会打 `suiteId`，是正确写法 | `src/state/pet-preferences-service-state.ts`、`src/state/pet-preferences-service-operations.ts` |
| 顶层投影 | `updateActiveSuite()` 把补丁同时摊到顶层 `galleryItems` | `src/state/pet-preferences-service-state.ts` |
| 旧数据通道 | 无 `suiteId` 条目判给 `DEFAULT_PET_SUITE_ID`，每次提交与加载都跑 | `src/state/pet-preferences-suite-library.ts`、`src/state/pet-preferences-migration.ts` |
| 条目清洗 | 原样保留无标签成员；系统模板成员因无 `system:` 前缀且 `src` 为空被丢弃 | `src/state/pet-preferences-sanitizers.ts`、`src/state/pet-system-suite-template.ts` |
| 引用统计与锁定 | 全库范围统计，外来引用会把本套组条目锁成「使用中」 | `src/gallery/pet-gallery-usage.ts`、`src/console/panels.ts` |
| 导出 | 打包当前套组图库空间的全部非系统素材 | `src/suite/pet-suite-package-export.ts` |
| 展示过滤 | 头像成品 / 裁切源只在归属套组隐藏 | `src/console/panels.ts`（`createSuiteScopedGalleryItems`） |

## 相关任务与文档

- [ZP-2026-0119 图片库资产管理重设计与批量操作](../doing/ZP-2026-0119-gallery-batch-operations.md)（已确认保留跨套组引用锁定；其验收项「套组图库成员独立」被本条违反）
- [ZP-2026-0126 图库隐藏头像衍生资产并默认展示全部来源](../ready/ZP-2026-0126-gallery-hide-avatar-derived-assets.md)（头像成员写入属其依赖前提，本条修的是归属标签缺失）
- [ZP-2026-0071 套组头像裁切与可移植](../done/ZP-2026-0071-suite-avatar-crop-and-portability.md)（头像成员写入链路的来源）
- [ZP-2026-0079 套组人设跨套组污染修复](../done/ZP-2026-0079-suite-persona-projection-leak-repair.md)（同类跨套组污染的先例与本机数据修复做法）
- [套组图库空间](../../architecture/state/pet-suite-gallery-space.done.md)
- [套组包与素材存储](../../architecture/assets/pet-suite-package-and-asset-store.done.md)

## 已知口径登记（本轮不修）

- `createDefaultSystemSuiteGalleryItems()` 产出的成员是 `assetId: 'default-pet/<slot>'` + `src: ''` + 无 `assetRef`，`sanitizeGalleryItems()` 会整批丢弃，只有成员数组为空时由 `sanitizeSuite()` 重新 backfill。因此默认套组持久化的系统成员实际为空；控制台的「系统」来源不依赖它（`src/console/app-rendering.ts` 只对默认套组按注册表渲染），影响集中在图库计数与导出内容。需要改变时另立任务，并同步 [套组图库空间](../../architecture/state/pet-suite-gallery-space.done.md) 的成员口径。
