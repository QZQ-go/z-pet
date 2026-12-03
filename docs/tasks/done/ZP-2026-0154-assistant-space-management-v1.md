ID: ZP-2026-0154
Kind: feature
Priority: P1
Title: 桌宠空间管理首版与删除后资料找回
Owner: qzq
Created: 2026-10-31
Updated: 2026-11-01
Scope: console-suite, assistant-space, native-storage, preferences-lifecycle
Source: 用户确认空间管理放在套组页与管理套组同级，并要求形成第一版实施计划
Depends-On: -
Related: docs/draft/assistant-space-lifecycle-management.md, docs/product/桌宠助理产品说明.md, docs/architecture/ai/companion-assistant-workspace.done.md

# 桌宠空间管理首版与删除后资料找回

## 当前交接摘要

2026-11-01（实现、双平台产品验收及全量门禁均已完成）：修复了重复删除时 sidecar 名称不刷新、`assistant` 祖先目录 symlink / junction 越界、固定临时文件名被链接抢占，以及 Windows 扩展路径前缀导致中文文件无法打开 / 定位的问题；补上空间管理六个 IPC 命令的 central policy 登记。新增名称更新、祖先 symlink、sidecar symlink / junction、临时 symlink / hard link、调用窗口范围、`restore_backup()` 对账和活动任务删除竞态回归。Windows 验收主机启用开发者模式后，普通 Node 进程创建 symlink 成功；全量 `npm test`、`cargo test --lib`、构建和文档检查均通过。Mac 与 Windows 隔离产品验收也已完成。

收尾结果：文档索引与健康检查通过。Windows QA profile 中的 marker 与 junction sentinel 仍留在隔离 identifier 下，日常 profile 未触碰；该本地验收数据不影响产品验收结论。

### 历史记录（2026-11-01）

2026-11-01（首版实现完成，待实机平台验收）：代码已交付“可发现、可查看、删除后可找回”的完整链路。原生新增 `src-tauri/src/commands/assistant/spaces.rs` 只读投影（列举 / 套组探测 / 快照 / 打开文件夹 / 打开与定位结果）；归属由完整 canonical、`SHA-256(suiteId)` 目录键、`space.json` 和已验证任务记录共同派生，canonical 不可读一律“归属待确认”并给原因；扫描有预算、截断和不可读计数，拒绝符号链接 / reparse point / 越界路径。控制台套组页头新增同级“空间管理”，卡片菜单可“查看空间”；管理面复用共享二级窗口和行列表（关联 / 已保留 / 归属待确认），行菜单提供系统文件夹打开与复制位置；删除确认按探测结果分有空间 / 无空间 / 未知三支，只对已确认存在承诺保留；删除后 toast 报告真实结果并可打开保留空间。空间窗支持按空间标识只读快照、未知归属横幅、坏任务记录提示和旧回包丢弃；浏览器预览明确提示需在桌面应用查看文件，不再无限加载。canonical 确认移除后，新任务被 `suite-removed` 拒绝，进行中的任务在下一个工具边界取消。浏览器布局与交互已完成验收；macOS / Windows 真机 WebView、Finder / 资源管理器、重启找回和任务竞态仍未实机验证，任务移至 `verifying/`。

2026-11-01（0155 交叉证据）：ZP-2026-0155 已按“0154-A 切片先行交付”交付删除依赖的第一部分——`PreferencesStore::commit()` 同串行写锁内、CAS 通过后、canonical 替换前的助理空间身份保全（`preferences/space_preservation.rs`：`assistant/<sha256(id)>/space.json`，含原 suiteId / 最后已知名称 / 登记时间；保全失败提交中止、canonical 不变；符号链接与损坏 sidecar 拒绝覆盖）。0154 实施时直接复用该提交边界与 sidecar 格式；仍由本任务拥有：restore_backup（旧集合不可读）场景的空间目录发现与归属待确认、活动任务 / 审批等待 / 迟到回包的完整收敛矩阵、空间管理 UI 与管理 API 的其余部分。

2026-10-31：用户明确要求“空间管理”从“管理套组”菜单移出，在套组页页头同级、直接可见。本轮完成代码核对、首版范围拆分和实施计划，任务位于 `ready/`；运行时代码尚未修改。已确认的是入口位置与推进方向，以下具体服务拆分、数据设计和交付顺序为本计划的实施方案。

首版交付“可发现、可查看、删除后可找回、失败能恢复”的完整闭环。清理、迁移和转交留在后续，不能把只修按钮算作完成本任务。

当时下一步：在隔离 macOS WebView 验证 Finder 打开、复制位置、删除重启找回与任务竞态；在 Windows 验证 AppData / AppLocalData 双根目录、资源管理器、中文 / 空格路径和 reparse point 防护。代码修复后的当前顺序见上方交接摘要。

## 用户目标与首版范围

用户从套组页直接进入空间管理，查看所有已存在的桌宠空间；删除桌宠后，仍能在应用重启、窗口关闭之后找到原资料。日常聊天的空间入口保持轻量。

