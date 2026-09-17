# 小Z共同探索剧情第二版

> 状态：done（本机原型实现与必要验证完成）
> 最后更新：2026-09-17

用户范围见[小Z剧情体验](../../product/小Z剧情体验.md)，任务见 [ZP-2026-0038](../../tasks/done/ZP-2026-0038-companion-adventure-v2.md)。第一版架构保留于[单章原型](./companion-story-prototype.done.md)。

## 数据与职责

| 模块 | 职责 |
| --- | --- |
| `src/shell/pet-story-window.ts`、`src/bootstrap/story-view.ts` | 原生单例窗口、独立入口、AI 就绪状态、套组与关闭生命周期 |
| `src/story/pet-story-app.ts` | 独立文本工作区；Demo 不挂载舞台，情绪回调不消费也不广播 |
| `src/story/pet-story-hub.ts` | 新旧两篇目录与 controller 生命周期；第一版原存储不迁移 |
| `src/story/adventure/content.ts` | 开场、地点描述、分层事实目录、NPC 外观/语气与物品名称 |
| `src/story/adventure/knowledge.ts` | 根据已解锁的介绍事实投影姓名；识别历史对白中的提前泄露 |
| `src/story/adventure/world.ts` | 白名单行动解析、规则裁决、可见上下文投影、动作重放与世界重建 |
| `src/story/adventure/turn.ts` | 意图理解、独立 NPC 回应、小Z回应三阶段编排；取消与所有权隔离 |
| `src/story/adventure/store.ts` | 套组隔离存档、容量、并发写入检查和已保存世界重建 |
| `src/story/adventure/controller.ts` | 对话、旅途手记、存档、停止、重试与整轮保存 |
| `src/story/pet-story-responder.ts` | 按阶段选择 persona，保留 native credential boundary，禁止剧情进入工作工具 |

`AdventureWorld` 包含固定 storyId/version、位置、钱、物品、knownFactIds、visited、flags、actionHistory 、派生 phase、可选 pendingEvent 与结局。旧 v2 存档缺少派生字段时从动作历史补齐，历史生成对白不创建事件。模型只提出一个有类型的行动，不提供任意状态 patch。规则产生新的不可变世界；保存时从合法 actionHistory 重建派生状态，不采信存档中的额外钱、物品或结局字段。

## 一轮请求

1. 自由输入由 planner 使用当前公开上下文与有限近期经历，返回严格 JSON 行动。闲聊、征询意见与假设默认不行动；剧情按钮携带已声明的 typed action，跳过 planner 后进入相同裁决链。
2. 世界程序确认目标、位置、前置条件和资源，产生暂存结果；条件不满足时返回原世界和可解释的观察；这条拒绝同时作为小Z的确定回复，不再请求模型解释成成功。
3. 若与 NPC 互动，world 阶段只读取该 NPC 语气、允许公开的事实和裁定结果；未解锁的私下动机不进入生成请求。
4. companion 接收已揭露世界、近期经历、可编辑笔记与本轮可见结果，并流式回应。只有该阶段文本进入小Z聊天区；Demo 不消费情绪反馈。
5. 所有阶段完成后，controller 一次保存本轮输入、结果消息和状态。任何阶段取消或失败均不提交暂存结果。

每阶段使用独立 messageId，同一 runId 归属、套组检查与 AbortSignal。迟到、错会话、错套组事件丢弃。planner/world 文本不作为小Z流式回复显示。模型输出有长度上限，JSON 只允许单个对象或单个 fenced 对象；不从任意散文里提取可能的状态指令。格式不合法时最多再发起一次格式修复请求，两个计划均不合格则整轮失败，不产生状态。

## 知识与生成边界

产品原则见[剧情知识迷雾设计原则](../../product/剧情知识迷雾设计原则.md)。以下记录风铃镇当前实现，不代替新剧本的信息设计。

地点入口、眼前对象、已揭露事实与私有作者资料分离。到达只授予 `*-seen` 观察，不授予姓名、价目/帮工细则、材料内容或岸灯用途。首次成功当面交谈（包含帮工、借物与购买等交涉）授予 `*-introduced`，并在见闻中明确自我介绍；单纯 `talk/about` 只认识，不自动问用途。告示、物品检查、用途与心事分别由相应动作授予。

