ID: ZP-2026-0122
Kind: maintenance
Priority: P1
Title: 套组图库资产目录收敛与孤立引用迁移
Owner: qzq
Created: 2026-10-12
Updated: 2026-10-13
Scope: suite-assets, gallery, preferences, package, migration
Source: user-request
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: ZP-2026-0066, ZP-2026-0109.5, ZP-2026-0119, docs/architecture/state/pet-suite-gallery-space.done.md, docs/architecture/assets/pet-suite-package-and-asset-store.done.md

# 套组图库资产目录收敛与孤立引用迁移

## 当前交接摘要

已在独立工作树完成实现。Phase 0–1 已加入 suite 目录收敛函数、稳定引用与兼容字段扫描、缺失 bytes 诊断、偏好 sanitize 集成及一次性 bootstrap CAS convergence；Phase 2 已覆盖上传、动作选择、头像裁切与 inline migration；Phase 3 已统一 gallery usage / asset-store GC 的 avatar、V2 material、legacy cover 和兼容动作引用保护；Phase 4 已完成部分 gallery manifest 与安装 payload 的 union；长期架构文档已回填。新写入通过 canonical ref-first membership，旧 source-only / orphan 数据保留诊断并在兼容路径修复。

本任务中的“图库成为唯一图片资产事实”指：**在一个 suite 内，所有可持久化的 user / imported 图片必须有且只有一个 suite gallery membership，所有外观、动作、头像引用只能指向该 membership 的稳定资产身份**。文件字节仍归 Installed Asset Store，内置素材身份仍归 built-in registry；图库不替代这两个底层职责。

## 目标

- 建立 suite-scoped `SuiteAssetCatalog` 契约。短期可继续序列化 `PetSuite.galleryItems`，但图库条目必须承载稳定的 `SuiteAssetRef`（现有可选 `assetId` 需要收敛），展示名称、排序和预览元数据与资产身份同属该条目。
- 使 `appearanceRefs`、V2 `actionGroups[].visual.materialPool`、V2 / legacy cover、avatar 及仍受支持的兼容动作字段只能引用当前 suite catalog 中存在的资产。
- 统一上传、导入、Hatch 安装、动作素材选择、头像裁切和修复路径：先登记 / upsert suite gallery asset，再写业务引用。
- 启动、偏好提交、导入和导出都经过同一套完整性校验；旧数据的孤立引用通过幂等迁移补齐 membership 或形成可重试诊断，不能静默丢弃。
- 让图库显示、动作素材选择、删除锁定和 asset-store GC 使用同一份引用枚举，消除当前 avatar / legacy cover 等路径的保护不一致。

## 当前事实与证据入口

- `PetSuite` 同时持有 `galleryItems`、`appearanceRefs`、`actionGroupsV2`、兼容动作字段和 `avatar`；`PetGalleryItem.assetId` 仍可缺失：[`src/state/pet-preferences-types.ts`](../../../src/state/pet-preferences-types.ts)。
- 动作 picker 从 suite gallery 开始，但会把不在图库的 user appearance ref 合成为临时条目；这条 fallback 在 [`src/console/action-editor-gallery-catalog-adapter.ts`](../../../src/console/action-editor-gallery-catalog-adapter.ts) 明确写出。动作素材写入也没有先追加 gallery membership：[`src/console/action-editor-panel.ts`](../../../src/console/action-editor-panel.ts)、[`src/console/action-editor-create-group-panel.ts`](../../../src/console/action-editor-create-group-panel.ts)。
- 所有正常偏好 mutation 的共同提交边界是 `recompute → createPetPreferencesSaveCandidate → sanitizePetPreferences → createStoredPetPreferencesValue → repository CAS`：[`src/state/pet-preferences-service-operations.ts`](../../../src/state/pet-preferences-service-operations.ts)。目录完整性应在最终 canonical suite 组装后校验，不能下沉到 Rust CAS。
- 当前 package export 会独立收集 appearance / action refs，所以“缺 gallery 条目”不会让现有重新导出自动丢图；专门的回归测试见 [`src/suite/pet-suite-package-export.test.ts`](../../../src/suite/pet-suite-package-export.test.ts)。这条补收逻辑应保留为旧数据兼容路径，并在新 canonical 数据上变成异常诊断。
- package import 目前只有在 manifest 完全没有 gallery items 时才从已安装 payload 合成图库；manifest 已有部分条目、但另有 appearance / V2 action / avatar 引用的资产仍会留在图库之外。新导入必须对 manifest membership 与所有重写后的非 system refs 做 union。
- gallery 删除锁定由 [`src/gallery/pet-gallery-usage.ts`](../../../src/gallery/pet-gallery-usage.ts) 计算，asset-store GC 由 [`src/asset-store/pet-app-data-asset-store.ts`](../../../src/asset-store/pet-app-data-asset-store.ts) 计算，两者当前覆盖范围不一致：gallery usage 未纳入 avatar / avatar source 和 legacy `coverAssetRef`；GC 虽统计 avatar，却没有完整扫描 V2 material refs、legacy group `assetRef` 和 V2 / legacy cover。V2-only user asset 在迁移完成前存在被 GC 误判为孤儿的风险。
- 长期边界文档已经把 suite gallery 定义为套组 membership，但仍把“被引用但没有图库条目”的补收写成迁移期要求：[`docs/architecture/state/pet-suite-gallery-space.done.md`](../../architecture/state/pet-suite-gallery-space.done.md)、[`docs/architecture/assets/pet-suite-package-and-asset-store.done.md`](../../architecture/assets/pet-suite-package-and-asset-store.done.md)。
- 鲸鱼娘案例记录在 [`docs/records/2026/2026-10/2026-10-05.md`](../../records/2026/2026-10/2026-10-05.md) 和 [`ZP-2026-0066`](../invalid/ZP-2026-0066-whale-chan-diff-frames-zpet.md)：`feedback-thinking` 已安装并被动作 / 外观引用，但当前 suite galleryItems 没有对应条目。

