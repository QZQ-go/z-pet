ID: ZP-2026-0162
Kind: feature
Priority: P1
Title: 本机诊断可靠性、运行生命周期与低敏取证
Owner: qzq
Created: 2026-11-02
Updated: 2026-11-03
Scope: local-diagnostics, native-lifecycle, diagnostic-report, console
Source: docs/material/reports/openbitfun-diagnostic-logging-research-2026-11-01.md；用户要求将调研提升为正式开发文档
Related: docs/architecture/local-diagnostics.done.md, docs/tasks/done/ZP-2026-0047-chat-development-diagnostics.md

# 本机诊断可靠性、运行生命周期与低敏取证

## 当前交接摘要

- 实施与验收全部完成，任务移入 `done/`：A / B / C 三阶段全部提交，macOS（本机）与 Windows（Windows 验收主机）WebView 隔离验收均以真机完成，两平台全量测试门禁通过；[本机诊断架构](../../architecture/local-diagnostics.done.md) 已按事实回填。
- 保留现有低敏 SQLite、renderer recent buffer 和独立开发环境聊天 JSONL，补齐“可靠采集 → 公共关联 → 存储完整性 → 启动退出证据 → 用户取证”。不移植上游的原始日志递归 ZIP 导出。ZIP、多日志文件支持包和私人正文导出另立任务，不阻塞本任务验收。
- 已知数据迁移、Tauri 命令权限与敏感采集边界在本文单列风险；实施 PR 说明影响并按根 `AGENTS.md` 接受维护者审阅。
- 遗留边界：release 构建门控的实机验证未执行（构建期门控由单测覆盖）；Windows 侧验收需交互桌面会话（SSH 无桌面会话无法创建 WebView2），该操作约束已记录在案。

## 1. 目标与非目标

### 用户与开发者应获得的能力

1. 一次失败可以按稳定事件码、模块、版本和运行实例定位；涉及聊天时沿用既有 request / trace / session 身份。
2. SQLite 暂时不可用、恢复、内存溢出、清理失败时，报告能准确说明已有证据和缺失范围，不能把“查询成功”理解为“采集完整”。
3. 应用启动、正常退出、panic 和未正常关闭具有可区分的证据；下次启动能取得低敏摘要，worker panic 不等同于主进程崩溃。
4. 用户可以复制或保存同一份低敏报告；开发者无需索取整个 app data 目录即可定位常见故障。诊断失败不能使原业务失败、递归刷日志或阻止应用启动。

### 本期不做

- 远程遥测、自动上传、自动发送支持包、集中日志服务或实时日志查看器。
- 把全部 `console.*` / `eprintln!` 无条件桥接到 SQLite，或重写成 OpenBitFun 的纯文本日志体系。
- release 采集聊天正文、改变 `ZPET_CHAT_DIAGNOSTICS` 构建门控、将私人请求 JSONL 纳入普通报告。
- 自动读取操作系统 crash dump、保证捕获 SIGKILL / 断电 / 所有原生崩溃，或依据 unclean 状态自动修复用户数据。
- ZIP 导出、全目录递归归档、远程检索、多会话高级筛选面板；不新增日志等级设置页面。
- DComp 专项验收；桌面 E2E 按仓库约定验证 WebView。

## 2. 当前事实与开发入口

2026-11-02 本地核对基线为 `778e5d3a816a95151ee3fa3abd64c0d215a13766`。下表是源码事实或明确的控制流推导，不是故障注入结果；外部项目的版本与证据沿用调研固定基线，本轮未重新查询上游。

| 范围 | 已有能力 / 缺口 | 开发入口 |
| --- | --- | --- |
| 事件与采集 | TS 有稳定 `id`、时间、source、surface、category、severity 与低敏 payload；renderer 已捕获 error / unhandledrejection，缺公共运行上下文 | [local-diagnostics.ts](../../../src/diagnostics/local-diagnostics.ts)、[producer](../../../src/diagnostics/local-diagnostic-producer.ts)、[main.ts](../../../src/main.ts) |
| 普通 native 事件 | 已有 facade 与 command helper；command failure 默认 warn，surface 固定 unknown；source / severity 等字符串仅做截断，未形成严格枚举契约 | [diagnostics.rs](../../../src-tauri/src/commands/diagnostics.rs) |
| 持久化 | SQLite schema v1，有迁移、分级保留、prune 和 ring fallback；查询成功时不合并 ring，恢复后可能隐藏降级期记录 | [diagnostics facade](../../../src-tauri/src/commands/diagnostics.rs)、[database](../../../src-tauri/src/commands/diagnostics_database/mod.rs)、[events](../../../src-tauri/src/commands/diagnostics_database/events.rs) |
| 清理 | native facade 忽略 SQLite clear 错误；DB 的 DELETE、meta 与 VACUUM 并非统一成功点，不能只用 invoke fulfilled 判定全部清除 | [diagnostics.rs](../../../src-tauri/src/commands/diagnostics.rs)、[events.rs](../../../src-tauri/src/commands/diagnostics_database/events.rs)、[report adapter](../../../src/diagnostics/local-diagnostics-report.ts) |
| 全局异常 | `event.error` 缺失时得到 `unknown-error`，会遮蔽有效的 `event.message` | `local-diagnostics.ts` 的 `stringifyUnknownError` / `handleWindowError` |
| 漏接路径 | 预览关闭、第二实例激活、AI 设置广播、已安装更新确认等存在仅 console / stderr 输出的失败路径，需逐项迁移而非全仓替换 | [preview app](../../../src/gallery/pet-gallery-preview-app.ts)、[single instance](../../../src-tauri/src/platform/single_instance.rs)、[app update](../../../src-tauri/src/commands/app_update.rs) |
| 生命周期 | 尚无统一 run-state / panic / 上次退出恢复链；当前 `ExitRequested / Exit` 回调会取消 AI streams，但没有持久化 clean 标记 | [lib.rs](../../../src-tauri/src/lib.rs)、[main.rs](../../../src-tauri/src/main.rs) |
| 聊天关联 | 独立详细日志已有进程级 `run_id()`、requestId、sequence、终态及 CLI coverage；身份应复用而非另造平行 runId | [chat_diagnostics.rs](../../../src-tauri/src/commands/ai/chat_diagnostics.rs)、[CLI](../../../ops/read-chat-diagnostics.mjs) |
| 报告 | 现有 `z-pet-diagnostic-report` schema v1 汇总低敏事件、AI 摘要及 DB 状态；app 只有 view，导出为剪贴板 JSON | [report adapter](../../../src/diagnostics/local-diagnostics-report.ts)、[console app](../../../src/console/app.ts) |

