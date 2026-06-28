# Desktop Pet UI Design

## 1. Purpose

这份文档用于定义 `z-pet` 桌宠卡片 UI 的长期设计规范。

它关注的是组件本身应该呈现出的视觉与交互特征，而不是某个业务状态何时发生、由谁触发、如何编排。

---

## 2. Scope

本文只约束以下内容：

- 桌宠卡片切换视觉时的核心体验
- 桌宠卡片内部的稳定结构
- 翻牌过程中的视觉结果与交互结果如何对齐

本文不负责：

- 业务状态机
- 状态切换的触发条件
- 自动流程或节奏编排
- 具体素材文件名与资源清单

---

## 3. Core Design Principles

### 3.1 Flip Transition Is a Core Identity

桌宠的翻牌感是卡片 UI 的核心识别特征，不是按场景选择性开启的装饰效果。

规则：

- 任意视觉切换都应通过同一套翻牌机制完成
- 不允许一部分视觉切换走翻牌，另一部分视觉切换直接硬切

### 3.2 Visual Change Must Happen Inside the Flip

翻牌不应只是“切完图以后补一个旋转效果”。

正确的体验链路是：

1. 当前可见面继续承载旧视觉
2. 隐藏面预装目标视觉
3. 翻牌把可见面从旧视觉切换到目标视觉
4. 动画结束后停在稳定的目标落面

也就是说，视觉变化本身必须通过翻牌完成，而不是脱离翻牌单独发生。

### 3.3 Final Surface Must Be Stable

翻牌结束后，桌宠必须停在一个自然、完整、稳定的最终落面状态。

约束：

- 最终朝向不能依赖临时过渡 class 持续维持
- 最终可见面不能停留在异常镜像或半过渡状态
- 用户在静止时看到的画面应始终是完整且可理解的

### 3.4 Visible Result and Hit Test Must Stay Aligned

桌宠卡片当前展示什么视觉，交互命中就必须按同一份视觉结果计算。

这意味着：

- hit-test 认的是当前最终可见结果
- 不能因为结构上存在 front/back，就让交互区域回退成旧视觉或整张矩形卡片
- 视觉与交互不能出现“两套事实来源”

### 3.5 Structure Must Stay Generic

双面翻牌结构是组件的通用机制，而不是为某几个具体视觉特例临时搭建的结构。

规则：

- front/back 只表达“当前可见面”和“预装目标面”
- 组件结构不应和某组固定业务状态绑死
- 新增视觉变体时，应复用同一套切换结构，而不是补出新的特例路径

---

## 4. Visual Structure

桌宠 UI 应长期维持一套稳定的双面翻牌结构：

- `.pet-card`：卡片交互根节点
- `.pet-card__flip-layer`：承载 3D 翻牌的中间层
- `.pet-card__face--front`：一个可见面
- `.pet-card__face--back`：另一个可见面

设计意图：

- 两个面共同构成通用的视觉切换容器
- 任意目标视觉都应能被预装到当前隐藏面
- 翻牌结束后，通过“哪一面朝前”表达最终稳定状态

这个结构应被视为桌宠卡片的长期基础，而不是某个阶段性的实现技巧。

---

## 5. Transition Contract

任意一次视觉切换都应满足以下契约：

1. 切换前：当前可见面承载源视觉
2. 切换中：目标视觉提前进入隐藏面等待翻转
3. 切换时：翻牌负责把可见结果从源视觉带到目标视觉
4. 切换后：卡片停在稳定落面，并以该落面作为新的当前视觉

禁止出现的情况包括：

- 先切图，再补翻牌
- 翻到一半又回到旧面
- 翻牌结束后还要依赖额外补丁把画面“修正回来”

---

## 6. Motion Character

翻牌动画的体验要求：

- 过渡应清晰、干净、可感知
- 节奏应轻盈，但不能快到像闪烁
- 切换感应保持一致，不因不同视觉而变成不同语言

若桌宠本体存在轻微呼吸感、摇摆感等次级动势，这些动势必须服从翻牌主动画，不能在翻牌过程中造成主体抖动、错位或出戏。

---

## 7. Consumer Boundary

桌宠卡片 UI 消费的应是“已经解析好的视觉结果”，而不是素材命名规则或业务态细节。

因此：

- UI 不应直接依赖具体文件名
- UI 不应自行维护一套视觉映射表
- UI 不应根据某个业务枚举分支去推断该显示哪张图

组件层只关心：

- 当前源视觉是什么
- 当前目标视觉是什么
- 哪一面应该可见
- 当前 hit-test 应与哪份视觉结果对齐

在当前实现中，这条边界具体体现为：

- `src/runtime/pet-runtime.ts` 只决定切到哪个 visual slot、是否应该翻牌
- `src/runtime/pet-runtime-renderer.ts` 负责把这些语义结果落到 `.pet-card` 的双面结构
- `src/asset-store/pet-visual-frame.ts` 负责把最终可见面映射到 resize overlay 的视觉框架

也就是说，卡片 UI 的消费边界不是“运行时直接改 DOM”，而是“运行时给出视觉语义，UI 层协作者负责落地到结构”。

Windows native renderer 是这个边界的另一个承载面，而不是另一个桌宠 UI 语义系统。WebView renderer 继续以 `.pet-card` 双面 DOM 结构作为规范实现；native renderer 没有 DOM front/back 面，但它消费同一份 runtime projection 与 image manager snapshot，并把 `idle-loop`、`once-then-idle`、`loop` 等动作预烘焙成 frame plan 后提交给 Windows layered surface。也就是说，native surface 可以用缓存帧替代 DOM 翻牌结构，但不能绕过 runtime visual slot、action group duration、hit-test source 或 fallback 语义。

如果 native renderer 某个动作暂时无法忠实表达 WebView 的翻牌、motion preset 或 once handoff，首版策略应是受控 fallback 到 WebView 或降级为已命名的 native 表现限制，而不是默默形成第三套视觉语言。任何被产品接受的平台视觉差异都需要记录清楚：差异在哪个动作 / preset 上、是否影响 hit-test、是否影响用户对当前状态的理解。

---

## 8. Non-Negotiable UI Rules

以下规则属于桌宠卡片 UI 的硬约束：

1. 所有视觉切换都必须通过统一翻牌机制完成
2. 翻牌必须承载视觉切换本身，而不是切换后的附加装饰
3. 双面结构必须保持通用，不与具体业务态绑定
4. 翻牌结束后必须停在稳定、自然的最终落面
5. hit-test 必须与当前最终可见视觉保持一致
6. 不允许为了某个视觉变体新增绕过通用结构的特例路径
7. native renderer 不能定义独立于 runtime / image manager 的视觉切换事实；它只能用平台渲染方式承载同一份桌宠本体语义

---
