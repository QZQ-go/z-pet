# Pet Orchestrator Design

> 状态：done
> 维护人：qzq
> 最后更新：2026-06-01
> 更新触发：对齐当前 `toggle-working`、`play-action-group`、AI presence trigger binding 与 runtime action group state

## 1. Purpose

这份文档用于定义 `z-pet` 中**桌宠编排器**的长期设计边界。

这里的“桌宠编排器”指负责回答下面这些问题的那一层：

- 当前桌宠正在表达什么行为
- 某个触发到来后，应该进入哪个行为态
- 一个临时行为结束后，应该回退到哪里
- 编排结果应以什么语义输出给下游外观层
- 从当前行为切到目标行为时，应使用什么过渡方式
- 最终进入哪个动作组或表演片段

它是运行时行为语义的组织层，位于调度器与图片管理器之间。

---

## 2. Scope

本文只约束以下内容：

- 行为态如何被组织与命名
- 允许进入的目标行为态如何被映射为具体表演结果
- 过渡动画、动作组与回退上下文如何组织
- 编排层向图片管理器输出什么语义化结果

本文不负责：

- 定时任务本身如何排程
- 谁有资格打断当前行为
- 某次切换在当前上下文下是否允许发生
- 素材 key、绑定关系、命中图解析
- UI 入口如何发出命令
- Tauri 窗口能力实现

---

## 3. Design Goals

### 3.1 Orchestration Must Stay Semantic

编排器输出的应是“当前正在表达哪类行为语义”，而不是直接改图片节点或文件路径。

### 3.2 Transition Composition Must Be Explicit

一旦调度器已经裁定允许切换，编排器必须能明确表达：

- 从哪个语义态切到哪个语义态
- 使用什么过渡动画或切换方式
- 进入哪个动作组或表演片段
- 该次表演结束后回到哪个语义态

### 3.3 The Model Must Start Small and Grow Safely

当前仓库的 `PetState` 还很轻量，因此编排器设计应允许先从小模型开始，再逐步扩展，而不是一开始就假设存在完整复杂状态树。

---

## 4. Core Concepts

### 4.1 Behavior State

行为态表示桌宠当前“正在表达什么”。

当前可直接对齐现有 runtime state 语义：

- `idle`
- `working`
- `free-activity`
- `feedback-head-pat`
- `feedback-shy`
- `feedback-phone-call`
- `expression`
- `expression-singing`
- `expression-crying`
- `expression-angry`
- `expression-happy`
- `expression-sleepy`
- `expression-smug`
- `expression-confused`

`PetMode` 的完整类型由 `src/runtime/pet-state.ts` 维护；编排器只消费这些语义，不自行定义素材路径或 DOM 状态。

### 4.2 Action Group

动作组表示某一类行为下可被选择的一次具体表现。

一个动作组至少包含：

- 该行为对应的视觉语义
- 可选的姿态 / 动效语义
- 持续或结束条件的引用

### 4.3 Return Context

当一次表演被允许发生后，编排器需要保留一个回退上下文，用于在表演结束后恢复到目标语义态。

这个上下文不负责判断“能不能回退”或“谁能打断谁”，而只负责描述**一旦进入这次表演，结束后要回哪里**。

### 4.4 Mainline State and Temporary State

编排器中的行为态应至少分成两类：

- **主线状态（mainline state）**：表示桌宠当前长期稳定停留的日常语义。
- **临时状态（temporary state）**：表示一段会结束、会被回退的短时表演语义。

当前仓库的最小模型规定为：

- 当前唯一主线状态是 `idle`
- `free-activity` 属于临时状态；`rest-phone`、`rest-tiptoe`、`rest-popsicle`、`rest-looking` 是该 state group 内保留的稳定 legacy opaque action-group ID，不是行为态或 visual slot
- `feedback-head-pat`、`feedback-shy`、`feedback-phone-call` 属于临时状态
- `expression`、`expression-singing`、`expression-crying`、`expression-angry`、`expression-happy`、`expression-sleepy`、`expression-smug`、`expression-confused` 属于临时状态
- `working` 是当前可切换展示态，但临时态的主线回退锚点仍统一落到 `idle`

在这个模型下，**任意临时状态结束后都应直接回退到主线状态，而不是回退到另一个临时状态**。

这条规则尤其适用于“临时状态打断临时状态”的情况：

- 如果桌宠已经处于某个反馈态
- 又被新的反馈态打断
- 那么后一个反馈态结束后，仍然应直接回到主线状态

编排器不应把“当前可见状态”直接当作临时状态的回退目标，否则会形成临时态之间互相回退的链条。

### 4.5 Transition Plan

编排器还应能输出一份表演过渡计划，用于表达：

- 起始语义态
- 目标语义态
- 使用的过渡动画
- 目标动作组
- 结束后的回退语义态

---

## 5. Current Behavior Families

### 5.1 Default Idle

默认静息行为，用于承接大多数自动行为和反馈行为的回退目标。

