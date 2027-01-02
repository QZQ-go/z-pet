# Preferences / App State

> 状态：done
> 维护人：qzq
> 最后更新：2027-01-02（内置小 Z 首次见面资格与桌宠轻弹偏好）
> 更新触发：ActionGroup V2 与 actionRoutes canonical 持久事实收敛；套组动作模板迁移、显式选择持久化或退休 ID 失效边界变化；内置套组启动刷新、提交保护与本机展示偏好归属变化
> Verified: 2027-01-02
> Code-Anchor: src/shell/pet-first-meeting.ts#consumeFirstMeeting
> Code-Anchor: src/state/pet-interaction-settings.ts#desktopPetSettings
> Code-Anchor: src/state/pet-desktop-setting.ts#persistDesktopPetSetting
> Code-Anchor: src/state/pet-touch-bounce-preferences.ts#resolvePetTouchBouncePreferences
> Code-Anchor: src/pet-app/runtime-preferences.ts#syncPetRuntimePreferences
> Code-Anchor: src/state/pet-preferences-types.ts#PetSuiteLibrary
> Code-Anchor: src/state/pet-preferences-repository.ts#PreferencesSnapshot
> Code-Anchor: src/state/pet-preferences-repository-service.ts#createPetPreferencesRepositoryService
> Code-Anchor: src/state/pet-preferences-bootstrap.ts#convergeInlineImages
> Code-Anchor: src/state/pet-preferences-service-operations.ts#createPetPreferencesOperations

## 职责

`Preferences / App State` 负责回答四件事：

1. 哪些用户配置会被持久化并在下次启动时恢复
2. 这些配置在进入运行时或控制台前，如何被 default、sanitize、migrate
3. 多个窗口或多个编辑表面如何共享同一份配置事实
4. 桌宠套组数据、本机应用状态和本机凭据如何保持分层

它不是控制面本身，也不是运行时本身。它位于二者之间，负责把“存储中的配置”整理成“应用里可消费的配置”。

## 持久化事实源（ZP-2026-0067 起）

桌面端唯一持久化所有者是 **native preferences repository**：

