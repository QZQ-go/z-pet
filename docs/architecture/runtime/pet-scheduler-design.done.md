# Pet Scheduler Design

> 状态：done
> 维护人：qzq
> 最后更新：2026-12-27（快捷回复按自然段保持说话姿态）
> 更新触发：核对 pool route 的 shuffle bag、公平选择、snapshot 更新与 presence 计时边界
> Verified: 2026-12-27
> Code-Anchor: `src/runtime/pet-scheduler.ts#createPetScheduler`
> Code-Anchor: `src/runtime/pet-scheduler.ts#chooseFreeActivityCandidate`
> Code-Anchor: `src/runtime/pet-runtime.ts#committedSchedulerConfig`
> Code-Anchor: `src/runtime/pet-runtime-contract.ts#PET_PRESENCE_LEASE_TIMEOUT_MS`
> Code-Anchor: `src/pet-app/runtime-projection.ts#createPetRuntimeProjectionFromPreferences`

## 1. Purpose

这份文档用于定义 `z-pet` 中**桌宠调度器**的长期设计边界。

这里的“桌宠调度器”指负责回答下面这些问题的那一层：

- 某个行为应该在什么时候触发
- 某个自动行为何时应回退
- 某个行为在什么条件下被打断或重新排程
- 当外部条件变化后，哪些定时任务需要取消、刷新或重建
- 当前是否允许从一个行为切到另一个行为
- 谁有权打断当前行为，谁没有

它不负责决定图片资源本身，也不直接负责 UI 入口。

---

## 2. Scope

本文只约束以下内容：

- 空闲后的自动行为触发时机
- 回退时机
- 定时任务的取消、刷新与重建规则
- 调度层向下游编排层发出什么类型的触发信号
- 抢占、打断、切换资格与回调触发规则

本文不负责：

- 图片资源的抽象、绑定与解析
- 右键菜单、控制台等交互入口
- Tauri 窗口 API 封装
- AI provider 接入协议

---

## 3. Design Goals

### 3.1 Scheduling Must Stay Separate from Appearance Data

调度器只决定“何时触发某类行为”，不决定“这类行为对应什么图片资源”。

### 3.2 Scheduling Must Be Interruptible and Rebuildable

只要运行时上下文变化，已有定时任务就应允许被取消并重新建立。

典型触发包括：

- 用户主动交互
- 行为状态切换
- scheduler config 更新
- 未来 AI 状态变化

### 3.3 Scheduler Should Emit Intent, Not Mutate UI

调度器的输出应是“该触发什么行为”的语义化信号，而不是直接修改 DOM 或图片节点。

### 3.4 Scheduler Owns Preemption and Eligibility

调度器除了负责时间，还应负责“当前是否允许切换”的规则判断。

这意味着它需要集中管理：

- 谁能打断谁
- 当前行为是否允许被覆盖
- 某个触发在当前上下文下是否有效
- 某个行为结束后是否应立刻回退或转入下一轮调度

---

## 4. Core Responsibilities

桌宠调度器长期应承担五类职责：

1. **等待**：例如 idle 状态下等待一段时间
2. **触发**：到点后发出进入某个行为的请求
3. **回退**：行为持续结束后发出回退请求
4. **重排**：当上下文变化时取消旧任务并重建新任务
5. **裁决**：判断当前是否允许抢占、切换或回调生效

当前 `z-pet` 中最直接的例子是：

- idle 一段时间后进入 rest
- rest / free activity 按动作组 duration 持续一段时间后回到 idle
- scheduler config 更新后重新安排 rest cycle

---

## 5. Inputs and Outputs

### 5.1 Inputs

调度器应只依赖与“时机”相关的输入，例如：

- 当前行为态是否允许自动触发
- 当前 scheduler config（free activity delay 与 jitter）
- 当前动作组 duration 投影
- 当前是否存在用户交互、菜单、缩放编辑等阻塞条件
- 未来是否存在 AI busy / idle 之类的高层状态信号

### 5.2 Outputs

调度器的输出不应是视觉结果，而应是交给编排层处理的触发意图，例如：

- 请求进入某类自动行为
- 请求结束当前临时行为并回退
- 请求刷新当前行为循环
- 请求从某个语义态切到另一个语义态
- 请求以某种切换类型进入目标动作组

---

## 6. Current Scheduling Model

结合当前代码，桌宠调度器至少应覆盖以下调度模型：

### 6.1 Idle Wait

当桌宠处于默认静息行为时，刷新调度会启动空闲等待。到点时若指针操作、菜单或缩放仍阻止触发，且桌宠仍处于静息并有可用动作，调度器按配置再等一轮。重试间隔至少一秒，显式中断会取消等待。

快捷回复由 `begin-speech-playback` 占用整个播放周期，已开始的随机活动退出，待机也可承载台词。运行时与调度器均检查这次占用。即使没有表情或专用素材，期间也不启动空闲等待、短片或即时自由活动。只有匹配的 `end-speech-playback` 能释放占用。仍有工作姿态时由其所有者决定何时结束，回到待机后按间隔和抖动重新计时，不补播。

说话池独立选择动作组和素材。用户可以把同一动作组同时用于说话和自由活动。带租约的说话姿态由播放方续期与释放，调度器不消耗随机候选，也不为它安排自由活动返回计时器。

