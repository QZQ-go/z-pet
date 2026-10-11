ID: ZP-2026-0079
Kind: bug
Priority: P1
Title: 套组人设跨套组污染修复与本机数据修复
Owner: qzq
Created: 2026-09-25
Updated: 2026-09-25
Scope: preferences, suites, package
Source: user-report（所有导入套组的人设/记忆都显示成"流萤"，此前各套组独立）
Related: ZP-2026-0071

# 套组人设跨套组污染修复与本机数据修复

## 现象与根因

用户报告：切换到任意导入套组（乌尔比安、鲸鱼娘），属性页"名称 / 人设与记忆"全部显示 Q版流萤 的"流萤"人设；此前各套组独立。

证据链（本机 `state/preferences.json`、receipts、diagnostics.sqlite、`state/legacy/v1-manual-import-*.json`、桌面 `.zpet` 包解包）：

1. 套组名本身未损坏（猫娘小Z / 乌尔比安 / Q版流萤 / 鲸鱼娘）；损坏的是除 default 与 Q版流萤 外每个套组的 `aiPersona` —— 三个套组一字不差全是流萤人设，`memorySummary` 全空。
2. legacy 备份（2026-09-24 从旧 dev localStorage 采集）证实：鲸鱼娘、乌尔比安 **原本没有 persona**；Q版流萤 的流萤人设是正确内容，default 的猫娘小Z完好。
3. 污染机制 = ZP-2026-0071 修复前的切换泄漏，同一缺陷对 `aiPersona` 的实例：旧 `setActiveSuiteInPreferences` 用 `...preferences, ...targetSuite` 展开，目标套组缺 `aiPersona` 时旧顶层"流萤"残留，下一次持久化经 `synchronizeSuiteLibraryInput`（`preferences.aiPersona ?? suite.aiPersona`，顶层优先）写进新激活套组。
4. 二次污染：被污染的鲸鱼娘套组导出为 `鲸鱼娘.zpet`（包内烤入流萤人设），2026-09-25 三次重新导入持续带回污染。
5. ZP-2026-0071 的修复（2026-09-25 16:53）闭合了切换路径，但 `createPetPreferencesSaveCandidate` 的跨套组合并守卫只重派生了 `currentPreferences`（基线侧），没有重派生**输入对象**，仍残留两条活漏洞（本次用回归测试复现）：
   - `createSuite`（新建即激活空白套组）：输入携带旧 active 的顶层人设，被 synchronize 写进新套组；
   - `deleteSuite`（删除激活套组回落 `suites[0]`）：被删套组的人设写进回落套组。

## 修复

`src/state/pet-preferences-storage.ts` `createPetPreferencesSaveCandidate`：输入侧与基线侧同样处理——输入的 active suite 与存储 current 不同（create / duplicate / delete-fallback / restore 等切换场景）时，把输入的四个可选套组投影字段（`avatar`、`aiPersona`、`actionGroupsV2`、`actionRoutes`）完全按输入自己的目标套组重派生，缺失即移除；其余顶层字段（gallery legacy 通道、scheduler、appearance 等）保持调用方原值，不整体展开套组。

回归测试（`src/state/pet-preferences-service-operations.test.ts`）：
- 新建套组不继承上一只桌宠的人设（修复前失败）；
- 删除激活套组后人设不迁移到回落套组、回落套组保留自身原始人设（修复前失败）。

## 本机数据修复（一次性，不入代码）

- 备份：`/tmp/work/zpet-preferences-repair-<ts>/` 与仓库 `local/preferences-repair-backup/`（Git 忽略目录），含 canonical、last-good 与原包。
- `state/preferences.json` 与 `preferences.last-good.json`：移除乌尔比安（suite-ea28322c）与鲸鱼娘（suite-a19b668c）被盖的流萤 `aiPersona`，移除顶层 `aiPersona`（随 active 重派生）；保留 Q版流萤 与 default 的人设。
- `~/Desktop/鲸鱼娘.zpet`：manifest 内烤入的流萤人设移除（原件备份为 `鲸鱼娘.zpet.bak`）。
- 退出应用 → 修复 → 以修复后代码重启 dev 实例，复查 canonical：四套组人设为 猫娘小Z / 无 / 流萤 / 无，重启后的窗口位置等提交未再引入污染。

## 验收

- `npm test`：266 文件 2905 测试全绿（含两条新回归）。
- `npm run build`、`npm run check:submodules` 通过。
- 本机真机复查：重启后套组属性页乌尔比安 / 鲸鱼娘回到未设置人设状态，Q版流萤保持流萤。

## 长期结论

套组自有可选投影（avatar / aiPersona / actionGroupsV2 / actionRoutes）的不变量：任何改变 `activeSuiteId` 的提交，输入与基线两侧都必须从目标套组完全重派生，缺失即从顶层移除。新增切换 active 的操作不需要各自防护，统一走 `createPetPreferencesSaveCandidate` 守卫即可；发现某套组人设出现他人内容时，先核对 `.zpet` 包本身是否已被污染（导出会把套组当时的人设打进包）。

## 收尾记录

2026-09-25：根因确认、代码修复、回归测试、本机数据修复与真机复查同轮完成。验证证据：`npm test`（2905 通过）、`npm run build`、`npm run check:submodules`、`npm run docs:check` 通过；修复后重启 dev 实例复查 canonical 人设状态（猫娘小Z / 无 / 流萤 / 无）。原始数据备份在 `/tmp/work/zpet-preferences-repair-*` 与 `local/preferences-repair-backup/`（临时保留），`鲸鱼娘.zpet` 原件备份为桌面 `鲸鱼娘.zpet.bak`。无凭据、权限或发布面变更。

2026-09-25 同日加固（防 Agent 复发）：投影字段清单收敛为 `src/state/pet-suite-owned-projections.ts` 单一事实源（`SUITE_OWNED_OPTIONAL_PROJECTION_KEYS` + strip/derive 帮助器），三处手写别离改用统一帮助器；新增编译期断言 `SUITE_OWNED_OPTIONAL_PROJECTION_COVERAGE`，未登记的新"顶层+套组"双重驻留可选字段直接构建失败。矩阵回归（四投影 × 切换/新建/删除回落，源套组专属标记 + 复制正向对照）在加固过程中发现并修复了 legacy 动作组通道的残留泄漏：`createSuite` / `deleteSuite` recompute 此前只改 `suiteLibrary` 不重派生顶层，旧套组的动作组、schedulerConfig、appearanceSources 会写进新建/回落套组；修复为构造"未切换"中间态再经 `setActiveSuiteInPreferences` 显式切换。不变量与护栏写入 [套组画像边界](../../architecture/state/pet-suite-profile-boundary.done.md#顶层投影重派生不变量跨套组泄漏防线)。验证：`npm test` 2910 通过、`npm run build` 通过。
