# 小Z共同探索剧情第二版

> 状态：done（本机原型实现与必要验证完成）
> 最后更新：2026-09-16

用户范围见[小Z剧情体验](../../product/小Z剧情体验.md)，任务见 [ZP-2026-0038](../../tasks/done/ZP-2026-0038-companion-adventure-v2.md)。第一版架构保留于[单章原型](./companion-story-prototype.done.md)。

## 数据与职责

| 模块 | 职责 |
| --- | --- |
| `src/story/pet-story-hub.ts` | 新旧两篇目录与 controller 生命周期；第一版原存储不迁移 |
| `src/story/adventure/content.ts` | 开场、地点描述、已知事实目录、NPC 私有背景与物品名称 |
| `src/story/adventure/world.ts` | 白名单行动解析、规则裁决、可见上下文投影、动作重放与世界重建 |
| `src/story/adventure/turn.ts` | 意图理解、独立 NPC 回应、小Z回应三阶段编排；取消与所有权隔离 |
| `src/story/adventure/store.ts` | 套组隔离存档、容量、并发写入检查和已保存世界重建 |
| `src/story/adventure/controller.ts` | 对话、旅途手记、存档、停止、重试与整轮保存 |
| `src/story/pet-story-responder.ts` | 按阶段选择 persona，保留 native credential boundary，禁止剧情进入工作工具 |

`AdventureWorld` 包含固定 storyId/version、位置、钱、物品、knownFactIds、visited、flags、actionHistory 与可选结局。模型只提出一个有类型的行动，不提供任意状态 patch。规则产生新的不可变世界；保存时从合法 actionHistory 重建派生状态，不采信存档中的额外钱、物品或结局字段。

## 一轮请求

1. planner 使用当前公开上下文与有限近期经历，返回严格 JSON 行动。闲聊、征询意见与假设默认不行动。
2. 世界程序确认目标、位置、前置条件和资源，产生暂存结果；条件不满足时返回原世界和可解释的观察。
3. 若与 NPC 互动，world 阶段只读取该 NPC 资料、允许公开的事实和裁定结果。其私有背景不进入其他阶段。
4. companion 接收已揭露世界、近期经历、可编辑笔记与本轮可见结果，并流式回应。只有该阶段文本与反馈投影到桌宠。
5. 所有阶段完成后，controller 一次保存本轮输入、结果消息和状态。任何阶段取消或失败均不提交暂存结果。

每阶段使用独立 messageId，同一 runId 归属、套组检查与 AbortSignal。迟到、错会话、错套组事件丢弃。planner/world 文本不作为小Z流式回复显示。模型输出有长度上限，JSON 只允许单个对象或单个 fenced 对象；不从任意散文里提取可能的状态指令。格式不合法时最多再发起一次格式修复请求，两个计划均不合格则整轮失败，不产生状态。

## 知识与生成边界

地点入口、眼前对象、已揭露事实与私有作者资料分离。`getAdventureContext` 不返回全部 FACTS/NPCS，不把未取得的秘密、未来结果或奖励值作为行动目录提供。NPC 只收到属于自己的已揭露事实，不继承玩家与其他人的私下交谈；上下文另含当前场景和物品去向，防止历史位置覆盖当前状态。NPC 的回应可能携带角色自述，但只有程序授予的事实 ID 才进入权威状态。

剧情请求沿用 Gateway/native transport，移除 native 请求 suiteId，保留 UI 事件套组归属，并设置 `disablePetActionTools: true`。包装器保留 `usesNativeCredentialBoundary`，不要求前端为 native 请求提供密钥。planner/world 抑制小Z persona；companion 保留套组人格。没有新增系统或文件工具，也没有修改 capabilities。

自然语言不可作为严格事实校验器。上下文隔离能限制小Z提前看到资料，但不能证明 NPC 生成永不泄露或角色永不幻觉；真实模型试玩要分别检查意图理解、见闻一致性与角色表达。

## 存储与恢复

第二篇存储键为 `z-pet.story.v2.<encodeURIComponent(suiteId)>`，保留第一篇 `v1` 原键。每套组 20 份，每份最多 320 条消息，存储总长度上限 400 万字符；世界动作历史另有限额。消息、日期、ID、suiteId、首条开场身份与版本校验（保留当时的开场文字，不因文案更新拒绝旧旅途）后才接受；未知格式保留原文且禁止覆盖。

写前比较最近读到的原文，防止静默覆盖另一窗口。失败的保存保持内存结果、锁住新行动，重试只写同一结果，不重跑模型。并发冲突单独提示，明确确认放弃本窗口未保存变化后才重新读取，不能用重试盲目覆盖。日常 ConversationStore、套组 manifest 与导出内容均不包含剧情状态。

补充笔记允许删除和编辑，但传给模型时标注为非权威用户数据。进度中的铜币、物品、地点和剧情结局始终来自重放结果。
