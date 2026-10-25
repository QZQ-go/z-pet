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

2026-10-24：根因定位、代码修复、回归测试与本机数据修复同轮完成。写路径打标、归属自愈、旧数据通道收窄与「显式证据 + raw snapshot CAS 提交」的残留修复均已落地；本机两条已核对残留通过本地精确清单清除，回执见「收尾记录」。原始取证与备份保存在 Git 忽略的 `local/preferences-repair-backup/`，私有资产 ID 未进入运行时代码或 Git。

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

### 审阅复核（2026-10-24）

- 本机 canonical 只读复核：`…0q362x` 同时保留在默认套组与流萤套组，但已不被任何当前头像 / 裁切源引用；`…g88hv0` 才是流萤当前头像。仅检查当前 `avatar` 会漏掉第一条，清除头像后也会失去同类判断线索。
- 真实 service 反例：复制带自定义头像的套组，再清除副本头像，副本合法保留的候选素材仍满足原清理双条件；即使同时要求 `item.id === item.assetId`、`originalImageName === 'avatar.png'`，也会误删。当前产品明确允许复制后独立拥有同一底层资产的成员关系。
- 启动链路反例：用既有重复成员归一化验证 `withInstalledAssetRefResolution()` → mount → `convergeSuiteGalleryCatalog()`；传入 `installedAssetRegistry: {}` 时，内存成员由 2 条变 1 条，原始持久化快照仍为 2 条，commit 次数为 0，`duplicate-membership` 诊断也未传出。这证明「sanitize 已修复」不能替代持久化验收；不是新残留清理实现已通过验证。
- 审阅时用 `npx vitest run` 执行 `src/state/pet-preferences-service-operations.test.ts`、`src/state/pet-preferences-bootstrap.test.ts`、`src/state/pet-suite-asset-catalog.test.ts` 及临时反例文件，共 4 个文件、39 项通过，其中 3 项为上述反例验证。临时文件名为 `zp0144-review-probe.test.ts`，已删除，不作为可重放入口；实现时须把对应场景转成正式回归测试。

## 影响面

- 默认套组的图片库、图库计数与套组卡片摘要被外来图片污染。
- 导出串包：`src/suite/pet-suite-package-export.ts` 打包当前套组图库空间的全部非系统素材，默认桌宠导出的 `.zpet` 会带上其他套组的头像。
- 被其他套组引用的条目在本套组被锁成「使用中」，用户无法手动移除（跨套组引用锁定是 ZP-2026-0119 已确认保留的产品行为）。
- 同一 `id` 的成员同时存在于两个套组；按 `id` 的重命名 / 移除只作用于激活套组，容易误操作。

## 已确认口径（2026-10-24，维护者确认）

1. 修 P0 + P1（写路径打标、归属自愈、收窄旧通道、加载时清理残留），并补回归测试。
2. 历史残留按「有污染证据的修复计划 + 加载时幂等提交 + 诊断」处理，不要求用户在图库手删。没有可靠归属证据时仅输出疑似诊断，不能把候选匹配当作删除授权。
3. 系统成员条目（`createDefaultSystemSuiteGalleryItems()` 产出的 `default-suite-system-*`）被 sanitize 丢弃的问题本轮不动，只登记口径。
4. 独立建任务，不并入 ZP-2026-0119，也不与当前进行中的人设改动混提交。
5. 残留清理只处理已证明被错误写入的头像成品 / 裁切源成员，包括已更换或清除的历史头像。跨套组共享 asset ref、当前头像用途、文件名、无动作引用都不能单独证明污染；复制、导入和明确加入的候选素材必须保留。
6. 本机两条残留使用本地、经核对的精确修复清单；完整私有资产 ID、原始 canonical 与备份不进入运行时代码或 Git。通用代码负责校验、提交和诊断，不内置本机白名单。

## 修复方案

### P0-1 写路径打标

- `setActiveSuiteAvatar()` 改用与 `updateSuiteGalleryItemsById()` 同源的写入：成员条目在写入前打上目标 `suiteId`，顶层投影同步为同一批带标签条目。
- 保留现有 `assertCurrent()` 的套组切换保护；不改变裁切交互与资产安装顺序。

