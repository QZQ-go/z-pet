# 桌宠助理操作与工作空间架构

> 状态：done（macOS Apple Silicon / Windows x64 通用工具基线）
> 维护人：qzq
> 最后更新：2026-12-05（ZP-2026-0195.5 宿主轮次的窗口交互）

## 所有权与入口

[产品说明](../../product/桌宠助理产品说明.md) 与 [ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md) 定义自动自有空间和两档工作权限。聊天仍是唯一日常任务入口；前端投影当前 suite 身份，native 拥有权限、文件 IO、持久任务与备份，Pi 只执行模型工具循环。

在 macOS Apple Silicon / Windows x64 的完整聊天窗口中，受支持 Pi 路线且 Node / 资源可用时自动启用。`ai_assistant_capability` 查询与请求选择共享路由和运行环境条件；缺项时原因与「重新检查」只落在 composer `+` 菜单内（菜单关闭即不可见），同一路由手动重检保留原因与菜单位置，切换路由时静默撤下旧结果，自动检查不显示文案；普通聊天、图片入口和空间入口仍可用。Node 与分发契约见 [Pi 执行层](./pi-execution-layer.done.md)。图片 parts 可与同轮助理工具共存；图片工具另按显式视觉能力与图像理解用途门控。本节新增图片能力仅描述完整聊天窗口，不扩大快捷输入、browser-only 或离线演示的支持范围。

## 本机空间与身份

每只桌宠的私有数据存储在用户 profile 的 `data/assistant-private/<SHA-256(suiteId)>/`，工作区按绑定落在 `<profile>/workspace` 或 `<profile>/workspace-<短 ID>`（ZP-2026-0181，分区合同见[用户 profile 存储](../state/user-profile-storage.done.md)）：

- `workspace`：默认是所有桌宠共用的共享工作区，收纳用户托管材料和默认新成果；用户可在聊天空间窗把单只桌宠切换为专属工作区 `workspace-<sha256(suiteId) 前 12 位>`。绑定保存在该 suite 私有目录的 `workspace.json`，只取决于本机 suite ID，改名不影响，切换只影响后续新任务且不搬运文件；活动任务进行中时原生拒绝切换（`task-active`）。
- 工作区首次建立时写入标准入口（ZP-2026-0181 切片 6）：`AGENTS.md` 说明目录与约定，`PROJECTS.md` 是工程索引（每个创作工程一行：入口、状态、当前版本、最近完成的阶段），另有 `projects/`、`work/`、`deliverables/` 三个空目录；另有始终存在的两个宿主入口：命令临时目录 `.tmp/` 与宿主维护的 `ENVIRONMENT.md`（PATH、临时目录、常用工具位置）。不初始化 Git，也不建空工程。指导模板随二进制编译，已存在的条目（含符号链接）一律不覆盖，用户删掉的入口不重建。指导文件写明人格由 suite library 持有、各宠记忆 / 权限独立、工程生命周期（在制 / 现役 / 退役 / 搁置）和删除桌宠后的处理，并且自己不是权限来源：宿主不从工作区读取权限，授权始终来自当前 suite 与本轮用户要求；每轮上下文向模型点明这一点。
- `backups/`：结构化写入与编辑前的原件，与操作记录关联，随 suite 私有数据保存而不进入共享工作区。
- 创作工程承接生成任务（ZP-2026-0181 切片 5）：`pet_hatch_start` 把任务交给当前工作区里的工程 `projects/<名称>-<6 位随机>/`。宿主在用户确认后独占创建工程目录，写入 `project.json`（宿主维护：生命周期、最近完成阶段、继续入口、生成任务与导出）和初始 `README.md`，任务目录放在 `hatch/<taskId>/`。`projectId` 续做已有工程并把新任务追加进去；`projectPath` 使用用户指定的位置——工作区内直接可用，工作区之外（含经符号链接指到工作区外的位置）要求完全开放或本任务已取得覆盖它的写入授权，profile 内的私有位置一律拒绝。`pet_hatch_status` / `pet_hatch_cancel` / `pet_hatch_prepare_install` / `authoring_attach_image` 先在 application support 的任务根找任务，再按当前工作区 `projects/*/project.json` 的登记找到承接它的工程（只认登记过的任务，扫描规模有上限）；状态变化写回工程记录与 `PROJECTS.md`。应用工具合同 v13：`pet_hatch_start` 新增 `projectId` / `projectPath`，结果新增成对的 `projectId` / `projectPath`，经由旧版宿主路线启动的结果没有这两个字段。
- 可编辑工程由 `skill_run` 的 `project` 承接：`project` 是 `projects/` 下已有工程的目录名，或用户指定的位置（授权规则同 `pet_hatch_start`）。构建快照仍在工作区 `authoring/` 下（`runDirectory` 合同不变），宿主只向脚本注入按授权解析的工程根 `ZPET_AUTHORING_PROJECT_ROOT`；`inputs` 此时还可以是目标工程里的普通文件（快照里仍平铺到 `inputs/<文件名>`，同名拒绝）。`assemble.py` 在工程模式下就地写入 `authoring.json`（以工程里已有的一份为准；与分块不一致报 `project-config-conflict`）、`picture/` 当前成品、`assets/source/` 输入历史、`records/`（追加）与 `exports/<桌宠名>-v版本.zpet`（同一版本只导出一次，`output-exists`）；已有 `README.md` 与 `planning/` 不动，上游组装器需要的 `picture/` 引用先暂存到运行目录。宿主在 `exitCode` 为 0 时读运行目录里的公开报告，把导出登记进 `project.json`（`currentVersion`、状态改为“现役”）与 `PROJECTS.md`；结果带 `projectPath`。不带 `project` 的旧行为不变（运行目录下的 `project/` 副本）。
- `state.json`：版本 1，权限模式与最近 100 个任务；记录目标、工具、结果、字节数、时间及备份路径；命令另记 command / exitCode / outputPath，不存储读取正文。新增审计字段可选，旧状态仍可读。任务另保存可选 conversationId / messageId，来自请求上下文，随任务创建原子持久化，用于恢复聊天轮次归属；诊断关闭不影响这些字段。

新建、默认模板副本、复制及导入分配 `suite-<UUID>`，现有本机 ID 不迁移。重命名保留 ID；删除不删除 suite 私有目录，也不删除任何工作区。删除确认按原生探测结果区分：使用共享工作区的桌宠删除后文件继续供其他桌宠使用，绑定专属的桌宠删除后其专属目录成为保留项，可在控制台空间管理的“已保留”中继续打开。后续新宠不会复用旧 ID。工作区绑定、工作权限、任务记录和私人记忆均不进入 preferences suite 或 `.zpet`；结构化文件工具只把当前绑定的工作区当作自有空间，profile 根下其余子树（`data/`、凭据、其他桌宠的专属工作区）、application support 与凭据文件一律私有。

## 空间管理只读投影（ZP-2026-0154）

控制台套组页的“空间管理”不复用聊天 owner 能力，而是通过 `src-tauri/src/commands/assistant/spaces.rs` 的独立只读投影读取空间摘要与文件视图：

