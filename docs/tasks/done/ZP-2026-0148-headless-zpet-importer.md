ID: ZP-2026-0148
Kind: ops
Priority: P1
Title: Headless `.zpet` 导入器（对已停止实例做免 UI 离线安装）
Owner: qzq
Created: 2026-10-24
Updated: 2026-10-24
Scope: ops, app-data-assets, preferences-state
Source: 会话方案草案 headless-zpet-importer（2026-10-24 评审修正后转入任务）
Depends-On: -
Related: docs/tasks/done/ZP-2026-0138-persona-editor-field-alignment.md, docs/tasks/done/ZP-2026-0141-persona-example-lines-content-rework.md, docs/tasks/done/ZP-2026-0144-suite-gallery-avatar-membership-leak.md

# Headless `.zpet` 导入器（对已停止实例做免 UI 离线安装）

## 目标

给本项目起的实例补上缺失的免 UI 导入通道：一条 `node ops/import-zpet.mjs` 命令，把 `.zpet` 套组安装进**已停止**实例的 AppLocalData（资产落盘、索引更新、套组追加与回执），让外部 Agent 或 CI 不必依赖原生文件对话框。

主用途：套组恢复、跨机搬运（macOS 验收主机 / 本机 / windows）、给隔离 dev 实例或 E2E 准备数据。副产品：只读 dry-run 预检（报套组名、资产/槽位/路由数、人格与 lore 摘要、能否导入）。

## 已核实事实（2026-10-24 对草案逐条验证）

| # | 事实 | 证据 |
| --- | --- | --- |
| 1 | 导入编排入口是 `importPetSuitePackageBundleWithResult`（返回 `{status, importedSuiteId, preferences, summary}` 或 `{status:"failed", reason}`）；解析与校验在**另外两个模块** | `src/suite/pet-suite-package-import.ts#L185`、`src/suite/pet-suite-package-archive.ts#L76`、`src/suite/pet-suite-package-bundle.ts#L89` |
| 2 | driver 契约是 **5 个必填**（`readIndexJson` / `writeIndexJson` / `writeAssetFile` / `deleteAssetFile` / `assetPathToSrc`）+ 4 个可选 staging（四者齐备才启用）；只读刷新另需 `resolveAssetFilePath` | `src/asset-store/pet-app-data-asset-store.ts#L20`、`#L621`、`#L122` |
| 3 | 索引 CAS 语义：`expected_revision` 必填、由写方自增 revision、pretty JSON、8 MiB 上限、拒符号链接、临时文件 + fsync + rename；`src` 不由 Rust 计算 | `src-tauri/src/commands/app_data_assets.rs#L165`、`#L69`、`#L13` |
| 4 | `writeAssetFile` 返回**绝对路径**，entry 的 `src` = `driver.assetPathToSrc(绝对路径)`；`assetId` = `user:imported/<packageId>/<packageAssetId>`，落盘路径含随机 uuid 后缀 | `src/asset-store/pet-app-data-asset-store.ts#L221`、`#L524`、`#L645` |
| 5 | `installedAssetRegistry` **不是持久字段**：`sanitizePetPreferences` 经 suite library 投影重建 preferences，registry 只作 sanitize 输入，用于重算 `imageSrc` 等派生缓存 | `src/state/pet-preferences-projection.ts#L60`、`src/state/pet-preferences-migration.ts#L44` |
| 6 | 提交管线固定为 `createPetPreferencesSaveCandidate → sanitizePetPreferences({...candidate, installedAssetRegistry}) → createStoredPetPreferencesValue`；套组导入用 kind `suite-import`、fingerprint `append-imported-suite:<id>:<name>:<galleryItemCount>`，并追加到 **current** 而非替换 | `src/state/pet-preferences-service-operations.ts#L214`、`#L281` |
| 7 | TS `PreferencesEnvelope` 与 Rust `PreferencesEnvelope` 同 schemaVersion 1、同 camelCase 字段；桌面 CAS / 幂等在 Rust，TS 引擎是 browser sandbox 与 legacy 基线（两侧以 contract 测试为共同基线） | `src/state/pet-preferences-envelope.ts#L38`、`src-tauri/src/commands/preferences/store.rs#L101`、`src/state/pet-preferences-repository-engine.ts#L34` |
| 8 | 控制台导入路径**不写 journal**；半态 journal 会让启动 reconcile 判 `StaleWithAssets` 并删掉未被引用的已装资产 | `src/console/suite-panel.ts#L155`、`src-tauri/src/commands/preferences/imports.rs#L200`、`src/state/pet-preferences-bootstrap.ts#L508` |
| 9 | 生产**没有**清理孤儿文件的 GC：`garbageCollectAppDataAssetStore` 只删索引条目且未接运行时 | `src/asset-store/pet-app-data-asset-store.ts#L437` |
| 10 | 回执窗口 256 条；重复 `operationId` 返回 `already-committed`，fingerprint 不同则 `mutation-identity-mismatch` | `src/state/pet-preferences-repository.ts#L58`、`src/state/pet-preferences-repository-engine.ts#L219` |
| 11 | Node 加载的唯一阻塞边是 `src/ai/pet-ai-persona.ts` 顶层图里那张 `.webp`，经 state 桶可达；仓库已有 esbuild + `loader: {'.webp':'empty'}` + `data:` URL 导入的现成模式 | `src/ai/pet-ai-persona.ts#L1`、`ops/load-suite-package-factory.mjs` |
| 12 | 夹具：`local/zpet-restore-1.1.2` 两包**各 34 资产**（zpet v2，13 槽位 / 9 路由）；`local/zpet-archive-do-not-import` 里多数仍是格式合法的 zpet v2，**禁止导入的理由是内容回退而非格式**；其中 `Q版甘雨.zpet` 才是真正的 legacy（`format: z-pet-suite` / `version: 1`） | 本机实测 manifest；ZP-2026-0138 / ZP-2026-0141 |