| 首版包含 | 明确不在首版 |
| --- | --- |
| 套组页显性的“空间管理”按钮 | 新增一级侧栏导航、独立设置中心 |
| 关联桌宠、已保留空间及无法确认归属的异常项 | 完整文件管理器、文件编辑与批量整理 |
| 查看文件、系统文件夹打开、复制位置、刷新与错误恢复 | 产品内导出压缩包、搬迁存储位置、永久删除或移到废纸篓 |
| 独立元数据、旧目录识别、删除前保全及重启后对账 | 跨宠自动共享、接管旧空间或继承权限 |
| 删除确认、结果反馈与活动任务竞态收敛 | 聊天库清理、聊天历史迁移、修改安装 job 的生命周期 |

首版不展示空间占用总量和总文件数，避免把现有有界文件快照当作完整统计。文件列表仍需如实标注有界结果。

## 交互约定

### 入口和管理面

- 套组页页头操作区顺序为“空间管理”“管理套组”，使用现有同等级 ghost header pill。窄窗口允许换行，但不将空间管理再次收进菜单；零空间时也保留入口。
- “管理套组”菜单只保留原套组操作，不放第二个重复的空间管理项。套组卡片菜单可直接“查看空间”，作用于所选桌宠，不切换活动桌宠。
- 管理面采用控制台共享二级窗口：短标题与关闭、正文行列表、必要的刷新；不新增侧栏、概览统计卡或永久双栏。正文为唯一列表滚动域。关闭回到页头入口并保留套组页位置。
- 正常列表分“关联桌宠”和“已保留”；身份无法恢复或 canonical 不可读时给“归属待确认”区域及明确原因，不能混作已确认删除。
- 行内显示最后已知名称、归属状态及有证据的最近活动时间，主要操作为“查看文件”；系统文件夹打开和复制位置放行菜单。普通行不显示哈希路径；未知项用中性名称与稳定短标识区分，不猜测宠物名称。
- 无空间时显示“还没有空间资料”，不要求用户先创建目录，也不因打开管理面创建空空间。正在读取、读取失败、部分扫描结果和空列表必须区分。

### 单个空间查看

- 复用 `pet-assistant-space` 非模态单例窗口。管理面打开某项只改变显式查看对象，不更改当前桌宠，不停止聊天、不修改权限。
- 已保留对象显示“桌宠已删除，资料保留”；未知对象显示真实归属状态。返回或关闭保留原管理上下文。
- 以原生校验后的空间标识支持没有可恢复 suiteId 的旧目录；不能把未知目录伪造为新的套组 ID。
- 管理查看走独立只读文件投影，不为方便展示调用会初始化 / 写回运行时状态的 `suite()`；权限、审批和任务停止继续由聊天 owner 边界负责。历史任务详情无法读取时可以显示局部错误，现存工作文件仍应争取可查看和取回。
- “查看空间”是应用内文件视图，“在 Finder / 文件管理器中打开”是系统目录动作，文案与实际行为保持一致。

### 删除与错误恢复

- 有已有空间：确认框说明“桌宠将从套组列表移除。文件将保留，可在空间管理的已保留列表查看。”查看空间为正文次级动作，footer 只放“取消 / 删除桌宠”；删除当前宠时保留切换说明。
- 没有已有空间：仅说明删除桌宠；删除成功不虚构“资料已保留”，不创建空保留项。空间状态未知时不套用“无资料”分支。
- 删除成功的状态反馈提供真实保留结果；toast 关闭后，页头空间管理依旧可达。产品只有在身份保全与持久入口一起交付后才承诺删除后找回。
- 浏览器预览可显示演示或原生能力不可用状态，不能把原生按钮伪装成可执行。桌面失败区分目录不存在 / 无法读取、状态损坏、目录身份变化和系统打开失败；就地给出重试和可用时的复制位置。
- 查看 / 打开与删除有互斥忙碌状态；异步结果核对目标和窗口生命周期，不让旧回包恢复陈旧按钮或误作用于另一只宠。

## 当前事实与代码入口

