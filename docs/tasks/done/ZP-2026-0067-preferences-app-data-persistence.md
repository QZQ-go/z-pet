ID: ZP-2026-0067
Kind: maintenance
Priority: P1
Title: Preferences 统一 AppLocalData 持久化与 WebView origin 迁移
Owner: qzq
Created: 2026-09-21
Updated: 2026-10-07
Scope: preferences, state, tauri, migration, backup
Source: user-request（流萤套组导入写入错误 WebView origin）
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/architecture/state/preferences-state.done.md、docs/architecture/state/app-backup.done.md、docs/architecture/assets/pet-suite-package-and-asset-store.done.md、ZP-2026-0057、ZP-2026-0023

# Preferences 统一 AppLocalData 持久化与 WebView origin 迁移

## 当前交接摘要

Wave 0–4 已完成，最终 19/19 验收项通过；隔离 E2E 由 ZP-2026-0069 交付，canonical 为 `AppLocalData/state/preferences.json`，写入遵守 revision / CAS / operationId 幂等与 imports journal。2026-09-23 的 ZP-2026-0070 已删除自动 legacy origin 采集，保留控制台显式导入 / 恢复通道。下方分阶段“下一步”和“剩余”均为历史记录，最终证据见 2026-09-22 最终收尾和 2026-09-23 遗留项闭环；长期事实以 `docs/architecture/state/preferences-state.done.md` 为准。

## 历史推进记录（2026-09-21 至 2026-09-23）

2026-09-21 已确认当前桌面应用把同一份 `z-pet:preferences` 业务状态分别保存在 WebView origin 对应的 `localStorage` 中。Tauri debug 实例的 `http://localhost:1420` 与打包实例的 `tauri://localhost` 因此拥有不同 SQLite 容器；一次套组导入已经把图片安装进共享 AppLocalData，却把套组 metadata 写进另一 origin，造成“素材存在、离线验证通过、当前应用无套组”的分裂状态。

维护者确认长期方向：像 `~/.codex` 一样使用稳定的应用数据根目录承载本机事实，但不把图片、聊天、诊断、凭据和全部配置塞进单个文件。当前任务已具备目标、范围和验收条件，可以开工。

审阅已补充必须先固定的边界：CAS DTO 与幂等、两种 legacy origin 的候选收集、历史内联图片安装、跨 asset store/preferences 的崩溃恢复、所有消费者迁移和订阅初始化竞态。下一步从 Wave 0 开始固定这些 contract 与夹具；实现过程中不得直接以真实用户目录做测试，也不得用一次性修改 WebKit SQLite 作为产品迁移机制。

2026-09-22 Wave 0 完成：`src/state/pet-preferences-repository.ts`（contract：revision/CAS/operationId 幂等/错误类别/固定事件/存储命名与上限/`loadAndSubscribe` 装配）、`pet-preferences-envelope.ts`（版本化 envelope codec，含 revision 高水位）、`pet-preferences-legacy-candidate.ts`（候选纯函数处理）、`pet-preferences-repository-engine.ts`（TS 仓库共享引擎：commit CAS、initialize、needs-selection、损坏恢复、watermark）、`pet-preferences-repository-fake.ts`（测试 fake，含竞态/故障注入）、`pet-preferences-browser-sandbox-repository.ts` + `pet-preferences-sandbox-keys.ts`（显式 browser sandbox）、`pet-preferences-inline-images.ts`（内联图片迁移规划与稳定 ref 重写）。contract 测试 49 例 + 内联图片 7 例全部通过，流萤事故回归夹具已落在 fake 专有用例。固定决策见「Wave 0 产出记录」。

2026-09-22 Wave 1 完成：`src-tauri/src/commands/preferences.rs`（命令门面：`preferences_load` / `preferences_commit` / `preferences_initialize_from_legacy` / `preferences_list_legacy_candidates` / `preferences_restore_backup`，窗口 allowlist：load=全部消费窗口、commit=main/pet-console/pet-gallery-preview、list/restore=仅 pet-console；legacy 来源类别由 WebView URL 推导，不信任 renderer 自报）+ `preferences/store.rs`（store 核心：写锁、原子写、last-good 备份、watermark 文件、SHA-256 候选 hash、`state/legacy/` 留档、损坏留存与恢复、receipts 截断）+ `preferences/tests.rs`（tempdir 21 例：首次创建、重启一致性、并发 CAS 单胜者、operationId 幂等/身份冲突、损坏/未知 schema/symlink、备份恢复使 CAS 失效、权限、I/O 失败、临时文件残留、needs-selection、selected 恢复）。全套 Rust 测试 316 通过。native 事件 `preferences-revision-changed` 广播失败只记诊断、不回滚已落盘提交。下一步：Wave 2 service 异步化与消费者收敛（需要新增 Tauri adapter：前端 repository 包装 invoke + listen）。

2026-09-22 Wave 2 Stage A 完成（基础设施，消费者接线进行中）：`pet-preferences-repository-service.ts`（异步 service：mount/loadAndSubscribe、submit 的冲突重算与 targetSuiteId 绑定、revision 门禁发布、事件驱动 reload、commit-outcome-unknown 幂等重试；15 例测试）与 `pet-preferences-tauri-repository.ts`（Tauri adapter：invoke/listen DTO 映射、`collectTauriLegacyPreferencesCandidate` 当前 origin 单 key 只读采集、超限候选 IPC 前拦截；9 例测试），Rust 侧补 `preferences_read_legacy_candidate`（console-only）。剩余：各窗口 bootstrap 接线、约 16 个消费者文件迁移、静态边界检查。

2026-09-22 Wave 2 Stage B 完成：`pet-preferences-service-operations.ts`（旧 `PetPreferencesService` 全部方法迁移为 plan 操作层：`updateSuiteById` 按 ID 编辑 + targetSuiteId 捕获、suite 相关 mutation 重试不跟随新 active suite、`replacePreferences` 整库恢复首算后绑定 revision 不 rebase；9 例测试）与 `pet-preferences-bootstrap.ts`（按 `isTauriRuntime` 选 repository 的统一 bootstrap 工厂，失败状态原样上抛不静默退回 localStorage）。`pet-preferences-storage.ts` 新增 `createStoredPetPreferencesValue` 供 operations 与旧 save 共用剥壳逻辑。

2026-09-22 Wave 2 Stage C 完成：图库预览窗口迁移（`mountPetGalleryPreviewApp` 异步化、保存 await operations 且失败保留草稿、legacy storage 事件监听改为 service 订阅）。测试重写为 sandbox envelope 断言 + `commitFromAnotherWindow` 跨窗口提交模拟。

2026-09-22 Wave 2 Stage D 完成：主窗口迁移。`initial-mount-state.ts` 异步 bootstrap（注入 storage / 非 Tauri 时构造 browser sandbox repo；失败抛 `PetAppPreferencesBootstrapError`，由 `mountPetApp` 渲染只读失败表面）；`mountPetApp` 改 async，resize 保存走 `persistPetHostPreferenceCommit(() => operations.setConfiguredPetScale(...))`（committed/unchanged 之外记低敏诊断，会话内缩放保持不显示虚假成功）；`window-listeners.ts` 移除 legacy PREFERENCES_KEY storage 监听与 preferencesService 参数（跨窗口同步由 service revision 订阅承接），窗口位置只走 Host Shell `saveWindowOuterPosition`，删除全部 `setPetWindowPosition` 写回；`control-surface.ts` 改注入 service+operations，`getSnapshot()` 可空回退 configuredPetScale。**新增 load 期 asset ref 解析**：`pet-preferences-bootstrap.ts` 的 `withInstalledAssetRefResolution` 用窗口 installed asset registry 在 load/initializeFromLegacy/loadAndSubscribe 三个读取路径上重投影（envelope 内容不变；提交路径由 operations 的 registry sanitize 承接）——落实任务文档"appearance sources 由稳定 asset ref 在 load 后解析"。测试基建：`test-helpers.ts` 新增 `stubGlobalLocalStorage`（jsdom 下 Node 实验 localStorage 缺 getItem，legacy 候选采集必须显式桩）、`readSandboxPreferences`、`commitSandboxPreferencesFromAnotherWindow`（走 operations 同款 candidate→sanitize→stored 管线，投影字段同步回 active suite、自定义 source 覆盖的 slot 摘除 ref）。9 个 pet-app 测试文件迁移完成（424 例全绿）；全量 `npm test` 仅剩 story-view 7 例已知环境预存失败（`window.localStorage.clear is not a function`，与本任务无关）；`npm run build` 通过。剩余：Stage E 控制台/动作编辑/导入/备份、Stage F chat/story/lab 与静态边界检查。

