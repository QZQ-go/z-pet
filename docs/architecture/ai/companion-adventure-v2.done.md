# 小Z共同探索剧情第二版

> 状态：done（本机原型实现与必要验证完成）
> 最后更新：2026-12-31
> 异闻簿入口已冻结，以下记录封存代码的行为。[ADR 0007](../../KB/decisions/0007-freeze-story-product-line.md)

用户范围见[小Z剧情体验](../../product/小Z剧情体验.md)，任务见 [ZP-2026-0038](../../tasks/done/ZP-2026-0038-companion-adventure-v2.md)。第一版架构保留于[单章原型](./companion-story-prototype.done.md)。

## 数据与职责

| 模块 | 职责 |
| --- | --- |
| `src/shell/pet-story-window.ts`、`src/bootstrap/story-view.ts` | 原生单例窗口、独立入口、AI 就绪状态、同行角色与关闭生命周期 |
| `src/story/pet-story-availability.ts` | 按内置 ID 或本机绑定解析同行桌宠、默认人格与原存档归属 |
| `src/story/pet-story-app.ts` | 独立文本工作区；Demo 不挂载舞台，情绪回调不消费也不广播 |
| `src/story/pet-story-hub.ts` | 新旧两篇目录与 controller 生命周期；第一版原存储不迁移 |
| `src/story/adventure/content.ts` | 开场、地点描述、分层事实目录、NPC 外观/语气与物品名称 |
| `src/story/adventure/knowledge.ts` | 根据已解锁的介绍事实投影姓名；识别历史对白中的提前泄露 |
| `src/story/adventure/world.ts` | 白名单行动解析、规则裁决、可见上下文投影、动作重放与世界重建 |
| `src/story/adventure/turn.ts` | 意图理解、独立 NPC 回应、小Z回应三阶段编排；取消与所有权隔离 |
| `src/story/adventure/store.ts` | 套组隔离存档、容量、并发写入检查、已保存世界重建和收尾前的新旅途 |
| `src/story/adventure/controller.ts` | 对话、旅途手记、存档、停止、重试与整轮保存 |
| `src/story/pet-story-responder.ts` | 按阶段选择 persona，保留 native credential boundary，禁止剧情进入工作工具 |

`AdventureWorld` 包含固定 storyId/version、knowledgeVersion/progressionVersion、位置、钱、物品、knownFactIds、visited、flags、actionHistory、派生 phase、可选 pendingEvent 与结局。旧 v2 存档缺少派生字段时从动作历史补齐，历史生成对白不创建事件。模型只提出一个有类型的行动，不提供任意状态 patch。规则产生新的不可变世界；保存时从合法 actionHistory 重建派生状态，不采信存档中的额外钱、物品或结局字段。

## 同行角色与默认内容

两篇共用 `loadPetStoryCompanion`。目录独立于桌面当前套组。窗口创建时按以下顺序确定同行角色与存档空间。[同行解析](../../../src/story/pet-story-availability.ts) · [应用内置默认桌宠边界](../state/builtin-default-pet.done.md)

1. 桌面选中内置小 Z 时，以保留 ID `default-suite` 读取当前官方人格及该身份的存档。
2. 其他情况下，优先读取本机 `z-pet.story.companion.v1`。记录必须为版本 1，`saveSuiteId` 为有效 ID。可选的 `suiteId` 如存在，须与 `saveSuiteId` 一致。按记录的 `suiteId` 找到桌宠时沿用它的人格，包括已有的用户套组绑定。
3. 记录缺失、损坏或无法读取时，按 `default-suite` 查找内置小 Z。若该身份也缺失，则用默认人格与 `default-suite` 存档空间。套组名称、素材、包元数据和来源标记均不参与匹配。