| 入口 | 当前事实 | 首版改动方向 |
| --- | --- | --- |
| `src/console/app-rendering.ts` 的套组 header actions | 只有“管理套组”菜单 | 增加同级显性空间管理按钮 |
| `src/console/panels.ts`、`suite-panel.ts` | 删除框直接调用 opener；全部失败被吞成桌面要求 | 分离空间查看与系统目录动作，接入准确状态和错误 |
| `src/assistant/assistant-client.ts` | API 以 suiteId 为主，snapshot 带权限及运行任务 | 新增专用空间管理 client / DTO，避免扩大 owner 能力 |
| `src/assistant/assistant-space-app.ts`、`src/bootstrap/assistant-space-view.ts`、`src/shell/pet-assistant-space-window.ts` | 单宠只读 UI，但 identity 依赖 suiteId，snapshot 路径会初始化状态 | 支持校验后的已有空间引用及未知归属，复用单例和内容 renderer |
| `src-tauri/src/commands/assistant/mod.rs` 的 `suite()`、`assistant_snapshot`、`assistant_open_workspace` | 使用 app data 的哈希目录；读取与初始化耦合，任务状态损坏会阻碍打开文件夹 | 分离已有目录解析、只读文件视图和首次工作初始化 |
| `src-tauri/src/commands/preferences/store.rs` 的 `PreferencesStore::commit()` / `restore_backup()` | canonical 串行化、CAS、提交幂等与独立恢复入口 | 在统一写入边界保全消失对象的空间身份，覆盖恢复后的对账 |
| `src/state/pet-preferences-service-operations.ts`、`pet-preferences-repository-service.ts` | `deleteSuite`、`library-restore` 与通用 plan 都可改变完整套组集合 | 不把登记只绑在一个按钮或单一路径 |
| `src-tauri/src/commands/preferences.rs` 的 suite 投影 | `suite_library` 截取前 128 项；`suite_exists` 在读取失败时为 false | 独立、完整且携带可用状态 / revision 的关联投影 |
| `src-tauri/capabilities/{pet-console,assistant-space}.json`、原生 window guards | 控制台不能直接获得完整聊天 reader / owner 能力 | 核对最小窗口能力，新增管理接口逐项授权 |

空间根目录用 `app_data_dir()`，canonical preferences 用 `app_local_data_dir()`，Windows 下二者不同。服务必须显式接收两根，不能从工作目录推导另一根。

## 原生数据与提交设计

### 元数据和查询

- 建议新增原生空间目录模块，在已有 `assistant/<hash>/` 下使用独立的版本化 `space.json` 保存管理元数据，不修改现有 `state.json` 的权限和任务 schema，也不移动 workspace / backups。最终文件名可随模块实现调整，但职责不能与任务状态合并。
- 最小字段：版本、原生空间标识、可确认的原 suiteId、最后已知名称、可验证的创建 / 最近活动时间和登记时间。旧记录未知时间为空，不能用补登记时间冒充创建或删除时间。空间标识解析受应用管理根目录约束，不接受任意路径。
- “关联 / 保留 / 归属待确认”由完整 canonical 快照与目录事实派生。失联名称作为恢复信息保留，不能用 sidecar 推翻当前 canonical 名称。只有成功读取完整、已就绪的 revision 才能判定原 suite 已移除。
- 首次真实初始化空间时登记；已有目录按明确的幂等发现 / 登记流程补齐；移除或重命名可能丢失身份前保全。普通列表 / 文件查看不创建目录、不写任务状态；元数据修复作为独立受控步骤，不把半完成扫描当作完整清单。
- 目录枚举有预算及续页 / 部分覆盖状态，不追随符号链接或 reparse point，不读文件正文做身份猜测。未知目录仍可在经过路径身份验证后查看 workspace；路径不安全则明确阻断。
- 任务记录中的 suiteId 仅作为候选，验证 `SHA-256(id)` 与目录键一致且记录不冲突后才采纳。现存 suite 的哈希匹配优先；无法确认时保留未知关联。
- 坏 JSON、未知版本或登记写入失败保留原始证据；不自动覆盖损坏数据、不自动删除目录。仅管理元数据异常不应让可安全定位的工作文件完全不可取回。

管理 API 的逻辑职责为：列举摘要、只读查看已有空间、打开 / 定位已有目录和文件、获取可复制位置；命名与 DTO 在第一阶段冻结。管理接口不暴露修改权限、批准请求或启动任务的能力。文件打开继续验证归属与路径身份，不新增任意文件 opener。

### 删除前保全与崩溃恢复

`PreferencesStore::commit()` 的同一串行写锁内，在确认 expected revision 和 mutation 合法之后、canonical 替换之前，对比旧 / 新完整套组集合，保全已有空间的旧身份与名称。协调逻辑可由独立模块注入，但不能在锁外做 `load → 登记 → commit`，也不能绕过 canonical 唯一写入者。

1. CAS 冲突或非法 mutation：不执行错误对象的归档登记，不改变空间生命周期。
2. 已有空间身份尚无可靠副本且登记失败：阻止移除，返回可重试失败；其他无关偏好保存不应因无差异而触发全量扫描。
3. 登记成功、canonical 写失败：保留恢复信息，但该桌宠仍判为关联，不提前标记为已删除。
4. canonical 已提交、广播或收尾失败：删除仍是已提交，列表按 revision 对账；重试和 `AlreadyCommitted` 能补收尾，不能重复提交或误报未删除。
5. 整库替换、重命名、备份恢复及进程重启：覆盖同样的身份保全与完整集合对账。`restore_backup()` 等不走普通 commit 的路径必须单独接入。

索引 / sidecar 与 canonical 是不同文件，不能声称一个文件系统事务保证二者原子；通过先保全、幂等记录、canonical 决定归属和重启对账恢复中断状态。明确锁顺序，不在 canonical 写锁里等待 UI、长时间扫描正文或执行系统 opener，避免与 assistant 状态锁形成反向依赖。

### 活动任务