### P0-2 归属自愈

- `sanitizeSuite()` 在清洗之后按「归属即所在套组」给成员补 `suiteId`（复用 `normalizeSuiteGalleryItems()` 的语义）。真正 legacy 条目在随后迁入套组时也必须打标，最终规范形态不得有无主成员；迁移测试同步断言标签，不把旧的缺字段断言当作兼容要求。
- 归属补标只规范已有成员，不证明历史写入正确；污染证据与修复计划必须基于补标前的原始持久化快照建立。

### P1-1 收窄旧数据通道

- `attachLegacyGalleryItemsToSuites()` 只在候选**没有 `suiteLibrary`**（真正的 pre-suite-library 旧数据）时才把无 `suiteId` 条目归给默认套组；已有套组库时无主条目不迁移。
- 两条 legacy 用例（`src/state/pet-preferences.test.ts` 中「maps legacy gallery items into the expanded metadata shape」与不接受不安全 src 的用例）都是「只有顶层 `galleryItems`、没有 `suiteLibrary`」的形态；迁移内容及安全过滤应保持兼容，期望值同步加入归属标签。

### P1-2 有证据的残留修复与持久化

#### 候选发现与删除条件

- 「另一套组当前头像 / 裁切源」「`user:upload/avatar-*`」「`id === assetId`」「头像文件名」只用于发现候选和诊断，不构成自动删除条件。不能因为别的套组使用了某资产，就撤销本套组合法 membership。
- 修复计划必须逐条携带 `contaminatedSuiteId`、`ownerSuiteId`、`itemId`、完整 `assetRef` 和可追溯的 `evidenceId`，并绑定取证时的 revision 与目标成员前置条件。本缺陷已证实的错误目的地是 `default-suite`；其他套组不能套用同一删除规则。
- 可执行证据为：保留的前后快照 / 明确操作记录能证明该成员由错误路径新增，或本机取证后显式确认的精确修复清单。仅有 `suite-field` 回执时间与资产时间戳相近、同一资产出现在两套组、某条目的 `suiteId` 不一致，都不作为通用自动推断依据；回执可能过期且不含完整变更正文。
- 应用计划时重新验证：错误目的套组及成员仍匹配、真实归属套组仍拥有同一资产、本套组无外观 / 动作组（含 V2）/ 材质池及封面 / 头像 / 裁切源引用。复用 `collectSuiteAssetRefs()` 并排除 gallery membership 本身；旧 `src` 引用无法可靠排除时保守跳过。成员已被删除视为幂等完成，证据或前置条件失效则保留并诊断。
- 已更换 / 清除的历史头像按相同精确证据清理，不要求仍被任一当前 `avatar` 引用。不删除源套组候选成员或底层文件；没有证据的疑似成员保持原样。

#### 原始快照、CAS 与发布顺序

- 将修复规划写成纯函数，返回 `nextPreferences`、明确的成员变更和 `SuiteAssetCatalogDiagnostic[]`；读取 `sanitizePetPreferences()` 时不得静默执行破坏性清理，也不得丢弃待提交变更与诊断。修复计划缺省为空，不因命中启发式规则自行生成已确认计划。
- 启动修复接入 `pet-preferences-bootstrap.ts` 的 convergence 流程，保留 raw repository 边界：以**未经 `withInstalledAssetRefResolution()` 清洗的持久化 snapshot + revision**规划并比较差异，再经 repository 的 CAS 提交。不能用已修复的内存投影作差异基线；不为修复整库覆盖 runtime `src` 等派生缓存。
- 修复差异仅包含经过验证的成员移除与必要的 active-suite 投影同步；顶层 `galleryItems`、`localAppState.galleryItems` 按修复后的 active suite 重建，防止兼容通道再导入错误目的套组残留。不能按 assetId 全局过滤：当真实归属套组激活时，同一资产在其投影中必须保留。保留其他套组、候选素材和无关配置。
- 只有收到 `committed` / `already-committed` 并重新读取确认后，才发布已修复快照与成功诊断。提交失败保留最后已提交状态；revision 冲突时读取最新 raw snapshot，重新校验目标和引用，保留并发修改。未知提交结果沿用 repository 的 operationId 幂等协议核对，不重复删改。
- 诊断区分疑似、计划、成功移除、前置条件失效和提交失败；可扩展 `SuiteAssetCatalogDiagnostic` 码，但必须显式传到 bootstrap 的 `onDiagnostic`，包含套组、成员、assetId；已确认计划另附 evidenceId 与提交结果 / revision，不记录图片正文或私有绝对路径。重复启动允许仍有疑似诊断，但不得重复提交已完成修复或再次报告成功移除。