## 关键决策

1. **复用而非重写导入语义。** 校验与引用重写全部走 archive 解析 → bundle 构造 → `importPetSuitePackageBundleWithResult`，本工具不自己解析 zip、不自己重写 `user:imported/*` 引用。〔事实 1〕
2. **driver 面最小：5 个必填 + 1 个只读辅助。** 不实现 staging 四方法（四者齐备才启用，缺无需补）；额外实现 `resolveAssetFilePath` 供刷新兜底。唯一真逻辑在 `writeIndexJson`：读当前 revision → 比对 `expectedRevision` → 自增 → 临时文件 + fsync + rename，并对齐 Rust 侧边界（拒符号链接、8 MiB 上限、私有目录权限）。〔事实 2、3〕
3. **不写 `state/imports/` journal，工具自回滚。** 理由：控制台导入路径本来就不写 journal；留一个半态 journal 反而会让下次启动的 reconcile 删掉「未被引用」的已装资产。崩溃残留只是孤儿文件，生产没有会删它的 GC。〔事实 8、9〕
4. **提交语义照 `appendImportedSuite`，不整体落盘 importer 返回的 preferences。** registry 根本不是持久字段，它只是 sanitize 输入；直接把 importer 返回值当 next 会跳过 save-candidate 规范化，并可能把**其他套组** `user:` 引用的派生缓存写成未解析态——因为 importer 内部只按本次资产的 registry 做过一次 sanitize。正确做法：取 importer 结果里的新套组 → 追加到**当前 canonical** preferences（kind `suite-import`，同款 fingerprint）→ 从 index 重建全量 registry 作 sanitize 输入 → save candidate → sanitize → stored → `commit(expectedRevision, operationId)`。〔事实 4、5、6〕
5. **`src` 自算，不赌自愈。** 按 Tauri `convertFileSrc` 语义生成（macOS/Linux `asset://localhost/<encoded>`、Windows `http://asset.localhost/<encoded>`，路径先正斜杠归一），验收时与真实 app 写入的 index 条目逐字段对比；`refreshInstalledAssetRegistry`（增量合并、需 `resolveAssetFilePath`）只作兜底。〔事实 2、4〕
6. **幂等靠内容哈希。** package instance id 由包内容 sha256 派生（对齐 inbox 的 `inbox-<sha256[:16]>` 习惯，须满足 id 与路径片段字符集约束），同包重跑替换资产 id 而不追加，`writeAssetAndIndex` 会删掉被替换的旧文件；`operationId` 固定为可重放值，命中回执窗口时返回 `already-committed`。〔事实 4、10〕
7. **幂等的是资产，不是套组。** 套组语义与产品一致：每次运行追加一只新套组，不做内容级去重；同包只保留一只时用 `--instance-id` 显式指定。
8. **两道闸 + 强制备份。** `--app-data` 必填且必须含 `state/preferences.json`；检测到 z-pet 进程在跑就拒绝（`--force` 才继续，且打印警告）；默认 dry-run，`--apply` 才写；写入前把 `state/` 与 `pet-images/installed-assets.json` 备份到 `local/backups/<日期>-<slug>/` 并写 SHA256SUMS（沿用本机既有约定）。本机私有约定同样要求「按 commit 语义直接写 canonical、操作前备份、确认应用未运行」。
9. **信任开关显式、回显。** 默认与控制台审阅面一致：`--trust-persona` 开、`--trust-lore` 关；dry-run 输出回显实际取值，因为这是内容信任决定，不能靠默认值沉默生效。
10. **归档路径默认拒绝（本次评审新增）。** 输入路径含 `do-not-import` 时拒绝执行并说明原因（指向 ZP-2026-0138 / ZP-2026-0141 的内容回退风险），`--allow-archived-content` 才越过。
11. **幂等契约（实现期细化，替代草案里互相矛盾的两种说法）。** `operationId` 由包内容 sha256 派生：同包重跑命中既有回执，报 `already-imported` 并**跳过写入**（不再追加速度套组）；要再导入一份副本必须显式给 `--operation-id`（资产命名空间随 `--instance-id`）。这样「同包重跑」既幂等又可预测，且不牺牲产品语义——首次导入仍按 `appendImportedSuite` 追加一只新套组。

