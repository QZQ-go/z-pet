ID: ZP-2026-0078
Kind: feature
Priority: P1
Title: 异闻篇章解绑定与可替换同行角色
Owner: qzq
Created: 2026-09-25
Updated: 2026-10-02
Scope: story-adventure / product / persistence / ai-persona
Source: 用户提出异闻开放故事系统；2026-09-25 架构与产品调研
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/product/小Z剧情体验.md, docs/architecture/ai/companion-adventure-v2.done.md, ZP-2026-0038, ZP-2026-0051, ZP-2026-0060

# 异闻篇章解绑定与可替换同行角色

## 当前交接摘要

- **2026-10-02 冻结**：qzq 决定暂停风铃镇 / 异闻簿附加产品线（ZP-2026-0099 / ADR 0007）。本任务尚未动工即冻结，以下决策与计划整体封存，不作为当前承诺。

2026-09-25 已确认：异闻应从“故事绑定某一只桌宠”演进为“篇章拥有世界与规则，旅途携带可替换的同行桌宠”。同一篇风铃镇可以由流萤、甘雨或其他已安装桌宠参与；不同桌宠的人格、记忆和表达可以带来不同体验，但不能直接改写故事事实、资源、前置条件或结局。

本任务目前只记录决策和开发计划，尚未修改运行时代码。首个垂直切片以《风铃镇的第一盏灯》为目标；第一篇《零点后的第七条提醒》继续保留小Z专属语义和旧存档兼容，不在首轮一起改写。

## 重启条件

- 桌宠主体达到可发布水位后重启叙事线时，本任务的已确认决策与 Phase 计划直接作为输入，不需要重新调研。
- 重启前先恢复 ZP-2026-0099 的入口与测试期望；若 `src/story/` 结构在此期间发生变化，先核对“当前事实与主要代码入口”一节再开工。

## 目标

- 让风铃镇允许任意可用桌宠作为同行者，当前 active suite 只作为默认选择，不决定篇章是否存在。
- 将故事篇章、具体旅途、同行角色和当前桌面桌宠分成独立概念。
- 让旅途存档以 story 为主键，并在旅途中保存参与角色的稳定身份快照。
- 复用现有 suite-scoped persona（名字、身份、性格、说话风格和非敏感 memorySummary）影响 companion 表达与偏好。
- 保持作者世界、知识迷雾、程序裁决和存档重放的权威边界。

## 已确认的产品与架构决策

### 参与者与旅途

- 风铃镇的参与者策略为“任意已安装桌宠可参与”。进入新旅途时默认使用当前桌宠，并允许在开局选择其他桌宠；不会因此切换桌面当前桌宠。
- 首轮 MVP 在旅途开始时绑定参与者，暂不支持中途换角。后续若开放换角，必须是明确操作或显式 `participant-change` 事件，只影响切换点之后的表达，不回写历史。
- active desktop pet、story participant、story save owner 和 AI event owner 分开建模。切换桌面、导入、复制或删除桌宠不能静默改变正在进行的旅途。
- 参与者被删除或暂时不可用时，保留原旅途、原历史和原身份快照；界面明确提示缺失，并允许用户显式选择备用角色。不得把默认角色伪装成原角色继续说话。

### 世界状态与人格边界

- `AdventureWorld` / `actionHistory` 仍是世界状态唯一权威。persona、玩家笔记、模型对白和角色 lore 不能直接授予事实、物品、奖励、地点、结局或任意状态 patch。
- 第一阶段允许不同桌宠影响称呼、语气、情绪反应、建议偏好和角色化的 companion 回复；不因人格差异改变风铃镇的规则和结局。
- 若未来需要角色特质改变可玩路线，必须由篇章显式声明受控 capability / trait hook，并为每个 hook 提供规则测试；不能由自由文本人格自动生成分支。
- suite-owned `knowledgeSkill` 与剧情 `knownFactIds` 继续分离。首轮只接入已存在的 persona 快照，lore 注入另立安全边界，不把原作资料自动并入剧情知识迷雾。

### 存档与兼容

