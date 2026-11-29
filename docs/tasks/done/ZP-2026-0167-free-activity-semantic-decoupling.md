ID: ZP-2026-0167
Kind: maintenance
Priority: P1
Title: 自由活动动作组中性化与角色语义解耦
Owner: qzq
Created: 2026-11-03
Updated: 2026-11-08
Scope: action-editor, runtime, ai-action, suite-package, authoring-toolchain
Source: 用户要求消除手机/冰棍等默认动作对后续角色的语义固化，并形成可实施任务
Depends-On: ZP-2026-0152 已交付的 canonical 构包与校验能力；ZP-2026-0156 已交付的制作 skill 同源分发
Related: docs/draft/free-activity-role-semantics-audit.md, docs/KB/decisions/0009-no-legacy-data-compatibility.md, ZP-2026-0158, ZP-2026-0010

# 自由活动动作组中性化与角色语义解耦

## 当前交接摘要

截至 2026-11-08：A–E 已完成，维护者明确接受“副本验收，完成 0167”，本任务进入 `done/`。正式 revision 134 的同字节隔离副本通过五套角色真实 CAS 切换、自动自由活动及回 idle；四足猫四组、Rust/Pi loopback 工具往返、自动→AI→自动及切宠后 `stale-suite` 拒绝共 49/49 项检查通过。34 张原生 WebView 内容快照已肉眼审阅，控制台编辑/创建/蓝图/模板三尺寸与焦点验收完成；证据见[验收报告](../../material/reports/free-activity-native-acceptance-2026-11-08.md)。正式 canonical/资产索引前后摘要相同，原迁移、作者源和恢复证据保持有效。维护者接受副本作为最终在线抽样依据，本轮没有操作日常正式 profile；AI 使用现有 debug 反馈开关与本地 provider，不代表普通聊天默认开放通用动作工具。动态 AI 目录及其他反馈语义仍属非目标；模板窄窗下拉位置体验限制已记入报告，不影响本次自由活动语义验收。

[调查报告](../../draft/free-activity-role-semantics-audit.md) 保存代码证据与 Vite SSR 复现。本任务是实施进度和验收的唯一主记录，调查报告保留调查时快照。

## 目标与实施基线

用户目标是：系统提供空闲时随机播放多组动作的能力，具体表演由角色决定；“吃冰棍、看手机”不能成为所有桌宠必须继承的语义。下表保留本任务采用的实施基线；完成事实与验收见当前摘要及各阶段回执。

| 层次 | 本任务固定的目标 |
| --- | --- |
| 触发与选择 | 复用 `scheduler.free-activity`、pool route 和现有 shuffle bag，按稳定 group ID 选择 |
| 执行态 | 四个自由活动 rest mode 收敛为一个 `free-activity`；使用独立 `actionGroupId`，不增加编号 mode |
| 视觉标识 | 自由活动使用中性 `free-activity` slot；`PetVisualSlot` 与 `PetMode` 独立声明，图片从选中组素材池读取 |
| 作者语义 | 套组拥有 `display.name/description`；无命名时显示“随机动作组 N”，N 不是协议身份 |
| AI 最小能力 | `free-activity` 中性 token，经当前套组的 `scheduler.free-activity` 池解析；不开放任意 group ID 输入 |
| 包版本 | A 仅改命名可沿用当前格式；B 改 slot 契约时公开 manifest 从 v2 升到 v3。实施前若 v3 已被别项占用，协调版本并更新本任务 |
| 数据升级 | 遵守 ADR 0009：备份验证后一次性升级在用安装数据与打包源；不做长期 alias、双写、镜像或兼容导出 |

系统模板只负责 seed/reset；内置、导入与新建组使用同一编辑/保存路径。只有 idle 兜底必须保留，自由活动池可以为空；组数量由作者决定。组名可以是“理毛、伸懒腰、甩尾”，默认角色真实的手机/冰棍素材仍可如实命名。

旧字符串作为稳定的作者组 ID 或素材 ID 可以保留，只按不透明标识处理；需要退役的是它作为 mode、slot、AI capability 或默认创作要求的含义。不得为了清除字符串而破坏引用身份。

## 范围与非目标

包含编辑器命名与创建、自由活动运行投影/播放/预览、相关 AI capability/fallback、包及偏好契约、外部构包/Hatch、主应用 Hatch 输入、制作 skill、在用数据升级和整链路验收。

不重写随机调度算法，不新增概率/权重产品能力，不重做所有表情与反馈，不批量改真实素材文件名/asset ID，不升级已退役数据，不重启 Lab，不新增生图 provider/权限体系或完整动态 AI 动作目录。`feedback-phone-call` 等相似问题列为后续；本任务回归其菜单存续生命周期，不能把它并入随机活动。

现有动作组数量本已可变，问题是借用旧槽位；不得把“支持超过四个组”冒充本次新增能力。

## 实施前事实与代码入口（历史基线）

| 领域 | 已核实缺口 | 首要入口 |
| --- | --- | --- |
| 命名投影 | 内置 ID 忽略作者 name；自定义组继承旧 description | `src/suite/pet-action-editor-model.ts` 的 `createBuiltInSuiteActionEditorActionGroup`、`createCreatedActionGroupDefinition`；`pet-action-group-v2.ts` |
| 创建和蓝图 | 候选来自默认手机/踮脚/冰棍，默认名称为副本；已有组缺正式改名入口 | `src/console/action-editor-custom-group-form.ts`、`action-editor-create-group-panel.ts`；`src/playground/pet-action-orchestration-workflow-view-model.ts` 和 workflow demo |
| 执行和预览 | 固定 rest mode 过滤；无 group ID 时取首个同 slot 组 | `src/runtime/pet-state.ts`、`pet-runtime-contract.ts`、`pet-runtime.ts`、`pet-scheduler.ts`、`pet-orchestrator.ts`、`action-preview-session.ts`；`src/pet-app/runtime-projection.ts` |
| AI | 全局词表宣称具体表演；sleepy fallback 指向 rest-phone；TS/Rust/worker 各有枚举 | 动作能力词表（现位于 `src/suite/pet-action-capability-registry.ts`）、`src/chat/pet-chat-action-runtime-adapter.ts`、`src-tauri/src/commands/ai/types.rs`、`ops/pi/agent.mjs` |
| 数据和构包 | group/display 已开放，slotRef 受限；默认模板和转换器回填旧名称 | `src/suite/pet-suite-package-manifest.ts`、`pet-action-group-v2.ts`；`src/state/pet-system-suite-template.ts`；`ops/convert-legacy-zpet.mjs` |
| 制作 | Hatch 固定 17 required active + 1 optional gallery；profile 只改 routes；assemble 按 slot 生成组且 display 为空 | 主仓 `src-tauri/src/commands/hatch_tasks/`、`contracts/hatch-interaction-profile.v1.json`；工具仓 `bgremove/hatch.py`、`bgremove/zpet_v2.py`、`prompts/z-pet-default/` |