查看、刷新、打开 / 关闭管理面和文件窗均不取消聊天。删除导致的旧 suite 任务收敛需在 native 侧与提交协调，不能仅依赖聊天窗口稍后的切宠回调：已移除身份的陈旧启动请求和迟到结果不得继续作为活动宠执行。登记失败 / 提交失败也不能误标已删除。

复用现有取消和权限等待机制，保留已发生操作与成果，不宣称取消能回滚文件；仅处理目标 suite，不能按窗口粗暴停止另一宠的工作。不为控制台开放审批 / 权限修改命令，app-owned 安装任务继续沿既有生命周期。具体锁顺序与任务开始 / 提交的交错在阶段 A 的测试中固定。

## 分步实施

### A. 原生空间目录与可靠生命周期

- [x] 拆分已有目录查找和首次初始化；冻结空间引用、摘要、覆盖状态及错误 DTO。
- [x] 实现独立元数据与有界旧目录发现；完整 canonical 关联查询显式区分不可用，并使用正确的双根目录。
- [x] 在统一 canonical 提交与恢复路径保全身份；处理 CAS、写失败、重复提交、重启和重命名。提交侧由 ZP-2026-0155 在同串行写锁内交付并复用；`restore_backup()` 对账测试与隔离 macOS 删除后重启验收通过。旧目录无 sidecar 时只读派生归属，不补造名称 / 时间。
- [x] 协调目标 suite 删除与任务开始 / 等待 / 回包；明确锁顺序，保留已有取消边界。
- [x] 增加原生只读管理接口和路径验证；目录打开不依赖任务 JSON 完整，未初始化对象不因查看而建目录。
- [x] 用临时目录和故障注入覆盖原生验收矩阵；保全器 10 项、preferences namespace 48 项、assistant 原生模块 115 项（1 项 live 测试忽略）及 Windows sidecar / ancestor junction 用例通过。全仓库 symlink fixture 权限失败单独记录于 D；产品验收使用隔离 profile，未接触日常 AppLocalData。

交付：可复现地列出关联、保留、未知空间，并在删除 / 重启后继续定位。接口冻结后，阶段 B 可由前端并行对接 fixture；不能把 fixture 当原生验收。

### B. 显性入口、管理列表与复用空间窗

- [x] 页头并列按钮及套组卡片“查看空间”，复用现有 header action 和菜单规范。
- [x] 新增轻量管理 controller / renderer，复用共享二级窗口，不重构其他控制台页面。
- [x] 列表接 native 摘要、错误和刷新；浏览器 fixture 覆盖正常、空、保留、未知、不可读及部分扫描状态。
- [x] 扩展空间窗显式身份，支持已有空间引用与未知归属，丢弃旧对象回包；单例重开恢复最小化窗口。
- [x] 查看、打开、复制位置真实可用并有反馈；动作失败不丢失管理上下文。
- [x] 关闭 / Escape / Tab 焦点与菜单行为、异步卸载、滚动保留通过定向测试。

交付：从可见按钮进入并反复查看不同空间，关闭后能回到发起位置；不切换桌宠、不更改权限。

### C. 删除确认与真实错误恢复

- [x] 将删除确认接入已有空间探测，区分有空间、确认无空间、未知。
- [x] 删除前查看与删除提交串行；只有已提交结果可显示“已删除”，只有真实已有空间可显示“资料已保留”。
- [x] 就地展示 native 失败并允许重试 / 复制有效位置，替换泛化的“请在桌面应用中打开”提示。
- [x] 验证删除后管理行更新、反馈关闭后重新发现、重启后恢复和无空间删除不产生空项。macOS 隔离产品验收确认删除后自动更新、关闭 / 重启后从“已保留”找回原文件；无空间分支不产生保留项。

交付：截图所示路径得到完整替代；改文案与底层持久入口一起交付。

### D. 跨平台验收与文档收尾

- [x] 跑定向 TS / Rust 测试和故障矩阵；`npm run build`、`npm run docs:check`、`git diff --check` 通过。assistant 原生模块 115 项通过、1 项 live 测试忽略；2026-11-01 在Windows 验收主机启用开发者模式后，全量门禁复跑通过，详见下方“Windows symlink 权限恢复与全量门禁”。
- [x] 真实页面在 `1100×760`、`820×620`、`560×420` 验证浅 / 深色、长名称、未知行、空态、失败、菜单和键盘焦点；记录 URL、DPR、溢出数据及观察。
- [x] 隔离 macOS WebView 验证 Finder 打开、复制位置、删除重启找回和任务竞态；Windows WebView 验证双根目录、资源管理器、中文路径及 reparse point 防护。Windows QA profile 中“打开”由 Notepad 显示 marker 内容，“定位”在资源管理器选中该中文文件；junction 被列为不安全待确认项且查看 / 菜单操作禁用。隔离应用重启后原关联空间仍可见。
- [x] 回填产品、控制台设计、空间架构及必要的 preferences 架构事实；任务证据齐备后才移动 `done/`。

默认不要求 DComp 验收。普通截图留本机，任务保留可复现条件；计划阶段的会话草图不是产品验收证据。

## 核心验收矩阵