- canonical 文件位于用户 profile 的 `~/.zpet/data/suite-library/preferences.json`（版本化 envelope：schemaVersion、revision、revisionWatermark、receipts、migration markers）；同一 profile 的 Tauri debug 与 packaged release 读写同一文件，WebView origin 变化不再产生第二份桌面事实。路径由 `src-tauri/src/profile.rs` 解析，Tauri 的 AppData / AppLocalData 只剩 application support；分区合同与隔离规则见[用户 profile 存储](./user-profile-storage.done.md)。
- 写入走 revision / CAS + operationId 幂等回执 + 原子写 + 最近有效备份（`preferences.last-good.json`）；`preferences-revision-changed` 事件只携带新 revision，其他窗口记录最高已观察 revision，并以有界 reload 追平。reload 失败保留最后成功快照，卸载后完成的读取不再发布。
- 内置套组 `default-suite` 是当前应用资源的缓存。启动时经 `refreshBuiltinPet` 校准活动投影与原生宿主读取的记录，存在差异才经 `builtin-refresh` 提交。用户操作不能提交该类型。普通写入在操作层和仓库服务检查目标与候选内容，宿主按写锁内的版本复核内置记录。整库恢复使用本机内置身份，个人记忆独立持久化。[应用内置默认桌宠](./builtin-default-pet.done.md)
- 套组追加（`suite-import`）在 `committed` / `already-committed` 后额外落一份安装证据 `install-jobs/evidence/<operationId>.json`（application support，Tauri AppLocalData）（operationId → 实际 suiteId + committed revision）。滚动回执只有 256 条，安装结果的持久对账以这份证据为准；写证据失败只记诊断，不否定已成立的提交。
- 显式整包升级与恢复使用独立 `suite-package-upgrade` / `suite-package-restore` mutation，绑定 `targetSuiteId` 和 expected revision；成功提交后同一 preferences CAS 交换 current 与唯一 `suiteRecoverySlots` 快照。目标是当前激活套组时，同一次保存以替换后的套组为事实源重新派生顶层投影。损坏快照仅由 `suiteRecoveryCorruptSuiteIds` 标记，不伪装为可恢复版本；快照不导出到开放桌宠包。
- **套组移除身份保全（ZP-2026-0155 交付的 0154-A 切片）**：native commit 在同一串行写锁内、CAS 通过后、canonical 替换之前对比旧 / 新套组集合，为被移除、绑定专属工作区且该目录已存在的套组，在其私有目录 `<profile>/data/assistant-private/<sha256(suiteId)>/space.json` 写入版本化身份 sidecar（原 suiteId、最后已知名称、登记时间、来源 `delete-preservation`）；使用共享工作区的套组不产生保留项（ZP-2026-0181）。已有同身份 sidecar 幂等跳过；符号链接、非目录、损坏或身份不符的 sidecar 拒绝覆盖；保全失败时提交按可重试 storage-failure 中止、canonical 不变。无套组移除的提交不做任何额外 I/O。`restore_backup()`（旧 canonical 已损坏、旧集合不可读）不在该切片覆盖范围，空间目录发现与归属待确认由 ZP-2026-0154 承接。实现：`src-tauri/src/commands/preferences/space_preservation.rs`。
- **提交证据查询（ZP-2026-0155）**：`preferences_operation_evidence`（仅 `main` 窗口）以三态（confirmed / absent / unknown）+ 原提交 revision 回答某 operationId 是否已提交，供外部管理通道的崩溃恢复门控；unknown 不得解释为未提交。
- TS 侧经 `PetPreferencesRepository` 边界（`load` / `initializeDefault` / `commit` / `loadAndSubscribe`）访问；`src/state/pet-preferences-tauri-repository.ts` 是 Tauri 实现，`pet-preferences-repository-engine.ts` 是纯函数语义基线（fake / browser sandbox 共用）。
- 各窗口统一经 `bootstrapPetPreferences()`（`pet-preferences-bootstrap.ts`）完成 loadAndSubscribe（canonical 未建立时以默认值初始化，revision 0），再挂载消费者；bootstrap 失败渲染只读失败表面，不静默退回 localStorage。
- 纯浏览器开发页面使用显式标记的 browser sandbox repository（独立 `z-pet:preferences:sandbox*` key），不宣称写入桌面事实。
- legacy `z-pet:preferences` localStorage **不再被自动采集**（ZP-2026-0070）：canonical 未建立时直接初始化默认值，没有 needs-selection 状态机。存量 legacy 数据可通过保留的候选文件导入（`preferences_import_legacy_candidate` 登记 `state/legacy/` 留档）、当前 origin 单 key 导出 helper 与显式恢复逻辑（sanitize + CAS 整库替换）迁移；canonical 已存在时新登记候选只留档并记录 `legacy-preferences-conflict`。候选恢复代码位于 `src/console/legacy-recovery-panel.ts` + `src/state/pet-preferences-legacy-recovery.ts`，当前控制台不挂载该面板。
- 静态边界检查（`src/state/preferences-legacy-boundary.test.ts`）保证桌面 runtime（非测试）不再 import Storage 版 `loadPetPreferences` / `savePetPreferences` / `PREFERENCES_KEY`（白名单仅 `src/state/` codec/adapter 与测试）。
- **Node 侧离线写方（ZP-2026-0148）**：`ops/import-zpet.mjs` 对同一个 canonical 文件按同一语义做离线写入，供套组恢复与跨机搬运使用。它复用 `PreferencesRepositoryEngine`（TS 语义基线）加文件 slot，因此仍是 last-good 先写 → canonical 原子替换 → revision watermark → operationId 回执，不直接改 JSON；前提是**应用未运行**（避免与运行期 CAS 竞争后被静默覆盖），写入前必须备份 `suite-library/` 与 `assets/installed-assets.json`；入口参数为 `--data-root <profile>/data`。该写方只做套组追加（kind `suite-import`），不切 active suite、不动 AI 设置与凭据。

内联图片迁移：canonical / legacy 候选中的 data URL 图片在 bootstrap 后经 `pet-preferences-inline-image-migration.ts` 安装到 asset store（内容定址 `user:imported/legacy-preferences/<sha256 前 40>`，幂等），重写为稳定 user asset ref 后 CAS 提交；迁移开始时原子取得快照与 revision，提交必须显式携带该 revision，安装期间若发生并发写入则冲突，不会以旧候选覆盖新设置。不支持的格式、超限与失败保留原文并记录 violation。persona avatar 当前受 sanitize 契约约束保留 data URL 原文（模型缺口，见任务 ZP-2026-0067 记录）。