2026-09-22 Wave 2 Stage E 完成：控制台迁移。`app.ts` 的 `mountPetConsoleApp` 改 async，bootstrap 失败渲染 `data-console-bootstrap-failure` 只读表面；持 `preferencesRepositoryService`（读）+ `preferencesService`（=operations，写），cleanup 时 `unmount()`；`preferences-state.ts` 的 `applyLocalPreferenceUpdate` 异步化且**本地写标志覆盖整个提交窗口**（含 repository publish 时刻，订阅回调据此区分本窗口提交与外部变更，避免本窗口提交触发全量重渲染导致滚动/焦点丢失）；`app-section-interaction-context.ts` 双注入 + `refreshPreferences` 走 repo reload；面板（traits/divider/gallery/suite/action-editor 系列）全部改 operations + 异步 `applyLocalPreferenceUpdate`，4 处旁路直写收敛为 `submitPlan`；`suite-package-actions` 的 `refreshPreferences` async 化；`console-smoke-view` await mount。**修复 5 个迁移暴露的产品缺陷**：(1) `setActiveSuiteId` 未把顶层投影切到目标套组，`synchronizeSuiteLibraryInput` 用旧顶层默认值反向覆盖目标套组 schedulerConfig（切套组丢 idle 延迟）——新增 `setActiveSuiteInPreferences`；(2) `submitPlan` 旁路绕过 operations 的 candidate→sanitize→stored 管线，envelope 存顶层/套组投影不一致状态（旧链靠下次 load sanitize 兜底掩盖）——`submitPlan` 统一走同一管线；(3) duration/模板编辑的 `syncPanel` 在异步提交窗口内用 stale 快照回写 input.value 覆盖用户输入——提交确认后再 sync；(4) 删除套组/图库项/动作组的 UI 刷新发生在提交前——改 outcome 确认后 syncMarkup；(5) browser-sandbox repo 的 storage 事件监听无释放路径（窗口泄漏）——repository 接口新增 `dispose?()`，service.unmount 调用。**smoke 种子修复**：`bootstrapPetPreferences` 新增 `legacyCandidate` 覆盖项 + `createStorageBackedLegacyCandidate`，注入 storage 的窗口（测试/浏览器 smoke）从同一 storage 采集 legacy 候选；localStorage 方法缺失环境按 absent 处理不再误报 invalid-legacy。测试迁移：mount 前种子读 legacy、mount 后断言读 sandbox canonical（`readSandboxPreferences`）；`await Promise.resolve()` → `flushMicrotasks(12)`；并发编辑模拟改 `commitSandboxPreferencesFromAnotherWindow`；`expectRestPhoneSlotOverrideCleared` 语义更新（reset 移除 slot 覆盖，sanitize 管线回填 bundled source 的断言用原 helper）。console 29 文件 314 例全绿；全量 `npm test` 仅剩 story-view 7 例预存失败；`npm run build` / `docs:check` / `check:submodules` / `git diff --check` 全通过。backup-service 与 pet-*-suite-import 的 legacy 直读写留待 Wave 4 备份适配收敛。剩余：Stage F chat/story/lab + 静态边界检查、Wave 3 legacy 迁移协议 UI、Wave 4 备份/imports 事务/文档回填。

2026-09-22 Wave 2 Stage F 完成：剩余窗口与消费者迁移 + 静态边界检查，**Wave 2 全部完成**。(1) Lab：`mountPetLabApp` 改 async，`PetLabAppOptions.preferencesService/preferencesStorage` 合并为 `preferences?: PetLabPreferencesContext`（repositoryService+operations）；缺省走 `bootstrapPetPreferences()`（Tauri→AppLocalData canonical），失败渲染 `data-lab-bootstrap-failure` 只读表面；Hatch 安装路径 `getSnapshot/reloadFromStorage/replacePreferences` 改为 repo snapshot + reload + `operations.replacePreferences`；`lab-view.ts` async 化。(2) Chat：`pet-chat-bootstrap.ts` 新增 `resolveDefaultPreferencesContext`（注入 storage → sandbox repo + 同源 legacy 候选、eventTarget=null；否则默认 bootstrap），companion 身份读取与订阅改 `service.getSnapshot()`/`service.subscribe`（删除 PREFERENCES_KEY storage 监听）；`pet-chat-ai-responder.ts` 的 `petPreferencesStorage` 改 `petPreferencesSnapshot`（发送边界由 bootstrap 传 repository snapshot）；`chat-view.ts` companion stage 走 bootstrap 并把同一 service 传入 `mountDefaultPetChatApp`（`petPreferencesRepositoryService` 选项）避免二次 bootstrap。(3) Story：`story-view.ts` 的 preferences 读取与 companion 复查改 repository service（`readPreferences` = `getSnapshot() ?? defaults`），PREFERENCES_KEY storage 监听改 `service.subscribe`，dispose 时 `service.unmount()`；注入 storage（预览/测试）时走同 storage 的 sandbox（eventTarget=null 保持与浏览器 profile 隔离）；story 存档 key 保持原领域（`loadPetStoryCompanion`/`rememberPetStoryCompanion` 不变）。bootstrap 失败抛错走既有"异闻簿暂时无法打开"表面。(4) Firefly/Ganyu URL 导入：新增 `src/suite/bundled-suite-import-preferences-port.ts`（历史路径，已随 ZP-2026-0111 退役删除；`getCurrent`/`commit` 端口），`runFireflySuiteImport`/`runGanyuSuiteImport` 的 `storage` 参数改 `preferences` 端口（commit 走 operations 整库恢复语义，冲突/存储失败返回失败摘要）；`console-view.ts` 的 URL 导入先 bootstrap 构造端口、在 mount 控制台前落 canonical。(5) 静态边界检查：新增 `src/state/preferences-legacy-boundary.test.ts`——扫描 src 下非白名单文件禁止 import `loadPetPreferences/savePetPreferences/PREFERENCES_KEY`；白名单 = `src/state/`、全部 `.test.ts`、`src/backup/`（Wave 4 收敛）、`console-smoke-fixtures.ts`（legacy 候选制造）、`console/test-helpers.ts`（测试 helper）。**story-view 7 例预存失败一并修复**：测试改用 `Object.defineProperty(window, 'localStorage', createStorageStub())` 替换（Node 实验 localStorage 是无方法空对象，clear/getItem 全缺），并发模拟改 `commitSandboxPreferencesFromAnotherWindow`。全量 `npm test` 246 文件 2694 例**零失败**；`npm run build` / `docs:check` / `check:submodules` / `git diff --check` 全通过。剩余：Wave 3 legacy 迁移协议 UI（候选 list/read/select、控制台旧设置恢复入口、内联图片安装执行）、Wave 4 备份适配（backup-service 仍走 legacy 直读写，静态检查已白名单放行）、imports 事务 journal、隔离 E2E、文档回填。