| 场景 | 必须满足 |
| --- | --- |
| 套组页正常 / 空 / 窄窗口 | 空间管理始终为直接可见的同级按钮，不藏菜单 |
| 有空间桌宠删除、关闭反馈、重启 | 原名称 / 已确认归属可识别，文件仍能查看及打开 |
| 从未初始化空间的桌宠 | 查看和删除不制造空目录，不承诺不存在的保留项 |
| 重命名后删除、同名不同 ID、复制 / 导入 | 关联正确，不串资料、不继承权限 |
| 超过 128 套组、canonical 不可读 / 未就绪 | 不误归档后段套组，不把失败当空集合 |
| 旧哈希目录无任务、损坏 state / 元数据 | 可安全识别则取回文件；未知归属如实显示，原证据不覆盖 |
| CAS 冲突、登记失败、canonical 写失败 | 不丢身份，不误报已删除，重试安全 |
| 提交后事件丢失、AlreadyCommitted、整库替换、备份恢复 | 可对账且不会重复删除、提前归档或漏对象 |
| Windows AppData / AppLocalData 不同根 | 空间和 canonical 均取正确根，打开中文 / 空格路径成功 |
| 目录更换、符号链接 / reparse point、路径越界 | 重新验证并拒绝不安全目标，不扩大 opener 范围 |
| 查看另一宠、关闭管理面时有任务 | 原任务照常，不改当前宠、权限或审批 |
| 删除与新请求并发、等待审批时删除、旧回包到达 | 仅目标 suite 按已提交删除状态停止后续执行，成果和审计保留 |
| 管理面反复打开、过期请求、空间窗口已最小化 | 无重复监听 / 轮询泄漏、无错对象显示、窗口可恢复 |

## 风险、回滚与提交边界

- 最大风险是原生 canonical 与空间数据两个存储之间的顺序，以及不同平台根目录；用故障注入验证，不能仅靠 UI 测试推定可靠。
- 元数据采用追加兼容方式，现有工作文件、任务状态与权限不搬迁、不批量重写。功能回滚可以撤下管理入口及新调用；保留新增元数据与用户文件，旧版本忽略管理元数据。
- 若实施涉及 capability / 窗口授权或旧数据登记，在 PR 中说明范围、风险、证据和回滚，由维护者按仓库规则确认；不顺手开放任意路径、跨宠工具或正式发布配置。
- 本次提交包含原生只读投影、控制台入口与管理面、删除确认三分支、空间窗身份扩展、测试与文档回填；不修改 Tauri capability 之外的安全策略，也不触碰正式发布配置。功能回滚可撤下页头入口与卡片“查看空间”并停止调用新命令，已产生的 `space.json`、工作文件与任务记录保留，旧版本忽略管理投影。

## 首轮验收失败与修复证据（2026-11-01）

本节记录首轮验收失败（修复前）及当时的修复与回归结果；当前续验以“剩余验收续验”一节为准。任务保持 `doing/`，因为完整生命周期和双平台桌面验收仍未完成。

### 修复后验证

- `cargo test --lib preferences::space_preservation -- --nocapture`：10 项通过，包含最新名称保留、祖先 symlink 拒绝、sidecar symlink 拒绝、固定临时 symlink / hard link 不影响根外目标，以及原提交失败保持 canonical 不变。
- `cargo test --lib preferences:: -- --nocapture`：48 项通过。
- `cargo test --lib commands::policy::tests -- --nocapture`：6 项通过。修复前全量 suite 指出空间管理新增的六个 invoke handler 缺少 policy；列表 / 探测、空间快照、打开空间目录、打开 / 定位结果分别登记最小窗口范围，并新增允许 / 拒绝断言。结果文件命令仅限 `pet-assistant-space`，与 handler 一致。
- `cargo test --lib`：589 项通过、7 项忽略。首次与 `npm run build` 并行时 Pi 资源完整性测试读写竞争且 policy inventory 失败；待构建结束后顺序重跑通过。当前构建和这次 suite 均通过。
- `npm test`：388 个测试文件通过，5463 项通过、1 项跳过；`npm run build` 通过，保留现有 chunk 体积提示。
- `git diff --check` 与目标 Rust 文件 `rustfmt --check` 通过。首次 `npm run docs:check` 通过；末次复跑被 `docs/` 下 6 个本地 `.DS_Store` 文件挡住，未删除这些本地文件。
- `Windows 验收主机` Windows 临时 harness 编译并运行生产 `space_preservation.rs`：名称旧值→新值替换通过；`mklink /J` 创建的 `assistant` junction 返回拒绝，根外没有 sidecar。harness 运行于 `%USERPROFILE%\AppData\Local\Temp\zpet-0154-win-check`，不在工作区；没有修改Windows 验收主机仓库。
- Windows-only `refuses_sidecar_junction_without_touching_target` 已加入源码；本轮 Windows `cargo test --lib` 已执行并通过该用例及祖先 junction 防护用例。
- 上述门禁验证当前代码，不代替 0154 的完整生命周期及 macOS / Windows 产品 WebView、系统文件管理器验收。

