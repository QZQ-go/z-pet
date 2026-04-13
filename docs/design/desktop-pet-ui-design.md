# Desktop Pet UI Design

## 1. Purpose

这份文档用于沉淀 `z-pet` 桌宠的 UI 设计约束，作为后续视觉、交互、动作扩展的统一基线。

它关注的是 **桌宠看起来应该如何表现**，而不是具体代码实现细节。实现方案可以调整，但不能违背这里定义的体验规则。

---

## 2. Core Design Principles

### 2.1 Flip Transition Is a Core Identity

桌宠的卡片翻牌感是本项目的核心视觉特征之一，不是可选装饰。

规则：

- 任何素材切换都必须通过同一套翻牌过渡完成
- 不允许某些状态直接硬切、某些状态翻牌
- 不允许为了实现新动作而牺牲翻牌手感

适用范围包括：

- `idle → working`
- `working → idle`
- `idle ↔ rest-phone`
- `idle ↔ rest-tiptoe`
- 未来任何新增姿态之间的素材切换

### 2.2 Material Change Must Happen Through the Flip

翻牌不只是“切完图以后再转一下”，而是素材切换本身必须发生在翻牌过程中。

正确体验是：

1. 当前可见面继续显示旧素材
2. 隐藏面预装目标素材
3. 卡片翻转到目标面
4. 最终稳定停在目标素材上

错误体验包括：

- 先瞬间切到新图，再开始翻
- 翻完后又翻回去
- 翻完后素材消失
- 翻牌结束后仍然停留在镜像状态

### 2.3 Stable Final State

翻牌结束后，桌宠必须停在一个稳定、自然的最终落面状态。

约束：

- 最终朝向不能依赖临时过渡 class 持续维持
- 最终素材不能处于永久镜像状态
- 用户在任意时刻看到的最终状态都应该是完整、稳定、可理解的

### 2.4 Visual State and Hit Test Must Stay Aligned

用户看到哪张素材，交互命中就必须按那张素材的有效轮廓计算。

这意味着：

- hit-test 认的是当前最终姿态
- 不能因为翻牌结构是 front/back，就让点击区域回退成旧素材或整张卡片矩形
- 视觉与交互不能脱节

---

## 3. Pet Visual States

当前桌宠 UI 以 4 个主素材状态为基础：

- `idle`：普通静息态
- `working`：工作态
- `rest-phone`：休息态 - 玩手机
- `rest-tiptoe`：休息态 - 踮脚

这些状态的职责不是“决定要不要翻牌”，而是定义 **当前目标姿态是什么**。

翻牌规则不属于某一个单独状态，而属于所有状态之间的统一切换机制。

---

## 4. Motion Rules

### 4.1 Idle / Rest Rhythm

当前静息动作节奏定义为：

- 普通静息等待：`20s ± 2s`
- 休息姿态持续：`5s ± 0.8s`

行为链路：

1. 桌宠进入 `idle`
2. 等待一段带轻微随机波动的时间
3. 随机切换到一个休息姿态
4. 保持一段带轻微随机波动的时间
5. 返回 `idle`

### 4.2 Working Boundary

`working` 是独立主状态，不参与自动休息链路。

规则：

- `working` 不会自动进入休息态
- 只有回到 `idle` 后，才重新开始静息等待

### 4.3 Every Material Switch Uses Flip

这一条是强约束：

- 从 `idle` 切到 `working` 要翻牌
- 从 `working` 切回 `idle` 要翻牌
- 从 `idle` 切到任一休息态要翻牌
- 从任一休息态回到 `idle` 要翻牌

后续如新增：

- `sleep`
- `blink`
- `stretch`
- `surprised`

只要涉及素材切换，也必须继承同一套翻牌机制。

---

## 5. Interaction Rules

以下行为会打断当前静息链路：

- 点击桌宠
- 开始拖动窗口
- 打开右键菜单
- 进入尺寸编辑态

如果桌宠已经在休息态：

- 应立即退出休息态
- 回到正确的目标状态
- 后续是否重新开始 idle 计时，由新的状态决定

这里的重点是：

- 打断休息链路不等于取消翻牌规则
- 只要最终发生素材切换，视觉上仍然应该通过翻牌完成

---

## 6. Visual Structure

桌宠 UI 应长期维持一套稳定的双面翻牌结构：

- `.pet-card`：卡片交互容器
- `.pet-card__flip-layer`：翻牌承载层
- `.pet-card__face--front`：正面
- `.pet-card__face--back`：背面

设计意图：

- front/back 是通用切换结构，不只服务 `idle/working`
- 任意目标素材都可以被预装到当前隐藏面
- 翻牌结束后，通过“当前哪一面朝前”来表达最终稳定状态

这比“某些状态单图直出、某些状态双面翻牌”的模型更一致，也更适合后续扩展。

---

## 7. Animation Character

翻牌动画的体验要求：

- 过渡应清晰、干净、可感知
- 不应过快到像闪烁
- 不应过慢到破坏桌宠轻盈感
- 所有状态切换应保持同一套节奏感

桌宠本体的轻微呼吸感、摇摆感可以继续保留，但必须服从翻牌主动画，不应造成冲突或“翻牌时素材抖动出戏”。

---

## 8. Asset Rules

当前桌宠素材统一使用 `.webp`。

现有资源包括：

- `pet-idle.webp`
- `pet-working.webp`
- `pet-rest-phone.webp`
- `pet-rest-tiptoe.webp`

素材约束：

- 新增桌宠姿态资源时，默认按同一规格接入
- 资源命名应与状态语义一致
- 新素材接入后，必须自动纳入统一翻牌规则

---

## 9. Non-Negotiable UI Rules

以下规则属于桌宠 UI 的硬约束：

1. 所有素材切换都必须翻牌
2. 翻牌必须承载素材变化本身，而不是素材先切后翻
3. 翻牌结束后必须停在稳定最终态
4. 不允许出现翻完又翻回去、翻完消失、永久镜像这类现象
5. hit-test 必须与当前最终可见姿态一致
6. `working` 不参与自动休息链路
7. 休息链路当前节奏为 `20s ± 2s` 进入、`5s ± 0.8s` 返回

---

## 10. Guidance for Future UI Changes

后续新增桌宠动作或 UI 效果时，先检查三件事：

### 10.1 Does it preserve the flip identity?

如果新设计会让某些状态绕开翻牌，默认视为违背设计基线。

### 10.2 Does it keep the final state stable?

如果新设计依赖临时 class、镜像残留、或者切换后无法停在稳定画面，默认不可接受。

### 10.3 Does it keep interaction aligned with visuals?

如果新设计让素材显示和点击轮廓脱节，也不可接受。

---

## 11. Summary

桌宠 UI 的核心不是“有几张图”，而是：

- 用统一的翻牌语言表达所有素材切换
- 用稳定的落面状态保证结果可信
- 用明确的 idle / working / rest 节奏保持角色感

后续任何桌宠 UI 迭代，都应默认继承这三条主线，而不是重新定义它们。