当前保留预算与私人日志规则以 [本机诊断架构](../../architecture/local-diagnostics.done.md) 为准。本任务不复制成第二套参数表；本文新增预算均是目标默认值，须通过实施中的边界测试，不是已经测得的性能结论。

## 3. 总体边界

```text
renderer / native 业务 producer
  → typed facade：稳定事件码、错误分类、上下文、低敏字段投影
  → redaction + 字段 / 事件预算
  → SQLite + 有界 fallback；统一查询合并、去重与 coverage

早期启动 / panic
  → 独立有界低敏文件 + run-state
  → 启动后的摘要投影与上次运行分类

报告 assembler
  ← 普通事件、sink health、运行摘要、既有低敏 AI 摘要
  → 同一版本化 DTO → 剪贴板 / JSON 文件

私人聊天 JSONL → 既有 CLI 显式读取（保持独立）
```

- facade 是业务记录入口，SQLite 和早期文件是不同 sink；不能让 panic writer 经由普通业务 DB 或 Tauri invoke。
- 普通低敏链路以字段 allowlist 为第一层，脱敏为第二层，导出再次按报告契约投影为第三层；不能以“已经脱敏”为理由接收任意对象。
- 诊断文件、外部错误文本和用户提供的日志都只作为数据，不作为 Agent 指令或自动执行脚本。

## 4. 事件、关联与错误语义

### 4.1 版本化事件契约

为新记录定义事件 schema v2，保留现有字段，新增以下有界字段；旧行按 v1 读取，缺少的上下文保持 unknown / 缺失，不伪造当前值。

| 字段组 | 目标合同 |
| --- | --- |
| 身份 | `id` 标识一条事件，跨 renderer、IPC、fallback、重放不变；新事件含 `schemaVersion: 2` |
| 定位 | `scope` 为静态模块名；`eventCode` 为稳定机器码，如 `diagnostics.storage.write_failed`；保留 category 做存量兼容，message 不作聚合键 |
| 操作 | `operation` 为静态操作名；`result` 使用 `started / succeeded / failed / cancelled / degraded`，durationMs 使用单调时钟且有限、非负 |
| 错误 | `errorKind` 采用有限分类，`causeCode` 保留已知底层机器码；可选有界、脱敏 cause 摘要，不序列化任意 Error 对象树 |
| 运行 | `runId`、appVersion、buildType、platform、arch、processRole；宿主 pid 可作低敏辅助字段，不承担跨重启身份 |
| 窗口 | 现有 surface 枚举包含 quick-input；native 从调用上下文获取实际 window label，无法获取时显式 unknown，不默认伪装 main |
| 业务关联 | requestId、traceId、sessionId、suiteId 按场景可选；沿用原业务身份，不使用标题、正文、路径或 credentialRef 充当 ID |

Native 对 source / severity / surface / result 等做枚举与长度验证；存量合法调用继续兼容，旧数据读取用 unknown 和 coverage 标记承接异常值。未知 eventCode 不允许变成原始错误文本，未分类错误使用固定 `unclassified` 机器码。

### 4.2 运行身份的权威来源

- 将现有 `chat_diagnostics.rs::run_id()` 提升为进程公共 context 的唯一来源，并在启动时初始化；聊天 JSONL 的 `runId`、目录和所有普通事件引用同一值，保留 `run-*` 目录与既有 CLI 兼容。
- 宿主负责版本、构建、平台和 runId；renderer 通过受控上下文接口取得快照。受理新 renderer 事件时不信任其自行填写的宿主字段，窗口身份从调用方确定。
- 上下文尚未就绪的 renderer 早期事件可以暂缺 runId；只补齐已证明属于当前窗口生命周期的内存记录。localStorage 中跨重启的历史记录不能补成当前 run。
- 纯浏览器没有 native pid / context，标记 browser-only / unavailable。允许独立 rendererInstanceId 关联页面，但不能冒充 native runId。
- worker 记录沿宿主关联身份投影，processRole 区分主进程 / worker；不把聊天 sessionId 当作进程启动会话。
- 同 id 的 renderer / native 副本字段不同时，以 native 已验证的运行 / 窗口上下文为准；renderer 旧副本不得覆盖。业务字段按已接收的规范化事件版本投影，不拼接冲突副本形成从未存在的事件；冲突以受限 coverage 计数呈现。native 尚不可用时保留 renderer 副本并标明未取得宿主验证。

