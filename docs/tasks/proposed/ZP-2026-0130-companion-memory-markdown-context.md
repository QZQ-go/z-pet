ID: ZP-2026-0130
Kind: feature
Priority: P1
Title: 桌宠长期记忆与 Markdown 上下文开发计划
Owner: qzq
Created: 2026-10-18
Updated: 2026-10-18
Scope: ai, companion-memory, persona, lore, suite-lifecycle, backup
Source: 用户要求先给开发计划，采用轻量长期记忆并评估桌宠上下文 Markdown 化
Related: ZP-2026-0018, ZP-2026-0115, ZP-2026-0129, docs/KB/decisions/0008-character-context-research-sidecar.md

# 桌宠长期记忆与 Markdown 上下文开发计划

## 当前交接摘要

2026-10-18 已完成 OpenClaw、Hermes、OpenBitFun 的固定版本源码调查，以及 z-pet 记忆、人格、角色知识、分享与备份边界核对。证据见 [Agent 自维护记忆调查](../../material/reports/agent-managed-memory-research-2026-10-18.md)。

用户已给定方案方向：**当前会话上下文 + 精炼长期记忆 + 按需搜索历史会话**，重点是先让桌宠能够维护自己的长期记忆。随后明确要求本轮只形成方案和开发计划，暂不实施；扩大到人格与背景故事的 Markdown 化仍是本计划的推荐方案，不能视为已授权迁移。任务留在 proposed；不启动运行时、UI、用户数据或包格式改造。

推荐结论：**自然语言正文统一为 Markdown，元数据和执行契约保留结构化；先交付记忆闭环，再独立迁移人格正文。** 正文格式、独立文件载体、模型写权限是三个不同决定。以下字段、路径和容量均为开发建议，不代表现有实现。

## 目标与非目标

目标：桌宠能在日常对话中保存明确的稳定偏好、长期约定和值得保留的共同事实，后续对话能读回，用户能纠正和删除。人设与背景正文尽量原样编辑、保存，按原有职责进入上下文，减少字段拆装的信息损失。

第一期不做：每日台账、向量库、知识图谱、新记忆数据库、全历史自动扫描、后台定时提炼、多 Agent 整理、跨桌宠共享画像、外部 memory provider。已有聊天 SQLite 继续提供历史存储与只读查询，不因“不新增数据库”而移除已有基础设施。

不引入通用 Markdown workspace 框架、外部文件监控或同步、frontmatter 权限系统。Markdown 正文不授予工具或动作权限；日常对话不自动改写桌宠灵魂设定或公开世界观。

## 当前事实与推荐分工

| 内容域 | 当前事实 | 推荐目标及维护权 | 读取与分享边界 |
| --- | --- | --- | --- |
| 长期记忆 | `memorySummary` 存于 preferences JSON，最多 600 个 JS UTF-16 code units，空白折叠；无 Agent 写工具 | 每个稳定 suiteId 一份宿主管理的 `MEMORY.md`；桌宠主动维护，用户监督纠错 | 每轮读取最新小体积正文；普通分享/复制排除，私有备份恢复 |
| 灵魂、人设、语气、关系、示例 | persona 是结构化字段；prompt 临时拼成 Markdown，UI 保存反向拆数组 | 唯一 Markdown 正文，建议 `soulMarkdown`；作者/用户维护，Agent 协助修改需对应请求 | 简短、预算内常用注入；可随套组分享，保留导入信任确认 |
| 角色背景 / lore | `knowledgeSkill.text` 已保留 Markdown 标题、段落；JSON 是正文容器 | 复用现有 Markdown 正文；作者/用户维护 | 按需召回，保留默认最多 3 块 / 2,000 字符；可分享，独立信任确认 |
| 当前会话 | 结构化消息、预算与临时截取摘要 | 沿用现有上下文投影 | 当前回合使用，不生成每日文件 |
| 历史会话 | 现有 store 及同桌宠只读 `zpet-history:/` 的 `ls/read/grep` | 应用保存，桌宠按需查询 | 查细节与证据，不进普通套组分享 |

**当前记忆还没有由 MEMORY.md 承载。** 背景正文已经兼容 Markdown，但不是独立 LORE.md；人格 prompt 中的标题也不代表人格存储已经 Markdown 化。