在当前最小模型中，它也是唯一的主线状态。

### 5.2 Scheduled Rest / Free Activity

由调度器触发的短时自动行为。当前 runtime state 是 `free-activity`，scheduler 在对应动作组池中选择具体 action-group ID；`rest-phone`、`rest-tiptoe`、`rest-popsicle` 与 `rest-looking` 只是保留的稳定 opaque IDs。

它们虽然由自动调度触发，但在编排模型里仍属于临时状态，而不是新的主线状态。

### 5.3 User Feedback

由用户主动行为触发的临时表演语义。它是否允许切入，由调度器决定；一旦允许切入，编排器负责给出该次反馈表演的过渡与回退上下文。

当前代码里的 `feedback-head-pat`、`feedback-shy` 与 `feedback-phone-call` 属于这一类。

这类状态被新的反馈态或其他临时态打断时，不应形成“回到上一个反馈态”的嵌套回退链，而应统一回到主线状态。

### 5.4 Working State

当前 `working` 已经是编排层可进入的行为语义。产品内的 `working` 态由聊天 AI 工作 execution lifecycle 独占驱动：`ai.presence.working` trigger binding 把 lifecycle 事件解析成带租约的 `play-action-group` / `stop-action-group`，不使用 toggle 语义（重复、迟到或乱序事件不能翻转状态）。右键菜单的“工作模式”手动入口已于 2026-09 移除；`toggle-working` intent 与 runtime command 仍保留，仅服务 playground 动作工作流试演等内部创作工具，且不应直接耦合到底层 provider 协议。

### 5.5 AI / Expression Action Groups

AI Gateway 不直接驱动 DOM 或素材。模型产生的受控动作建议会先在 AI 边界归一成应用级 intent，再经由 trigger binding / runtime command 进入编排器。

当前 `expression-*` 模式是这条路线的主要落点：

- explicit action token 通过 `ai.action.*` trigger binding 映射到动作组；
- `happy` / `shy` emotion fallback 可以通过 `ai.expression.*` trigger binding 映射；
- 聊天 lifecycle thinking presence 通过 `ai.presence.thinking` trigger binding 映射到动作组，默认落到 `feedback-thinking`；
- 进入后仍按临时态处理，持续时间到期后回到主线 `idle`。

`ai.presence.thinking` 是本地聊天生命周期反馈，不是 provider tool-call 或文本情绪推断。编排器不关心它来自聊天生命周期、emoji route 还是 explicit action；进入编排器前，runtime 已经把 trigger binding 解析成 `play-action-group` 目标。

### 5.6 Current Implementation Shape

当前实现位于 `src/runtime/pet-orchestrator.ts`，它接收以下 intent：

- `toggle-working`
- `scheduler-enter-rest`
- `user-feedback`
- `play-action-group`
- `scheduler-return`

编排器输出 `PetTransitionPlan`，包含 `from`、`to`、`visualSlot`、`animateFlip`、`returnTo` 与 `appliedAction`。其中 `play-action-group` 是动作编辑、AI 动作建议和显式 runtime command 共同使用的通用入口；动作组选择和 trigger binding 解析发生在 `src/runtime/pet-runtime.ts` 与 `src/pet-app/runtime-projection.ts`，不是编排器直接读取持久化设置。

进入非 `idle` 目标时，编排器还会为该 runtime state 选择当前 applied action：

- 优先使用 runtime 投影进来的 `selectedAppliedActionIds`；
- 如果选中的 runtime action template 可适配当前 state，则通过 `adaptAppliedPetActionForMode()` 转成该 state 的 applied action；
- 没有显式选择时，从该 state 本地可用 applied actions 中轮换选择；
- 回到 `idle` 时 `appliedAction` 为 `null`。

---

## 6. Boundary with the Pet Scheduler

编排器与调度器的边界应保持为：

- 调度器负责“什么时候可以触发”
- 调度器负责“当前是否允许触发、是否允许打断”
- 编排器负责“允许后切到哪个行为态，以及怎么切过去”

也就是说：

- 调度器可以下发一次允许切换的表演请求
- 编排器决定最终落到哪个具体行为语义、动作组与过渡方案

---

## 7. Boundary with the Pet Image Manager

编排器与图片管理器的边界应保持为：

- 编排器输出语义化的行为结果
- 图片管理器把该语义解析为图片资源与命中图结果

因此编排器不应：

- 直接操作图片 `src`
- 持有素材绑定表
- 自己决定命中图资源

---

## 8. Non-Goals

这层设计当前明确不负责：

- 定时器生命周期管理
- 资源 key 和 slot binding 管理
- 控制台、菜单、窗口实现
- provider 原始响应解析

---

## 9. Summary

桌宠编排器的核心作用是：**在调度器已经允许切换之后，把“这次到底怎么演”稳定成一层语义化表演组织逻辑**。

它不管时间轮转和抢占裁决本身，也不直接管图片资源，而是成为调度器与图片管理器之间的表演中枢。
