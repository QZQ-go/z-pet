# 用户 profile 存储

> 状态：done
> 维护人：qzq
> 最后更新：2026-12-06
> Verified: 2026-12-06
> 更新触发：profile 分区、隔离规则、各 store 的物理路径或备份 / 恢复边界变化
> Code-Anchor: src-tauri/src/profile.rs#Profile
> Code-Anchor: src-tauri/src/profile.rs#resolve_aliases
> Code-Anchor: src-tauri/src/profile.rs#isolated_home_for
> Code-Anchor: src-tauri/src/profile.rs#suite_library_directory
> Code-Anchor: src-tauri/src/lib.rs#register_user_data_asset_scope
> Code-Anchor: src-tauri/src/commands/user_profile.rs#user_profile_read_settings src-tauri/src/commands/user_profile.rs#user_profile_write_settings
> Code-Anchor: src/ai/ai-settings-store-loader.ts#createNativeAiSettingsStore
> Code-Anchor: src-tauri/src/commands/assistant/layout.rs#WorkspaceBinding
> Code-Anchor: src-tauri/src/commands/assistant/layout.rs#read_binding
> Code-Anchor: src-tauri/src/commands/assistant/spaces.rs#list_spaces
> Code-Anchor: ops/profile-paths.mjs#resolveProfilePaths

## 职责

定义用户拥有的持久数据放在哪里、由谁写入，以及它们与应用程序包和可重建的 application support 如何分离。来源是 [ZP-2026-0181](../../tasks/done/ZP-2026-0181-assistant-shared-workspace.md)：安装、更新、重装或卸载程序包不得覆盖或删除用户数据；`~/.zpet` 整体不是可被模型访问的工作区。

ZP-2026-0181 已完成；本文只记录已落地并经测试的事实。

## 路径合同

用户 profile 根默认是用户目录下的 `.zpet`（`$HOME/.zpet`，Windows 为 `%USERPROFILE%\.zpet`），由 `src-tauri/src/profile.rs` 的 `Profile` 解析：

- `ZPET_PROFILE_HOME` 显式迁移整个 profile 根，凭据文件随之移动；`ZPET_CREDENTIALS_FILE` 可再单独覆盖凭据文件。两者都必须是绝对路径，空值等同未设置。
- 返回的路径都经 `resolve_aliases` 解析符号链接别名（已存在则规范化，尚不存在时规范化最近的已存在祖先），各 store 因此只有一种真实拼写，固定描述符读取、路径身份比较与 asset scope 匹配不会落空。
- 专属工作区目录名由 suite ID 的 SHA-256 前 12 位派生（`workspace-<id>`），只取决于本机 suite ID，改名不影响。

```text
~/.zpet/                              用户 profile：更新 / 重装 / 卸载应用不删除
  data/settings/ai-settings.json      AI 连接设置，不含凭据
  data/suite-library/                 preferences canonical 与导入 journal
  data/conversations/                 chat.sqlite 与附件
  data/assets/                        用户安装与创建的素材
  data/skills/                        导入的 Skill 与注册表
  credentials.json                    本机凭据
```

| 分区 | 内容 | 唯一写入者 |
| --- | --- | --- |
| `data/settings/ai-settings.json` | 连接、模型选择、首启向导记录；不含凭据值 | 宿主按 profile 读取设置并核对完整基线后原子提交。窗口收到提交事件后重读，遇到冲突则重读、三方合并并有限重试。Hatch 执行器与生图路线只读连接绑定 |
| `data/suite-library/` | `preferences.json` 版本化 envelope（套组库与应用偏好是同一个 revision / CAS 信封）、last-good、revision watermark、corrupt 留档、`legacy/`、`imports/` | native preferences repository（`preferences_*` 命令）；停机离线写方 `ops/import-zpet.mjs` |
| `data/conversations/` | `chat.sqlite`、`attachments/`、`pending-history-files/`、`history-backups/` | native `chat_database` 命令 |
| `data/assets/` | `installed-assets.json`、`imported/`、`uploads/`、`.staging/` | native `app_data_assets` 命令 |
| `data/skills/` | `registry.json`、`imported/` | native skills registry 命令 |
| `credentials.json` | provider 凭据 | 原生凭据命令；权限位在每次读写前收紧 |
| `data/assistant-private/<sha256(suiteId)>/` | `state.json`（权限模式与最近任务）、`workspace.json`（工作区绑定）、`context/`（私人 MEMORY）、`backups/`（结构化写入前的原件）、移除时的 `space.json` | native assistant 模块；`memory` 专用接口是 MEMORY 的唯一出入口 |
| `workspace` | 所有未绑定专属的桌宠共用的默认工作区：`AGENTS.md`、`PROJECTS.md`、`projects/`、`work/`、`deliverables/` 与按需创建的 `inbox/` | native assistant 在首次解析 suite 时创建并补齐标准入口；之后的内容归用户与桌宠 |
| `workspace-<sha256(suiteId) 前 12 位>` | 用户为单只桌宠绑定的专属工作区，标准入口同上 | 同上；绑定切换只影响后续新任务 |
| `data/backups/` | `z-pet-profile-<UTC 时间>-<随机>/` 导出（`manifest.json`、`receipt.json`、`data/`）、`pre-restore-<时间>-<随机>/` 恢复时被替换的原件、`restore-receipt-<时间>-<随机>.json` | `commands/profile_backup.rs` 的离线命令 `--export-profile` / `--restore-profile`；自身不进入导出 |

