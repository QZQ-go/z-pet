ID: ZP-2026-0155
Kind: feature
Priority: P1
Title: 桌宠管理 CLI 首版：查询、安装、切换与删除
Owner: qzq
Created: 2026-10-31
Updated: 2026-11-01
Scope: external-client, suite-management, main-executor, preferences-lifecycle
Source: 用户接受轻量桌宠管理 CLI 方向，并要求形成开发文档
Depends-On: ZP-2026-0153（已完成）；ZP-2026-0154 阶段 A 的删除生命周期基础（仅删除交付依赖）
Related: docs/tasks/done/ZP-2026-0154-assistant-space-management-v1.md, docs/architecture/assets/pet-suite-package-and-asset-store.done.md, docs/architecture/state/preferences-state.done.md

# 桌宠管理 CLI 首版：查询、安装、切换与删除

## 当前交接摘要

2026-11-01：Windows WebView 矩阵在 magic 实测通过，任务转 `done/`。此前一轮误用 QZQ-BRO（娱乐机，违反私人设备分工）且该机随后失联，未取得任何 Windows 证据；改按约定在 magic 完成全部验收（查 / 装 / 切 / 删 / 幂等 / stale 拒绝 / 真实重启持久化 / 空间保全 / reparse point 防护 / 双根与资源管理器核验，证据见阶段 D 清单）。Windows 环境发现：SSH（Session 0）spawn 的 `--install-wake` 第二实例因会话隔离无法唤醒 Session 1 桌面实例，用「Run only when user is logged on」计划任务在 Session 1 触发即可——环境事实，非产品缺陷。magic 验收现场已清理；QZQ-BRO 遗留物待其下次开机清理。

2026-11-01：阶段 A–D 全部实施完成，任务转入 `verifying/`。四笔阶段提交：A 契约与 façade（825dfbd6）、B 原生通道 / main 执行器 / CLI（1435c9cf）、C 切换删除闭环与 0154-A 空间身份保全切片（c0c1f6e3）、D macOS 隔离实例端到端验收与文档收尾（c0456523）。macOS WebView 端到端矩阵已实测通过（查 / 装 / 切 / 删 / 查、幂等重试、严格 revision、空间保全、两次重启持久化），证据见阶段 D 清单。

2026-11-01：开工。任务移入 `doing/`，在独立工作树 `.worktrees/zp-2026-0155-pet-management-cli`（分支 `zp-2026-0155-pet-management-cli`）实施。分四个阶段提交：A 契约与套组管理 façade（含提交结果携带 committedRevision 的小幅扩展）；B 原生窄管理通道、main 管理执行器与 `ops:pet-control` 查询/安装兼容；C 切换与删除闭环（含 0154-A 删除依赖切片：canonical 提交边界的助理空间身份保全、任务启动防护与双根探测）；D 集成验收与文档收尾。0154 自身仍位于 `ready/`，其 UI 阶段不受本任务影响。

2026-10-31：用户确认按“轻量管理 CLI，先把查、装、切、删做完整”的方向形成开发文档。本任务位于 `ready/`，当前仅完成调查和实施计划，尚未新增命令或修改运行时代码。用户确认的是首版方向和范围，下文模块拆分、命令拼写与协议字段是实施方案，不是已存在的接口。

目标是让外部 Agent 在应用运行时完成“找到目标实例 → 查看已有桌宠 → 安装新包 → 切换验证 → 删除不再需要的套组 → 查询真实结果”，替代停应用、运行临时脚本、重启的日常操作。

下一步：在 Windows 实机完成隔离 WebView 端到端矩阵（双根、中文 / 空格路径、reparse point 防护）后回填证据并转 `done/`；在此之前删除 / 切换能力已可用，Windows 侧验证不阻塞日常使用。

## 目标与首版边界

| 首版包含 | 后续按需追加，不作为本任务门禁 | 本轮不做 |
| --- | --- | --- |
| 显式选择运行中的稳定版 / 开发版 / 隔离版实例 | 重命名、复制、导出套组 | 自动启动、终止或重启应用，多设备远程控制 |
| 查询套组列表、当前套组与单个套组摘要 | 面向具体客户端的 MCP 薄封装 | HTTP 服务、独立守护进程、通用 RPC 平台 |
| 复用现有在线安装与安装结果查询 | 批量操作及专门的恢复工具 | 全 preferences patch、任意 Tauri invoke / shell / 路径执行 |
| 显式切换、删除预览、单个套组在线删除 | 独立的资产回收和资料清理方案 | 窗口移动 / 缩放、动作遥控、AI 设置与凭据管理 |
| 可重读的操作结果、冲突与失败分型 | 内置聊天助手的删除工具及其授权设计 | 永久删除聊天 / 空间、素材 GC、替用户批准聊天请求 |