### 回归测试

- service 级：非默认套组连续保存两次头像、清除头像，都不改变其他套组的 `galleryItems`；成品、裁切源与投影均带目标 `suiteId`（`src/state/pet-preferences-service-operations.test.ts`）。
- 迁移级：无 `suiteLibrary` 的旧数据仍归入默认套组并补标；有 `suiteLibrary` 时无主条目不迁移；重复 sanitize 保持成员与归属稳定（`src/state/pet-preferences.test.ts`）。
- 保护级：复制带头像的套组后清除 / 更换副本头像，保留双方候选成员；合法共享候选即使满足头像命名与 ID 特征也不删除；疑似但无证据、来源套组已删除、前置条件变化或本套组仍有引用的条目不删除。
- 清理级：使用脱敏夹具覆盖「第一次头像已被第二次替换」「头像已清除」「裁切源已更换」；有精确证据时移除错误套组残留并保留真实归属成员，没有证据时只诊断。不能只测试当前头像单次保存。
- bootstrap / repository 级：传入真实形态的 raw snapshot 和 `installedAssetRegistry: {}`；首次启动修复并提交 canonical、同步投影、发出成功诊断；重新创建 service 再启动不重复提交。另测提交失败、revision 冲突期间新增引用 / 修改无关字段、未知提交结果与诊断传递（`src/state/pet-preferences-bootstrap.test.ts`）。断言持久化内容与回执，不能只断言内存快照。
- 展示 / 导出级：从重新加载的已修复 canonical 检查默认套组图库、卡片计数和 `.zpet` 资产清单，排除当前与历史残留；确认源套组候选仍可导出。`createSuiteScopedGalleryItems()` 只隐藏本套组当前头像派生资产，不扩展为全库隐藏来掩盖污染。
- 现有套组 / 图库 / 导出测试全绿。

## 实施顺序

1. P0-1 写路径打标 + service 级回归（先让「不再产生新泄漏」成立）。
2. P1-1 收窄通道 + 迁移级回归（让无主条目不再被判给默认套组）。
3. P0-2 归属自愈（让存量无主条目归位）。
4. P1-2 纯函数规划、证据校验与候选保护回归；再接 raw repository 的启动 CAS 提交、诊断与失败 / 并发 / 重启回归。
5. 按下节完成本机备份、精确计划 dry-run 和显式提交，重新加载 canonical 与导出结果取证。
6. 同步长期文档（图库空间 / 套组包边界）与 ZP-2026-0119、ZP-2026-0126 的引用关系，跑 `npm test`、`npm run build`、`npm run docs:check`。

## 本机数据修复（一次性，私有清单不入库）

1. 执行前暂停本机编辑并备份 `state/preferences.json`、`state/preferences.last-good.json` 与 revision watermark 文件，放到 Git 忽略的本地备份目录；记录取证 revision、文件校验值及可恢复位置。备份原文不入 Git。
2. 根据已复核的 canonical、revision 13 / 14 回执及成员对应关系建立显式本地修复清单，分别指定默认套组中的 `…0q362x`、`…g88hv0`，真实归属为流萤套组；执行清单使用完整 ID，不能用通配符或时间戳近似匹配。旧头像 `…0q362x` 必须独立列入，不依赖当前头像反查。
3. 通过显式维护入口提供该清单，先 dry-run 验证默认套组将恰好移除这两条、流萤两条成员仍在、其他成员和引用不变。通用应用不自动发现或信任任意本地文件；若当前数据与取证前置条件不符，停止该条修复并重新取证。
4. 以 P1-2 同一规划 / 提交路径处理，校验最新 revision 后 CAS 提交并保留回执与诊断；不用直接覆盖 JSON 的方式绕过 repository。加载流程只有收到这份已确认清单才自动执行对应删除，不能把一次普通重启视为已经完成修复。
5. 重新读取 canonical 并重启复核：默认套组不再含这两条已证实残留，流萤仍保留当前头像、裁切源和旧头像候选；图库计数 / 导出不含错误成员，第二次启动不再产生修复提交。
6. 不删除 `pet-images/` 下的资产文件。归档脱敏修复结果、提交 revision、精确变更数量和回执关联；私有清单留在本地备份中，不硬编码到运行时。