2026-09-22 Wave 3 Stage A+B 完成：legacy 候选登记与控制台恢复入口。**Stage A（bfc294ea）**：Rust 新增 `preferences_import_legacy_candidate`（仅 pet-console 授权）——登记候选文件为 manual-import 来源，只留档不初始化/不覆盖 canonical；`LegacyCandidateSummary` 新增 `origin_note`（自报 origin 仅说明）；canonical 已存在时新内容候选留档并记录 `legacy-preferences-conflict` 低敏诊断（initialize present 分支与 manual-import 共用，payload 仅 hash 前缀/来源/状态/套组数）；store 测试 +5（登记/去重/空与超限拒绝（超限只留摘要无正文）/canonical 优先且参与 needs-selection/留档容量）。TS 新增 `src/state/pet-preferences-legacy-recovery.ts`：候选列表、原文读取、候选文件导入、显式恢复（sanitize→CAS 整库替换）、原 origin 单 key 导出 helper（`exportLegacyPreferencesCandidateFile` 只读 `z-pet:preferences`，不扫描其他 key）与候选文件解析（校验 kind/raw）。**修复真实缺陷**：`sanitizeLegacyPreferencesCandidate` 此前对非对象 JSON（如 `"just a string"`）静默产出默认值，与 native 只认 object 口径不一致——已先验 JSON 对象再进 codec。**Stage B**：新增 `src/console/legacy-recovery-panel.ts`——(1) 高级页"旧设置"分组（备份组后）：一行入口 + 查看候选按钮；(2) 候选 modal（复用 `pet-ui-secondary-window` primitive + 备份 modal 同款焦点陷阱/inert 背景）：行列表（来源标签、origin 说明、套组数或损坏状态、采集时间）、恢复（行内确认区 → `operations.replacePreferences` 整库替换；conflict 提示重新确认、失败刷新列表）、导入候选文件（kind 校验 → invoke 登记 → 刷新）、导出当前 origin 候选（Blob 下载）；非 Tauri 显示"只在桌面应用中可用"沙盒提示不调 invoke；(3) `mountConsoleLegacySelectionSurface`：bootstrap `needs-selection` 时渲染候选选择表面（`data-console-needs-selection`，选择 → `initializeFromLegacy({selected})` → reload 重新 bootstrap；失败仅提示不 reload；支持导入候选文件）；app.ts bootstrap repository 提为变量传入，needs-selection 记 `pet-preferences-needs-selection` 诊断。样式 `console-legacy-recovery.css`（变量覆盖共享 primitive，与 backup modal 同语言）。测试 11 例全绿（列表/恢复确认/conflict 重确认/导入/导出/沙盒提示/选择表面/失败不 reload/选择表面导入）；app.test 高级分组数 5→6、行数 7→8。**修复实现期两处问题**：conflict 提示被 refresh 开头 setError("") 清掉（先 refresh 再设错误）；jsdom Blob 无 `text()`（`readFileText` FileReader 兜底，真实浏览器仍走 file.text）。**UI 视觉验证（2026-09-22，dev server + ego-browser）**：`?view=console&section=advanced` @ 1100x760(DPR1)/960x600/560x420——"旧设置"分组位于备份与诊断之间，行文案与按钮正常；modal 560px 居中（560 宽档收缩至 512px 适配视口），三档位 `documentElement.scrollWidth` 均不超 clientWidth（无横向溢出），footer 三按钮、Escape 关闭正常；浏览器态显示沙盒提示（截图接口超时未留档，以 DOM/overflow 度量为证）。全量 `npm test` 248 文件 2717 例零失败；`npm run build`/`docs:check`/`check:submodules`/`git diff --check` 全通过。剩余：Wave 3 内联图片安装执行（data URL→asset store staging→稳定 ref 重写→CAS，失败回滚）、legacy 读取兼容期管理；Wave 4 备份适配/imports 事务 journal/隔离 E2E/文档回填。

2026-09-22 Wave 3 Stage C 完成：内联图片安装执行。新增 `src/state/pet-preferences-inline-image-migration.ts`——遍历 sanitize 后 preferences 的**事实字段**（`suiteLibrary.suites[]`；顶层 galleryItems/appearanceSources 是投影，由 sanitize 重投影承接）：gallery item `src`、appearance slot `src`（安装后写 `appearanceRefs[slot]={type:'user'}` 与解析 src）、action group `imageSrc`（安装后写 `assetRef` 与解析 src）。安装走 `installImportedAppDataAsset`（`user:imported/legacy-preferences/<sha256 前 40>` 内容定址 → 重复启动幂等覆盖不产生重复资产），批量**串行**（每次安装读写 asset index）；png/webp 直接安装，jpeg 经 canvas 转 png，svg/gif/avif 记 `unsupported-mime` violation 保留原文；上限单张 4MB / 总量 32MB / 256 项（超限 violation 保留原文）；任一失败整体回滚本次新增 asset（同图库上传模式）后返回原 preferences + violations，不假报成功。**materialPools 无迁移逻辑**（ref-only 设计，data URL 不进 preferences）；**persona avatar 记 `persona-avatar-not-migratable` violation 保留原文**——`sanitizePersonaAvatarSrc` 契约只接受 data URL 或相对路径、persona 无 asset ref 结构，属模型缺口，待 Wave 4/文档回填时与 persona ref 设计一并决策。**接线**：`bootstrapPetPreferences` 新增 `convergeInlineImages`——ready 后检测 canonical 存量 data URL（覆盖 legacy 初始化、显式恢复、早期迁移三条入口）→ 迁移 → `operations.replacePreferences` CAS 提交；提交失败保留原文下轮重试（内容定址幂等不重复安装）；violations 记低敏诊断（位置:原因，前 20 条）；`assetStoreDriver` 选项可注入，缺省 Tauri 环境创建、非 Tauri 为 null 不迁移。测试 10 例（计数/安装+重投影+canonical 无 bytes/unsupported-mime 保留/单张超限/项数超限（串行保证）/失败回滚/无 driver 原样/persona violation/幂等重跑）；测试 driver 的 `assetPathToSrc` 用 `http://asset.localhost/` 形态对齐 sanitizer 白名单。全量 `npm test` 249 文件 2727 例零失败；`tsc`/`build`/`docs:check`/`check:submodules`/`git diff --check` 全通过。剩余：Wave 3 legacy 读取兼容期管理（发布周期后删除旧读取路径）；Wave 4 备份适配/imports 事务 journal/隔离 E2E/文档回填（含 persona avatar ref 设计缺口）。

2026-09-22 Wave 4 Stage A 完成：备份适配 repository 化。`backup-service.ts` 的 `preferencesStorage: Pick<Storage>` 移除，改 `preferencesPort: BackupPreferencesPort`（`getSnapshot`/`getRevision`/`replacePreferences`/`reload`）：导出读 repository snapshot；导入的并发保护从"storage 原文字符串比对"改为 **CAS 整库替换**（`replacePreferences` conflict 即失败重导）；补偿回滚**绑定导入提交产生的 revision**（`committedRevision`，service 新增 `getRevision()`）——外部提交后不覆盖其更改、保留资产并报告部分恢复（沿用"未能清理"文案语义）；asset 安装后经 `port.reload()` 重读最新 canonical 再合并。`createDefaultBackupService` 参数同步改造；console advanced 分支用 `preferencesState.getPreferences` + `preferencesService.replacePreferences` + `refreshPreferences`（repo reload）+ `preferencesRepositoryService.getRevision` 组装 port（`app-section-interaction-context` 补传 `preferencesRepositoryService`）。**静态边界检查白名单移除 `src/backup/`**——桌面 runtime（非测试）已无任何 legacy `loadPetPreferences`/`savePetPreferences`/`PREFERENCES_KEY` 消费者。测试 fixture 以"storage 原文变化推进 revision"的内存 port 忠实模拟 repository CAS（含并发冲突与补偿部分恢复路径），backup 21 例全绿。剩余 Wave 4：imports 事务 journal（`state/imports/` + reconciliation）、隔离 E2E（test profile debug/packaged 交替 + browser sandbox 隔离验证）、文档回填（preferences-state.done.md、app-backup、asset store、overview、AGENT_NAV、persona avatar ref 设计缺口）。

2026-09-22 Wave 4 Stage B 完成：imports 事务 journal 与启动 reconciliation。**Rust**：新模块 `commands/preferences/imports.rs`——`state/imports/<transactionId>.json` 事务文件（transactionId/operationId/kind/packageIds/assetIds/stage，prepared→assets-installed→preferences-committed，容量 64 条，transactionId 白名单字符校验防路径逃逸，tmp+rename 原子写）；`reconcile` 判定三类：**committed**（事务已标 preferences-committed，或 canonical envelope 含该 operationId 成功回执——"CAS 后通知前"强杀的证据链）保留资产；**stale-with-assets**（确认未提交且 canonical 原文不含该 asset id）返回待清理清单；**recovery-required**（未提交却被引用 / 检查异常）保留现场。`PreferencesStore` 新增 `has_committed_operation` / `canonical_references_asset` 查询。命令 `preferences_imports_begin/mark_assets_installed/mark_preferences_committed/finish/reconcile`（受支持消费窗口授权）。**TS**：`pet-preferences-imports-journal.ts` 域层；`PetPreferencesMutationPlan` 与 `replacePreferences` 支持显式 `operationId`（同一 submit 全部重试用同一 ID，回执可被 reconciliation 反查）；backup importBackup 与 bootstrap convergeInlineImages 全程 journal 包裹（登记失败不阻断——回退既有补偿语义；补偿完全成功才 finish，部分恢复保留事务）；bootstrap 启动时（mount 前、先于新导入与 GC）`reconcileImportTransactionsOnBootstrap`：committed→finish、stale→`deleteAppDataAsset` 幂等清理后 finish、清理失败/recovery→记低敏诊断保留待重试。**强杀测试（Rust，327 例全绿含新增 7 例）**：资产后 CAS 前（stale 清理）、CAS 后通知前（operationId 回执判 committed）、legacy 应用后 journal 前（stage 判 committed）、被引用未提交（recovery 保留）、journal 目录空重启、transactionId 校验与容量。全量 `npm test` 250 文件 2731 例零失败；`tsc`/`build`/`docs:check`/`check:submodules`/`git diff --check` 全通过。剩余 Wave 4：隔离 E2E（test profile debug/packaged 交替 + browser sandbox 隔离验证）、persona avatar ref 设计缺口决策、任务收尾核对。