`PetStoryCompanion.suiteId` 表示实际同行桌宠，`saveSuiteId` 定位 v1 / v2 存档。若原同行桌宠已删除，或有效记录中仅有 `saveSuiteId`，默认小 Z 人格接续原旅途，沿用原 `saveSuiteId`。窗口打开期间删除同行桌宠也按此规则处理。`rememberPetStoryCompanion` 只保存版本和这两个 ID，允许省略 `suiteId`。关联记录独立于 `.zpet` 和应用备份。关联写入失败时可继续阅读，实际旅途保存失败由 controller 显式处理。

`story-view` 在偏好变化、窗口聚焦和提交前按已绑定的 ID 刷新提示与后续轮次人格。桌面切换期间，当前窗口继续使用同一 controller 和存档，进行中的请求与草稿保留。提交时捕获一份人格供本轮使用。顶部显示同行提示，`pet-story-app` 采用无舞台模式。[异闻窗口](../../../src/bootstrap/story-view.ts)

## 一轮请求

1. 自由输入由 planner 使用当前公开上下文与有限近期经历，返回严格 JSON 行动。闲聊、征询意见与假设默认不行动；剧情按钮携带已声明的 typed action，跳过 planner 后进入相同裁决链。
2. 世界程序确认目标、位置、前置条件和资源，产生暂存结果；条件不满足时返回原世界和可解释的观察；这条拒绝同时作为小Z的确定回复，不再请求模型解释成成功。
3. 若与 NPC 互动，world 阶段只读取该 NPC 语气、允许公开的事实和裁定结果；未解锁的私下动机不进入生成请求。请求包含本轮已裁决行动，只回答实际处理的话题，不替复合请求中未处理的事项编造答复。
4. companion 接收已揭露世界、近期经历、可编辑笔记与本轮可见结果，并流式回应。只有该阶段文本进入小Z聊天区；Demo 不消费情绪反馈。
5. 所有阶段完成后，controller 一次保存本轮输入、结果消息和状态。任何阶段取消或失败均不提交暂存结果。

每阶段使用独立 messageId，同一 runId 归属、套组检查与 AbortSignal。迟到、错会话、错套组事件丢弃。planner/world 文本不作为小Z流式回复显示。模型输出有长度上限，JSON 只允许单个对象或单个 fenced 对象；不从任意散文里提取可能的状态指令。格式不合法时最多再发起一次格式修复请求，两个计划均不合格则整轮失败，不产生状态。

## 知识与生成边界

产品原则见[剧情知识迷雾设计原则](../../product/剧情知识迷雾设计原则.md)。以下记录风铃镇当前实现，不代替新剧本的信息设计。

地点入口、眼前对象、已揭露事实与私有作者资料分离。到达只授予 `*-seen` 观察，不授予姓名、价目/帮工细则、材料内容或岸灯用途。首次成功当面交谈（包含帮工、借物与购买等交涉）授予 `*-introduced`，并在见闻中明确自我介绍；单纯 `talk/about` 只认识，不自动问用途。告示、物品检查、用途与心事分别由相应动作授予。

旅店 `talk/stay` 提供关于店名来历、初来者与安顿感受的独立谈话，揭露 `inn-hospitality`；它不办理住宿、不触发结局，也不揭露渡口用途与人物心事。安静路线不需要取得其他地点的信息。

`knowledge.ts` 为场景、手记、建议、目标和上下文统一投影人物称呼；未介绍者只显示外观/场所称呼，`nearbyPeople` 的 `name` 为 null、`identityKnown` 为 false。观察窗户只确认视线，不冒充与值守者交谈或取得店主承诺。

`getAdventureContext` 不返回全部 FACTS/NPCS，不把未取得的秘密、未来结果或奖励值作为行动目录提供。NPC 只收到属于自己的已揭露事实，不继承玩家与其他人的私下交谈；上下文另含当前场景和物品去向，防止历史位置覆盖当前状态。NPC 请求只有语气和已授权事实，不携带完整隐藏背景。NPC 的回应可能携带角色自述，但只有程序授予的事实 ID 才进入权威状态。历史生成对白与用户猜测不是知识来源；含未解锁姓名的旧 assistant 消息不再送入后续请求，原存档记录仍保留。提示词要求坦承尚未认识或更正误述，不得补造“听镇上人说”的来源。