工具仓是独立 z-pet-tool，不是本仓子模块；renderer/runtime 不直接依赖 Python 作者工具。已有 routes、素材池、时长、回落和两层随机优先复用。

## 分步交付

### A. 作者名称、描述与编辑入口

依赖：无，可立即实施。

- [x] 将调查探针转为结果导向回归：内置 `rest-phone` 命名“猫咪理毛”；自定义“伸懒腰”及其描述不继承吃冰棍；覆盖 `rest-looking` 在编辑器被过滤的差异。
- [x] canonical `display.name/description` 贯穿输入、编辑模型、卡片、蓝图、触发目标、模板场景与保存；内置 ID 不覆盖作者字段。补齐 description 在旧投影中的传递。
- [x] 无名称按套组稳定顺序显示“随机动作组 N”；新建时分配并持久化默认名，改名/重排不改变 ID。空描述使用中性类别说明，不猜角色表演。
- [x] 在既有 inspector/settings 模式内提供名称/描述编辑、保存与取消；修改这些字段不改变素材池、封面、模板、时长、触发或回落。
- [x] 新建从行为类别进入，不要求选手机/冰棍基准。若 B 尚未并入，内部短期适配旧 slot，不对作者/模型暴露具象要求；B 完成时删除该临时适配。
- [x] 通用 definition/slot label 中性化；真实默认角色的演出名下沉到该套组 seed，图库素材标题如实保留。重开/重置不得重新注入通用手机/冰棍语义。

交付判定：作者名称在编辑、保存、重载、导出读回后一致，组 ID 与无关字段不变；真实 UI 验收通过。此切片可独立交付，但不是整体收尾。

### B. 自由活动执行与当前数据契约

依赖：可与 A 并行设计，集成需保留 A 的作者字段。

- [x] 按实施基线冻结最小 DTO/fixture：`free-activity`、稳定 group ID、组自身素材/模板/时长/回落。完成本地持久化/包/AI 意图版本影响清单，再修改相应消费者。
- [x] 自由活动资格按已验证的行为类别和可播放素材判断，取消四个旧 rest slot 过滤。调度、手动播放和预览都按 group ID 解析；无 ID/无效 ID 不猜首个同 slot 组。
- [x] 同步 orchestrator、临时态结束、打断恢复、图片解析、命中测试/样式、运行快照与预览；一个中性态可以承载任意多个组，不能被全局单张 slot 图片覆盖。
- [x] 保留两层随机：先选组，再选该组素材；一组素材数量不影响其被选概率。沿用 delay/jitter、时长和完成回落规则。
- [x] 默认动效来自组配置或中性默认；转换前先解析旧隐式模板/时长成明确事实，避免收敛 slot 后动作全换成一种动效。自有模板 `baseSlot` 与 settings 投影一起处理。
- [x] 将自由活动视觉标识统一为 `free-activity`，拆开视觉与运行态类型；其他家族不顺带重构。组/素材引用仍是唯一内容归属，不新增编号槽。
- [x] 公开 manifest 按基线升版，parser/exporter/diagnostics/canonical validator/fixtures 同步。内嵌 actionGroupsV2 和模板播放版本独立评估，只有其契约变化才升版，不全局替换数字。
- [x] 正常运行/导入/新导出只认本次新契约；旧格式由 E 的离线一次性工具读取，普通入口明确拒绝并提示升级，不经 sanitizer 静默丢字段或创建半套组。

交付判定：至少五个组共用中性执行态，素材和配置各自正确；空池静息；主运行时与预览一致；新包 canonical 校验与往返保留身份/内容。

### C. 角色动作计划与跨仓制作链

依赖：A 显示契约；新格式输出依赖 B 消费者可用。

- [x] z-pet-tool 的 assemble 接收显式动作组：独立 ID、display、行为类别、素材引用、模板/时长/回落及池成员；复用共享构包核心与主仓 canonical validator，不另建合法性判定。
- [x] Hatch 按角色动作计划建立 jobs/prompts；通用默认不再强制手机、冰棍、踮脚或固定 17 张 active 图。idle 必需，其他按计划生成；无计划时只提供中性最小方案，不静默回退人形套餐。
- [x] 主应用 Rust Hatch 与外部 CLI 同步读取动作名称和具体 prompt，实际 job required 集合与计划一致；固定旧 prompt 保留为作者显式选择的角色 preset。
- [x] `interactionProfile.freeActivity` 改为已声明组引用，版本化 profile/parity 合同；TS/Node/Rust/Python 对未知/重复 ID、缺素材、空池一致校验。空池有明确合法表达，不沿用旧非空四槽词表。
- [x] QA 提供计划→prompt→素材→组→route 映射供审阅，文件/透明度通过不冒充动作语义正确。禁用路由不能继续强制生成同一姿态。证据见「2026-11-05 C 切片语义证据」。
- [x] 更新公共制作 skill 的互动设计、工具选择和宿主适配，运行 `skills:sync`、`skills:check`；生成副本不各自编辑。
- [x] 两仓分别记录提交、组件版本/hash 与合同版本；与 ZP-2026-0158 协调随包作者组件，复用其 runner/provider/安装服务，不复制另一套实现。