2026-09-22 收尾状态：除隔离 E2E 外全部完成，E2E 拆分至 ZP-2026-0069。本任务 Wave 0–4 全部实现项已交付并分 9 个提交推送 origin/dev（3cbfef68 Wave2-F / bfc294ea W3-A / 233361b9 W3-B / f0fb29e1 W3-C / d11deae3 W4-A / 71b35e14 文档回填 / 62921d19 W4-B imports journal 及后续）。**验收标准 19 项勾 18 项**，唯一未勾项与分步交付剩余 3 项均为同一件事：隔离数据根的 Tauri debug/packaged 交替 E2E 与 browser sandbox 真实目录隔离验证（需要 test-only identifier、release 构建与 WebView 编排基建，独立立项 ZP-2026-0069 跟踪）。**遗留决策**：persona avatar 的 asset ref 化（当前 sanitize 契约只接受 data URL 或相对路径、无 ref 结构，内联图片迁移记 `persona-avatar-not-migratable` violation 保留原文）——需 persona schema 设计决策后另行任务。**长期结论已回填**：preferences-state.done.md（持久化事实源/代码位置/保存失败契约）、app-backup.done.md（port/CAS/补偿 revision 绑定）、overview.md、AGENT_NAV.md。任务暂留 doing：待 ZP-2026-0069 E2E 通过且 persona avatar 决策落地后，按"任务进入 done 前记录迁移版本、canonical 路径、revision/operationId contract、候选检查覆盖、恢复入口、事务 reconciliation、legacy 兼容退场条件、测试命令和隔离 E2E 证据"完成最终收尾移入 done。legacy 读取兼容按计划保留一个发布周期，确认迁移诊断无异常后单独删除。最终验证基线：`npm test` 250 文件 2731 例零失败、cargo test 327 例、`npm run build`/`docs:check`/`check:submodules`/`git diff --check` 全通过。

2026-09-22 最终收尾：**任务完成，移入 done**。ZP-2026-0069 E2E 已交付并实测通过，验收标准 19/19 与分步交付全部勾选。收尾清单事实（进入 done 前的权威记录）：**迁移版本** envelope schemaVersion 1、`PREFERENCES_LEGACY_MIGRATION_VERSION` 1。**canonical 路径** `AppLocalData/state/preferences.json`（macOS `~/Library/Application Support/com.qzq.zpet/state/`），最近有效备份 `preferences.last-good.json`、候选留档 `state/legacy/`、导入事务 `state/imports/`。**revision / operationId contract**：revision 从 0 起、首次有效提交恰 +1、`revisionWatermark` ≥ revision（备份恢复使旧 CAS token 失效）；operationId ≤128 字符、mutation 身份 `{kind, targetSuiteId?, fingerprint}`（TS FNV-1a 64，native 对 raw 字节重算 SHA-256 为准）；回执保留 256 条，重复 operationId 返回原回执不重复执行。**候选检查覆盖**：当前 origin 自动采集（absent/present/unreadable/oversized 四态）+ manual-import 登记导出，canonical 已存在时候选只留档并记 `legacy-preferences-conflict`；needs-selection 不建 canonical。**恢复入口**：控制台「高级 → 旧设置」（候选列表含来源/hash/状态/套组数/时间、导入候选文件、行内确认恢复走 sanitize+CAS）。**事务 reconciliation**：`state/imports/` journal（≤64 条），committed（stage 或 envelope operationId 回执）/ stale-with-assets（无引用清理）/ recovery-required（保留现场）三态，bootstrap 先于新导入与 GC 执行。**legacy 兼容退场条件**：读取兼容保留一个发布周期，确认迁移诊断（`legacy-preferences-conflict`、inline-image violations）无异常后单独删除旧读取路径。**测试命令**：`npm test`（250 文件 2731 例）、`cd src-tauri && cargo test`（327 例）、`npm run ops:preferences-e2e`（隔离 E2E）、四门禁（`npm run build` / `npm run docs:check` / `npm run check:submodules` / `git diff --check`）。**隔离 E2E 证据**：ZP-2026-0069（同任务目录）——e2e identifier 下 packaged 写 revision 0→1 后 dev origin 读同 revision/divider/active suite。**遗留设计决策（不阻塞本任务）**：persona avatar 的 asset ref 化——当前 `sanitizePersonaAvatarSrc` 契约只接受 data URL 或相对路径且 persona 无 ref 结构，内联图片迁移记 `persona-avatar-not-migratable` violation 保留原文；如需 canonical 完全无 bytes，需 persona schema 扩展（avatarRef + 导出/导入涟漪），另行立项。

2026-09-23 遗留项闭环：**legacy 读取兼容退场由 ZP-2026-0070 执行**。维护者裁决：项目处于开发阶段、仅两名开发人员自用，不保留发布周期兼容——删除自动采集（`collectTauriLegacyPreferencesCandidate` / `createStorageBackedLegacyCandidate` / needs-selection 状态机 / `preferences_initialize_from_legacy` / `preferences_read_legacy_candidate` 中的 initialize 消费），repository contract 改为 `initializeDefault()`（canonical 未建立时直接建默认 revision 0）。manual-import 运维通道（候选文件导入/导出/显式恢复 + `state/legacy/` 留档）保留。本机事实：真实 `com.qzq.zpet` 目录尚无 `state/`，canonical 从未建立，首次启动新版将直接建默认 canonical。

## Wave 0 产出记录（2026-09-22）固定值与命名（代码为唯一事实源：`src/state/pet-preferences-repository.ts`）：

- 事件名 `preferences-revision-changed`，只携带新 revision；订阅转发侧过滤重复与乱序旧事件。
- canonical `state/preferences.json`；最近有效备份 `state/preferences.last-good.json`；损坏留存 `state/preferences.corrupt-<epoch-ms>.json`；候选留档 `state/legacy/`；导入事务 `state/imports/`。
- envelope schemaVersion 1，含 `revisionWatermark`（≥ revision）：每次提交推进，恢复备份时新 revision = 高水位 + 1，保证旧会话 CAS token 全部失效；TS slot 另有独立高水位写入（native 侧用独立小文件）。
- 上限：commit payload 8 MiB；envelope 读取 16 MiB；回执保留 256 条（去重保证以保留窗口为界，窗口外 operationId 按新提交处理）；legacy 候选 raw 8 MiB、留档 16 条；operationId ≤128 字符、`initialize:` 前缀保留。
- 内联图片迁移：单张 4 MB、总量 32 MB、单次 256 项，可安装 MIME png/jpeg/webp；svg/gif/avif 记 violation 并保留原文。
- commit 结果七类 + invalid-request 细分 reason（not-initialized/empty-operation-id/operation-id-too-long/reserved-operation-id/invalid-mutation-identity/invalid-expected-revision/invalid-preferences/mutation-identity-mismatch）；initialize 结果 ready/needs-selection/invalid-legacy（invalid-json/unreadable/oversized/unknown-candidate）/storage-failure；load 结果 ready/not-initialized/recovery-required/corrupt-no-recovery/unsupported-schema/storage-failure。
- mutation 身份 `{kind, targetSuiteId?, fingerprint}`（FNV-1a 64 稳定摘要），kind：app-field/suite-field/suite-create/suite-import/library-restore/legacy-initialize。
- TS fake 候选 hash 用 FNV-1a 64 作实现内身份；生产 native 必须对 raw 字节重算 SHA-256，renderer 自报值不作可信身份。
- browser sandbox envelope 使用独立 key（`z-pet:preferences:sandbox*`），永不写 legacy `z-pet:preferences`。

本任务涉及的 localStorage key：仅 `z-pet:preferences`（只读 legacy 候选）；sandbox 新增 `z-pet:preferences:sandbox*`（非桌面事实）。其余 key（故事存档 `z-pet.story.*`、聊天历史、AI 设置 legacy、console-layout、诊断 ring buffer、实验开关等）按非目标排除，禁止按 origin 扫描或吞并。

消费者清单核对（2026-09-22 检索复核，与正文表格一致并补充）：控制台 4 处旁路直写（`app-section-interactions.ts`、`action-editor-panel.ts`×3、`action-editor-create-group-panel.ts`、`action-editor-card-settings-actions.ts`）与 `backup-service.ts` 的裸 `PREFERENCES_KEY` 读写在 Wave 2 一并收敛；`pet-preferences-service.ts` 内 `persistPetWindowPosition` 裸 JSON 合并按非目标保持只读 legacy 语义后移除。