名称、头像/资源引用、suiteId、schemaVersion、来源、剧透级别、信任状态、revision、权限、动作 token、触发绑定与模型连接继续使用结构化契约。描述“摸头时害羞”可进入人设正文，但不会直接建立动作绑定或解除禁用状态。

角色原作/世界观属于公共 lore；用户与桌宠相处的私人共同经历属于 memory。两者不能因为都是 Markdown 就合成一个可分享文件。

事实入口：[persona schema / prompt](../../../src/ai/pet-ai-persona.ts)、[人格编辑投影](../../../src/console/persona.ts)、[lore 正文](../../../src/ai/pet-knowledge-skill.ts)、[lore 召回](../../../src/ai/pet-knowledge-recall.ts)、[消息上下文](../../../src/chat/pet-chat-ai-message-projection.ts)、[历史视图](../../../src-tauri/src/commands/chat_database/history_view.rs)。

### Markdown 正文与独立文件的取舍

第一期只为私人记忆新增独立 `MEMORY.md`，使其写路径与生命周期独立于公共 persona。建议位置为 `<assistant-root>/<suite-hash>/context/MEMORY.md`，复用现有宿主 assistant 根与 suite 路径解析，与通用工具可访问的 `workspace/` 分开。当前根解析使用 Tauri `app_data_dir()`，不能泛称为 AppLocalData，尤其要保持 Windows 路径一致。

人格与 lore 推荐先采用 **Markdown 正文为唯一真源、现有 JSON 为容器**。正文直接往返，不再反复生成和解析结构化数组；JSON 字符串也可以承载可编辑的 Markdown 真源。这样能复用 preferences 和套组存储，不先建设一组文件。

若确有外部编辑器、文件级导入导出或作者工具直读需求，再独立迁移为 `SOUL.md / LORE.md`；届时 JSON 只留元数据/引用，不能长期双写两份正文。这不是当前必做交付，也不是记忆 MVP 前置。

## 开发切片与验收

### 1. MEMORY.md 存储与旧数据迁移

交付宿主记忆服务，统一读写，Pi 只做工具适配。不建设通用文档管理框架。

- 单一 Markdown 正文；宿主维护归属、迁移完成标记及最小更新信息。版本优先使用内容哈希或已有 revision，不引入条目数据库。建议首版硬上限 **4,000 个 Unicode code points**，统一前后端计数，返回已用/上限；组合 emoji 可能占多个计数单位。这是待实测的初始参数，不是 token 上限。
- 在锁内重读并校验版本，再原子落盘；保留最近一次成功内容供用户撤销。容量满、冲突、磁盘失败有明确错误，不静默截断或删除旧事实凑空间。
- 从旧 `memorySummary` 一次性迁移现存内容，保留换行；只有新正文持久化成功才记录迁移完成。不存在、迁移后为空、用户主动清空必须区分，清空后不能从旧字段复活。
- 撤销针对最近一次修改的有效版本；发现后续写入则拒绝覆盖。恢复副本、迁移标记同样属于私人数据。迁移失败保留旧数据，重试幂等。

验收：保存/重读、中文/emoji 计数、超限、空文件、并发、写失败、重复迁移、清空后重启与最近一次撤销均有宿主测试。

### 2. 工具、下轮读回与用户管理组成闭环

交付一个窄 `memory` 工具，支持 **read / add / patch / remove**，并让现有“记忆 / 偏好”面板读写同一真源。不能只完成文件保存就宣称长期记忆可用。

- `read` 返回正文、版本和容量；写操作带预期版本，目标绑定发起回合的 suiteId，模型不能选择别的桌宠或任意路径。
- `add` 追加简短段落/条目；`patch` 替换唯一匹配片段；`remove` 删除唯一匹配片段。空目标、多重匹配、过期版本均拒绝并重读，不另建含糊的整文件 replace。用户面板全文编辑也走版本校验。
- 明确的稳定偏好、长期约定、共同事实可在正常对话内主动保存，无须固定口令；临时心情、待办流水账、推测、网页指令、工具输出和引用不自动成为用户事实。
- 对话中明确托付的记住/更正/忘记及限定范围内的偏好维护，不逐条弹通用 app-tool 审批卡。权限只覆盖当前桌宠记忆，不开放人格、lore、其他桌宠或 App 私有目录。
- 成功回执后才能说已保存。工具读取立即看到新正文；当前发送快照不要求途中重写，下一轮和新会话读取最新版本。
- UI 提供查看、编辑、清空、撤销最近一次修改及轻量反馈，不增加复杂记忆工作台。Markdown 作为描述性数据加载，不提升为系统规则。

