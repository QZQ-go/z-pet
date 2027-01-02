# Pet Action Group Contract

> 状态：done
> 维护人：qzq
> 最后更新：2027-01-02（摸头短片、媒体库引用、素材绑定与试演）
> 更新触发：统一 V2 写入边界，保护素材身份与空池语义，旧字段作为兼容投影；登记共享预览 session 的受控例外、presence lease 与动作模板库图库临时选图边界；动作模板播放语义、默认候选或退休 ID 兼容边界变化

## 职责

这份文档用于定义 `z-pet` 中**动作组（action group）**的长期事实来源。

这里的“动作组”不是某个控制台卡片，也不是某次运行时快照，而是桌宠系统里一个**可被选择、可被调度、可被执行的具体表演单元**。

它回答的是下面这些问题：

- 这组表演属于哪一类行为语义
- 它在什么条件下可以被触发
- 触发后应该使用哪套图片语义
- 触发后应该播放哪种动作 / 动画表现
- 这次表演应持续多久，或在什么条件下结束
- 结束后应回到哪一类稳定语义

它同时回答另一个当前必须说清楚的问题：

- 动作编辑当前到底是在编辑动作组 contract 的哪一层投影，而不是把整个 contract 都直接暴露给用户

## 为什么现在需要这份 contract

当前仓库里，“动作组”这个词已经同时出现在：

- `scheduler` 的触发与持续时间逻辑里
- `orchestrator` 的行为组织与回退逻辑里
- `image manager` 的图片语义解析链路里
- `runtime` 的当前行为执行链路里
- `action editor / console` 的卡片、摘要和可选项 UI 里

但这些地方消费的往往不是同一层事实：

- 有的是“什么时候允许触发”
- 有的是“应该演什么”
- 有的是“应该用什么图”
- 有的是“当前 UI 能否切换到另一个候选动作”

如果没有独立 contract，控制台很容易把“运行时正在表达什么”和“当前有哪些可编辑候选项”混成同一个概念，最终导致动作组卡片字段零散、语义漂移，甚至让 UI 文案反过来定义底层模型。

## 定义

动作组是某一行为上下文下的一次**具体表演定义**。

它不是：

- 纯 UI 分组
- 当前画面截图
- 某个定时器任务本身
- 某个图片文件路径
- 某个下拉框可选项数组

动作组应被理解为一份可长期存在、可被多个层消费的领域合同：

- `scheduler` 读取它关联的触发 / 持续约束
- `orchestrator` 读取它所属的行为语义、目标表演与回退信息
- `image manager` 读取它引用的图片语义
- `runtime` 执行它对应的表演
- `control surface` / `action editor` 只投影它的字段，不重新发明它的定义

## 最小字段

一个动作组至少应能稳定表达以下字段。

这里的“表达”很重要：

- 有些字段由动作组**直接持有稳定标识**
- 有些字段由动作组**持有语义引用或描述符**
- 真正的裁决、解析与执行，仍分别归 `scheduler`、`orchestrator`、`image manager` 和 `runtime`

因此下面的最小字段不应被理解成“动作组自己拥有全部执行权”，而应被理解成“动作组至少要能把这些事实稳定挂出来”。

### 1. Stable Identity

- `id`：动作组稳定标识
- `behaviorState`：所属行为态或行为家族标签，例如 `idle`、`free-activity`、`user-feedback`

其中：

- `id` 是动作组自身的稳定主键
- `behaviorState` 是它所属的父语义上下文，不等价于动作组唯一身份

这保证同一组表演在运行时、动作编辑和未来 authoring 流程里能被稳定引用，而不是依赖某次渲染时的临时文案。

### 2. Trigger Contract

- `triggerConditions`：动作组允许触发的条件描述或条件引用

这里表达的是“什么情况下可以进入这组表演”，例如：

- 仅能由 idle wait 结束后触发
- 仅能由用户反馈触发
- 当前被菜单、缩放编辑或其他阻塞态覆盖时不可触发

注意：动作组更适合持有**触发条件描述符或引用**，而不是自己做资格裁决。真正的裁决权仍归 `scheduler`。

### 3. Visual Contract

- `visualSlot` 或其他等价的图片语义引用

它表达的是“这组表演需要哪类图片语义”，而不是直接写死具体图片文件路径。具体素材 key、素材条目和最终解析快照由 `image manager` 承接。

随着动作组素材池路线推进，Visual Contract 需要明确分成两层：