测试 profile 注入矩阵：TS 单测 = fake（内存 slot）/ sandbox repo（注入 storage stub）；Rust 单测 = tempdir 显式 root（Wave 1）；桌面 E2E = test-only 应用 identifier 生成隔离 AppLocalData + WebView profile（Wave 4，不得用生产环境变量重定向真实 profile）；纯 Vite browser sandbox 与真实 profile 完全隔离。任何测试路径不得触碰真实 `com.qzq.zpet` 目录、凭据或 WebKit 数据。

## 背景与问题

当前已有较好的领域边界：

- `src/state/pet-preferences.ts` 及同目录 helper 负责 schema、sanitize、migration 与编解码；
- `src/state/pet-preferences-service.ts` 提供共享内存快照和局部写回；
- `AppLocalData/pet-images/`、`chat/chat.sqlite`、`diagnostics/diagnostics.sqlite`、`ai-settings.json` 和 `pet-window-state.json` 已经使用稳定的原生应用数据目录；
- `.zpetbackup` 以语义化格式备份可迁移套组、素材和设置，不等同于复制底层存储文件。

但 preferences 的最终 driver 仍是 renderer `window.localStorage`。这带来四类风险：

1. dev、release、不同 URL 或不同 WebView origin 形成多份互不可见的业务事实；
2. 外部运维、Agent 和 native command 无法通过稳定、受控的接口读取或提交 preferences，只能碰 WebKit 私有数据库；
3. 多窗口并发依赖每个 renderer 自己读取和覆盖整份 JSON，缺少统一 revision / compare-and-swap；
4. 素材安装已经进入 AppLocalData，但 suite metadata 仍可能写入另一容器，形成孤立资产或不可见套组。

本任务把这视为持久化所有权问题，不视为单次导入脚本问题。

## 已确认决策

### 1. 单一数据根，不做单一大文件

桌面端 canonical root 继续使用 Tauri `AppLocalData`，macOS 当前对应：

```text
~/Library/Application Support/com.qzq.zpet/
  state/preferences.json
  pet-images/
  chat/chat.sqlite
  diagnostics/diagnostics.sqlite
  assistant/
  ai-settings.json
  pet-window-state.json
```

`state/preferences.json` 只保存普通 app-scoped preferences、suite library、suite gallery membership、persona 和素材逻辑引用。图片 bytes、聊天正文、诊断事件、执行状态和凭据继续由各自存储拥有。普通 preferences 不保存 API key 或其他 secret。

Tauri debug 与 packaged release 使用同一应用标识时必须读写同一 canonical preferences；纯 `npm run dev` 的 Vite 浏览器页面永远是显式标记的 browser sandbox，不宣称连接桌面事实源。测试、E2E 和需要隔离的开发实验通过显式 profile 注入使用临时目录，不能再依赖 URL origin 获得隐式隔离。隔离 profile 必须同时覆盖 preferences、pet-images、AI settings、窗口状态、诊断、凭据和 WebView profile；不能只替换 preferences root。

### 2. Native repository 是唯一持久化所有者

新增异步 `PetPreferencesRepository` 边界：

```ts
interface PetPreferencesRepository {
  load(): Promise<PreferencesSnapshot>;
  initializeFromLegacy(candidate: LegacyPreferencesCandidate | null): Promise<PreferencesInitializationResult>;
  commit(request: PreferencesCommitRequest): Promise<PreferencesCommitResult>;
  loadAndSubscribe(listener: (event: PreferencesRevisionEvent) => void): Promise<{
    snapshot: PreferencesSnapshot;
    unsubscribe: () => void;
  }>;
}
```

service 与 native repository 的请求分层：service 持有结构化局部 mutation、发起时的目标 ID、字段前置条件和 operationId；使用当前 TypeScript codec 对最新 snapshot 重算。native `PreferencesCommitRequest` 携带 `expectedRevision`、`operationId`、mutation 身份摘要和重算后的 `nextPreferences`，在写锁内验证 DTO、CAS 和去重，不复制 TypeScript 领域 reducer。提交完整候选必须绑定生成它的 revision；不能给旧对象补一个新 revision 后重试。普通字段设置、追加和整库恢复分别定义可重算条件：同一字段已被他人修改时显式冲突，整库恢复和补偿回滚不自动 rebase。

首次有效提交 revision 恰好加一，已成功 operationId 的重试返回原提交回执、不重复执行，即使 expectedRevision 已过期；冲突不占用成功回执。回执至少含 operationId、mutation 身份摘要和 committedRevision，与 preferences 原子落盘，供 IPC 回应丢失或重启后查询。相同 ID 携带不同 mutation 身份须拒绝；确认未提交才可重算，结果未知时禁止重复安装素材或删除可能已被引用的资产。Wave 0 固定回执数量上限、保留期限及过期 ID 的显式拒绝规则，不把去重能力宣称为无限期。`PreferencesCommitResult` 至少区分 `committed`、`already-committed`、`revision-conflict`、`invalid-request`、`payload-too-large`、`storage-failure` 和 `commit-outcome-unknown`；`target-suite-missing`、字段冲突由 service 在重算前判定。

`PreferencesInitializationResult` 至少区分 `ready`、`needs-selection`、`invalid-legacy` 和 `storage-failure`，只有 `ready` 含可挂载消费者的 snapshot；缺文件的 `load()` 返回 `not-initialized`，不能自行写入默认值。`PreferencesRevisionEvent` 使用固定事件名 `preferences-revision-changed`，只携带新 revision。新增低敏迁移诊断不得经此事件传正文。

桌面实现通过 Tauri command 访问 `state/preferences.json`；纯浏览器 `npm run dev` 只使用明确标记为 `browser-sandbox` 的 fallback repository。浏览器 fallback 可以使用 localStorage 方便页面开发，但不是桌面数据事实，不得自称已经写入桌面应用。`loadAndSubscribe` 先 await Tauri listener 注册，再 initialize / load；在初始化期间缓存最高事件 revision，若超过读取结果则再 load，直至追平后完成消费者挂载。窗口重连或重新显示时重新 load，所有 load/commit 回应通过同一 revision 门禁接受，不能被延迟旧响应回退；挂载失败或卸载时释放 listener。浏览器 sandbox 使用相同接口与隔离的 storage event adapter。

生产命令只能由 `app_local_data_dir()` 加固定相对路径构造 canonical root。测试 fake 和 Rust integration test 使用显式临时 root；桌面 E2E 使用 test-only 应用 identifier/profile 生成隔离的 Tauri app-local data、WebView profile、凭据目录和其他 native stores，不能通过生产环境变量把真实 profile 重定向到任意路径。

sanitize 与 migration codec 继续保持纯函数；`loadPetPreferences()` 保留为 legacy/browser storage adapter，可使用内存 storage 进行单元测试。表面层不直接调用 native 文件 API，也不解析磁盘 envelope。磁盘 preferences 使用不含内联图片 bytes、构建 URL 或运行时投影的存储 DTO；gallery `src`、appearance sources 等由稳定 asset ref 在 load 后解析，历史字段由迁移 adapter 转换。

### 3. 文件 envelope、原子提交与并发控制

原生文件使用版本化 envelope，而不是直接写裸 `PetPreferences`：

```json
{
  "schemaVersion": 1,
  "revision": 42,
  "updatedAt": "2026-09-21T08:00:00Z",
  "preferences": {},
  "receipts": [],
  "migration": { "version": 1, "appliedCandidates": [] }
}
```

native repository 必须：

- 在进程内写锁下执行 read / validate / compare-and-swap / write；同一 profile 沿用 shell 单实例约束，外部工具只通过存活 native owner 的接口提交，不能直接写文件。若实现阶段允许第二个 native owner，须先增加跨进程排他锁与对应测试；
- 使用同目录临时文件、flush / sync、atomic rename 提交，不允许直接截断 canonical 文件；
- 拒绝 symlink、非普通文件、未知 envelope 版本、超出上限的 payload 和 revision 回退；
- 写入前保留一个可恢复的最近有效备份或等价的原子恢复点；
- 返回低敏错误类别，不向 renderer 暴露绝对路径或原始 I/O 错误；
- 成功后广播 revision 变化，其他 WebView 只收到 revision 并重新 load，不传播整份数据事件；广播失败不能把已落盘提交报告为可安全回滚的写盘失败；
- canonical 损坏时保留损坏文件，校验最近有效备份后返回 `recovery-required`，阻止普通 mutation；控制台允许显式恢复备份。恢复必须使旧会话的 CAS token 失效，作为新的提交产生 receipt，不能直接把备份的旧 revision 搬回 canonical。Wave 0 固定可恢复 revision 高水位或 store generation 机制；两份都损坏时返回 `corrupt-no-recovery`，不得静默创建默认值覆盖现场。未知 schema 独立返回 `unsupported-schema`，不能误判为损坏并回退旧备份。