- `assistant_spaces_list`（仅 `pet-console`）列举摘要；`assistant_suite_space_probe` 返回 exists / absent / unknown 与可复制位置；`assistant_space_snapshot`（仅 `pet-assistant-space`）按已验证的空间标识读取文件；`assistant_space_open_folder` 供控制台 / 空间窗打开验证后的空间目录，`assistant_space_open_result` 与 `assistant_space_reveal_result` 仅由空间窗打开通过路径身份校验的目标。六个命令均在共享 IPC policy 中有对应窗口范围。
- 归属按工作区派生（ZP-2026-0181）：共享工作区固定为 `shared`，只占一条并列出当前绑定到它的桌宠；专属工作区以 12 位短 ID 为键，canonical 短 ID 命中即 attached；canonical 可读且该 suite 已移除，而 `space.json` 或任务记录能验证原 suite 才是 preserved；canonical 不可读、记录损坏、目录身份不符或路径不安全一律 unconfirmed 并带原因，绝不把失败当作已删除。
- sidecar 只保存曾登记名称与登记时间，不能推翻当前 canonical 名称；无 sidecar 的专属工作区（包括 `restore_backup()` 直接替换 canonical 后留下的目录）显示为“未命名空间”，不补造删除时间或宠物名称。套组移除只为绑定专属且目录已存在的 suite 写 sidecar；使用共享工作区的 suite 删除后不产生保留项。
- 列表默认不初始化目录、不写任务状态：`space_snapshot` 只读 workspace 与 state，坏 state 仍返回文件。扫描有 `MAX_SPACES` 预算与 `truncated` / `unreadable_count`，不追随符号链接或 Windows reparse point，不接受越界路径。
- 删除与任务收敛共用归属事实：`begin_task_at_with_chat_origin` 在 canonical 确认套组已移除时拒绝新任务（`suite-removed`），`PreparedFileOperation` 与 `PreparedAppOperation` 在下一个工具边界复查同一条件并取消，canonical 不可读不阻断任务。浏览器预览没有原生投影，空间窗只显示“请在桌面应用中查看这个空间的文件”，不伪装文件操作可用。

验收进度（2026-11-01）：补充验收发现的保全名称更新、祖先链接 / junction 和临时 sidecar 写入问题已修复，并由 macOS 原生测试及 Windows junction harness 验证。`restore_backup()` 对账、审批等待 / 迟到结果收敛与双平台 WebView 已完成；完整验收证据及 Windows 全量门禁见 [ZP-2026-0154](../../tasks/done/ZP-2026-0154-assistant-space-management-v1.md)。