### 6.2 Rest Window

空闲等待结束后，调度器发出“进入休息类行为”的触发意图，并安排该行为的结束时间。结束时间的用户可见时长优先来自当前 active action group 的 `editable.durationMs`，其次才回退到 rest duration override 或默认值；它不再由 suite-level scheduler config 统一控制。

这些休息类行为虽然由调度器触发，但在运行时模型里仍属于临时状态；它们结束后的目标应是主线状态，而不是另一个临时状态。

当前调度器使用 `PetSchedulerFreeActivityCandidate`，由 `actionGroupId` 指向具体的自由活动动作组。未传候选时使用空列表。

- 如果 trigger binding 明确把 `scheduler.free-activity` 置为 `null`，runtime 会把候选列表投影为空，从而暂停自动自由活动
- 调度器以 shuffle bag 从候选池抽取：每个候选在一轮内只出现一次，用完后补满；补满边界在池大小允许时避开 `previousFreeActivityGroupId`，不只是独立随机抽样后避开上次目标

`src/pet-app/runtime-projection.ts` 从 canonical action groups V2 和 action routes 生成 runtime DTO，runtime 再把有效的 `free-activity` 候选交给 scheduler。`scheduler.free-activity.pool` 是兼容投影中的池 sentinel，portable contract 以 pool route 的目标动作组为准；具体候选根据有效动作组、路由与素材能力过滤。

### 6.3 Interrupt and Refresh

当用户交互、菜单状态、缩放编辑、配置更新等因素发生变化时，原有调度必须允许被中断和重建。

这里的“中断”不只是取消定时器，也包括对切换资格的重新判定。

当前实现还要求：

- `updateSchedulerConfig()` 只更新 free activity delay / jitter，并立即刷新调度；
- runtime `commit-snapshot` 以同一 generation 一次替换配置投影，只在 scheduler config 实际变化时更新调度配置，避免字段逐条更新形成中间态；
- `updateFreeActivityCandidates()` 更新可选 rest 目标，但由 runtime 决定是否随后 refresh；
- `rescheduleActiveFreeActivityReturn()` 在动作组 duration 变化或 active free activity action group 被清理时保留已开始计时的 return timer 状态，按剩余时间重排；
- 当当前 rest mode 对应的动作组从可用列表中消失时，runtime 会中断并回到 `idle`。

### 6.4 Feedback and AI / Action Hooks

用户反馈、右键菜单反馈和 AI / action trigger 已经进入当前 runtime 命令链路。调度器仍只负责处理它们与已有自由活动循环的时机冲突，不直接决定图片和表现细节。

当前边界是：

- runtime 在点击反馈、右键菜单反馈或 `play-action-group` 前会 `scheduler.interrupt()`；
- 点击反馈和 action group 的 return timer 由 runtime 管理，因为它们来自用户/AI 显式触发，不属于 scheduler 的 idle free activity timer；
- 聊天 presence 通过带 `presenceLeaseId` 的命令进入，持续到 scoped stop，不按动作组 duration 返回；runtime 仅保留由 15 秒心跳刷新的 120 秒失联 watchdog，普通动作组仍沿用 duration；
- scheduler config、free activity 候选更新和休息循环刷新保留活动 presence 的归属和 watchdog。显式 interrupt 会清理租赁并使 thinking / working 回到 idle；
- rest/free activity 的 return timer 仍由 scheduler 管理；
- 任一临时态回到 `idle` 后，runtime 会调用 `scheduler.refresh()` 进入下一轮资格判断；
- AI busy / idle 这类更高层信号如果后续进入，也应先转换成 runtime command 或 trigger intent，而不是让 scheduler 解析 provider 协议。

在当前最小模型下，调度层还应遵守一条稳定约束：

- 主线状态与临时状态应被区分对待
- 临时状态结束后的回退应落回主线状态
- 不应把“当前正显示的另一个临时状态”当成新的默认回退目标

也就是说，调度器可以决定**何时发出回退请求**，但不应把回退语义组织成“临时态回到临时态”的链条；这类语义边界应与编排器保持一致。

---

## 7. Boundary with the Pet Orchestrator

调度器与编排器的关系应长期保持为：

- 调度器负责**何时触发**
- 调度器负责**是否允许触发、谁能打断谁、何时回退**
- 编排器负责**一旦允许切换后，具体从哪到哪、用什么过渡、进入哪个动作组**

因此调度器不应自己维护：

- 动作组内部资源细节
- 行为态与图片资源的映射
- 具体图片绑定表与资源解析过程

这些应交给桌宠编排器或图片管理器处理。

---

## 8. Non-Goals

这层设计当前明确不负责：

- 图像资源管理
- 命中图解析
- 翻牌视觉实现本身
- 控制台界面布局
- AI provider 协议解析

---

## 9. Summary

桌宠调度器的核心作用是：**把“什么时候该发生什么、谁能打断谁、何时允许切换”从“切换后具体怎么演”里拆出来**。

它只面向时间、条件、取消与重排，不直接触碰图片和 UI，从而让运行时后续可以在不打乱外观层的前提下持续扩展行为规则。