剧情请求沿用 Gateway/native transport，移除 native 请求 suiteId，保留 UI 事件套组归属，并设置 `disablePetActionTools: true`。包装器保留 `usesNativeCredentialBoundary`，不要求前端为 native 请求提供密钥。planner/world 抑制小Z persona；companion 保留套组人格。没有新增系统或文件工具；capabilities/default.json 只给现有窗口列表加入 pet-story，不增加 permission 项。

自然语言不可作为严格事实校验器。上下文隔离能限制小Z提前看到资料，但不能证明 NPC 生成永不泄露或角色永不幻觉；真实模型试玩要分别检查意图理解、见闻一致性与角色表达。

## 时间与窗口边界

`ask-boatman` / `wait` 构成去询问船工、等待阿澈返回的一次性事件。phase 来自已确认 flags/ending，pendingEvent 来自离场与返回 flags，没有时钟、回合计时或第二天。模型只能描述已裁决的离场、返回和结局，不能通过角色语言创造待办。

收尾遵循[剧情节奏与收尾设计原则](../../product/剧情节奏与收尾设计原则.md)。`rest` 是原地暂歇，设置 `taking-break`，不入睡、不写客簿；仅 `target=lodging` 要求人在旅店且已有床位。`prepare-night` 要求住宿落实，自动回旅店并设置 `night-prepared`，投影为“炉边夜话”；`finish-night` 只有人在旅店、有住宿且已准备后才允许进入结局。聊天保持当前准备状态，暂歇或实际外出会取消准备，玩家可以重新决定。客簿的 `guestbook-two` 只在最终告别时取得。

planner 将第一次明确的入睡意图解析为 `prepare-night`；准备之后再次明确晚安才允许 `finish-night`，短休、征求意见与拒绝去某处不会因此变成收尾。若自由输入被误判为未准备的 `finish-night`，turn 会先降为 `prepare-night`；直接 typed action 仍遵守世界前置条件。companion 的当前事实区分别给出暂歇、准备入睡与本篇完成状态，不用角色台词创建新阶段，也不承诺可玩的第二天。

`pet-story` 以 `?view=story` 启动，右键桌面/聊天态菜单均聚焦同一窗口，聊天工作区不再提供行内异闻入口按钮。日常聊天不再挂载 story controller。故事不申请独占 Presence，不隐藏其他窗口；只提供窗体关闭入口，关闭时销毁本窗 controller；不再提供页面内退出或舞台折叠控件。请求继续使用 UUID 与原生按窗口 owner 隔离的 registry；单窗取消/销毁不取消其他窗口请求。`pet-story-app` 不挂载 stage/runtime bridge，反馈回调为空，bootstrap 不读取舞台素材。

场景和 NPC 消息与用户/小Z聊天分别滚动，手记保存事件来源；窄窗口使用阅读区切换。最新见闻与 NPC 答复优先于插画；`unreadScene` 仅提示未查看的结果，不劫持面板、焦点或草稿。聊天建议由世界层按已知线索、持有物与承诺选择两条；准备睡觉入口放在页脚，等待及准备后的最终告别仍进入剧情操作区。存档结构保持原有消息类型，UI 分区不改写历史。

迎客后的 `talk` 使用事后语义，邀请正文仅在已知 `ferry-wish` 时转述阿澈心愿。`finishWelcome` 保留既有住宿；没有住宿才授予 `welcome-reward`。既有 `use/return` 支持把借物交托有人值守的渡口，渡口归还只依据 `topic:return`，不扫描做法中的“用完再归还”；店内旧历史仍兼容仅在 approach 中表达归还。以 `*-left-at-landing` 区分交托与归还店主，不再允许重复借出。迎客后的修灯使用既有动作，新增 `repair-after-welcome` flag/fact，消耗材料但不再次迎客、发奖励或覆盖原路线；当前插画表现修缮完成，经历与结尾保留两次事件。无需修改存档格式，新旧记录仍以动作重放为事实来源。