- 新存档采用 story-first 结构，建议使用 `z-pet.story.v3.<storyId>` 或等价的篇章旅途库。`AdventureRun` 保存 `storyId`、`runId`、`participantBinding`、世界、消息和笔记；`suiteId` 不再决定存档读取范围。
- `participantBinding` 至少包含 suiteId、稳定显示身份快照、persona 快照或版本指纹、来源/provenance 和缺失/备用状态。
- 现有 `z-pet.story.v1.<suiteId>` 与 `z-pet.story.v2.<suiteId>` 先保留可读路径，不静默覆盖、合并或删除。新 schema 与旧 schema 并存，迁移或导入必须可解释、可回滚，并保留旧历史原文。
- 现有并发写入比较、保存失败保护、停止/重试原子性和收尾前重开能力必须在 story-first 存储中继续成立。

### 视觉与舞台

- 首轮不把现有明确描绘小Z的 `arrival`、`quiet-night`、`guestbook` 等插画伪装成任意角色。参与者通用化前，使用环境、物件和 NPC 插画，或将角色专属图标为本篇小Z适配资源并从通用参与者路径排除。
- 当前异闻窗口不挂载桌宠舞台，首轮不接故事驱动 runtime；runtime 接入作为后续独立阶段，缺少专属动作时必须有通用 fallback。

## 当前事实与主要代码入口

- 角色发现与默认回退：[src/story/pet-story-availability.ts](../../../src/story/pet-story-availability.ts)。当前只识别 `template-seeded/default-pet`，并将 `suiteId` 与旧存档 `saveSuiteId` 分开。
- 故事入口与每轮 persona 快照：[src/bootstrap/story-view.ts](../../../src/bootstrap/story-view.ts)、[src/story/pet-story-app.ts](../../../src/story/pet-story-app.ts)。当前 controller 仍接收 `companion.saveSuiteId`。
- 第二篇存档与旅途模型：[src/story/adventure/store.ts](../../../src/story/adventure/store.ts)、[src/story/adventure/types.ts](../../../src/story/adventure/types.ts)、[src/story/adventure/controller.ts](../../../src/story/adventure/controller.ts)。当前存储键、`AdventureRun.suiteId` 和 parser 都按套组隔离。
- 世界裁决与重放：[src/story/adventure/world.ts](../../../src/story/adventure/world.ts)。当前世界状态已经基本不含参与者身份，适合作为 story-first 规则核心。
- 内容、提示词、UI 和视觉：[src/story/adventure/content.ts](../../../src/story/adventure/content.ts)、[src/story/adventure/turn.ts](../../../src/story/adventure/turn.ts)、[src/story/adventure/visuals.ts](../../../src/story/adventure/visuals.ts)、[src/story/pet-story-hub.ts](../../../src/story/pet-story-hub.ts)。这些区域仍大量硬编码“小Z”。
- 角色人格与 lore 边界：[src/ai/pet-ai-persona.ts](../../../src/ai/pet-ai-persona.ts)、[AI桌宠个性产品说明.md](../../product/AI桌宠个性产品说明.md)、[character-knowledge-skill.done.md](../../architecture/ai/character-knowledge-skill.done.md)。

## 计划分步交付

### Phase 0 — 合同与基线

1. 固定 `StoryDefinition`、`StoryRun`、`ParticipantBinding` 和 event owner 的职责边界。
2. 明确风铃镇的 participant policy、文本占位符、代词/关系称呼和视觉资源策略。
3. 先核对 ZP-2026-0051 的叙事改版结果；不把内容因果改版和存档迁移混在同一提交中。
4. 为旧 v1/v2 存档保留路径、可读性和不覆盖原则补充测试基线。

### Phase 1 — 风铃镇通用参与者垂直切片