## 计划分步交付

- [x] 任务文档与看板（2026-10-24）
- [x] Node 加载适配：`ops/load-zpet-import-api.mjs` 复用 esbuild + `loader: {'.webp':'empty'}` + `data:` URL 模式，单模块图导出导入/提交所需 API
- [x] fs driver：`ops/zpet-fs-asset-store-driver.mjs`（5 必填 + `resolveAssetFilePath`；索引 CAS/自增/排序 JSON/原子写/私有权限/symlink 与路径校验，逐条对齐 Rust）
- [x] 提交编排：从 index 重建全量 registry → `createPetPreferencesSaveCandidate` → `sanitizePetPreferences` → `createStoredPetPreferencesValue` → `PreferencesRepositoryEngine.commit`（kind `suite-import`，套组追加语义照 `appendImportedSuite`）
- [x] CLI：`ops/import-zpet.mjs`（`--app-data` 形状校验、进程闸、默认 dry-run/`--apply`、强制备份 + SHA256SUMS、多包、信任回显、`do-not-import` 拒绝、JSON 回执与退出码、`--backup-dir`）
- [x] 幂等 instance id / operationId（包内容 sha256 派生）
- [x] 失败/中断自回滚（只删本次新建的资产身份，保留此前提交引用的身份）
- [x] 测试 `ops/import-zpet.test.mjs`：20 例，覆盖成功、legacy 拒绝、归档路径拒绝、dry-run 零写入、重跑幂等、`--operation-id` 重复导入、回滚两条路径、驱动 CAS/symlink/路径/src 格式、以及用应用自带图库 catalog 校验零 `missing-bytes`
- [x] 文档回填：`docs/architecture/assets/pet-suite-package-and-asset-store.done.md`（新增 ops 工具边界与维护检查点）、`docs/architecture/state/preferences-state.done.md`（Node 侧写方边界）、`ops/README.md` 一节、`package.json` 的 `ops:import-zpet`、私有 skill 记录更新
- [x] 真机验收：隔离 profile（`ZPET_DEV_PROFILE=zp0148 npm run dev:pet:agent`，identifier `com.qzq.zpet.zp0148.53441d718b`）上以真实实例数据副本导入两包并启动
- [x] 人工视觉核对：维护者确认控制台出现两只新套组、图片正常（2026-10-24）
- [x] 门禁与提交：`npm test` / `npm run build` / `npm run docs:check` / `git diff --check` 通过后在 `dev` 分支提交（风险面：可写用户数据，仅对已停止实例，写入前强制备份）

## 非目标