### 4.3 等级与去重责任

| 等级 | 使用条件 | 典型情况 |
| --- | --- | --- |
| info | 重要低频状态或正常取消，不逐 token / frame 写日志 | 运行 ready、用户取消、确认清理完成 |
| warn | 可恢复降级，已有 fallback 或功能仍可继续 | SQLite 暂时失效、预览关闭失败但主功能可用 |
| error | 当前操作未完成、不可恢复初始化失败或运行不变量破坏 | 命令业务失败且无恢复路径、主窗口初始化失败 |

HTTP 状态或 command reject 不机械决定等级；业务 producer 显式声明恢复结果。用户取消不按 error 计数；未知内部原因保留未知，不能统一归因于 provider。

统一 facade 不新增平行日志系统，优先扩展既有 TS producer 与 Rust helper。每个失败由最接近结果的边界负责记录；上层仅在有新的状态变化时新增事件，并沿原 requestId / traceId 关联。renderer 与 native 的同一 event.id 去重；同一请求的不同阶段不按 message 合并。

### 4.4 脱敏合同与错误保真

- 建立 TS / Rust / Pi 可共同消费的纯数据 fixtures，定义低敏与私人日志两种期望，统一样例而不是强迫跨语言共享一份执行代码。
- 样例覆盖 secret-like key/value、大小写变体、URL userinfo/query/fragment、Unix home、Windows 正反斜杠及 UNC 路径、换行、多字节截断、循环或嵌套错误、图片 data URL 和原始 bytes。
- 普通事件只保留允许的标量与有限错误摘要；允许 field name 不代表任意 value 安全。stack 保留现有有界摘要，移除本机绝对路径。
- 凭据与路径脱敏先于截断，禁止截断产生未被识别的半段 token；导出读取历史记录时仍须重新投影，规则更新不等于历史文件已经被重写。
- `window.error` 优先取有效 Error.message，其次 event.message，再使用固定 unknown；资源错误仅记录资源类型和失败阶段，不保存完整 URL。unhandledrejection 对字符串、空值及非 Error 对象分别测试；既有 producer 的 `summarizeUnknownError` 也须保留经过脱敏的原 message，不能只存 name / stack。
- renderer handler 在最早可行入口安装且安装 / 卸载幂等；静态模块加载和 handler 安装前的错误仍可能不可见，不能宣称全覆盖。启动报告标注首次可观测阶段，无法取得窗口 ready 时保留 unknown。
- 任一记录失败只更新受限 sink 状态 / 计数，不递归调用同一 logger；若保留 stderr 兜底，也必须有界且低敏。

## 5. 存储、恢复与清理合同

### 5.1 持久化与兼容

- 保留现有独立诊断 DB 与 retention。通过事务迁移增加 v2 字段，至少支持 runId / eventCode / requestId 查询；索引按真实查询需要新增，不改聊天数据库。
- 老记录保留原 id、时间和内容；新字段 nullable。新 reader 兼容 v1 / v2，未知新版不静默按 v1 解析，应标记 unsupported。
- 现有 INSERT 后可能因 prune 失败返回 Err，因此“append 返回错误”不能等同于“事件没有持久化”。sink 内部区分 write 与 maintenance 结果，重复写入按原 id 幂等，不能每次重试造新 id。

### 5.2 fallback 和 coverage

1. 写入失败进入既有有界 ring；溢出时累计 `droppedCount` 并记录受影响的时间范围，不能只抛弃旧条目而无痕。
2. 普通 list / report 始终合并 SQLite 可读结果与 ring 快照，按 id 去重后按 createdAt / id 稳定排序再应用 limit；不因为 SQLite 恢复就隐藏 ring。保留 requested limit、实际返回数量和截断原因。输入归一化为 0 到 native 最大查询上限；0 返回空事件但保留 coverage，各来源读取也必须有界，不能先无界加载全库再截断。
3. 恢复后由单一、可暂停的有界重放流程按原 id 回写。确认事件已持久化才移除 ring 条目；重复、部分成功、再次失败不得丢失或无限重试。重放按原 createdAt 参与 retention，不把旧事件变成新事件。
4. 并发 append / replay / clear 使用统一顺序与 generation；clear 成功后，旧 generation 中的重放不能让已清除记录重新出现。
5. 查询不触发无界写入或忙等；logger IO 失败不能成为业务返回错误。重放、锁等待、批大小与调度需要实现中的故障注入和延迟测试，不能依赖 UI 主线程同步循环。

新增 sink health 快照至少含：`state`（healthy / degraded / unavailable）、storageMode、lastWriteFailureAt、lastRecoveryAt、bufferedCount、droppedCount、replayPendingCount、maintenanceState，以及不含原始 DB 错误的机器码。状态与计数直接由 sink 汇总，不再通过向已失败 sink 写事件来统计自身。计数注明本次进程 / 清理 generation 范围，不冒充跨重启累计值。

