ID: ZP-2026-0181
Kind: feature
Priority: P1
Title: 桌宠助理共享工作区与用户数据分离
Owner: qzq
Created: 2026-11-27
Updated: 2026-11-28
Scope: assistant-workspace, pet-authoring, user-data-storage
Source: 用户在发布前调试中确认共享默认工作区、单宠专属绑定与创作成果落入 workspace
Related: docs/product/桌宠助理产品说明.md, docs/architecture/ai/companion-assistant-workspace.done.md, docs/KB/decisions/0013-shared-workspace-and-profile-partitions.md, docs/architecture/ai/ai-pet-persona.done.md, docs/product/桌宠创作工程规范.md, docs/material/reports/assistant-workspace-permission-product-research-2026-09-15.md, docs/tasks/done/ZP-2026-0158-skill-execution-and-pet-authoring.md

# 桌宠助理共享工作区与用户数据分离

## 完成摘要（2026-11-28）

**九个切片均已实现、通过门禁并分阶段提交到 `dev`：`818eb361` 切片 1（profile root resolver）、`713acd62` 切片 2a（canonical user data 迁入 `~/.zpet/data`）、`a0132ece` 切片 2b + 3（共享工作区、单宠专属绑定、精确私有根与前端投影）、`5a3c6b5d` 切片 6（工作区标准入口与指导文件）、`3c50da20` 切片 5a（生成任务落点）、`27ee9285` 切片 5b（`skill_run` 与组包脚本就地写工程）、`421d2c2d` 切片 8（命令环境）、`7b122e84` 切片 7（profile 导出 / 恢复）、`33427ba4` + `1848c301` 切片 9（验收矩阵、ADR 0013、WebView 数据按 identifier 分库）、`33feb582`（各 store 的提交与删除语义）、`fbbd8d78`（关闭任务并把 `dev:pet:agent*` 的凭据默认值按验收条翻转为完全隔离），以及关闭后补上的 `ai-settings.json` 原子提交。长期事实见[用户 profile 存储](../../architecture/state/user-profile-storage.done.md)，取舍见 [ADR 0013](../../KB/decisions/0013-shared-workspace-and-profile-partitions.md)。**

**路径合同（已落地部分）**

```text
<home>/workspace/                 默认共享工作区              ← 已迁移：所有桌宠默认共用
<home>/workspace-<short-id>/      单宠专属工作区              ← 已迁移：用户在聊天空间窗切换
<home>/data/settings/             ai-settings.json            ← 已迁移
<home>/data/suite-library/        preferences canonical        ← 已迁移
<home>/data/conversations/        chat.sqlite 与附件           ← 已迁移
<home>/data/assistant-private/    每宠 state / context / backups / 绑定 ← 已迁移
<home>/data/assets/               用户素材                     ← 已迁移
<home>/data/skills/               Skill 注册表与导入           ← 已迁移
<home>/data/backups/              profile 导出与恢复回执       ← 已迁移：停机命令 --export-profile / --restore-profile
<home>/credentials.json           本机凭据                     ← 已接 resolver
```

**切片 2b + 3 的实现要点**

- `src-tauri/src/commands/assistant/layout.rs` 是助理目录布局的唯一入口。绑定原子保存在 suite 私有目录的 `workspace.json`：文件不存在即共享，损坏按错误处理而不猜测落点；切换只影响后续新任务，活动任务进行中时原生拒绝（`task-active`），不搬运文件。
- 私有边界改为“profile 根下除当前工作区外全部私有”，再精确登记 profile 之外的私有位置：application support 两个根、凭据文件及其原子写临时文件；按 identifier 隔离的实例另把用户目录下的整个日常 profile 设为私有。macOS shell 沙箱使用同一组路径。
- 空间投影按工作区而非按桌宠：共享工作区固定为 `shared`、只占一条并列出绑定到它的桌宠；专属工作区以 12 位短 ID 为键判定 attached / preserved / unconfirmed。套组移除只为“绑定专属且目录已存在”的 suite 写身份 sidecar，共享工作区不产生保留项。
- 收件箱路径只在共享或任一专属工作区的 `inbox/<requestId>/<payload>` 下有效。
- 前端：聊天空间窗标题标明共享 / 专属，选项菜单可切换；控制台空间管理新增“共享工作区”分组；删除确认与删除后提示按共享 / 专属区分（共享：文件继续供其他桌宠使用；专属：保留项）；管理通道回执增加可选 `retention.assistantWorkspace`。模型侧工具说明与内置说明书已改为“当前工作区（共享 / 专属）”。
- 仍在 application support 的助理相关内容：无（`assistant/` 目录已全部迁入 profile）。Hatch 任务目录与安装 job 继续留在 application support。

**切片 6 的实现要点**

- 工作区首次建立（或早于这份约定、标准入口全缺的目录）时由 `layout::prepare_workspace` 写入 `AGENTS.md`、`PROJECTS.md` 与 `projects/`、`work/`、`deliverables/`；`inbox/` 仍由投递按需创建。模板在 `src-tauri/resources/workspace/`，经 `include_str!` 随二进制编译，共享 / 专属只差一句说明。已存在的条目（含符号链接）不覆盖，用户删掉的入口不重建；不初始化 Git，不建空工程。
- 指导文件写明人格由套组持有、各宠记忆 / 权限独立、工程生命周期（在制 / 现役 / 退役 / 搁置）、已完成与归档工程留在原位、删除桌宠不删除工作区，以及自己不是权限来源。宿主不从工作区读取权限；`capability_context` 每轮告知模型这两个文件的用途与这条边界。
- `PROJECTS.md` 固定五列（工程 / 状态 / 当前版本 / 最近完成的阶段 / 入口），是《桌宠创作工程规范》所说的作品集索引在工作区里的落点（工作区根目录，`projects/` 的上一级）。

**切片 5a 的实现要点**