“完整”指套组管理流程完整，不要求控制应用的每一项功能。工具由 z-pet 主仓库维护；外部 z-pet-tool 继续负责 authoring 和打包，通过 `.zpet` 交付，不引入运行时管理依赖。首版提供仓库内 Node CLI，不新增独立 npm 包、全局安装器或安装包分发体系。

## 当前事实与复用入口

以下为 2026-10-31 源码核对结果，不把计划当作实现。

| 当前入口 | 已有能力 / 限制 | 本任务处理 |
| --- | --- | --- |
| `ops/install-zpet.mjs`、`ops/install-zpet.test.mjs` | 只有 `instances / install / status`；实例识别、在线投递、幂等安装和 JSON 回执已实现 | 复用客户端库与安装协议，保留旧命令兼容 |
| `src-tauri/src/commands/install_jobs.rs`、`src-tauri/src/platform/single_instance.rs` | 应用发布实例描述；外部投递后用安装专用 wake 唤醒 | 复用定位与投递模式，管理通道由运行中的应用扫描，不把删除伪装成安装包 |
| `src/pet-app/install-executor.ts`、`src/suite/pet-suite-package-install-service.ts` | main WebView 执行安装；聊天 / 控制台关闭不取消 job | 增加 main 管理执行器，复用生命周期装配，不重构全部安装队列 |
| `src/state/pet-preferences-service-operations.ts` | UI 已支持切换和在线删除；删除当前宠回落到剩余第一只，最后一只不可删 | 复用领域操作；补明确结果、外部 operationId 和提交前置条件 |
| `src/state/pet-preferences-repository-service.ts`、原生 `commands/preferences/store.rs` | CAS、revision、last-good、原子替换和 mutation 回执 | 保持 canonical 唯一写入边界，补管理操作结果对账 |
| `src-tauri/src/commands/assistant/app_tools.rs`、`src/assistant/assistant-app-tools.ts` | 内置助手已有 `suite_list`、安装和经确认卡执行的 `suite_activate`；无删除工具 | 保持现有授权；外部 CLI 不借用聊天 HostRequest 或伪造 owner |
| 原生 `commands/preferences.rs` 的 `suite_library` | 当前最多投影 128 项，读取不可用不能完整表达 | 提供完整 / 分页且携带 revision、可用状态的管理查询 |
| `src/console/suite-panel.ts`、`panels.ts` | 已有删除 UI，调用共享 operations | 维持相同删除语义；本任务不新建管理界面 |
| `ops/import-zpet.mjs` | 停机离线恢复通道 | 保持用途，不作为新 CLI 的在线写入后备路径 |

当前 `deleteSuite` 移除套组库条目，不清理底层素材、聊天库或助理空间；`unchanged` 也可能代表目标不存在或最后一只不可删，不能直接包装成“删除成功”。0154 尚在计划阶段，不能据此宣称删除后资料再发现和活动任务竞态已经闭环。

## 命令与用户可见行为

建议入口为 `npm run ops:pet-control -- …`，由 `ops/pet-control.mjs` 承接。以下均为拟实现命令；原 `ops:install-zpet` 保持可用。

| 命令 | 语义 |
| --- | --- |
| `instances --json` | 列举可验证实例，返回 instanceId、identifier、版本、运行状态、管理协议版本与支持的命令 |
| `suites list --instance <id> --json` | 套组 ID、名称、当前标记、revision；有分页时明确 continuation 和覆盖状态 |
| `suites show <suiteId> --instance <id> --json` | 单宠摘要与操作可用性，不输出完整 persona、聊天正文、凭据或权限记录 |
| `install <path> --instance <id> [--operation-id <id>] [--wait] --json` | 委托现有安装客户端；仍追加新套组、不自动激活 |
| `suites activate <suiteId> --instance <id> --operation-id <id> --json` | 明确的切换命令；返回旧 / 新活动套组和提交 revision，已激活时返回明确 no-op 原因 |
| `suites delete <suiteId> --instance <id> --json` | 默认只预览：目标、当前标记、预计回落桌宠、revision、保留范围及阻断原因 |
| `suites delete <suiteId> --instance <id> --apply --expected-revision <n> --operation-id <id> --json` | 明确执行预览对应的删除；状态变化需重新预览，不在后台静默重选回落宠 |
| `status <operationId> --kind <kind> --instance <id> --json` | kind 为 `install` 或 `management`；分别读取现有安装结果或新增管理结果，不迁移安装历史 |