## 存储与恢复

知识规则新增 `knowledgeVersion: 1`。缺少标记的旧 v2 存档仍由动作历史重建，旧渡口 `talk/about`（当时实际揭露灯用途）迁为 `talk/welcome`，保留后续解法进度；仅到达地点不再推导认识人物。未知知识版本拒绝读取，不能静默覆盖。

收尾规则使用 `progressionVersion: 1`。缺少标记的旧存档按原语义接受结局动作：旧 `rest` 仍必须发生在旅店，旧 `finish-night` 可从其他地点返回，二者均要求已落实住宿；重放时迁为 `prepare-night` + `finish-night`，保留已完成结局。带新标记的 `rest` 则只重放为暂歇。未知 progressionVersion、旧历史中的新准备动作及非法前置条件拒绝读取；迁移后的 canonical 历史带新标记，再次读取不会重复插入准备动作。

第二篇存储键为 `z-pet.story.v2.<encodeURIComponent(suiteId)>`，保留第一篇 `v1` 原键。每套组 20 份，每份最多 320 条消息，存储总长度上限 400 万字符。普通行动容量为 160，额外为准备与告别预留两个动作；新历史最多 162 条，旧历史最多 160 条，满容量的旧结局迁移增加一个准备动作后仍可读取。消息、日期、ID、suiteId、首条开场身份与版本校验（保留当时的开场文字，不因文案更新拒绝旧旅途）后才接受；未知格式保留原文且禁止覆盖。

`reopenAdventureRun` 先校验并迁移完成的旅途，再找到 canonical 历史中最后一次 `prepare-night`，重放它之前的动作前缀。controller 保留原 run，另存新的 ID 与时间；新旅途保留称呼和补充笔记，消息只复制原开场并添加恢复说明与公开状态摘要。旧消息没有动作或轮次关联，不能靠正文猜测截断边界；结局与之后的聊天保留在原 run，不传回新旅途。未完成的旅途和复用原 ID 均被拒绝，新增旅途仍遵守存档数限制与保存失败保护。

写前比较最近读到的原文，防止静默覆盖另一窗口。失败的保存保持内存结果、锁住新行动，重试只写同一结果，不重跑模型；未保存时阻止原生关闭，桌面套组切换不会卸载 controller 或丢弃内存结果。并发冲突单独提示，明确确认放弃本窗口未保存变化后才重新读取，不能用重试盲目覆盖。日常 ConversationStore、套组 manifest 与导出内容均不包含剧情状态。

补充笔记允许删除和编辑，但传给模型时标注为非权威用户数据。进度中的铜币、物品、地点和剧情结局始终来自重放结果。

知识迷雾修复与验证见 [ZP-2026-0041](../../tasks/done/ZP-2026-0041-adventure-knowledge-fog.md)。


## 静态插画投影

`src/story/adventure/visuals.ts` 将已裁决的 `AdventureWorld` 投影为当前场景、在场 NPC、手记人物、当前物品、历史观察、经历与本轮重点插画。它仅读取 location、phase、flags、knownFactIds、inventory 与 actionHistory，不读取模型对白或用户笔记。身份通过 knowledge.ts 的称呼规则，灯光路线同时要求完成 flag 与已确认事实；窗灯接力回店使用对应室内变体。图注明确区分历史观察与现在持有。

28 张 WebP 位于 `src/assets/story/windbell/`，通过 Vite 静态 URL 纳入构建；只有 URL 字符串进入 JS，图片按展示加载。controller 将图像限制在阅读区与手记，放大对话框保留焦点、草稿和滚动，缺图回退文字。没有生图运行时、网络凭据、Tauri 新权限或存档迁移。图片 manifest 与生产提示词在素材目录记录，实际选图逻辑及测试是信息解锁的权威。