- 不改产品导入通道：控制台「导入文件/目录」与应用内助理 inbox 仍是用户侧唯一入口；本工具是运维工具，不做 UI、不做市场、不做云同步。
- 不在运行中的实例上写入（单实例 + 无 OS 锁 + 外部写入会被后续 CAS 提交静默覆盖）。
- 不切 active suite、不动 `ai-settings.json`、凭据、聊天数据、桌面/窗口状态。
- 不写 `state/imports/` journal；不做导出方向；不做旧的 `z-pet-suite` v1 包转换（`ops:convert-legacy-zpet` 已覆盖）。
- 不实现 staging 写入路径。

## 风险与缓解

| 风险 | 缓解 |
| --- | --- |
| `src/**` 的 Vite-only `.webp` 导入让 Node 加载失败 | 复用仓库既有 esbuild 适配模式；除 `src/ai/pet-ai-persona.ts` 一处外，可达图内无 Tauri / `import.meta.glob` / `?raw` |
| Node 成为 canonical 的第三个写方，语义随 app 演进漂移 | 复用 src 模块与共享引擎（TS 引擎和 Rust 侧以 contract 测试为共同基线）；测试钉住 envelope / 回执 / watermark 形状；架构文档登记写方与契约 |
| Node 侧边界与 Rust 不一致（符号链接、权限、大小上限、revision 自增） | fs driver 逐条对齐 Rust 常量与拒绝行为，测试覆盖冲突与损坏路径 |
| `src` 格式判断错误 → 图片不显示 | 自算 URL + 验收与真实条目逐字段对比 + 无 `missing-bytes` 断言 |
| 误对运行中实例写入 | 拒绝 + `--force` 显式越过；默认 dry-run；强制备份可整体还原 |
| 误导入归档的旧内容（格式合法但内容回退） | 默认拒绝 `do-not-import` 路径并回显原因；dry-run 输出人格/lore 摘要供人工核对 |
| 崩溃留下孤儿资产 | 工具自回滚清单 + 内容哈希幂等重跑；不写 journal 以免触发启动期删除 |
| 生产误用（把脚本当用户通道） | 文档写明边界；不进 UI、不进发行包、不暴露给应用内工具 |

## 验收

- **dry-run**：对两包各输出资产数 **34**、13 槽位、13 动作组、9 路由、人格/lore 摘要与「可导入」结论；对 `local/zpet-archive-do-not-import/Q版甘雨.zpet` 报 `legacy-package-version`；对 `do-not-import` 路径报策略拒绝；全程零写入。
- **apply**：canonical revision 每包 +1（回执两条）、套组各追加一只、watermark 同步；index revision 逐资产递增（首轮合计 **+68**）；**68 个**资产文件按 `<packageAssetId>.<32hex>.<png|webp>` 落盘。
- **启动后**：控制台出现两只新套组、图片正常、无 `missing-bytes`、启动不进入 recovery、revision 不再自增（bootstrap 的 gallery convergence 判为 no-op）。
- **重跑同包**：命中内容派生 `operationId` 的回执 → 报 `already-imported`、零写入、canonical 与 index revision 不变；资产 id 复用、文件不膨胀。要第二份副本时用 `--operation-id`（配 `--instance-id` 控制资产命名空间），此时资产仍按同一身份替换而非追加。
- **半途失败（测试注入）**：commit 失败（`storage-failure`）与 CAS 冲突（`revision-conflict`）两条路径都无残留索引条目与文件，canonical 未被改写；此前提交已引用的资产身份被保留而不是误删。
- **零 `missing-bytes`**：用应用自带的 `normalizeSuiteGalleryCatalog` 对导入后每个套组跑一遍，要求无任何诊断、每个 `user` 图库条目都能解析出 `src`（等价于控制台图库检查，测试与真机验收各跑一次）。
- **预期差异**：Node 侧透明边界预计算为 no-op（几何计算依赖 `window`/`document`），`transparentBounds` 由运行期几何提供者在需要时补齐；验收以命中判定行为一致为准，不要求导入即写 bounds。
- **门禁**：`npm test`、`npm run build`、`npm run docs:check`、`git diff --check` 通过。

## 回滚

还原备份目录（`state/` + `pet-images/installed-assets.json`）即可让实例回到导入前；代码侧 `git revert` 分支提交。工具不留 journal，因此不需要额外的启动期对账处理。