交付判定：使用已授权的四足猫透明图和动作计划构包，名称/描述完整，实际 prompt/jobs 不含强制人形动作；在已有授权范围内验证生成内容，不把新增 provider 或计费能力作为前置。

### D. AI 中性自由活动入口

依赖：B 统一执行目标，可与 C 并行。

- [x] 新 `free-activity` capability 使用当前套组 `scheduler.free-activity` route；single route 按单成员候选处理，pool route 按成员处理。自动和 AI 请求共用 runtime 持有的组选择器及同一 shuffle bag，AI 不重置 bag；只有获准实际播放才消耗候选，拒绝请求不改变抽样状态。
- [x] 新 AI 自由活动请求复用宿主 idle、无拖拽/菜单/缩放的资格判断，不满足时拒绝；它可在符合资格时立即请求一次，结束后沿用普通自由活动回落/后续计时，不改自动触发的 delay/jitter。保留既有 emoji cooldown，不声称现有 dispatcher 已提供通用频率/打断系统，也不在本任务扩建该系统。
- [x] 移除四个具象 rest capability 和相关描述，同步 TS registry/dispatcher/chat adapter、Rust allowlist、Pi worker、tool schema 与结果显示；保留现有表情能力，sleepy 不再 fallback 到任意自由活动。
- [x] 能力目录按当前套组实际可用性构建；禁用/空池不宣传可用能力，收到过期请求时核对套组及组有效性，不播放另一只宠的动作。
- [x] 旧 rest token 不进入模型目录或 runtime alias；未知/旧 token 结构化拒绝或安全无响应。历史聊天正文原样保留，不重放执行。

本任务不承诺 AI 能精准挑选“理毛/伸懒腰”；受控动态目录保留在[已有独立草案](../../draft/ai-callable-action-catalog-dynamic-tool-call.md)，不阻塞本次最小闭环。

交付判定：实际 AI payload/tool 描述不含通用手机/冰棍要求；中性请求能到达当前池；空池、切宠、删除、旧 token 和无效引用不会错播或绕过路由。

### E. 一次性升级与完整验收

依赖：A–D 和两仓配套组件已具备。

- [x] dry-run 只读盘点在用安装套组、打包源/作者工程和引用关系，列出待改字段；不按名字猜测在用范围，不修改已退役数据。
- [x] 按 [ADR 0009](../../KB/decisions/0009-no-legacy-data-compatibility.md) 先备份并抽样读回/校验结构和素材；在隔离副本完成升级后再执行已明确范围的实际迁移。无可验证备份则不写在用数据。
- [x] 保留 group/material/asset ID、路由目标、组数、作者名/描述、显式配置及 persona/lore；将旧自由活动 slot/mode 引用转换为新目标，盘点自有模板 baseSlot、隐式默认动效、时长覆盖、gallery 和 provenance。
- [x] 仅凭可靠来源/版本识别系统默认名；作者恰好同名或来源不明时保留并提示手动改名，不按字符串全局覆盖。真实图片文件名不属于业务协议，不强制重命名。
- [x] 安装态与在用源包一起升级；源包重新构建并 canonical 校验，再重启/重开读回确认素材、内容、路由和模板。失败从验证过的成套备份恢复，不让旧客户端回写充当回滚。
- [x] 离线工具按明确输入版本执行，已升级数据明确 no-op 或拒绝重复变更；失败不覆盖原件。普通 importer 不暗藏兼容转换。文档和 PR 明示旧客户端后果，不维护双写/镜像/旧格式导出。
- [x] 完成下方矩阵，回填长期规范，记录两仓提交与验收证据；实现与自动回归后进入 `verifying/`，真实链路与回填完成、维护者接受同字节副本验收后进入 `done/`。

## 验收矩阵与门禁

| 场景 | 必须验证的结果 |
| --- | --- |
| 四足猫：idle + 理毛 + 伸懒腰 | 计划、prompt、包、UI、随机播放、AI 全链路不强制手机/冰棍/人形表演 |
| 自由池 0 / 1 / 至少 5 组 | 空池安全；单组合法；多组轮内覆盖且避免紧邻重复；素材数量不改变组概率 |
| 自动→AI→自动交错，single/pool route | 共用抽样状态，轮内覆盖与避免立即重复不被 AI 重置；资格失败不消耗候选、不绕过菜单/拖拽限制 |
| 内置 ID 的作者名、同名不同组 | 名称/描述准确，执行只认 ID；改名/保存/重启/导出读回无字段损失 |
| 同态不同素材/模板/时长 | 手动/随机/预览均使用正确配置，once/loop 结束和回落正确 |
| 拖拽、菜单、点击打断/恢复 | 现有资格/优先级保留，菜单反馈等非目标家族无回归 |
| 禁用、删除、空素材、切宠 | 无悬空播放或计时器，过期 AI 不串宠，idle 始终有效 |
| 在用小 Z/自定义宠升级 | 素材字节、身份、作者内容、路由、模板/时长保真；源包同步，升级后真实回读 |
| 跨仓版本不匹配、旧包/旧 token | 明确拒绝，无半套组、漏字段/漏组或虚假成功；组件版本可追踪 |

优先扩展现有 `pet-action-editor-model`、`pet-action-group-v2`、`pet-action-group-updates`、`runtime-projection`、`pet-runtime`、`pet-scheduler`、`pet-orchestrator`、`action-preview-session`、`pet-action-capability-registry`、`pet-chat-action-runtime-adapter` 与 package import/export 测试；另补 Hatch 跨语言 parity、工具仓构包、升级 dry-run/失败恢复测试。断言用户结果与失败边界，不只复制实现常量。