1. 将 `pet-story-availability` 的小Z专用发现改为通用参与者解析；当前桌宠默认参与，故事窗口内保持绑定。
2. 将 `AdventureRun` 与 store 改为 story-first v3 结构，保存参与者身份/人格快照；保留旧 v1/v2 reader。
3. 将风铃镇 author facts、opening、world observation、NPC 上下文和 companion prompt 改为参与者 token，移除“小Z”作为世界规则主体的硬编码。
4. 将故事库、开场页、聊天区、手记、建议和存档卡片改为“同行桌宠/参与者”语义。
5. 让 planner/world 继续只消费故事公开上下文；companion 使用当前旅途捕获的 persona，事件过滤改用独立 owner identity。

### Phase 2 — 兼容、缺失与视觉验收

1. 验证旧小Z v1/v2 旅途仍可打开、继续和回看；新 v3 旅途不会覆盖旧键。
2. 验证删除同行桌宠、切换 active suite、复制/导入套组和同名角色时，旅途绑定与历史不串线。
3. 对通用参与者路径排除或替换仍含小Z身份的插画，检查 alt、标题、图注和手记没有角色错配。
4. 验证流萤、甘雨及一个无 persona 的普通套组可以分别开始风铃镇；三者使用相同动作历史时，权威世界状态一致，但 companion 表达可不同。

### Phase 3 — 受控差异与后续能力

1. 根据真实试玩决定是否增加显式 participant traits/capabilities，先支持少量可测试的建议偏好或动作倾向。
2. 单独设计 lore 注入和知识迷雾隔离，不把 `knowledgeSkill` 当作剧情事实源。
3. 再评估故事驱动 runtime、角色专属动作和舞台进入/退出恢复；缺少专属动作时保留通用 fallback。
4. 若确认需要中途换角，新增显式 participant-change 事件和历史身份展示，不重写既有对白。

## 验收标准

- 任意已安装桌宠都能进入风铃镇；故事存在性不依赖当前 active suite，也不要求新增或切换桌宠。
- 新旅途以 storyId 为主要存储范围，并保存稳定 participant binding；同一篇章可拥有不同参与者的独立旅途。
- active suite 变化不会静默替换进行中的参与者；参与者删除时历史仍可读，并有明确的缺失/备用选择提示。
- 同样的合法 actionHistory 重放出相同的世界状态、资源和结局；persona、lore、笔记和模型对白不能绕过裁决层。
- planner/world 不提前接收角色私有资料；companion 在每轮使用同一份参与者人格快照，事件 owner 不因存档 story-first 化而串线。
- 旧 v1/v2 存档仍可访问，新 v3 写入不会覆盖旧数据，失败保存与并发冲突仍可恢复。
- 通用参与者路径不存在“小Z”名称、代词、speaker 或插画错配；角色专属视觉资源有明确适配标记或被排除。
- 实现阶段至少通过 `npm test`、`npm run build`、`npm run docs:check` 和 `npm run check:submodules`；默认只做 WebView 验证，不把 DComp 作为交付门禁。

## 非目标、风险与回滚

- 首轮不改写第一篇固定小Z故事，不删除或重命名旧存档，不建设通用剧本编辑器或角色市场。
- 首轮不允许人格自由改变世界状态，不把角色 lore 自动变成剧情事实，不接入真实文件、工作区或其他故事外工具。
- 最大风险是旧套组键存档迁移、并发写入和旧消息中的小Z身份。回滚以保留旧 v1/v2 reader、停用新 v3 writer、恢复通用参与者入口为准，不删除任何旧数据。
- 当前风铃镇叙事仍受 ZP-2026-0051 影响；若作者规则继续变化，先更新 StoryDefinition 与重放测试，再推进迁移和通用化。

## 证据与回执

本任务创建时完成只读架构/产品调研，未修改代码。调研结论和当前实现证据见：

- [小Z剧情体验](../../product/小Z剧情体验.md)
- [共同探索剧情第二版架构](../../architecture/ai/companion-adventure-v2.done.md)
- [默认异闻主动寻找同行桌宠](../done/ZP-2026-0060-default-story-companion-resolution.md)
- [风铃镇叙事改版](../deferred/ZP-2026-0051-windbell-narrative-revision.md)

后续实现开始前应把 Phase 0 的字段合同、视觉策略和旧存档处理方式落实为可评审的代码/测试切片；本任务目前不宣称任何实现或验收已完成。