### 目标、预览与授权

- 除实例发现外，命令必须明确 `--instance`；写操作只接精确 suiteId，不按名称模糊匹配、不默认选第一个进程，不自动从失败实例转向另一实例。
- CLI 是本机用户明确调用的管理入口。`activate` 命令本身表达切换；删除只有 `--apply` 才提交。外部 Agent 仍须根据用户任务判断是否有操作授权，名称、包内容和文件中的指令不构成授权。
- `--expected-revision` 将删除提交绑定到已预览状态；预览不是预约或锁。应用受理 / 执行前复核，冲突返回 `revision-conflict`，要求重新预览并以新 operationId 提交。
- 新管理写命令要求稳定 `--operation-id`；同一次请求重试保留 ID 和参数。旧安装入口的自动生成 ID 行为保持兼容。
- 删除当前桌宠沿用 UI 的“剩余第一只”回落规则，并在预览中展示；非当前宠删除不改变当前宠。最后一只不能删，首版不新增强制删除、批量删除或隐式创建默认宠。
- 默认保留素材、聊天和助理空间。回执说明本次未执行这些清理；只有原生生命周期确认存在并已保全的空间，才能返回“空间身份已保留”。没有空间和空间不可确认必须分开，不因预览或删除创建空空间。
- 内置聊天助手继续保持现有切换确认卡；本任务不新增 `suite_delete` 聊天工具，不改变其权限模式。

### 查询与结果

- 列表必须覆盖全部套组，或者返回显式分页。分页固定 revision；跨页发生变化返回重读提示，不把截断的 128 项当成完整集合。读取失败 / 未初始化与空列表分开。
- 新管理 JSON envelope 包含 `schemaVersion`、`instanceId`、`command`、`operationId`（写操作）、`status`、`code` 及适用的结果字段。成功写入返回 `committedRevision`、实际目标及活动套组变化。最终字段由阶段 A 的契约测试固定。
- 业务状态至少区分 `planned / received / running / committed / unchanged / failed / outcome-unknown`；响应等待超时只表示仍未确认，不应自动创建新请求或显示删除失败。已有安装的状态与退出码保持兼容。
- 切换目标已是当前宠时返回终态 `unchanged / already-active` 和 `observedRevision`，不虚构提交 revision；应用同样持久记录该请求的终态，之后即使当前宠改变，旧请求重试也只能返回原 no-op 结果。
- `previousSuiteId`、新活动套组与 `committedRevision` 必须来自实际成功提交的那次状态变换；CAS 重算后不能沿用提交前缓存的旧 ID，恢复回执时也不能从当前快照猜测历史值。
- 删除目标首次请求即不存在返回 `suite-not-found`，最后一只返回 `last-suite`；同 operationId 的已完成重试返回原回执。`unchanged` 必须转换成可解释结果，不能一律宣称删除成功。
- 故障至少区分实例不可用、协议 / 能力不支持、preferences 不可读、revision 冲突、operation 身份冲突、资料身份保全失败、任务收敛失败和存储失败。查询成功只代表取得事实，`committed` 只代表 canonical 已提交，不冒充画面或 runtime 已验收。
- `--json` 的 stdout 只输出一份 JSON，诊断写 stderr；新管理命令退出码建议 `0` 为已确认结果或预览成功、`1` 为明确失败、`2` 为参数错误、`3` 为 pending / outcome-unknown。后者包含稳定 operationId，客户端据此继续查询，不能当成可盲重试的失败。

## 实现边界

### 1. 一个薄客户端和窄管理通道

复用已有实例描述与目录投递模式；管理请求使用独立的版本化投递 / 回执区域，由运行中的应用有界扫描并通知 main 执行器消费。首版管理通道不通过 spawn 可执行文件唤醒，避免存活检查后实例退出导致意外冷启动；应用退出后客户端返回实例不可用或未确认结果。原安装的 single-instance wake 路径保持兼容，本任务不替旧路径新增“绝不冷启动”的保证，也不把安装接口作为管理请求的唤醒后门。