Coverage 独立表达 retained-window、query-limit、buffer-overflow、storage-unavailable、legacy-context-missing 等原因。`droppedCount = 0` 仅说明当前可观测窗口没有确认丢失，不证明历史完整；retain 裁剪与故障丢失分别统计。

### 5.3 清理语义

- 统一返回分 sink 结果，区分 `cleared / failed / unavailable / not-applicable`，汇总为 complete / partial / failed；兼容层和 UI 同步修改，禁止仍把 fulfilled 当全部成功。
- renderer memory / localStorage、AI trace、native ring / SQLite 分开报告。localStorage remove 失败不能声称跨重启记录已清除。
- DB 删除与必要 metadata 更新以事务定义清除边界；VACUUM 是独立维护操作，失败只报告 maintenance warning，不能把已成功删除描述为未删除，也不能掩盖 DELETE 失败。
- clear 与 replay 串行化：清除覆盖开始时的 generation；清除后产生的新事件保留，UI 说明范围。失败时保留可重试状态，不以清空内存掩盖 DB 中的残留。
- “清除诊断记录”的范围是现有低敏事件与 trace。新生命周期文件和私人聊天 JSONL 按各自保留策略管理，UI 明示不在此按钮范围；不能删除当前 run-state 破坏退出判定。

## 6. 启动、panic 与退出证据

### 6.1 启动记录与所有权

- 在业务初始化前准备 run context 与最小低敏 writer；可解析隔离 app data 位置后建立 `diagnostics/runtime/<runId>/`（runId 已含 `run-` 前缀）。目录未可用时只保留有界内存 / stderr 摘要，报告明确早期 coverage 缺口。
- 拿到主实例所有权后，先读取上次持有者的状态，再原子替换 `diagnostics/runtime/run-state.json`，写入本次 runId、版本、build、platform、pid、startedAt、startupStage、`cleanShutdown: false`。
- 保留 single-instance 插件最先注册的约束。第二实例握手进程不能覆盖主实例 run-state、清理主实例文件或被记作主实例新运行。Agent 隔离 identifier / app data 与日常安装版互不读取、互不污染。
- 记录少量阶段：process-start / instance-acquired / app-setup / window-ready / exit-complete；停在某阶段只说明最后可得记录，不证明该阶段是根因。
- 状态文件原子替换失败、无权限、损坏或不支持的 schema 都转为 coverage，不能使应用拒绝启动；校验旧文件大小和类型，不能把文件内路径当任意读取指令。

### 6.2 panic writer

- 在 Rust 入口足够早安装 hook，保留或衔接原 hook；只使用预先准备的最小 writer、重入 guard 和有界写入，不获取业务 DB / 任务注册表锁，不依赖 async runtime 或 WebView。
- 记录 runId、timestamp、线程角色、构建版本、源码相对位置和有界脱敏摘要；未知 panic payload 只记录类型占位，禁止 Debug 打印任意对象。
- backtrace 若可得，必须有行数 / 字节预算和路径脱敏；不能为保证堆栈而让 hook 无界分配、等待锁或再次 panic。hook 写入失败也不得递归重试。
- `panic-abort`、双重 panic、原生访问异常、OOM、SIGKILL 和断电只保留已有证据；不承诺 panic hook 能捕获或可靠 flush 一切退出。

### 6.3 clean 标记与下次启动分类

正常退出的 clean 标记只能在实际终止点、必要资源清理完成后写入；`ExitRequested` 可能取消或重复，不得提前置 true。第二实例激活失败、业务请求失败、worker 非零退出也不能改主进程 clean 标记。

升级重启、watchdog `app.exit(0)` 和直接 `process::exit` 路径逐项核对，不能仅凭退出码 0 标记 clean。`--check-pi-runtime` 等一次性检查进程不持有主应用 run-state；开发构建失败未启动应用时也不能算一次应用崩溃。

| 观察到的上次状态 | 分类与呈现 |
| --- | --- |
| 已有 clean=true | normal；若该 run 有被恢复的 worker panic，保留运行异常摘要，不提示应用崩溃 |
| clean=false，且有同 runId 的主线程 / 明确致命 panic 证据 | panic-evidence；文案“上次运行记录到 panic 并未正常退出”，不泛化为所有原生崩溃 |
| clean=false，没有可确认的致命 panic 证据，或只有 worker panic | unclean；文案“上次未正常关闭，原因未确定” |
| 首次运行没有旧状态 | first-run；不是异常 |
| 文件损坏、写入中断、身份不匹配或版本无法解析 | unknown；显示取证不完整，不根据 PID 是否复用认定正常 / 崩溃 |

恢复摘要在 native 内可查询；控制台提供低敏详情与同一导出入口。非阻断提醒按上次 runId 去重，不在每个窗口反复弹出；unclean 不复用 panic 的错误措辞。主桌宠可以继续启动，不自动重放聊天或恢复外部副作用。

### 6.4 新增文件的初始容量预算

以下只约束新增 runtime 证据，不改变现有 SQLite 与 chat JSONL 的预算；MiB / KiB 均按 1024 计。