- `src-tauri/src/commands/assistant/projects.rs` 是创作工程的唯一入口：`projects/<名称>-<6 位随机>/` 独占创建（同名再启动得到新目录，不覆盖），写入宿主维护的 `project.json`（生命周期、最近完成阶段、继续入口、`hatchTasks`、`exports`）与初始 `README.md`，不预建空的规范目录。手建的工程目录在被选用时就地补记录，不动其他文件。
- `pet_hatch_start`（应用工具合同 v13）：默认新建工程；`projectId` 续做已有工程；`projectPath` 用用户指定的位置，工作区内直接可用，工作区之外要求完全开放或本任务已有的写入授权，私有位置（含经符号链接别名指向 profile 内部的写法）拒绝。确认之前不建任何目录；确认时重新解析授权，任务目录落在 `hatch/<taskId>/`，登记失败则在管道启动前撤回任务目录。
- `pet_hatch_status` / `pet_hatch_cancel` / `pet_hatch_prepare_install` / `authoring_attach_image` 先查 application support 的任务根，再按当前工作区 `projects/*/project.json` 的登记找到工程；状态变化写回工程记录与 `PROJECTS.md`（尽力而为，不影响工具结果）。
- 外部位置按用户给出的写法回报，文件落在真实路径；带符号链接祖先的外部路径（macOS 的 `/tmp`、`/var`）在授权前先解析别名（切片 8）。

**切片 8 的实现要点**

- `assistant/environment.rs`：PATH 只来自固定候选表里真实存在、非符号链接、属于 root 或当前用户且不可被他人写入的目录（含 `~/.local/bin`、`~/bin`、`~/.cargo/bin`、`~/.npm-global/bin`），每进程发现一次；`TMPDIR` / `TEMP` / `TMP` 指向当前工作区的 `.tmp/`；发现结果写进工作区由宿主维护的 `ENVIRONMENT.md`（内容变化时原子更新；它和 `.tmp/` 始终存在，被删后在下次解析时补齐）。每轮上下文给出 PATH、TMPDIR、`ENVIRONMENT.md` 的位置与父目录边界。
- 沙箱最后放行工作区父目录自身的 `file-read-metadata`：`ls -la .` 可用，列出或读取其中内容仍被拒绝（真实 `sandbox-exec` 下测试）。被信号终止回报 `128 + 信号`，与 127 / 126 / 超时 / 取消 / 权限变化可区分；模型侧说明同步。
- 工作区之外的绝对路径在 `Parsed::new` 里先解析符号链接祖先，审批卡与授权按真实路径记录；工作区内的路径不变、符号链接仍被拒绝；Windows 不做别名解析。
- 待维护者知情：Windows 分支（`TEMP` / `TMP` 指向 `.tmp/`）本机无法运行 Windows 测试，只做了代码审阅；`.tmp/` 目前会出现在聊天空间窗的文件列表里（隐藏目录未被过滤），属于后续 UI 打磨。

**切片 7 的实现要点**

- `src-tauri/src/commands/profile_backup.rs`：停机导出 / 恢复，入口是可执行文件的 `--export-profile` 与 `--restore-profile`（先于 Tauri 启动，不走单实例握手；恢复前退出应用）。分区即单独恢复的单位，默认导出除凭据外的全部，凭据在导出与恢复两端都要显式选择。
- 导出先在临时目录完整生成再原子改名：`manifest.json`（v1，逐文件字节数与 SHA-256、跳过的链接）+ `receipt.json`（事务回执，最后写入）+ 与 profile 根同构的 `data/`。聊天库用 `VACUUM INTO` 取一致快照，不复制在线 WAL / journal。
- 恢复先校验整份导出，再复制到暂存目录逐个核对，然后按单元一次改名整体替换；原件进 `pre-restore-*`，替换后复核，失败回滚；单元名必须是宿主生成的形式。单测 9 项 + 对隔离 profile 的真实命令端到端（恢复到空 profile、按分区恢复、凭据 opt-in、篡改拒绝）均通过。
- 待维护者知情：目前只有命令行入口，控制台里没有导出 / 恢复界面；application support 与 WebView profile 不进入导出。

**切片 9 的补充修复**

- 真实启动核对发现未打包的开发可执行文件在 macOS 上按可执行文件名存放 WebView 数据，不同 identifier 的开发实例共用 `~/Library/WebKit/z-pet`。桌宠主窗口改为 `create: false`，由 `platform::windowing::create_deferred_windows` 在 setup 最前面按配置建立；非默认 identifier 时它和运行时建立的其他窗口都附加按 identifier 派生的数据存储标识（`profile::webview_data_store_identifier`）。修复后隔离实例使用 `WebsiteDataStore/<UUID>`，默认库不再被写入；默认 identifier 与安装版的数据位置不变。
- 新增 [ADR 0013](../../KB/decisions/0013-shared-workspace-and-profile-partitions.md) 记录共享工作区、专属绑定与 profile 分区的取舍。
- 关闭时按验收条把 `dev:pet:agent*` 的凭据默认值翻转为完全隔离（`ops/launch-dev-pet.mjs` 的 `isolatedProfileEnv`）：默认使用隔离 profile 自己的 `credentials.json`，`ZPET_DEV_SHARED_CREDENTIALS=1` 才沿用日常凭据，显式 `ZPET_CREDENTIALS_FILE` 始终优先。
- 关闭后补上 `ai-settings.json` 的原子提交：新增原生命令 `user_profile_write_settings` 与 `src/ai/ai-settings-store-loader.ts`，两个设置存储的默认加载器都经它落盘。测试：`commands::user_profile::tests::settings_are_committed_as_one_complete_file_without_leaving_a_temporary`、`content_that_is_not_one_json_object_is_refused_before_touching_the_file`、`user_profile_write_settings_shares_the_settings_consumers_of_the_path_command`，以及 `src/ai/ai-settings-store-loader.test.ts`（适配器与两个存储的默认加载路径）。
- Windows 实机验证在关闭时仍做不了：仓库的 Windows CI runner 已于 2026-09-22 退役（`windows-manual.yml` 只能手动触发，且要求代码先在远端）；文档指定的 Windows 构建与验收主机 `magic` 在 2026-11-28 核对时不在线（组网地址全丢包）。分支已推到远端（PR #39），`magic` 上线后在它上面跑 `cargo test --lib` 与 `npm test`。
- 补写了各 store 的格式 / 版本、提交方式与删除语义，以及三种清理操作的范围。核对时发现 `ai-settings.json` 由前端 plugin-store 整文件覆盖写入（`fs::write`），不是原子提交也没有 last-good：这是既有行为，不是本任务引入，但与“canonical store 各自有原子提交”的目标不符，关闭后已按第 6 项补上原子提交。
- Windows 分支做过静态核对：`tests_windows_files.rs` 不依赖工作区条目数或 `TEMP`，别名解析在 Windows 上不启用。交叉 `cargo check` 在本机走不通（`ring` 的构建脚本需要 Windows 的 C 工具链），仍需 CI 或 Windows 实机。