## 目标数据契约

### 目录与底层存储的边界

建议先把现有 `PetSuite.galleryItems` 收敛为目录的持久化形状，避免新增第二份平行 catalog：

```text
Suite gallery asset record
  stable SuiteAssetRef (required for persisted user/imported items)
  gallery metadata: id / name / original name / ordering / suite id
  resolved source: optional cache, rebuilt from Installed Asset Store

Installed Asset Store: bytes, mime, path, size, resolved local asset URL
Built-in Asset Registry: system asset identity and bundled source
```

`src`、绝对路径和 data URL 只能是运行时 / 迁移输入或可重建缓存，不能继续作为 user asset 的身份。system ref 仍由 built-in registry 校验；system gallery item 可以作为套组候选，但不复制 bundle 文件。

### 必须成立的 invariant

1. 每个 suite 内，每个持久化 user / imported `assetId` 至多有一个 gallery record；被 appearance、avatar、V2 material、V2 / legacy cover 或兼容动作字段引用的资产必须恰好有一个 record。
2. gallery 可以包含尚未被引用、但作者明确加入的候选素材。
3. 每个 persisted user ref 都能在 Installed Asset Store 找到 bytes；找不到时保留原引用和业务状态，记录 `asset-ref-missing` 诊断，不伪造 gallery source、不静默清空动作。
4. `actionGroupsV2` 是动作语义的 canonical 输入；legacy `actionGroups`、`createdActionGroups` 和 legacy pools 只在 V2 缺失时作为迁移输入，不能覆盖有效 V2。
5. top-level `galleryItems` 和 `localAppState.galleryItems` 只能是 active suite projection / 旧数据输入，不得绕过 `suiteLibrary.suites[]` 写入事实。
6. 运行时只消费解析后的 ref / URL snapshot，不读取 gallery membership；gallery 完整性校验位于 TS canonical codec 和 preferences service 提交边界。

## 分阶段开发计划

### Phase 0：契约、fixture 和迁移报告（先行）

状态：完成。`SuiteAssetRef`、`collectSuiteAssetRefs`、`normalizeSuiteGalleryCatalog` 与幂等 / missing-bytes / source-only diagnostics 已落地。

- 在 `pet-preferences-types.ts` 固化 ref-first 的 gallery record 类型；先兼容读取旧的 `assetId? + src`，新写入要求 user / imported 记录拥有稳定 ref。决定是否以可选 `assetCatalogSchemaVersion: 1` 标记迁移，不复用 preferences envelope 或 `.zpet` version。
- 新增纯函数 `collectSuiteAssetRefs` / `normalizeSuiteGalleryCatalog`（名称可按现有模块调整），集中扫描最终 canonical suite 的 appearance、V2 groups、avatar、cover、兼容字段和 gallery，报告 duplicate、missing membership、missing bytes、source-only legacy。
- 明确 diagnostics 结构和幂等规则：同一个 asset ref 只补一次；补出的条目保留现有 `userImageName` / `originalImageName`，无元数据时使用可解释的 slot / asset basename；不能解出 bytes 的项只记录 violation。
- 以鲸鱼娘 `feedback-thinking`、V2-only、avatar-only、legacy cover-only、system ref、URL-only gallery 和缺失 bytes 建立 fixture，先证明 normalize 前后业务行为不变。