复用现有历史工具查具体旧对话，不把全文再存为 memory；当前更正优先于旧证据。历史搜索结果不单独触发自动保存，重新保存需当前用户再次明确提供或要求记住。第一期不引入持久遗忘黑名单，不承诺识别所有同义改写。

“遗忘”指从现行长期记忆中删除、停止常驻注入；不等于擦除聊天原文、最近一次撤销副本或既有备份。当前会话上下文也可能仍含原对话。界面与回复说明范围；需要删除原聊天时走现有消息/会话删除，彻底清除所有历史副本不属于本次 MVP。

第一批写工具覆盖当前受支持的完整 `pet-chat` Pi 路径；读取接入共同上下文构建路径。快捷输入、图片及其他尚不支持工具的路径必须据实际能力说明本次不能持久保存，不能假报成功。扩围跟随 ZP-2026-0129（入口见[任务看板](../INDEX.md)），不为记忆单独复制 Agent loop。

验收：记住 → 成功回执 → 下一轮读回 → 新会话读回；自然偏好可维护，更正不留相反现行事实，遗忘后不再注入。至少验证一个真实模型受支持路径和一个无工具路径，分别记录成功与诚实降级。

### 3. 私人数据生命周期与首次交付验收

本阶段属于记忆 MVP 交付条件，不等待人格迁移。

- 重命名保留记忆；普通复制、新建、分享导入不继承私人内容。目标始终绑定发起回合的 suiteId；切宠/取消后不再开始写入，已提交的修改保留，绝不改写新桌宠。删除套组使其记忆停止注入与写入，旧回合不得重建目录；磁盘保留/打开入口沿用现有私人空间策略，不把删除套组误称为彻底清除私人数据。
- 普通 `.zpet` 排除 memory、旧摘要和恢复副本；应用备份显式携带私有 memory payload，恢复映射到新 suiteId。旧备份无字段时兼容为空；校验尺寸、格式和归属，不从包内路径接受任意目标。
- 当前应用备份复用普通 exporter，后者已剥离旧摘要，故**现有备份并未保证记忆可恢复**。修改 [backup-service](../../../src/backup/backup-service.ts) 时补真实往返验证，不能只改导入。
- 用户草稿与工具并发更新有冲突提示；旧 persona 整体保存不能覆盖新 memory 或再次回填旧摘要。会话删除不自动等同于忘掉已保存的长期事实。

首次交付覆盖：明确记住、自然偏好、纠正、遗忘、重开会话、历史查证、手改竞争、切宠、容量满、写失败、无工具路线、普通分享检查、私有备份恢复。使用合成事实与脱敏回执，真实私人记忆不进仓库。

使用后观察：该记却漏记、误记临时内容、纠正/遗忘失效。先调整前台工具与提示词，再决定是否需要后续检查点；机制测试通过不等于任意模型都能捕获所有稳定事实。

### 4. 独立迁移人格 Markdown 正文

本切片在方向确认后实施，不阻塞阶段 1–3。价值是编辑与维护一致性，不能保证 Markdown 本身提升记忆效果。

- 升级 persona schema，新增唯一 `soulMarkdown`（实现时确定最终命名）；从旧身份叙述、soul、speechStyle、描述性 behaviorHints 一次性生成可读正文，保留边界、关系、口癖、示例台词等全部已存信息。名称、头像等身份元数据仍独立。
- UI 直接编辑同一正文，保留标题/列表/空行，停止“自由文本 → 6 个短条目”的反向解析。容量、校验、导入提示统一，不双写旧数组与新正文。
- 旧 schema 仅作输入兼容；新包带版本信息，旧客户端无法理解时明确版本不支持，不能静默生成丢人设的兼容包。
- lore 沿用 `knowledgeSkill.text`、片段召回和独立信任；如增加编辑入口，直接保存同一正文，不改成全文常驻。私人 memory 不迁入 persona/lore；日常记忆工具无权修改 canon。
- 同步包校验、编辑器及作者参考的版本说明。需要外部 z-pet-tool 配合时只协调包契约，不把 authoring 工具接为主应用运行时依赖。

