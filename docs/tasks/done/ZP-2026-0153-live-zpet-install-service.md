ID: ZP-2026-0153
Kind: feature
Priority: P1
Title: 桌宠包在线自动安装与统一安装服务
Owner: qzq
Created: 2026-10-27
Updated: 2026-10-29
Scope: suite-import, assistant-app-tools, native-install-jobs, external-client
Source: 维护者确认运行中安装方案，并明确 MVP 不做最终确认或导入操作控制
Depends-On: -
Related: docs/tasks/proposed/ZP-2026-0152-zpet-v2-package-assembly-convergence.md, docs/tasks/done/ZP-2026-0148-headless-zpet-importer.md, docs/KB/decisions/0010-live-zpet-install-without-confirmation.md

# 桌宠包在线自动安装与统一安装服务

## 当前交接摘要

2026-10-27：维护者确认统一在线安装方案，并明确取消最终安装确认，MVP 不建设导入审批或操作控制。方案已从[调研草案](../../draft/live-zpet-install-service.md)提升为本任务。目标、范围、契约和验收已明确。

目标流程：用户要求制作并安装，或提交已有包 → 应用自动校验并安装 → 套组库热刷新、原 AI 会话报告结果。全程不要求重启、手动找文件或点击最终确认；安装不切换当前桌宠。用户明确只生成文件、只检查、不安装的请求仍须遵守。

