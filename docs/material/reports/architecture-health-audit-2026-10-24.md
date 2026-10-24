# 2026-10-24 代码结构与架构健康审查

> 性质：审计报告与治理建议，未实施修复，未改变任务状态或架构决策。
> 审查分支：dev；固定提交：22d7959542db72c341ff4b991cec6cc3f475980a。
> 对比基线：91c4283ce7ddb0df7477622fa80b3099f33e5053，2026-10-07 ZP-2026-0109 收尾。
> 方法：主审 + 三路并行子审 + 跨域反证；代码调用链、Git 演进、现有门禁、受控异步/故障复现、AST 依赖图。
> 脱敏证据：[机器可读摘要](../evidence/architecture-health-audit-2026-10-24.json)。

## 核心判断

目录边界大体维持，Pi 执行器的淘汰收敛、canonical preferences CAS、素材路径校验、按套组聊天历史和本机诊断都是实际进展。当前最明显的退化发生在**异步状态、事务身份和跨窗口生命周期的归属**，不能靠把大文件再切短解决。

本轮确认 **20 项主要问题：7 项 P1、13 项 P2**。它们不是 20 项安全漏洞：P1 表示可能造成配置/素材损坏、错误套组执行或关键流程永久挂起，应优先修复；P2 表示有明确触发条件的功能错误、恢复/并发契约缺口。没有发现足以定为 P0 的全局灾难问题。报告分别标明新增回归、旧治理漏项和仍在 verifying 的验收阻断，不把存量问题都算成最近引入。

从上轮基线到审查提交有 206 次提交；src、src-tauri/src、ops 共 493 个文件变化，53,795 行新增、18,234 行删除。变更重心是聊天/Pi、控制台编辑、更新、历史工具及新的离线导入写入方。

### 最高优先级