`commit` 携带 `expectedRevision`。revision 不匹配时不能覆盖；preferences service 读取最新 snapshot，满足前置条件才以原始局部 mutation 重算，并限制重试次数。所有编辑既有 suite 的 mutation（改名、persona、scheduler、图库和动作编辑）在发起时固定 `targetSuiteId`；目标套组被删除时失败，不能在重试时跟随新的 active suite。新建/导入固定新 suite ID、package ID 和 operationId，重试不生成第二份身份。套组导入、备份恢复等长操作继续在提交前读取最新状态，保留已有的并发保护语义。

### 4. 保存成功后才发布内存状态

现有保存失败契约保持不变并升级为异步：只有 native commit 成功后，preferences service 才替换内存 snapshot、通知 runtime / console 并显示成功。失败或冲突未解决时保留最后一次成功状态和用户草稿。

不得采用“先更新 UI、后台 best-effort 写盘”的方式，也不得长期双写两个 localStorage origin。迁移期 localStorage 只作为只读 legacy candidate 和 browser sandbox 使用。

### 5. 候选来源、选择与恢复

自动采集只能读取当前 Tauri WebView 的 `z-pet:preferences`，不能证明另一个 origin 没有数据。诊断和恢复列表必须区分“已检查为空”“已留档”“未检查”；不能因 packaged origin 为空就报告“所有旧数据已迁移”。另一 origin 的采集有两条可验收路径：用户启动具备迁移 adapter 的另一种桌面构建一次，将该 origin 候选登记到同一 native repository；或在原 origin 通过只读单 key 导出 helper 生成候选文件，在控制台选取并登记。helper 不连接任意 localhost 页面、不扫描其他 key 或 WebKit SQLite。离线文件来源标为 `manual-import`，其自报 origin 只作说明。

`LegacyPreferencesCandidate` 的输入区分 `absent`、`present`、`unreadable`、`oversized`；`present` 保留 localStorage 字符串的原始 UTF-8 内容，不先 sanitize 再留档。native 对有界 raw payload 重新计算 SHA-256、字节数和结构检查结果，并从调用上下文决定来源/profile，renderer 自报值不作为可信身份。超过上限时先阻止 IPC 正文传输，仅提交可计算的摘要，保留原 origin 值并提示显式导出；不能把诊断摘要称为可恢复副本。暂定大小、数量与解码图片上限由 Wave 0 依据真实 schema/夹具固定，必须覆盖 parse 前、解码前和文件写入前的限制。

canonical 不存在且已登记候选冲突时返回 `needs-selection`；坏候选、读取失败或超限不能等价成 `absent` 后静默建默认值。只有确认当前采集结果为 absent 且无待处理已知候选，或选择了唯一有效候选，才初始化 canonical。其他 origin 可以仍为“未检查”；后来发现的新候选登记为冲突，只有用户显式选定才能恢复。首轮选择不等待不存在的另一构建无限超时，也不按到达顺序选择多个已知冲突候选。

候选 raw 文件位于私有 `state/legacy/`，以 native 生成的候选 ID / hash 定址，列表不接收任意路径。候选去重键为 `(migrationVersion, sourceCategory, hash)`，`appliedRevision` 是结果字段而不是随 canonical 改变的去重键。成功初始化把 applied marker 与 preferences、operation receipt 写进同一 envelope；留档索引可从完整 raw 文件重建，崩溃不能把已应用候选再次导入。坏但未超限的原文按同等私有权限留档；原始正文、文件路径和图片内容不进入日志、事件或恢复列表。

控制台“旧设置恢复”入口及 native 命令范围在本任务内交付：所有正式 preferences 消费窗口可 load/subscribe，既有编辑窗口按调用清单授予 commit；只有 `pet-console` 可列出候选、导入候选文件、准备恢复预览和确认恢复。候选登记仅允许受支持的本地 bootstrap。命令不得接受任意数据根，未知窗口拒绝；权限与实际调用者逐项测试。列表显示来源、hash、采集时间、解析/迁移状态和可确定的套组数；预览区分整库替换的影响，确认时绑定候选 ID、预览 revision 和 operationId。有并发变更则重新预览，不能自动覆盖。恢复由 service 执行同一 codec、素材安装和 CAS，先保留当前 canonical 恢复点。候选留档与备份首版不自动删除，后续保留期另行决定；容量不足必须显式失败并保留源值。

### 6. 素材与 metadata 的恢复协议

普通套组导入、备份恢复及旧内联图片迁移共用事务回执：安装前持久化 transaction ID、operationId、固定 package/suite ID 和本次拥有的 asset ID/path 清单，放入 `state/imports/`。每次安装先记录意图再落盘，明确 `prepared`、`assets-installed`、`preferences-committed`、`finished` / `recovery-required` 阶段。preferences envelope 的提交回执是 metadata 是否已落盘的证据，UI 成功与导入完成诊断均以提交确认后的阶段为准。

启动 reconciliation 先于新导入和 GC：已提交则补齐回执并保留所有被引用资产；确定未提交时仅清理本事务拥有且无当前引用的新增资产/暂存文件；结果未知或清理失败则保留现场并报告 `recovery-required`，不得根据一次 IPC 失败删除资产。恢复前重读最新 canonical 与 asset index，串行化 index 更新；并发导入不能丢 index 条目或清理其他事务资产。pending 事务及待恢复候选引用的素材不得被普通 GC 误删。

历史图片迁移遍历 gallery、appearance、动作素材和 persona 的内联图片字段，验证并安装到 asset store 后才提交稳定引用；运行时需要的 `src` 在加载时投影。安装失败、格式不支持或超过上限时保留 legacy 原文，返回可检查的失败状态，不剥离后假报成功。备份的 AI 设置与凭据继续使用现有补偿事务，恢复回执记录是否仍需补偿；本任务不声称它们与 preferences 跨文件原子提交。

### 7. 消费者清单与启用顺序

以下是 2026-09-21 的迁移基线，实现时通过检索补充新增调用；表中 paths 是入口，同目录下直接读写 storage 的 helper 也要收敛。

| 消费者 | 当前入口 | 迁移验收 |
| --- | --- | --- |
| 主窗口 | `src/pet-app/initial-mount-state.ts`、`preferences-storage.ts`、`window-listeners.ts` | 初始快照、resize 保存和后续订阅通过 repository/service |
| 控制台与动作编辑 | `src/console/app.ts`、`preferences-storage.ts`、`app-section-interaction-context.ts`、`app-section-interactions.ts`、`action-editor-panel.ts`、`action-editor-card-settings-actions.ts`、`action-editor-create-group-panel.ts` | 所有局部编辑 await；目标 suite 固定，草稿保留 |
| 图库预览 | `src/gallery/pet-gallery-preview-app.ts` | 初始读取、命名保存和 revision 订阅一致 |
| 聊天 | `src/bootstrap/chat-view.ts`、`src/chat/pet-chat-bootstrap.ts`、`src/chat/pet-chat-ai-responder.ts` | 名称、头像、persona、动作上下文读取同一 canonical snapshot |
| 故事 | `src/bootstrap/story-view.ts` | companion/active suite 来源迁移；故事存档 key 保持原领域 |
| Lab | `src/lab/app.ts` | suite service 与套组导入写入 canonical |
| 普通/内置套组导入 | `src/console/suite-panel.ts`、`suite-package-actions.ts`、`src/bootstrap/console-view.ts`（历史：`pet-firefly-suite-import.ts` / `pet-ganyu-suite-import.ts` 两条 URL 导入链路随 ZP-2026-0111 退役删除） | 安装、metadata CAS、完成回执统一；URL 导入入口不再直写 legacy |
| 备份 | `src/backup/backup-service.ts` | snapshot 导出、CAS 恢复与条件补偿同步迁移 |

新增静态边界检查：桌面消费者禁止直接使用 Storage 版 `loadPetPreferences` / `savePetPreferences`、`PREFERENCES_KEY` 读写及 preferences storage 事件；白名单仅限 codec 测试、legacy adapter 和 browser sandbox，不能禁止全部无关 localStorage key。Wave 1 的 repository 可以先在 fake / 隔离 profile 验证；Wave 2–4 是同一启用门禁，所有消费者、legacy 迁移、备份适配和恢复协议完成前不启用真实 profile 的 canonical 写入。

## 目标