### 桌面验收续验（2026-11-01）

- macOS 隔离 bundle `ZPet0154QA.app` 使用独立 identifier `com.qzq.zpet.agent.0154qa` 和独立 AppLocalData，未触碰日常安装版。真实 Tauri WebView 中确认页头同级“空间管理”、空态、关联空间、Finder 打开、文件打开、文件定位和复制位置反馈均可用；测试文件名覆盖中文与空格路径。
- 删除前无空间分支显示“不会产生保留项”；有空间分支显示资料保留说明、次级“查看空间 / 复制位置”，删除成功 toast 显示“资料已保留”。关闭并重新启动隔离应用后，管理面仍显示“关联 1 / 已保留 1”；点击已保留行打开 `ownership=preserved` 空间窗，`delete-after-restart.txt` 可见，重启找回通过。
- 首轮续验发现 P1 缺陷：删除成功后若空间管理窗口已打开，窗口内容仍短暂显示删除前的两行，只有手动点击“刷新”才更新。随后将空间列表刷新闭包接入删除成功回调，并补充 attached → preserved 回归测试；修复后的真实 macOS bundle 已复验为删除提交后自动更新管理行，无需手动刷新。
- 修复后 `npx vitest run src/console/suite-panel.test.ts src/console/space-management.test.ts` 为 45 项通过，扩大到 `app.test.ts`、`app-section-interactions.test.ts` 共 102 项通过；`npm run build` 和单独 `npx vitest run ops/pet-control.test.mjs` 通过。一次全量 `npm test` 并行运行中 `ops/pet-control.test.mjs` 两个 query 用例超时，单独重跑 15 项全部通过，疑似测试临时目录并行抖动。
- 此前 `Windows 验收主机` 远程验收仅完成隔离实例编译与进程确认；SSH 直接启动遇到 WebView2 `0x80070578`，当时不能形成 Windows 产品验收证据。以下本机 CUA 验收已补齐该缺口。
- 截至此前续验时，Windows GUI 与 Finder / 资源管理器、重启找回的产品级证据仍未完成，因此任务当时继续保持 `doing/`；当前状态以本节后续新增证据与上方勾选为准。

### 剩余验收续验（2026-11-01）