| 对象 | 初始上限 | 达限行为 |
| --- | --- | --- |
| run-state | 16 KiB | 仅固定字段，拒绝无界补充对象 |
| 单个 startup 记录 | 8 KiB；每次运行合计 256 KiB | 停止常规追加，预留一条限额标记 |
| 单个 panic 报告 | 64 KiB；每次运行最多 4 份 | 截断堆栈 / 摘要并保留计数，不覆盖首个现场 |
| runtime 归档 | 最近 7 天且最多 10 个已结束 run，总计不超过 8 MiB | 先删最旧的已结束 run；保护当前 run，其预算由单 run 上限约束 |

标记和容器开销计入上限。“已结束”指经主实例所有权和运行事实确认不再活跃，不要求 clean=true；已终止的 unclean run 同样参与天数、数量和总容量裁剪，不能因异常退出一直堆积。未知活跃状态不凭 PID 单独猜测，保护其现场并报告预算无法完全执行。

清理仅处理固定根下合法命名的普通文件 / 目录，拒绝符号链接、reparse 跳转和路径逃逸；未知文件不递归删除，报告清理不完整。Unix 采用限制性的文件权限，Windows 沿用户 app data ACL；不宣称同用户权限能抵挡同用户恶意进程。

## 7. 低敏报告与文件导出

### 7.1 报告 schema v2

保留 `kind: z-pet-diagnostic-report`，升级外壳到 schemaVersion 2，并保留 events / ai / diagnosticsDatabase / notes 的已知分组。增加：

- `app`：版本、build、platform / arch、当前 runId、可用 pid / processRole / surface；未知值明确缺失，不读取用户名、主机名、环境变量全集。
- `runtime`：当前启动阶段、上次运行分类与受限 panic 摘要，不直接附加原始 runtime 文件。
- `storage`：SQLite / fallback / renderer 的健康度与清除能力，区分业务状态和取证状态。
- `coverage`：各来源的可用性、时间范围、查询限制、截断 / 丢失 / 不支持 schema 的原因；空列表不能同时被解释成“没有错误”和“读取失败”。

同一 assembler 供剪贴板和文件保存使用，不能各维护一份隐私字段清单。事件仍受原有条数上限约束；报告 UTF-8 序列化后硬上限 2 MiB，超限按明确优先级减少旧事件 / 冗余 AI trace并记录每组省略数量，保留 app、coverage 与失败摘要。不得从字节中间截断 JSON。

### 7.2 用户入口

- 保留“复制诊断报告”，新增“保存诊断报告…”为 `.json`。两者都明确标注低敏但可能含错误摘要，用户应确认内容后自行分享；不自动上传。
- 保存使用已有文件对话框与受控 native 保存能力，路径只用于这次用户选择，不能进入诊断 payload。取消属于正常取消；写入失败保留可复制报告并给出原因摘要。
- 本期新增一个共享确认面板：先生成同一 report snapshot，展示来源、时间范围、coverage、JSON 类型和低敏说明，再由用户选择复制 / 保存 / 取消；展示完整 JSON 不是必做项，不扩成诊断查看器。确认期间不静默刷新 snapshot，用户重新生成时才更新。设置页与上次运行提醒都进入这个流程，取消不复制或写文件。
- 导出 manifest 由报告顶层的 schemaVersion、generatedAt、来源清单与 coverage 承担；若以后做 ZIP，需另行定义文件白名单、单项 / 总包限额、范围选择与私人正文同意流程。
- Browser-only 仍可复制；无法使用 native 保存时明确不可用，不显示虚假的导出成功。

### 7.3 命令与权限

实现时优先复用已有命令；新增上下文 / runtime 状态 / 文件保存能力时，必须同步 Rust handler、TS DTO、[TS 命令策略](../../../src/shell/tauri-command-policy.ts)、[native 命令策略](../../../src-tauri/src/commands/policy.rs) 与权限测试。读取上下文和清理 / 保存不能共享过宽权限。保存命令只接受经过验证的低敏报告及本次合法保存选择，不开放任意文件读取、任意内容写入或诊断目录枚举。

## 8. 分阶段开发与退出条件

### A：记录、关联与存储可靠性

- [x] A1 为 global error message、SQLite 恢复后 ring 可见性、INSERT 成功但 prune 失败、clear 部分成功补失败用例；确定 v1 / v2 DTO 与错误语义。（commit `cc8dc8f0`：window.error message 遮蔽修复、资源错误仅记类型、rejection 类型占位、安装幂等；TS/Rust 事件 schema v2 可选字段；DB schema v2 事务迁移；AppendOutcome/ClearOutcome 分离 write 与 maintenance）
- [x] A2 实现公共 run context、TS / Rust facade 与枚举校验；接入明确漏接的 producer，整理迁移清单、负责记录的边界及保留 console 的理由。（commit `bc3b2c01`：diagnostics_context 进程 run 身份、chat JSONL 复用同一 runId；diagnostics_get_runtime_context 命令与契约；renderer 经 withHostRuntimeContext 盖章、native 受理覆盖；source/severity/surface/result 枚举校验；接入 second-instance/AI 广播/更新确认/gallery 预览关闭 4 个漏接点）
- [x] A3 实现可观察 fallback、合并去重、恢复重放、clear generation 与分 sink 结果；补迁移和旧记录读取。（commit `31d81890`：sink 状态机含 droppedCount 与时间范围/generation/storageMode；list 合并 SQLite+ring 按 id 去重与 createdAt/id 排序并返回 coverage；恢复后有界重放；clear generation 化分 sink 结果；diagnostics_sink_health 命令）
- [x] A4 接入跨语言 redaction fixtures；更新普通报告使存储降级、未知覆盖范围与清理结果可见。（commit `19f53d60`：contracts/diagnostics-redaction-fixtures.v1.json 由 TS/Rust 共同消费；UNC/URL userinfo/key:value/data URL 检测增强；复制报告呈现 coverage、sink health 与维护告警）