- `动作组选择`：scheduler / orchestrator / trigger binding 决定是否进入某个动作组。
- `素材选择`：进入动作组后，runtime-facing projection / image manager 边界从该动作组当前启用的素材集合中选择一张表现素材；当前运行时对每个动作组使用内存态 shuffle bag，一轮内尽量用完所有启用素材后再重复，并避免跨轮首尾连续同一张。

这两层不能互相污染。空闲自由活动、点击反馈或 AI 表情入口仍然先选择动作组；动作组被选中以后，才在这个动作组的素材池内选择雪糕、喝水、饼干或其他具体图片表现。素材池的存在不应让 scheduler 直接调度单张图片，也不应让某张图片反向变成独立行为触发条件。

`PetSuite.actionGroupsV2` / `PetPreferences.actionGroupsV2` 是 suite-scoped canonical action group 容器，显式带 `version: 2`；`actionRoutes` 是同一边界上的 canonical trigger / selection / completion 事实。它把动作组 identity、source、lifecycle、trigger、motion、duration、return target、visual slot ref 与 material pool 放在同一份 action group contract 中，routes 则承接多目标、pool 和完成回落。一个动作组的单张素材和多张素材统一使用同一个 material pool；增加素材不会增加 scheduler 候选或改变动作组被选中的概率。