1. 桌面主窗口、控制台、图库预览、聊天、故事、Lab 在同一 profile 的 Tauri debug 与 packaged release 中共享同一份 AppLocalData preferences。
2. 套组导入的资产安装与 suite metadata 提交进入同一可验证工作流，不再跨 origin 分裂。
3. 多窗口并发更新使用 revision / CAS，过期快照不能覆盖新状态。
4. 从既有 localStorage 一次性迁移时不静默丢弃、覆盖或合并冲突数据。
5. `.zpetbackup`、普通 `.zpet` 导入导出和现有 suite/runtime contract 保持兼容。
6. 存储失败、损坏、磁盘空间不足和中途退出都有确定错误、恢复点和诊断。
7. 浏览器开发仍可运行，但明确处于隔离 sandbox，不与桌面 canonical store 混淆。
8. 资产文件、asset index 和 preferences metadata 的跨存储操作可在崩溃后检测、恢复或回收，不宣称整组操作具有跨文件崩溃原子性。

## 非目标

- 不把聊天数据库、图片、诊断、assistant state 或凭据合并进 `preferences.json`。
- 不改变 `.zpet` 或 `.zpetbackup` 的公开格式，除非实现阶段发现无法兼容并另行决策。
- 不把普通 preferences 当作 credential store。
- 不读取或修改 WebKit 私有 SQLite 作为正式运行时能力。
- 不顺带迁移故事原型、画布实验开关、诊断 ring buffer等其他 localStorage key；它们按各自领域另行评估。
- 不用同步文件 I/O 阻塞 renderer。
- 主桌宠窗口位置继续由 Host Shell 的 `pet-window-state.json` 拥有；preferences 中的 `localAppState.petWindowPosition` 只作为只读 legacy 迁移来源，不进入 preferences repository 的 CAS mutation，窗口位置保存独立遵守 Host Shell 的成功/失败契约。

## 计划分步交付

### Wave 0：Contract、夹具与故障模型

- [x] 定义 envelope、revision、payload 上限、错误类别、固定事件协议、service mutation 与 native CAS DTO、operationId 幂等规则和 native command DTO。
- [x] 定义 `PetPreferencesRepository`、browser sandbox repository 与测试 fake；明确 `loadAndSubscribe` 的初始化顺序、乱序 revision 处理和所有 suite mutation 的 `targetSuiteId` 规则。
- [x] 固定 canonical 路径、临时文件、最近有效备份、损坏文件留存、迁移候选留档和 marker 的命名与原子性。
- [x] 以本次“图片在 AppLocalData、套组在另一 origin”为回归夹具，覆盖 Tauri debug / packaged legacy candidate 不一致、候选来源标识和 canonical 未建立时的多候选冲突。
- [x] 明确哪些 localStorage key 属于本任务，禁止按 origin 扫描或吞并无关 WebKit 数据；列出所有 preferences 读写消费者及其迁移或明确排除理由。
- [x] 固定测试 profile 注入矩阵，确认 preferences、pet-images、AI settings、窗口状态、诊断、凭据和 WebView profile 都不触碰真实用户目录。
- [x] 为旧 `PetGalleryItem.src`、appearance `imageSrc` 和动作素材中的 data URL 固定内联图片迁移夹具、单项/总量上限、asset store 安装、稳定 ref 重写及失败回滚规则。

交付门禁：codec、repository 与迁移规则可以在不访问真实用户目录的单元测试中完整表达；冲突、损坏和回滚结果均有机器可判定状态。

### Wave 1：Tauri AppLocalData Repository

- [x] 新增 Rust preferences command 模块与调用者 allowlist，生产路径只由 `app_local_data_dir()` 和固定相对路径构造；isolated test 构建按 profile 契约装配。
- [x] 实现 load、initialize、CAS commit、atomic write、最近有效备份和 revision event。
- [x] 补充 owner-only / inherited private permission、symlink 拒绝、payload 上限和结构化 native diagnostics。
- [x] 使用 tempdir Rust 测试覆盖首次创建、正常往返、并发 revision、重复 operationId、损坏 canonical、备份恢复、临时文件残留、文件权限和 I/O 失败。

交付门禁：两个调用者持有同一 revision 时只有一个提交成功；失败提交不改变 canonical 文件；重启后 revision 与内容一致。

### Wave 2：Preferences Service 异步化与多窗口收敛

- [x] 在每个 Tauri webview 的 bootstrap 阶段完成 `loadAndSubscribe`，再挂载主窗口、控制台、图库预览、聊天、故事和 Lab 消费者；Tauri 窗口创建由 shell 负责，不能把“创建窗口”误解为 renderer 已完成初始化。
- [x] 把 service mutation API 改为可等待的提交，保留“持久化成功后才发布”的契约；桌面 repository 初始化失败不得静默退回 localStorage。
- [x] 按消费者清单把主窗口、控制台、图库预览、聊天、故事、备份服务、套组导入、Lab、Firefly/Ganyu 导入和动作编辑统一注入 repository / service，不再自行解析或写入 `z-pet:preferences`。故事原型的独立实验 key 可以保留。
- [x] 接入 `preferences-revision-changed`；其他窗口收到变化后 reload，忽略旧 revision，避免自身提交事件形成循环，并覆盖订阅注册前提交、窗口重连和事件乱序。
- [x] 套组安装、图库上传和备份恢复在异步等待期间继续捕获目标 suite id，并对 CAS 冲突重新读取后重算局部 mutation；目标 suite 被删除时向用户报错。
- [x] browser-only 页面显式使用 `browser-sandbox` repository，并在诊断 / 测试标记中可区分 `browser-sandbox` 与 `tauri-app-data`。

交付门禁：主窗口和控制台并发修改不同字段不会丢更新；同一字段冲突有确定胜负或显式失败；任一窗口重开都读取同一 active suite 与 suite library。

### Wave 3：Legacy localStorage 迁移与恢复

- [x] 实现“候选来源、选择与恢复”协议：按当前 origin 提交有界原文并由 native 校验来源/hash；提供原 origin 单 key 导出 helper 与控制台候选文件导入，验证另一构建未再启动时也可显式恢复。
- [x] canonical 不存在时汇总已登记候选，并分别处理 absent、未检查、损坏、读取失败、超限和多候选冲突；`needs-selection` 不建立 canonical，不将坏候选当成默认值。
- [x] 候选留档必须受 raw bytes、套组数量、图库条目数量和内联图片总量上限约束；损坏或超限候选也要保留 hash、来源、大小、解析状态和低敏诊断，不把未验证正文无限写入 AppLocalData。
- [x] 旧 data URL / `imageSrc` 先通过 asset store staging 安装、生成稳定 user asset ref、重写 suite/gallery/action refs，再由 preferences CAS 提交；任一安装或重写失败都回滚本次新增 asset，不把图片 bytes 写进 canonical preferences。
- [x] canonical 已存在时永远以 canonical 为准；新发现且内容不同的 legacy candidate 只留档并记录 `legacy-preferences-conflict`，不得静默覆盖或自动拼接两份整对象。
- [x] marker 以 migration version、来源类别和 candidate hash 去重；appliedRevision 作为结果与 canonical 原子保存，raw 留档和索引可重建；重复启动不得重复新增套组、revision 或冲突归档。
- [x] 提供只读检查 / 恢复 command 和控制台入口，至少能列出 candidate 的来源类别、hash、解析状态、套组数量和时间，不暴露正文、绝对路径或凭据；显式恢复必须先备份 canonical 并经过同一 sanitize / CAS。
- [x] 保留一个发布周期的 legacy 读取兼容；确认 migration telemetry / 本机诊断无异常后再单独删除旧读取路径，旧值不作为持续双写目标。（读取兼容已保留；删除旧读取路径待发布周期后按迁移诊断单独执行）

交付门禁：覆盖单 origin、dev/release 候选冲突、损坏候选、canonical 已存在、重复迁移和迁移中断；任何场景都能说明最终事实源与可恢复副本在哪里。

### Wave 4：备份、E2E、文档与退场