## 验收标准

- 给任意非默认套组保存头像后，其他套组的 `galleryItems` 不新增条目；默认套组图库不再出现外来头像。
- 已确认计划中的当前 / 历史残留在首次修复启动经 CAS 落盘后清除；本机两条残留均被处理，默认套组图库、卡片计数与 `.zpet` 导出不再包含它们。重新读取 canonical 验证，第二次启动无重复修复提交。
- 没有污染证据时只诊断、不删除；复制 / 导入产生的合法共享成员及未使用候选素材不变。源套组仍保留历史头像候选。
- 修复成功诊断可关联到持久化 revision；失败不发布成功状态，冲突重新校验并保留并发更新；顶层与 `localAppState` 投影不回灌已删除残留。
- 无 `suiteLibrary` 的 legacy 数据仍能迁移进默认套组。
- 头像裁切保存、头像清除、图库上传 / 移除、套组导入导出行为不变。
- `npm test`、`npm run build`、`npm run docs:check` 通过。

## 非目标

- 不改变跨套组引用锁定规则（ZP-2026-0119 已确认保留）。
- 不修默认套组系统成员条目被 sanitize 丢弃的问题（见「已知口径」，另立任务）。
- 不做「未被引用即清理」的通用图库收敛，不引入图库回收站或撤销。
- 不根据跨套组共享引用、命名或时间戳推断唯一资产归属；不自动清理证据不足的历史成员，不在运行时代码内置本机资产白名单。
- 不退役顶层 `galleryItems` / `localAppState.galleryItems` 投影通道。
- `PetGalleryItem.suiteId` 必填化，以及把「必需双重驻留字段」纳入 `src/state/pet-suite-owned-projections.ts` 的编译期护栏（本轮 P2 之外的收敛项）另立任务。

## 风险与回滚

- 误删合法候选是主要风险：严格依赖逐条证据和最新快照前置条件，不以当前用途推断归属；缺少证据始终只诊断。复制后换 / 清头像必须作为反例门禁。
- 读取投影可能吞掉修复差异与诊断：保留 raw snapshot，单独传递规划结果与诊断；以持久化快照、提交回执和二次启动验收，不能用界面暂时干净替代。
- 修复 / 补标异常时，停止后续修复，以备份构造显式恢复提交并重新验证；保留 revision watermark 单调性，不在应用运行时直接回拷旧 JSON 或降低 revision。资产文件始终保留，便于恢复成员。
- 证据回执可能过期或无法唯一对应资产：本机已核对结果保留精确清单与证据摘要；其他历史数据缺证时保留成员，不扩大规则追求自动清零。
- 收窄旧通道会改变无主条目的历史行为：以两条 legacy 用例加一次真实旧数据回灌作为验证。

## 当前事实与入口