动作组的可选 `lines` 与 `descriptions` 也是 canonical 作者数据。`lines` 支持触摸单句、自由活动静图单句和片中台词。`descriptions` 支持按素材的静图描述和短片阶段描述。`updatePetActionGroupText` 校验提交的完整列表，拒绝无效修改。本机读取逐条隔离损坏内容，遇到损坏的短片序列按整段隔离。片中条目须引用本组素材当前绑定的短片，时点须位于实际片长内，停用素材或短片时保留作者编排。文字和计数限制见[开放桌宠包格式](../../product/开放桌宠包格式.md#v4-动作短片)。

`appearanceRefs` / `appearanceSources` / 用户动作组 `assetRef` / `actionGroupMaterialPools` / flat `triggerBindings` 保留为编辑与消费投影；v1 / v2 旧包只经独立离线转换入口读取，普通 importer 不转换旧自由活动槽位。旧 UI 编辑通过 `src/suite/pet-action-group-updates.ts` 转成 V2 + routes 更新，再派生消费字段；读取和无关设置保存不再用整份旧字段覆盖已有 V2。直接 V2 / routes 更新优先于冲突的旧投影，已有素材 ID、描述、权重和标签随局部编辑保留。权重目前只保存元数据，运行时素材选择仍使用原有 shuffle bag。

**素材身份。** 同一套组内由组 ID 与组内素材 ID 联合定位候选。两份候选可以共用立绘。V2 的 `materials[].id` 与 `coverMaterialId` 由[编辑投影](../../../src/suite/pet-action-group-v2.ts)携带到 `materialRefs[].materialId` 和 `coverMaterialId`，再传入运行时。旧输入没有 ID 时只允许用有唯一对应关系的资源恢复身份。重排、封面、禁用和移除不按图片批量匹配。自由活动中的显式素材池在复制或导入后继续按本组选择。

可选的 `clipRef` 按组与素材编辑。自由活动组的 `free-activity` 槽可绑定静息衔接或翻牌演出。用户反馈组的 `feedback-head-pat` 槽只可绑定静息衔接，沿用触摸单句和素材描述。片中台词及阶段描述仅用于自由活动。素材的 `enabled` 控制参与选材，`clipRef.enabled` 控制片段表现。禁用片段保留代表图，传入 `null` 解除绑定。套组的 `clips` 提供片段声明与分页引用。[绑定编辑入口](../../../src/suite/pet-action-group-updates.ts)

媒体库聚合有效动作素材的 `clipRef` 与套组 `clips`，供用户查看各项绑定及其启用状态。蓝图选择短片时优先展示当前套组的兼容短片，也保留其他已安装套组的候选。应用草稿仍经原有绑定 API 写入对应组和素材，跨套组引用和解除绑定沿用既有规则。[媒体库投影](../state/pet-suite-gallery-space.done.md#短片投影)

自动与即时请求共用抽组顺序，运行时按套组和动作组维护素材轮换。已选素材在自动自由活动、点击绑定的摸头槽或指定试演中可以成为 `clip-candidate`，解析时按套组、组、素材、片段与资源版本核对归属。指定素材无法使用时，试演返回原因，随机进度留给原有调度。说话租约保留旧的失效回退。[运行时选材](../../../src/runtime/pet-runtime-material-selector.ts) · [自由活动短片](./pet-runtime.done.md#自由活动短片)

内置小 Z 与用户套组共用动作组投影。只有本机 ID 为 `default-suite` 的内置小 Z 可以隐式使用官方默认素材池和匹配静息立绘的旁白姿势。同名导入、系统素材引用或包内来源标记都不能取得这项回退能力。[应用内置默认桌宠边界](../state/builtin-default-pet.done.md)

对于 `feedback-thinking` 和 `expression-*` 等可选槽位，用户套组按自己的显式素材池、`appearanceRefs` 与 `appearanceSources` 解析。缺少可用素材时，动作编辑显示“未配置素材”，运行时跳过该组。兼容逻辑补齐动作组定义时也遵守此规则。[外观投影](../../../src/state/pet-appearance-preferences.ts) · [运行时投影](../../../src/pet-app/runtime-projection.ts)

动作组存在也不等于动作组处于 runtime 激活态。长期边界是：

- `idle` / fallback anchor 始终保持激活，用作静息回退目标；
- 非 `idle` 动作组只有在当前 active suite 的 runtime-facing visual 能解析到非空素材时，才进入 `actionGroups`、`availableActionGroupModes`、trigger binding 和 scheduler pool；
- 如果某个动作组被 suite-scoped optional source 标记为空素材，runtime projection 应把它视为非激活；
- 显式素材池没有启用且可解析的素材时，非 fallback 动作组不激活，不能回退到旧 appearance 图片；仅有 URL、尚无 asset ref 的旧单图继续兼容解析；
- 指向非激活动作组的触发绑定应解析为 `null`，调用该动作组应无响应并保持当前态或回到静息，而不是进入空素材行为态；
- 这条规则适用于聊天 thinking presence、AI 表情 / 动作、点击反馈和自动自由活动，不应只在某一个入口做特判。

### 4. Motion Contract

- `motion` / `animationKey`：该动作组对应的动作表现语义或引用

这里表达的是“这组表演怎么动”，例如静息呼吸、踮脚、害羞反馈等。它应被理解为动作表现的**语义 key / 描述符 / 引用**，而不是 DOM 动画实现本身。它是编排层和运行时都需要消费的核心语义，不应只存在于控制台 UI 的展示文案里。

模板决定运动轨迹和 once / loop 类型，动作组的 slot、触发或停留不能隐式改变模板轨迹。左右循环摇摆与单次探头分别使用 `happy-sway` 和 `expression-singing-pop`，持续回应使用独立的 `notice-loop`，单次回应使用共享的 `expression-pop`（弹起回落）。大哭和疑惑默认使用循环的 `smug-tilt`，困倦默认使用循环的 `sleepy-float`；已退役的 `expression-crying-pop`、`double-take` / `notice-pop` 只保留为不可用的显式引用，不 alias、不自动替换，也不删除动作组及其素材、触发、停留和回落配置。详见 [motion semantics](./pet-action-motion-semantics.done.md)。

### 5. Duration Contract

- `duration`、`loopMode` 或 `endCondition`

它表达的是这组表演是：

- 固定持续一段时间后结束
- 循环直到被打断
- 满足某个结束条件后结束

注意：动作组更适合提供持续时间 / 结束条件的**合同字段或引用**，但具体“何时开始计时、何时取消、何时重建”仍由 `scheduler` 负责。

素材走静图表现时使用动作组的模板和停留时长。短片从首帧实际可见后按有效帧数单次播放，由播放器报告结束，回落目标沿用动作组和路由。媒体库详情直接查看片内帧，播放、暂停、重播、定位与逐帧仅改变查看状态。

### 6. Return Contract

- `returnTarget` 或等价的回退语义引用

它表达的是这次表演结束后应回到哪类稳定语义。它更适合被理解为动作组中声明的**回退目标引用**；真正如何组织回退计划，仍归 `orchestrator`。当前最小模型下，临时态动作组结束后应统一回到主线状态，而不是回到另一个临时态。

## 字段归属矩阵

为了避免把“动作组字段存在”误读成“动作组拥有该能力的执行权”，这里把最小字段再拆成 ownership matrix：

| 字段 | 动作组中如何存在 | 谁负责裁决/解析/执行 |
| --- | --- | --- |
| `id` | 直接持有稳定主键 | 动作组 contract 自身 |
| `behaviorState` | 直接持有父语义标签 | `orchestrator` / `runtime` 消费 |
| `triggerConditions` | 条件描述符或引用 | `scheduler` 裁决 |
| `visualSlot` | 图片语义引用 | `image manager` / runtime-facing projection 解析 |
| `materialPool` / enabled material refs | `actionGroupsV2.groups[].visual.materialPool` 中的 canonical visual data；旧单素材字段和 v1 `actionGroupMaterialPools` 只作为兼容输入 | `image manager` / runtime-facing projection 在动作组触发后选择具体素材 |
| `motion` / `animationKey` | 动作表现语义 key / 引用 | `orchestrator` 组织，`runtime` 执行 |
| `duration` / `loopMode` / `endCondition` | 持续 / 结束合同字段或引用 | `scheduler` 调度 |
| `returnTarget` | 回退目标引用 | `orchestrator` 组织回退计划 |

这张表的核心含义是：动作组需要把事实挂出来，但不等于动作组自己拥有调度器、图片解析器或运行时执行器的职责。

## 字段归属边界

动作组 contract 必须与周边层保持明确边界：

### Scheduler

`scheduler` 负责：

- 何时开始等待
- 何时允许进入某个动作组
- 某次表演持续多久
- 哪些上下文会导致取消、重排或打断

`scheduler` 不负责：

- 直接决定图片资源
- 定义动作组里的动作 / 图片字段长什么样
- 让 UI 文案成为触发条件的事实来源

### Orchestrator

`orchestrator` 负责：

- 把允许触发的请求组织成具体表演
- 选择落入哪个动作组
- 给出进入、过渡与回退方案

`orchestrator` 不负责：

- 维护定时器生命周期
- 自己解析图片路径
- 让临时态互相形成回退链

### Image Manager

`image manager` 负责：

- 接住动作组引用的图片语义
- 解析成素材 key、素材条目和最终快照
- 在素材池路线落地后，承接动作组内素材集合到单次运行时表现素材的解析边界

`image manager` 不负责：

- 决定什么时候进入某个动作组
- 决定动作组持续多久
- 把图片资源反向当成行为触发条件
- 让素材池里的某张图片绕过动作组选择，直接进入 scheduler 或 trigger binding

### Runtime

`runtime` 负责：

- 消费已经整理好的动作组事实
- 执行当前表演
- 在状态切换时驱动可见表现变化

`runtime` 不应成为：

- 动作组字段定义的来源
- 控制台表单结构的事实来源
- 偏好设置 JSON 的解释器

### Control Surface / Action Editor

控制台和其他控制表面负责：

- 展示动作组相关信息
- 让用户查看、选择或编辑动作组面向用户的字段
- 把用户操作翻译成对上游 contract 的更新

控制台先读取 `projectPetSuitePolicy` 的 `canEdit`。内置小 Z 可以在蓝图中查看和试演动作，偏好操作层按本机 ID 拒绝写入，返回 `suite-protected`。从官网导入的小 Z 使用独立的可编辑套组。

可编辑套组的动作编辑分为 Basic 和 Advanced 两层。

- Basic projection：动作组素材池，包括添加素材、启用 / 禁用、移出素材、设置封面和恢复默认素材池。自由活动和摸头槽的素材还可单独试演代表图、绑定成品短片及更新启用状态。
- Advanced projection：动作时长、动作模板和触发方式，对应持续时间、动作表现语义和触发绑定上的可编辑部分。

动作编辑如果允许用户新增动作组，也只应发生在产品已经开放扩展的桌宠情境里。它表达的是“在既有行为主线下插入新的表演单元”，而不是让动作编辑拥有重新定义整体行为结构的权力。

它们不负责：

- 重新定义什么叫动作组
- 把整个动作组 contract 的字段集合都当成当前可编辑表单
- 决定哪些桌宠情境允许新增动作组
- 重新组织桌宠整体行为主线
- 用“当前有没有可选动作”代替动作组本体
- 把 runtime 摘要和动作组候选列表混成同一字段

## 动作编辑动作卡片应如何消费这份 contract

动作编辑动作卡片应被视为动作组 contract 的**投影视图**，而不是新的定义层。

更具体地说，动作编辑当前消费动作组 contract 时，应明确区分三层：

1. **canonical contract**：动作组本体长期需要挂出的事实
2. **current editable projection**：动作编辑当前稳定开放给用户编辑的子集
3. **derived summary**：基于 runtime、scheduler 或 action editor model 计算出的摘要和候选信息

其中第 2 层应继续拆成 Basic 和 Advanced：Basic 只覆盖动作组素材池这类普通用户默认任务，Advanced 覆盖时长、动作模板和触发绑定等行为参数。

这意味着动作编辑并不是在“编辑整个动作组”，而是在编辑动作组 contract 中**当前明确开放的一部分投影**。这层投影可以扩展，但不应默认等于 contract 全量字段。

因此一张动作组卡片上的每个字段都应能追溯到下面两类来源之一：

1. **canonical action-group field**  
   例如：触发条件、图片语义、动作 / 动画、持续时间、回退目标。

2. **derived summary**  
   例如：基于 runtime 的“当前是否正在播放这组动作”、基于 scheduler 的“当前是否可触发”、基于 action editor model 的“当前有哪些可切换候选项”。

严格说，动作编辑当前还会在 canonical field 和 derived summary 之间，再插入一层“editable projection”。素材池路线落地后，这层 editable projection 还必须区分“动作组当前拥有的素材集合”和“下一次运行时实际选中的某张素材”。这几类字段必须分开展示，不能混成一句“当前动作”。

更具体地说：

- “动作组定义”回答的是**这组表演是什么**
- “当前运行时状态”回答的是**桌宠现在正在演什么**
- “可选候选项 / 可切换项”回答的是**当前 UI 允许用户切到什么**

如果一个卡片同时展示这三类信息，就必须在字段命名和层次上明确区分，而不能让其中一类字段冒充另外两类。

### 动作编辑 preview 的事实来源约束

动作组卡片里的 preview 也属于动作编辑消费 contract 的一部分，因此它不能被当成一个游离于 contract / editable projection / runtime 之外的自由演示层。

默认情况下，动作编辑 preview 应满足下面这条约束：

- preview 使用的动作模板、图片语义、播放模式与其他可见参数，应来自与该卡片相同的一组 canonical fact / editable projection / runtime-consumable fact
- preview 可以是对 runtime 的可视化投影，但不应在 action editor / console 内部再私自推导一套平行动作语义
- preview 文案、候选项摘要和 runtime 摘要即使同时存在，也必须明确标注各自回答的问题，而不是互相冒充

换句话说，动作编辑 preview 默认回答的应是：

> 按这组动作当前已保存、已生效或下一次进入时会消费的参数，桌宠会怎样表现。

它不应回答：

- “为了让卡片更灵动，我临时补一套循环播放演示”
- “为了减少空态，我把别的动作语义借来先演一下，但不告诉用户”
- “为了省事，我直接沿用另一层 summary 文案，把它当成 preview 事实”

若产品确实需要某种 authoring helper preview，那么这类偏差必须被视为**受控 UX 例外**，并同时满足：

- 它不会改写动作组 contract、持久化绑定或 runtime contract 的事实来源
- 它在命名上能与 runtime-faithful preview 区分
- 它在长期架构文档中被显式承认，而不是隐式散落在 UI 适配层

当前已批准的例外是 `action editor action-card perceptibility preview`：当目标组的实际播放类型是 `once` 时，动作编辑动作组 preview 可以在 UI 层模拟一次性 applied action 的生命周期：先输出 `data-pet-playback-mode="once"`，按模板的实际节奏策略播放，动作完成后清掉 preview DOM 上的 applied action / playback / effect / motion cycle 数据并回到基础待机态，再经过约 4s 总周期中的 idle hold 后重新挂回同一 once 动作；长动作完成后至少停留 500ms。这个节奏不能把动作整体放慢，也不能用 CSS infinite loop 代替；动作卡片的播放类型字段、editable projection、持久化选择与 runtime-consumable fact 仍必须保留实际播放语义。

第二个受控例外是共享隔离预览 session（`src/runtime/action-preview-session.ts`，2026-10-03 记录，2026-10-18 补充组内素材预览）：playground 工作流预览、蓝图试演与 `动作模板` 展览页共用的 `ActionPreviewSession` 在隔离 runtime 中执行真实 `play-action-group` / `stop-action-group` 命令，消费宿主 projection 的副本，不改写 contract、持久化绑定或宿主 projection。受控边界如下：

- `resolveActionGroup` 接缝可以在内存中替换动作组（例如当前套组无素材时替换为模板 catalog base asset 的“示例素材”、或覆盖 summary 中的模板事实）；替换只 dispatch 给隔离 runtime，并在 stop、失败、重播与销毁时恢复投影，不写入宿主 projection、preferences 或套组。展览页为无套组动作组的槽位生成的稳定合成组（`action-template-preview:<slot>`，见 `src/console/action-templates-page.ts`）同样只存在于隔离投影副本。
- 动作模板页的“模板库”与“当前桌宠动作”共享隔离 session，但素材来源必须分区处理：模板库未选图时使用各模板对应的默认桌宠 bundled 示例，主动选图后从当前套组图库候选取一张页面级临时图片，跨模板及视觉槽位复用。覆盖只属于页面 controller 与内存中的 preview request / resolver；当前桌宠动作始终读取 active suite 的动作组真实素材。临时选择在状态组筛选和分区切换中保留，恢复默认时整页清空，销毁、离开页面、刷新和切换套组时清理，不写入 suite gallery、action group、appearance refs、preferences 或宿主 projection。
- 模板库切换临时素材时，隔离预览的播放素材与静息回落 appearance 必须一并切换，确保 stop 及 once 自然完成后仍显示所选图片。切到当前桌宠动作时恢复其真实 appearance，上述替换不改变主桌宠运行时的素材选择或调度。
- 当前桌宠的模板聚合存在于 `action-templates-view-model.ts` 的 template → usage → material 读模型。usage 保留原 actionGroupId、slot、状态组和播放上下文；没有可解析地址的 usage 被过滤。当前桌宠页面只暴露 usage 选择器，resolver 自动采用当前组默认可预览素材并在隔离投影内构造请求；宿主原始 enabled、cover 与 pool 均不变，当前桌宠请求不能借用模板库示例图。预览身份仍包含 source、templateId、actionGroupId、materialId，同 URL 的不同条目也不会误复用。material ID 优先采用已有组内条目 ID，兼容缺失 ID 时仅生成页面会话键，不引入持久化字段。
- session 在停止、自然回落 idle、重播、页面隐藏、失败与销毁时恢复原 actionGroups；resolver / playable gate 抛错同样转入可恢复错误态并清除临时覆盖。页面选择不调用 suite、gallery、preferences 保存路径，也不改变主 runtime 的 shuffle bag 或 scheduler。
- 图库选择复用 `src/console/action-editor-picker.ts` 的候选、搜索与缩略图投影。预览用途只要求非空图片地址，不要求可持久化的 `SuiteAssetRef`；动作组素材保存用途保留稳定引用要求。二级窗口复用控制台共享 UI，不新增原生窗口或 Tauri 权限，图片上传通过媒体库的图片管理入口完成。
- 模板库中的 idle 模板可以为可理解的页面试演生成稳定的非持久合成动作组（例如使用 `action-template-preview:<slot>` 的同槽位承载），但该合成组只属于模板库隔离 projection；当前桌宠动作分区仍使用真实 idle 动作组上下文，若没有可执行 applied action，入口必须明确不可试演。
- loop 预览不再伪造动作组停留时长，改走 runtime presence lease：`play-action-group` 携带 session 生成的 `presenceLeaseId` 与 `previewPlaybackMode: "loop"`，session 按 `PET_PRESENCE_HEARTBEAT_INTERVAL_MS`（15s）心跳 `renew-action-group-presence`，显式 `stop()` 用 `stop-action-group` 释放；心跳停止时由 runtime 自身 lease timeout（`PET_PRESENCE_LEASE_TIMEOUT_MS`，120s）回到静息。动作组 contract 中的 `duration` / hold 字段保持原值。
- 该租约通道默认服务长期观察循环本体（`动作模板` 展览页、新增动作预览）。2026-10-04 起蓝图试演改用有界变体：请求声明 `loopHold: "group-duration"`，不生成 `presenceLeaseId`，于是 runtime 按临时态规则在动作组 `editable.durationMs` 到期时回落线路，而不是维持到显式停止。两种模式都保留动作组 `duration`，不把 loop keyframe 改播成 once。
- 自由活动和摸头槽的素材试演按 `actionGroupId`、`materialId` 和可选 `clipId` 固定目标，显式选择静图或短片。编辑器可在隔离草稿中临时打开停用的素材及绑定，用同一解析、渲染和完成事件检查短片。试演期间桌面的开关与调度保持独立，保存才提交草稿。

回归护栏：`src/runtime/action-preview-session.test.ts` 断言 loop 跨多个 lease 窗口仍在播放且投影中的动作组 hold 未被改写、有界 loop 在动作组 hold 到期时回落、resolver 替换只在隔离 runtime 生效、宿主投影保持空素材事实；`src/console/action-templates-page.test.ts` 断言合成组与新增 slot 不泄漏进宿主 projection。

2026-10-04 一致性修复补充：共享 session 默认使用 resolver 之后的目标组
`previewRuntimePlaybackType`，各正式入口继承宿主 performance profile。
模板查看器保留显式目标动作组身份，跨槽位模板不切回 base slot 的另一组；
隔离 override 仅替换同 ID 动作组。idle fallback 没有可执行 applied action，
试演入口明确标示不支持，不报告空执行成功。回归将同模板、同目标素材的正常
runtime 与 preview 实际 dataset 和完成状态直接对照。

正常 runtime 的显式 `play-action-group`、绑定触发与自由活动 scheduler 都消费
本次目标组的 `runtimeSelectedAppliedActionId`，同槽位其他实例的模板不能
覆盖目标组。旧 `update-selected-applied-actions` 槽位命令仍更新全局偏好；
槽位仅有一个实例时以临时 override 保留旧调用语义，多个实例则由各组的
选择主导。刷新动作组目录清除该 override，持久化事实仍由动作组定义负责。

显式素材池只以启用且已解析的素材判断可播放性；旧 `resolvedVisual` 仅在
`usesLegacySingleMaterial` 时兜底。显式空池、全部禁用或资源未解析时不借用
旧 `imageSrc`。查看器可以改用明确标示的 catalog 示例，共享 session 判断
resolver 替换之后的实际素材是否可用。

## 受控新增动作组的边界

当前产品方向已经明确：用户可以在部分桌宠情境下新增动作组，但这不等于动作组 contract 的 ownership 发生转移。

这里需要明确三件事：

1. 哪些桌宠情境允许扩展，仍由产品 / 系统预先定义。
2. 动作编辑负责承接“创建一个新的动作组实例”这类 authoring 操作。
3. 新增动作组仍然挂在既有行为主线下消费，而不是生成一套自由编排的行为图。

因此，“允许新增动作组”应被理解为**受控扩展 contract 实例**，而不是“动作编辑拥有定义行为结构的权力”。

## 当前落地模型

当前 `src/suite/pet-action-editor-model.ts` 已经把动作组 contract 拆成几层清晰投影：

- `definition`：canonical contract 的动作组定义层，包含 `id`、`behaviorState`、`visualSlot`、展示名、状态组信息、fallback role 等长期事实。
- `editable`：当前 action editor 稳定开放的编辑投影，包含 `durationMs`、`selectedAppliedActionId`、可选 `imageSrc` 与是否自定义素材；素材池完整落地前，`imageSrc` 仍代表 legacy 单素材投影。
- `resolvedVisual`：用户创建或替换素材后，供 runtime / preview 直接消费的解析后视觉结果。
- `summary`：基于 runtime action template catalog、默认模板、兼容性与 live playback resolver 推导出的摘要层；它回答“当前模板/可选模板/preview 会怎样表现”，不是新的 contract 字段来源。
- `authoringPolicy` 仅表达动作组级能力，须与套组的 `canEdit` 一起使用。可编辑套组内的 `idle` 保留回退，允许调整素材和时长。非 `idle` 动作组还可更换模板、绑定触发器。删除范围限于用户创建的动作组与允许移除的预设组。

当前状态组由 `PetActionEditorStateGroupId` 表达：

- `idle`：静息 fallback anchor，系统保护，不允许删除。
- `free-activity`：空闲后由 scheduler 触发的自由活动 state group；`rest-phone`、`rest-tiptoe`、`rest-popsicle`、`rest-looking` 是仍可识别的稳定 legacy opaque action-group ID，不是 visual slot。
- `user-feedback`：点击或菜单触发的反馈动作组，例如 `feedback-head-pat`、`feedback-shy`、`feedback-phone-call`。
- `expression`：LLM / AI intent 受控触发的表情动作组，例如 `expression-*`。
- `working`：外部工作信号或控制面切换的工作展示动作组。

当前新增动作组仍受控：`createdActionGroups` 不能挂到 `idle`，并且必须匹配已有 state group 与 visual slot 模板。也就是说，用户可以新增某类已开放情境下的动作组实例，但不能通过 action editor 创建新的行为状态图。

素材池路线落地后，当前落地模型应继续保持这条边界：新增或编辑素材池是在某个动作组实例内部增加表现候选，而不是新增新的 scheduler 候选、trigger token 或行为状态图。

runtime 消费的不是原始 UI 卡片，而是 `src/pet-app/runtime-projection.ts` 生成的投影：

- `actionGroups`：所有当前可用动作组，供 `play-action-group` 与 trigger binding 解析。
- `freeActivityActionGroups`：状态组为 `free-activity` 的动作组池，供 scheduler 选择具体 action-group ID。
- `availableActionGroupModes`：保留的 runtime projection 字段名，值是可执行的 canonical runtime states（自由活动值为 `free-activity`），不是 visual slot 或 action-group ID 列表；当当前状态不再可用时 runtime 会回到 `idle`。
- `selectedAppliedActionIds`：按 slot 投影给 orchestrator，用于选择 runtime applied action。
- `triggerBindings`：把 `pet-click.*`、`context-menu.feedback`、`scheduler.free-activity`、`ai.action.*` 与 `ai.expression.*` 映射到具体动作组或禁用态。

因此，当前文档不再需要把这些点标成“已知漂移”。维护时应继续保持这几层分离：definition 是事实源，editable 是开放编辑面，summary 是派生说明，projection 是 runtime 输入。

## 与现有文档的关系

- `pet-scheduler-design.done.md` 定义“什么时候可以触发、持续多久、谁能打断谁”
- `pet-orchestrator-design.done.md` 定义“允许后到底怎么演，以及如何回退”
- `pet-image-manager-design.done.md` 定义“表演语义如何解析成图片结果”
- `pet-runtime.done.md` 定义“运行时如何消费这些事实并执行”
- `pet-action-motion-semantics.done.md` 定义“action expression、motion preset、base slot label、runtime label 分别叫什么，以及哪些名字不是 canonical facts”
- 本文定义“动作组本身最少要包含什么事实，以及这些事实分别属于谁”

## 模板引用边界（ZP-2026-0101）

动作组的 `behavior.motion.selectedAppliedActionId` 是模板引用，不是模板定义的
内嵌副本。模板在 `uniform` 节奏下的 `motionCycleMs` 表示各动效层的统一
周期，在 `preset` 节奏下保留完成预算，视觉节奏仍由各 preset 决定（working
once 完成取最长层）。省略策略的旧用户定义仍使用 uniform；内置及其原样
副本显式使用 preset。动作组自己的 `behavior.duration` 表示这组表演在调度
中停留多久，与模板节奏不能互相覆盖。

模板定义由 `PetActionTemplateDefinitionV1` 和统一 registry 提供；内置模板的唯一
手写来源是 `src/runtime/pet-action-template-builtin.ts`，旧 review catalog 只保留
兼容诊断投影。蓝图、模板展览页、隔离 preview 与 runtime 都消费同一份 registry
投影。动作组可以引用
套组内用户/导入模板，但模板删除必须先按 registry deletion policy 拒绝仍被
引用的删除，或显式清空引用；任何缺失引用都保留为不可用状态并给出结构化诊断。

因此本文不是替代上述文档，而是把它们在“动作组”这个交叉点上的 contract 收口成单独事实来源。

## 维护检查点

更新本文档时，至少应核对以下事实是否仍然成立：

- 动作组是否仍然由触发条件、图片语义、动作表现、持续时间 / 结束条件构成
- `scheduler` 是否仍负责资格裁决与持续时间调度，而不是 UI 或 runtime 自行决定
- `orchestrator` 是否仍负责选择动作组与回退语义
- `image manager` 是否仍通过语义引用而不是原始路径承接图片资源
- `action editor / console` 是否仍只投影 contract，而没有重新定义动作组
- `action editor / console` 是否仍把 Basic 素材池管理和 Advanced 行为参数分开，而不是把所有字段压进同一张卡片
- 动作组选择和素材选择是否仍是两层选择；素材池里的单张图片是否没有绕过动作组 contract
- 动作组 preview 是否仍从同一份 contract / projection / runtime-consumable fact 推导，而没有额外私造平行动作语义
- 新增动作组是否仍只允许发生在产品已经开放扩展的桌宠情境里
- 本文是否仍停留在 contract / ownership 边界，而没有滑向 schema、持久化或 runtime 写入路径设计

## Summary

动作组的长期定义应该是：**一个带有触发、图片、动作、持续与回退约束的具体表演单元**。

它既不是 UI 卡片，也不是当前运行时快照，更不是下拉框是否有候选项的别名。素材池路线进一步要求：动作组是被调度和触发的行为单元，素材池是这个单元内部的表现集合。只有先把这层 contract 收口，后续代码里的 scheduler、orchestrator、image manager、runtime 和 action editor UI 才有机会围绕同一份事实继续收敛。