应用偏好（主题、缩放、渲染偏好等）与套组库同在 `preferences.json`：整库 CAS 是备份导入、旧设置恢复和内联图片迁移的提交语义，首版不把它拆成两个文件。

## 助理工作区与私有目录

`src-tauri/src/commands/assistant/layout.rs` 是助理目录布局的唯一入口：

- 所有桌宠默认解析到 `<home>/workspace`。用户在聊天空间窗把一只桌宠切换为专属后，它的后续任务解析到 `<home>/workspace-<短 ID>`；绑定原子保存在该 suite 私有目录的 `workspace.json`，文件不存在即共享，损坏按错误处理而不猜测落点。
- 绑定只影响后续新任务：活动任务进行中时原生拒绝切换（`task-active`），空闲后的下一次解析才切换工作区；切换不搬运文件。
- 每只 suite 的私有数据在 `<home>/data/assistant-private/<sha256(suiteId)>/`，与工作区分开：`state.json`（权限模式与最近任务）、`context/`（私人 MEMORY）、`backups/`、`workspace.json`，以及套组移除时写入的 `space.json`。
- 文件工具的私有边界是“profile 根下除当前工作区外全部私有”，再精确登记 profile 之外的私有位置：application support 两个根、凭据文件及其原子写临时文件；按 identifier 隔离的实例另把用户目录下的整个日常 profile 设为私有。若隔离 profile 位于 application support 内，只对当前身份校验通过的绑定工作区应用窄例外；profile 其余内容、application support 其他位置及工作区内另行登记的私有路径仍拒绝访问。凭据保护精确到文件本身，不扩大到所在目录。macOS 的 shell 沙箱应用相同例外与私有路径边界。
- 收件箱路径只在 `<home>/workspace/inbox/<requestId>/<payload>` 或 `<home>/workspace-<短 ID>/inbox/…` 下有效，逐级拒绝链接并核对请求记录中的负载哈希。
- 工作区首次建立时由宿主写入标准入口：`AGENTS.md`（目录与约定）、`PROJECTS.md`（工程索引，每个创作工程一行：入口、状态、当前版本、最近完成的阶段）与 `projects/`、`work/`、`deliverables/` 三个空目录；`inbox/` 由投递按需创建。宿主维护的两个入口始终存在：`.tmp/`（命令的 `TMPDIR`）与 `ENVIRONMENT.md`（命令环境：PATH、临时目录、常用工具位置，只有路径；内容变化时原子更新）。模板随二进制编译（`src-tauri/resources/workspace/`），共享与专属工作区各得一份，措辞只差一句说明工作区是否共用。不初始化 Git，也不建空工程。
- 已存在的条目一律不动，包括符号链接；用户删掉的入口不会被重建。只有早于这份约定的工作区（标准入口一项都没有）会在下一次解析时补齐。空间列表本身仍不初始化任何目录。
- 指导文件只说明约定，不是权限来源：宿主不从工作区读取权限或人格，文件工具与 shell 的授权始终来自当前 suite 的权限模式和本轮用户要求。每轮上下文（`capability_context`）告知模型当前工作区路径、这两个文件的用途和这一条边界。
- 空间投影按工作区而非按桌宠：共享工作区固定为 `shared`、只占一条并列出绑定到它的桌宠；专属工作区以 12 位短 ID 为键，按 canonical 判定 attached / preserved / unconfirmed。套组移除只为“绑定专属且目录已存在”的 suite 写身份 sidecar，共享工作区不产生保留项。

## 导出与恢复