## 证据与回执

- 2026-10-24 方案评审：草案的 6 处事实偏差已在上文「已核实事实」与关键决策内修正（ID 撞号、模块归属、registry 语义、driver 方法数、验收资产计数、legacy 夹具），核对证据为对应的 `src/` 与 `src-tauri/` 文件。
- 2026-10-24 实现：新增 `ops/import-zpet.mjs`、`ops/zpet-fs-asset-store-driver.mjs`、`ops/load-zpet-import-api.mjs`、`ops/import-zpet.test.mjs`（20 例全通过），注册 `npm run ops:import-zpet`。
- 2026-10-24 真机验收（隔离 profile `com.qzq.zpet.zp0148.53441d718b`，以真实实例 `state/` + `pet-images/` 副本为基线）：
  - dry-run：两包各 34 资产 / 13 槽位 / 13 动作组 / 9 路由，人格与 lore 摘要正确（1.1.2 包 `memorySummary` 长度 0）；`local/zpet-archive-do-not-import/Q版甘雨.zpet` 报 `legacy-package-version`；archive 目录路径默认被策略拒绝（回退内容）——三者在同一轮 dry-run 中零写入。
  - apply：canonical revision 28 → 30（每包 +1，回执两条 `ops-import-<sha16>` / kind `suite-import`）、watermark 同步 30、index revision 70 → 138（68 个新资产）、68 个文件按 `imported/zpet-<sha16>/<assetId>.<32hex>.<png|webp>` 落盘、`src` 为 `asset://localhost/<encoded 绝对路径>`（与真实 app 条目同形）。
  - 导入后应用自带图库 catalog 校验：5 个套组（含导入前已存在的 3 个）**零诊断、零 `missing-bytes`**，每个 user 图库条目都有可解析 `src`——即导入没有搬走其他套组的资产。
  - 启动隔离实例后：`state/preferences.json` 字节不变（sha256 前后一致，revision 未自增、无 convergence 重写）、index 保持 138、无 `preferences.corrupt-*` / `state/legacy` 恢复残留、`diagnostics.sqlite` 零事件；随后因前端构建触发实例重启，再次核对仍字节不变（等于多覆盖一次启动路径）。
  - 图库 catalog 复核脚本留在本机 `local/zp0148-acceptance-verify.mjs`（Git 忽略，按需重跑：`node local/zp0148-acceptance-verify.mjs "<AppLocalData>"`）。
  - 2026-10-24 维护者视觉核对通过：隔离实例控制台出现两只新套组、图片渲染正常；随后清掉验收副本（`com.qzq.zpet.zp0148.53441d718b`）与隔离实例。截图取证在当时不可行（屏幕休眠，整屏截图 mean=0，`screencapture -R` 失败），按仓库规则未绕过系统权限，故该条以人工确认代替机器证据。
- 实现期发现并修掉的缺陷：`--backup-dir` 解析后未生效；`do-not-import` 策略闸用整段相等匹配而漏掉 `zpet-archive-do-not-import` 这类目录名（会让回退内容包被静默导入）。

## 收尾记录

2026-10-24 收尾：免 UI 导入器按上文范围落地，自动化门禁与真机验收均通过，维护者视觉核对通过；验收副本与隔离实例已清理。提交落在 `dev` 分支（本条记录随该提交入库）。长期结论已回填 `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`（工具边界）与 `docs/architecture/state/preferences-state.done.md`（Node 侧写方契约），运维用法进入 `ops/README.md`。后续若要扩展该工具（例如导出方向、导出后校验、Windows 实机复核），另开新任务而不是在本任务上重开。

## 相关文档

- [Pet Suite Package / Asset Store](../../architecture/assets/pet-suite-package-and-asset-store.done.md)（导入流程、安全约束、维护检查点：不得绕过 package validation 直写 suite library / preferences / runtime）
- [Preferences State](../../architecture/state/preferences-state.done.md)（envelope / revision / watermark）
- [本机诊断架构](../../architecture/local-diagnostics.done.md)（相邻的「本机运维脚本」边界写法）
- 本机私有约定：zpet-personal-ops skill 的 asset-production.md（免 UI 离线操作按 commit 语义直接写 canonical、先备份、确认应用未运行）
+++