| 领域 | 事实 | 入口 |
| --- | --- | --- |
| 头像保存链路 | 裁切 → 安装 user asset → `setActiveSuiteAvatar(avatar, items)`；当前成员条目缺 `suiteId` | `src/console/traits-panel.ts`、`src/state/pet-preferences-service-operations.ts` |
| 图库写入助手 | `updateActiveSuiteGalleryItems()` / `updateSuiteGalleryItemsById()` 会打 `suiteId`，是正确写法 | `src/state/pet-preferences-service-state.ts`、`src/state/pet-preferences-service-operations.ts` |
| 顶层投影 | `updateActiveSuite()` 把补丁同时摊到顶层 `galleryItems` | `src/state/pet-preferences-service-state.ts` |
| 旧数据通道 | 无 `suiteId` 条目判给 `DEFAULT_PET_SUITE_ID`，每次提交与加载都跑 | `src/state/pet-preferences-suite-library.ts`、`src/state/pet-preferences-migration.ts` |
| 条目清洗 | 原样保留无标签成员；系统模板成员因无 `system:` 前缀且 `src` 为空被丢弃 | `src/state/pet-preferences-sanitizers.ts`、`src/state/pet-system-suite-template.ts` |
| 启动读取 | `withInstalledAssetRefResolution()` 先 sanitize 内存投影，不改 envelope；后续 convergence 不能据此证明磁盘已修复 | `src/state/pet-preferences-bootstrap.ts` |
| 归一化诊断 | migration 当前只取 `galleryItems`，忽略 diagnostics；bootstrap 另一次 normalize 才转发诊断 | `src/state/pet-preferences-migration.ts`、`src/state/pet-suite-asset-catalog.ts`、`src/state/pet-preferences-bootstrap.ts` |
| 引用统计与锁定 | 全库范围统计，外来引用会把本套组条目锁成「使用中」 | `src/gallery/pet-gallery-usage.ts`、`src/console/panels.ts` |
| 导出 | 打包当前套组图库空间的全部非系统素材 | `src/suite/pet-suite-package-export.ts` |
| 展示过滤 | 头像成品 / 裁切源只在归属套组隐藏 | `src/console/panels.ts`（`createSuiteScopedGalleryItems`） |

## 相关任务与文档

- [ZP-2026-0119 图片库资产管理重设计与批量操作](../verifying/ZP-2026-0119-gallery-batch-operations.md)（已确认保留跨套组引用锁定；其验收项「套组图库成员独立」被本条违反）
- [ZP-2026-0126 图库隐藏头像衍生资产并默认展示全部来源](../ready/ZP-2026-0126-gallery-hide-avatar-derived-assets.md)（头像成员写入属其依赖前提，本条修的是归属标签缺失）
- [ZP-2026-0071 套组头像裁切与可移植](../done/ZP-2026-0071-suite-avatar-crop-and-portability.md)（头像成员写入链路的来源）
- [ZP-2026-0079 套组人设跨套组污染修复](../done/ZP-2026-0079-suite-persona-projection-leak-repair.md)（同类跨套组污染的先例与本机数据修复做法）
- [套组图库空间](../../architecture/state/pet-suite-gallery-space.done.md)
- [套组包与素材存储](../../architecture/assets/pet-suite-package-and-asset-store.done.md)

## 已知口径登记（本轮不修）

- `createDefaultSystemSuiteGalleryItems()` 产出的成员是 `assetId: 'default-pet/<slot>'` + `src: ''` + 无 `assetRef`，`sanitizeGalleryItems()` 会整批丢弃，只有成员数组为空时由 `sanitizeSuite()` 重新 backfill。因此默认套组持久化的系统成员实际为空；控制台的「系统」来源不依赖它（`src/console/app-rendering.ts` 只对默认套组按注册表渲染），影响集中在图库计数与导出内容。需要改变时另立任务，并同步 [套组图库空间](../../architecture/state/pet-suite-gallery-space.done.md) 的成员口径。

## 收尾记录

2026-10-24：实现与验收同轮完成。

代码变更：