`knowledge.ts` 为场景、手记、建议、目标和上下文统一投影人物称呼；未介绍者只显示外观/场所称呼，`nearbyPeople` 的 `name` 为 null、`identityKnown` 为 false。观察窗户只确认视线，不冒充与值守者交谈或取得店主承诺。

`getAdventureContext` 不返回全部 FACTS/NPCS，不把未取得的秘密、未来结果或奖励值作为行动目录提供。NPC 只收到属于自己的已揭露事实，不继承玩家与其他人的私下交谈；上下文另含当前场景和物品去向，防止历史位置覆盖当前状态。NPC 请求只有语气和已授权事实，不携带完整隐藏背景。NPC 的回应可能携带角色自述，但只有程序授予的事实 ID 才进入权威状态。历史生成对白与用户猜测不是知识来源；含未解锁姓名的旧 assistant 消息不再送入后续请求，原存档记录仍保留。提示词要求坦承尚未认识或更正误述，不得补造“听镇上人说”的来源。

剧情请求沿用 Gateway/native transport，移除 native 请求 suiteId，保留 UI 事件套组归属，并设置 `disablePetActionTools: true`。包装器保留 `usesNativeCredentialBoundary`，不要求前端为 native 请求提供密钥。planner/world 抑制小Z persona；companion 保留套组人格。没有新增系统或文件工具；capabilities/default.json 只给现有窗口列表加入 pet-story，不增加 permission 项。

自然语言不可作为严格事实校验器。上下文隔离能限制小Z提前看到资料，但不能证明 NPC 生成永不泄露或角色永不幻觉；真实模型试玩要分别检查意图理解、见闻一致性与角色表达。

## 时间与窗口边界

`ask-boatman` / `wait` 构成去询问船工、等待阿澈返回的一次性事件。`finish-night` 是回到已落实住处并休息的完整动作。保留旧 `rest` 的位置与住宿前置条件，保证旧动作重放语义不变。phase 来自已确认 flags/ending，pendingEvent 来自离场与返回 flags，没有时钟、回合计时或第二天。模型只能描述已裁决的离场、返回和结局，不能通过角色语言创造待办。

`pet-story` 以 `?view=story` 启动，右键桌面/聊天态及聊天快捷入口均聚焦同一窗口。日常聊天不再挂载 story controller。故事不申请独占 Presence，不隐藏其他窗口；只提供窗体关闭入口，关闭时销毁本窗 controller；不再提供页面内退出或舞台折叠控件。请求继续使用 UUID 与原生按窗口 owner 隔离的 registry；单窗取消/销毁不取消其他窗口请求。`pet-story-app` 不挂载 stage/runtime bridge，反馈回调为空，bootstrap 不读取舞台素材。

场景和 NPC 消息与用户/小Z聊天分别滚动，手记保存事件来源；窄窗口使用阅读区切换。存档结构保持原有消息类型，UI 分区不改写历史。

## 存储与恢复

知识规则新增 `knowledgeVersion: 1`。缺少标记的旧 v2 存档仍由动作历史重建，旧渡口 `talk/about`（当时实际揭露灯用途）迁为 `talk/welcome`，保留后续解法进度；仅到达地点不再推导认识人物。未知知识版本拒绝读取，不能静默覆盖。

第二篇存储键为 `z-pet.story.v2.<encodeURIComponent(suiteId)>`，保留第一篇 `v1` 原键。每套组 20 份，每份最多 320 条消息，存储总长度上限 400 万字符；世界动作历史另有限额。消息、日期、ID、suiteId、首条开场身份与版本校验（保留当时的开场文字，不因文案更新拒绝旧旅途）后才接受；未知格式保留原文且禁止覆盖。

写前比较最近读到的原文，防止静默覆盖另一窗口。失败的保存保持内存结果、锁住新行动，重试只写同一结果，不重跑模型；未保存时阻止原生关闭，并延后因套组切换而卸载。并发冲突单独提示，明确确认放弃本窗口未保存变化后才重新读取，不能用重试盲目覆盖。日常 ConversationStore、套组 manifest 与导出内容均不包含剧情状态。

补充笔记允许删除和编辑，但传给模型时标注为非权威用户数据。进度中的铜币、物品、地点和剧情结局始终来自重放结果。

知识迷雾修复与验证见 [ZP-2026-0041](../../tasks/done/ZP-2026-0041-adventure-knowledge-fog.md)。