### Phase 1：canonical sanitize、启动收敛和 CAS 写入边界

状态：完成。最终 suite sanitize 会归一化 membership；bootstrap 使用独立一次性 CAS convergence，冲突按最新 snapshot 重算并只在成功后 reload 发布。

- 在 `pet-preferences-suite-library.ts` 的最终 `sanitizeSuite` 结果上做 catalog normalization；先完成 V2 precedence，再扫描 canonical fields，避免顶层旧投影覆盖 suite 事实。
- 在 `pet-preferences-service-operations.ts` 的统一提交路径加入 `ensureSuiteGalleryAsset` / normalize 结果；按最新 snapshot 重算并提交，revision conflict 时重试当前 suite，不能用整库 `replacePreferences` 直接覆盖。
- 在 bootstrap 的 ready 阶段执行一次可重试的 convergence journal：只有 CAS 成功才发布新 snapshot；失败保留旧 canonical 状态和诊断，下一次启动继续尝试。不要让 Rust preferences store 理解 Installed Asset Store 或 suite 引用业务。
- 缺 bytes 的 user ref 不删除、不补假 URL；保留可重试原始输入，并让导出在确实无法读取 payload 时显式失败。

### Phase 2：收敛所有写入路径

状态：完成。上传、动作 picker / group、头像裁切、package import 与 inline migration 均写入 ref-first membership；picker 不再合成 source-only 候选。

- gallery upload/import：先顺序安装 asset store，再以稳定 ref upsert gallery record；保留现有失败回滚。
- action editor：动作 picker 只从当前 suite catalog 和明确的 system candidates 取项；选择素材、创建 action group、更新 V2 material pool / cover 时统一调用 `ensureSuiteGalleryAsset`，同一 asset ref 幂等复用记录。
- appearance / avatar：设置 appearance ref、头像最终图和头像 source 时先登记 user asset；头像裁切产生的新 asset 也必须有 gallery record。
- package import、Hatch install 和历史 inline-image migration：安装 payload 后先建 catalog membership，再重写业务 refs；不能再直接写孤立 ref。
- 任何 source-only preview 只留在页面级临时状态，不再把它作为可持久化的可选素材；旧 source-only 数据由迁移报告承接。

### Phase 3：收故读取、删除和 GC

状态：完成。usage map 与 GC 已覆盖 avatar / source、V2 material、legacy group ref / cover，并保留 suite-local membership 删除语义。

- 删除 action-editor picker 中的 ref-only user 合成条目；缺 membership 的旧数据只能显示修复提示，不能继续伪装成正常图库候选。
- 用同一 `collectSuiteAssetRefs` 驱动 gallery usage、批量删除锁定和 AppData GC。补齐 avatar / avatar source、V2 material ref、legacy group `assetRef`、legacy `coverAssetRef`，并继续保护 disabled material 和跨 suite 引用；在迁移完成前先把 canonical V2 ref 纳入 GC 保护，防止孤立状态触发误删。
- gallery 删除仍只移除当前 suite membership，不直接删除共享物理文件；只有独立 GC 在全局引用计数为零时回收。
- UI 锁定提示增加头像 / 其他引用的语义，避免只显示“先到动作编辑解除引用”。保留 `ZP-2026-0119` 的最新 CAS 重检、目标 suite 绑定和失败可重试语义。

### Phase 4：package manifest、旧包兼容和导出收敛

状态：完成。导入对部分 manifest 与全部安装 payload 做 union；导出优先 canonical ref，并保留旧孤立引用的兼容补收。

- 新导出的 package 将完整 suite gallery 作为目录；所有新的 user / imported refs 必须能在 manifest gallery membership 找到，缺失时生成显式 package validation error。
- 旧 v2 package 仍可导入：在 staging 中从 appearance / action / avatar refs 补建 gallery membership，写入 migration warning；payload 缺失则整个导入回滚并保留诊断。
- 覆盖“manifest 有一部分 gallery items + 另一张图只出现在 appearance / V2 pool / avatar”的混合包；导入后的 suite gallery 必须同时包含两类资产，不能沿用 `createImportedSuiteGalleryItems` 当前的 partial-manifest 分支行为。
- 现有 export 的“补收孤立引用”只在识别到旧数据时启用，并带 migration diagnostic；在兼容窗口结束后删除正常路径中的 orphan supplement。不要在没有 schema 迁移策略前直接破坏公开 `.zpet` version 2。
- package roundtrip 必须验证 gallery、appearance、V2 material、avatar 和 bytes 的 identity 一致；`src` 不进入 portable manifest canonical facts。