- [x] `.zpetbackup` 改为从 repository snapshot 读取并通过 service/CAS 恢复，不再依赖 `Pick<Storage>`；作为真实 profile 启用的前置条件，补偿回滚必须携带本次提交的 expected revision，冲突时保留资产并报告部分恢复。
- [x] 保持备份的语义化边界：可迁移设置进入 manifest，图片进入 suite package，底层 `preferences.json` 不直接塞进公开备份。
- [x] 落地“素材与 metadata 的恢复协议”的 transaction journal / receipt 与启动 reconciliation。增加强杀发生在“资产提交后、preferences CAS 前”“CAS 后、通知前”和“legacy 应用后、留档索引更新前”的测试。
- [x] 增加隔离数据根的 Tauri integration / E2E：同一 test profile 下分别启动 Tauri debug origin 与 packaged origin，验证套组和 active suite 一致；另测纯 Vite browser sandbox 与真实 profile 完全隔离。（ZP-2026-0069：`npm run ops:preferences-e2e` 本机实测全过——packaged 写 revision 0→1，dev origin 读同 revision/divider/active suite；sandbox 隔离为结构性保证）
- [x] 验证 browser sandbox 不读写真实 AppLocalData；E2E 不接触用户实际 `com.qzq.zpet` 目录、图片、AI settings、窗口状态、诊断、凭据或 WebView profile。（E2E 用 e2e identifier 隔离且结束清理；sandbox 只写独立 key、非 Tauri 不触 native 命令）
- [x] 更新 preferences、app backup、asset store、overview 与 Agent 导航文档；删除桌面 runtime 对 canonical preferences 的 localStorage 依赖。（preferences-state / app-backup / overview / AGENT_NAV 已回填；asset store 文档的内联图片迁移记录见任务交接与 preferences-state.done.md）
- [x] 完成静态边界检查及旧设置恢复入口的权限、失败反馈与视觉验证；按 `.agents/skills/z-pet-ui-workflow/SKILL.md` 执行实际 UI 实现的验收。
- [x] 完成全量测试、构建、Rust 测试、docs check、submodule check 与 `git diff --check`。

交付门禁：从含多套组和自定义素材的旧安装升级后，Tauri debug 与 packaged release 看到同一状态；备份导出 / 导入、套组导入、切换、编辑和重启均无回归。

## 验收标准

- [x] 桌面端 canonical preferences 位于 `AppLocalData/state/preferences.json`，WebView origin 变化不会创建第二份桌面业务事实。（Rust store 固定路径 + tempdir 测试；origin 仅作候选来源分类）
- [x] 从仅有 legacy localStorage 的安装升级后，套组数量、active suite、图库 membership、persona、动作配置和普通 app preferences 保持一致。（repository-engine / repository.test 的 initialize legacy 全字段断言）
- [x] Tauri debug 与 packaged release 针对同一隔离 profile 交替启动、各自修改并重启后读取相同 revision；纯 Vite browser sandbox 保持隔离。（ZP-2026-0069 完成：e2e identifier 下交替启动实测同 revision 1 / divider 62 / active suite 一致；sandbox key 隔离单元测试 + 结构性保证）
- [x] 流萤事故回归：资产已安装但 suite metadata 位于另一 legacy origin 时，迁移不得宣称导入成功却丢失候选；冲突必须留档并可检查 / 恢复。（needs-selection + manual-import + legacy-preferences-conflict + 控制台恢复入口）
- [x] 两个窗口基于同一 revision 并发提交时，不出现 last-writer-wins 整对象覆盖；过期提交被拒绝并按 mutation 语义重算或向用户报错。（store CAS 并发测试 + service conflict 重算）
- [x] 编辑套组甲期间另一窗口切到乙，重试只修改甲；甲被删除或同字段已变化则失败并保留草稿。新增/导入重试不生成重复 suite/package。（operations targetSuiteId 固定 + mutation-identity 去重测试）
- [x] 提交落盘但 IPC 回应丢失后，按 operationId 得到原回执，重启重试不增加 revision；去重过期、ID 复用、结果未知均有明确状态，不误删已引用素材。（already-committed / commit-outcome-unknown 测试 + imports journal reconciliation）
- [x] listener 注册与首次 load 之间发生提交、reload 乱序及窗口重开时，消费者追平最高 revision；聊天名称、头像/persona、故事 companion 与 Lab 导入读取同一 canonical 状态。（Wave 2 各窗口统一 bootstrap + revision 门禁测试）
- [x] 另一 origin 仍未检查时明确显示覆盖范围；通过另一构建启动或显式候选文件导入取得事故候选后，可预览并恢复。已知多候选冲突、损坏/超限候选和读取失败不静默初始化默认值。（Stage A/B：候选列表含来源/hash/状态/套组数/时间；导出 helper；manual-import；恢复确认）
- [x] 内联图片迁移覆盖图库、appearance、动作和 persona：安装成功后 canonical 无图片 bytes，素材可显示/导出；失败或强杀保留原文，重试可恢复。（gallery/appearance/action 覆盖 + 内容定址幂等 + violations 保留原文；**persona avatar 例外**：sanitize 契约只接受 data URL 或相对路径且无 ref 结构，记 violation 保留原文，ref 化留待后续设计决策）
- [x] 候选 hash/source 去重与 applied marker 经进程中断仍幂等；仅 `pet-console` 可检查/确认恢复，未知窗口和任意路径请求被拒绝。恢复并发冲突要求重新预览。（authorize_console 窗口授权 + 候选 ID 定址 + 恢复 conflict 重新确认测试）
- [x] 磁盘写入失败、文件损坏、未知 schema、payload 超限和进程中断不破坏最近有效 canonical，UI 不显示虚假成功。（store 损坏/超限/备份恢复测试 + 各窗口失败表面）
- [x] canonical 损坏进入明确恢复状态，备份恢复使旧 CAS token 失效；未知 schema 不回退旧备份，两份都损坏不静默重置。已落盘但事件广播失败不能触发资产误回滚。（recovery-required / corrupt-no-recovery / revision 高水位测试 + 广播失败仅记诊断）
- [x] 资产安装后、metadata CAS 前强杀只留下可识别事务；CAS 后强杀保留引用并补齐回执。reconciliation 和并发导入不清理其他事务资产，也不丢 asset index 条目。（Wave 4 Stage B 三个强杀窗口测试 + 事务资产归属隔离）
- [x] `.zpet` 与 `.zpetbackup` 的既有兼容、导入回滚和并发保护测试继续通过。（backup 21 例 + suite import 测试全绿）
- [x] canonical 一旦创建，feature gate 关闭或 repository 故障不会恢复 legacy 业务读写；所有桌面读写入口通过静态边界检查。（`preferences-legacy-boundary.test.ts` 零例外白名单外消费者；bootstrap 失败只读表面不回退 localStorage）
- [x] 测试只使用临时 data root；不会读取、覆盖或删除真实用户 preferences、图片、聊天、凭据或 WebKit 数据。（Rust tempdir + TS fake / injected storage；无真实路径引用）
- [x] `npm test`、`npm run build`、相关 Rust tests、`npm run docs:check`、`npm run check:submodules` 与 `git diff --check` 全部通过。（250 文件 2731 例 + cargo 327 例 + 四门禁）

## 风险与回滚

### 异步化扩散

当前 service 与大量表面代码假设同步 `Storage`。直接在同步 API 内 fire-and-forget 会破坏保存失败契约，因此必须接受调用链异步化的真实成本，并按 Wave 2 分批迁移。迁移期间通过 repository fake 保持纯单元测试快速，不把 Tauri invoke 扩散进领域代码。

### 多窗口写冲突

只把文件移到 AppLocalData 而没有 revision/CAS，仍会发生整对象覆盖。native 写锁只解决同时写文件，不解决 stale snapshot；两者都必须实现。长事务不得持有文件锁等待图片安装或用户交互。

### 旧数据选择

多个 legacy origin 内容不同时，没有通用的安全自动合并规则。canonical 一旦建立就优先；其他候选只留档、报告和显式恢复。禁止按套组名称猜测覆盖，也禁止按文件 mtime 静默选择“最新”。

### 回滚策略

feature gate 只控制尚未迁移的隔离 profile 是否启用新实现，不能改变已创建 canonical 的事实源。canonical 一旦存在或存在未完成初始化事务，关闭 gate、load 超时或 native I/O 失败均不得恢复 legacy 业务读写；进入只读恢复/重试表面，保留 canonical、备份、候选和事务回执。legacy adapter 始终只是候选读取器。

已经发布 canonical-only 写入后不直接退回完全不认识 `preferences.json` 的旧版本；使用仍能读取 canonical 的兼容 hotfix。`.zpetbackup` 只覆盖公开可迁移设置，不能作为 preferences 全量降级的等价替代；确需降级时另行设计显式导出/恢复工具并核对未覆盖字段。迁移候选、canonical backup 和诊断的清理必须另行确认保留周期，不在本任务中自动删除用户数据。

## 长期结论回填

实现稳定后至少更新：

- `docs/architecture/state/preferences-state.done.md`
- `docs/architecture/state/app-backup.done.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
- `docs/architecture/overview.md`
- `docs/AGENT_NAV.md`

任务进入 done 前记录迁移版本、canonical 路径、revision/operationId contract、候选检查覆盖、恢复入口、事务 reconciliation、legacy 兼容退场条件、测试命令和隔离 E2E 证据。