| ID | 优先级 | 问题与实际影响 | 主要代码落点 | 演进/归属 |
| --- | --- | --- | --- | --- |
| A1 | P1 | AI 设置异步写队列回灌旧快照，普通连续编辑即可丢连接 | [ai-settings-persistence.ts](../../../src/ai/ai-settings-persistence.ts#L198) | 10/24 新回归；0139 已 done |
| R1 | P1 | 目标套组只记在回执，CAS 重算仍修改当前 active，A 的编辑写到 B | [service-operations.ts](../../../src/state/pet-preferences-service-operations.ts#L222) | 存量契约漏项；影响大量套组操作 |
| A2 | P1 | 快捷输入等待持久化后丢失提交时上下文，A 会话以 B 人格/空间执行 | [quick-input-view.ts](../../../src/bootstrap/quick-input-view.ts#L495) | 旧 FIFO 假设被后续异步准备打破 |
| N2 | P1 | canonical 损坏被解释成没有引用，启动清理误删 last-good 所需素材 | [preferences/store.rs](../../../src-tauri/src/commands/preferences/store.rs#L398) | 旧恢复契约漏项 |
| N3 | P1 | 同批重复导入同一包，第二项回滚删除第一项已提交素材 | [import-zpet.mjs](../../../ops/import-zpet.mjs#L659) | 10/24 新增；0148 已 done |
| R4 | P1 | 备份恢复以新 revision 提交旧快照，静默覆盖期间其他窗口已保存设置 | [backup-service.ts](../../../src/backup/backup-service.ts#L209) | 存量 CAS 使用边界缺陷 |
| N1 | P1 | 更新下载切镜像时持锁 await 同锁，下载和快照/安装命令挂起 | [app_update.rs](../../../src-tauri/src/commands/app_update.rs#L765) | 基线后新增；0112 verifying 阻断 |

### 其余主要发现

| ID | 优先级 | 问题 | 主要代码落点 | 归属 |
| --- | --- | --- | --- | --- |
| U2 | P2 | 属性自动保存出现 A→C→旧 B，最新输入被旧队列覆盖 | [traits-panel.ts](../../../src/console/traits-panel.ts#L554) | 10/24 新回归；0147 |
| U1 | P2 | 后台更新通知全量重建控制台，丢失非法/失败草稿 | [console/app.ts](../../../src/console/app.ts#L647) | 10/10 新接线与 0146 草稿契约冲突 |
| R2 | P2 | reload 在途时吞掉更高 revision 事件，窗口保留过期快照 | [repository-service.ts](../../../src/state/pet-preferences-repository-service.ts#L143) | 存量订阅一致性缺口 |
| R3 | P2 | submit facade 丢 operationId，导入 journal 与成功回执无法对应 | [service-operations.ts](../../../src/state/pet-preferences-service-operations.ts#L202) | 存量恢复链路缺口 |
| R5 | P2 | 备份导出包含 lore，恢复却无审阅/恢复路径并静默丢失 | [backup-service.ts](../../../src/backup/backup-service.ts#L191) | 备份与普通导入信任契约未衔接 |
| A3 | P2 | quick-owned task 的停止授权与 owner 判断互斥，正常 UI 无法停止 | [assistant/mod.rs](../../../src-tauri/src/commands/assistant/mod.rs#L1565) | 存量入口生命周期漂移 |
| A4 | P2 | 快捷回复保存失败仍显示完成，历史空白且下一轮被阻塞 | [turn-coordinator.ts](../../../src/chat/companion-turn-coordinator.ts#L373) | 主聊天持久化治理未覆盖快捷入口 |
| A5 | P2 | 快捷输入未装配 skillsSnapshot，显式 $name 不生效 | [quick-input-view.ts](../../../src/bootstrap/quick-input-view.ts#L220) | 存量能力漂移；不同于0149.1预算 |
| N4 | P2 | Rust/TS 两套更新状态机与定时器，重开窗口丢 Ready、检查清缓存 | [app-update-service.ts](../../../src/update/app-update-service.ts#L145) | 0112 verifying 阻断 |
| N5 | P2 | 安装排他与任务登记非原子，安装开始后仍可登记工作 | [update_quiesce.rs](../../../src-tauri/src/commands/update_quiesce.rs#L22) | 0112 verifying 阻断 |
| N6 | P2 | Windows 进程输出与正则不匹配，离线导入漏检运行实例 | [import-zpet.mjs](../../../ops/import-zpet.mjs#L166) | 0148 已 done，平台护栏有缺口 |
| U3 | P2 | 聊天关闭已恢复桌宠，迟到 ready continuation 再隐藏主窗 | [pet-chat-handoff.ts](../../../src/shell/pet-chat-handoff.ts#L378) | 6月存量竞态 |
| U4 | P2 | 图库预览缺源 suite/kind，切宠后用户图片改名误写系统名字域 | [pet-gallery-preview-app.ts](../../../src/gallery/pet-gallery-preview-app.ts#L528) | 9月存量身份协议缺口 |

## 横向架构结论

1. **提交版本和领域身份没有成为强制契约。** targetSuiteId、operationId 和 revision 都已经存在，但 R1/R3/R4 证明它们可以在 adapter 中被忽略、丢弃或绑定得太晚。应以不可变 mutation/turn context 贯穿调用链；字段补丁按 suiteId 定位；整库替换携带生成候选时的 expectedRevision，而非提交瞬间现取。
2. **同一流程仍有多个事实所有者。** 更新状态由 Rust 与 TS 各自推进；聊天完整窗口与 quick/headless 各自装配上下文、取消、失败保存和技能。A2–A5、N4 是实际能力分叉。优先让一个 service/runtime 拥有回合或更新状态，surface 只发命令、订阅投影。
3. **恢复链路把未知压成否定，回滚边界比事务归属更宽。** N2 把不可读当无引用；N3 以整批开始前的集合判新资产；R3 破坏成功回执。资产清理必须有正面证据证明“本事务拥有、未提交、无有效引用”；未知应保留现场。
4. **编辑草稿与后台通知没有隔离。** U1/U2 不只是某个按钮失误：DOM/closure 草稿、保存队列和 root 全量渲染各有自己的生命周期。草稿 controller 需要持有 edit revision，后台无关服务不应销毁编辑状态。
5. **门禁更多证明局部实现存在，尚不能证明跨模块语义。** 全量测试通过仍可稳定复现这些问题。应把“外部事件抵达 await 期间”“部分成功后失败”“窗口重建/关闭”“同一套组切换时重试”作为契约矩阵；源码字符串测试只作廉价防线。

### 依赖结构的量化反证

TS AST 从两份固定 Git 对象建立本地值依赖图；排除测试、声明、fixture/fake/helper 和 e2e-* 入口；排除显式 type-only import/export，包含值 re-export 和字面量 dynamic import，仅解析本地 ts/index.ts。

| 指标 | 91c4283c | 22d79595 |
| --- | ---: | ---: |
| 纳入生产 TS 模块 | 379 | 395 |
| 本地值依赖边 | 1,190 | 1,240 |
| 多节点强连通分量 | 0 | 0 |
| 基础域到 pet-app/console/gallery/playground/chat 的目录反向边 | 6 | 6 |

**没有证据支持“循环依赖正在恶化”。** 新增的两条 state→gallery/batch-deletion 是纯领域 planner 的目录归属模糊，相应移除两条旧 importer 引用；不能仅凭跨目录边就当故障。图为语法层扫描，不证明运行时事件无环、外部包无环或所有动态加载关系。

需要继续收敛的结构债：runtime preview 在 compiled DTO 后再 spread authoring 对象、runtime summary:any；混合的 pet-app projection 类型；少量 root listener 未随 section abort；skills 显式加载与按需工具读取的 fingerprint 标准不一致；中心 codebase-organization 地图仍遗漏 update/assistant/skills/story 并保留旧 AI SDK 描述。这些与已证实用户故障分开，不按文件行数升级风险。

## 验证、覆盖与限制

| 验证 | 结果 | 证据边界 |
| --- | --- | --- |
| npm test -- --maxWorkers=4 | 369 files，4,942 passed，1 skipped | 审查初始代码基线；不是最终并行工作树背书 |
| npm run build | 通过，含 Pi bundle、tsc、Vite | 有既存 chunk >500kB 提示，未当作性能故障 |
| npm run docs:check | 初始基线与新增报告后均通过 | 文档锚点/规则通过不证明陈述行为正确 |
| cargo test --locked --manifest-path src-tauri/Cargo.toml --lib --quiet | 493 passed，7 ignored，0 failed | macOS 本机；未执行 ignored、真实更新安装 |
| runtime/pet-app/shell/gallery/console 定向测试 | 69 files，974 tests passed | 与全量部分重叠，不累加成独立覆盖量 |
| 状态/备份、AI/quick、UI/handoff、导入恢复专项探针 | 复现本报告列出的时序/故障 | 真业务代码 + 合成数据/受控外部端口；不是实机全链路 |

已广泛覆盖前端目录、Rust 命令层、Pi worker、偏好/素材/套组/备份、窗口/调度、控制台/编辑、聊天/快捷入口、助理/skills/story、诊断、hatch、update、ops 与 CI。深查依据变更热点和调用链，并非逐行穷举所有源码。资产路径/符号链接检查、SQL参数化、skill reference路径/哈希校验、credential route等有实际防护，本轮没有同等置信的新漏洞证据。

本轮未运行付费真实模型、Windows/DComp 实机、真实升级/发布、真实用户恢复或私有聊天诊断读取，也未作长期 heap/GPU/性能量测或在线依赖漏洞审计。N1 是源码锁作用域证明 + 等价同锁 timeout；N5/A3 是完整静态交错/授权矩阵；不要把这些写成实际安装或终端取消 E2E 已通过。

审查启动时工作树干净。其后另一个会话修改聊天/上下文文件并新增提交 ba903a43（仅0150计划文档）；本轮没有还原或评价其未完成实现。AI/状态/备份复现及依赖图固定读取 22d79595。正文源码行号均指该提交，未来编辑可能偏移。

机器摘要持久记录输入、关键输出、方法与限制；临时探针源/日志在当时 /tmp/zpet-audit-*，不承诺永久保存，不把临时路径作为唯一证据。报告不包含真实凭据或用户正文。

## 建议治理顺序

| 波次 | 工作边界 | 关联问题 | 结束条件 |
| --- | --- | --- | --- |
| 1 | 数据完整性与目标身份 | A1、R1、R4、N2、N3；连带R3/R5 | 延迟保存、切套组重试、损坏恢复、批次重复/部分成功、备份往返有定向反例回归 |
| 2 | 统一回合上下文与持久化/取消 | A2–A5、R2 | full/quick共享不可变turn context；失败写可重试；跨owner停止可达；显式Skill两入口一致 |
| 3 | 封闭更新生命周期 | N1、N4、N5；交互U1 | native唯一状态/定时器，锁不跨同锁IO，统一活动许可；0112继续verifying直到验收 |
| 4 | 编辑/窗口实体生命周期 | U1–U4、N6 | 草稿版本单调、非当前页更新不丢输入、handoff迟到副作用失效、预览固定suite/kind、Windows门禁fixture |
| 持续 | 架构与回归门禁 | DTO/依赖图/中心地图/三写方边界 | 小范围职责收敛；契约测试覆盖跨模块交错，修复与文档同批更新 |

以上是建议工作包，尚未创建新的实施任务、承诺产品取舍或变更权限。0112 已有 verifying 任务应承接其具体阻断，0139/0146/0147/0148 等 done 项的新缺陷应独立跟进；0149/0149.1 已计划的上下文预算与剪枝不重复算成本次新发现。应先修根因并保留确定性回归，再决定是否需要更大范围拆分。

## 状态、套组与备份详细发现

### R1 [P1] 固定目标套组在 CAS 重算后被当前 active suite 替代

定位：src/state/pet-preferences-service-operations.ts#L222–239；renameActiveSuite:384–397；大量外观、动作、图库、人设方法也使用 activeSuitePlan；src/console/action-editor-panel.ts#L168–186、404–432、580–618 存在同型旁路 plan。

activeSuitePlan 捕获 targetSuiteId，但 recompute 只检查这个 ID 仍存在，再 update(current)。闭包取 current.suiteLibrary.activeSuiteId 或 updateActiveSuite(current)，所以外部窗口切宠后重试会改另一只宠物。repository-service.ts:281–283 在 revision-conflict 时确实 reload/recompute；native store.rs:440–449 只校验 target 字段格式，不核验修改范围。

实际生产 service/operations + fake canonical 复现：服务持有 default-suite；磁盘先切 second-suite 且事件尚未送达；renameActiveSuite('Rename intended for original') 返回 committed，default-suite 名称不变，second-suite 被改名。不是仅一个标签错位，同 helper 被动作删除/重置、人设和头像等操作复用。

建议：局部变更显式按 captured suiteId 定位，再按提交时 active 派生投影；禁止 updateActiveSuite 跨异步重试传递。验收要覆盖 A→B切换但A仍在，与既有“目标被删除”测试互补。此为9月已有实现，属于此前目标绑定契约漏项；本次已由 native 子审独立反证确认。

### R2 [P2] 合并在途 reload 会丢失后来通知的目标 revision

定位：src/state/pet-preferences-repository-service.ts#L143–166。reloadInFlight 存在时只返回旧 promise；handleRevisionEvent 没保存最高待追平revision；finally也不按水位再读。

实际复现：holdNextLoad 在读取 revision0 后挂住响应；磁盘提交 revision1 并发送事件；释放旧请求。结果 service.revision=0 / disk.revision=1、divider=50 / diskDivider=73。普通 native load 可能有同样的响应延迟；loadAndSubscribe 的初始化追平不能保护后续 reload。

影响是窗口保留旧套组/配置直到下次事件或显式reload，不能声称永远失同步。建议保存 desiredRevision，在load结束后直到已发布revision达到水位再退出；加入事件到达读后/返回前、连续多事件和错误后的有限重试测试。存量缺口，无已登记专门修复。

### R3 [P2] mutation adapter 丢弃显式 operationId，导入回执无法闭环

定位：src/state/pet-preferences-service-operations.ts#L202–219；对照251–257、281–284，以及backup-service.ts:232、bootstrap.ts:625。

replacePreferences/appendImportedSuite/submitPlan接收的operationId在重建service.submit DTO时未被转发，服务另生随机op ID。实测期望import:fixed-audit，envelope回执却为audit-3。

如果CAS已完成、journal尚未mark committed即退出，reconcile查不到预期成功回执；canonical正常且有引用时进入recovery-required，不能自动闭环，64条journal限额也可能逐步耗尽。这个问题单独通常保资产；不要与N2“canonical不可读仍判无引用”混成一个根因。

建议窄化adapter为完整PetPreferencesMutationPlan透传，只包装recompute；用真实operations→engine→journal contract测试验证同ID，不能只mock invoke参数。9月已有缺口，前次恢复治理未覆盖穿透路径。

### R4 [P1] 备份候选的 revision 绑定太晚，CAS 仍会覆盖并发已提交设置

定位：src/backup/backup-service.ts#L209–232；service-operations.ts:251–276。备份先reload构造nextPreferences，再await AI保存、资产/journal操作；整库replace没有接收构造候选时的revision，而用service当前revision提交。若其他窗口提交已经经事件发布进当前service，CAS会成功写入旧候选。

实际生产fake repository/operations/backup service复现：在AI replace完成点注入另一提交setThemePreference('dark')，打印theme=dark/revision1；备份继续并返回成功，最终theme=light/revision2。注入同service提交模拟的是其他窗口新revision已经追平后的等价状态；busy仅防止备份service重复操作，没有全局preferences排他。

文档app-backup明确承诺并发冲突失败，此处不满足。建议BackupPreferencesPort读取snapshot与revision为一对，并把expectedRevision传到提交；发生外部修改时明确拒绝或重新计算局部合并。补偿前像也应来自真正提交候选对应的最新快照（当前previousPreferences在185–186更早捕获），防止凭据finalize失败回退过旧状态。后一个路径是同事务边界的静态风险，未单独计数。

### R5 [P2] 备份恢复没有 lore 审阅/恢复路径，导出的角色知识被静默丢弃

定位：src/backup/backup-service.ts#L191–202；src/state/pet-preferences-suite-package.ts#L79–113；suite importer透传trustImportedKnowledgeSkill但备份未传、也未补回knowledgeSkill。

实际备份往返：修改套组加入knowledgeSkill.text='UNIQUE_LORE_20261024'，导出套组数1、恢复成功；恢复套组名称保留，knowledgeSkill变成null。备份显式补回aiPersona，却没有knowledgeSkill对应恢复/提示。

普通.zpet默认不信任lore是既定安全边界，这本身不是bug。问题是备份宣称成功但无让用户审阅/选择恢复的路径。应提供明确确认后恢复，或保留禁用态并可见提示；不能直接无条件trust=true绕过用户选择。需覆盖persona、lore、avatar、routes等suite-owned字段的完整备份往返矩阵。

## 分区深审证据

后续章节保留各子审的调用链、复现方法、反证和任务映射。ID对应：UI报告F-UI-01/02/03/04分别为U1/U2/U3/U4；AI A1–A5、Native N1–N6与总表一致。分区结构债不额外计入20项主finding。


## AI / Chat / Assistant / Story / Skills 架构健康审查

审查者：/root/audit_ai_chat。日期：2026-10-24。只读审查，无产品代码改动、无提交。

## 基线与证据边界

- 固定 dev HEAD：22d7959542db72c341ff4b991cec6cc3f475980a。
- 治理基线：docs/tasks/done/ZP-2026-0109-architecture-health-convergence-roadmap.md （2026-10-07）。已读文档路由 skill、docs/README.md、AI/聊天/Pi/助理架构、0076、0110、0139 和 0149 / 0149.1。
- 审查途中有外部未提交改动，包括 conversation-memory-store.ts、conversation-store.ts、pet-chat-ai-message-projection.ts、pet-chat-context-budget-feedback.ts、pet-chat-history-store.ts、pet-chat-reply-controller.ts、pet-chat-ai-responder.ts、pet-skill-chat-assembly.ts 以及 docs。没有改动或评价这些工作。下述行号全部以已提交 HEAD 为准；工作区文件行号可能继续变化。
- 复现器统一通过 esbuild onLoad 从 git show 22d79595:path 读取生产 TypeScript，避免当前工作树影响结果；只 mock 外部端口/时序，不重写被测实现。
- 统一复现：node /tmp/zpet-audit-ai-build-head.mjs；完整输出 /tmp/zpet-audit-ai-repro-results.jsonl。4 个 harness 源码和编译脚本保留在 /tmp；临时打包结果在忽略的 node_modules/.cache。没有使用真实凭据/模型或修改日常应用数据。

## A1 [P1] 设置写队列以过期快照覆盖已合并外部配置，也会丢本窗口的新编辑

主要位置：src/ai/ai-settings-persistence.ts#L191-205 （最小评论范围 198-205）。

触发：异步保存未完成时继续编辑，或外部添加连接后，本窗口同一 tick 连续做两个持久化动作。影响：连接配置在内存和 ai-settings.json 中被静默删掉；不是仅 UI 闪回。

调用链/根因：persistBestEffort 在入队时捕获整块 state（198），执行时却用可变 diskBaseline（193）做三方合并；前一项写完后推进 baseline（204）且 acceptState(merged) 整块替换最新内存（205）。队列中的后续快照既没有自己的原始 baseline，也没有表达增量变更。前项合并的外部新增会被后项当作不存在而抹掉；前项完成还能撤回本窗口刚作出的编辑，并污染后续保存。

实际生产函数复现 1：外部 disk 增加 anthropic，连续 saveConfiguration(openai) 与 setTitleTaskModel(openai)：
  writes = [[openai, anthropic], [openai]]
  final = [openai]
  externalPreserved = false
复现 2：挂住 save A，新增 B，释放 save A 并挂住 save B，再执行本地 setter：
  afterLocalEdit = [openai, anthropic]
  afterOldCompletion = [openai]
  final = [openai]
  disk = [openai]
复现器：/tmp/zpet-audit-settings-repro.ts、/tmp/zpet-audit-settings-local-repro.ts。

演进/已有任务：直接由 2026-10-24 9f169d88（0139）新增 reconcile / acceptState 路径引入。0139 done 已披露“跨窗口非原子读改写”，本发现是同窗口有序队列即可触发的新回归，不属于已知风险；它也违背 0139:20/45 的不丢外部配置验收。

建议修复边界：每个 mutation 携带其生成时 baseline / change-set；持久化完成只能确认对应版本，不能替换尚有未提交本地编辑的最新内存。合并外部变化时同时 rebase 后续排队编辑。补以上两种可控 deferred-save 测试。跨窗口原子提交可后续 native 单写入者/CAS，不必把本问题推给该大改造。

## A2 [P1] 快捷输入先释放身份快照，保存等待后会在旧会话中用新套组执行

主要位置：src/bootstrap/quick-input-view.ts#L495-503；消费位置 210-227。
相关：src/chat/companion-turn-coordinator.ts#L356、503-505；src/chat/pet-chat-reply-controller.ts#L494-507。

触发：提交套组 A 的快速输入，assistant 占位消息持久化/动态 import 尚在等待，此时偏好订阅收到套组 B。影响：session.suiteId 仍为 A，responder suite/persona/preferences 却为 B；发送到 native 的 suiteId 决定 TaskGuard workspace，于是 A 的提示可能在 B 的工作空间执行，回复仍写 A 的会话。

调用链：quick view 把 pendingSnapshot 放 FIFO -> coordinator 创建 A 的 session/turn -> void queueAiReply 后立即返回 submitted -> quick view finally 从 FIFO 删除快照 -> replyController 等待 prepareReply.flush(session.id) -> default factory 动态 import 后 shift 空队列 -> fallback 当前身份 B。quick view applyPreferencesSnapshot:327-333 只更新当前身份，没有取消已提交回合。

原生反证：streaming/mod.rs 第88行说明聊天origin ID仅定位UI，第165–172行原样传入请求suite_id与conversation_id；assistant/mod.rs 第583行按suite_id选空间，第628–632行只记录会话ID，第378–392、646–657行绑定workspace，第801行按该空间解析工具路径。没有跨查会话所属套组的拒绝门。当请求满足助理执行条件且B没有其他活动任务时，A的请求可能在B工作空间执行；具体操作取决于模型工具选择，本轮没有执行真实文件工具。

复现器 /tmp/zpet-audit-quick-repro.ts：运行真实 mountQuickInputView/coordinator/reply/persistence/memory store，延迟 assistant appendMessage，submit 返回后发布第二套组，然后释放保存；仅 mock 模型 responder 工厂记录输入。
  persistedSuiteId = default-suite
  responderSuiteId = second-suite
  capturedName = Second suite

演进：快照/FIFO 结构源于 2026-09-28 6fe3c6d29；2026-10-12 a89a60708 新增 prepareReply 持久化等待使生命周期假设明确失效。已有 quick-input-view.test.ts:385-424 在 factory 已开始并捕获输入之后才切套组，漏掉此次 await 间隙。0076 done:128/172 约定切宠中断/不能误领；doing 0018 声称 F2 快照完成，但没有此具体未完成任务。

建议边界：把不可变 suite/persona/registry/skills 的 turn context 放 submit descriptor 或按 turnId 绑定工厂，不以共享 FIFO 和 ambient currentIdentity 回退传递；套组切换明确选择取消旧回合或完整保留旧上下文。先测延迟持久化和延迟 import 两个切换点。

## A3 [P2] quick-input 创建的全权限工作任务没有任何普通窗口可成功停止

主要位置：src-tauri/src/commands/assistant/mod.rs#L1565-1577。
授权门：同文件 497-511；任务创建 580、605-608；任务级 full 647-650。
UI：src/chat/pet-chat-assistant-controller.ts#L453、826、886-899；客户端 src/assistant/assistant-client.ts#L292。

触发：快捷输入启动仍在运行的文件/终端工作，用户打开完整聊天点“停止”。影响：UI 显示停止错误而 quick task / Pi 工具继续；隐藏快捷浮层不取消，正常 UI 没有其他可成功停止的窗口。任务级 full 是产品既定策略，本发现针对缺失的停止控制，不质疑 full 本身。

可确认调用链：begin_task 允许 owner=pet-quick-input 并写入 Active.owner。assistant_stop_task 先 owner(window)，该门只准 pet-chat；然后要求 active.owner == window.label，因此 pet-chat 必然得到 task-not-active。pet-quick-input 自己调用则先被 assistant-window-not-allowed 拒绝。没有窗口能同时满足两条件。即使放宽第一门，当前 cancel_streams_for_window(window.label()) 仍会取消调用窗口而非实际任务 owner。主聊天 onStopReply 只能取消自身 JS run，无法取消快捷窗口 stream；quick view 没调用 coordinator.cancelActiveTurn。

证据强度：完整静态调用链和权限矩阵确定；未启动真实 Tauri/付费模型执行。已有 assistant controller 测试 fake stopTask 成功，不覆盖跨 owner。0076 done:126-129 明确承诺“收起不取消、明确停止要取消”，没有找到此缺口的开放任务。治理前旧缺口，后续 full 任务能力扩展提高了风险。

建议边界：单独设计任务控制授权，允许 pet-chat 对当前 suite 的 quick-owned task 按 taskId 停止，并按记录的实际 owner/requestId 取消对应 registry entry。不要宽泛开放所有 assistant mutation，也不要停止同窗口无关任务。加入原生跨窗口任务停止和前端错误回归测试。

## A4 [P2] 快捷回合终态吞掉持久化失败，先显示成功，再永久阻塞后续提交

主要位置：src/chat/companion-turn-coordinator.ts#L360-382，尤其 373。
输出：src/bootstrap/quick-input-view.ts#L250-267。

触发：用户/assistant 占位已写入，但回复正文/终态 updateMessageContent 因 SQLite/磁盘失败。影响：气泡声称 completed 并显示只有内存里的回答；历史仍是空白 streaming。后续快速输入因为 retained failed write 被 blocked:append-failed，界面没有 retryFailedWrites 入口，重建窗口会丢失未保存文本。

实际调用链：settleTurn 先删除 activeTurns，再 await persistence.flush().catch(()=>undefined)，随后把 entry.terminal 和内存 assistantText 交 onTurnSettled；quick view 原样发布 success bubble。coordinator 创建 persistence 时没传 onWriteFailure，也没在公共返回 API 暴露 retryFailedWrites；主聊天的保存失败/重试 UI 不会接管快捷窗口的内存失败队列。

复现器 /tmp/zpet-audit-quick-save-repro.ts：真实 coordinator/store，将 updateMessageContent 替换成 disk-full，模型发 delta + completed，然后读取持久化 store 并再提交。
  submission = submitted
  reportedOutcome = completed
  reportedReply = This reply is not saved
  persistedReply = ""
  persistedStatus = streaming
  nextSubmission = {status: blocked, reason: append-failed}

演进/任务：治理前存在；0109.10 的持久化失败反馈治理主要覆盖完整聊天，quick surface 没收敛。不是 ZP-2026-0149.1 的上下文预算计划。

建议边界：模型完成与存储完成应分别建模；只有已持久化终态可作为可跳转历史的成功投影，失败应保留回答并提供明确重试路径。把 main/quick 共用的回合持久化故障处理收敛到 runtime，避免两个 UI 各自维护隐性保证。

## A5 [P2] 快捷输入遗漏 skillsSnapshot，显式 $name 与内置说明书完全不生效

主要位置：src/bootstrap/quick-input-view.ts#L220-227。
对照：src/chat/pet-chat-bootstrap.ts#L108-123；src/chat/pet-chat-ai-responder.ts#L160-165 （HEAD）；src-tauri/src/commands/ai/streaming/mod.rs#L113-115。

触发：用户在快速输入使用 $zpet-guide 或其他显式 skill。影响：默认 factory 从未装配 skillsSnapshot，responder 完全跳过 skills metadata/body；quick 原生 app_tools=false，不能再用 skills_load 补救，所以入口承诺的显式技能不工作。表现不是预算剪枝，而是输入根本缺失。

证据：quick 默认工厂唯一调用只传 aiSettings/suite/persona/knowledge/preferences/registry。full bootstrap 显式调用 chatSnapshot(suiteId)；responder 不自行加载技能，只有 skillsSnapshot 非空才装配。A2 同一真实 quick harness 发 $zpet-guide，捕获 hasSkillsSnapshot=false。native skills_chat_snapshot 本来授权 pet-quick-input（skills.rs:405-421），不是缺权限。

演进/任务：此前入口装配漂移，2026-10-07 0110 done:36 仍宣称“快速输入……沿用现有显式 Skill / 控制台入口”。0149.1 只规划预算优先级/边界/host 提示剪枝，不包含入口 wiring，宜独立修复。

建议边界：统一 send-boundary context factory，quick 与 full 均用 immutable suiteId 获取同样的 bounded snapshot；显式 skill 获取失败应有可见降级/诊断。补 default bootstrap integration 测试，不仅测试注入自定义 responder 的 happy path。

## 结构性债务与排除项（不重复计算为新高危发现）

1. Chat Runtime 尚未成为完整的生命周期所有者。main chat、quick bootstrap、headless coordinator、reply controller、native task/stream registry 各自保存上下文、取消和终态事实；A2-A5 是可验证的能力漂移，不是按文件行数作评价。doing 0018 可作为持续收敛 umbrella，但具体缺陷应独立验收。
2. skills 的两条加载路径来源一致性不一：skills.rs:140-158 明确 global descriptor 取持久缓存；build_chat_snapshot:373-392 读取现在的正文，却原样使用缓存 fingerprint；project_skill_load:733-735 同条件会返回 skill-changed。因此修改过的 global SKILL.md 通过显式 $name 路径可携带旧 fingerprint，新工具路径却拒绝。此项静态确定，未做 native runtime 复现，建议把 snapshot 和 tool load 的读取、正规文件检查、指纹校验整合为同一 primitive 后加针对缓存修改的测试。进一步发现 read_entry_capped 直接 File::open/read_to_end，chat snapshot 没有 tools 路线的 is_file 复核；特殊文件阻塞风险只记录为未复现边界，不升级结论。
3. 0149.1 已明确记录 system/guide END 边界被最终截断、重复 host prompt、预算优先级等问题；0149 规划 persona schema 清理。均是既有计划，不伪装为本次新增发现。并行编辑看起来可能触及相关路径，所以本审查不评价进行中的实现。
4. Pi TS/Rust/JS 与应用工具 schema 存在多层镜像，但有 capability/contract/worker 回归门禁；本轮未找到可确定的 schema 漂移。Pi 已实际淘汰 genai、自写四协议 transport、WebView AI SDK，并非继续积累并列执行器。
5. 助理 broker 同时承担 task authority、file policy、approval、execution、host app tools，后续拆分应围绕 ownership/authority，不只按代码长度切块；当前私有根拒绝、持有文件身份、历史查询预算和取消检查均有实际实现。

## 已检查范围、反证与未验证

- AI：设置 state/sanitize/持久化外部合并；service/model selection；gateway bridge/runtime adapter；native credential routing；Pi JSONL framing/operation v7、worker exit/timeout/cancel、connection-scoped auth、model resolver/provider catalog。
- Chat：bootstrap main/quick、coordinator/reply controller、消息分支/context projection/skills assembly、history persistence 的 queue/failed-write/retry 语义；native chat_database append/update/revision 的事务及 suite 验证。SQL 使用绑定参数，没有把文本拼入 SQL 的可确认问题。
- Assistant：native TaskGuard owner 与 suite 范围、权限审批、私有根拒绝、file pinning、shell/web search、app-tool schema/host confirmation、history 查询范围/预算/取消、stream registry 和前端 task controls。未把显式批准的 quick task-level full 策略误报为未授权功能。
- Skills：registry/global cache、按需 list/load/reference、显式 invocation、metadata/body bounded reads、fingerprint 与来源标记。reference reader 的路径/分页/哈希校验有对应实现，未找到可确定的路径穿越。
- Story/adventure：冻结路线与 controllers、epoch/abort、world+turn 保存和 local storage compare-and-set 冲突处理；未发现相同确定度的新问题。没有因为原型冻结/行数大而给问题等级。
- 不声称真实 provider、macOS Tauri 窗口、Windows/DComp、native shell 实际停止或真实 SQLite 磁盘满的 E2E 已通过。本轮运行的是明确输入/时序的生产 TS 复现，A3 为权限/调用链证明。Root 单独运行全量 npm test/build/docs，其结果由 root 汇报。
- 没有穷举所有工具参数或所有文件竞争；native blocking I/O/扫描锁的性能风险没有测量，不当作已发生卡顿。


## z-pet native / ops 架构健康审查

审查日期：2026-10-24；工作区 `/Users/qzq/Project/z-pet`，分支 dev，审查时 HEAD `22d7959542db72c341ff4b991cec6cc3f475980a`。基线：2026-10-07 的 ZP-2026-0109 架构治理（91c4283c）。只读审查，未改产品代码/提交/发布；复现全部位于 `/tmp` 与独立临时 AppLocalData。工作区已有修改未触碰。

## 确定的 actionable findings

#### N1 — P1：镜像下载回退持有 updater mutex 再次等待同一把锁，必挂起

- 主定位：`src-tauri/src/commands/app_update.rs#L765-777`。关联：同文件 `616-617`（每下载 chunk 取锁）、`810-814`（失败路径取锁）。
- 触发：GitHub 主源下载失败/持续低速，镜像 manifest 匹配，进入 Gitea 回退分支。767 行的 `MutexGuard` 活到整个 match 分支结束；775 行在 guard 仍持有时 await `download_stream`。镜像正常送出第一个 chunk 后，内部再次 await 同一非重入 mutex。即使镜像请求先失败，777 行的 `fail_download` 也再次取同锁。
- 影响：下载 promise 不完成；native 状态永久停在 Downloading；检查/快照/安装等使用同 manager mutex 的命令同样无法返回。不能靠前端重试恢复，只能结束进程。
- 证据：源码锁生命周期确定；隔离 Rust/tokio 复现保持完全相同的外层取锁→await 内层取锁结构，100ms timeout 为 true。`/tmp/zpet-audit-native-repro/main.rs`、`results.txt`。这不是通过真实网络/安装调用的 E2E，避免夸大验证范围。
- 建议归属：native updater owner。把 progress 修改放独立短作用域，释放 guard 后才 await；为成功回退和失败回退都加真实 manager/download abstraction 的 async 测试。
- 任务覆盖：`docs/tasks/verifying/ZP-2026-0112-desktop-release-and-update-strategy.md` 已列切源/可恢复下载/静态 fixture 未验收。应作为 0112 的验收阻断，不宣称已完成的任务退化；代码在基线后新增。

#### N2 — P1：恢复期间 canonical 不可读被当作“未引用”，启动清理会删除 last-good 所需资产

- 主定位：`src-tauri/src/commands/preferences/store.rs#L398-416` 与 `src-tauri/src/commands/preferences/imports.rs#L200-228`。跨端：`src/state/pet-preferences-bootstrap.ts#L178-181,508-515`（root 已复核）。
- `has_committed_operation`、`canonical_references_asset` 把读取失败/损坏全部压成 false。reconcile 的注释明确写“引用检查失败按未知处理，保留现场”，实现却落入 `StaleWithAssets`。
- 触发：存在 assets-installed journal（提交后通知前退出或 operation ID 链断裂），canonical 后来损坏/不可读，last-good 仍可恢复且引用此资产。bootstrap 在 repository mount/ready 判定前先 reconcile，并按 StaleWithAssets 逐个调用 deleteAppDataAsset。
- 影响：本来可恢复的 preferences 对应资产被不可逆删除；恢复 last-good 只恢复元数据，原套装图片已不存在。不是仅留下孤儿或弹恢复提示。
- 原码直接复现：隔离 rustc harness 用 `#[path]` 引入现有 preferences store/imports 源码（仅 diagnostic no-op stub），初始化并提交 import，再提交一次保证 last-good 含资产，损坏 canonical；输出：`load = RecoveryRequired`、`reconcile = StaleWithAssets(user:imported/pkg-1/asset)`、`restore_last_good = Ready(revision=3, same asset reference)`。文件 `/tmp/zpet-audit-native-repro/main.rs`、`results.txt`。
- 建议归属：preferences repository/import lifecycle。以三态或 Result 返回引用/回执检查，unknown 一律保留；recoverable canonical 状态下禁止 destructive reconcile；restore 后再决定。需要覆盖损坏 canonical + last-good + journal 的集成 fixture，而非仅正常 journal stage 单测。
- 任务覆盖：原代码早于0109，不是新回归；应归为此前恢复契约没有兑现的遗留高风险。root 已另外复现 service submit 剥掉 operationId，使本应 Committed 的正常崩溃窗口进入 RecoveryRequired，这属于独立 P2，勿与本 finding 混写成一个根因。

#### N3 — P1：新 headless importer 的批次回滚删除同批此前已提交的套装资产

- 主定位：`ops/import-zpet.mjs#L659-675`（仅批次开始读一次 IDs/receipts）、`450-480`（回滚保护仅看 preRun IDs）、`573-587`（提交失败触发回滚）、`727-756`（顺序导入却不更新已提交归属）。
- 极简触发：`node ops/import-zpet.mjs --app-data <stopped-fixture> --apply a.zpet a.zpet`。两条参数内容相同，content hash 派生相同 instanceId/operationId。两条在批处理准备阶段均判 importable；第一条成功提交；第二条生成新 suiteId，导致同 operationId 的 fingerprint 不一致，commit 返回 invalid-request；回滚不认识第一条刚提交的资产归属，删掉它。相同内容不同文件名也成立。
- 原码直接复现：`/tmp/zpet-audit-native-repro/import-duplicate.mjs` 用实际 `runImportZpet`、真实 manifest/archive/import/TS repository、隔离 canonical/index 运行。输出 `/tmp/zpet-audit-native-repro/import-duplicate-results.json`：第一条 imported revision13、verification unresolvedAssetRefs=[]；第二条 commit-invalid-request；rollback.deleted=`user:imported/zpet-8b55c482f471e4a2/idle`；最终 index.assets=[] (revision3)，canonical 中 Audit duplicate 套装仍引用该 ID。
- 影响：一个合法批量 CLI 输入把此前同批成功结果破坏；回执还保留第一条 verification 成功。工具会先备份，故可人工恢复；但不是自动回滚一致状态。
- 建议归属：ops import transaction boundary。处理前按 operation ID/content 去重，并在每次 commit 后更新归属；回滚只能撤销本次操作真正新建且未被任一已提交 canonical 引用的资产，而非整个批次开始时的集合补集。对重复包、相同 content 不同路径、共享 instance-id 的后续失败增加测试。
- 任务覆盖：ZP-2026-0148 在 2026-10-24 已 done，现有20测试覆盖单独重跑幂等和旧资产保留，但漏了同批重复/部分成功后的回滚。属于新回归，应建 follow-up，非只等待未完成验收。

#### N4 — P2：renderer 与 native 各自拥有更新状态机和定时器，已下载包与 UI 状态分叉

- 主定位：`src/update/app-update-service.ts#L145-176,250-280`。关联：`src-tauri/src/commands/app_update.rs#L338-351,405-423,895-903`。
- NativeSnapshot 类型只列 autoCheckEnabled/available/progress，loadSnapshot 只返回 autoCheckEnabled；事件监听只转发 progress，忽略 status/error/available。前端另建 idle 开始的状态机，另排 30秒/12小时检查；Rust 已经排同一 cadence。
- 触发路径A：下载已 Ready，关闭/重开 console；native 仍 Ready，但新 renderer 忽略 snapshot.status/available，显示 idle；其30秒检查调用 native check。native busy guard 不含 Ready，417-423 清除已下载 pending_update。
- 路径B：console保持打开，native自身12小时检查把 Ready→Available并清掉 bytes，renderer忽略 snapshot状态仍显示 Ready；点击安装 native报 not-ready。路径C：native fail_install保留 Ready允许稍后重试，renderer catch转Error，UI语义不同。
- 影响：已下载内容丢弃、无端重复下载、重开窗口丢失任务状态、按钮可用性错误；违背0112“Rust app-managed state唯一持有，多窗口只订阅状态”。
- 证据：实际当前 TS service 经 esbuild编译、注入含 Ready 的 adapter snapshot，重开后 getSnapshot仍idle/undefined；执行其已排定 check 后native模拟按实际源码清bytes。输出先前已发送root（`native ready snapshot versus reopened service: ready idle visible update: undefined`；`after reopened renderer scheduled check: available available cached package bytes: 0`）。这是TS单元级复现+native源码调用链，不是实际更新安装E2E。编译产物 `/tmp/zpet-audit-native-repro/update-service.mjs`。
- 建议归属：update facade/native manager。renderer应订阅完整native snapshot，只发命令；定时调度唯一归native；检查不能无条件抹掉Ready缓存。用同一manager验证窗口重建/后台timer/install busy失败。
- 任务覆盖：0112 verifying，现有未验收项足够容纳，作为验收阻断。

#### N5 — P2：更新 quiesce 的“禁止新任务”与“注册活动任务”无共同原子边界

- 主定位：`src-tauri/src/commands/update_quiesce.rs#L22-39`；`src-tauri/src/commands/ai/streaming/registry.rs#L32-60`。同型：hatch pipeline `106-129`、chat_event_relay `447-460`。
- 确定的合法交错：任务 register 先读 INSTALL_ACTIVE=false；被切走；begin_install CAS=true，检查三个registry为空，成功返回安装guard；register继续取得自己的registry mutex并插入，任务在安装已开始后启动。Acquire/Release只保证可见性，不使独立的 check+insert 原子。
- `chat_event_relay.rs:239-275` 的 renderer `companion-stage-requested` 路径甚至没有 INSTALL_ACTIVE 检查，可在安装guard存在时直接注册新handoff。
- 影响：更新安装可以在真实AI流/交接/生成任务开始后退出，丢正在工作的结果；“统一活动任务gate”不是稳定生命周期保障。窄竞态，不声称每次更新都会遇到。
- 建议归属：host lifecycle gate。所有新工作从同一个 reservation/permit manager 原子获取RAII工作许可；install通过同manager拒绝新许可并检查存量。避免靠多个相互独立的boolean前置判断。补确定性barrier并发测试，且覆盖renderer/native两条handoff入口。
- 任务覆盖：0112 verifying明确包含“安装前活动任务gate/不强制打断”，作为验收阻断；基线后引入。此项静态交错证明，未运行真实安装/重启。

#### N6 — P2：headless importer 的 Windows 运行中实例检测始终漏掉正常进程

- 主定位：`ops/import-zpet.mjs#L69-75,166-188`；依赖 stopped-instance 门禁 `630-641`、独立文件slot `199-230`。
- win32调用 `tasklist /FO CSV /NH`，返回第一列只有镜像名，例如 `"z-pet.exe","1234","Console","1","45,000 K"`。匹配器却只识别 mac `.app/Contents/MacOS/`、`target/debug|release/z-pet`全路径与`ops/run-tauri.mjs`，不可能匹配此CSV。
- 证据：仅在/tmp建假tasklist脚本返回上述CSV，通过临时PATH注入调用现有 `findRunningPetProcesses({platform:'win32'})`，结果[]。没有接触真实Windows或用户进程。fixture `/tmp/zpet-audit-native-repro/bin/tasklist`。
- 影响：用户未传force仍可对运行中的Windows AppLocalData写入。Node engine和Rust engine没有共同进程间锁，两者read/check/write的revision CAS只在自身边界内串行；可相互覆盖canonical/index。运行中门禁是CLI明确声称依赖的边界。
- 建议归属：headless ops driver。按平台解析真实进程输出，识别 z-pet.exe；更稳妥的stopped-instance ownership应是共享跨进程lock或显式native管理的独占lease，而非进程名best-effort。至少加入真实tasklist fixture。
- 任务覆盖：0148 done明确把Windows实机复核留后续，不当作完成了跨平台验收；这是当前代码实际错误，应follow-up。

## 次级确定问题 / 结构债，供按量选择

#### H1 — P2（较低曝光）：hatch注册活动ID后写marker失败会永久遗留busy

`src-tauri/src/commands/hatch_tasks/pipeline.rs#L123-139` 在129插入 HashSet，134写pipeline state失败直接 `?` 返回。唯一移除在background末尾，但此时线程尚未spawn。因此磁盘/权限/marker不可写一次失败，重试见ID存在只返回snapshot不执行；新 updater 的 has_active_pipeline 也永远busy到重启。应RAII注册或spawn前失败显式撤销。冻结Lab产品入口限制正常曝光（仍保留开发/原生API），未跑外部authoring CLI，因此优先级低于N1-N6；不要误写成当前全用户必现。

#### A1 — 行为契约测试落后于新增 ownership / async lifecycle

Rust updater本文件测试仅7个纯逻辑测试：platform unsupported、near-completion、serde status、mirror identity、low-speed math、scheme校验、failure fields。没有覆盖download→fallback→error完成、窗口重建同步、两层timer、install与注册竞争。因此全套通过不意味着更新工作流验收。N1/N4/N5是同一测试架构缺口在不同边界的表现，建议将manager IO与调度注入，使确定性状态机/并发fixture成为0112门禁；不是再加源码包含字符串断言。

`src/runtime/pet-runtime-import-boundary.test.ts#L4-10` 只扫3个文件中的一个禁用字符串，不能发现新文件、间接依赖或barrel反向依赖。AI源码边界测试更广但仍有部分positive string assertions，且扫描包括test sources。适合当cheap smoke fence，不宜对外等同完整架构依赖门禁。root负责全仓dependency图的最终结论。

#### A2 — 中央代码组织地图与实际新域偏离，文档健康检查不覆盖此新鲜度

`docs/architecture/codebase-organization.done.md#L3-6,28-35` 最后更新2026-06-10，AI描述仍为AI SDK adapter，新增update/assistant/skills/story等ownership未在中央组织事实里反映。`ops/check-docs-health.mjs#L70-75` 强制freshness的只有4篇架构文档，未包括这个用于后续归属判断的地图。因此docs:check通过可与中心地图过期共存。建议把关键owner地图纳入变更触发/verified anchor，避免盲目规定所有文档按期刷新。此项是结构债，不与可复现bug混列成严重漏洞。

## 覆盖与排除说明

已读路由skill、docs/README.md、0109基线、0112验证任务、0148任务及相关native/asset/backup/hatch/IPC/host窗口文档。重点扫描了 preferences store/imports、app-data assets与staging/index CAS、package file路径/导入导出、备份及恢复事务、hatch执行/队列、updater全生命周期、native窗口/单实例、diagnostics、skills registry与local file读取、capabilities以及构建/发布/CI/ops入口。AI/assistant/chat_database业务由其他子代理主审，此处只追踪update gate、handoff和pinning等交叉调用。

- backup采用spawn_blocking、临时文件+sync、加密封装；进程内事务崩溃语义文档有明确局限，未以已承认能力边界重复报bug。没有执行真实恢复/用户备份导出。
- app-data index具revision CAS、进程mutex、路径与符号链接检查。未把需要恶意本地并发文件替换、缺少真实入口的猜测报成漏洞。
- skills reference读路径已有pinned descriptor/hash/TOCTOU防护；没有确认新的越界读漏洞。
- IPC插件store权限较宽是0109.6已经明确接受的剩余约束，不作为新发现重复升级。
- window最近的focus/topmost/close path与Windows单实例改动已检查，未确认新的高置信问题；未做UI/DComp实机验收。
- diagnostics读取/保留/字符串脱敏边界已检查，无新增确定findings。未读取用户私有正文诊断。
- suite export直接fs::write相对备份原子写较弱，覆盖目标遇磁盘失败可能截断；未单列P级，因为优先收敛已复现数据完整性问题且此处不是新增变动。
- Node importer新增第三个preferences writer（Rust production / TS browser / TS Node），源码重用减少语义重复，但fs driver与原生锁域不是共享边界。0148的stopped-instance契约必须在实现上可信；N3/N6即该边界未封闭的具体证据。

## CI / 实测结果与限制

- 本代理运行 `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib --quiet`：**493 passed, 0 failed, 7 ignored, 500 total**；测试执行10.45s、exit0。出现已有unused_mut/private_interfaces/dead_code warnings（assistant测试/工具注册），不是本次阻断。未运行ignored或release install。
- root报告JS：369 test files、4942 passed、1 skipped；build和docs:check通过。此处不重复跑JS全量。
- 原码隔离复现：N2 corrupted canonical/lastgood/journal；N3 duplicate CLI batch；N6 platform output parser。N1等价锁结构timeout、N4实际TS service注入fixture；N5确定性源码交错，明确不是实际安装E2E。
- `.gitea/workflows/ci.yml:56-66` 跑npm test/build/docs；`100-111` macOS跑完整Rust测试、一个指定ignored bundled-worker测试、构建并验installed runtime。fork PR拒绝在自托管runner执行，checkout之后删含token的remote，未见需要新报的泄漏路径。
- Windows为手工workflow，`windows-manual.yml:52-71` cargo check + single_instance测试 + NSIS/installed-runtime验收；runner decommissioned是已知事实。0112维护者已明确“无需恢复Windows runner、正式Release手工”，不把这个产品/运维决策误报成架构缺陷。应保留Windows实际包更新验收为0112明确未通过门禁；本次macOS结果不能证明Windows路径。
- 未联网拉取/验证发布feed，未使用签名私钥、未构建发布安装器/更新真实应用。

## 汇总建议

立即优先处理数据恢复/CLI回滚两个删除资产问题（N2/N3）。0112留在verifying直到N1/N4/N5以及实际跨平台安装验收完成。0148后续补幂等批次和停止实例隔离；不要把本次问题化约为“大文件过大”，核心是新生命周期引入后owner/transaction/lock边界没有共同约束。


## z-pet 架构健康审查：运行时、控制台、窗口与图库

审查时间：2026-10-24；审查者：子代理 audit_runtime_ui。范围为父任务的前端运行时/控制面子审查。

基线：上轮治理收尾 91c4283c（2026-10-07），本次稳定引用 22d7959542db72c341ff4b991cec6cc3f475980a（dev）。工作区有并行改动，未更改、提交或还原任何产品代码；下列发现涉及文件在探针执行时没有本子代理产品改动。临时 Vitest 探针执行后已删除，日志保留 /tmp。依赖图从两个 immutable git refs 读取，完全不包含工作区并行改动。

结论：4 个有确定调用链和失败回归探针的 P2 问题，其中 2 个是治理之后的新回归、2 个是治理之前遗留缺陷。问题集中在编辑草稿所有权、异步状态转换与跨窗口实体身份，而不是文件长度或已确认的模块循环。主 runtime 快照 generation、scheduler/orchestrator 的既有定向测试通过。另有 2 类结构性债务和 1 个低优先级生命周期清理缺口。

## 可操作发现（按影响排列，同级）

#### F-UI-01 [P2，新回归] 后台更新服务通知会无条件重建控制台，清除正在编辑的非法/失败草稿

- 直接位置：src/console/app.ts#L647；重建路径 app.ts:472-479。
- 触发源：src/update/app-update-service.ts#L79 默认 30 秒首次检查；310-321 每次 checking/结果状态发布；335 下载的每次进度都发布。
- 条件：用户停留属性页，已输入尚未成功保存的字段内容（本次用超过 6 行的性格字段）；后台检查更新或下载状态发生变化。无需主动离开页面。
- 调用链：appUpdateService.publish → app.ts 的全局 subscribe → syncMarkup → cleanupMountedConsoleSectionInteractions → consoleMarkupHost.innerHTML 重建 → traits panel 从已持久化 draft 再挂载。编辑 DOM 和 closure 所有的 hasInvalidDraft/activeField 等丢失。traits 导航 capture guard 只拦截导航点击，不能拦截该重建。
- 结果：用户输入被静默替换为持久化旧值，编辑态/光标也丢失。下载期间的高频状态通知扩大复现概率。
- 实证：使用真实 mountPetConsoleApp 和 createAppUpdateService（注入 supported 的 fake adapter），输入“一…七”7 行，然后 checkForUpdates；期望 textarea 仍为 7 行，实际变回默认性格。失败日志 /tmp/zpet-audit-runtime-ui-probe.log，129 ms。
- 版本：全局 updater subscribe 的引入归属 38bcab01a，2026-10-10，属于 0109 治理后新接线。
- 既有任务：docs/tasks/done/ZP-2026-0146-traits-inline-editing.md#L19、32、46、62 声称非法/失败草稿受保护；当前只保护字段切换/失焦/导航，没有覆盖外部服务通知。0138/0142 仍 doing，0149 ready，但未找到明确覆盖该生命周期问题的任务。
- 建议边界：更新状态仅局部刷新更新区域；或者把草稿及其保存版本放入跨 remount 的 controller，并让所有重绘入口遵守同一编辑生命周期。回归必须覆盖“非本页 service publish + dirty/invalid/save-failed/pending editor”，不是只模拟点击导航。

#### F-UI-02 [P2，新回归] 属性自动保存旧队列会在用户修正非法内容后重新写入，覆盖更新的值

- 直接位置：src/console/traits-panel.ts#L554-562；排队入口 516-521；非法输入分支 583-597。
- 可复现时序：A 合法输入开始慢保存 → B 合法输入进入 queuedTraitsDraft → 用户再输入非法值 → A 完成，因为 hasInvalidDraft 在 554-556 提前 return，B 留在队列 → 用户修正为 C，isSavingTraits 已 false，直接保存 C → C 完成后 559-562 再 drain 旧 B。
- 结果：提交顺序 A,C,B，最终持久化 B；用户最新输入 C 被旧请求覆盖，输入框可能仍显示 C，页头却显示已保存。
- 实证：真实 mountTraitsPanelInteractions + 真实 renderPetTraitsHeaderStatus/renderPetTraitsPanel，注入可控延迟 setActiveSuitePersona。期望 writes=[[A],[C]] 且 final=[C]；实际 writes=[[A],[C],[B]] 且 final=[B]。/tmp/zpet-audit-traits-queue-probe.log，73 ms。
- 版本：queuedTraitsDraft 接线 f2474b882（2026-10-24 18:04）；字段就地编辑 3217176d0（2026-10-24）。属于本轮新增状态机回归。
- 既有任务：0146 已 done；该任务所称“最新提交门禁”只给发出的保存请求编号，不给每一次用户输入编号，不能证明队列内容较新。未找到单独 ready/doing 修复任务。
- 建议边界：对每次输入（含非法输入）维护单调 edit revision；新输入 supersede 旧队列；结果只能提交其对应版本，排队内容必须新于已确认/当前版本才能 drain。增加“saving → queued valid → invalid → resolve → corrected valid”交错测试。

#### F-UI-03 [P2，遗留] 聊天窗口已关闭并恢复桌宠后，迟到的 ready 激活仍能再次隐藏主桌宠

- 直接位置：src/shell/pet-chat-handoff.ts#L378-393，尤其 391-393。
- 对冲路径：recover 344-375；ready listener 413 fire-and-forget；closing listener 427 发起 recover；native destroyed 同样恢复。
- 条件：ready 处理通过入口 state/handoffId 检查后，停在 getMainWindow 或 markHiddenByChatHandoff 等异步调用；此时 chat close/destroy/failed 先触发 recover 并完成。
- 调用链：activateChatStage 只在 379 检查一次所有权；await 之后不重新验证。recover 已清 listeners/currentHandoffId、show 主窗并置 desktop；迟到 activate 仍执行 hide，并置 chatDocked。
- 结果：聊天窗已不存在，主桌宠被再次隐藏且 controller 留在 chatDocked，失去预期自动恢复机会；用户需托盘等额外恢复。
- 实证：真实 controller，延迟 markHiddenByChatHandoff；ready 进入等待后 recover('chat-window-destroyed') 完成，再释放原等待。期望 {state:'desktop',visible:true}，实际 {state:'chatDocked',visible:false}。/tmp/zpet-audit-handoff-probe.log，5 ms。桥接/窗口 API 为注入 mock，未做 Tauri 实机窗口竞态验收。
- 版本：主要激活/恢复逻辑来自 2026-06-02 至 06-04，早于 0109；不能写成 10 月新引入。
- 既有任务：未在 ready/doing/verifying 找到针对 chat ready/recover 竞态的任务；存在 resize 与 DComp handoff 任务，但不是此 controller。
- 建议边界：交接 transaction/generation 应拥有异步窗口副作用；recover/dispose 取消旧 transaction，迟到操作必须被丢弃或显式补偿。单靠 await 前检查不足；测试 ready/close、begin/recover、dispose/ready 的交错。

#### F-UI-04 [P2，遗留] 图库详情窗口缺少源套组和条目类型，切换套组后改名写入错误数据域

- 源协议：src/shell/pet-gallery-preview-window.ts#L8-15 与 src/gallery/pet-gallery-preview-app.ts#L10-17。仅带 itemId、src、title、editable，没有 suiteId 或 kind。
- 直接错误路由：src/gallery/pet-gallery-preview-app.ts#L528-531。findGalleryItem 207-212 仅在当前 active snapshot.galleryItems 寻找；不存在就当成 system item。
- 条件：打开套组 A 用户图片详情 → 在控制台切 active suite 到 B → 原详情窗口仍显示 A 图片，用户改名。
- 结果：A 条目名字没有改变，但把该 user item id 写入 app 级 gallerySystemItemNames，UI 结束编辑并表现为成功。若 B 同时拥有相同 item id（套组复制可保留 id），还存在误改 B 的路径；本次直接验证的是错误 system override 路径。
- 实证：真实 mountPetGalleryPreviewApp + sandbox preference envelope storage 事件，A 图预览期间切到 B 后改名。期望 {name:'A renamed',systemOverride:undefined}，实际 {name:'A original',systemOverride:'A renamed'}。/tmp/zpet-audit-gallery-probe.log，52 ms。
- 保留旧图/对新 active suite 查询的路径：697-710。操作层 user rename 仍是 activeSuitePlan，system rename 是 app field，后者没有源 user item 判定。
- 版本：此路由主要归属 d5b77de16（2026-09-22），早于 0109；不是新回归。
- 既有任务：未找到明确绑定跨窗口 gallery source identity 的 ready/doing/verifying 项。独立于父审发现的 activeSuitePlan rebase 串写；即使修好 rebase，这个 UI 协议仍会把 user item 当 system item。
- 建议边界：payload 固定 {suiteId,itemId,kind}；详情窗口操作始终针对源实体；源实体被删时明确不可编辑/冲突，不得因“当前 active 查不到”而换数据域。补 A→B 切换、A 删除、A/B 同 id 以及窗口重用的集成测试。

## 结构性债务与前次治理兑现程度

#### D-UI-01：preview 仍绕过 compiled runtime DTO 边界（前次治理时已存在）

src/runtime/action-preview-session.ts#L4 导入 pet-app 的混合 projection 类型；142-144 又将 editor action group spread 在 compiled DTO 之后。这使 authoring 对象覆盖刚编译过的 editable/materialPool/summary 等字段，preview 没有真正只消费单向 adapter 的输出。

src/runtime/pet-runtime-contract.ts#L119 的 summary:any 进一步取消类型边界；100-106 定义了 Diagnostics 接口但未用于该字段。单向显式映射存在于 src/pet-app/runtime-action-adapter.ts#L7-65，方向正确，却被 preview 路径绕过。

现有 src/runtime/pet-runtime-import-boundary.test.ts#L5-9 只扫描三个文件是否包含字符串 pet-action-editor-model，不能检查间接类型依赖或 editor 数据重新扩张 runtime DTO。这不是已证明的用户故障，属于需要收敛的结构债；当前改动由 f5ac84ce（2026-10-07）就已引入，所以 docs/tasks/done/ZP-2026-0109.1-runtime-action-dto-and-snapshot-boundary.md 的目标只部分兑现，而非最近突然回退。

建议把 authoring preview 的调整也通过显式 compile adapter，runtime-only projection 与 editor projection 分型；用 AST/layer rule 检查真实依赖方向，并用 contract test 验证输出字段白名单。不要为了文件拆分而重新设计 scheduler。

#### D-UI-02：值依赖图没有循环退化；新增依赖说明少量 domain helper 的目录归属继续模糊

依赖图：/tmp/zpet-audit-dependency-graph.json；可重跑脚本：/tmp/zpet-audit-dependency-graph.cjs。

方法：从 91c4283c 与 22d79595 的 Git 对象逐个读 src/**/*.ts，用 TypeScript AST 排除显式 import type/export type/纯 type specifier；排除测试、声明、e2e-*、测试 helper/fixture/fake；包含值 import、值 re-export、字面量 dynamic import，解析本地 .ts/index.ts。此图按语法而非 type checker 推导 import 的实际代码生成；动态边也计入。被排除的 fixture/e2e 入口引用列在 unresolved 清单，不是缺失源码。根审补充按文件名前缀排除 e2e-* 后的数据以本报告总表为准。

| 指标 | 0109 治理基线 | 本次 HEAD | 差异 |
| --- | ---: | ---: | ---: |
| 纳入节点 | 379 | 395 | +16 |
| 本地值依赖边 | 1190 | 1240 | +50 |
| 大于 1 节点的强连通分量 | 0 | 0 | 0 |
| runtime/state/asset-store/suite → pet-app/console/gallery/playground/chat | 6 | 6 | 总数不变 |

新增反向目录引用：state/pet-preferences-service-operations.ts:8、state/pet-preferences-service.ts:13 → gallery/pet-gallery-batch-deletion.ts。减少：pet-firefly-suite-import 与 pet-ganyu-suite-import → gallery/pet-gallery-import。

batch-deletion 是纯套组/素材删除计划，函数自身不操纵 UI，因此“目录反向”不是错误，也不存在这张值依赖图里的循环。后续应把域层 planner 与界面 app/renderer 明确分层，让 state 的依赖规则表达语义边界。其余保留的 runtime→pet-app/layout、state bootstrap→pet-app/runtime-environment 也可在自然变动时归入中性 contract/util；不建议单独大搬迁。

#### D-UI-03：残留的 root 事件监听未纳入 section AbortSignal（静态确认，低优先级）

src/console/action-editor-create-group-panel.ts#L772-783 给持久 root 注册匿名 click listener，闭包持有旧 imageMenu/imageMenuTrigger，没有 signal 或手工 remove。此 section 重挂载时其 lifetime 被 abort，但该 root listener 留下；再进 create-group 会继续累积，旧已脱离 DOM 的 menu 被引用。相邻 790 的 change listener 明确使用 signal，可作为一致做法。代码来自 2026-06-24，非新回归。

这是有确定所有权缺口的清理债务；未执行 heap profile 或专门内存探针，不把增长规模、性能影响或生产 crash 作为事实。建议 root/window/document 层监听统一 signal，并补 mount→abort→remount 后只响应一次的测试。

## 覆盖范围与验证

阅读了 docs/README.md、z-pet-doc-routing skill、architecture 索引/overview/codebase、runtime/scheduler/windowing 边界，0109/0109.1 和 0097 UI 治理材料、近期 0146 行为契约。审查采用变更热点、调用链与测试对照，不声称逐行穷举全部源码。

主要深查：console app remount/section lifetimes/preferences adapter/traits save queue/action editor与创建面板；gallery preview协议与操作；shell chat handoff/chat window/render adapters；runtime preview/contracts/scheduler/orchestrator/snapshot plumbing；pet-app runtime projection/preferences/control surfaces/main/bootstrap 组合边界。静态依赖图额外覆盖全部 src 生产 TS。

既有定向测试命令：

npx vitest run src/runtime src/pet-app src/shell src/gallery src/console/traits-panel.test.ts src/console/app.test.ts src/console/preferences-state.test.ts src/console/action-editor-create-group-panel.test.ts src/console/gallery-panel.test.ts --maxWorkers=4

结果：69 files / 974 tests 通过（10.44 秒）；日志 /tmp/zpet-audit-runtime-ui-existing-tests.log。4 个额外故障探针均在期待正确行为的断言处失败，具体结果见各 finding，证明现有覆盖缺少相应交错。临时探针不保留在仓库，不把它们计入“既有测试通过”。

父审负责 canonical preferences/suite/assets/backup；其他子审负责 AI/chat 领域和 Rust/native/ops，因此本报告不重复给相同底层问题计数。已向父审传达 console submitPlan targetSuiteId 与 rebase 目标漂移入口，父审以生产 fake repository 独立复现并负责归档。

没有进行 Windows/macOS 真机多窗口竞态、DComp 实机、GPU/动画长期性能、屏幕阅读器/视觉验收；没有调用真实聊天 API、修改个人桌宠数据或运行网络依赖审计。shell handoff 的时序证据是注入异步适配器，gallery/console 为 jsdom + 真实业务 mount。依赖图不证明运行时行为无环或所有动态装载可达性；只是上述可复核的静态值依赖结论。