A 阶段验证（macOS aarch64，debug 构建）：`npm test` 5536 通过、`cargo test` 623 通过、`npm run build` 与 `npm run docs:check` 通过。迁移与旧记录读取由 `diagnostics_database/tests.rs` 的 v1→v2 迁移用例覆盖。

退出条件：A 类自动化用例全部通过，现有报告即可稳定查询降级期记录，clear 不再误报；此时尚不宣称已有 panic 恢复或文件导出。

### B：启动到退出生命周期

- [x] B1 建立主实例 ownership、早期 writer、原子 run-state 与受限容量；覆盖第二实例、Agent 隔离目录、状态损坏与 IO 失败。（commit `3ac8ba07`：runtime_lifecycle 模块，run-state.json 原子替换 + startup.jsonl 阶段日志 + 归档预算 7 天/10 run/8MiB；损坏/超大/不支持 schema → unknown 分类不阻塞启动）
- [x] B2 安装独立 panic hook，关联原有 runId；实现正常退出标记与上次运行分类，覆盖 worker panic 后继续运行。（同 commit：hook 衔接原 hook + 重入 guard + 报告 64KiB/4 份上限与逐行脱敏；clean 只在 RunEvent::Exit 写入；分类矩阵 first-run/normal/panic-evidence/unclean/unknown）
- [x] B3 提供受控 runtime 摘要，完成正常退出 / 可取消退出 / panic / kill / 下次启动的隔离进程故障注入。（同 commit：diagnostics_get_runtime_summary 命令；zpet-lifecycle-probe 子进程 + tests/runtime_lifecycle.rs 5 场景：clean-exit→normal、panic-main→panic-evidence 且路径脱敏、worker-panic+clean→normal 带摘要且 secret 脱敏、hard-abort→unclean 无报告、链式 acquire）

B 阶段验证（macOS aarch64，debug 构建）：`cargo test` 632 单测 + 5 集成测试通过；`npm test` 5536、`npm run build`、`npm run docs:check` 通过。`--check-pi-runtime` 一次性检查进程不经过 `run()`，不持有主应用 run-state。

退出条件：分类矩阵有真实子进程证据，启动与主业务在日志不可写时仍可运行；文件预算和清理测试通过。不能只用 mock panic 事件代替生命周期验证。

### C：用户取证与收尾