**切片 5b 的实现要点**

- `skill_run` 新增 `project`（`projects/` 下已有工程的目录名，或用户指定位置，授权规则同 `pet_hatch_start`）。构建快照仍留在工作区 `authoring/`，宿主只注入按授权解析的 `ZPET_AUTHORING_PROJECT_ROOT`；`inputs` 额外允许目标工程里的普通文件。
- `assemble.py` 工程模式就地写 `authoring.json` / `picture` / `assets/source` / `records` / `exports`：已有 `README.md`、`planning/` 与历史素材不动，同一版本只导出一次，配置以工程里已有的一份为准。端到端测试覆盖首次构建、同版本拒绝、配置冲突与从工程配置续作（`managed_authoring_skill_builds_into_the_creative_project_in_place`）。
- 宿主在成功后把导出登记进 `project.json` 与 `PROJECTS.md`，结果带 `projectPath`；确认卡显示“写入工程”。作者 Skill 的 `tools-app.md` 与同源副本、随包工作区 `AGENTS.md` 模板和 zpet-guide 已同步。

**关闭时的知情项**

1. **不做旧数据迁移（按已确认方案）**：以新构建打开日常 profile 时，套组库、聊天记录、素材、导入的 Skill、AI 设置与每宠助理数据都从空状态开始，旧数据原样留在 `Application Support/com.qzq.zpet/` 下不删除、不覆盖，新构建不再读取。现有桌宠需要重新导入 `.zpet`，AI 连接需要重新配置（凭据文件仍在 `~/.zpet/credentials.json`）。这与「非目标与边界」一致；是否另立一次性「采用旧库」工具是独立的后续决定，不属于本任务。
2. **隔离入口的凭据默认完全隔离（按验收条）**：`dev:pet:agent*` 默认使用隔离 profile 自己的凭据文件，与日常 profile、安装版互不相通，隔离实例里改 AI 设置不会写回日常凭据；需要沿用日常凭据做人工联调时设 `ZPET_DEV_SHARED_CREDENTIALS=1`。AGENTS.md 原有的“默认读日常凭据”约定已同步改写；QA 构建与 E2E 沿用真实凭据的行为不变。
3. **preferences 不拆文件**：`preferences.json` 同时保存套组库与应用级偏好，是一个 revision / CAS 信封。首版整文件落在 `data/suite-library/`。
4. **切换工作区的入口只在聊天空间窗**：绑定切换是 `pet-chat` 窗口的能力（`assistant_set_workspace_binding`，已列入 IPC 策略 `assistant-owner` 组）；控制台空间管理保持只读。
5. **旧 `assistant/<hash>` 目录与 `space.json` 不再被发现**：空间管理只按新布局列举，旧目录按第 1 条原样保留。
6. **`ai-settings.json` 改为原子提交（关闭后补）**：此前前端 plugin-store 的 `save()` 直接整文件覆盖，写入中断会留下空文件或半份文件。现在 AI 连接与首启记录两个存储都经原生命令 `user_profile_write_settings` 落盘（独占临时文件 → fsync → 改名），plugin-store 只保留读取、缓存与跨窗口通知；IPC 策略新增 `user-profile-write` 组，窗口范围与读取路径的命令一致。

**状态**：已完成并关闭（2026-11-28）。验收矩阵里标为未覆盖的后续项（统一的数据清理入口、控制台导出 / 恢复界面、Windows 实机验证、macOS 13 的 WebView 分库）不在本任务范围。改动在任务分支 `zp-0181`，经 Pull Request #39（目标 `dev`）等待维护者确认后合并；分支已并入远端 `dev` 的最新提交，四项门禁在合并结果上通过。

**工作方式**：同一主工作区有其他会话并行修改时，本任务在 `.worktrees/zp-0181` 推进，每个阶段通过门禁后以 `git merge --ff-only` 快进落到 `dev`；worktree 已在收尾时移除。

## 目标

将桌宠助理的默认文件工作区改为所有桌宠可用的本机共享工作区，并允许用户把某只桌宠绑定到自己的专属工作区。桌宠创作任务创建的完整创作工程、过程素材和交付包默认保存在当前工作区，使桌宠切换后用户仍能在同一位置找到并继续未完成工作。

本任务同时收敛助理执行中反复遇到的本机命令环境问题，让 Agent 能复用已经确认的工具路径和 workspace 约定，并能从中断留下的工程记录继续工作。

## 已确认方案

- 默认共享根目录为 `~/.zpet/workspace`。
- 用户可将单只桌宠切换为专属工作区，目录形式为 `~/.zpet/workspace-<稳定短 ID>`。桌宠改名不改变绑定；设置按本机 suite ID 保存，不进入桌宠包。
- 桌面应用安装目录只包含程序、运行资源和不可变默认模板。用户持有的持久数据独立位于用户 profile `~/.zpet/`，更新、重装或卸载程序包不能默默覆盖或删除这些数据。
- `~/.zpet/` 不是可被模型整体访问的 workspace。workspace、canonical user data、凭据和可重建 application support 各自分区，通用文件工具只把当前绑定 workspace 子树当作默认自有空间。
- 新的桌宠创作工程默认建在工作区的 `projects/` 下。项目的设定、参考素材、生成候选、处理结果、当前成品、工作记录和带版本号 `.zpet` 都由同一工程承接。独立工作成果放入工作区中可定位的交付目录。除非用户明确指定其他路径，Pictures 等外部目录不作为新建工程或默认交付目录。
- 桌宠切换时停止旧桌宠正在执行的聊天任务。已写入共享工作区的工程与阶段记录保留，新桌宠可读取这些文件继续；切宠不在后台转移或重启旧任务。
- 工作区里的项目文件对当前可用的桌宠开放。每只桌宠的需审批 / 完全开放设置、私人记忆和完整操作审计仍分别绑定本机 suite ID，不因共享目录而合并。
- 套组 `aiPersona` 继续作为每只桌宠可分享人格的唯一事实源；私人 `context/MEMORY.md` 继续使用宿主管理的专用存储。共享 workspace 不生成竞争性 `SOUL.md` 或 MEMORY 副本。需要让另一只桌宠接手的工作进展记入项目自身的 README / records，而非依赖旧聊天历史。
- 当前是公开发行前的开发调试阶段，不为旧版每宠目录设计兼容或自动合并流程。实现以新存储模型和干净测试数据为基线。