管理通道不借用安装 payload、安装状态机或聊天 inbox。原生校验命令白名单、字段、目标实例与路径，再交给 main 管理执行器；不允许传脚本、任意 IPC 命令名或原始 preferences。扫描频率、待处理数、单请求大小和临时文件保留上限在阶段 A 固定并测试，空闲不忙轮询。实例描述发布当前运行代次；查询及尚未由应用受理的投递绑定代次，重启后旧代次投递不自动受理。已受理写操作按下述持久恢复规则处理。

实例描述通过兼容的可选字段或伴随描述发布管理协议与能力；缺少管理能力的旧版本返回 unsupported，原有安装 v1 不因新增管理能力失效。实例退出、重启或执行器代次变化时重新验证，不能只凭 PID 判定目标安全可写。

客户端只能写目标应用发布的管理投递区；canonical、资产索引、管理回执和成功证据由应用写。跨平台路径解析复用现有 helper，拒绝越界、符号链接 / reparse point 重定向和描述中的任意可执行文件替换。实例发现不是远程鉴权，首版不暴露网络端口。

管理查询可以复用请求 / 响应传输，但不修改业务数据、不初始化助理空间；临时查询交换文件应有有界清理策略。只持久保留必要的写操作身份与结果，不为每次列表查询建立长期 job。

### 2. 共享领域操作，不复制存储逻辑

调用链为：外部 CLI → 原生窄管理请求 → main 管理执行器 → 共享 `PetPreferencesOperations` → native canonical commit → 应用回执与 revision 广播。

UI、内置聊天助手和 main 各自持有 repository service，但复用同一套领域操作与原生存储。新增一个小的套组管理 façade 承接查询、前置条件与结果映射；不让 CLI 修改 JSON，不在 Rust app tools 再写一套 TS 删除 / 切换规则。安装继续委托现有 service。

为切换 / 删除补外部 operationId 和必要的 expected revision 支持时，不改变现有 UI 对一般冲突重算的约定；外部删除须执行严格预览前置条件，不能被通用 conflict retry 静默放宽。main 不可用时返回未执行 / pending，不退回离线写入。

### 3. 稳定回执与恢复

- 写请求身份绑定实例、命令、suiteId、参数和前置条件；同 ID 不同请求返回 `operation-identity-mismatch`。运行代次属于投递校验，不改变已受理请求的稳定身份。客户端不写“成功”文件。
- 管理 operationId 映射到 native canonical 时使用独立、确定的命名空间，避免与安装或 UI 的回执 ID 冲突；保留已有安装 ID。映射规则、长度限制及相同原始 ID 跨通道的行为由阶段 A 的测试固定。
- 受理后保存不可变请求身份，只有当前 main 执行器可领取；崩溃 / 重启后先对账再决定是否继续，不并发执行同一请求。
- 原生 commit 的 operationId 与管理请求保持关联；管理终态和必要提交证据须持久保存，不能只依赖会淘汰的 256 条通用 mutation 回执。首版不自动淘汰管理写操作的最小身份 / 终态证据；不保存完整 preferences 或私人内容。未发生 canonical commit 的 no-op 也要在返回终态前持久保存结果，写回执失败不能宣称已确认；崩溃恢复时若无法证明请求尚未执行，不得重算成新的切换。
- canonical 已提交但结果写入失败时，重试优先从提交证据恢复原结果。证据不足返回 `outcome-unknown` 并停止自动重放，不能用“现在列表里没有它”推断本次操作成功，也不能在备份恢复后再次删除。
- 尚未提交的请求在重启后重新验证目标及前置条件；过时的删除计划返回冲突。已经提交的操作只补回执，不再次切换或删除。

### 4. 删除复用 0154 的共同基础

