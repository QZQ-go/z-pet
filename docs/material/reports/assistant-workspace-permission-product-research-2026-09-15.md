# 助理工作空间与权限产品形态调研

- 调研日期：2026-09-15。
- 任务：[ZP-2026-0027](../../tasks/done/ZP-2026-0027-companion-assistant-product-direction.md)。
- 产品建议形成过程：[桌宠助理草案](../../draft/companion-assistant-workspace-and-permissions.md)；2026-09-15 经用户确认后，长期方针已进入 [正式产品定义](../../product/桌宠助理产品说明.md) 与 [ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md)。本文保留外部证据、比较与研究局限。
- 方法：浏览当前官方网页、核对官方仓库固定提交和关键执行代码；未实际运行两个产品完成文件访问或审批验收。

## 1. 研究问题与结论

用户提出：z-pet 应像个人助理那样自动拥有自己的工作空间，必要时访问外部资源，通过“需审批 / 完全开放”决定权限；无需每次选择项目工作目录。

**这个方向有直接的产品与代码依据。OpenClaw 和 OpenBitFun 的个人助理都支持自有空间；OpenBitFun 还对空间外文件访问建立了明确的权限意图。** 两者都不能直接概括成用户提出的两档统一权限，z-pet 仍需定义自己的行为承诺。

最关键的区分是：工作空间、已接入工具、访问许可、执行持续性各自解决不同问题。自动创建空间不自动带来文件工具；工具可用不代表已授权；完全开放也不自动产生后台任务。

## 2. 版本与证据范围

| 对象 | 本轮基线 | 可据此下的结论 |
| --- | --- | --- |
| OpenClaw | 官方在线文档；main 固定为 `c9b49f6de83425039a1977644c9773c5b565ada2`，提交时间 2026-09-15 08:31 UTC | 下文细节属于当日文档与该主分支代码，不能全部声称已进入稳定安装包 |
| OpenClaw 稳定版 | 当日 GitHub latest release 为 `v2026.9.4`，发布于 2026-09-11 | 只核对发布元数据，没有逐项验证该发布版的权限 UI |
| OpenBitFun | `GCWing/OpenBitFun` main 固定为 `398d0e86ba30564dee45f5cd7432356b5a5b1951`，提交时间 2026-09-15 16:13 +08 | 当前官方能力文档、界面接线和权限实现；不等同于全新安装实测 |
| 本仓库旧材料 | OpenClaw 本地参考提交为 2026-06-01 UTC；旧 BitFun 报告与 9 月 14 日安装包报告 | 仅用于定位问题，未作为当日工作空间 / 权限事实源 |