- `cargo test --lib commands::assistant::spaces::tests`：10 项通过；新增 `restore_backup_reconciles_legacy_spaces_without_inventing_metadata` 覆盖损坏 canonical 恢复、任务证据识别旧目录、未知目录保持 `unconfirmed`，不补造名称 / 时间 / sidecar。
- `cargo test --lib commands::assistant::app_tools::tests`：37 项通过；覆盖目标 suite 删除后本地延迟完成和 host 迟到结果的审计、取消、pending 清理与不恢复 running，并确认另一只桌宠仍可运行。
- `cargo test --lib commands::assistant::web_search::tests`：10 项通过、1 项 live 测试忽略；覆盖审批后删除、prepared 启动前删除和在途搜索删除，删除不会发起新请求或返回成功。
- 全量 `cargo test --lib`：590 项通过、10 项失败、7 项忽略；失败均由当前 Windows 会话缺少 symlink 创建权限（`ERROR_PRIVILEGE_NOT_HELD` / `EPERM`）触发，涉及既有 AI credentials、app-data assets、hatch tasks 和 suite package fixtures；0154 定向用例及 Windows junction 用例通过。
- `npm run build`：通过（TypeScript、Pi runtime、Vite）；保留既有 chunk 体积提示。`npm run docs:check` 与 `git diff --check`：通过。
- 本轮 `npm test`：386 个测试文件通过、2 个失败、1 个跳过；5453 项通过、6 项失败、21 项跳过。5 项失败在 `ops/authoring/prepare-python-runtime.test.mjs`，另 1 项在 `ops/sync-pet-production-skill.test.mjs`；均因 Windows symlink 创建被 `EPERM` 拒绝，需在具备 symlink 权限的 Windows 环境复跑，不能据此宣称全量门禁通过。
- 最新定向 `cargo test --lib commands::assistant::`：115 项通过、1 项 live 测试忽略；包含新增 Windows 原始 AppData 路径回归，修复扩展 `\\?\` 前缀与常规 workspace 根不一致时中文文件无法通过 containment 检查的问题。
- 最新 `npm run build` 与 `npm run docs:check` 通过；Vite 保留既有大 chunk 提示。文档更新后的 `git diff --check` 在本续验末尾复查。
- Windows 本机隔离 `npm run dev:pet:agent` 使用独立 identifier `com.qzq.zpet.zp-2026-0154-qa.3532b1c193` 和 Vite `1421`。真实空间在重启后重新列出；管理界面刷新后把指向 profile 外目录的 junction 显示为“空间目录不安全或来自链接”，禁用了查看文件与行操作菜单，外部 sentinel 没有进入可浏览列表。
- Windows 资源管理器显示 profile `AppData\Roaming` 下的 `0154 中文 验收.txt`；“定位”选中该文件，“打开”由 Notepad 显示验收 marker。首次打开 / 定位失败复现为 workspace 根与 Windows 扩展绝对路径格式不同；规范化两侧路径后，空间定向测试和真实 UI 的打开 / 定位均通过。日常 identifier `com.qzq.zpet` 与其 AppLocalData 未触碰。
- 本轮为 Windows UI 生成的 marker 与 junction sentinel 留在专用 QA profile；自动审批审查拦截了清理命令（仅返回 `blocked by policy`），因此不在此处尝试其他方式删除。该隔离数据不在日常 profile，dev app 已关闭。

### Windows symlink 权限恢复与全量门禁（2026-11-01）

- 用户在Windows 验收主机启用 Windows 开发者模式。当前机器注册表值 `AllowDevelopmentWithoutDevLicense=1`；新启动的普通 Node 进程在系统临时目录创建目录 symlink 成功。
- `npm test`：388 个测试文件通过、1 个跳过；5462 项通过、18 项跳过。
- `cargo test --lib --manifest-path src-tauri/Cargo.toml`：600 项通过、0 失败、7 项忽略。此前因 `ERROR_PRIVILEGE_NOT_HELD` / `EPERM` 失败的 symlink fixtures 均可运行。
- `npm run build`：Pi runtime、TypeScript 与 Vite 生产构建通过；保留既有大 chunk 提示及 Rust 非阻断 warning。
- `npm run docs:check`、`git diff --check`：通过。
- 全量测试证明当前Windows 验收主机 Windows 会话的 symlink 创建阻塞已解除。此前空间管理 Windows WebView、资源管理器、隔离重启找回与 junction 防护验收证据见上文；日常 identifier 与 AppLocalData 未触碰。

### 基线与方法

- 待验提交：`2973f9ad`（0154 首版实现）。工作区 `dev` 有其他任务的未提交修改；本轮核对 `space_preservation.rs`、`assistant/spaces.rs`、`assistant/mod.rs`、`preferences/store.rs` 与该提交无差异。不能据此宣称整个脏工作区就是该提交。
- 独立 Cargo harness 通过 `#[path]` 引用生产 `space_preservation.rs`，只为 `SuiteRemovalPreserver` 提供同签名类型别名；没有复制或重写被测逻辑。所有测试目录、外部目标和内容均为本轮创建的临时 fixture。
- 被测模块 SHA-256：`9a9fb39c36a595eccee57e81ee7bfb20cdc304eb13976de3afa260dd2e28620e`；harness SHA-256：`18a2a645867f4d572c966044188e1b5fdc05ea60dc28eec7d9c44e75ffd270fa`。
- harness 的 `Cargo.toml` 使用 `serde` 1（derive）、`serde_json` 1、`sha2` 0.10、`chrono` 0.4；分别执行 `cargo run --offline --manifest-path <harness>/Cargo.toml -- <全新临时目录> <name|ancestor-symlink|temporary-symlink>`。三项预期断言均失败，退出码 101。原始源码 / JSON 当时位于本机临时目录 `zpet-0154-preserve-repro-_hhyvg3h`，可能被系统清理；以下步骤与结果是持久证据，不将临时路径视作永久存储。

### 已复现的阻断项

| 级别 | 复现步骤 | 实际结果与修复目标 |
| --- | --- | --- |
| P1 | 创建 `assistant/SHA-256(同一ID)/workspace`；调用保全器提交旧名→空集合，再空集合→同 ID 新名，最后新名→空集合 | `lastKnownName` 仍为旧名，断言新名失败。`existing_archive_matches()` 只核对 ID，重复 sidecar 直接跳过；保留列表随后采用该旧名。需区分同一提交重放和恢复后新的删除，保全最新可证实名称。 |
| P1 | 在自有临时根创建 `app-data/assistant` 符号链接，指向同一 fixture 中的根外 `outside`；创建对应哈希目录并执行删除保全 | 返回 `Ok(())`，`outside/<hash>/space.json` 被创建。保全器只检查最终哈希目录，缺少祖先目录验证；须拒绝不安全祖先并阻止 canonical 删除提交。 |
| P1 | 在正常哈希目录预置 `space.tmp-preserve` 符号链接，指向 fixture 外部哨兵文件 `outside/victim.txt`，初始内容 `DO NOT MODIFY`；执行删除保全 | 返回 `Ok(())`，哨兵文件被覆盖，最终 `space.json` 本身仍为符号链接。固定临时名与普通 `write/rename` 跟随链接；须安全创建临时文件、验证路径身份且不改写根外目标。 |

最后两项是 macOS 原生文件系统上实测的保全写入失败；修复后在 macOS 原生单测和 Windows harness 上分别验证了 symlink 与 junction 拒绝，但该 harness 不能代替 Windows 空间管理 WebView / 资源管理器验收。修复保留损坏 sidecar 并使用独占随机临时文件。

### 历史阶段通过项与覆盖局限（首轮续验前）