共享工作区与应用程序 / 用户持久数据物理分离方向已确认。各领域 store 的目录合同、备份格式和恢复流程由本任务设计并实施。Tauri AppData / AppLocalData override 仅是承载 application support 的实现手段，不能代替领域存储拆分。

## 对标与当前事实

OpenBitFun 本机呈现多根用户 profile。`~/.openbitfun` 包含账户会话 / 设备身份、项目目录、项目 sessions、personal assistant workspaces、relay sessions / cache / logs 和 remote SSH 数据。应用运行侧另外位于 `~/Library/Application Support/OpenBitFun/`，包含 `config/`、`data/`、`logs/`、`skills/`、`cache/`、`ssh/`、`temp/`；其中 data 下有 agent runtime、control conversation、permissions、backups、miniapps 等领域子树。桌面壳窗口状态及 WebView 缓存还使用其他 app identifier 路径。Windows 官方迁移器也将 Roaming、Local 和 `.openbitfun` profile 列为不同用户数据源，因此不能把 `~/.openbitfun` 说成所有数据的唯一根。本机两种大小写的 Application Support 路径落到同一目录别名，不能据此推断 macOS 上有两份独立 profile。

OpenBitFun 固定提交 `398d0e86` 的 `create_assistant_workspace` 生成助理 ID、创建 `personal_assistant/workspace-<id>`、初始化 persona 文件，再注册并激活该 workspace。它把助理 identity workspace 与项目 sessions、application support 分开管理。桌宠本机 `workspace-3f126b66` 是用户自行维护过 Git 和指导文件的协作入口，不代表应用默认会把完整创作项目自动搬进助理 workspace。[固定提交实现](https://github.com/openBitFun/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/src/crates/assembly/core/src/service/workspace/service.rs)

本机 `~/.openbitfun/projects/<project-id>/sessions/` 按 session ID 持有会话目录，含 turn JSON、state、metadata 与 turn catalog；目录里的 `product-search-v1.sqlite` 是搜索 sidecar，不是主聊天记录。`personal_assistant/workspace-<id>` 保存助理角色工作区资料；本机 workspace 规则将其定位为协作入口，真实工程可以接入别处，媒体保留在工程或素材库。OpenBitFun Web UI 文档规定空项目默认位于 `~/OpenBitFun/Projects/<project-name>`，本机该目录目前不存在。

Codex 本机将压缩 rollout 会话文件、thread history / metadata SQLite、会话索引、用户配置、凭据、skills、plugins、memory、cache 与 logs 放在 `~/.codex`；Codex 桌面 WebView profile 仍在 `~/Library/Application Support/Codex/`。官方配置参考把 `$CODEX_HOME` 定义为用户级配置、日志、凭据与 transcript-history 设置的 profile 边界，并允许设置独立 home。公开资料没有把内部 SQLite 或 rollout 格式承诺为稳定备份接口。

z-pet 借鉴 OpenBitFun 的助理身份目录、初始化指导文件、工程索引和易定位入口，并根据本任务目标把真实创作工程与默认交付也放进 workspace。借鉴 Codex 可隔离用户 home 与项目目录分离的边界。z-pet 已经以 suite 数据保存桌宠人格，因此不复制 OpenBitFun 的 `IDENTITY.md` / `SOUL.md` 作为第二个人格来源。

当前实现将助理数据存于 `app_data_dir()/assistant/<SHA-256(suiteId)>/`，其中 `workspace/`、`backups/`、`state.json` 和私人记忆 `context/MEMORY.md` 均按宠物分离。结构化工具将应用数据根中当前 workspace 以外的文件视为私有；同时 `PrivateRoot::paths(local_credentials_root_path())` 把整个 `~/.zpet` 当作凭据私有根。Bash 默认 PATH 是硬编码值，不包含 `~/.local/bin`；macOS 的 `TMPDIR` 当前指向每宠 app-data workspace。

桌宠制作 Skill 的应用路线把候选附件交到每宠 `workspace/authoring/`，并在每次 Skill 执行快照下生成临时 `project/`。完整创作工程的长期落点尚未统一到 workspace，因此生成的工程可位于应用管理的任务目录，外部本地制作路线也能按工具默认写入 Pictures。

### 应用与用户数据的目标布局

目标是程序包与用户 profile 分离，用户 profile 内再按所有者、敏感度和生命周期分区。建议的首版目录合同如下：

```text
/Applications/z-pet.app                应用程序、执行资源和不可变默认模板

~/.zpet/                                用户 profile，卸载 / 更新应用不删除
  workspace/                            默认共享工作区、projects/ 与 deliverables/
  workspace-<short-suite-id>/           可选单宠工作区
  data/                                 用户拥有、备份恢复的 canonical data
    settings/                           用户 AI / 应用设置，不含凭据
    suite-library/                      套组、可分享人格和用户素材引用
    conversations/                      聊天记录、附件及会话索引
    assistant-private/                  每宠 MEMORY、权限选择和操作审计
    assets/                              用户安装与创建的素材
    skills/                              用户导入或编辑的 Skill
    backups/                             版本化导出、检查清单与恢复记录
  credentials.json                      provider 凭据，限制到原生凭据 API

~/Library/Application Support/z-pet/    macOS app support，由系统目录 API 解析
%LOCALAPPDATA%/z-pet/                    Windows app support，由系统目录 API 解析
  config/                                派生配置、host/profile 标记
  runtime/                               队列、锁、迁移 journal、WebView profile
  cache/
  logs/
  temp/
```

程序 bundle 只含可执行文件、资源和不可变默认模板。canonical `data/` 不由升级器清理；卸载程序和删除用户数据是不同操作。重置缓存、重置应用偏好和删除全部用户数据应有不同生命周期。桌宠人格属于各自 suite data；私人 MEMORY、权限选择和操作审计分别按 suite ID 绑定。它们不能因为 profile 同根而暴露给 workspace 文件工具或随桌宠包分享。

OpenBitFun 官方 Data Tools 文档将 macOS 的 `~/.openbitfun`、`~/Library/Application Support/openbitfun`、`~/Library/Application Support/OpenBitFun` 列为不同数据根；Windows / Linux 也有多根布局。迁移器迁 settings、sessions、workspaces 等数据，要求退出应用、建议先备份、迁移中断可恢复并保留来源数据。本机 OpenBitFun 的 project sessions、assistant workspace、credentials、relay state 与 Application Support config/data/logs 是分区存储。Codex 官方支持 `$CODEX_HOME` profile，配置、凭据、历史投影、memories、plugins 与 logs 位于用户 home 侧，桌面 WebView profile 另在 Application Support。本机 Codex 同时存在 compressed rollout 会话记录和 SQLite history projection；官方没有把这些内部格式承诺为稳定备份接口。这些对标支持 profile 可定位、项目工作区独立、用户数据和 application support 分区的原则，不要求照搬上游内部数据库格式。

当前 z-pet 的数据没有按此所有权清楚分开。preferences 同时保存 suite library、人设和 app 偏好；chat SQLite、附件、素材索引、diagnostics、install jobs、Hatch tasks 位于 AppLocalData；AI settings 位于 AppData；assistant state / MEMORY / backups 也在 AppData；credential file 位于 `~/.zpet/credentials.json`。因此只通过 Tauri path override 移动两棵目录不够。要完成这次重构，需明确每类 canonical store 的 owner、schema/version、事务与原子性、备份格式、恢复流程、删除语义和 IPC 写入者，再将它们映射到 profile 的数据分区。

仓库锁定 Tauri 2.12.2，`appDirectoriesOverride` 可分别覆盖 config、data、localData、cache 和 log。Tauri AppData / AppLocalData 应继续承载操作系统管理的 application support，包括 WebView profile、cache、logs 和运行状态。用户拥有的 canonical stores 通过统一 profile data resolver 独立写到 `~/.zpet/data/`，不能继续混存在 Tauri 默认 data roots。`app_local_data_dir()` 同时是 Windows / Linux WebView 默认数据目录，改变它会影响窗口 profile，因此本方案保留并验证该 runtime 边界；还需核对 capabilities / asset protocol scope、plugin-store、启动目录创建和任何绕过 resolver 的绝对路径。

来源：[Tauri PathResolver 2.12.2](https://docs.rs/tauri/2.12.2/tauri/path/struct.PathResolver.html) · [Tauri appDirectoriesOverride 2.10.1](https://docs.rs/tauri-utils/2.10.1/src/tauri_utils/config.rs.html) · [Codex configuration reference](https://developers.openai.com/codex/config-reference) · [OpenBitFun Data Tools](https://github.com/openBitFun/OpenBitFun/tree/main/src/apps/data-tools) · [OpenBitFun data migrator](https://github.com/GCWing/OpenBitFun/releases/tag/data-migrator-v0.1.1)

当前事实入口：

- [助理工作区与权限架构](../../architecture/ai/companion-assistant-workspace.done.md)
- [AI persona 与私人记忆架构](../../architecture/ai/ai-pet-persona.done.md)
- [桌宠助理产品说明](../../product/桌宠助理产品说明.md)
- [桌宠创作工程规范](../../product/桌宠创作工程规范.md)
- [OpenBitFun 工作空间与权限调研](../../material/reports/assistant-workspace-permission-product-research-2026-09-15.md)

## 验收标准

### 工作区与桌宠身份

- 首次使用时建立可直接打开的 `~/.zpet/workspace`，初始化简洁的 `AGENTS.md`、`PROJECTS.md` 和 `projects/`、`work/` 等必要入口；不强制初始化 Git，也不创建空项目。
- 默认桌宠与所有新建 / 导入桌宠均解析到共享根。用户将某只桌宠设为专属后，该桌宠的后续任务稳定解析到自己的 `workspace-<stable-id>`，其他桌宠仍使用各自绑定目标。
- workspace 绑定作为本机设置原子持久化，不由套组导入、复制或 `.zpet` 字段覆盖；重命名不改变绑定。切换绑定只影响后续新任务。
- 用户数据 canonical stores、应用 support、workspace 和凭据各自落入其明确 owner 子树；升级 / 重装不删除 user data，清缓存、重置配置和清除全部资料是不同操作。
- suite library、人设、聊天历史 / 附件、每宠 memory / permissions / audit、用户资产、用户 settings、凭据各有明确写入者和物理分区。文件工具默认只能访问绑定 workspace，不能因位于同一个 profile 就读写其他 user-data 或 credentials 子树。
- 用户数据导出有版本化、原子生成、完整性清单及恢复校验；原子备份包含 SQLite 一致快照，不直接复制在线 WAL 状态。单独迁移 / 恢复 workspace、suite library、conversation、credentials 及整份 profile 的行为明确且分别测试。
- Tauri AppData / AppLocalData、cache、logs 和 WebView profile 只承载 OS application support；suite、chat、attachments、assistant-private、assets、skills 和 user settings 由 user-data resolver 独立写入 `~/.zpet/data/`。静态 capabilities / asset protocol 与所有 plugin / command 读写均经过路径契约测试。
- `dev:pet:agent*`、多 profile 和 packaged release 的 user-data root、application-support root 与 credentials profile 相互隔离；真实 WebView profile 启动、隔离、关闭后恢复通过验证。
- 聊天“空间”入口、控制台空间管理、文件工具、相对路径、Bash 默认 cwd、`TMPDIR`、结果打开 / 定位和应用制作工具使用同一个当前 workspace 解析结果。共享目录在列表中只出现一次，不按每只桌宠伪装成多个独立副本。
- workspace 文件及 workspace 下的项目文件由当前 suite 的工具权限策略执行。共享 workspace 不继承其他桌宠的审批许可，当前工具执行始终以本轮当前 suite 的授权为准。
- suite 删除不会删除共享 workspace；删除专属绑定的 suite 也不能静默删除其成果。用户可通过 workspace 管理入口继续打开专属目录。

### 创作工程与交付

- 从完整聊天启动新桌宠创作时，宿主为本次创作建立或选择 `projects/<project-id>/` 工程根；用户未指定别处时，创作工程规范要求的设定、素材历史、当前图片、records 和版本导出包均写入该目录。
- Hatch 参考附件、生成任务 run、可恢复候选及完整创作工程均可从该工程找到。任务中断或切换桌宠后，已完成阶段和文件保留，状态明确标出最后完成阶段及继续入口。重复启动不得覆盖既有工程或已完成素材。
- Hatch `.zpet` 包安装继续走现有 app-owned install job。安装成功不自动激活桌宠；工程文件保留在 workspace，且不混入运行时套组或 `.zpet` 包。
- 用户明确指定外部位置时，在既有授权模型内写入该路径并如实提供结果位置；默认路径不得退回 Pictures 或其他不可发现的临时目录。
- 项目索引可让任意当前桌宠找到活跃工程、最近完成阶段、当前版本包和工程入口。项目记录作为跨桌宠续作材料，不依赖或导出任何旧聊天内容。

### 人设、记忆与执行数据边界

- 每只桌宠的 `aiPersona` 仍保存在自己的 suite 中并按既有内容策略导入 / 导出；workspace 文件不覆盖它。
- 私人记忆仍按当前 suite ID 保存在 user data 的独立 private 子树，并仅通过 `memory` 专用接口读写；结构化文件工具、Bash、workspace 浏览和项目索引均不能访问其他桌宠的 MEMORY、state、备份或权限。
- 每只桌宠仍有独立权限模式、任务操作审计、备份和私密长期记忆。共享材料的可见性不合并这些数据，也不向新桌宠暴露旧桌宠聊天历史。
- 通过普通文件路径、相对路径、符号链接 / junction、hard link 和 Bash 访问凭据或其他 user data 私有子树时仍拒绝；凭据文件与临时文件受到精确私有路径保护，允许 workspace 位于同一 `~/.zpet` 树内。
- macOS 与 Windows 的路径身份、链接检查、文件权限和终端授权边界均有针对共享根及专属根的原生测试。

### 命令环境与续作

- 每轮 Agent 上下文都能得到真实当前 workspace 路径及操作约定；workspace 指导文件不会成为权限授予来源，不能覆盖用户本轮目标或宿主策略。
- macOS 命令环境向 Agent 提供实际可用且经过筛选的常见用户 CLI 路径（包含已安装用户 CLI 的 `~/.local/bin`），避免把 provider 凭据、shell 启动钩子和无关环境变量传给子进程。
- 临时文件目录使用已验证、可写且与当前 workspace 约定一致的路径；路径工具不因常见临时目录软链接而反复失败。
- 命令启动失败、非零退出、超时、被取消和权限变化在工具结果中可区分。超时或失败后，Agent 能读取已落盘的工程阶段记录和真实输出，按最近成功阶段恢复，不重复生成或覆盖已完成资产。
- 已验证的稳定环境发现进入正确范围的 workspace 指导或项目记录，供后续轮次复用；凭据、token 和易变的一次性状态不得持久化到这些文件。
- 对 `ls -la .` 等会触及受限父目录的惯用命令给出可靠的 workspace 范围指引，或使用不会读取父目录的等价操作；工具错误应明确指出拒绝路径。

## 实施切片

1. 建立 profile root resolver，拆分 canonical user data、OS application support、workspace roots 与 credentials；明确 Tauri AppData / AppLocalData 只承载 application support，canonical user data 单独写入 `~/.zpet/data/`，并定义 packaged / dev / agent profile 的隔离路径合同，避免用单根 Tauri override 代表所有领域数据。
2. 梳理并重构 preferences / suite library、聊天 transcript / attachments、assistant MEMORY / permissions / audit、assets、provider settings / credentials、backups、Hatch 与 install jobs 的唯一写入者和物理路径。分别定义 schema/version、原子提交、备份封装、恢复和删除语义。
3. 将 Rust/native 文件操作与空间投影迁到 resolver 输出；覆盖任务创建、审批路径、workspace 快照、结果入口、inbox、作者附件与 Skill 执行路径。核对 Tauri plugin 与 capabilities / asset scope，确保 workspace 工具不能穿越到同 profile 的其他私有区。
4. 更新聊天控制器与空间管理投影，使切宠后准确加载目标 suite 权限 / 记忆和共享或专属文件视图；维持切宠取消旧聊天任务行为。
5. 更新 `pet_hatch_start`、`authoring_attach_image`、`skill_run` 和作者 Skill，使新工程在 workspace `projects/` 创建、Hatch run 与最终可编辑工程由项目路径承接，成果打开入口使用实际路径；更新内置 Skill 同源副本及同步校验。
6. 收敛目录结构、初始化 workspace 指导和 `PROJECTS.md`。写明角色人格由 suite library 持有、项目指针用于工作上下文、各桌宠记忆 / 权限独立；定义已完成工程、归档工程和删除桌宠后的 workspace 处理。
7. 实现 profile export / restore，包含schema version、SQLite一致快照、附件与素材哈希、事务回执和恢复后完整性校验；凭据是否随导出采用独立 opt-in，并保持默认不导出。
8. 修正 macOS 命令 PATH、临时目录、父目录访问失败的模型上下文和失败分类；验证已成功发现的工具位置能跨轮稳定复用。核查 Windows workspace / PowerShell 路径和只读任务边界没有回归。
9. 更新产品、架构、制作工程规范及 Skill 指引，做跨宠连续工作、profile 重置 / 恢复、suite 导入 / 复制 / 改名 / 删除矩阵、凭据防护、各存储根隔离和 macOS / Windows WebView profile 验收。

## 非目标与边界

- 不实现旧每宠 workspace 自动合并、导入或迁移；开发验证使用新路径和测试 fixture。原始旧目录不被后台清理。
- 不让切宠后旧聊天任务后台运行、转交或自动重启；需要继续的工作由新桌宠读取工程文件与阶段记录接手。
- 不把私人记忆、人设、授权、审计、provider 设置、凭据或聊天数据库放进共享 workspace。
- 不强制 Git 初始化、不强制软链接项目、不要求媒体排除 workspace；工程内保留真实可编辑文件，方便桌宠交付和续作。
- 不把 workspace 设置当作文件系统安全沙箱；既有外部文件授权和系统命令权限仍然有效。
- 不在本任务中扩展浏览器、Office 或后台持久任务能力。

## 风险与回滚

共享 workspace 是正式的跨宠文件可见性设计。任何桌宠在自己的权限策略下都可读取工作区中的共享项目，项目内容和 workspace 指导文件不得被解释为工具权限或人格覆盖指令。专属绑定提供需要独立空间的用户隔离选项。

`~/.zpet` 同时承载 credentials、workspace、canonical user data 和 application support。实现必须通过受控路径 resolver 将它们分区，精确拒绝凭据本体、临时文件及所有 private-data 子树，并验证 workspace 例外不会通过链接、大小写别名或祖先替换绕过保护。不能把目录根保护简单删除后依赖模型自觉。

AppData / AppLocalData 自定义路径覆盖会改变所有使用 Tauri 路径 API 的插件、WebView 数据目录及 capability base directory。canonical user data 通过独立 resolver 管理，不能假定 Tauri path override 已完成领域拆分。路径变更需要完整启动、并行开发实例、安装版和平台验收。

该次重构不兼容早期开发期 store schema，也不自动合并旧的每宠 workspace。发布前的 clean profile 可按新 schema 初始化；已有工程目录、`~/.zpet/credentials.json` 和用户选定位置的资料不删除或覆盖。验收失败时通过独立 agent profile fixture 回滚，避免触碰日常 profile。正式发布后将来的 schema 升级必须使用有 journal、可恢复、保留源数据的迁移，不属于当前 legacy 兼容范围。

## 长期结论回填

实现完成后同步更新桌宠助理产品说明、助理 workspace 架构、AI persona / MEMORY 边界、桌宠创作工程规范及内置制作 Skill。若 workspace 归属、共享范围或凭据保护边界形成跨域稳定取舍，新增 ADR 并关联本任务。刷新 `docs/AGENT_NAV.md` 中对应代码入口，并运行 `npm run docs:index`、`npm test`、`npm run build`、`npm run docs:check`。

## 验收矩阵（2026-11-28）

逐条对照验收标准。测试名可在 `cargo test --lib` 与 `npm test` 中直接检索；“部分”与“待验证”如实保留，不计为完成。

| 验收条 | 证据 | 状态 |
| --- | --- | --- |
| 首次使用建立 `~/.zpet/workspace` 与简洁的 `AGENTS.md`、`PROJECTS.md`、`projects/`、`work/`；不强制 Git、不建空项目 | `layout::tests::a_new_workspace_gets_the_standard_entries_and_nothing_else`、`existing_entries_are_never_overwritten_or_resurrected`、`a_workspace_from_before_the_guide_gets_only_the_missing_entries` | 通过 |
| 默认桌宠与新建 / 导入桌宠解析到共享根；专属绑定后稳定解析，其他桌宠不受影响 | `layout::tests::a_suite_without_a_binding_file_uses_the_shared_workspace`、`bindings_are_stable_per_suite_and_private_to_the_profile`；`tests::workspace_persists_and_is_shared_until_a_pet_is_bound_to_its_own`；`spaces::tests::switching_a_pet_to_dedicated_moves_it_out_of_the_shared_list_without_moving_files` | 通过 |
| 绑定本机原子持久化，不随套组导入 / 复制 / `.zpet` 覆盖，改名不变，只影响新任务 | 绑定按 suite ID 存于 `data/assistant-private/<hash>/workspace.json`，独占临时文件 + 改名提交；`tests::set_workspace_binding_rejects_removed_suites_and_invalid_bindings`（`task-active`） | 通过 |
| canonical stores、application support、workspace、凭据各归其子树；升级 / 重装不删 user data；清缓存、重置配置、清除全部资料是不同操作 | `profile.rs` 测试与路径合同；静态棘轮 `tauri_data_roots_are_resolved_only_through_app_support`。三种操作的范围与做法已在[用户 profile 存储](../../architecture/state/user-profile-storage.done.md)定义：清缓存只碰 application support 的可重建部分；应用偏好与套组库同在一个文件，没有只重置偏好的操作；清除全部资料是删除 profile 根，卸载不删。应用内没有统一入口 | 部分：范围已定义，统一入口未做 |
| 各 store 有唯一写入者与物理分区；文件工具默认只能访问绑定 workspace | `tests::shared_workspace_is_common_while_private_data_and_other_pets_workspaces_stay_private`、`credential_roots_are_private_for_every_file_tool_and_recursive_walk`、`credentials_outside_the_profile_root_are_protected_exactly_without_hiding_their_directory`；设置文件的原子提交见 `commands::user_profile::tests::*` 与 `src/ai/ai-settings-store-loader.test.ts` | 通过 |
| 导出版本化、原子生成、完整性清单与恢复校验；SQLite 一致快照；workspace、suite library、conversation、credentials 与整份 profile 分别测试 | `profile_backup::tests::*`（10 项）与对隔离 profile 的真实命令端到端（切片 7） | 通过（仅命令行入口） |
| AppData / AppLocalData 只承载 application support；静态 capabilities / asset protocol 经路径契约测试 | 静态棘轮测试；`src/tauri-config.test.ts`（asset scope 为空，运行时按 profile 登记） | 通过 |
| `dev:pet:agent*`、多 profile、packaged release 的数据根 / application support / credentials profile 相互隔离；真实 WebView profile 启动、隔离、关闭后恢复 | `profile.rs` 隔离测试（含 `isolated_instances_get_their_own_webview_data_store`）、`ops/launch-dev-pet.test.mjs`（凭据默认使用隔离 profile 自己的文件）、`ops/profile-paths.test.mjs`；真实启动核对：一次性 profile `agent-0181` 的用户数据与 application support 落在自己的 identifier 目录，WebView 数据落在按 identifier 派生的 `WebsiteDataStore/<UUID>`，关闭再启动沿用同一存储，日常 `~/.zpet`、日常 WebKit 库与默认库未被写入。macOS 13 没有自定义数据存储 | 通过；macOS 13 上 WebView 仍共用默认库 |
| 空间入口、空间管理、文件工具、相对路径、Bash cwd、`TMPDIR`、结果打开与制作工具使用同一工作区解析；共享目录只出现一次 | `spaces::tests::lists_the_shared_workspace_once_and_dedicated_ownership_from_canonical`、`shared_snapshot_scopes_tasks_to_the_requesting_suite_or_merges_them`；切片 2b+3 的视觉核对；切片 8 的 `TMPDIR` | 通过 |
| 工作区与工程文件按当前 suite 权限执行，不继承其他桌宠的审批 | 授权按任务保存在各 suite 的状态里（`Active.grants`）；`tests::shell_task_grant_is_explicit_reused_and_renames_real_files` | 通过（沿用既有模型） |
| suite 删除不删共享 workspace；专属成果不静默删除，可从空间管理打开 | `spaces::tests::removed_suite_cannot_start_new_tasks_but_unknown_canonical_does_not_block`、`restored_canonical_confirms_preserved_spaces_without_inventing_metadata` | 通过 |
| 从聊天启动创作为本次建立 / 选择 `projects/<project-id>/`；设定、素材历史、当前图片、records、导出包写入该目录 | `tests::hatch_start_places_each_task_in_a_creative_project`、`managed_authoring_skill_builds_into_the_creative_project_in_place` | 通过 |
| Hatch 参考附件、run、可恢复候选与完整工程可从工程找到；中断 / 切宠后文件保留、标出最后阶段与继续入口；重复启动不覆盖 | 同上；`project.json` 的 `lastStage` / `nextStep` 随状态更新（`tests::project_hatch_tasks_are_found_by_status_attach_and_install`）；`projects::tests::repeated_starts_and_slugs_never_reuse_or_overwrite_a_project` | 通过 |
| Hatch 包安装走 app-owned install job，不自动激活；工程文件不混入套组或 `.zpet` | `pet_hatch_prepare_install` 从工程的 `hatch/<taskId>/` 经收件箱投递（同上测试）；安装链路未改 | 通过 |
| 用户指定外部位置时在既有授权内写入并如实回报；默认不退回 Pictures 或临时目录 | `hatch_start_places_each_task_in_a_creative_project`：工作区内位置、工作区外需已有写入授权、私有位置拒绝 | 通过 |
| 项目索引可让任意桌宠找到活跃工程、最近阶段、当前版本包与入口 | `projects::tests::a_new_project_gets_a_record_a_readme_and_an_index_row`、`the_index_row_is_replaced_in_place_or_appended_to_the_table`；导出后索引更新（工程模式测试） | 通过 |
| `aiPersona` 仍在套组；私人记忆按 suite ID 在私有子树且仅经 `memory` 接口；权限、审计、备份、记忆每宠独立 | 相关存储未改动；`memory::tests::*`、`tests::shared_workspace_is_common_while_private_data_…` | 通过 |
| 普通路径、相对路径、符号链接 / junction、hard link 与 Bash 访问凭据或其他私有子树仍被拒绝；凭据与临时文件精确保护，允许 workspace 位于同一 `~/.zpet` 树内 | `tests::credential_roots_are_private…`、`credentials_outside_the_profile_root…`、`shell_protects_fake_credentials_through_direct_case_and_symlink_paths`、`case_aliases_cannot_bypass_denial_or_private_app_data`、`rejects_traversal_links_and_replaced_workspace`、`memory::tests::symlink_and_hardlink_private_state_are_refused`、`external_paths_resolve_symlinked_ancestors_before_use` | macOS 通过 |
| macOS 与 Windows 的路径身份、链接检查、权限与终端边界均有共享根 / 专属根的原生测试 | macOS 见上；`tests_windows_files.rs` 需在 Windows 上运行。Windows CI runner 已退役、手动工作流要求代码先到远端，`magic` 在 2026-11-28 核对时不在线 | Windows 待验证（代码到远端后在 `magic` 或手动工作流上补跑） |
| 每轮上下文有真实工作区路径与操作约定；指导文件不是权限来源 | `capability_context`（切片 6、8）；`layout::tests::the_guide_states_the_boundaries_the_host_relies_on` | 通过 |
| macOS 提供筛选过的常见 CLI 路径（含 `~/.local/bin`），不传凭据、启动钩子与无关变量 | `tests::shell_environment_is_curated_and_the_workspace_parent_is_only_statable`、`environment::tests::*` | 通过 |
| 临时目录可写且与工作区约定一致；路径工具不因常见临时目录软链接反复失败 | 同上（`TMPDIR` = 工作区 `.tmp/`）；`external_paths_resolve_symlinked_ancestors_before_use` | 通过 |
| 启动失败、非零退出、超时、取消、权限变化可区分；失败后能读已落盘记录按最近成功阶段恢复 | `command-failed` / `command-timeout` / `cancelled` / `permission-changed` / `shell-sandbox-unavailable` / `shell-spawn-failed`，退出码 127 / 126 / 128+N；截断输出落盘 `command-output-*.txt`；工程记录 `lastStage` | 通过 |
| 稳定的环境发现进入工作区指导供复用；不持久化凭据或 token | 工作区 `ENVIRONMENT.md`；`environment::tests::the_document_lists_tool_locations_and_nothing_sensitive` | 通过 |
| 对 `ls -la .` 给出可靠指引或等价操作；错误明确指出拒绝路径 | 沙箱只放行工作区父目录的元数据（`ls -la .` 退出 0，`ls ..`、读 `../credentials.json` 被拒）；上下文说明；结构化工具错误带路径 | 通过 |

未覆盖的部分均为如实状态，不在本任务范围：统一的“清缓存 / 重置配置 / 清除全部资料”入口（三者的范围已在架构文档定义）、控制台里的导出 / 恢复界面、Windows 实机验证、macOS 13 上隔离实例的 WebView 分库。