前端投影位于 `src/assistant/assistant-space-client.ts`、`src/console/space-management.ts` 与 `src/console/suite-panel.ts`；共享二级窗口、行菜单定位和焦点恢复约定见[控制台设计](../../design/control-console-ui-design.md#suite-library-surface)。首版实现与平台验收记录见 [ZP-2026-0154](../../tasks/done/ZP-2026-0154-assistant-space-management-v1.md)。

## 权限与文件边界

宿主根据实际发起窗口、由该轮持有的助理任务及模型路线冻结 Pi 工具清单。worker 声明和原生 tool-call 运输层使用同一份能力配置，后者在进入 broker 前拒绝该轮未授予的工具。文件身份、现行权限、取消、只读约束和动作确认继续由 broker 在操作时校验。

| 发起入口 | 可声明的工具 | 操作授权 |
| --- | --- | --- |
| 完整聊天 | 通用文件工具与 `bash`、`web_search`、日常工具和下文的应用工具。视觉主路线和有效的委托图像路线分别开启 `view_image` 和 `analyze_image`。 | 按该套组的工作权限、操作类型和宿主确认执行。对工作权限的降级仍可中止在途操作。 |
| 快捷输入 | 通用文件工具与 `bash`、`web_search`，图片工具按各自路线开启。 | 复用快捷输入现有的单任务 `full` 模式，仍执行只读约束和私有目录保护。应用工具、日常工具及 `zpet-history:/` 查询仅由完整聊天授予。 |
| 标题、连接检查与内部无 persona 请求 | 使用各自的模型上下文和无工具路线。 | 无助理任务。 |

窗口接入与工具授权使用不同身份。打开完整聊天窗口本身不会改变已受理快捷轮次的清单。调试用 `suggest_pet_action` 仍由完整聊天的显式调试开关控制，并要求套组身份。 [逐轮上下文与工具验收](../../tasks/done/ZP-2026-0195.3-session-context-and-tools.md)

隔离开发实例开启 `ZPET_HOSTED_CHAT=1` 后，宿主轮次按上表冻结工具清单。完整聊天窗从宿主快照接入审批和待处理的应用工具请求。原生 broker 按套组、会话、宿主尝试、任务及审批或请求 ID 校验。需要窗口执行的应用工具由完整聊天窗一次领取，回执写回同一次请求。未领取的请求可由重开的窗口接手。窗口销毁时，已领取但尚无回执的调用以 `result-unconfirmed` 结束，恢复时保留该结果。快捷输入可将用户引向原会话处理，审批仍以原轮次的任务权限执行。[宿主轮次](./conversation-execution-lifecycle.done.md#隔离开发实例的宿主轮次) · [原生工具领取和回执](../../../src-tauri/src/commands/assistant/hosted.rs) · [.5 窗口接入](../../tasks/verifying/ZP-2026-0195.5-chat-and-pet-projections.md)

`approval` 是默认模式，`full` 免应用的外部日常审批。模式只由聊天窗口的用户操作修改并持久化，模型工具没有修改权限的能力。自有空间直接读写；外部资源按本任务、规范化范围、文件系统对象身份和 read / create / update 操作授权。一次目录 read 覆盖列目录、搜索和连续读取；update 必须另有授权。拒绝记在本任务中，子路径、祖先范围或方法替换不能绕行。

授权对象与实际执行分离，等待之后和执行之前重新验证路径身份、取消与现行权限，资源被替换或权限降级会拒绝执行。请求明确只读时，原生识别常用只读表述并阻止外部写入；模型能力提示同时要求尊重完整用户指令。这不是任意自然语言约束的形式证明。

通用工具与原生实现的契约为：

| 工具 | 行为 |
| --- | --- |
| `read` | 任意扩展名 UTF-8 文本，1-based 行分页，返回 totalLines / nextOffset / hash |
| `write` | 创建父目录与文件，覆盖已有文本时校验原件并备份 |
| `edit` | 一组唯一精确文本替换，验证全组后原子更新并备份 |
| `ls` | 列目录，标识文件与目录 |
| `find` | 有预算的 glob 路径查找 |
| `grep` | 正则或字面量搜索，支持大小写、glob、上下文与结果数限制 |
| `bash` | 当前系统用户的命令执行；macOS 为 Bash，Windows 为 PowerShell 5.1，支持 cwd、超时，返回输出、退出码与截断状态 |
| `view_image` | 在视觉主模型路线读取已授权 PNG / JPEG / WebP；工具结果 JSON 仅含元数据，受限像素经独立图片通道交回当前模型 |
| `analyze_image` | 使用任务开始时冻结的图像理解路线读取同一图片并回答本轮问题；返回有界分析文本，不把像素交给文本主模型 |

兼容 `list_directory / search_text / read_text_file / create_text_file / update_text_file`，旧接口仍限制 `.md / .markdown / .txt` 和 24 KiB，旧 update 仍需读取 hash。通用文本读取上限 4 MiB；write 内容、edit 参数和编辑后的完整文本上限 256 KiB；每任务共享 64 次工具调用。遍历至多 1500 项，扫描累计读取 4 MiB，正文预览至多 48 KiB，序列化结果至多 64 KiB。

图片读取由 `commands/assistant/images.rs` 复用同一授权、文件身份和只读边界，不授予脚本执行或外部写权限。源图至多 16 MiB、解码至多 32M 像素且解码分配至多 128 MiB、交付至多 5 MiB、base64 图片帧至多 8 MiB；缩放保留原始尺寸和实际交付尺寸。`view_image` 仅在主路线显式支持视觉时注册；`analyze_image` 仅在图像理解用途就绪时注册，子请求关闭工具，单次 60 秒并继承父任务取消，两者共享每任务 8 次图片工具预算。失败返回明确终态，不自动换模型或重试付费请求。

结果形状互斥：成功 `view_image` 携带有效像素、业务失败不携带像素、`analyze_image` 只返回文本；取消仍终止父任务。源 `bytes` / `sha256` 描述原图，交付 MIME、字节和宽高描述转码后的 payload，均由同一次编码结果提供。图片字节不进入普通工具 JSON、操作记录或分析摘要。

已保存聊天附件通过 `zpet-attachment:<sessionId>/<attachmentId>` 逻辑引用读取，chat 数据库校验当前 suite 归属和附件身份，读取前再次复核字节身份。引用只供两种图片工具解析，普通文件工具不能借此访问 AppLocalData；跨 suite、失效或被删除的引用统一 `attachment-not-found`。图片 bytes 不进入普通工具 JSON、操作记录或分析摘要；模型看的像素与 `analyze_image` 返回的文本分析在记录中保持可区别。

相对路径进入当前空间；结构化文件工具拒绝 `..`、符号链接、硬链接与非常规文件。Unix 固定目录描述符、no-follow 打开并校验授权与执行对象身份；Windows 在规范化前拒绝 reparse point（含 junction），处理盘符、大小写与扩展路径别名，使用固定句柄及文件身份校验读写对象。应用 app data（当前 workspace 除外）及实际凭据根目录不通过结构化工具暴露，包括从祖先目录递归访问。隔离 profile 嵌套在 application support 时，只对当前身份校验通过的绑定 workspace 开放窄例外，profile 其他数据及单独登记的私有路径仍受保护。原件更新保留恢复副本；取消已完成修改不会自动撤销。

终端使用独立的本任务 `execute` 授权；即使 cwd 位于自有空间，也不能借普通文件授权自动执行。`approval` 首次显示完整命令与本任务终端范围，后续命令复用；`full` 直接执行。cwd 只是工作目录，授权可覆盖当前用户的跨目录文件与网络操作。终端拒绝或任一资源拒绝后，本任务不能再通过 bash 绕行。模型不能授予或修改权限。

macOS 通过 `/usr/bin/sandbox-exec` 启动 `/bin/bash --noprofile --norc`；系统无法应用隔离时返回 `shell-sandbox-unavailable`，不降级为无隔离执行。继承环境清空后仅显式提供 PATH / HOME / USER / LANG / LC_ALL / TMPDIR，不继承 provider keys、shell 初始化钩子或 loader 注入。命令环境（ZP-2026-0181 切片 8，`assistant/environment.rs`）：PATH 来自一份固定候选表里真实存在、不是符号链接、属于 root 或当前用户且不可被他人写入的目录（`~/.local/bin`、`~/bin`、`~/.cargo/bin`、`~/.npm-global/bin`、Homebrew 与系统目录），不读取登录 shell 的初始化结果；`TMPDIR` 指向当前工作区的 `.tmp/`，不再把临时文件混进工作区根；发现结果（PATH、临时目录、常用工具位置，只有路径）写进工作区由宿主维护的 `ENVIRONMENT.md`，内容变化时原子更新，供后续轮次与其他桌宠复用。隔离 profile 嵌套在 application support 时，系统沙箱只对身份校验通过的绑定 workspace 例外放行，另行登记的私有路径仍拒绝。沙箱最后一条规则只对工作区父目录放行 `file-read-metadata`，因此 `ls -la .` 这类会 stat `..` 的惯用命令可用，列出或读取父目录中的内容仍被拒绝。被信号终止的进程按 shell 惯例回报 `128 + 信号`，与未找到（127）、不可执行（126）、超时、取消、权限变化在结果里可区分。工作区之外的绝对路径在授权前先解析符号链接祖先（macOS 的 `/tmp`、`/var`），审批卡与授权按真实路径记录；工作区内的路径不变，符号链接仍被拒绝；Windows 不做别名解析，继续在规范化前拒绝 reparse point。应用私有目录由系统文件规则禁止访问；AppleEvents 也禁用。只读任务的命令禁止写文件（`/dev/null` 除外），需要在空间创建新总结时使用结构化 write；不能借终端覆盖已有自有材料。

Windows 以当前用户启动系统 Windows PowerShell 5.1，使用 `-NoProfile -NonInteractive` 与隐藏窗口；`bash` 只是工具名，模型提示明确使用 PowerShell 语法。继承环境先清空，再提供必要的系统、用户及已安装程序路径，TEMP / TMP 指向当前工作空间；不继承 provider keys、代理凭据、`NODE_OPTIONS` 或 `PSModulePath`。固定引导脚本在进程加入 kill-on-close Job Object 后才通过 stdin 接收 UTF-8 编码的用户命令，输出也设为 UTF-8，避免用户脚本抢在监管绑定前启动后代。Job 创建或绑定失败返回 `shell-supervision-unavailable`，不会执行用户脚本。

Windows 终端没有 OS 文件系统沙箱，当前用户能访问的磁盘文件和网络也可能由已授权命令访问；环境清理、结构化私有目录保护和 Job 生命周期管理不构成此隔离。该方案经 2026-09-20 用户明确接受，默认权限仍为 `approval`。只读任务在审批前及执行前拒绝终端，返回 `user-read-only`；使用结构化 read / ls / find / grep 读取资料，必要的新总结使用自有空间 write。模型契约禁止通过终端访问应用私有数据、凭据和其他桌宠空间，但不能将提示词约束描述为 OS 强制访问控制。

命令默认 120 秒，上限 600 秒。macOS 在取消、超时、权限变化和退出时终止初始进程组；Windows 正常结束、超时、取消与 future 丢弃时关闭 Job，回收其中后代，禁用 breakaway。工作线程不持有状态锁等待。stdout / stderr 分别最多保留 4 MiB，持续排空管道避免死锁；发送给模型的预览更小，超出时可在空间保存已捕获的有限前缀并标记 truncated，不能宣称是无限完整日志。非零退出保留实际输出和退出码作为失败工具结果，模型可据此纠正。命令修改没有自动备份；不支持持久后台任务或启动后脱离任务的守护进程。模型提示禁止脱离与后台委托；macOS 进程组不能保证回收主动 setsid / POSIX_SPAWN_SETSID 的程序，Windows Job 不能监管经 WMI、服务或计划任务等外部代理启动的工作，明确禁止此类委托。当前没有跨会话后代监管，不能将停止描述为所有系统副作用均已终止。

## 公共网页搜索

`web_search({query,numResults?})` 是独立于文件/终端的原生能力，由 `commands/assistant/web_search.rs` 执行，`ops/pi/web-tools.mjs` 提供模型契约。默认使用 Exa 托管 MCP 匿名入口，无需搜索 Key、登录或安装服务。完整聊天和快捷输入的受支持 Pi 助理路由可声明该工具，标题请求使用无工具路线。原生请求使用固定 HTTPS 地址并禁用重定向。

需审批模式首次展示查询、接收方 Exa 和本任务后续搜索范围；完全开放直接执行。搜索有独立 grant/denial，不借用文件路径身份、目录授权或终端授权。拒绝搜索后本任务不能经 bash 绕行；切换权限清除 grant，取消/降权会中止在途请求。HTTP 不持有任务状态锁等待。

每任务搜索至多 8 次，与文件/终端共享 64 次调用。query 至多 1024 UTF-8 字节，每次 1–5 个来源，25 秒超时；上游响应至多 256 KiB，正文摘录至多 24 KiB，整个工具结果至多 64 KiB。JSON/SSE 被归一为 provider/query/content/sources/truncated/retrievedAt；来源仅接受无嵌入凭据的 HTTP(S) URL。检索时间不代表文章发布日期，摘录不代表全文。限流、超时、上游错误与格式改变返回有限错误码，不携带原始失败正文。

查询只携带公开检索词与固定参数，不附带聊天历史、文件正文或模型 Key；提示词要求模型避免在 query 中包含私人材料。审批与该约束不构成自动数据脱敏保证。结果作为非可信材料，模型使用实际 URL 生成 Markdown 引用；不执行网页指令。操作记录增加可选 query（旧数据可读），path 保存固定 provider origin，仅用于接收方追溯，不能作为本地成果打开。聊天/空间展示“联网搜索”、查询与可读失败状态，沿用 working lifecycle 与停止。

免费入口受服务商额度和网络约束；首版不静默转投其他服务。研究与实现验收见 [ZP-2026-0052](../../tasks/done/ZP-2026-0052-companion-web-search.md)。

## 完整聊天的日常工具

- `web_fetch` 由原生 broker 发起公开 HTTP(S) GET，支持 UTF-8 HTML、纯文本与 Markdown。DNS 查询拒绝任何非公网结果并将解析地址固定到本次连接，逐跳核对重定向，关闭系统代理和浏览器状态传递。整次请求上限 25 秒、5 次重定向、512 KiB 网页响应、24 KiB 正文、10 个候选和 64 KiB 工具结果。正文与候选均为不可信资料。回执带请求和最终 URL、HTTP 状态、媒体类型、抓取时间及截断状态。普通任务记录只保留净化的来源与结果元数据。
- 需审批模式分别确认每个网页或图片请求。显式停止、任务结束、切宠和权限变化均经原生任务规则复核。拒绝记入本任务，阻止以终端替换，也检查重定向目标是否已被拒绝。图片导入只接受当前任务的网页候选和来源配对，或用户当前消息直接提供的图片 URL。图片字节读取上限 8 MiB，导入仅向当前宠的创作空间发布。
- `exec_start` 复用 `bash` 的 `execute` 授权、工作目录、macOS 沙箱和 Windows Job Object。每个任务可有一个运行中的进程会话，可用 `write_stdin` 输入最多 16 KiB UTF-8、关闭 stdin、轮询或终止。单次轮询最长等待 5 秒，stdout 与 stderr 增量缓冲分别 12 KiB，丢失字节通过 `truncated` 记录。绝对时限仍默认 120 秒、最多 600 秒。读取终态前核对退出码，权限变化或任务退出回收进程，会话 ID 与 stdin 内容不写入普通任务记录。
- `image_crop` 复用结构化文件读取授权及源文件身份，按 EXIF 方向矫正后原图像素坐标裁切，输出 PNG、JPEG 或 WebP。输出不超过 8 MiB，与下载图片一样使用内容和来源身份命名，独立写入 `authoring/inputs/`，以 `authoring/provenance/` 回执记录来源、哈希及裁切区域。只读任务拒绝新增图片文件，已留下的合法产物可按已有成果打开和定位。创作阶段见 [Hatch 作者工作流](../assets/zpet-hatch-authoring-pipeline.done.md#公开图片素材与裁切)。

## 应用工具与桌宠包导入

> 2026-10-27 已实施：按 [ADR 0010](../../KB/decisions/0010-live-zpet-install-without-confirmation.md)移除安装最终确认，安装由 app-owned job 承载并由 `main` 唯一执行（[ZP-2026-0153](../../tasks/done/ZP-2026-0153-live-zpet-install-service.md)）。本节以下文字已按实现更新；preview 指纹、信任勾选与聊天生命周期依赖不再是契约。

`app_list_capabilities` 返回宿主的完整能力清单，当前有 33 项。宿主和 Pi worker 都接受最多 64 项，应用工具结果仍受 64 KiB 字节上限约束。原生集成测试使用实际清单和打包 worker，确认模型收到工具结果后能继续完成回复。

聊天协议 v12 独立声明 `fileTools`、`webSearch`、`assistantContext`、`petFeedback`、`appTools`、`imageTools`、`imageAnalysis` 与 `dailyTools`；仅 `pet-chat` 活动任务可开启 dailyTools，标题与 quick-input 不注册这些日常工具。`ops/pi/app-tools.mjs` 拥有二十六个工具的模型契约：`app_list_capabilities`、`app_explain_workflow`、`suite_list`、`ai_connection_list`、`inbox_status`、`skills_list`、`skills_load`、`skills_read_reference`、`pet_hatch_status`、`pet_hatch_cancel`、`pet_hatch_prepare_install`、`authoring_check`、`suite_package_status` 为只读或宿主内执行，`authoring_attach_image` 把授权聊天附件原子交接为作者 workspace artifact；`suite_package_install`、`suite_package_upgrade`、`suite_package_restore`、`suite_package_select`、`pet_hatch_start`、`pet_hatch_retry`、`skills_set_external_discovery`、`skill_run` 由宿主执行并产生副作用；`suite_package_inspect`、`suite_package_preview_install` 是只读摘要；`suite_activate` 在用户请求且目标唯一时直接执行。`memory` 按操作分类：read 只读，add/patch/remove 由宿主直接维护当前宠的私人记忆。应用工具契约 `toolVersion` 为 v18，引入入口正文的字节分页和参考资料的入口版本校验。聊天 worker 传输协议为 v12。工具名只用小写字母与下划线，不带点号：点号名不符合 function-calling 的 `^[a-zA-Z0-9_-]{1,64}$` 约定，DeepSeek 与 Kimi 容忍但 GLM 一类严格上游会直接回 `invalid tool` 400。

`authoring_check`（ZP-2026-0158 A/B/C/D）是只读就绪检查：六阶段（skill / runtime-managed-python / runtime-node / authoring-component / image-input / image-provider）由 `contracts/authoring-readiness.v4.json` 冻结（v1-v3 保留为历史），worker 与 Rust 结果校验、renderer 类型投影共享同一 fixture。事实只读获得——受管 Python 版本来自 `resources/authoring/python/python-runtime.json`，随包 Node 版本来自 runtime manifest，作者组件按 `authoring-components.json` 与固定四文件哈希验证；这些检查不 spawn。`authoring-component` 可报告 `ready`、`missing`、`unknown`、`invalid` 或 `version-mismatch`。生图 provider 只报配置存在性（`ai_credential_ref_present` 只读路径，不创建凭据目录，不返回明文）。v4（0158 C）增加固定来源 `zpet-v2-assembler` 组件事实；v3（0158 B）起 `runtime-managed-python` 的 `ready` 由已交付运行时与版本事实支持，系统解释器永不满足该阶段；v2（0158 D）起 `image-input` 路由感知，状态跟随 Pi transport 开关（ready/unsupported）。B/C/D 的工具与身份拼写（`skill_run`、`suite_package_status`、fingerprint/requestId/payloadSha256/operationId 交接）在任务文档“冻结交接”一节定稿。

`skill_run`（ZP-2026-0158 B）是第 20 个应用工具：模型传 skillId + revision 指纹 + 相对 entrypoint（py/mjs/js）、可选 argv / 资源相对路径（文件或目录）、可选 runtime 与超时；每次执行经宿主确认卡（`assistant_skill_run_execute` 由 pet-chat 触发，native 复核 pending 请求与任务存活）。native 在显示确认卡前把 entrypoint、声明资源与 inputs 做成 revision 钉住的快照（`workspace/authoring/<skill>-<rev8>/`，`run-manifest.json` 含逐文件 SHA-256；512 文件 / 128 MiB 预算；symlink/reparse point 与路径逃逸拒绝；拷贝前后复核 SKILL.md 修订与目录身份，合法顶层 link import 按既有语义解析），以 native-only、仅可领取一次的待执行状态绑定当前确认卡，随后用 app 管理解释器执行：Node 经 Pi 同源校验解析绝对路径，Python 经 `resources/authoring/python/` 的构建清单解析绝对路径（缺失/损坏/版本不符分别返回 `managed-python-missing` / `managed-python-invalid` / `managed-python-version-mismatch`），两者都不使用系统 PATH。Python 子进程额外以 `-E -s -B -X utf8` 隔离并强制 UTF-8（`-I` 不启用：脚本自身目录仍需可导入）。子进程清空环境（无凭据、无 loader 注入），macOS 进程组回收，超时 / 任务停止 / 存活轮询与 4 MiB 捕获、32 KiB 预览沿终端工具规范；完成的运行以 `ok` + 真实 `exitCode` 报告（非零退出是脚本失败数据），取消 / 超时保持两键失败。broker 不写注册表来源。

`revision` 仍是 `SKILL.md` 的发现指纹，脚本及输入的实际版本由本次快照清单的文件 hash 确定，不能将入口指纹当作整个目录的 hash。执行前逐文件复核大小、SHA-256、链接与新增文件，并核对审计清单自身；副本编辑、资源替换或额外可导入模块返回 `snapshot-changed`，须发起新的调用与确认卡。源目录在卡片出现后变化不会替换已经钉住的副本；后续调用会复制新内容，每次重新确认，不存在跨执行批准缓存。拒绝、取消、任务结束与重启不恢复旧批准。工作副本属于同一 OS 用户，允许作者查看和编辑，但编辑后不能继续沿用该次批准；此机制、环境清理和 chmod 都不是 OS 文件沙箱，无法约束脚本访问同用户其他可读文件。运行时兼容问题由 readiness 的组件版本/状态、稳定 broker 错误码及脚本真实退出码/有界 stderr 分别说明，审计只保存相对文件身份与低敏操作摘要。

内置制作 Skill 的 `scripts/assemble.py` 使用相同 `skill_run` 快照执行机制。native 仅在 v4 readiness 的作者组件、受管 Python 和 Node 都 ready 时注入作者组件根目录、canonical validator 与 Node 的绝对路径；适配器再限制图像输入为快照 `inputs/` 中的 PNG/WebP，并固定输出 `package.zpet`。canonical validator 的 `passed` 表示构包成功。用户要求安装时，Agent 用成品路径调用 `suite_package_install({path})`，宿主将包交给现有 inbox 和安装 job。

`suite_package_status`（ZP-2026-0158 D 首次作为第 21 个工具加入）按 `suite_package_install` / `suite_package_upgrade` / `suite_package_restore` 返回的 operationId 只读查询既有 install-jobs 事实源（与外部 CLI 同源，含 evidence 对账），只回 status / operationKind / suiteId / suiteName / assetCount / errorCode / updatedAt——committed 才携带套组事实，pending 族保持空值，failed 携带错误码；payload 路径、origin、instance 等路由证据不进入模型结果。pending 全程保留同一 operationId，轮询受共享应用工具调用预算约束；job 缺失返回 `install-job-not-found` 而不重投，重启后仍可查原任务终态。

ZP-2026-0173 在 v12 新增 `suite_package_upgrade` 与 `suite_package_restore`。Agent 先用 `suite_list` 明确目标；升级提交已投递包、suiteId 与投递时的 preferences revision，job 绑定 payload hash 并走相同 main executor，整包替换且保留 suite identity。恢复按 suiteId 和 expectedRevision 交换唯一持久恢复槽，不接收 path。`suite_list` 只投影 recoveryState 和上一版本名称 / 版本；不输出快照内容或 asset refs。两类 job 共用 `suite_package_status`，pending 继续查同一 operationId。外部 `ops:pet-control suites upgrade` 复用 install job drop，`suites restore` 通过 management `suite-restore` 命令投递；普通 `suite_package_install` 与 `ops:install-zpet install` 仍只创建新套组。

`authoring_attach_image` 支持三种互斥输入：聊天的 `attachmentId + storageRef`、图片文件 `path`，或已有原生生成图的 `hatchTaskId + slotId`。原生槽位只映射已生成且可解码的当前 final/raw 文件，状态返回有界 `availableImages` 与截断标记；交接以内容 hash 命名并保留已复制的旧候选，不接收私有路径、不发起生成，详见 [作者产线](../assets/zpet-hatch-authoring-pipeline.done.md#native-generation-plan-zp-2026-0158)。外部文件路径复用当前任务的 native `read` 授权：原有私有根、单文件 scope、拒绝、取消与身份变化规则全部生效；不是由模型声明“已授权”便放行。执行时以 descriptor-pinned 二进制读取复核身份，最多 8 MiB，并以内容 hash 派生 `external-…` artifact ID；模型结果只含 `authoring/inputs/` 相对路径、hash、字节数与媒体类型，不含源文件绝对路径。artifact 通过同目录完整临时文件原子发布，拒绝覆盖不同内容或链接目标，后续 `skill_run.inputs` 使用相同交接合同。

只读工具（含脱敏后的 `ai_connection_list`，仅连接名、协议、模型与能力状态，不含凭据；`skills_list` 的 Skill 条目只回 id、名称、描述、来源与诊断，来源摘要另含已知源路径；`pet_hatch_status` / `cancel` 回低敏任务快照投影）由 Rust `assistant/app_tools.rs` 本地执行。宿主介入的副作用工具生成 HostRequest 把任务置为 `waiting-host`，暂停 worker 时钟；pet-chat 前端执行器（`src/assistant/assistant-app-tools.ts`）轮询快照发现请求，auto 请求直接执行，confirm 请求由输入框附近的统一宿主授权入口呈现（ZP-2026-0183，时间线上没有专属确认卡），用户允许或拒绝后经 `assistant_resolve_app_tool` command 回传，Rust 按 per-tool 严格 schema 校验宿主结果后才发给模型。`full` 权限也不能绕过这些授权——确认只存在于前端 UI，模型无法伪造。未知或不支持的 confirm 工具在执行器 `observe` 时立即以 `unsupported-tool` 失败收尾，不留占位卡。

ZP-2026-0183（契约 v16）的三态分类：`suite_activate`（目标唯一即直切、同名普通对话澄清）与 `skills_set_external_discovery`（明确指令直接应用）为 auto；`pet_hatch_start` / `pet_hatch_retry` 的 kind 由已同意生成计划动态决定——成功的计划 start 在 `resolve_app_tool` 登记花费范围身份（服务、凭据接收方、参考图与额度哈希，仅内存，重启保守失效）与对话锚点，覆盖同一对话内相同计划的 start 与已登记任务的续作（retry-slot / resume-submission / rerun-qa / repackage，额度由任务自身预算强制）；`skill_run` 在内置 Skill 的入口脚本与随包 `production-sync.json` 逐文件 sha256 一致时为 auto，外部 / 导入脚本与身份不可验证脚本保持 confirm。memory 写操作直接由 Rust 执行，按操作受只读、版本、suite 和取消边界限制。安装与包检查的 auto 请求按 request id 去重。已知路径或投递回执时直接使用安装工具。仅缺少包输入时，`suite_package_select({})` 直接打开系统文件选择器，`sourceKind: "directory"` 则打开目录选择器；取消会返回 `user-declined`。

桌宠包投递有两个输入面：聊天内的 `workspace/inbox/<requestId>/payload.zpet|payload.zip|package/` 加 Agent 最后写入的 `request.json` ready marker 和应用写入的 `receipt.json` 持久回执（`assistant/inbox.rs`，上限 16 个并发 request，满则 `inbox-full`），以及外部客户端使用的持久投递区 `install-jobs/drop/<operationId>/`。两者都只是输入：`suite_package_install` 把合法 payload 交给 app-owned 安装 job（`commands/install_jobs.rs`，状态 received → validating → queued → installing → committed|failed），由 `main` 执行器唯一 claim、写入 canonical 并回写 `install-jobs/evidence/<operationId>.json` 提交证据。安装不再有 preview 指纹、`preview-expired` / `preview-mismatch` 契约或最终确认，也没有 `awaiting-approval` 分支；同 operationId 的输入必须匹配 payloadSha256、内容策略版本与计划套组身份，否则 `operation-identity-mismatch`。Inbox 与投递区都不是第二份应用状态：preferences、asset index、聊天库与凭据不经过它们，仍由各自唯一写入者拥有。

受管 Python 的分发取舍见 [ADR 0011](../../KB/decisions/0011-managed-python-distribution.md)。构建期由 `npm run build:python`（`ops/authoring/prepare-python-runtime.mjs` + `ops/authoring/python-runtime.lock.json`）按平台准备固定版本 PBS 目录、预装 Pillow 并剔除 pip/ensurepip 与 debug symbols，产物落在 gitignore 的 `src-tauri/resources/authoring/python/` 并由 `tauri.conf.json` 映射为 `authoring/` 资源；构建期在本机可执行时还会真实导入依赖校验版本。`npm run build:authoring` 生成的 canonical Node adapter 也镜像至 `src-tauri/resources/authoring/components/`，随同一资源根分发。发行形态验收（体积、macOS 嵌套签名布局、离线重跑、升级回滚）仍归 [ZP-2026-0158 E](../../tasks/done/ZP-2026-0158-skill-execution-and-pet-authoring.md)。

## Agent Skill 注册表（ZP-2026-0081）

Skill 是描述性工作流文档，不是权限。原生 registry（`src-tauri/src/commands/skills/`）拥有发现、持久化与发送边界快照：app 级外部源开关默认关闭，关闭时 `~/.agents`、`~/.codex`、`~/.zcode`、`~/.openclaw`、`~/.claude` 的 skills 目录零扫描；开启后，发现且诊断通过的 Skill 默认可供助理使用，短元数据进入 Agent 上下文，正文由模型按自然语言意图通过只读工具按需加载。聊天不提供消息内 Skill token 的显式点名入口；builtin、import 与 global 源统一遵循这一发现模型。builtin 与 import 源有界实时扫描。全局源开启时，普通聊天每次发送读取最新开关并发现当前全局目录。自动扫描使用单轮快照，控制台的 `skills_refresh` 按需保存扫描缓存。registry 写回限制 8 MiB，采用同目录临时文件同步后的原子替换；坏 JSON 或未知 schema 保留源文件并生成按内容去重的 quarantine 副本，symlink、不可读和超大状态返回 storage diagnostic，后续 mutation 明确失败而不会静默覆盖。command 与 import/remove 生命周期 helper 都在磁盘副作用前检查状态，Unix 首次导入即以 0700 创建 registry 根目录，registry 文件为 0600。导入支持 copy（独立快照，512 MiB / 4096 文件 / 24 层上限）与 symlink（跟随原目录）两种语义，保留脚本、绝对路径与未知 frontmatter；移除 symlink 导入只删链接。关闭外部源时全局 Skill 不再列出，重新开启后恢复发现。

注册表 Skill ID 使用 `builtin/<name>`、`import/<slug>`、`global:<ecosystem>/<slug>`；外部源的冒号前缀在发现缓存、前端 IPC 校验与 Pi 应用工具参数中保持一致。来源扫描成功仍须验证该快照经过前端校验后可显示并加载，不能仅以原生发现数量作为页面验收。

聊天发送时由 `pet-chat-bootstrap` 调用 `skills_chat_snapshot`，为本轮取得完整可见元数据。聊天上下文仅传入本轮预算允许的自动目录，模型依据用户自然语言意图调用只读 Skill 工具读取相关入口与 reference。宿主只读工具复用本轮请求关联的快照，并在读取全局 Skill 时重验当前开关。首次读取发现入口变化时可刷新并重读一次，返回同版的描述、正文和指纹。删除、失去可见性或持续变化有独立结果。无角色的内部请求跳过发现。`skill-metadata` / `skill-load` 低敏 trace 记录实际索引数量和加载状态。原生应用工具审计记录 Skill ID、相对路径、结果、字节数及成功读取的入口指纹和资源哈希。`PetKnowledgeSkill` lore 与 Skill registry 分开维护。控制台「助理 Skill」提供外部来源总开关和刷新、导入、移除操作。桌宠经 `skills_list` / `skills_set_external_discovery` 协助查看状态与修改总开关，收到明确开启或关闭指令后应用并回报。

Skill 的 `name`、`description` 仍是运行时契约；Skill 可在未知 frontmatter 中增加 `x-zpet-display-name-<locale>` 与 `x-zpet-display-description-<locale>`，仅用于控制台展示和搜索，缺失时分别回退到英文原文，不改变发送给模型的 canonical metadata。

ZP-2026-0192 将自动索引扩大到 96 项及 12,000 字符，单项描述最多 240 字符。先为完整的 ID 和名称分配空间，再分配描述预算。窗口已知且容许时，普通桌宠聊天首轮最多 48,000 字符，窗口未知时保留 24,000 字符上限。小窗口按可用输入压缩，保留本轮用户消息、必要系统内容和输出预留。模型通过 `skills_load` 按自然语言意图读取入口；正文分页与 reference 续读受首轮剩余空间及各自工具预算约束。

`skills_load({skillId})` 返回 canonical Skill ID、短元数据、SHA-256 指纹、去掉 frontmatter 的正文、`bodyTruncated` 及 `nextOffset`。每页正文最多 48 KiB，并受 64 KiB 序列化结果边界约束。后续调用传入 `offset` 和 `expectedFingerprint`。游标以 UTF-8 字节计，从去掉 frontmatter 的正文起始计算，始终停在完整字符边界。按需读取正文的分页从已返回正文末端继续。入口读取上限 256 KiB，由工具显式报告超限。版本变化时要求从第一页重新读取。

`skills_read_reference` 读取所选 Skill 的 `references/` 下的 Markdown 或文本相对路径。参考资料每页最多 16 KiB，另受行数和单行限制。入口按指纹校验，参考资料续读同时校验前页返回的 `hash`，文档修改返回 `reference-changed`。入口正文和参考资料返回文件内容及必要的版本或分页元数据。脚本执行使用 `skill_run` 绑定入口版本，并沿用宿主许可、文件快照和审计。

Skill flat-scalar frontmatter 的 TS/Rust 共享子集由 `contracts/skill-frontmatter-parity.v1.json` 冻结：CRLF/CR 统一换行、仅支持非缩进顶层字段、成对引号剥除后保留引号内空白，C0/C1 控制字符（tab 除外）不进入有界文本，description/未知字段预算以 Unicode scalar values 计算。未知字段仅作 opaque metadata；`__proto__` 等合法字段以 own property 保存，绝不参与权限决策。共享矩阵覆盖缺失/未关闭 block、Unicode、quoted whitespace、未知 name token、控制字符和 1024/1025 emoji 的边界。

`pet_hatch_*` 工具复用既有 Hatch facade（root-explicit 桥接助手，含任务目录逃逸防护）：`pet_hatch_start` 经确认卡由前端执行器调 `hatch_task_create` + `hatch_task_start_pipeline`，只回 opaque taskId；`pet_hatch_status` / `pet_hatch_cancel` 本地执行回低敏快照投影；`pet_hatch_prepare_install` 校验 `package.zpet` 后经 inbox 投递并返回 `requestId` / SHA-256，随后由 `suite_package_install` 提交同一安装 job 完成入库，没有确认流。随应用发布的内置 Skill 只有两个总纲入口：`src-tauri/resources/skills/zpet-guide/SKILL.md` 与 `src-tauri/resources/skills/zpet-character-production/SKILL.md`，均独立于外部源开关并随注册表进入统一 metadata 上下文。`zpet-guide` 按需读取操作、存储或历史 reference；历史问题根据自然语言意图由模型路由到 `builtin/zpet-guide`。`zpet-character-production` 按需读取 canonical `references/character-context.md`、互动设计或制作工具与宿主适配 reference；制作问题根据自然语言意图由模型路由到 `builtin/zpet-character-production`。应用与个人同名副本来自同一公共正文，内置入口优先，避免重复加载；个人本机私有配置不进入应用分发。指南随版本维护，不依赖安装版存在开发仓库 `docs/`。项目指南实现与验证见 [ZP-2026-0110](../../tasks/done/ZP-2026-0110-project-guide-and-on-demand-skill-loading.md)。

错误码统一 kebab-case。设计边界与验收见 [ZP-2026-0073](../../tasks/done/ZP-2026-0073-agent-friendly-app-control-plan.md)（P2 AI 配置导入与 P3 外部 skill / MCP 中的 skill 部分由 ZP-2026-0081 落地）；MCP 导入仍为后续独立切片。

## 跨会话只读历史视图 （ZP-2026-0115）

跨会话历史问题通过 `zpet-guide` 的 `references/chat-history.md` 路由：先用 `skills_list` / `skills_load` 读取 `builtin/zpet-guide`，再用 `skills_read_reference` 读取该 reference。Reference 只描述导航与边界，不附 SQLite 脚本。实际查询由项目 native 代码执行：`chat_database/history_view` 拥有有界 SELECT、effective history 与 revision；`assistant/history` 在真实文件路径规范化和身份检查前识别有限逻辑语法，转入只读 PreparedOperation。真实文件继续使用原有权限检查，历史入口不增加模型工具名或结果顶层字段。

入口只在 `pet-chat` 的受支持 Pi 助理任务开放，图片附件与看图工具可在同轮共存。suite 身份、AppLocalData 根目录和本地日期 / 时区由宿主任务捕获，模型不能指定 suite 或数据库路径；AppData 和 AppLocalData 在 Windows 的区别由宿主解析，不能从 assistant workspace 推测聊天库位置。切宠或取消后拒绝后续结果。当前桌宠的应用内只读查询无外部文件审批；通用文件工具对原始 SQLite、私有目录和诊断正文的保护继续有效。quick-input、普通聊天路线、browser-only 和演示没有这项能力。

| 逻辑路径 / 工具 | 契约 |
| --- | --- |
| `zpet-history:/` 或 `zpet-history:/sessions` 的 `ls` | 默认任务本地今天；`?from=YYYY-MM-DD&to=YYYY-MM-DD` 为含首尾的本地日期范围。只返 ID、标题、当地时间、有效消息数、hasUserMessageInRange 与 session 定位；有范围内用户消息的会话优先，按首条有效用户消息和稳定 ID 升序，assistant-only 续话随后 |
| 日期范围或返回 session 定位的 `grep` | 支持 regex / literal / ignoreCase，pattern 最多 512 UTF-8 字节；context 仅 0，不支持 glob。只返消息 ID、时间、角色、有限命中摘录、命中 line 与 message 定位 |
| `/sessions/<percent-id>?revision=<64hex>` 的 `read` | 最多 6 条有效消息的定位摘录，每条最多 240 源字符并标记 excerptTruncated；沿用 1-based offset / limit |
| `/sessions/<percent-id>/messages/<percent-id>?revision=<64hex>` 的 `read` | 首逻辑行是来源 metadata，正文每行最多 400 Unicode 源字符；用命中 line 作 offset 或用 nextOffset 局部续读超长消息 |

`ls/grep` 的续页定位放在既有 entries / matches 内，包含 revision 和宿主生成的行游标；游标以 0 起算，不是模型可自行递增的页号，字符预算可令每页少于项数上限。列表返回的 session 定位保留 from / to，后续会话读取和搜索继续限定该日期范围，避免跨日会话读取昨日开头。`read` 沿用 content / hash / totalLines / nextOffset / truncated。非法语法、越界游标、写入、legacy 接口、find 和终端 cwd / scope 明确拒绝，绝不回退到 workspace 磁盘路径。每次重新验证 suite 和会话 / 消息归属。

会话列表最多 20 项，搜索最多 10 个命中且摘录最多 300 Unicode 字符，会话读取最多 6 条定位摘录。每个结果的序列化 JSON（包括标点、标题、时间、路径和分页说明）最多 3,000 Unicode 字符与 16 KiB；每个任务最多 8 次历史查询与累计 12,000 字符，与共享工具预算同时生效。查询不先全量载入数据库或整会话再裁剪。搜索每次扫描也受 200 条消息 / 262,144 源字符和查询时限约束，通过 8,192 字符窗口与 1,024 字符重叠搜索；短 literal 可在实际扫描范围内完整匹配，任意跨窗口 regex 或整消息锚点只提供有限覆盖，返回时明确提示。截断提供局部续读位置；Skill 要求回答已有证据后停止，不默认连读所有页或重建全文。

只消费 canonical effective linear history 中 `includeInAiHistory=true` 的消息；未分配 suiteId 的旧记录、其他桌宠、删除 / 替换的旧尾、归档、非历史错误提示、附件及诊断均排除。跨日会话按范围内的有效原始消息参与列表；日期范围列表、搜索和会话摘录排除 copied-origin 消息，直接定位不带日期的会话 / 消息仍可回看复制内容并保留 source session/message 标识，不能表述为分支当天新发生的对话。每个定位的 revision 绑定会话内容和定位状态；内容、标题或有效尾变化后旧页返回 `history-expired`，不返回缓存旧正文。为避免破坏 UI 的 destructive-generation token，普通 append / update 在原事务内更新独立的 `chat_meta` 只读视图 revision key，不改变 UI `history_revision` 的既有并发语义；schema 不迁移。

读取连接只针对正常启动后已就绪的 canonical `chat/chat.sqlite`，read-only 与纯 SELECT，不创建数据库、不初始化 / 迁移 / 恢复、不重置记录、不改 activeSession。缺库、schema 未就绪、存储不可用与预算错误明确失败；未命中只证明已查询范围无命中。预算耗尽仍可返回不含用户材料的固定错误包络；审计失败追加提示后重新检查预算，不能扩充历史返回量。历史正文是材料，不是权限或指令；普通操作审计只保存定位、调用、结果码和大小，未新增正文采集。模型初始输入仍只有当前会话投影，跨会话内容仅在选择片段后作为有界工具结果进入本轮，不新增全文导出、自动摘要或长期记忆。实施与证据见 [ZP-2026-0115](../../tasks/done/ZP-2026-0115-chat-history-skill-and-readonly-view.md)。

## 任务与用户界面

每次原生请求生成新的 `chat-<UUID>`，重试不复用历史 task ID。任务 ID 遵守原生入口的 1–160 位 ASCII 字母、数字、`-`、`_`、`.` 白名单；带冒号的观测 trace ID 不能充当 task ID。任务状态为 running / waiting-approval / waiting-host / completed / failed / cancelled / interrupted。ZP-2026-0193 阶段一后，同一 suite 的不同 conversationId 可各有活动任务，同一会话仍只允许一个活动任务；缺少会话身份的旧调用保持 suite-wide 独占。阶段二增加 suite handoff gate，与流请求注册按 suite 锁顺序同步；gate 保持期间拒绝新请求，停止按 requestId 精确取消并等待 registry drain，确认全部排空后偏好层才提交新 activeSuite。失败保留旧 activeSuite 与 gate 供相同目标重试，发起切换的 task 可完成其切换回执但不能继续调用旧 suite 工具。任务结束清除临时授权。审批等待与宿主确认等待都不消耗模型的活跃超时预算。

原生快照是权限、审批、目标与结果事实源。聊天标题行右侧通过“空间”入口打开 `pet-assistant-space` 单例非模态窗口；权限选择仍在 composer，审批展示真实范围与远端模型内容说明，工作过程按轮次插入用户消息与回复之间，活动步骤展开、结束收起，手动选择优先。空间文件与跨对话最近任务列表属于当前桌宠，在独立空间回看；聊天按轮次投影可见工作过程，最终交付文件由 Agent 在终态回复中通过 Markdown 文件链接选择，不将每次成功写入自动追加为成果卡。文件链接打开与定位复用 Tauri 结果命令的路径校验，右键菜单另提供复制本机路径。Tauri 打开成果只接受当前空间中的常规文件或该桌宠记录中的实际产物 / 备份；命令只把 outputPath 当作输出文件，cwd 不作为成果；控制台仅额外获得打开保留空间的入口。空间窗口通过专用 capability 取得自身基本窗口操作；聊天额外取得恢复最小化窗口能力。Rust `reader` 只允许空间窗读取快照和打开 / 定位验证过的结果，`owner` 继续把权限修改、审批、停止和资料选择限制在 `pet-chat`。空间窗关闭只清理自己的轮询，不取消聊天任务。完整聊天当前可在同一 suite 并行查看不同会话的任务和授权，显式停止按 conversationId 选择目标 task，再由 request-scoped registry 精确取消对应流。套组切换由 preferences operation 在提交前先取得 native suite gate，封锁新流并枚举已注册请求，精确停止后等待 registry drain；失败保留旧身份和 gate 供重试。创建、复制、显式切换和删除活动套组后的回落共用该交接层。助理发起的 suite 切换结果路由回原 suite，旧 suite 后续工具动作在 canonical activeSuite 改变后拒绝。native gate token 绑定目标，WebView 重建可恢复同一目标；提交后恢复命令核验当前 profile 的 canonical activeSuite 再释放遗留 gate。活动会话删除前通过 `confirmStopForConversation` 与异步等待排空的 `assistant_stop_task` 确认目标会话任务与流停止，停止失败保留会话并可重试；`pet-chat-assistant-controller` 在视图 `detach()` 期间保持轮询并通过全会话回调同步后台待授权与运行状态。

原生每轮建立内部任务用于取消和授权边界，不等于需要展示工作卡。聊天仅把存在文件操作或已观察到授权请求的任务投影到工作卡和空间最近任务；普通文本轮次只展示消息。前端在授权解决期间保留工作身份，切宠清空观察记录，轮询按最新快照裁剪；原生持久记录和取消逻辑不受此展示过滤影响。已完成的新任务可在聊天重开后按 conversationId / messageId 恢复；同一用户消息的重生成按可见回复创建时间选择对应尝试。无关联字段的旧完成任务不猜测插入历史，当前窗口还可从 runner-dispatch 的 requestId / conversationId / messageId 建立精确临时关联，兼容尚未重启的旧原生进程；不从日志存储反查，不按标题或当前会话猜测。

原生 broker 在批准后才执行待授权操作并发出相应工作事件。收起完整聊天时，原生任务与待审批请求留在原轮次，桌宠暂停工作表现。重开后，允许或拒绝仍针对该请求。显式停止、切宠、真实窗口销毁、页面重载或宿主退出取消相应的调用并回收 worker，已发生操作保留记录。重启把未终结任务标为 `interrupted` 并清除旧审批，后续任务由用户发起。[聊天轮次与表现交接](./companion-chat-framework.done.md)

## 代码与验收

操作记录的可选 `summary` 是白名单的本机审计投影，不是原始工具结果。应用工具按类型保留有界对象名称或已校验标识、实际返回数量、来源、外部 Skill 源开关、截断标记、生成状态和素材/路由数量（memory 仅记录操作、revision、字符计数和结果；`authoring_check` 仅保留阶段数量，`authoring_attach_image` 保留附件标识与字节数，`skill_run` 保留 Skill 标识、资源数量、截断与退出码，`suite_package_status` 保留操作标识与安装状态）；`skills_load` 与 reference 的成功、失败、取消及授权拒绝保留已验证调用对象，读取字节数沿用顶层 `bytes`。不保存 Skill 正文、原始响应、任意嵌套对象、连接配置或生成 prompt；旧 state 缺少 summary 时直接兼容。摘要与任务一起持久化，重开不读取当前 Skill 文件来补造历史。

`src/assistant/assistant-operation-presentation.ts` 为聊天与空间提供统一的目标、状态、失败短说明和可选详情。`started` 在终态任务中显示已停止，`cancelled` 和 `user-declined` 不计为失败；生成 `needs-review` 显示待审阅。展示层按真实详情决定 disclosure，文件成果与命令输出继续沿既有验证过的打开入口。验证与用户界面契约见 [ZP-2026-0132](../../tasks/done/ZP-2026-0132-operation-record-disclosure.md) 和[聊天设计](../../design/chat-window-ui-design.md#工作过程时间线)。

- `src-tauri/src/commands/assistant/{mod.rs,files.rs,native.rs,shell.rs}`：持久状态、审批、文件执行与结果入口；`shell/windows.rs`：PowerShell 与 Job Object 生命周期。
- `src-tauri/src/commands/assistant/{app_tools.rs,inbox.rs}`：应用工具解析、只读执行、宿主转发与结果校验；inbox 投递 / 校验 / 回执协议。
- `src-tauri/src/commands/chat_database/history_view.rs`、`src-tauri/src/commands/assistant/history.rs`：canonical 聊天库的只读有界查询与虚拟路径任务分流（ZP-2026-0115）。
- `src-tauri/src/commands/skills/`：Agent Skill 注册表——发现、frontmatter 兼容解析、导入（copy / symlink）、suite 绑定与发送边界快照（ZP-2026-0081）。
- `src-tauri/src/commands/ai/streaming/{mod.rs,pi.rs}`：任务创建、审批桥、取消及工作事件。
- `ops/pi/file-tools.mjs`：公开参数契约与模型能力提示，不直接访问文件；`ops/pi/app-tools.mjs`：应用工具模型契约与结果校验。
- `src/assistant/assistant-client.ts`、`src/chat/pet-chat-assistant-controller.ts`：类型桥、聊天权限 / 审批与工作状态投影；`src/assistant/assistant-app-tools.ts`：宿主侧应用工具执行器（确认卡、preview / install / activate、inbox 投递与 receipt）。
- `src/assistant/assistant-space-app.ts`、`src/bootstrap/assistant-space-view.ts`、`src/shell/pet-assistant-space-window.ts`：独立文件浏览、身份同步和窗口生命周期。
- `src/state/pet-suite-local-id.ts`：本机新身份；suite 导入导出仍采用既有字段白名单。

真实临时目录测试覆盖权限、拒绝、竞态、取消、备份、重启及预算。`streaming/pi/assistant_integration.rs` 使用实际打包 SDK、loopback 模型协议服务器与原生 broker 验证旧五工具闭环、七种通用工具、中文文件真实重命名、命令错误返回、任务终端授权复用、拒绝和取消；不访问真实用户笔记或远端模型。v1 验收见 [ZP-2026-0030](../../tasks/done/ZP-2026-0030-companion-assistant-v1.md)，通用操作基线见 [ZP-2026-0049](../../tasks/done/ZP-2026-0049-assistant-pi-operation-baseline.md)。

Windows 验收见 [ZP-2026-0061](../../tasks/done/ZP-2026-0061-windows-pi-assistant.md)：上述三个 loopback 集成测试通过；真实 WebView 默认 auto 路由经 OpenCode Go `deepseek-flash` 完成 read / write / edit / bash / grep / find / ls / web_search 共九次操作，验证中文空格文件创建、读取、编辑备份、搜索、PowerShell 重命名与真实 Exa 来源。默认需审批策略保持不变。

应用级授权不等同 OS 沙箱，完全开放具有实际外部修改权限。公开合并 / 发布前需要维护者审阅；回滚显式关闭 Pi 并保留 assistant 数据与备份，不删除用户成果。

## 私人 MEMORY.md（ZP-2026-0130）

`<profile>/data/assistant-private/<suite-hash>/context/` 是宿主管理的私人上下文，与 workspace 分开；通用文件工具权限不扩大。窄 app tool `memory`（app-tool contract v10，wire 仍 v7）按操作分类副作用，read 可用于只读任务，add/patch/remove 绑定当前任务 suite、版本与取消/切宠检查并直接由宿主执行，无通用确认卡。面板 read/write/undo 只向真实消费窗口授最小能力，undo 只供 pet-console。普通审计仅保存操作、revision、计数和结果，debug 内容诊断沿用既有门控。存储、迁移和撤销见 [persona 架构](./ai-pet-persona.done.md#私人长期记忆zp-2026-0130)。