`src-tauri/src/commands/profile_backup.rs` 提供停机导出与恢复，入口是可执行文件的 `--export-profile` 与 `--restore-profile`（在 Tauri 启动之前处理，不走单实例握手；恢复前必须退出应用）。

- 分区（也是单独恢复的单位）：`settings`、`suite-library`、`conversations`、`assets`、`skills`、`assistant-private`、`workspace`（共享与全部专属工作区）、`data-other`（`data/` 下尚未归类的其他条目）、`credentials`。默认导出除凭据外的全部；凭据在导出与恢复两端都要显式选择。
- 导出目录 `data/backups/z-pet-profile-<UTC 时间>-<随机>/`：`manifest.json`（`z-pet-profile-export` v1：分区、逐文件字节数与 SHA-256、跳过的链接）、`receipt.json`（事务回执：清单哈希与计数，最后写入）和与 profile 根同构的 `data/`。先在 `.exporting-*` 临时目录里完整生成，再原子改名；失败不留半份导出。符号链接不跟随，只记入清单。
- 聊天库用 `VACUUM INTO` 取一致快照（包含已提交的 WAL 内容，本身是单文件库），在线的 `-wal` / `-shm` / `-journal` 不复制；清单用 `sqlite: true` 标记，校验时跑 `PRAGMA quick_check`。
- 恢复：先校验整份导出（格式与版本、回执里的清单哈希、每个文件的大小与哈希、没有清单外的文件或链接、SQLite 快照可用），再把要恢复的文件复制到暂存目录逐个核对，然后按单元（分区目录、单个工作区、`data/` 下其他条目或凭据文件）用一次改名整体替换；被替换的原件移到 `pre-restore-<时间>-<随机>/`，替换后逐文件复核，失败按相反顺序回滚。只替换导出里有的单元，当前 profile 里导出中没有的目录保持不动；单元名必须是宿主生成的形式（专属工作区按目录名形式校验），不能借恢复写出任意目录。
- 回执：导出回执随目录落位；恢复回执写入 `data/backups/restore-receipt-<时间>-<随机>.json`，列出分区、单元、文件数、字节数、清单哈希、原件位置与校验结果。命令行成功时把回执（附 `ok` / `code`）以 JSON 打印到标准输出，失败时把错误码打印到标准错误（`export-not-found`、`export-invalid`、`export-incomplete`、`integrity-mismatch`、`part-not-in-export`、`credentials-opt-in-required`、`restore-failed`、`backup-unavailable`）。
- application support（诊断、运行状态、安装 job、Hatch 任务）与 WebView profile 是可重建的运行状态，不进入导出。
- 跨版本回退：恢复按单元整体替换，升级前的导出不包含升级后新增的数据。回到不认识宿主会话的旧版本之前，先用新版本 `--export-profile` 留一份升级后的导出；旧版本恢复升级前导出后，升级后新建的宿主会话整体不可见（`hosted-turns.sqlite` 与 Pi 会话文件随 `conversations` 分区一起被替换，原件在 `pre-restore-*`）。再次切回新版本时用新版本恢复升级后的导出。每次切换之前都要用当时正在运行的版本导出一次：两次导出之间新增的内容不在任何一份导出里，恢复时随单元一起被替换（原件同样保留在 `pre-restore-*`）。触发条件、保存方法与再切换条件见 [ZP-2026-0195.7 验收报告](../../material/reports/pi-hosted-chat-rollout-acceptance-2026-12-06.md#升级与回退演练)。

## 各 store 的提交与删除语义

| store | 格式 / 版本 | 提交方式 | 删除语义 |
| --- | --- | --- | --- |
| `data/settings/ai-settings.json` | 一个 JSON 对象：`state`（AI 连接与模型选择）与 `firstRunSetup`（首启向导记录）；本任务没有为它引入版本字段 | 设置和首启向导共用固定路径读写命令。宿主核对原文件快照后，在同目录独占创建临时文件，完成 fsync 再原子改名。写入冲突保留磁盘内容 | 删除 AI 连接时移除对应配置；重置范围见下文 |
| `data/suite-library/preferences.json` | 版本化 envelope，`schema_version = 1` | 整库 CAS（revision）；last-good、revision watermark、损坏留档、`legacy/`、`imports/` | 删除套组走 CAS；套组删除不删 suite 私有目录，也不删任何工作区 |
| `data/conversations/` | `chat.sqlite`，迁移与 schema version | SQLite 事务 | 重置聊天历史有独立的入口与版本标记，只动聊天文件；附件随会话，`pending-history-files/` 与 `history-backups/` 是过程与备份 |
| `data/assistant-private/<hash>/` | `state.json` v1、`workspace.json` v1 | 独占创建临时文件再改名；MEMORY 另有 revision CAS 与撤销副本 | 套组删除后目录保留；绑定专属的 suite 其工作区成为保留项 |
| `data/assets/` | 索引 `{"version":1, …}` 带 revision | CAS + 原子写；`.staging/` 是暂存 | 用户删除素材走素材命令；不支持的索引版本按损坏处理 |
| `data/skills/` | `registry.json`（`z-pet-skills-registry` v1）与 state（`z-pet-skills-registry-state` v1） | 临时文件 + fsync + 改名；不支持的 schema 被隔离并拒绝覆盖 | 导入的 Skill 经注册表命令增删；损坏或不支持版本时不覆盖原文件 |
| `credentials.json` | 本机凭据文件，存储策略按平台固定 | 同目录临时文件 + fsync + 改名；目录 0700 / 文件 0600 | 删除连接的凭据意图；导出默认不含它 |
| 工作区 | 用户文件；宿主维护 `project.json` v1、`ENVIRONMENT.md` 与 `PROJECTS.md` | 宿主写入只用独占创建或原子改名，不覆盖已有文件 | 应用不删除工作区 |
| `data/backups/` | `z-pet-profile-export` v1 等 | 临时目录 + 改名 | 由用户自行清理；不进入导出 |

## 三种清理操作

这三者是不同的操作，范围互不重叠；应用内目前没有统一的入口，现有入口（聊天记录重置、素材删除、Skill 导入等）各自独立。

- **清缓存**只针对 application support 里可重建的运行状态（诊断、运行证据、安装 job 记录）以及 WebView 缓存；删掉后应用自动重建，不触及 profile。控制台启动的 Hatch 任务目录也在 application support，但其中的候选图不会自动重建，清掉前先确认不再需要；从聊天启动的生成任务在工程的 `hatch/` 里，属于 profile。
- **重置应用偏好**：应用级偏好在 `preferences.json` 里，与套组库是同一个 CAS 信封，没有只重置偏好的操作。恢复一份导出的 `settings` 与 `suite-library` 分区（`--restore-profile <导出> --parts settings,suite-library`）会让 AI 设置和套组库一起回到导出时的状态。
- **清除全部资料**是删除整个 profile 根（默认 `~/.zpet`）。它与卸载应用是两件事：卸载、更新、重装都不删 profile。执行前先导出。

## application support

Tauri 的 AppData / AppLocalData 只承载可重建的运行状态，不再是任何 canonical user data 的落点：`diagnostics/`（诊断库与聊天 trace）、`diagnostics/runtime/`（运行证据）、`management/`（外部管理通道）、`install-jobs/`（含外部投递 `drop/` 与提交证据 `evidence/`）、`hatch-tasks/`（控制台启动的生成任务；助理经 `pet_hatch_start` 启动的任务由工作区里的创作工程 `projects/<id>/hatch/<taskId>/` 承接）、`pet-window-state.json`、`app-update-*.json`。

全仓库只有 `profile::app_support` 直接调用 Tauri 的 data root 解析；`tauri_data_roots_are_resolved_only_through_app_support` 扫描源码，任何新的直接调用都会让测试失败。`app_local_data_dir()` 同时是 Windows / Linux 的 WebView 数据目录，不改变它的解析结果。

## 隔离规则

- 日常 identifier `com.qzq.zpet`（安装版与非隔离的 `npm run tauri dev`）共用用户目录下的 `.zpet`。
- 其余 identifier（`dev:pet:agent*`、E2E 验收身份、QA 构建）由壳层在启动最前面登记隔离根：profile 根位于该 identifier 自己的 application support 下的 `profile/`，与 application support 同生命周期。这类实例无论用什么 HOME 启动，都不会把用户数据写进日常 profile。显式 `ZPET_PROFILE_HOME` 优先。
- 按 identifier 隐式隔离时只隔离用户数据：凭据文件留在用户目录下的 `.zpet`，QA 构建与 E2E 沿用真实凭据的既有行为不变；需要完全隔离时显式提供 `ZPET_CREDENTIALS_FILE`。`ops/launch-dev-pet.mjs --isolated`（`dev:pet:agent*`）则显式导出这两个变量，凭据也默认隔离：使用隔离 profile 自己的凭据文件，与日常 profile、安装版互不相通（ZP-2026-0181 验收条）；只有设 `ZPET_DEV_SHARED_CREDENTIALS=1` 才沿用日常凭据，`ZPET_DEV_ISOLATED_CREDENTIALS=1` 只是再次声明隔离并压过共享开关。
- WebView 数据（ZP-2026-0181 切片 9）：未打包的开发可执行文件在 macOS 上按可执行文件名存放 WebKit 数据（`~/Library/WebKit/z-pet`、`~/Library/Caches/z-pet`），与 identifier 无关，不同 identifier 的开发实例会共用同一份 LocalStorage。因此桌宠主窗口在 `tauri.conf.json` 里标为 `create: false`，由 `platform::windowing::create_deferred_windows` 在 setup 最前面按配置建立；非默认 identifier 时，它和运行时建立的其他窗口都附加按 identifier 派生的数据存储标识（`profile::webview_data_store_identifier`，macOS 14+ 的自定义 `WKWebsiteDataStore`），数据落在 `~/Library/WebKit/z-pet/WebsiteDataStore/<标识>/`（2026-11-28 用一次性隔离 profile 真实启动核对：启动、关闭再启动沿用同一个存储，默认库与日常 profile 未被写入）。默认 identifier 不加标识：安装版仍在 `~/Library/WebKit/com.qzq.zpet`，日常开发实例仍在默认库，已有数据不迁移。macOS 13 没有自定义数据存储，隔离实例在这一项上仍共用默认库；Windows 的 WebView2 数据目录随 application support 走，本就按 identifier 隔离。
- asset protocol 的静态 scope 为空。壳层启动时只按当前 profile 的解析结果登记 `data/assets/` 与 `data/conversations/attachments/`（`register_user_data_asset_scope`）；会话库、其 WAL、历史备份、套组库、设置、凭据与工作区都不可经 `asset://` 读取，隔离 profile 也无法触达日常 profile。setup 钩子在主线程同步执行并先于任何 IPC 分发，页面首个素材请求一定晚于登记。
- Node / ops 侧的同一合同在 `ops/profile-paths.mjs`（`npm run ops:profile-paths` 打印当前环境的解析结果）。

## 迁移策略

不做旧数据迁移。首版以新路径和干净测试数据为基线：旧位置（`Application Support/com.qzq.zpet/` 下的 `state/`、`chat/`、`pet-images/`、`skills/`、`ai-settings.json`）的既有数据原样保留，不删除也不覆盖，但新构建不再读取它们。发布前 clean profile 按新布局初始化；将来正式发布后的 schema 升级必须使用有 journal、可恢复、保留源数据的迁移。

## 验证入口

- `src-tauri/src/profile.rs`：分区互不嵌套、覆盖项校验、别名解析、identifier 隔离与凭据默认值、Tauri data root 静态扫描。
- `src-tauri/src/lib.rs`：启动只准备设置目录、asset scope 只登记两棵子树。
- `src-tauri/src/commands/assistant/layout.rs`：绑定的读写、损坏拒绝、短 ID 与私有目录反查。
- `src-tauri/src/commands/assistant/spaces.rs`：共享工作区只占一条、专属工作区归属、canonical 不可读不冒充已删除、链接目录拒绝、只读不创建、越界路径拒绝、列表有界。
- `src-tauri/src/commands/assistant/tests.rs`：共享工作区对当前桌宠可读写而私有数据与另一只桌宠的专属工作区被拒、工作区之外的凭据被精确保护、收件箱只在合法工作区有效、shell 沙箱读不到 profile 数据；`commands/preferences/space_preservation.rs`：共享绑定不产生保留项。
- 前端：`src/assistant/assistant-space-app.test.ts`（绑定切换与标题）、`src/console/space-management.test.ts`（共享工作区行）、`src/console/suite-panel.test.ts`（删除确认按共享 / 专属区分）。
- `src-tauri/src/commands/user_profile.rs`：覆盖固定路径读写、文件校验、原子提交与窗口范围。
- `src/ai/ai-settings-store-loader.test.ts`：覆盖桌面初始化、失败重试、首次保存和已有设置读回。
- `src/tauri-config.test.ts`：静态 asset scope 为空。
- `ops/profile-paths.test.mjs`、`ops/launch-dev-pet.test.mjs`、`ops/import-zpet.test.mjs`：Node 侧合同、隔离入口与离线导入器。

## 相关文档

- [Preferences / App State](./preferences-state.done.md)
- [Chat Persistence Boundary](../ai/chat-persistence-boundary.done.md)
- [AI Credential Boundary](../ai/ai-credential-boundary.done.md)
- [Pet Suite Package / Asset Store](../assets/pet-suite-package-and-asset-store.done.md)
- [Host Shell / Windowing](../host-shell-windowing.done.md)