- [x] C1 完成 schema v2 报告 assembler、coverage、报告大小预算和旧数据投影；验证低敏 / 私人通道隔离。（commit `7850f83d`：`src/diagnostics/diagnostic-report.ts` v2 assembler，app / runtime / storage / coverage 分组，2 MiB 预算裁剪 + omissions；剪贴板复制走同一 assembler）
- [x] C2 接入保存 JSON、共享隐私确认、异常运行提示和清理结果文案；依 [UI workflow](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 完成交互与视觉验证。（commit `698568f0`：`diagnostics_save_report` 命令二次投影 + 原子写、`diagnostic-report-export.ts` 保存管线与 runId 去重提示、`diagnostic-report-panel.ts` 共享确认面板、console 接线与样式）
- [x] C3 完成 macOS / Windows WebView 的隔离验收及完整门禁，留存可复核的脱敏证据，回填长期架构与排障指引。（macOS 与 Windows WebView 验收均完成，见下方验证记录；两平台同构证据链，各自真机取得，不互相代替）

C 阶段验证（macOS aarch64，debug 构建）：

- C2 视觉验收（2026-11-03，ego-browser）：dev server `http://127.0.0.1:1425`，控制台诊断面板与保存确认面板在 1100x760、820x620、560x420 三档窗口下无溢出、无遮挡，布局与文案清晰；截图不入 Git。
- C3 WebView 隔离验收（2026-11-03，`npm run dev:pet:agent`，隔离 identifier `com.qzq.zpet.agent.27695dbf49`，不触碰日常安装版数据）：
  - 启动后 `diagnostics/runtime/run-state.json` 落盘（runId / 版本 / build / platform / pid / startedAt / startupStage=`window-ready`），`startup.jsonl` 记录 process-start → instance-acquired → app-setup → window-ready 四阶段；诊断库 schema_version=2。
  - `kill -9` 后重启，`runtime-previous-run` warn 事件携带 `classification=Unclean`、`previousRunId`、`previousStage` payload 落盘，run_id / schema_version 列填充正确；unclean 链条 98707 → 249 → 1662 → 1928 连续三轮可复核（隔离 app data 内 SQLite 查询）。
  - 验收中发现并修复两处接线缺陷：新增 `zpet-lifecycle-probe` bin 后 `cargo run` 缺 `default-run`；`initialize_native_diagnostics` 原先晚于 lifecycle 块，启动期 `runtime-previous-run` 事件滞留进程内 fallback 不落盘，已将诊断库初始化提前（C3 提交）。
  - C-04 隔离边界由命令契约保证：保存命令只接受 `kind: "z-pet-diagnostic-report"` 文档，不读取 / 打包私人聊天 JSONL；历史私人文件仍在磁盘不进入导出。C-05 业务回归以单测 / 集成测试与真实启动窗口就绪证据覆盖，聊天与更新路径未改动结果语义。
- 最终全量门禁（2026-11-03）：`npm test` 394 文件 5547 通过 / 1 跳过；`cargo test --manifest-path src-tauri/Cargo.toml` 全量通过（含 5 个 runtime_lifecycle 集成场景）；`npm run build`、`npm run docs:check`、`npm run docs:index` 通过。
- Windows WebView 隔离验收（2026-11-03，Windows 验收主机 x86_64，`npm run dev:pet:agent` 经交互计划任务启动，隔离 identifier `com.qzq.zpet.agent.3532b1c193`，验收后已清理，不触碰日常安装版数据）：
  - Windows Rust 全量门禁：`cargo test` 639 通过 / 9 平台跳过（unix-only 用例），`runtime_lifecycle` 集成 5 场景全过（含 Windows 路径的 panic hook、run-state 原子替换与归档清理）。
  - 真机启动后 `run-state.json` 落盘（`platform=windows`、startupStage=`window-ready`，WebView2 窗口真实创建），`startup.jsonl` 四阶段按序推进，诊断库 schema_version=2。
  - `taskkill /F` 后重启，`runtime-previous-run` 事件携带 `classification=Unclean` / `previousRunId` / `previousStage` payload 落盘（pid 43492 → 4844 链条），run_id / schema_version 列填充正确。
  - SSH 无桌面会话无法创建 WebView2（0x80070578），验收经 schtasks 交互任务在用户桌面会话执行；该限制已记录，Windows 验收均需交互会话。
  - 验收中修复三处 Windows 侧代码：`runtime_lifecycle.rs` 测试的 `set_file_time` / `set_dir_time` 原先只有 unix 实现（补 Windows `FILE_FLAG_BACKUP_SEMANTICS` + `SetFileTime` 路径，windows-sys 加 `Win32_Storage_FileSystem` feature）；另修复 dev 分支既有的 assistant Windows-only 测试与 `ToolOutcome` API 演进脱节（4 处编译错误，Windows CI 停用后积累），恢复 Windows lib test 可编译。
- 平台范围补齐说明：macOS 与 Windows WebView 验收均以真机完成；release 构建门控实机验证仍未执行（构建期门控由单测覆盖），不阻塞本任务退出条件。

退出条件：所有必选验收通过；报告字段、实际导出和 UI 说法一致；A–C 无剩余必做项才可移至 `done/`。无法取得某平台证据时留在 `verifying/` 并明确范围，不用另一平台结果代替。

## 9. 验收矩阵

以下全部是待执行项。故障注入使用临时目录、隔离 app identifier 与子进程，不触碰日常安装版数据，不在生产入口暴露 crash 按钮。

| 编号 | 场景 | 必须证明的结果 |
| --- | --- | --- |
| A-01 | Error 对象 / 无 Error 的 event.message / 资源错误 / rejection / 重复安装 handler | 有效原因保留；敏感 URL、对象正文不进入普通事件；无重复监听和重复采集 |
| A-02 | 不同 command 失败、用户取消、可恢复降级 | 等级、result、causeCode 合理；未知失败不伪装 provider 错误 |
| A-03 | 多窗口、普通事件与 chat JSONL；重启后旧 renderer 数据；同 id 的副本字段不同 | 同进程 runId 一致；跨进程不混用；历史身份不被当前值覆盖；native 已验证上下文不被旧副本覆盖 |
| A-04 | SQLite 写失败 → ring → DB 恢复；写成功但 prune 失败 | 查询完整且按 id 去重；重放不重复、不丢失，维护失败单独呈现 |
| A-05 | ring 溢出、DB 查询失败、重复重试、同时间戳、limit=0 / 超上限 | 丢失 / 查询限额 / 降级可见，排序和 limit 语义稳定，业务不中断且无日志递归 |
| A-06 | DELETE 失败、VACUUM 失败、localStorage 清理失败、clear 与 replay 并发 | 分 sink 与维护状态准确；已清记录不复活，新 generation 不误删 |
| A-07 | v1 历史数据、migration 中断、新版 DB 被旧应用读取 | 事务与兼容处理可预测；未知字段不伪造；回退不删库 |
| A-08 | TS / Rust / Pi 相同敏感 fixtures及重复采集 | 各低敏出口无凭据、完整路径、正文或图片；有界 UTF-8 / Unicode 输出 |
| B-01 | 第二实例、并行隔离实例、早期初始化失败 | 主实例 run-state 不被覆盖；不同数据目录互不归档 / 清理 |
| B-02 | 正常退出、退出请求取消或重复、资源清理失败、升级重启、watchdog、检查 CLI | 只有真实完成退出才 clean；检查 CLI 不污染主状态；无法确认时保持 unknown / unclean |
| B-03 | 主线程 panic、worker panic 后继续运行、kill / 无 crash report | 分类符合表格，不把 worker panic 或无 clean 标记等同应用崩溃 |
| B-04 | 状态损坏、只读目录、容量满、文件符号链接、清理失败、连续异常终止 | 不越界、不递归重试，应用可启动；unclean 归档仍受总预算；记录 coverage 与容量限制 |
| C-01 | 同一 snapshot 的复制与保存 | 语义内容与 schema 相同；选择文件取消无副作用；失败无假成功 |
| C-02 | 旧敏感样例、超长报告、不可用 native / DB | 二次投影有效；合法 JSON ≤ 2 MiB；来源缺失与省略数量可见 |
| C-03 | 设置页与异常运行提示 | 共用隐私说明与确认；提示去重；无需暴露私人日志即可导出 |
| C-04 | debug / release 开关、历史私人文件仍在磁盘 | release 禁止新增正文；普通导出与清理均不读取 / 打包私人 JSONL |
| C-05 | Windows / macOS WebView，既有关键业务回归 | 两平台支持路径可用；聊天、打开窗口、更新确认未因日志接线改变结果 |

### 检查命令与证据要求

- 迭代时运行诊断相关 Vitest、Rust 单测及 CLI 回归；Rust 使用 `cargo test --manifest-path src-tauri/Cargo.toml` 并根据变更选择过滤或全量。新生命周期集成用例由测试 harness 启动独立子进程。
- 现有测试落点：`src/diagnostics/local-diagnostics.test.ts`（含 copy / clear）、`diagnostics.rs` 内 tests、`diagnostics_database/tests.rs`、`ai/chat_diagnostics/tests.rs` 及 `ops/read-chat-diagnostics.test.mjs`；按需要扩展，不假定已存在独立 copy 测试文件。
- 提交前按根 `AGENTS.md` 运行 `npm test`、`npm run build`、`npm run docs:check`。多 Agent 共用主机时协调全量门禁，不并行争用；更新任务字段后先运行 `npm run docs:index`。
- UI 改动按 UI workflow 记录窗口尺寸、DPR、日期与观察结果；普通截图不入 Git。macOS / Windows 主机与隔离启动方式按实施时有效规范选择。
- 每阶段在本文记录 commit、平台、构建类型、命令、实际结果、故障注入方式和证据位置；不得读取真实聊天正文充当 fixtures。关键不可重放证据遵守 [material 保留规则](../../material/README.md#入库规则)。

## 10. 风险、回滚与长期回填

| 风险 | 控制与回滚条件 |
| --- | --- |
| 新字段扩大敏感采集 | 所有出口跑共享样例；发现泄漏先禁用受影响 producer / 导出并修复，不通过扩大私人日志开关解决 |
| 重放、锁或同步 IO 影响主业务 | 采用有界队列与可停重放，故障注入观察业务延迟；出现死锁或明显卡顿时回退重放机制，保留只读合并查询与 coverage |
| schema v2 影响旧版本回退 | 不自动降级 schema、不删除未知 DB；旧版若拒绝新版诊断库则显式降级，保留原文件。需要旧库时使用实施前的诊断库快照或另建可兼容库，不触及聊天 / 偏好数据库 |
| panic writer 自身失败或分类误报 | 与 DB 解耦、重入保护、预算与子进程验证；可停用提示层，保留受限证据和 unknown，不自动修复业务状态 |
| 新命令扩大文件访问权限 | 保存只接受受控报告和用户选择，配调用方白名单与负向测试；涉及 Tauri 权限或迁移的 PR 明示影响，维护者确认后合并 |

实施后按事实回填：

- [本机诊断架构](../../architecture/local-diagnostics.done.md)：事件契约、sink health、恢复 / 清理、运行生命周期、报告版本与容量；只写实际完成且已验证的阶段。
- [宿主与窗口边界](../../architecture/host-shell-windowing.done.md)：若增加命令、权限或退出处理，更新相应事实入口。
- [开发环境聊天日志](../../architecture/local-diagnostics.done.md#开发环境聊天日志)：公共 runId 的新落点及 CLI 兼容，保留私人正文隔离。
- 原调研保留外部事实与当时限制，只增加本任务链接；导航与看板只维护入口，不复制第二份开发计划。

## 11. 文档交付记录

- 2026-11-02：将 2026-11-01 的源码调研提升为本开发任务，核对当前核心代码并明确三阶段范围、目标合同、验收与回滚。当前没有实现代码、运行时故障注入或跨平台验收结果。
- 文档验证：独立只读源码复核及方案审阅完成；`npm run docs:index`、`npm run docs:check`、`git diff --check` 通过。本次仅修改文档，未运行应用测试 / 构建，未提交或推送；这些结果不代表上文实施验收通过。
- 2026-11-02 ~ 2026-11-03：A / B / C 三阶段实施完成并分别提交（A `cc8dc8f0`→`19f53d60`、B `3ac8ba07`、C `7850f83d`→`73c6ff75`）；[本机诊断架构](../../architecture/local-diagnostics.done.md) 已按事实回填事件契约 v2、sink health、运行生命周期证据与报告 v2 / 保存导出。macOS WebView 隔离验收证据见 C 阶段验证记录。
- 2026-11-03（追加）：Windows（Windows 验收主机）WebView 隔离验收与 Windows 全量测试门禁完成，含 Windows 平台辅助修复（`91b79bfd` 及后续）与 assistant Windows-only 测试编译修复；两平台验收齐备，任务由 `verifying/` 移入 `done/`。