UI 按 [z-pet-ui-workflow](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 在 `1100×760`、`820×620`、`560×420` 检查编辑/创建/蓝图/模板场景与焦点/溢出；记录 URL、viewport、DPR、观察，截图不入 Git。桌面使用 Agent 隔离 WebView，DComp 非必需；宿主按私有路由选择，机器映射不写公共任务。

提交前运行 `npm test`、`npm run build`、`npm run docs:check`、`git diff --check`；skill 改动运行 `npm run skills:check`，作者组件改动重建并验证 canonical 分发产物，Rust/Python 改动运行相关测试。多 Agent 同机协调串行跑全量门禁。

## 风险、交付顺序与回滚

顺序：A 可独立交付；B 消费者/校验器 → C 生产者/组件对齐 → D AI 同步 → E 备份/升级/回读。B/D 不一致的中间组合不能发布或宣称完成；C/D 可以开发并行，最终以配套版本整体验收。

实际数据迁移按仓库治理在 PR 说明结构、在用范围、备份、旧客户端后果和恢复步骤，等待维护者人工确认后执行/合并。文档编写和隔离副本验证不另设审批。任务不修改 Tauri 权限、成员权限、凭据、分支保护或正式发布设置。

回滚同时覆盖应用/工具版本和数据恢复；仅 git revert 不能恢复已升级安装态/源包。恢复使用验证过的配套版本与备份，不让新旧客户端交替编辑同一数据。

与 ZP-2026-0158、蓝图任务及并行 UI 工作协调文件归属；不覆盖他人未提交内容，不以其他任务的测试代替本任务证据。

## 文档回填与收尾

实施后同步 `docs/product/桌宠编辑模型.md`、`动作编辑产品说明.md`、`开放桌宠包格式.md`，以及 runtime/action-group/authoring-freedom、AI intents、package/asset-store、Hatch pipeline 的相关架构正文。只将经验证的实现写为当前事实。

动态 AI 目录与其他反馈语义不阻塞本任务，但收尾应明确非目标归属。调查报告保留历史证据及任务链接；任务记录两仓提交/组件版本、验证范围、升级/恢复证据，移动状态后运行 `docs:index` 并检查引用。

## 本轮建档验证

2026-11-03：仅建立本任务、更新调查报告与提升引用，未实施 A–E 或写入用户数据。已运行 `npm run docs:index` 更新任务看板。

- `npm test`：402 个测试文件通过，5638 项通过、1 项跳过。
- `npm run build`：通过（含 build:pi、TypeScript 和 Vite）；Vite 提示部分 chunk 超过 500 kB，不阻断构建。
- `npm run docs:check`、暂存文档 `git diff --cached --check`：通过；任务和调查报告的本地 Markdown 链接目标均存在。
- 本轮提交范围仅任务、调查报告和两处导航；工作树中并行 UI 修改不属于本任务，也不作为 A–E 实施证据。
- 任务独立复核已补齐 AI 空闲资格、single route 和自动/AI 共用抽样状态，避免假定现有 dispatcher 已具备通用优先级机制。

## 2026-11-05 实施回归状态

- 主仓已将公开视觉槽位统一为 `free-activity`；`rest-phone`、`rest-tiptoe`、`rest-popsicle`、`rest-looking` 仅作为现有动作组/素材的不透明身份保留。运行时调度与 AI 请求共用自由活动 shuffle bag，preview 覆盖和恢复同步 action-group 与 free-activity 池。
- 包 manifest 已升至 v3；Hatch interaction profile/parity 已升至 v2，`freeActivity` 使用声明的稳定 group ID，省略表示使用计划中的全部自由活动组，`[]` 表示显式空池。canonical validator、开放目录转换器和 legacy converter 已按 v3 对齐。
- 已通过：`npx tsc --noEmit --pretty false`、`npm run build`、`npm run docs:check`、`git diff --check`、Rust Hatch focused tests（37 passed）、runtime focused tests（22 files / 441 tests）、Hatch TS/Node parity tests及外部工具仓 `uv run pytest -q`（88 passed, 2 skipped）。
- 当前门禁：`npm test` 仍有 11 个文件、22 个旧语义断言待迁移；未以改生产行为的方式掩盖这些失败。`npm run build` 仍使用主仓锁定的旧 z-pet-tool commit，因外部 C 改动尚未提交，不能伪造新的组件 provenance。
- C 下一步需要先在 `/Users/qzq/Project/z-pet-tool` 提交并推送动作计划实现，获得不可变 commit 后，主仓再按真实文件集/bytes/SHA 同步 vendor、build 脚本、Rust readiness 与资源清单。E 下一步需要核验备份并取得维护者确认后，才可执行一次性在用数据升级。

## 2026-11-05 收尾回归与 UI 验收

- 全量 `npm test -- --reporter=dot`：404 个文件通过，5706 项通过、1 项跳过。
- 三档桌面 WebView 验收使用 `http://127.0.0.1:1421/`（Agent 隔离 dev:pet 实例），日期 2026-11-05：`1100×760`、`820×620`、`560×420`，均为 DPR 1；三档 `document/body scrollWidth` 均等于 viewport 宽度，`scrollHeight` 等于 viewport 高度，无横向溢出。窄视口截图确认桌宠主体、模式入口和控制按钮仍可见；模式切换后按钮状态仍可读。
- 其余门禁已复核：`npm run build`、`npm run docs:check`、`git diff --check`、`npx tsc --noEmit --pretty false`、Rust Hatch focused tests（37 passed）、runtime focused tests（441 passed）。
- 合入 dev 前补跑 Rust 全量 `cargo test --locked`：648 passed、0 failed、14 ignored。`assistant::app_tools` 的 `parses_and_validates_hatch_interaction_profiles` 仍把 `freeActivity: []` 当非法输入，已按 v2 契约修正为断言显式空池保留为 `[]`；该校验函数与 `hatch_tasks` 共用，生产行为无需改动。
- 当前仍不移动到 `done/`：C 的外部工具仓动作计划实现仍是未提交工作树，主仓 vendor/lock/build/Rust readiness 继续锁定旧不可变组件；Host action-plan seam 尚未形成可追溯 parity。E 只完成只读盘点设计与测试准备，尚未在维护者确认前写入任何在用数据。

## 2026-11-05 工具仓合并与 vendor 0.2.0 同步

- 工具仓 `z-pet-tool` 的动作计划实现提交为 `b60dc4a`（`z-pet-action-plan` v1、`neutral-minimal` 默认 profile、`xiaoz-human` 显式 preset、interaction profile v2 接受计划声明的 group ID 与空池），随后 `b760bb2` 发布组件版本 0.2.0 并忽略 skill 同步副本；`9d424a8` 把 `PACKAGE_VERSION` 升到 3，让 hatch/assemble 与主应用 v3 manifest 合同一致，并强制 canonical 校验。两机仓库一致，均无未提交残留。
- 主仓 vendor 锁定 `9d424a8` / 0.2.0：`ops/authoring/zpet-tool-v2.lock.json` 四文件字节与 SHA-256、`build:authoring` 断言、Rust readiness 常量与 `include_bytes!` 全部同步；vendor 合同由 `hatch-interaction-profile.v1.json` 换成 v2。
- 门禁通过：`npm test`（404 files / 5704 passed / 1 skipped）、`cargo test --locked`（648 passed / 0 failed / 14 ignored，另有 5 项集成测试通过）、`npm run build`、`npm run docs:check`、`git diff --check`。受管 Python 真实组装 → canonical 判定链路通过。
- 本地 `local/kanami/redo-idle/Q版香奈美-2026-v0.2.3.zpet` 仍是 v2 包，按新契约被普通入口明确拒绝（机会性 smoke 测试改为断言该拒绝）。离线 dry-run 转换 v3 后 canonical 通过（7 assets、appearanceRefCount 6），但有一条警告：多个旧 rest slot 不能共享一个 neutral visual slot，`rest-phone` 的 appearance ref 被省略、组素材保留。实际升级仍待 E 的备份与维护者确认。
- 剩余：主应用 Rust Hatch 的 action-plan DTO/path（固定 17 槽仍是宿主默认）、制作 skill 的 `--action-plan` 说明与 `skills:sync`/`skills:check`。

## 2026-11-05 动作计划与显式组装接线

- 外部 `z-pet-tool` 的显式 `assets` / `actionGroups` / `actionRoutes` assemble 支持提交为 `a61c90105a6289315da131737739bce9c1d432e3`，组件升至 0.3.0；主仓按四文件白名单同步字节与 SHA-256，并更新 build 断言和 Rust readiness。工具仓完整 pytest：93 passed、3 skipped；显式组装定向测试：15 passed、3 skipped。
- 主应用 Rust Hatch action-plan DTO、校验、jobs/prompts 与请求快照 parity 已落地；制作 skill 已更新并运行 `skills:sync` / `skills:check`。README 路由和 authoring pipeline 架构事实已同步。
- 主仓门禁：`npm test -- --reporter=dot --maxWorkers=4`（404 files / 5711 passed / 1 skipped）、`npm run build`、`cargo test --locked`（651 passed / 0 failed / 14 ignored，另有 5 项集成测试通过）、`npm run docs:check`、`npm run skills:check`、`git diff --check`。
- C 的计划→prompt→素材→组→route 语义证据已由一只端到端构建的四足橘白猫补齐（见文末「C 切片语义证据」），仍缺应用内切换该宠后的实际随机播放渲染观察。E 仍未取得经过读回验证的专用备份，未做隔离升级/恢复演练或实际数据写入；维护者确认前继续保持只读。

## 2026-11-05 C 切片语义证据

C 剩余项的验收方式：用一只**从零制作的四足橘白猫**走完计划→prompt→素材→组→route，证明制作链不再要求人形动作。之所以新建角色而非复用现成包，是因为本地既有角色全部为人形（香奈美、甘雨、流萤、鲸鱼娘），只有四足角色能暴露"固定 17 张人形套餐"的旧假设。

计划 5 组，均为猫科动作，无人形或道具语义：`idle-cat`（自然静息）＋自由活动 `grooming`（理毛）、`stretching`（伸懒腰）、`tail-swish`（甩尾）、`rolling`（打滚）。每组一个 material，prompt 直接内嵌在计划里，因此"计划→prompt"是同一份文本，不存在二次改写。

| 组 ID | 作者名 | 行为类别 | slotRef | 时长ms | 模板 | 包内 asset | route |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `idle-cat` | 自然静息 | idle | idle | 5000 | soft-breath | `idle-cat-idle-image-1` | — |
| `grooming` | 理毛 | free-activity | free-activity | 4200 | sleepy-float | `grooming-grooming-image-1` | `scheduler.free-activity` |
| `stretching` | 伸懒腰 | free-activity | free-activity | 3600 | sleepy-float | `stretching-stretching-image-1` | `scheduler.free-activity` |
| `tail-swish` | 甩尾 | free-activity | free-activity | 3200 | sleepy-float | `tail-swish-tail-swish-image-1` | `scheduler.free-activity` |
| `rolling` | 打滚 | free-activity | free-activity | 4000 | sleepy-float | `rolling-rolling-image-1` | `scheduler.free-activity` |

链路实测结果：

- `zpet-hatch prepare --action-plan` 产出 `profile=role-action-plan`、5 个 job，job 的 `group_id`/`material_id`/`raw_output_path` 与计划逐项对应；`prompts/` 写出 5 份 prompt 正文，`pet.interaction.freeActivity` 落地为 4 个自由活动组 ID。
- 生图直接使用 hatch 写出的 prompt 正文，未另行改写；5 张均为一四足坐/卧姿态，逐张肉眼确认动作语义正确，未出现人形立姿、手机、冰棍或手持道具。
- `bgremove --background-mode chroma`（纯绿 #00FF00 背景）5/5；四角 alpha 均为 0，主体占比 38%–43%，透明边缘干净。
- `zpet-hatch qa` status=pass，assets 5/5、required 5/5。
- `zpet-hatch package` 产出 v3 包；独立 canonical 适配判定 `ok: true`，manifestVersion 3、assetCount 5、appearanceRefCount 1。包 sha256 `ebac04dc…cafe1aa` 与安装回执 `payloadSha256` 一致。
- 包内 `actionRoutes` 只有一条 `scheduler.free-activity`，`selection` 为 pool `["grooming","stretching","tail-swish","rolling"]`、`policy: shuffle-bag`、`avoidImmediateRepeat: true`、`completion` 回 idle；没有旧四槽词表。
- 隔离实例安装 `status: committed`（suiteId `ext-d5e03d3d7f664fdf`，assetCount 5，committedRevision 1）。应用侧回读该套组的 `actionGroups` 保留作者名/描述、稳定组 ID、各自时长与模板，`interactionProfile.freeActivity` 为上述 4 组；同机默认套组仍为 `rest-phone`/`rest-tiptoe`/`rest-popsicle`，说明新宠没有反向污染系统默认，旧语义退役仍由 E 负责。

未覆盖：应用内切换该宠后肉眼观察随机播放的实际渲染与回落节奏。本轮只验证到数据回读和安装提交，未做 GUI 播放观察；该验证需要真实窗口操作能力，留到整体验收时补齐。技术 QA 与 canonical 通过不代替这一步。


## 2026-11-06 E 离线实现与隔离证据

- 正式安装套组库按稳定 suite ID 明确为 5 套，67 组、100 个独立 user asset 引用；74 处旧槽位投影字段待退役，组 ID / 素材名不作协议词替换。完整候选备份 206 文件逐一 SHA-256 读回，156 张安装图、23 张系统图、11 个候选包全部解码/CRC 通过。采集时应用运行且三次摘要一致；正式停机后必须复核，不能直接沿用 revision 133 假设。
- 新增 `ops:upgrade-installed-free-activity`：显式 envelope v1 / legacy-rest-slots-v2 / suite ID，默认 dry-run，只准备新隔离候选；保留 revision、receipt 和未选套组，拒绝输入覆盖、混合槽位、配置冲突、未知人格/lore 字段等当前读取器会改写内容的输入。原子 no-replace 输出，输入在发布期间变化时撤回本次候选。冻结旧隐式模板事实由共享离线 core 承接，普通 importer 不加入兼容路径。
- 真实完整安装副本：5 套 17 个自由活动组完成槽位转换及隐式模板物化；当前 sanitizer、生产导出 v3、canonical 和生产重导入逐项保真通过。人格/lore/gallery/provenance 安装态 exact，全部 user asset ID 与图片字节保留；共享导出只按既有设计省略 `memorySummary`。副本 CAS revision 133 → 134、last-good 原文、重开、旧 revision 冲突、幂等和 no-op 通过；存储失败无写入；从完整备份恢复的 161 个安装态文件集合及摘要一致。
- 源包转换器补旧隐式模板、v1 图片/时长回填、变更报告、canonical gate 及失败保护。7 包 / 187 素材转换及字节保真通过；当前流萤 1.1.4、甘雨 1.1.4、鲸鱼娘 1.5.0 与香奈美 0.1.0 形成 v3 authoring 目录并重构 canonical 包。历史流萤/甘雨 1.1.2 的旧人格结构只保留作对照，不能宣称普通 parser 无损读取。作者同名一律保留并提示来源不明，不按字符串重写。
- 安装态候选 SHA-256：`d475947e404c951a3aab2cc319d7330ce4526e630ec892433e7f953747035231`；输入 canonical 摘要与详细素材/来源摘要见[持久脱敏报告](../../material/reports/free-activity-upgrade-inventory-2026-11-06.md)。原始候选、复现脚本及逐项私有证据在项目忽略 QA 目录，未上传公共存储；不能假设其他环境可直接访问。
- 已回填产品编辑模型/动作说明/包格式、runtime、action groups、authoring freedom、AI intents、package/asset store；执行与恢复步骤收口在[离线升级流程](../../ops/free-activity-upgrade.md)。工具仓仍锁定 `a61c901` / assembler 0.3.0，没有为本轮另改生产者版本。
- 主仓自动门禁：`npm test -- --reporter=dot --maxWorkers=4`（405 files / 5743 passed / 1 skipped），`npm run build`、`npm run docs:check`、`git diff --check` 通过；本轮未改 Rust/Python runtime，不重复先前 Rust 全量结果冒充新证据。
- 正式数据与作者源尚未写入。待 PR 明确范围、维护者确认、停机复核后执行迁移，再用配套新客户端切宠、随机播放和 AI 读回；在此之前 E 的真实迁移相关复选框保持未勾选。

### E 验收矩阵增量

| 场景 | 当前证据与结论 | 尚需正式链路验证 |
| --- | --- | --- |
| 四足猫的中性语义 | C 计划→prompt→5 素材→v3 组/route 已通过；浏览器生产 renderer 与隔离原生 WebView 的 DOM / 图片加载、四组模板及回 idle 观察通过 | 原生截图肉眼审阅（当前屏幕录制未授权） |
| 0 / 1 / 至少 5 组、同态不同素材/模板/时长 | 既有 runtime / scheduler / preview focused 与本轮完整测试覆盖空池、单池、shuffle、组/素材两层选择与回落 | 正式升级后的各角色抽样观察 |
| 自动→AI→自动、single/pool、资格限制 | 既有 orchestrator / capability / chat-adapter 回归及全量通过；AI 不重置 bag，拒绝不消费候选 | 配套新客户端实际 AI 请求与切宠 |
| 作者名、同名组、隐式模板、显式配置 | 5 套安装副本和 7 源包逐项比较；未知作者同名保留，17 旧隐式模板固定 | 正式提交后重启读回 |
| 拖拽/菜单/点击、禁用/删除/切宠 | 既有 runtime / preview / menu 回归与全量通过；本轮不修改这些生产路径 | 正式新客户端抽样复核 |
| 安装态与源同步、失败恢复 | 5 套完整副本 CAS/导出/重导入/重开与成套恢复通过；4 当前源 authoring 重构通过 | 停机复核、正式源替换与构包、正式 CAS 提交 |
| 旧包/旧 token/版本不匹配 | 普通入口拒绝；离线 v3 重复拒绝/安装态 no-op，未知版本和失败不改原件 | 无新增兼容入口；正式客户端版本记录随迁移回执补齐 |


### 正式迁移的具体候选与 PR

实现提交 `75324661` 已推送，审阅入口为 [PR #30](https://qzq.zone/gitea/QZQ/z-pet/pulls/30)（base `dev`）。PR 明示 5 个稳定 suite ID、4 个当前源版本、备份与候选摘要、旧客户端后果、停机复核与完整恢复步骤；保持 WIP，等待维护者确认后才执行正式迁移/合并。

四份作者源各有可重放的 v3 authoring → canonical archive 构包命令，已真实执行并校验所有素材字节，已有输出明确拒绝。私有计划逐一列出原路径/预期旧 hash、候选路径/hash、新 authoring 目录和 producer 的限定退役范围；鲸鱼娘两个当前同摘要副本作为一个逻辑成品同步处理。旧多用途脚本不整体删除，也不影响其他角色。计划 SHA-256：`7431e5c5200edb6cd57786699d11dda12e437e761d2b341d51eb5ce2bac4c425`；此清单只是可审阅提案，未执行正式源替换。


### 隔离原生 WebView 观察与剩余限制

在已推送提交 `75324661` 的隔离 identifier / AppLocalData 上，通过真实 native bootstrap、安装 importer、repository CAS 和 `mountMainPetView` 完成默认宠 → 四足猫切换。导入 revision 1，切换 revision 2；窗口保持原有透明无边框配置。URL 为 `http://127.0.0.1:1456/local/qa/zp0167-cat/native/observer.html?observerPort=1457`，viewport `392×512`、DPR 2、outerSize `784×1024` 物理像素，AppleWebKit 605.1.15；document scroll `392×512`，未观察到页面溢出。本轮没有产品 UI 代码改动，此原生观察不替代上轮三档控制台验收。

保留原包 scheduler `20000ms ± 2000ms`，约 97 秒观测到 `stretching → idle → rolling → idle → grooming → idle → tail-swish → idle`。四组可见面图片均 complete、自然宽 1024，模板为 `sleepy-float` / loop；组时长在配置与既有 jitter 范围内，轮内未紧邻重复。默认先加载、真实导入、真实切换、四组覆盖、回 idle、无立即重复、native visible 七项检查均通过。

**完整视觉验收尚未通过。** 宿主负责截图的进程没有屏幕录制授权，窗口和全屏采集均失败，未取得原生截图进行肉眼审阅；总回执为 `ok: false`，不能只凭 DOM 或图片加载成功将该项勾完。本轮不修改系统授权。后续需在已授权的 GUI 会话或由维护者亲眼复核实际窗口；正式迁移后的重启、各角色抽样播放与实际 AI 行为也仍需验收。

原始 report / metadata / 清理回执留在忽略的私有 QA 目录，未上传公共存储。采集后本次 app / CLI / Vite / observer 进程均退出，宿主仓库恢复原提交与干净工作区，正式 state 三文件前后 SHA-256 一致。运行中的本机正式安装 state 也再次只读核对，仍与 revision 133 候选备份一致；正式停机时必须重新检查。


## 2026-11-06 维护者授权与正式迁移回执

维护者原文：“不用开pr，直接合到dev就可以，pr可以取消；然后正式数据你去修改吧”。该明确指令覆盖本任务先前等待 PR 确认的执行方式；本轮没有再申请迁移权限。PR #30 已关闭，`dev` fast-forward 到 `0f0bb8b2` 并推送；没有操作 `main`、发布、权限或凭据。

1. 停止确认属于正式工作区的日常开发实例及其 CLI/Vite 进程组。在新停机备份中重新复制 state 和完整 pet-images，4 个 state 文件及索引 + 156 图片全部与已审阅快照一致。独立 Agent 再验 206 个原登记文件摘要和全部图片解码。原候选备份保持可恢复，额外源/producer 恢复集单独记录。
2. 显式 5 suite ID、revision 133、输入与候选 SHA gate 通过后，写前保存准备回执。正式提交采用与现有 offline importer 一致的 **stopped-instance TS reference-engine CAS**（`PreferencesRepositoryEngine(kind=test-fake)`），不是 Rust native IPC 事务；应用在写入期间全停，维护 socket 阻止普通重启，每次原子替换前核对 state/资产摘要，文件以 0600 写入。三项隔离演练已覆盖成功、提交后精确恢复和外部变化时拒绝覆盖。
3. 正式 operation ID 为 `zp0167-e-approved-installed-r133`，revision/watermark 均推进到 134；canonical SHA-256 `04a3f71d2bd8cabb2f520cc623bdf718cd0dd02763072d0b950f5e43b22bb7fe`。last-good 与 revision 133 原 canonical 字节完全一致，历史 migration/receipts 保留，仅追加本次回执。提交前后 5 份生产导出包分别 canonical，通过且包 SHA 相同。
4. 独立审计不调用转换器，从旧 Git 默认事实推导预期后比较整个 preferences：5 套共 67 组、75 materials、100 user asset 身份不变，17 个旧 null 动效选择显式固定；名称/描述、persona/lore、gallery、provenance、routes/profile、时长/回落/触发全部保真。旧协议 slot 残留 0，不透明组/素材 ID 保留。索引及 156 图片逐字节不变并再次完整解码。实际 5 套没有 owned template 样本，自有模板覆盖仍来自工具回归测试，不能声称正式数据实测了该分支。
5. 已将流萤 1.1.4、甘雨 1.1.4、鲸鱼娘 1.5.0、香奈美 0.1.0 的 4 个 canonical v3 authoring 候选提升到稳定作者源，重构并替换 5 份当前成品（鲸鱼娘两份同字节副本）。独立读回 97 个角色素材及完整作者 manifest；稳定构包 helper 已放入私人生产工具目录，不依赖 QA 临时路径。通用工具只退役这四角色的旧 v2 入口，其他角色/配置行为保留；35 项入口、重构、防覆盖、语法和私有 skill 校验通过。没有重新导入安装态，也没有升级退役历史包。
6. 正常重启日常 `npm run tauri dev`，原生新进程记录 `process-start → instance-acquired → app-setup → window-ready`。数分钟后文件读回仍为同一 canonical SHA/revision 134，5 套组数 13/13/17/7/17、自由组数 4/4/4/2/3，当前选中小 Z 不变。这里只证明原生启动及持久化稳定；没有以此声称已完成五角色 GUI 切换或实际 AI 请求。

完整停机备份、正式 prepare/commit/success 回执、恢复演练、源/producer 哈希链与独立审计均保存在本机忽略目录，至少保留至剩余实际验收结束并接受恢复点；未上传公共存储。正式运行状态恢复，未留下迁移锁或维护 socket。原生截图仍受既有系统授权限制；本机开发 binary 无可绑定的原生 UI 自动化 app 目标，未误开同 identifier 的旧安装 app，未扩大系统授权或改用旧客户端回写。

### E 验收矩阵正式迁移增量

| 验收项 | 本轮结果 | 剩余 |
| --- | --- | --- |
| 在用安装态与源同步 | 5 套 revision134 全字段/素材审计，4 稳定作者源与 5 成品完成并 canonical | 正式 GUI 五角色抽样切换/播放 |
| 备份与失败恢复 | 停机备份独立验证；提交后故障精确恢复演练、外部改动拒绝覆盖 | 备份继续保留 |
| 重启持久化 | 当前原生客户端启动到 window-ready，revision134/SHA 保持稳定 | 原生截图肉眼审阅、实际 AI 与自动行为交错 |
| 合入与授权 | 维护者指定直接 `dev`，实现已推送，PR30 关闭 | 无重复审批；剩余验证通过后才进入 done |


## 2026-11-08 原生与控制台验收增量

[持久脱敏报告](../../material/reports/free-activity-native-acceptance-2026-11-08.md) 保存输入/报告摘要、复现方法、实际视口、观察与边界；原始 PNG、JSON 与 QA 脚本留在忽略目录。

- 已推送基线 `de3249a3`，正式 revision 134 快照 canonical SHA 与迁移回执逐字节一致。隔离原生客户端共 49 项检查全过，261 秒；五套真实切换/自动/回 idle，首套自动→AI→自动为 `rest-phone → rest-tiptoe → rest-popsicle`。
- 四足猫原包保留 20 秒 ± 2 秒 scheduler，甩尾/理毛/打滚/伸懒腰四组轮内覆盖、无紧邻重复并逐次回 idle；AI 从猫当前池播放，切宠后延迟投递真实建议被 `stale-suite` 拒绝，无 runtime 命令、当前宠保持 idle。
- 实际链路为生产 responder → Rust/Pi → loopback provider 工具往返 → 认证事件/ACK → runtime accepted → WebView 渲染；三次模型轮次共六个 HTTP 请求，工具目录不含旧四个 rest token。启用既有 debug `ZPET_PI_PET_FEEDBACK=1`；没有新增 provider、权限或调用付费模型。
- 既有 SSH 屏幕录制授权仍不可用；使用隔离进程内 WebKit 自有 `takeSnapshot` 采集实际原生内容，34 张稳定 PNG 肉眼审阅通过。实测 viewport 341×442、DPR 2，outer 682×884，60 条 DOM 观测无页面溢出。内容快照不宣称整个桌面合成或 DComp 验收。
- 固定提交的生产控制台 renderer 在 1100×760、820×620、560×420（DPR 1）完成编辑/创建/蓝图/模板观察；作者名描述保存/取消/重开、稳定 ID、中性创建默认、焦点和 Escape 通过，无横向溢出。模板窄窗下方菜单首次展开越过当前视口，正文滚动后可完整选择并恢复焦点；记录为既有共享下拉位置限制，不冒充本次语义故障。
- 当前 0/1/至少5组、single/pool、拒绝不消费候选、删除/禁用/空素材、菜单/拖拽/点击、预览 once/loop 与旧 token 边界有全量回归；不能将猫的四组原生观察写成五组实测。
- 本轮 `npm test -- --reporter=dot --maxWorkers=4`：405 files、5743 passed、1 skipped；`npm run build` 通过。长期 package/store 文档修明旧包只走离线升级，普通 importer 不做旧包转换。
- 原生/CLI/Vite/fixture/observer 与浏览器 QA 服务已退出，验收宿主回到 `dev` 且 clean。正式 canonical/资产索引验收后仍是原 SHA 和 revision 134；副本最终 revision 143，原选中宠已恢复。

### 维护者接受与最终收尾

2026-11-08，维护者对“是否接受正式 revision 134 同字节副本作为最终收尾依据”明确选择：“接受副本验收，完成 0167（推荐）”。据此关闭原记录中的日常正式实例在线抽样项，接受本轮隔离原生客户端的真实操作证据；不改写为已经操作过日常正式实例。E 最后一项已勾选，原文件移入 `done/`，相关引用与任务索引同步。

| 原剩余项 | 最终依据 |
| --- | --- |
| 五角色切换、随机播放与回落 | 正式 revision 134 同字节副本，配套原生客户端五套逐一通过；维护者接受该证据范围 |
| 原生视觉、实际 AI 与自动交错 | 34 张内容快照肉眼审阅、49 项检查、生产 Rust/Pi 与 loopback 工具往返、过期请求拒绝通过 |
| 控制台编辑/创建/蓝图/模板 | 三档尺寸、作者字段保存/取消/重开、中性创建、焦点与滚动使用通过 |
| 长期事实与跨仓可追踪性 | 产品/架构已回填，普通 importer 边界措辞已校正；两仓提交和组件版本保留在本任务及报告 |

本轮收尾仅更新任务和文档，不重做迁移、不启动日常正式实例、不清理迁移恢复点。全量测试和构建沿用本轮前述通过结果；状态移动后的 `npm run docs:check`、`git diff --check` 与 `git diff --cached --check` 均通过。


提交前对当前分支再次复核：`npm test -- --reporter=dot --maxWorkers=4`（407 files、5787 passed、1 skipped）、`npm run build` 均通过；这次复跑包含当前分支的其他已合入工作，不替代上文固定 `de3249a3` 的原生验收基线。文档门禁及暂存/未暂存空白检查通过。