## 当前包含什么

当前 `PetPreferences` 是共享偏好设置的持久化入口，并且已经开始承接 suite library。它包含以下会被保存或投影的配置：

- `petScale`
- `schedulerConfig`
- `restConfig`（旧数据兼容投影；新保存 / 新导出的 suite schema 不再写入）
- `appearanceSources`
- `actionEditorActionGroupSettings`
- `actionGroupsV2`（动作组 v2 canonical storage，显式 `version: 2`）
- `actionRoutes`（动作触发、selection、pool 与 completion 的 canonical route storage，显式 `version: 1`）
- `actionTemplatePlaybackVersion`（套组播放语义版本；新数据为 2，顶层仅是 active suite 投影）
- `createdActionGroups`
- `actionGroupMaterialPools`（v1 / legacy compatibility；由 `actionGroupsV2` 派生，旧命令通过更新边界写入 V2）
- `galleryItems`（长期应视为 active suite gallery space 的投影或旧数据迁移入口）
- `gallerySystemItemNames`
- `dividerPercent`
- `performancePowerMode`
- `rendererPreference`
- `themePreference`（应用级 `light | dark`，默认 light；缺失 / 非法旧值经 sanitize 回落 light）
- `replyBubbleDurationSeconds`（应用级桌面快捷回复气泡时长，默认 5 秒，sanitize 限制为 3–15 秒；不随套组导出）
- `freeActivityIntervalSeconds`（当前用户 profile 共用的自由活动基础间隔，5–60 秒，默认 10 秒）
- `touchBounceStrengthPercent`、`touchBounceDurationMs`（当前用户 profile 内所有桌宠共用的轻弹力度和时长，默认 100% 和 260 ms）
- `actionLinesEnabled`（同一 profile 的桌面自动台词，默认开启）
- `freeActivityLineChancePercent`（同一 profile 的自由活动台词概率，可选 10、25、75、100，缺失或不支持的值按 25 读取）
- `petInteractions[suiteId]`（本机当前套组的 `touchAi`、`activityContext`，均只接受显式的布尔值 `true` 启用）
- `globalShortcuts`（本机保存的快捷输入和桌宠显隐组合，缺失时使用平台默认值）
- `firstMeetingPending`（应用级待展示标记，仅 native 首次安装默认载荷写入 `true`，主桌宠消费成功后置为 `false`）
- `localAppState.petWindowPosition`（旧版主桌宠窗口位置兼容字段；新事实源在 Host Shell 的 app local data `pet-window-state.json`，该字段仅作为迁移来源，不随套组导出）

其中 `PetPreferences.petScale` 表示用户明确保存的目标大小，也就是 `configuredPetScale`。它不是当前屏幕下实际显示出来的大小，也不是 resize 编辑态最大画布大小。`PetLocalAppState.petScale` 作为当前 active suite 的本机投影 / 兼容字段时同样只承接 configured scale，不能承接屏幕 clamp、窗口 resize echo 或编辑画布推导出来的 effective scale。存储 schema 仍兼容历史上大于 `100%` 的 scale 值，但主窗口 resize 当前只允许用户在 `50%` 到 `100%` 范围内编辑；历史较大值进入主窗口时会被临时投影到当前可编辑 / 可显示上限，只有用户明确保存 resize 才会把配置收敛到该范围。

这些字段的共同点是：

- 会被保存
- 可能被主桌宠窗口和独立控制台共享
- 会影响运行时、外观、布局或控制台展示

它们不是“控制台专属状态”，也不是“右键菜单专属状态”。引入桌宠套组后，其中一部分字段应属于 suite-scoped data，另一部分应保留为 app-scoped data；具体分层以 `pet-suite-profile-boundary.done.md` 与 `pet-suite-gallery-space.done.md` 为准。

特别地，长期事实源不应是“全局 `galleryItems`”。每只桌宠套组应拥有自己的 suite gallery space；顶层 `PetPreferences.galleryItems` 或 `PetLocalAppState.galleryItems` 只能作为当前 active suite 的投影、旧数据迁移来源或跨窗口 UI 同步辅助。