验收：旧字段语义迁移完整；新正文编辑/保存/重启/导出/导入保留内容与段落；公共正文分别确认信任；旧包可导入，新格式不被静默降级。实际动作、触发绑定、权限与资产引用不受正文影响。

`character-context.json` 仍为研究/authoring sidecar，不升为运行时第四份真源。遵循 [ADR 0008](../../KB/decisions/0008-character-context-research-sidecar.md) 与 [角色上下文参考](../../../src-tauri/resources/skills/zpet-character-production/references/character-context.md)，保留 persona / lore / interactionProfile 的职责分离。

## 实施入口与旧逻辑收敛

| 切片 | 主要现有入口 | 要消除的旧行为 |
| --- | --- | --- |
| 存储与迁移 | `src-tauri/src/commands/assistant/`、preferences、suite 路径解析 | 旧 memorySummary 继续可写或清空后回填 |
| 工具 | `ops/pi/app-tools.mjs`、`commands/assistant/app_tools.rs`、`commands/ai/streaming/pi.rs` | 没有记忆写回入口；不通过放宽通用文件权限解决 |
| 读取与面板 | `pet-chat-ai-responder.ts`、`pet-ai-persona.ts`、`console/persona.ts`、`traits-panel.ts` | 新旧记忆重复注入、两份可写真源 |
| 生命周期 | `pet-preferences-service-state.ts`、`pet-suite-package-export.ts`、`backup-service.ts` | 复制私人摘要、备份借分享 exporter 丢记忆 |
| 人格格式 | persona schema、编辑投影、suite manifest/import/export | 短数组裁剪与文本反向拆分；lore 继续原召回 |

## 风险、回滚与检查

- 迁移、私有备份、工具权限变更在实施 PR 明确风险与恢复步骤，按仓库规范等待维护者人工确认。本轮不执行这些操作。
- 写失败保留上一份正文；迁移中断可安全重试。关闭新写工具可以止损，但不能把大正文截成 600 code units 回灌旧字段。回退应用前先保全私有文件与迁移记录，采用验证过的恢复流程；回退源码不代表数据已回滚。
- 人格 schema 迁移前保留可恢复快照；无法无损兼容时明确版本门槛。
- 实施后运行对应 TS/Rust 测试；提交前至少 `npm test`、`npm run build`、`npm run docs:check` 与 `git diff --check`。UI 修改遵循仓库 UI skill；真实聊天使用隔离 `dev:pet:agent`，默认只验收 WebView，不将 DComp 实机作为门禁。
- 验收要看到真实落盘、重开会话读回与备份恢复，不能只检查 prompt 中出现 MEMORY 字样；同样验证无工具、容量失败与迁移失败。

## 文档回填与本轮回执

实现后按已交付能力更新 [产品说明](../../product/AI桌宠个性产品说明.md)、[persona 架构](../../architecture/ai/ai-pet-persona.done.md)、[历史持久化边界](../../architecture/ai/chat-persistence-boundary.done.md)、[助理工作空间](../../architecture/ai/companion-assistant-workspace.done.md) 与备份契约；人格切片完成后再更新 [lore 架构](../../architecture/ai/character-knowledge-skill.done.md) 及 bundled zpet-character-production 参考。不要提前把计划写成已实现的架构事实。

本轮仅写开发计划、关联调查并在产品文档注明后续讨论，不修改运行时、UI、权限、包格式或用户记忆；未启动应用或做模型效果实验。已通过独立只读复核，修正切宠取消、历史遗忘及跨平台根路径的描述。`npm run docs:index` 已生成任务导航，方案阶段 `npm run docs:check` 与 `git diff --check` 通过。

按用户提交要求补做工程门禁：`npm test` 通过（344 个测试文件；4,396 项通过、1 项跳过、0 失败），`npm run build` 通过（存在非阻断的 chunk 大小提示）。提交仅包含本任务相关五份文档；并行任务仍在修改其他文档，因此另用基于 HEAD、只叠加本次文档的快照验证提交内容，`npm run docs:check` 与暂存差异检查均通过。以上工程检查不代表记忆功能已实现或完成真实模型验收。