### Phase 5：现有本机数据迁移与验收

状态：完成。`npm test`（338 files, 4275 passed, 1 skipped）、`npm run build`、`npm run docs:check` 和 `git diff --check` 均通过。

- 首次 bootstrap 对所有 suite 做 dry-run 统计，再按 Phase 1 的 CAS convergence 写回。迁移必须覆盖鲸鱼娘当前的 `feedback-thinking`，使其在图库中可见，同时保持现有思考动作触发结果不变。
- 迁移报告至少包含：补建 membership 数、重复 ref、缺 bytes、source-only legacy、未能自动修复的 suite / slot；报告可重试、不可把“无报告”当成成功。
- 完成长期文档回填：更新 suite gallery、package / asset-store、preferences-state、素材编辑流程中“孤立引用是正常路径”的表述，改为“仅旧数据兼容路径”。

## 测试与验收标准

### 数据与迁移

- sanitize / normalize 覆盖 V2 优先于 legacy、appearance-only、V2 material-only、V2 cover、avatar final / source、legacy cover、system ref、duplicate gallery item、URL-only item 和 missing bytes。
- package import 覆盖部分 gallery manifest 与 ref-only asset 的 union；旧包导入后重新导出不再新增孤立 membership，且保留原有 runtime 可播放性。
- usage map 与 GC reference counter 对 avatar、V2 material、legacy group ref、两类 cover 和 disabled material 给出一致保护；迁移前后的 GC 都不能误删仍被 canonical ref 使用的 user asset。
- normalize 幂等；顶层 projection 不能覆盖 suite gallery；缺 bytes 保留 ref、产生诊断且不清空业务字段。
- bootstrap 只在 CAS 成功后发布修复后的 snapshot；冲突自动以最新 suite 重算；失败下轮可重试且不删除物理资产。

### UI、删除和运行时

- gallery 与 action picker 对同一 asset ref 显示同一条目；新增动作素材后图库可见；切换 suite 不串写。
- avatar-only、legacy cover-only、disabled V2 material 和跨 suite 引用均正确锁定；无引用候选仍可删除；删除不触发物理 GC。
- runtime resolved appearance snapshot 与迁移前一致，`src` cache 重建不改变动作表现。

### Package 和门禁

- 新导出拒绝产生孤立 user ref；旧包可导入并补齐 membership；缺 payload 显式失败并回滚；导出 / 导入 / 再导出保持 identity 和 gallery metadata。
- 相关单测、package roundtrip、bootstrap / repository CAS、控制台渲染测试通过。
- 完成前运行 `npm test`、`npm run build`、`npm run docs:check` 和 `git diff --check`；UI 改动按 [`z-pet-ui-workflow`](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 做指定视口验证。

## 分批交付建议

1. **契约与迁移基础**：Phase 0–1，增加 catalog normalizer、诊断、启动 convergence 和数据 fixture。
2. **产品写入与消费收敛**：Phase 2–3，改 action / appearance / avatar / import 写入口，移除 picker fallback，统一删除和 GC 引用枚举。
3. **包兼容与收尾**：Phase 4–5，收紧新包、兼容旧包、迁移本机数据、回填架构文档和完成门禁。

每批都保持可回滚：旧字段先只读兼容，迁移失败保留原 ref；等新写入路径和回归证据稳定后，再删除 fallback 和永久 orphan supplement。

## 非目标、风险与回滚

- 不让 gallery 取代 Installed Asset Store、built-in registry 或 runtime image manager；不把图片 bytes 写回 preferences。
- 不在本任务中升级 Rust CAS 的业务 schema；native 层继续负责 envelope、大小、revision 和原子写入。
- 不把缺 bytes 的历史引用强行替换为默认图；否则会造成静默角色外观变化。
- 主要风险是旧包 / 旧 preferences 的 source-only 数据、重复 asset id、多个 suite 共享 user asset 和顶层 legacy projection。回滚时保留旧字段读取与旧包导入 adapter，禁止物理删除用户资产。

## 方案完成判定

当一个新建或迁移后的 suite 中，任何可持久化 user / imported 图片都能在图库中找到唯一条目，所有新写入引用都通过该条目登记；gallery、动作 picker、头像、删除锁定、GC 和 package roundtrip 对同一 asset ref 给出一致结果；旧数据和旧包仍能通过有诊断的兼容迁移恢复时，本任务才可进入 verifying。长期事实更新完成后再移入 done。