自由活动的基础间隔归当前用户 profile 的 `freeActivityIntervalSeconds`。调度仍使用套组 `PetSuite.schedulerConfig` 的随机浮动，动作停留时长归动作组 `durationMs`。`PetPreferences.restConfig` 作为旧控制面、旧存储和旧包的兼容投影。

静息动效选择保存在 `PetSuite.idleMotionStyle`，显式的 `sway` 与 `vertical` 都原样保留，缺失和未知值在运行时回到「呼吸轻摆」。写入按原始字段判断是否变化：从未选择过的套组虽然已经播放轻摆，主动点选轻摆仍会写入 `sway`，再次选择同值不再提交。本地复制保留显式选择；`.zpet` v3 / v4 导出导入和使用包的备份沿用兼容编码——`sway` 省略字段、`vertical` 写入字段——所以跨包往返只保证动效一致，不区分手选轻摆与从未选择。应用内置小 Z 的记录只读，她的选择改存本机顶层 `PetPreferences.builtinIdleMotionOverride`（只接受显式 `sway` / `vertical`，缺失即跟随官方缺省 `vertical`），不随包导出或进入备份；`resolveSuiteIdleMotionStyle` 统一解析两者且只对内置身份读取覆盖。[应用内置默认桌宠边界](./builtin-default-pet.done.md#运行时投影)

动作组的 suite-scoped 事实源是 `actionGroupsV2`，触发关系的事实源是同一 suite 的 `actionRoutes`。存在有效 V2 / routes 时，读取直接从它们派生动作组、用户组、移除列表、素材池和旧触发绑定兼容投影；旧字段不能覆盖 canonical 数据。当前 UI 的旧字段编辑命令统一经过 `updatePetActionGroupState` 更新 V2 + routes，再刷新消费投影；直接保存 preferences 时只把发生变化的旧字段作为兼容命令，显式 V2 / routes 更新优先。无关设置保存和新增动作不会重建已有素材身份、描述、权重、标签或 route completion。切换套组使用目标套组自身的数据作为更新基准。

`createdActionGroups`、`actionEditorActionGroupSettings`、`removedActionEditorActionGroupIds`、`appearanceRefs` 和 `actionGroupMaterialPools` 仍会被读取和保存，用于旧 preferences、旧包迁移和当前消费接口。公开 `.zpet` manifest 当前使用 v2 `actionGroups` + `actionRoutes`；只有缺少 V2 的旧本机数据才从兼容字段构造动作组模型，已经存在的 V2 素材池不会被系统默认素材自动补全。仅有 URL 的旧单图仍通过 `appearanceSources` / `imageSrc` 兼容解析；运行时继续优先消费 V2 adapter 产生的统一投影。

`actionTemplatePlaybackVersion: 2` 随套组新建、复制、导入导出与顶层投影保留。
缺少该标记的旧套组读取时一次性将 head-pat 的隐式循环物化为显式模板：
默认 / 历史 `peek-out` 转为 `happy-sway`，其他仍可解析的 once 引用保留为套组级
循环副本。已退役的 `double-take` / `notice-pop` 不再解析为内置模板，读取时保留
显式 ID 并标记为不可用，不转成 `notice-loop` 或 `expression-pop`，也不生成专用副本。
同样，已退役的 `expression-crying-pop` 不转成 `smug-tilt` 或 `sleepy-float`，保留为
不可用显式引用。
原模板在其他槽位继续 once，已有动作组、素材、时长、触发、回落和 V2 素材身份不变；
用户可重新选择有效模板恢复动效。带版本 2 的新选择直接遵循模板定义，不再把当前模板库中的 `expression-singing-pop` 改写为旧 ID。
这属于 suite 数据的兼容解释，不使用 repository envelope 或默认套组 provenance
版本代替；具体规则见 [motion semantics](../runtime/pet-action-motion-semantics.done.md)。

`performancePowerMode` 和 `rendererPreference` 都是 app-scoped 本机体验偏好，不属于 suite-scoped data，也不随 `.zpet` 套组导出。`performancePowerMode` 只表达当前 WebView / runtime profile 的默认或低功耗视觉策略；`rendererPreference` 只表达用户是否选择 Windows experimental native layered renderer。二者不能互相推导：保存 `low-power` 不应自动切换 renderer，保存 experimental native renderer 也不应改写套组、动作组、素材、缩放或位置事实。native renderer 初始化失败时仍必须由 Host Shell / renderer controller fallback 到 WebView，而不是由 preferences 层清空用户设置。

控制台「通用 → 外观与提示」通过 `setThemePreference` 的 `app-field` mutation 提交顶层主题偏好。确认保存后应用新主题，失败时沿用上一次确认值。`src/pet-theme.ts` 在首帧业务 markup 前读取快照、订阅 revision 更新，并在 focus / visible 时 reload 追平漏事件。[主题跨窗口同步](../../tasks/done/ZP-2026-0097.4-theme-runtime-and-cross-window-sync.md) · [UI 架构验收](../../material/reports/ui-architecture-acceptance-2026-10-13.md)

控制台「通用 → 外观与提示」通过 `setReplyBubbleDurationSeconds` 的 `app-field` mutation 保存气泡时长。缺失旧值回落为 5 秒，其他值四舍五入并限制在 3–15 秒。主窗口从当前偏好快照读取时长，快捷输入回复与完整聊天收起后的桌面回复预览在各自显示时计算到期时间。

旧 profile 缺少 `freeActivityIntervalSeconds` 时，偏好迁移从当时激活套组的有效基础间隔取整到秒，兼容旧 `restConfig`。新 profile 初始化为 10 秒。控制台通过 `setFreeActivityIntervalSeconds` 提交 `app-field` mutation。`resolvePetRuntimeSchedulerConfig` 将该值投影到桌面和聊天窗口的桌宠调度器，包含初始参数及后续 revision 快照，并继续沿用套组的随机浮动。切换套组和导入或替换套组时沿用应用偏好。`.zpet` 继续读写套组自己的 `schedulerConfig`、动作池、动作路线及各动作时长。[偏好迁移](../../../src/state/pet-preferences-migration.ts) · [调度投影](../../../src/state/pet-preferences-projection.ts) · [套组导出](../../../src/suite/pet-suite-package-export.ts)

「通用 → 自由活动」通过 `setFreeActivityClipsEnabled` 保存短片偏好。只有布尔值 `false` 关闭，旧数据缺少此字段时按开启读取，无须专门回写。开关与间隔共用[单字段保存](../../../src/state/pet-desktop-setting.ts)，遇到并发写入时基于最新修订重试。开关不随套组切换、替换或恢复而改变，也不进入 `.zpet`。此偏好限制[桌面自动短片](../runtime/pet-runtime.done.md#自由活动短片)。蓝图可明确试演选中素材，试演不改开关或桌面抽取进度。

「通用 → 桌宠互动」的选择共用 `persistDesktopPetSetting`。并发冲突后按最新修订重算单个字段，失败时控件恢复已确认值。自由活动在下一次播放使用新频率。两个按套组保存的聊天选项分别影响触摸请求和自动活动上报。指定套组已切换或移除时放弃写入，读取时过滤未安装的 ID。复制、导入或删后重装需重新开启这两项。关闭台词只抑制桌面自动展示，蓝图仍可试演。作者的 `lines` 与 `descriptions` 跟随动作组，开关、频率与互动事实留在本机配置，不进入桌宠包或应用备份。[互动偏好](../../../src/state/pet-interaction-settings.ts) · [动作组契约](../runtime/pet-action-group-contract.done.md)

「高级 → 桌宠交互」通过 `setTouchBouncePreferences` 在当前 profile 的 canonical `preferences.json` 顶层保存轻弹参数。滑杆单独提交对应字段，「恢复默认」在一次 `app-field` 提交中复位两项。提交基于持久化快照修订，保留内置套组原始记录。遇到并发修订时用最新快照重试。读取时缺失、越界或偏离步长的值各自回落默认。偏好随当前 profile 重载，换宠继续沿用。隔离实例读取各自的 profile。套组和 `.zpet` 包不含此配置。桌宠从启动偏好及后续修订快照取值，单独更新轻弹参数时沿用当前演出及其计时。2027-01-02 核验见[轻弹任务记录](../../tasks/done/ZP-2027-0004-pet-touch-bounce.md)。[持久化](../../../src/state/pet-desktop-setting.ts#persistDesktopPetSetting) · [读取规则](../../../src/state/pet-touch-bounce-preferences.ts#resolvePetTouchBouncePreferences) · [运行时快照](../../../src/pet-app/runtime-preferences.ts#syncPetRuntimePreferences)

本机应用偏好 `petRecommendationsDismissed` 仅保存显式的 `true`。用户点 × 时通过 `dismissPetRecommendations` 提交。读取、保存时按[套组数量和既有偏好](../../../src/state/pet-preferences-suite-library.ts)判断是否已收起，保存同时检查变更前的库，覆盖旧用户首次操作即删除的情况。此字段不随单只桌宠导出。

`globalShortcuts` 下的 `quickInput` 和 `togglePet` 保存在本机 canonical preferences。原生启动读取组合，缺失时按平台取默认值，再将注册结果留在宿主状态中。控制台读取实际注册状态并发起改键，注册和动作分发由宿主完成。改键需要成功注册与确认保存，宿主启用新组合后广播偏好修订。失败时控制台依据宿主返回状态反馈可用组合。IPC 策略将快捷键读取、改键和录入模式限制在 `pet-console`。录入模式仅在控制台聚焦时把 Z-Pet 已登记的组合交给录入行，失焦或窗口关闭时退出。macOS 以 Carbon 独占注册结果判断占用，系统未报告的其他应用非独占组合仍可能被接受。[原生快捷键](../../../src-tauri/src/platform/shortcuts.rs) · [命令策略](../../../contracts/tauri-command-policy.v1.json)

### 初次见面资格

任一窗口可先完成默认初始化。只有 [Tauri repository](../../../src/state/pet-preferences-tauri-repository.ts) 在 `installPreferences` 带入标记。缺少主文件但留有最近有效备份或版本水位时，宿主去掉这个标记。日常编辑按当前偏好保留它，旧档缺字段、旧设置导入、套组导入、整库替换和最近有效备份恢复均不会取得资格。标记不属于套组包。

[主桌宠](../../../src/bootstrap/main-pet-view.ts) 通过 [app-field 提交](../../../src/shell/pet-first-meeting.ts) 竞争消费。只有本次成功把 `true` 改成 `false` 才能接着核对启动意图、窗口、内置身份和立绘就绪情况。命令行整份或部分恢复后，宿主按恢复回执跳过开场，主桌宠仍消费可能随偏好恢复的标记。存储失败或提交结果未知时跳过。每幕进度和重看只在内存中存在。

## 当前代码位置

- `src/state/pet-preferences.ts`：public re-export 聚合入口
- `src/state/pet-preferences-types.ts`：`PetPreferences`、`PetSuiteLibrary`、本机偏好和恢复快照的类型定义。套组类型由 `src/suite/pet-suite-model.ts` 定义，这里保留兼容重导出。
- `src/state/pet-preferences-sanitizers.ts`：本机偏好设置 clamp 与 sanitize。套组、调度节奏和旧动作字段使用 `src/suite/pet-suite-sanitizers.ts`。
- `src/state/pet-preferences-defaults.ts`：默认 preferences 创建入口
- `src/state/pet-preferences-migration.ts`：preferences sanitize / migration assembly 入口
- `src/state/pet-preferences-suite-package.ts`：从快照选取待导出的套组，并将导入的 portable suite 追加或显式替换到库
- `src/state/pet-preferences-package-io.ts`：供控制台、备份和离线导入使用的 preferences 适配入口，调用 `suite/` 的文件与资产 I/O
- `src/state/pet-preferences-suite-library.ts`：整库 sanitize、active suite 同步及旧图库成员归属迁移。单套组规范化由 `src/suite/pet-suite-normalization.ts` 持有。
- `src/state/pet-preferences-projection.ts`：active suite 投影、local app state sanitize 与保存前 local app state 同步 helper
- `src/state/pet-preferences-storage.ts`：legacy storage JSON 兼容解析与保存前 candidate 组装 helper（legacy adapter，桌面 runtime 不直接消费）
- `src/state/pet-preferences-repository.ts`：repository 接口、revision / CAS / 候选 / envelope 契约类型
- `src/state/pet-preferences-repository-engine.ts`：repository 语义纯函数基线（fake / sandbox 共用）
- `src/state/pet-preferences-tauri-repository.ts`：Tauri 用户 profile 数据实现（invoke `preferences_*` 命令）
- `src/state/pet-preferences-browser-sandbox-repository.ts`：浏览器 sandbox 实现（独立 key）
- `src/state/pet-preferences-repository-service.ts`：异步 repository service（snapshot / revision / subscribe / submit，保存成功后才发布内存状态）
- `src/state/pet-preferences-service-operations.ts`：结构化局部 mutation（service 之上的 operations 层，registry sanitize 与重算）
- `src/state/pet-preferences-bootstrap.ts`：各窗口统一 bootstrap（repository 选择、默认初始化、内联图片收敛）
- `src/state/pet-preferences-legacy-candidate.ts`：legacy 候选纯函数边界（检查 / hash / 摘要；manual-import 恢复通道使用）
- `src/state/pet-preferences-legacy-recovery.ts`：控制台旧设置恢复域层（候选列表 / 导入 / 恢复 / 导出）
- `src/state/pet-preferences-inline-image-migration.ts`：data URL → asset store 迁移与引用重写
- `src/state/pet-preferences-service.ts` / `pet-preferences-service-state.ts`：legacy in-memory service（storage 版；新代码走 repository service + operations）
- `src/console/legacy-recovery-panel.ts`：控制台旧设置候选 UI（列表 / 导入候选文件 / 导出 / 显式恢复）
- `src-tauri/src/commands/preferences.rs` 与 `commands/preferences/store.rs`：native repository（load / initialize / commit / 候选留档 / manual-import / 恢复备份命令，窗口级授权；`PREFERENCES_COMMIT_WINDOW_LABELS` 是唯一 commit 白名单，新增写入窗口必须显式登记——ZP-2026-0075 曾因遗漏 `pet-chat` 导致聊天舞台保存失败）
- `src/suite/pet-action-group-updates.ts`：动作组兼容命令到 V2 的更新边界，以及 V2 到旧消费字段的投影
- `src/state/pet-appearance-preferences.ts`：appearance override 的共享辅助
- `src/pet-app/initial-mount-state.ts` 等窗口装配：统一经 bootstrap 后消费 repository service

## 当前边界判断

现有读取、保存与重导出入口是 `src/state/pet-preferences.ts`。新增持久化调用通过 repository service 和 operations，使用 `PreferencesSnapshot`、revision 和 CAS 提交契约。整库规范化、旧偏好迁移及跨套组投影同步调用 `suite/` 的单套组规则。在线安装的日志、回执与提交通过主窗口注入的接口接入，具体 repository 和 journal 实现由 `state/` 持有。依赖规则见[架构地图](../codebase-organization.done.md)。

但当前代码仍然存在需要持续收敛的问题：

- 表面层（控制台面板、主窗口、聊天、故事、Lab）会消费较宽的 preferences snapshot，多数编辑已收敛到 operations 层局部 mutation，但仍需防止新的旁路直写
- 主桌宠窗口位置已经从偏好设置迁到 Host Shell app data；preferences 中的旧字段仍保留 sanitize 和 clone 支持，用于旧数据迁移与兼容读取
- 桌宠大小已经在主窗口装配层拆成 `configuredPetScale` 与 `initialEffectivePetScale`：前者来自 `PetPreferences.petScale` 并用于 resize 初始草稿和保存入口，后者由当前屏幕能力和主窗口用户可调上限 clamp 后用于首屏渲染、窗口布局同步和运行时显示
- legacy localStorage 自动采集已删除（ZP-2026-0070，原计划“保留一个发布周期”由维护者按项目阶段裁决提前退场）：canonical 未建立时直接初始化默认值，存量数据走控制台手动导入/恢复通道

因此，这一层的 repository / service 结构已成型，但消费纪律仍靠静态边界检查与代码评审维持。

## 推荐的长期结构

长期上，这一层应逐步拆成三个稳定职责：

### 1. Persistence Codec + Native Repository

负责：

- 磁盘 envelope 的 JSON 读写、schema version / migration、默认值与 sanitize（codec 纯函数）
- revision / CAS、operationId 幂等回执、原子写与最近有效备份（native repository）
- legacy 候选留档、去重与显式恢复（manual-import 运维通道；无自动采集）

它回答的是“磁盘里怎么存、旧数据怎么兼容、并发怎么裁决”，而不是“界面现在怎么编辑”。

### 2. In-Memory Preferences Service

负责：

- 持有当前解析后的共享配置快照
- 提供订阅、局部更新或 patch 风格更新入口
- 把变化广播给主桌宠窗口、控制台和其他消费者

它回答的是“应用里当前这一份共享配置是什么”。

引入桌宠套组后，这一层还应负责让主桌宠窗口、独立控制台和图库预览看到同一个 active suite 事实。消费者不应绕过 service 直接读取或拼装套组存储结构。

对于图库数据，这意味着 preferences service 可以提供 active suite gallery 的便捷读写入口，但写回必须落到当前 suite 的 gallery membership。窗口层、控制台和图库预览不应重新维护一份全局图库事实。

异步上传通过 `prependSuiteGalleryItems(suiteId, items)` 把新素材置于图库首位：表面层在开始上传时捕获目标套组 ID，服务在提交时读取该套组的最新 membership，保留已有同 ID 条目并按本批输入顺序置于其前，不改变当前激活套组。通用的 `appendSuiteGalleryItems(suiteId, items)` 仍保留追加语义，供需要维持历史顺序的合并路径使用。目标套组已删除时显式报错，不能把素材写入另一个套组。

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

桌面写路径统一走 repository service：只有 native commit 成功（`committed` / `unchanged`）后才替换内存 snapshot、通知消费者并显示成功。`conflict`（revision 过期且不可 rebase 的 mutation）、`storage-failure`、`not-ready` 保留最后一次成功状态和用户草稿；有限幂等重试后仍无法取得提交回执时明确返回 `commit-outcome-unknown`，调用方不得将它解释为“未提交”并撤销可能依赖该写入的数据。`operationId` 幂等回执保证 IPC 回应丢失或重启重试不重复执行、不推进 revision。表面层负责捕获提交结果、显示失败反馈并保留可重试的编辑草稿，不能展示虚假成功。

整库替换语义（备份导入、旧设置恢复、内联图片收敛提交）：候选生成时捕获的 revision 必须显式传给提交；API 不在提交时以 service 当前 revision 为整库候选补默认版本。冲突不自动 rebase，由调用方重新预览或重试；备份导入的补偿回滚绑定本次 committed 回执中的 revision，外部提交后保留其更改并报告部分恢复。

Storage 版 `savePetPreferences()` 仅保留给 legacy adapter 与测试：成功写入才正常返回，失败发送 `preferences-storage-write` 诊断并抛 `PetPreferencesPersistenceError`。

## 当前设置表面结论

当前仓库里，独立控制台是唯一的长期设置表面；主窗口已移除内嵌设置标记、状态桥接和写入事件。右键菜单中的 `Settings` 只负责打开或聚焦独立控制台；浏览器开发环境由控制台窗口 helper 退化为新标签页。右键菜单中的 `AI 设置` 是同一控制台的快捷入口，应直接打开 AI 分区，但不改变 AI 凭据与 provider 配置仍归本机设置边界承接的事实。

## 维护检查点

更新本文档时，至少要核对以下事实是否仍然成立：

- `PetPreferences` 是否仍表示长期共享配置
- 桌面 canonical 是否仍是用户 profile 的 `data/suite-library/preferences.json`（revision / CAS / receipt envelope），是否仍只经 `profile::Profile` 解析，browser sandbox 是否仍与桌面事实隔离
- `src/state/preferences-legacy-boundary.test.ts` 白名单之外是否仍无 legacy storage API 消费者
- 是否已经出现正式的 suite library；若有，本文是否已说明它与 `pet-suite-profile-boundary.done.md` 的关系
- `galleryItems` 是否仍只是 active suite gallery projection / migration helper，而不是重新变成全局图库事实源
- 控制台是否仍是主要的长期设置表面
- 是否仍存在局部 UI 状态被错误并入持久化配置的情况
- 是否仍能保证敏感 AI 凭据不进入可分享套组
- 若新增免 UI / 脚本写方（当前为 `ops/import-zpet.mjs`），它是否仍复用本章的提交管线与 CAS 语义、是否仍要求应用停止并先备份，而不是直接覆盖 canonical
- 运行时是否仍只消费整理后的配置，而没有重新依赖存储结构