- 前端定向：`npx vitest run src/assistant/assistant-space-app.test.ts src/shell/pet-assistant-space-window.test.ts src/console/space-management.test.ts src/console/suite-panel.test.ts src/console/surface-state.test.ts src/bootstrap/console-smoke-view.test.ts`，6 文件、110 项通过。
- 原生空间投影定向：`cargo test --lib assistant::spaces -- --nocapture`，10 项通过。
- 当时 `restore_backup()` 恢复→空间列表联合测试、审批等待时删除及迟到结果收敛仍缺运行证据；对应定向覆盖已补于下方“剩余验收续验”。
- 当时未启动产品窗口、未触碰日常 AppLocalData；后续隔离 macOS / Windows 产品验收证据见“桌面验收续验”与“剩余验收续验”。缺少 0154 专用 E2E 编排，既有 preferences / IPC 套件不能替代产品验收。
- 当时未重跑全量 `npm test` / `npm run build`；本轮实际门禁结果见“剩余验收续验”。

## 计划阶段证据

- 2026-10-31：用户确认页头同级直接入口，替代此前菜单内入口。
- 两轮只读核对确认误导性 catch、按哈希存储但缺少独立名称、读取时初始化、canonical 查询截断 / 失败语义和 Windows 双根目录。
- 会话交互草图已同步并列入口，用于讨论导航与删除后再发现；未连接 native API。
- `npm run docs:index` 已生成任务条目；`npm run docs:check` 与 `git diff --check` 通过。独立只读复核未发现计划的实质冲突或未决阻塞。
- 并列入口草图已通过 JS / DOM 流程核对和 736 / 360 / 320px 浏览器检查，验证范围仅为演示导航与布局；会话草图不入仓库。产品功能和原生平台验收仍按实施阶段执行。

### 实施阶段证据（2026-11-01）

原生定向：

- `cargo test --lib assistant::spaces`：10 项通过，覆盖归属派生（attached / preserved / unconfirmed）、canonical 不可读、canonical 名称优先于过期 sidecar、预算截断、路径 / 符号链接防护与 `suite-removed` 任务拒绝。
- `cargo test --lib assistant::`：105 项通过，1 项忽略。

前端定向：

- `src/assistant/assistant-space-app.test.ts` 23 项、`src/shell/pet-assistant-space-window.test.ts` 12 项、`src/console/space-management.test.ts` 12 项、`src/console/suite-panel.test.ts` 32 项、`src/console/surface-state.test.ts` 7 项、`src/bootstrap/console-smoke-view.test.ts` 24 项。
- 覆盖管理面加载 / 空 / 错误 / 不可用、行菜单定位与复制失败、Escape 两段关闭与焦点恢复、滚动保留、删除确认三分支、删除后 toast 与保留空间动作、空间窗未知归属、坏任务记录、旧回包丢弃和浏览器预览说明。

仓库门禁（2026-11-01，当前分支 `dev`）：

- `npm test`：387 个测试文件通过，5455 项通过、1 项跳过。
- `npm run build`：TypeScript 与 Vite 生产构建通过；保留既有 chunk 体积提示。
- `npm run docs:check`、`git diff --check`：通过。

浏览器验收（`ego-browser`，DPR 2）：

- URL：`http://127.0.0.1:1420/?view=console-smoke&scenario=space-management`（浅色）与追加 `&theme=dark`（深色）。
- `1100×760`、`820×620`：管理窗口 760×483，正文无滚动，`scrollWidth === innerWidth`，行高 56，长名称不省略。
- `560×420`：窗口 512×370，正文滚动 300 / 422，`scrollWidth === innerWidth === 560`；长名称单行省略，四个行操作右边界均为 502，未越出视口。
- 行菜单：`560×420` 下 rect 为 x 360 / y 331 / 142×66，完全位于视口内；Escape 先关菜单、再关管理面，焦点回到页头 `data-space-management-open`。
- 删除确认：exists 分支显示“助理空间文件会保留在本机，可在「空间管理 → 已保留」查看。”与“查看空间 / 复制位置”，1100×760 与 560×420 均在视口内；absent 分支显示“这只桌宠还没有助理空间，不会产生保留项。”且无次级动作。
- 删除提交 toast：“桌宠已删除，资料已保留 · 夜间陪伴”，`success`，动作“查看保留空间”可打开保留空间窗。
- 空间窗浏览器预览：仅一条“请在桌面应用中查看这个空间的文件。”，错误条隐藏，不再停留在“正在读取空间…”。
- 截图仅保留在本机 `/tmp/zpet-0154-qa/`，不进入仓库；URL、尺寸和测量值即复现条件。

### 计划提交验证（2026-10-31）

用户要求提交后，在当前 `dev` 分支执行仓库提交前门禁：

- `npm test`：379 个测试文件通过，5299 项通过、1 项跳过。
- `npm run build`：Pi runtime 打包、TypeScript 和 Vite 生产构建通过；保留压缩后部分 chunk 超过 500 kB 的非阻断提示。
- `npm run docs:check`、`git diff --check`：通过；构建未产生新增 tracked 生成文件变更。

本次提交范围为首版任务、分析草案、产品 / 控制台设计目标及索引，共六份文档。上述检查验证代码基线与文档一致性，不代表空间管理功能已实现。