实现切片、自动化门禁与必需实机验收均已完成。本轮为控制台补上持久安装状态面，并在隔离 Mac Tauri WebView 中实际观察到校验、安装中和 terminal 结果；离开套组页再返回时活跃阶段仍然显示。另在默认 profile 使用已配置的 DeepSeek Flash 实际请求期间完成安装，确认 AI 回合继续完成。2026-10-28 的 macOS Apple Silicon 与 Windows x64 WebView 证据仍有效：Windows 已覆盖隐藏 main、回环 fixture、真实 DeepSeek 连续性、fixture 并发安装及隔离 profile 同时运行；Mac 已覆盖外部 CLI 基本提交及安装中强制终止 Tauri 宿主后由启动扫描恢复为单次 committed。双实例同时运行时的全局快捷键冲突已按隔离验收环境限制移出门禁（见[双实例快捷键判定](#双实例快捷键判定2026-10-28)）。用户已裁决的产品边界见 [ADR 0010](../../KB/decisions/0010-live-zpet-install-without-confirmation.md)。

## 目标、依赖与非目标

- 运行中的指定实例执行安装；控制台、聊天 Agent、Hatch 和外部客户端走同一服务。
- 安装任务独立于聊天回合、当前 suite 和可见窗口；原 AI 继续工作，客户端断连后结果仍可查询。
- 用户选择文件/目录或 Agent 递交产物就是本次安装入口；没有确认卡、信任勾选、awaiting-approval 状态或额外自动安装开关。预览是可选展示，不是前置操作。
- 合法包内 persona 与 lore 默认一并导入新套组，继续按既有字段白名单和内容净化规则处理；不引入凭据、私人记忆、工作空间、Skill 执行权限或套组外部访问授权。调用端不再维持不同的信任默认值。
- 接受现有 `.zpet`、`.zip` 和合法包目录；完整复用应用当前 canonical v2 解析/校验，不另写宽松解析器。
- 不依赖 0152 完成：可用合法 fixture / 已有包独立验收。0152 负责制作侧外部素材、槽位、provider 和统一 v2 工具入口，仍是独立 proposed 任务；未来按相同包契约联调。

非目标：在线覆盖已有套组、自动激活新宠、跨套组无缝接管 AI、重写全部 importer 为 Rust、通用本地 HTTP/MCP 控制服务、全局命令分发、新的权限管理页、客户端配对审批、正式发布、改动独立 z-pet-tool 仓库或为旧版客户端做兼容层。0148 离线脚本继续服务停机恢复，不增加在线强写入口。一般助理的外部文件/终端权限及生成费用控制不在本任务内全局重做，已经进入合法安装入口的包不会再弹导入审批。

## 当前事实与代码入口

| 入口 | 已核实事实 / 实施责任 |
| --- | --- |
| `src/assistant/assistant-app-tools.ts` | 当前聊天 runInstall 调用 importer、appendImportedSuite，preview 为内存 Map，journal/receipt 为 best-effort；抽出解析、计划、安装和结果逻辑，移除聊天窗口对安装事务的所有权。 |
| `src/console/suite-panel.ts`、`suite-package-actions.ts` | 当前控制台有独立安装和提交编排；改为提交同一 job，不能留下第二个执行器。 |
| `src-tauri/src/commands/assistant/inbox.rs`、`app_tools.rs` | 当前 inbox 归属 suite workspace，是被动目录；HostRequest 绑定活跃聊天，16 项限制计算全部目录，清理无生产调用；新安装 job 归属 app，不依赖这条聊天请求等待链。 |
| `src/suite/pet-suite-package-archive.ts`、`src/suite/pet-suite-package-source.ts`、`src/suite/pet-suite-package-bundle.ts`、`src/suite/pet-suite-package-import.ts` | 现有包解析/校验与资产安装复用点；包目录、zip、zpet 使用同一语义。 |
| `src/state/pet-preferences-service-operations.ts` | appendImportedSuite 追加到最新状态、保持 activeSuiteId；需让安装 operation 在冲突/恢复后仍关联稳定 suiteId 和实际提交结果。 |
| `src-tauri/src/commands/preferences/store.rs`、`src-tauri/src/commands/preferences/imports.rs`、`src-tauri/src/commands/app_data_assets.rs` | 原生 commit、journal、资产索引锁和原子落盘；这些锁是进程内互斥，不能让外部 Node 直接写 canonical/index。 |
| `src/bootstrap/main-pet-view.ts`、`src-tauri/src/platform/windowing.rs` | main WebView 在聊天打开时可隐藏，生命周期覆盖应用；承载唯一 TS 安装执行器，隐藏运行和重载需实测。 |
| `src-tauri/src/lib.rs`、`platform/single_instance.rs`、`ops/launch-dev-pet.mjs` | 已有第二实例 argv 与 profile identifier；唤醒传 requestId，目标核验不能依赖进程名。 |
| `src/chat/pet-chat-app.ts` | setCompanionIdentity 的 suiteChanged 分支会 cancelReply / stopActive；安装必须保持 active suite 不变。 |
| `ops/pi/app-tools.mjs`、`src/chat/pet-chat-assistant-controller.ts`、bundled `hatch-pet` / `zpet-guide` | 仍描述预览指纹、安装确认与信任勾选；实现时同步工具 schema、指引、失败语义及 UI。 |

上述为 2026-10-27 静态核查结果，不代表本任务在线服务已实现。

## 已确定的实现方案

```mermaid
flowchart LR
  A[控制台 / 内置 AI / Hatch] --> J[原生安装 job]
  B[外部客户端] --> Q[持久投递与实例核验]
  Q --> J
  J --> V[自动校验与安装计划]
  V --> E[main 唯一执行器]
  E --> C[资产安装与 canonical 提交]
  C --> R[热刷新 / 持久回执 / 结果展示]
```

### 1. 应用拥有任务与写入

- 原生 `PackageInstallJobStore`（建议名）管理输入快照、operation、状态、执行身份与结果；TS `PackageInstallService`（建议名）复用现有包逻辑。主应用是 canonical 与 asset index 的唯一在线写方。
- job 使用 app-scoped 根目录，和 `assistant/<suite>/workspace/inbox` 分离；source suite/conversation 只作为可选结果路由信息，在创建时捕获，不按当前 active suite 重解释。
- 原生完成 job 持久化后才返回 accepted；调用方保存 operationId，后续查询无需活跃 AI 回合。关闭聊天或停止模型等待不撤销已接受安装；应用退出会停止执行，下次启动先对账再恢复。
- main 注册 readiness 与唯一执行身份，原生调度同一实例串行安装；控制台/聊天只投影状态，不各自再次执行。原生启动扫描、投递唤醒与低频兜底扫描负责发现请求，不靠隐藏页面定时器保证任务送达。
- 默认不增加独立执行窗口；若 macOS/Windows 隐藏 main 的真实 WebView 验收表明无法稳定执行，则在本任务记录证据后替换为最小专用执行宿主，保留同一服务契约，不引入新产品选择或网络后台服务。
- 不能因等待超时就把仍可能恢复的 executor 任务重派。重载/崩溃恢复前须确认旧执行器终止、其已发出的 native 副作用已经完成或拒绝，再对账。若无法满足，原生副作用调用必须带 execution epoch 并拒绝旧代次；不能用单次 CAS 代替整段执行所有权。

### 2. 外部投递与实例发现

- 原生发布协议版本、实例会话 ID、identifier/profile、有限投递和结果查询位置的实例描述；不发布凭据或完整应用状态。客户端必须指定实例并核验身份，不能用同名进程或最后启动实例猜测。
- 外部只向投递区写 payload 和 request ready marker，不能写内部 job、canonical、asset index 或成功回执。宿主按既有文件类型/路径/大小限制接收不可变快照，重新计算 hash 后排队；目录输入使用确定性路径+内容摘要。
- 在写完 payload 后原子发布 ready marker；未完成或损坏投递不安装。唤醒只是加速提示，丢失可由扫描恢复。外部同用户客户端可直接提交，不增加配对、审批或信任管理流程；操作系统文件权限与现有包结构校验继续生效。
- 第一版外部工具放主仓库 `ops/install-zpet.mjs`，注册 `ops:install-zpet`；不与独立工具链现有 `zpet` CLI 抢命名。约定 `instances --json`、`install <path> --instance <id> [--operation-id <id>] [--wait] --json`、`status <operation-id> --instance <id> --json` 三类操作。它们是待实现命令，不是现有能力。
- 缺省生成新的 operationId 并返回；重试必须复用已有 operationId。`--wait` 超时返回 pending 和原身份，不是失败；退出等待不取消 job。无匹配运行实例返回 `instance-unavailable`，不启动猜测的 profile、不退回离线改数据。
- 对已运行实例优先复用单实例 argv 传 requestId；只有目标 identifier/profile 可核实一致才发送。否则保留持久投递并由原生扫描处理，不为唤醒误启另一个实例。

### 3. 自动校验、内容策略与并发

- install 一步完成读取、校验、生成计划和排队；不要求 caller 先调用 preview，也不要求外部提供 previewFingerprint。inspect/preview 如保留，只是可选只读摘要。
- 安装服务内部显式采用统一内容策略：persona/lore 导入开，继续 sanitize 和既有私密字段剥离；所有入口结果一致。不新增人格/lore 信任勾选或按来源分支的默认值。
- 自动安装只消费明确提交的 payload，不扫描用户任意目录或自动下载链接，也不执行包内脚本。仅生成文件/只读检查路径不提交安装 job。
- 包内容或计划校验失败返回具体原因；没有人工放行损坏包的旁路。格式校验是完整性要求，不是操作审批。
- preferences revision 变化由内部重新读取、重算和既有 CAS 有界重试处理，不要求用户重新确认；重试仍使用同一 operation、suiteId 和独立资产命名空间。冲突耗尽返回可重试结果。名称冲突可按现有规则改显示名，不能改变安装操作身份。
- 结果必须区分 accepted / pending / committed / failed，AI 仅在 committed 后报告“安装完成”，不得把投递成功当成安装成功。

### 4. 幂等、恢复与清理

- 固定映射 `operationId → payloadSha256 + 内容策略版本 + plannedSuiteId + packageInstanceId`，在副作用之前持久化；同 ID 同输入查询/重试复用原操作，不同输入返回 identity mismatch。用户再次执行导入产生新 operation，可合法创建副本。
- 每个 operation 独立资产命名空间；同包不同 operation 不能互相覆盖资源。重试和恢复不得每次生成新 suiteId，发生身份冲突应明确失败或在无副作用时重新计划，不能提交后靠猜测找套组。
- 状态最小集合：received → validating → queued → installing → committed / failed。没有 awaiting-approval/rejected 审批分支；同 operation 可重试失败在 job 内更新 attempt，不制造副本。
- canonical commit 是安装完成事实。其持久提交证据必须包含或可可靠关联 operationId、实际 suiteId 和 committed revision；恢复能识别“已提交但 job/receipt 尚未更新”。不能只依赖现有 256 条滚动 mutation receipt，回执淘汰后仍要能对账；实现需补与安装生命周期一致的持久关联，并在契约测试中覆盖。
- journal、资产清单和计划是恢复依据，不能全部 best-effort；在不可恢复的持久记录写入失败时禁止开启下一段副作用。commit 前失败只清理本 operation 未被已提交套组引用的资源；commit 后通知/回执失败只补结果，不回滚已安装套组。
- 成功结果含 operationId、requestId、payloadSha256、suiteId、suiteName、committedRevision、实际导入的内容摘要；重复查询返回同一结果。
- 首期最多 16 个非终态任务，终态不占排队名额。成功/终态失败且不需要恢复的 payload 可清理；失败重试需要重新投递时明确返回该原因并要求相同 hash。低体积 operation/结果关联随应用数据保留，不为 MVP 新增定期淘汰协议；未来清理不能让旧 ID 静默重新安装。
- 历史回执仍在但套组已被用户删除时返回原提交事实与当前缺失状态，不因查询或重放偷偷重新创建。

### 5. 入口与结果呈现

- 控制台：选择文件/目录后直接提交，展示进度和结果；移除最终安装按钮及人格/lore 信任确认，保留文件选择本身。
- 内置 AI：`suite_package_install` 变为自动宿主 job 调用；提供路径时的 select/deliver 不再额外弹安装路径确认，缺少输入时才调用文件选择器。生产工具不要求模型拼 previewFingerprint。
- Hatch：用户要求制作并安装时，完成包经同一服务自动入库；已有 `pet_hatch_prepare_install` 可作为投递适配，不能另开手动安装流程。只制作文件的请求保留产物而不提交。
- UI 展示预览、名称、素材/动作和内容摘要都不阻塞安装。聊天关闭后可从控制台结果或客户端 status 查到；不新增单独安装管理中心。
- 安装不调用 setActiveSuiteId，不改当前 AI 人格和会话。切换保留独立用户动作；本任务不设计切换审批，也不把新宠预览实现为切换 active suite。
- app tools capability、workflow 文案、worker/native/TS schema、bundled Skill 和相关测试统一更新；只去掉界面按钮但保留 native confirm 分类不算完成。安装仍标为有副作用，不因免确认而误标 read-only。同步 hatch-pet 的 generation-and-install 与 character-context reference 中安装确认措辞，保持 ADR 0008 的研究 sidecar 非机器输入边界。

## 分步实施

### 1. 安装事务与共享服务

- [x] 定义 job/request/result 契约、操作身份与持久提交关联，建立隔离目录 fixture。
- [x] 抽出 TS 解析/计划/安装服务；统一 persona/lore、稳定 suiteId 和每 operation 资产空间。
- [x] 接入 journal、canonical commit 结果、回执补写、失败回收与同 ID 重试。

### 2. 常驻执行与各入口收敛

- [x] main 注册执行器，原生负责串行调度、唤醒、恢复与实例信息。
- [x] 控制台、AI/Hatch 全部提交统一服务；删除导入确认卡、信任勾选及 preview 强制前置契约，保留可选摘要。
- [x] 增加外部客户端 instances/install/status、目标实例核验和 JSON 回执。
- [x] 接入 revision / registry 热刷新及各入口结果展示，更新 bundled Skill 和 ops 说明。

### 3. 验证与事实回填

- [x] 完成真实 DeepSeek 生成期间并发安装，以及状态面在真实 Tauri WebView 中的阶段展示、离开后恢复和安装期间不切断 AI；证据见下节。
- [x] 运行 `npm test`、`npm run build`、`npm run docs:check`、`git diff --check` 及受影响 Rust 测试。
- [x] 按 UI 工作流核对安装进度/结果面；完成状态行、轮询 / 事件刷新、重新进入恢复及三档浏览器布局检查，并以真实 Tauri WebView 验收补齐。受影响 Hatch 架构与产品文档已回填。

提交 PR 时说明新增原生 caller 边界、去掉确认的已接受决策、持久结果结构和回滚方法；不重新请求产品层安装确认裁决。

## 验收矩阵

| 场景 | 必须满足 |
| --- | --- |
| 原 AI 正在工作时安装另一宠 | 原 PID、active suite 和 AI 轮次不因安装中断；无需控制台打开，新宠入库并可解析所有资产。 |
| 三类入口 / 三类载体 | 控制台、内置 AI/Hatch、外部 CLI 均走同一服务；zpet/zip/目录结果一致，不弹最终确认。 |
| approval / full 与内容 | 安装在两种模式都无二次审批；persona/lore 默认完整导入新 suite，既有私密字段剥离继续成立；不扩大其他工具权限。 |
| 不安装意图 / 只预览 | 不产生 job、canonical 或资产副作用；只预览不能切 active suite。 |
| 无 preview / 并发编辑 | 一步 install 成功；过期 preview 不是阻断条件；其他设置不丢失，冲突处理保持同一 operation。 |
| 重试与副本 | 同 operation 重试/断连不追加；新 operation 可创建同包副本且资产相互独立。 |
| 响应丢失 / 回执窗口滚动 | commit 后模拟 job 写失败，经过超过 256 次其他提交仍能对账 suiteId/revision；不误删、不重装。 |
| 窗口与执行器生命周期 | 关闭聊天/控制台、隐藏 main 后已接受任务继续；执行器中断或应用崩溃后安全对账；超时不产生双执行器写入。 |
| 实例隔离 | 正式版和隔离 profile 同时运行只写显式目标；失效实例描述不误投或误启动。全局快捷键不要求在两个实例间共存，注册失败只须降级并留诊断（见[双实例快捷键判定](#双实例快捷键判定2026-10-28)）。 |
| 失败和投递不完整 | 无 ready marker/hash 错/格式非法/磁盘失败不生成半成品 suite；旧套组与旧资产不受破坏。 |
| 队列和资源 | 连续超过 16 次安装正常，终态不挤占名额；payload 清理后结果仍可查，同 ID 不重新安装。 |
| 安装后用户删除套组 | status 如实返回已提交但当前套组不存在，重放不会偷偷恢复。 |

默认验收 WebView，DComp 不作为门禁。macOS Apple Silicon 完成完整场景；Windows x64 至少覆盖外部投递/中文空格路径、目标实例、隐藏执行、不中断 AI、重试与恢复关键流程。未验证的平台如实登记，不能只凭单元测试宣称跨平台完成。普通截图留本地，任务记录构建版本、profile、操作/回执和观测结论，不提交私有包。

## 风险、回滚与长期回填

- 去掉安装确认后，已接入入口提交的合法包会自动增加新套组；这是维护者接受的 MVP 行为。输入解析与实例核验仍保留，不建设替代审批体系。
- TS 执行器可能被隐藏 WebView 节流；须原生调度并真实验证，不能把浏览器可见窗口测试当宿主生命周期证据。
- canonical 与资产跨文件提交不是一次数据库事务；以 journal/稳定身份/提交证据完成恢复，尤其覆盖提交成功而结果丢失的窗口。
- 回滚时先暂停接收新 job、排空或明确登记未完成项，保留 committed 关联与日志；恢复旧导入入口不能删掉已安装套组或重放未识别请求。涉及在用状态结构升级时依 ADR 0009 先备份并验证回读。
- 产品规则以 ADR 0010 与桌宠套组产品说明为准；实施后回填 assistant workspace、preferences-state、package/asset-store、Hatch pipeline 架构与入口指引。0148 原有停机边界不变。

## 实施记录（2026-10-27）

实现切片已落地，任务转入 `verifying/` 等待真机验收。本轮改动：

- 原生：新增 `src-tauri/src/commands/install_jobs.rs`（app-scoped `install-jobs/`，状态机 `received → validating → queued → installing → committed|failed`，最多 16 个非终态任务、attempt 上限 3、执行器 epoch 校验、外部 drop 投递与 ready marker、启动对账、投递唤醒），注册 7 个安装命令与 `suite_package_source_kind`；`preferences_commit` 在 `committed` / `already-committed` 后追加安装证据 `install-jobs/evidence/<operationId>.json`；单实例回调支持 `--install-wake`；契约文件新增 `install-jobs`（main/pet-console/pet-chat/pet-lab）与 `install-executor`（main）两组。
- TS：新增 `src/suite/pet-install-job-client.ts`、`src/suite/pet-suite-package-install-service.ts`（统一内容策略、首个副作用前必写 journal、commit 后只补结果、失败回收本 operation 未引用资产、稳定 suiteId/packageInstanceId）、`src/pet-app/install-executor.ts`（`main` 唯一执行器）。
- 入口收敛：控制台三个导入按钮直接提交 job 并靠 revision 事件刷新；`suite_package_install` 改为 auto 工具，返回值 `{ok,code,operationId,requestId,status,suiteId,suiteName,assetCount}`，只有 `committed` 才写 installed 回执；聊天删除安装确认卡与 persona/lore 信任勾选；Hatch lab 走 `installHatchTask`；新增外部 CLI `ops/install-zpet.mjs`（`instances` / `install` / `status`，实例核验 + 持久投递 + `--wait` 超时返回 pending），注册 `npm run ops:install-zpet`。
- 文案：`ops/pi` worker 契约与 README、bundled `hatch-pet` / `zpet-guide` 参考文档同步去掉确认与 fingerprint，改为 `committed` / `pending` / `failed` 语义。

## 真机实测记录（2026-10-28）

macOS Apple Silicon / WebView 隔离实例完成一轮真实外部 CLI 安装：

- 启动：`npm run dev:pet:agent -- --open-chat`；identifier `com.qzq.zpet.agent.53441d718b`，动态端口 `1421`。
- 载体：合法 v2 `.zpet` fixture，路径含中文与空格；payload 974 bytes，SHA-256 `21a5b9c41d361c10f2169d5303a0071cad1d417679a588a8e79dc1b3119d463f`。
- 入口：`instances --json` 发现并核验运行实例；`install <path> --instance <instanceId> --wait --json` 返回 `committed`；随后 `status` 独立查询仍为 `committed`。
- 结果：suite `Live Install 中文 Pet`，suiteId `ext-80420f2f4d00fa35`，1 个资产，committed revision `1`，attempt `1`。
- 幂等：复用 operation `op-mvrio1ww-82003814011b` 重试，返回同一 suiteId/revision，未追加副本。
- 关联与激活：该 operationId 同时出现在 `install-jobs/jobs`、`install-jobs/evidence` 和 preferences receipt；`activeSuiteId` 保持 `default-suite`。
- 首轮发现并修复一个契约缺口：原生 descriptor 实际位于 `install-jobs/instance.json` / `instance-id`，CLI 曾按 AppLocalData 根目录读取导致 `instances` 为空；CLI 已改为读取实际 app-scoped job 根，并增加回归测试。另发现 `appendImportedSuite` 未转发 operationId，已修复并增加回归测试。

macOS 该轮未覆盖隐藏/最小化 main 生命周期、AI 正在工作时不中断、DComp、Windows x64、多实例 profile 隔离和控制台视觉验收；任务继续保持 `verifying`，不能据此宣称全矩阵完成。

自动化验证（本机 macOS Apple Silicon）：`npm test` 377 文件 / 5265 通过 / 1 跳过、`npx tsc --noEmit`、`npm run build`、`cargo test`（526 通过 / 7 忽略）、`npm run docs:check`、`git diff --check` 全部通过。

Windows x64 / WebView 隔离实例复测（profile `qa0153`，identifier `com.qzq.zpet.qa0153.3532b1c193`，instanceId `instance-724bf6841589305c`，端口 `1421`）：

- 首轮 `.zpet` / `.zip` / 目录投递均在 job 执行时失败。隔离实例诊断确认 `read_suite_package_file` 对 payload 快照返回 `path-not-authorized`；Windows canonical path 的 `\\?\` 前缀使原实现拿 canonical payload 与非 canonical job root 比较失败。修复 `verify_job_payload_path`：先 canonicalize root 和 candidate 再比较，并新增 Windows 原生回归测试。`cargo test install_jobs`：12 passed。
- 修复后新 operation `qa0153-capture` 经外部 CLI 将中文空格路径 `.zpet` 提交为 `committed`：payload 306,008 bytes，SHA-256 `7890684d7ecdc1c445005e03ace69db519da873887859178b70e24fc9ea1b3d2`，suiteId `ext-6083ffcdc4aadf6e`，revision `1`，1 asset。
- 同一 fixture 的 `.zip`（operation `win-zip-28b`，revision `6`）、合法包目录（`win-dir-28b`，revision `7`）与 `.zpet`（`win-zpet-28b`，revision `8`）均成功提交。`win-zpet-28b` 重复安装与独立 `status` 查询均返回相同 suiteId `ext-e0bd3cc7874d98e9`、revision `8`、attempt `1`；preferences 的 `suiteLibrary.activeSuiteId` 保持 `default-suite`。
- 非法包 `win-invalid-28b` 以 `invalid-manifest` 失败，未生成 suite。另发现 CLI 对已存在的 operation ID 不同 payload 会返回旧的 committed 状态，且可能覆盖尚未处理的 drop。修正后 CLI 在发布前比对原 job 的 hash/size/source kind/计划身份，并保护 ready drop；用 `win-zpet-28b` 配合非法包复测返回 `operation-identity-mismatch`，未改变已提交结果。新增 CLI 回归测试覆盖该拒绝和 ready drop 不被覆盖。
- 模拟投递时不触发 wake 后，关闭并重启隔离应用；启动扫描将 `win-lostwake-28a` 自动恢复为 `committed`（revision `5`），随后外部 `status` 可查询。所有写入仅位于该隔离 profile。
- 隐藏 main 实测：关闭聊天窗口后用 `Ctrl+Alt+P` 隐藏桌宠主窗，再提交 `qa0153-hidden-20261028`；job 最终 `committed`，suite `ext-1d56f05551fbf2a7`、revision `9`、attempt `1`，提交期间实例进程仍运行。该桌宠主窗提供隐藏操作而无最小化 chrome，因此这是隐藏验收，不记作最小化验收。
- AI 请求链路与上下文：隔离 profile 的无鉴权 `127.0.0.1` loopback fixture 模型探测成功，界面显示两轮合成固定回复；第二轮请求携带同会话历史、stream/tools 开启且 `droppedObservations=0`。在第二轮生成期间提交 operation `qa0153-ai-running-install-20261028`，最终 `committed`、revision `11`；两轮回复完整显示，当前桌宠仍为「猫娘小Z」，新套组只进入列表。这只验证协议、上下文传送和流式 UI，不代表真实模型语义。
- 真实模型语义连续性：在默认 profile 使用既有 DeepSeek Flash 配置与本机凭据完成两轮真实服务请求；诊断记录 backend `pi`、model `deepseek-flash`，两次 outcome 均为 `completed`。模型第一轮按提示精确回复“DeepSeek Windows 实测正常”；第二轮正确复述该句，并给出与安装提交状态、套组信息及不自动激活相符的验收建议。以同一会话可见消息核对语义连续性。诊断正文有省略标记；此轮会产生少量真实服务用量。
- 真实模型测试时的独立 CLI 安装：测试期间另提交合法 `.zpet`，operation `qa0153-real-ai-concurrent-20261028` 返回 `committed`，status 再查一致，suite `ext-7ac2e7d014bb181b`、revision `2`、1 asset；默认 `activeSuiteId` 保持 `default-suite`。核对诊断时间戳后确认安装提交晚于模型回合完成，因此本项不证明真实模型生成中并发安装。
- 控制台视觉验收：通过「管理套组 → 导入文件」和 Windows 文件选择器导入同一 `.zpet`，控制台列表新增「Windows 实测 Pet（9）」，显示 3 张图片、1 个动作组；当前套组仍为「猫娘小Z」。job `op-mvrmybwz61fa2bf862a04fe9` 返回 `committed`，suiteId `suite-24f0efd5-f5e4-4e44-9ab7-35bbeb22d6eb`、revision `10`、attempt `1`。已确认导入后的结果列表和摘要可见；逐步进度状态面未单独截取/验收。
- 顺序 profile 隔离：A=`qa0153` / `instance-724bf6841589305c`，B=`qa0153-other` / `instance-aee85836ef3c88d5`，identifier 与 AppLocalData 根各自不同。B 对同一 fixture 另行提交 `qa0153-other-isolation-20261028`，返回 `committed`、suite `ext-46a330ce13a75d89`、revision `1`；B 上查询 A 的隐藏任务、A 恢复运行后查询 B 的任务都返回 `job-not-found`，A 自身仍可读到隐藏任务 committed revision `9`。
- profile 同时运行隔离：给 B 配置独立 `CARGO_TARGET_DIR` 和端口 `1422` 后，A=`instance-724bf6841589305c`、B=`instance-aee85836ef3c88d5` 两个 WebView 进程同时运行；A 的 `qa0153-ai-running-install-20261028` 与 B 的 `qa0153-profileB-live-20261028` 均提交为 `committed`。交叉查询另一 profile 的 operation 均返回 `job-not-found`，`instances` 显示不同 identifier、AppLocalData 与 PID。B 启动时 Windows 全局快捷键 `Alt+Ctrl+P` / `Ctrl+Shift+Space` 已被 A 占用并注册失败；双实例核心安装隔离通过，注册失败的降级行为与门禁处置见下节判定。此前共用 Rust target 的启动尝试因 Windows 文件占用失败，不再作为并发验收结论。

Windows 定向验证：`npm run build`、更新后 `npm run docs:check`、`cargo test install_jobs` 通过；`ops/install-zpet.test.mjs` 31 passed、1 skipped（文件 symlink 创建能力探测失败，机器未开放普通用户 symlink 权限）。全量 `npm test` 串行重跑通过：376 文件 passed、1 skipped，5247 passed、21 skipped。首次与构建并行时有字符上下文边界测试超时；该文件单独重跑 14/14 通过。

验收已覆盖 Windows 中文/空格路径、三类包载体、重试与启动扫描恢复、隐藏 main 执行、loopback 与真实 DeepSeek 请求、真实模型语义连续性、fixture 和真实 DeepSeek 生成期间并发安装、双 profile 同时运行及安装任务隔离、控制台安装后结果展示，以及 Mac 隔离 profile 进程崩溃恢复。新控制台状态面已完成真实 Tauri WebView 阶段、离开后返回及 terminal 刷新的实机验收。双实例快捷键冲突按下节判定移出门禁；DComp 按项目门禁不要求验收。无剩余必需验收项。

## 双实例快捷键判定（2026-10-28）

2026-10-28 维护者根据本轮验收反馈确认：双实例同时运行时的全局快捷键冲突**不列入验收门禁**，也不为多实例并行设计快捷键共存方案。

- 事实：`CommandOrControl+Alt+P`（系统存在感切换）与 `CommandOrControl+Shift+Space`（快捷输入）经 `app.global_shortcut()` 注册为系统级独占快捷键（`src-tauri/src/platform/shortcuts.rs`）。两个实例并行时后启动者注册失败，只写 `system-presence-shortcut-register` / `quick-input-shortcut-register` warn 诊断与 eprintln，启动、安装隔离、桌宠和聊天继续（`src-tauri/src/lib.rs`）。可见后果是按键由先启动实例响应，而不是本实例崩溃或功能损坏。
- 依据：产品运行态是单实例。同 identifier 的第二进程由 `tauri-plugin-single-instance` 转发 argv 后退出，`docs/development/deferred/system-presence-entry-roadmap.md` 把多实例列为非目标；可并行的只有按 profile 与 checkout 路径派生 identifier 的隔离 dev 实例（`ops/launch-dev-pet.mjs`），属开发/QA 通道而非用户路径。因此单实例真实路径上不产生该冲突，无需在任务内补验收。
- 保留边界：若将来发布不同 identifier 的并行通道（例如 beta 与 stable 同时安装并运行），快捷键共存会成为真实产品问题，须重新决策（非主实例不注册，或按通道分配组合），不能沿用本条判定。

## 控制台安装状态面（2026-10-29）

发现控制台导入在等待 20 秒后把 native job 的 `pending` 结果映射为 `failed/install-pending`，且没有持久阶段展示。本轮将提交等待改为立即返回，并在套组 workspace status slot 显示真实 `received / validating / queued / installing` 阶段；通过 native changed 事件和持久 status 查询刷新，重新进入套组页时从 active job 列表恢复，terminal 结果才发送成功 / 失败通知。Hatch Lab 同步将 accepted pending 显示为后台处理，不再报失败。复核后另外修复了重复 live-region 播报和并发恢复时 interval 遗漏清理，并补入重新进入恢复 / 单 timer 的回归测试。

- 自动化：`npx vitest run src/console/suite-panel.test.ts src/console/suite-package-actions.test.ts src/lab/app.test.ts`，69 passed；`npx tsc --noEmit` 通过。
- 本轮全量收尾检查：`npm test` 377 files / 5268 passed / 1 skipped；`npm run build`、`npm run docs:check`、`git diff --check` 通过；`cargo test --manifest-path src-tauri/Cargo.toml install_jobs` 11 passed。
- 浏览器布局检查：`http://127.0.0.1:1420/?view=console&section=suite`，DPR 2；`1100x760`、`820x620`、`560x420` 均无页面横向溢出，状态行内容完整可换行。为隔离检查样式，状态数据由浏览器内临时合成，不是 native job / Tauri WebView 实测；临时截图已清理。
- 隔离 Mac WebView profile `instance-eb49163933d469e7`：合法 `.zpet` 测试包（51,381,980 bytes，7 assets）在 operation `op-0153-crash-recovery-20261029` 到达 `installing` 后强制终止唯一目标 PID `18735`。重启后的 PID `26589` 启动扫描使同 operation 成为 `committed`，`attempt=2`、suiteId `ext-a9b275c86b1c2e57`、revision `1`、7 assets；重复 status 查询仍返回同一结果。期间只有隔离 profile 写入。
- 新增回归覆盖 active-job hydration、`received / queued / installing` 状态文案和单轮询 timer。默认 profile 使用 `openai-compatible / deepseek / deepseek-flash`；真实请求 `chat-3917b588-5219-4f13-87cc-97e58b694cce` 于 `2026-10-29T10:34:17.808Z` 开始、`10:34:46.699Z` 完成，outcome `completed`。该请求进行期间，operation `op-0153-deepseek-overlap-20261029` 于 `10:34:18.273Z` 创建，并于 `10:34:18.535Z` 提交为 `committed`，attempt `1`、suiteId `ext-8d8c7ffb581653b7`、revision `62`、1 asset；时间区间重叠，独立 CLI status 与诊断事件核对一致。测试输入为虚构故事文本，没有把聊天诊断正文用于计时。
- 隔离 Mac Tauri WebView profile `instance-eb49163933d469e7`：控制台文件选择器导入测试包，operation `op-mvtf52zqa9706de070da4cc5`（51,381,821 bytes）期间，真实界面显示“正在校验桌宠包”，最终列表与成功通知刷新。随后 operation `op-mvtf832nb1ec0fa895514b92` 导入 67,110,591 bytes、8 assets；界面显示“正在安装素材并加入套组”，切换到“桌宠属性”再返回“桌宠套组”后该活跃状态仍显示。任务最终 `committed`，suiteId `suite-8b9d30ac-b6ba-4979-a431-f6652cb52cde`，revision `5`，attempt `1`；控制台列表出现新套组并显示“当前桌宠未切换”。

## 本次计划交付（初次 ready 记录）

2026-10-27：用户确认方案并要求 ready；记录无最终确认的产品决定，完成实现切片、依赖和验收定义。独立只读方案复核未发现开工阻断，未引入替代审批。`npm run docs:index` 已生成任务看板，`npm run docs:check` 与 `git diff --check` 通过。本轮仅修改文档，未运行 `npm test` / `npm run build`；功能实现、真机验收、提交与推送均未执行，不能将文档校验视为功能已实现。