版本来源：[OpenClaw 固定提交](https://github.com/openclaw/openclaw/commit/c9b49f6de83425039a1977644c9773c5b565ada2)、[OpenClaw release](https://github.com/openclaw/openclaw/releases/tag/v2026.9.4)、[OpenBitFun 固定提交](https://github.com/GCWing/OpenBitFun/commit/398d0e86ba30564dee45f5cd7432356b5a5b1951)。

## 3. OpenClaw：自己的家与持续的助理关系

### 工作空间

官方把 workspace 定义为助理的家，默认位于 `~/.openclaw/workspace`，初始化流程自动创建。相对路径以这里为起点；绝对路径可以指向宿主机其他位置，实际隔离另由 sandbox 和工具策略决定。配置、凭据及会话状态另存。[官方工作空间文档](https://docs.openclaw.ai/concepts/agent-workspace)、[固定版本](https://github.com/openclaw/openclaw/blob/c9b49f6de83425039a1977644c9773c5b565ada2/docs&#47;concepts&#47;agent-workspace.md#L10)。

空间容纳人设、用户信息、工作约定、记忆和 skills 等资料。因此“家”还承担持续身份和上下文，不只是临时输出目录。它不要求每次先把用户的文档目录改成新的工作空间。

### 助理连续性

当前官方主会话文档以个人助理为默认心智：直接消息汇入持续的 main session，Home 是主要交谈入口，后台工作可以回报发起会话，heartbeat 可唤醒主会话。会话压缩和长期记忆承接跨轮连续性；多用户隔离另有设置。[主会话文档](https://docs.openclaw.ai/concepts/main-session)。

对本次比较的含义：助理体验来自“同一个对象持续理解并承接事情”，不能仅靠加一个文件夹或一段可爱人设提示词实现。这里描述的是上游机制，本轮没有验证跨渠道、恢复和记忆效果。

### 权限不是简单两档

当前主分支已有显式会话权限模式：

| 会话模式 | OpenClaw 管理的文件工具 | 命令执行 |
| --- | --- | --- |
| read-only | 在会话根目录内读取，移除写工具 | 禁止 |
| guarded | 在会话根目录内读写 | allowlist 之后由人审批 |
| workspace | 在会话根目录内读写 | allowlist 命中直接执行；其余先由模型审查，必要时转人审批 |
| full | 取消会话模式施加的文件边界 | 普通审批关闭 |

没有显式会话根目录时使用助理自身的空间，因此这套模式不要求先选择项目。full 仍服从独立 sandbox、required root 和其他实际约束。未指定会话模式时继承配置；文件工具和 exec 的默认值仍有差异，例如 `apply_patch` 默认保持在工作空间内。不能看到界面上的默认 exec 姿态，就推断所有文件访问已经采用相同边界。[会话权限文档](https://github.com/openclaw/openclaw/blob/c9b49f6de83425039a1977644c9773c5b565ada2/docs&#47;gateway&#47;permission-modes.md#L10)。

exec 自身另外有 deny / allowlist / ask / auto / full。ask 表示 allowlist 未命中时询问，不是每次工具调用都问；命令审批可绑定精确命令参数与 cwd，提供单次或持久决定。文件 `workspaceOnly` 是独立约束；guarded/workspace 下空间外文件通常被边界阻止，不能据此宣称它提供了 z-pet 所需的统一“允许这个外部目录”访问卡。[exec 模式](https://github.com/openclaw/openclaw/blob/c9b49f6de83425039a1977644c9773c5b565ada2/docs&#47;tools&#47;permission-modes.md#L39)、[命令审批与绑定](https://github.com/openclaw/openclaw/blob/c9b49f6de83425039a1977644c9773c5b565ada2/docs&#47;tools&#47;exec-approvals.md#L664)、[文件工具策略](https://github.com/openclaw/openclaw/blob/c9b49f6de83425039a1977644c9773c5b565ada2/docs&#47;gateway&#47;security&#47;tool-permissions.md#L97)。

普通需审批请求在审批界面不可达时默认拒绝，`askFallback` 可以显式配置；当前自动化请求需要审批且无客户端在线时也拒绝执行。自动化授权有专门的持久授权、撤回和失效机制。[无人值守与授权生命周期](https://github.com/openclaw/openclaw/blob/c9b49f6de83425039a1977644c9773c5b565ada2/docs&#47;tools&#47;exec-approvals.md#L544)。停止原始回合会让其待审批失效，晚到批准不能复活旧任务。[审批 fallback 与晚到批准](https://github.com/openclaw/openclaw/blob/c9b49f6de83425039a1977644c9773c5b565ada2/docs&#47;tools&#47;exec-approvals.md#L84)。

## 4. OpenBitFun：真实的个人助理路径与空间外权限

### 不能只看工作台首页

当前 README 仍将产品定位为 AI Agent 桌面工作台，兼顾 Code Agent 与通用工作。然而，它确实同时保留“个人助理”能力：创建助理、设置主助理、人设、默认工具、Skills/MCP、助理会话及定时任务均有官方功能文档。[当前 README](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/README.md)、[个人助理功能文档](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/docs&#47;interactive-capabilities&#47;capabilities&#47;feature.personal-assistants.md)。

前端助理卡片真实创建 Claw 会话；后端创建助理时生成 ID、建立专属目录、初始化人设文件并激活该空间。新建路径采用 `~/.openbitfun/personal_assistant/workspace-<id>`，无需用户先指定项目目录。根目录受应用 home 配置影响；本轮未发现已经交付任意自定义位置选择的证据。[创建空间实现](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/src&#47;crates&#47;assembly&#47;core&#47;src&#47;service&#47;workspace&#47;service.rs#L787)、[聊天入口](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/src&#47;web-ui&#47;src&#47;app&#47;scenes&#47;profile&#47;views&#47;NurseryGallery.tsx#L154)。

### 具备实际工作工具

Claw 默认工具清单包括 Read、Write、Edit、Delete、ExecCommand、Grep、Glob、WebSearch、WebFetch、Cron 等；它是能调用工具的助理模式。默认工具清单不保证每台机器所有外部依赖或服务都可用。[Claw 定义](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/src&#47;crates&#47;assembly&#47;core&#47;src&#47;agentic&#47;agents&#47;definitions&#47;modes&#47;claw.rs#L16)。

对于普通本地文件路径，权限层会根据读或编辑生成对应意图，并在路径位于工作空间外时额外产生 `external_directory` 意图；路径会规范化。Claw 的提示词也要求优先在自己的空间工作，外部操作需要用户授权。[文件权限实现](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/src&#47;crates&#47;assembly&#47;core&#47;src&#47;agentic&#47;tools&#47;file_permissions.rs#L29)、[空间提示词](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/src&#47;crates&#47;assembly&#47;core&#47;src&#47;agentic&#47;agents&#47;prompt_builder&#47;prompt_builder_impl.rs#L535)。

这比“只给 Shell 做审批”更接近本次目标，但有边界：远程路径与应用托管产物有不同处理；ExecCommand 是命令级权限，不能由文件工具的检查推断任意 Shell/MCP 都受同样的逐文件约束。

### 三个用户模式与两个静态基线

| 用户模式 | 当前实现 |
| --- | --- |
| Ask / 询问 | 常规读取、网页搜索等有自动放行基线；编辑、命令及空间外访问通常需询问，敏感读取有额外规则 |
| Auto-approve / 自动批准 | 仍用 Ask 基线，但把产生的询问自动回答为本次允许；也可能自动放行空间外访问，显式拒绝仍有效 |
| Full Access / 完全访问 | 用全部 Allow 的静态基线，再应用全局、项目、Agent、强制约束等后续规则 |

静态 preset 只有 Ask / FullAccess；产品交互模式有第三个 AutoApprove，不能把两者混为一谈。源码中的不同默认枚举也不能替代首次安装体验验证。[官方执行与权限设置](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/docs&#47;interactive-capabilities&#47;capabilities&#47;setting.tools.execution.md)、[模式契约](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/src&#47;crates&#47;contracts&#47;product-domains&#47;src&#47;tool_permissions.rs#L181)、[自动审批执行](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/src&#47;crates&#47;assembly&#47;core&#47;src&#47;agentic&#47;tools&#47;pipeline&#47;tool_pipeline.rs#L804)。

此外，助理行为提示仍要求重要最终动作获得用户明确授权。因此 Full Access 不等于“模型永远不会问澄清问题”，也不等于越过操作系统权限。z-pet 若希望“完全开放”具有清晰、稳定的免审批承诺，需要同时校准提示词与工具层。

### 记忆与定时任务

助理人设存于各自空间中的 `IDENTITY.md / SOUL.md / USER.md`；长期工作记忆则采用用户级全局空间。代码专门排除 Claw 对话中的角色与关系设定，避免它们混入全局工作记忆。当前来源限定本地工作空间会话，不含远程 SSH。[记忆设置](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/docs&#47;interactive-capabilities&#47;capabilities&#47;setting.ai.memory.md)、[来源边界](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/src&#47;crates&#47;assembly&#47;core&#47;src&#47;agentic&#47;memories&#47;session_roots.rs#L15)、[提取排除规则](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/src&#47;crates&#47;assembly&#47;core&#47;src&#47;agentic&#47;memories&#47;service.rs#L39)。

定时任务有一次性、每日、每周和自定义计划，能关联助理等执行信息；首页“关灯工厂”仍是探索方向，不能当作已成熟的永久无人值守能力。[定时任务文档](https://github.com/GCWing/OpenBitFun/blob/398d0e86ba30564dee45f5cd7432356b5a5b1951/docs&#47;interactive-capabilities&#47;capabilities&#47;feature.tasks-automation.md)。

## 5. 比较：哪些值得进入 z-pet 的产品方案

| 问题 | OpenClaw 当前证据 | OpenBitFun 当前证据 | 对 z-pet 的研究启发 |
| --- | --- | --- | --- |
| 首次交代任务 | 助理主会话与自动空间 | 助理卡片与自动专属空间 | 直接从桌宠聊天开始有充分先例 |
| 空间的用途 | 身份、上下文、记忆与工作目录 | 专属身份空间与工具工作目录 | 需要持续归属和成果回看，不能只做临时文件夹 |
| 外部资料 | 可访问，是否限制取决于多层策略 | 文件工具显式识别空间外访问 | 用户资料保留原位，按需要获得访问范围 |
| 模式复杂度 | 会话模式、exec 模式、sandbox 等分层 | 三档交互模式加规则层 | 两档主选项是有价值的产品简化 |
| 审批频率 | 命令 allowlist、单次和持久批准 | 静态低风险放行与交互批准 | 以任务和范围减少重复审批，需要 z-pet 自行落地 |
| 长期连续性 | 主会话、记忆、后台回报 | 助理人设、全局工作记忆、定时任务 | 人设、任务、资料与记忆不能混成一份共享状态 |
| 与桌宠的适配 | 助理关系强，基础设施设置复杂 | 助理流程可借鉴，整个产品仍较重 | 借入口与机制，保留 z-pet 的轻量陪伴界面 |

## 6. 产品方向的取舍

以下为基于证据的研究判断，具体方案在草案中评审。

| 候选方向 | 获益 | 成本与局限 | 本轮判断 |
| --- | --- | --- | --- |
| 继续只做陪伴聊天与动作 | 范围最小，当前实现接近 | 用户交代实际工作时仍无法完成 | 无法满足本次明确诉求 |
| 增加独立项目工作模式 | 容易按目录组织任务 | 引入项目选择、模式切换和工作台心智 | 与本次用户偏好不符 |
| 桌宠助理，自有空间与外部授权 | 陪伴与办事使用同一入口，成果持续保留 | 必须交付正式权限、任务状态与产物能力 | 推荐 |
| 直接变成完整外部 Agent 的桌宠前端 | 可继承更多现成功能 | 安装、数据、权限和运行依赖随外部系统而来 | 可留扩展路线，不作为这次产品方向的前提 |

推荐的近期验证场景是：用户直接给出运维记录目录，桌宠请求一次本任务只读范围、连续读取多份笔记、交付来源明确的总结并保存在自己的空间；用户要求写回时再覆盖写入授权。完全开放下执行同一任务，不出现日常应用审批。这个切片能同时检验产品入口、工作空间、外部访问、两档权限和真实成果。

## 7. 研究局限与后续验证

- 本次核验到官方文档和源码链路，没有在干净账号上运行两个安装包。不能宣称已测得它们的审批数量、任务成功率、稳定性或首次使用默认值。
- OpenClaw 在线文档和两仓库主分支变化很快；本文保留固定提交，后续实现对照时要重新核对。
- 文件权限检查、命令审批、沙箱隔离不等价；没有进行两个产品的安全审计，不能推导全工具防绕过或 OS 隔离保证。
- 尚无 z-pet 目标用户访谈、使用频率或付费意愿数据；推荐基于当前用户目标、现有产品调性和机制适配度，不能当作市场需求规模结论。
- 首个 z-pet 原型应验证：无需选项目、一次范围审批覆盖多文件读取、外部写入的授权升级、完全开放不重复询问、拒绝与停止后不绕行、成果可重新打开，以及收起窗口与任务持续性的清晰语义。

本次调研没有改动运行时代码、Tauri 权限或用户文件访问设置。用户确认后的方针归档与文档验证记录见 [ZP-2026-0027](../../tasks/done/ZP-2026-0027-companion-assistant-product-direction.md)，已确认目标不等于已实现能力。