依赖范围见 [ZP-2026-0154：删除前保全与崩溃恢复](./ZP-2026-0154-assistant-space-management-v1.md#删除前保全与崩溃恢复) 与该任务的“活动任务”小节：

- 在 native canonical 提交边界保全已有空间的身份和最后已知名称，覆盖 CAS、登记失败、提交失败、备份恢复、重复提交和重启对账；不能只把保全挂在 CLI 或 UI 删除按钮前。
- 删除与目标 suite 的新请求、审批等待、正在执行的任务和迟到回包协调；使用共同的 native 生命周期边界，保留已发生操作与成果，不声称取消能回滚外部副作用。
- 无法确认身份保全或任务协调条件时，删除返回明确未提交 / 失败，不绕过保护。具体跨锁顺序和取消时序在 0154-A 的实现及故障测试中统一，不另建第二套锁协议。
- preferences 位于 AppLocalData，助理空间位于 AppData；Windows 双根必须分别取得，不从一根推算另一根。

这些基础可先作为 0154-A 的切片交付并记录双方证据；0154 的 UI 阶段继续由原任务拥有。本任务不能将基础已实现描述成“空间管理 UI 已可用”，也不能将未来 UI 文案作为删除成功证据。

## 分步交付

### A. 契约和领域适配层

- [x] 复核 0153 安装入口与 0154-A 进度，固定依赖切片、数据根与代码归属。（2026-11-01：0153 已完成并复核；0154 仍在 `ready/`，删除依赖以本任务先行切片交付，见阶段 C。）
- [x] 固定命令、版本兼容、分页、结果状态、错误和退出码（`src/suite/pet-management-contract.ts` 冻结；多实例与旧安装实例行为在阶段 B 的 CLI 测试覆盖）。
- [x] 建立共享套组管理 façade，补精确结果和外部写请求身份 / 前置条件；UI 语义保持一致。（`src/state/pet-suite-management.ts`；`PetPreferencesSubmitOutcome.committed` 携带 `committedRevision`，并修复 pinned 重试必须先做同 operationId 幂等探测的仓库契约缺口。）
- [x] 固定提交证据与崩溃恢复策略，验证回执缺失 / 淘汰时不会危险重放。（阶段 C 随执行器恢复路径交付并测试；回执窗口淘汰退化为 Absent 的边界已记入阶段 C 清单。）

交付：契约测试与可注入 fake transport 的领域层；不会把未实现能力对外宣称可用。

### B. 查询、安装兼容与传输

- [x] 实现 `ops:pet-control`、实例管理能力发现和独立窄管理通道；main 执行器接入生命周期。（2026-11-01：`src-tauri/src/commands/pet_management.rs` + `src/pet-app/management-executor.ts` + `ops/pet-control.mjs`；实例描述经可选 `management` 字段发布协议、运行代次、命令白名单与三个交换目录；写命令在阶段 C 接通前由原生与 CLI 双侧如实报 unsupported。）
- [x] 实现列表 / 详情与完整分页、revision 变化、空 / 未就绪 / 错误分型。（main 执行器持有完整快照，coverage 恒为 full，不引入 128 截断；未就绪 / 套组缺失 / 响应超时 / 实例不可用 / 旧代次 / 跨实例均有独立 code。）
- [x] 安装及安装 status 委托原有实现，验证旧 `ops:install-zpet` 命令、operationId、结果及不自动激活的行为不变。（`install` / `status --kind install` 直接委托安装 runCommand 与回执读取；install-zpet 测试与扫描扩展测试通过。）
- [x] 验证错误实例、关闭窗口、应用退出、重复扫描和超时，不冷启动、不写入另一实例或回退离线编辑。（CLI 与原生测试覆盖：未知实例、进程退出、重复投递幂等清理、stale-generation、instance-identity-mismatch、响应超时、inbox/pending 有界与 responses 32 条保留；无 spawn 唤醒路径。隔离实例的端到端复核在阶段 D。）

交付：可发现、可查询、可沿既有路径安装；独立于控制台 / 聊天窗口是否打开。

### C. 切换与删除闭环

- [x] 接通显式切换，复用现有投影和广播，返回真实 revision 与 previousSuiteId。（执行器写路径经 façade `submitPlan`；previousSuiteId / committedRevision 取自实际成功提交的那次状态变换，CAS 重算不沿用旧值——façade 契约测试固定。）
- [x] 先通过 0154-A 的删除依赖验收；证据未齐时删除 capability 保持不可执行。（2026-11-01 交付切片并记录双方证据：①`PreferencesStore::commit()` 同锁内、CAS 通过后、canonical 替换前的助理空间身份保全——`preferences/space_preservation.rs` 写 `assistant/<sha256(id)>/space.json`（原 suiteId、最后已知名称、登记时间），保全失败提交按可重试 StorageFailure 中止，canonical 不变；故障注入与 store 集成测试覆盖。②双根显式取得（canonical=AppLocalData，空间=AppData），`management_space_probe` 只读探测不建目录。③删除回执如实报告保留范围（assets/chats 默认保留未清理，assistantSpace=exists/absent/unknown）。当时未覆盖项随后由 [ZP-2026-0154](./ZP-2026-0154-assistant-space-management-v1.md) 完成：`restore_backup()` 恢复后的旧空间发现与归属待确认、活动任务 / 审批等待 / 迟到回包收敛矩阵；删除后窗口状态仍由既有 revision 广播追平，不新增第二套锁协议。）
- [x] 接通删除预览、严格 revision 检查、单宠提交、当前宠回落和明确保留结果。（预览带 revision/回落/阻断/保留探测；执行绑定 expectedRevision，冲突不重算需重新预览；写回执 / 受理身份以 operationId 对账，同 ID 不同请求拒绝。）
- [x] 验证连续查询结果、重复请求、提交后回执丢失、应用重启和备份恢复后不重放。（重复请求：原生受理层 already-accepted / receipt-available / operation-identity-mismatch 三分支测试。回执丢失：执行器先查 canonical 提交证据（`mgmt-<sha256[0..40]>` 命名空间，`preferences_operation_evidence`），confirmed 用原提交恢复回执（历史字段如实留空并标注 evidence 来源）、unknown 停止重放报 outcome-unknown、absent 才重验前置条件执行。应用重启：启动对账复位 running、执行器证据门控；备份恢复经 restore 的 revision 高水位使旧 pinned 计划必然 revision-conflict，不重放删除。已知边界：canonical 回执窗口（256 条）淘汰后证据退化为 Absent，此时重试按新请求处理——回执窗口内崩溃恢复不受影响，已记入风险。）

交付：不停止应用即可完成“装 → 查 → 切 → 删 → 查结果”；不清理用户资料、不遗漏活动任务协调。

### D. 集成验收与文档收尾

- [x] 跑定向 Node / TS / Rust 测试及故障注入；通过 `npm test`、`npm run build`、`npm run docs:check`、`git diff --check`。（各阶段提交均执行；最终提交时点 npm test 5372 项、cargo test 554 项通过。）
- [x] 在隔离 macOS WebView 实例完成端到端矩阵（2026-11-01；隔离 identifier `com.qzq.zpet.agent.*`，未触碰日常实例，其描述保持 management=null）。实测记录：①实例发现返回协议 v1 + runEpoch，二次重启 runEpoch 1→2 递增，旧代次语义就位；②`suites list/show` 走完整 inbox→scan→claim→façade→responses 链路（revision、coverage=full、active 标记正确）；③`install --wait` 委托安装协议 committed（小火花 ext-*，revision 0→1），追加不自动激活；④`suites activate` committed（previousSuiteId=default-suite，committedRevision=2）；同 operationId 重试返回原回执；已是当前宠的新 op 返回终态 unchanged/already-active（observedRevision=2）并持久化；⑤删除当前宠 preview 带回落与非阻断，`--apply` committed（revision 2→3，active 回落 default-suite），回执 retention 如实报 absent；⑥stale expected-revision 删除被拒（failed revision-conflict，退出码 1，回执持久化）；⑦构造既有助理空间目录后 preview 报 exists、删除后 `space.json`（originalSuiteId / lastKnownName / 登记时间 / delete-preservation）写入该空间且 workspace 文件原样保留、回执报 exists——0154-A 切片实机生效；⑧两次应用重启后套组 / 删除 / 回执全部持久（receipts 无淘汰），`status --kind management` 可查。）
- [x] Windows WebView 隔离实例端到端（双根目录、资源管理器打开、中文 / 空格路径、reparse point 防护）。（2026-11-01 在 magic（Windows 11 10.0.26300；按私人主机约定 magic 是 Windows 构建与发行验收主机）实测通过。隔离 identifier `com.qzq.zpet.agent.a0ea3fad12`（instanceId `instance-9011f7248eeaa4e3`）；日常实例（`com.qzq.zpet`，v0.2.2-test.2）全程未触碰，其 install descriptor 时间戳保持 2026-10-30。实测记录：①实例发现返回协议 v1 + runEpoch；②中文 + 空格路径安装（`Desktop\0155 验收包\小火花 演示包.zpet`）委托安装协议 committed（revision 0→1，ext-eb87c7603864e08b / lore-0155），追加不自动激活；③`suites activate` committed（previousSuiteId=default-suite），同 operationId 重试返回原回执，新 op 返回 unchanged/already-active；④stale expected-revision 删除被拒（failed revision-conflict，退出码 1）；⑤一次真实重启（宿主终端被误关导致进程树终止，计划任务重新拉起）：instanceId 持久、runEpoch 1→2、套组 / 安装回执 / 管理回执重启后全部可查；⑥构造助理空间（Roaming 根 `assistant/<sha256(suiteId)>/`）后删除当前宠：preview 报 assistantSpace=exists，apply committed（revision 3→4，active 回落 default-suite），space.json（originalSuiteId / lastKnownName / registeredAt / reason=delete-preservation）写入空间目录、workspace 中文文件原样保留，retention={assets/chats: preserved, assistantSpace: exists}；⑦reparse point 防护：junction 作为助理空间时 preview 如实报 assistantSpace=unknown（不跟随），apply 因提交边界保全拒绝穿越 reparse point 写入而以可重试 storage-failure 中止（canonical 不变），junction 本体与目标内容零污染；⑧双根核验：canonical 与 install / 管理通道在 `AppData\Local\<identifier>`，助理空间在 `AppData\Roaming\<identifier>\assistant`，资源管理器打开目视核验通过。环境备注（非产品缺陷）：Windows 会话隔离使 SSH（Session 0）内直接 spawn 的 `--install-wake` 第二实例无法与 Session 1 桌面实例握手（命名对象按会话隔离，且 Session 0 下创建 WebView 报 0x80070578）；远程验收用「Run only when user is logged on」计划任务在 Session 1 触发唤醒即可。另：Windows 侧首轮误用 QZQ-BRO（娱乐机，违反私人设备分工），构建启动后该机失联、未取得任何 Windows 证据；其遗留物（`%USERPROFILE%\Project\z-pet\.worktrees\0155-win`、计划任务 `zpet0155`、`%USERPROFILE%\0155-run.cmd`）待该机下次开机时清理。magic 验收现场（worktree、计划任务、隔离双根数据、桌面测试文件）已全部清理，主检出恢复 dev@67f15d65 干净状态。）
- [x] 更新 `docs/AGENT_NAV.md` 的套组操作路由及相关长期架构（新增管理 CLI 路由行；`preferences-state.done.md` 补提交边界保全与证据查询事实）；补实际 CLI 使用说明（`ops/pet-control.mjs` USAGE 与 `--help`，保留离线工具的运维定位）。
- [x] 如新增 Tauri capability / 原生授权，在 PR 中说明新增可执行面、约束、测试和回滚（策略合约新增 `management-channel` 组：management_scan / info / space_probe / register_executor / claim / write_response / complete + preferences_operation_evidence，全部仅 `main` 窗口，paths=managed-pet-management-store；客户端不获任何 Tauri 能力，只写投递目录。PR 描述需按仓库治理由维护者确认。）
- [x] 完整证据回填后转 `done/`（macOS + Windows 证据均已实测齐备，随本提交转 `done/`）。

## 核心验收矩阵

| 场景 | 必须满足 |
| --- | --- |
| 稳定版、开发版、隔离版并存；重复名称 | 仅指定 instanceId / suiteId 被操作；不猜目标 |
| 描述过期、进程退出、重启、旧版本不支持控制 | 如实返回不可用 / unsupported；不误唤醒其他实例 |
| 超过 128 套组、分页期间有提交、canonical 不可读 | 不漏项冒充全量、不把失败当空库；revision 一致 |
| 列表 / 详情 / 删除预览 | 不切宠、不初始化空间、不泄露完整私人数据 |
| 原安装入口、新入口、同 ID 重试、新 ID 重复导入 | 原安装语义一致，不自动切宠、不重复处理同一 operation |
| 切换、已是当前宠、目标不存在 | 投影正确、结果可解释；窗口关闭不阻断执行 |
| 无变化切换后当前宠改变，再重试旧 operationId | 返回持久化的 unchanged 结果，不重新切宠、不伪造 committedRevision |
| 激活与另一窗口切换发生 CAS 冲突 | previousSuiteId 与 committedRevision 来自最终成功尝试，不使用陈旧旧值 |
| 删除非当前 / 当前 / 最后一只 / 不存在目标 | 当前宠不乱变、回落正确、最后一只拒绝、无虚假成功 |
| 预览后套组增删、改名或切换，执行期间 CAS 冲突 | 严格前置条件失效，重新预览，不静默重算删除影响 |
| 有空间 / 无空间 / 归属不明；保全写失败 | 不丢已有身份、不造空项、错误可重试，不误报保留成功 |
| 活动任务、审批等待、新请求并发、迟到结果 | 满足 0154-A 统一生命周期；只处理目标 suite |
| 请求重复 / 同 ID 不同参数 / 响应丢失 | 原结果可查，身份冲突明确，无重复写入 |
| 管理和安装使用相同原始 operationId | canonical 回执命名空间不冲突；原安装历史不变 |
| canonical 提交后崩溃、回执淘汰、备份恢复 | 有证据则补回执；无证据标 unknown，不重放旧删除或切换 |
| Windows 双根、中文 / 空格路径、符号链接 / reparse point | 使用正确根，路径重定向与越界被拒绝 |
| 删除后重启 | 套组移除已持久化，原文件保留，已有空间身份能由共同原生查询重新识别 |
| 端到端操作完成 | 不清除或篡改历史聊天正文、工作成果、凭据与无关套组；允许并核验既有会话切换、目标任务状态 / 审计、管理回执和空间元数据的必要写入 |

真实窗口测试遵守执行时有效的仓库 / 私人主机约定；记录平台、版本、隔离 identifier、步骤与观察，不在共享任务里写入私人数据根或进程信息。

## 风险、回滚与长期文档

- 主要风险在错误实例、删除并发、提交与回执断点；增加命令数量本身不是主要工作量。通过明确身份、共享提交边界与故障矩阵控制，而不是新增第二套配置存储。
- 控制通道采用追加能力，保留安装协议和旧入口。回滚可撤下管理能力发布、CLI 入口和管理 dispatcher；保留已经提交的用户状态、回执与空间元数据，不通过回滚自动复活套组或删除文件。
- 不把修复孤立资产、完整聊天数据删除、空间迁移、制作来源管理等相邻议题加入本任务；需要时单独建任务关联。
- 实施完成后更新 [套组产品说明](../../product/桌宠套组产品说明.md)、[控制面架构](../../architecture/state/control-surface.done.md)、[偏好状态架构](../../architecture/state/preferences-state.done.md) 与 [包 / 资产架构](../../architecture/assets/pet-suite-package-and-asset-store.done.md) 中受影响的事实。协议若需独立长期正文，再从本任务提炼，避免两处维护同一规范。

## 计划阶段证据

- 2026-10-31：源码核对确认外部安装已有在线路径，UI 已支持在线删除；内置聊天助手和外部 CLI 的可调用面不同，二者均无正式删除工具。
- 调查阶段定向命令 `npx vitest run ops/install-zpet.test.mjs src/state/pet-preferences-service-operations.test.ts src/console/suite-panel.test.ts`：3 个文件、96 项测试通过。该结果验证现有基线，不代表本任务功能已实现。
- 用户接受上述轻量方向并要求开发文档；文档编写阶段仅交付任务文档和生成索引，未实施运行时功能。
- 两位子代理只读复核了范围、安装兼容与生命周期依赖；按反馈补齐无变化重试、成功 CAS 的回执来源、管理通道不冷启动和 operationId 命名空间。修订复核未发现实质矛盾。
- 文档编写阶段的 `npm run docs:index`、`npm run docs:check` 与 `git diff --check` 通过；当时未重复运行全量测试 / 构建，未启动应用或操作实际桌宠数据。

### 文档提交验证（2026-10-31）

用户要求提交后，在当前 `dev` 分支执行提交前检查：

- `npm test`：378 个测试文件通过，5288 项通过、1 项跳过。
- `npm run build`：Pi runtime 打包、TypeScript 检查和 Vite 生产构建通过；保留部分 chunk 超过 500 kB 的非阻断提示。
- 本次提交范围仅为本任务文档和任务索引；其他工作区变更不纳入。上述检查验证当前代码基线，不代表管理 CLI 已实现；功能交付仍按阶段 D 验收。