- `src/state/pet-preferences-service-operations.ts`：`setActiveSuiteAvatar()` 改经 `updateActiveSuiteGalleryItems()` 写入头像成品 / 裁切源成员，成员打上目标 `suiteId`，顶层与 `localAppState` 投影同步为同一批带标签成员。
- `src/state/pet-preferences-suite-library.ts`：`sanitizeSuite()` 用 `normalizeSuiteGalleryItems()` 按「归属即所在套组」补标；`attachLegacyGalleryItemsToSuites()` 只在候选没有 `suiteLibrary` 时把无主条目迁移进默认套组，迁移成员同时补标。
- `src/state/pet-preferences-migration.ts`：`sanitizePetPreferences()` 据候选是否存在 `suiteLibrary` 决定是否开放旧通道。
- `src/state/pet-suite-gallery-contamination-repair.ts`：纯函数规划（逐条证据、重新校验归属与引用、投影重建）、疑似诊断与稳定提交身份。
- `src/state/pet-preferences-bootstrap.ts`：`suiteGalleryRepairPlan` 选项；在 `convergeSuiteGalleryCatalog()` 之前用 raw repository 快照规划、CAS 提交、reload 回读确认后才发布成功诊断；每次启动输出疑似诊断；`commit-outcome-unknown` 用同一 operationId 重试。
- `src/state/pet-suite-asset-catalog.ts`：扩展修复用诊断码与套组 / 成员 / 证据 / revision 字段。

回归测试（`npm test` 4903 通过 / 1 skipped）：

- service 级：非默认套组连续保存两次头像、清除头像都不改变其他套组；成品、裁切源与投影均带目标 `suiteId`；复制套组后清除副本头像保留双方候选。
- 迁移级：无 `suiteLibrary` 的旧数据仍归入默认套组并补标；空 `suiteLibrary`（`{ suites: [] }`）同样迁移；有可用套组库时无主条目不迁移；重复 sanitize 成员与归属稳定。
- 规划 / 保护级：有证据移除错误套组残留并保留真实归属成员；历史头像、已清除头像、已更换裁切源都能按证据清理；来源套组已删除、前置条件变化、本套组仍有外观 / 动作 / src-only 引用时不删除；无证据只诊断；同一资产在 active 归属套组投影中保留。
- bootstrap / repository 级：`installedAssetRegistry: {}` + 真实形态 raw snapshot 首次启动修复并提交，第二次启动不重复提交；提交失败保留原快照；revision 冲突后重新校验并保留并发字段与新增引用；未知提交结果同 operationId 取得回执；诊断经 `onDiagnostic` 传出。
- 展示 / 导出级：污染状态下默认套组导出会带上残留，修复并重新加载后默认套组图库、卡片计数与 `.zpet` 资产清单不再包含；源套组仍可导出当前与历史头像候选；`createSuiteScopedGalleryItems()` 仍只隐藏本套组当前头像派生资产。

本机数据修复（一次性，私有清单不入库）：

- 备份：`local/preferences-repair-backup/zp0144-20261024T134504/`（canonical、last-good、revision watermark 与 `SHA256SUMS`），备份原文未入 Git。
- 取证：canonical revision 23；`default-suite` 只有两条成员，均为 `user:upload/avatar-*`，且同时存在于「Q版流萤」（`suite-74f27414…`）的图库；流萤当前头像是其中较新一条，另一条为历史头像。默认套组没有外观 / 动作 / 材质引用这两条资产。
- 提交：显式清单（完整 assetId，逐条带 `evidenceId`、目的套组、归属套组与取证 revision）经 `local/repair/zp0144-repair.ts` 以 repository engine 的 CAS 提交（同一 envelope / 回执 / watermark 语义，不直接覆盖 JSON）。revision 23 → 24，回执 `suite-gallery-repair:fnv1a64:46c2d3f26b0eca8f`（`library-restore`）。
- 复核：默认套组图库、顶层与 `localAppState` 投影为 0 条；「Q版流萤」保留 36 条成员（含两条头像候选）与当前头像 / 裁切源；`pet-images/` 资产文件未删除。再次执行同一清单只报 `already-absent`，确认无第二次提交。

门禁：`npm test`、`npm run build`、`npm run docs:check` 通过。

长期事实回填：[套组图库空间](../../architecture/state/pet-suite-gallery-space.done.md) 增加成员归属与残留修复口径；[套组包与素材存储](../../architecture/assets/pet-suite-package-and-asset-store.done.md) 注明导出不做跨套组过滤。ZP-2026-0119、ZP-2026-0126 已添加反向引用。

风险提示：修复通过离线脚本写入 canonical，运行中的旧 WebView 不会收到 revision 事件；它在下次提交时会遇到 CAS 冲突并 reload 到修复后快照，界面在重启或下次冲突重载后反映修复。
