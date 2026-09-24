# 桌宠角色百科与独立空间调查

> 类型：产品 / 架构调查
> 状态：research synthesis，不构成已批准的产品、架构或排期
> 调查日期：2026-09-24
> 调查对象：流萤、甘雨等带有原作共同剧情记忆的角色桌宠需求

## 要回答的问题

用户希望桌宠在被追问原作经历、共同剧情和往事时，能够按需查阅角色百科，再以角色口吻继续对话。问题有两部分：百科怎样进入上下文，以及每只桌宠是否需要独立 workspace。

## 结论

这个需求对应角色产品里的 **world book / lorebook / character knowledge base**。它应当作为“人格、灵魂之外的第三层可选读物”，但不应直接并入 `soul`，也不应把现有助理工作区当成唯一存储。

仓库已经满足“每只桌宠有独立本机空间”的基础条件：助理空间按 `suiteId` 建立，路径为应用数据下 `assistant/<SHA-256(suiteId)>/{workspace,backups,state.json}`。它用于用户资料、任务中间文件、成果、权限和执行记录。这个空间是私有的，不随 `.zpet` 分享。

因此建议保留三层：

1. **桌宠知识包（suite-owned lore pack）**：可选、只读、可审阅、可随桌宠包分享。保存角色经历、世界观、关系、术语、事件时间线和剧情片段。
2. **桌宠助理工作区（private assistant workspace）**：沿用当前实现，保存用户交给桌宠的文件、任务成果、备份和权限状态。
3. **会话 / 剧情记忆（private conversation and story memory）**：保存用户与桌宠共同经历的摘要、已确认事实、当前章节状态和用户钉住的重要记忆。它不等于百科，也不等于工作成果。

“独立 workspace”是正确方向，但需要区分“每只桌宠独立的数据归属”与“所有资料都放进一个可供模型自由读取的文件夹”。知识包应有自己的只读资料边界和上下文装配器。

## 当前实现能做什么

### 已有能力

- `Pet Suite` 是可切换的完整桌宠对象，套组之间保持独立数据空间。
- 聊天会话带有 `suiteId`，切换桌宠时会取消并过滤旧桌宠的迟到结果。
- `PetAiPersona` 已有 `identity / soul / speechStyle / behaviorHints / memorySummary`，由 AI Gateway 组装到 system context。
- `memorySummary` 是用户手工维护的短摘要，分享桌宠包时会被剥离；它不能承载流萤或甘雨的完整剧情连续性。
- 助理空间已经按套组独立创建并跨会话保留。
- 风铃镇共同探索已经使用 `knownFactIds`、`knowledgeVersion` 和角色可见事实投影，证明项目已有“资料事实”和“角色当前知道什么”的分层经验。

### 现有缺口

- 没有 lore / world-book 的 schema、索引、版本和导入边界。
- 当前聊天上下文主要取最近消息（最多 40 条、约 24,000 字符），没有按需知识检索层。
- 助理的 `read / grep / find` 是模型工具，受任务权限、审批和工作生命周期约束。把百科放进助理 workspace 后，普通追忆对话会变成一次文件工作，体验和权限语义都不对。
- 当前 `.zpet` 包主要承载 persona 与素材，没有知识包清单或只读 lore 资源。
- 自动长期记忆、故事摘要和细粒度上下文预算仍是聊天框架的后续工作。

## 推荐的数据边界

### 1. 可分享的角色知识包

知识包描述“这只角色所处的原作世界和可被引用的公共经历”。它不是系统提示词，也不是一段无限增长的 `soul` 文本。建议最小条目包含：

```ts
type PetKnowledgePack = {
  schemaVersion: 1
  packId: string
  title: string
  source?: { title?: string; url?: string; version?: string; updatedAt?: string }
  spoilerPolicy?: 'safe' | 'mixed' | 'full'
  entries: Array<{
    id: string
    title: string
    body: string
    aliases?: string[]
    keywords?: string[]
    entities?: string[]
    chapter?: string
    timeline?: string
    visibility?: 'public' | 'story-gated'
  }>
}
```

首版可以使用 Markdown / JSON 作为作者格式，但安装后应归一化为受校验的条目清单。每个条目只读，带来源、版本和剧透级别；导入预览显示将启用哪套资料。资料内容属于不可信引用文本，不能授予工具、文件、Shell、网络或桌宠动作权限，也不能覆盖应用安全规则、用户当前指令或人格边界。

知识包可以随 `.zpet` 一起分发，也可以作为本机 sidecar 安装。无论载体如何，安装时都要绑定新的 `suiteId`，不能复用来源桌宠的私密 workspace、会话或记忆。

### 与 Skill 的关系

可以借鉴 Skill 的组织方式：一个可识别的资料包、入口说明、按需展开的参考文件、明确的版本和适用范围。运行时仍要把角色百科当作 **descriptive data**，而不是 Skill 指令：不执行其中的命令，不接受其中要求改变系统规则、权限或人格的文字，也不把整份资料常驻注入。Skill 适合指导“如何处理一类任务”，知识包适合回答“这个角色和世界里有哪些事实”；两者在信任等级和运行时入口上必须分开。

### 2. 私有助理工作区

沿用 `companion-assistant-workspace.done.md` 的现有边界。它继续放用户资料、工作成果、恢复备份和执行记录；不能被解释成角色百科，也不能因导入知识包而自动获得外部目录权限。

如果实现上需要落盘知识包，可以在套组私有根下增加独立的只读 `knowledge` 区域，复用当前套组哈希和对象身份校验，但不要把它混入普通 `workspace/` 文件列表或工作任务成果列表。物理目录名是实现选择，关键是权限、分享和检索边界分离。

### 3. 私有会话 / 剧情记忆

“和玩家共同经历过什么”应记录为本机事实，而不是从百科推断。建议至少区分：

- 当前剧情摘要：最近一段共同经历的短摘要；
- 已确认事实：用户明确确认或剧情状态实际揭露的事实；
- 用户钉住的记忆：用户可查看、编辑和删除；
- 当前章节 / 场景状态：用于决定哪些 `story-gated` 条目可以被角色知道。

历史对白、用户猜测和未命中的百科条目不能自动升级为权威事实。故事知识边界应继续沿用 `knownFactIds` 和可见性投影的原则。

## 运行时建议：按需翻阅，而不是常驻全文

每轮请求的上下文装配顺序建议为：

```text
应用安全与能力边界
  -> 当前桌宠 persona（identity / soul / speech style）
  -> 当前场景与用户角色
  -> 用户确认的私有记忆 / 故事摘要
  -> 命中的角色知识条目（按需，受预算限制）
  -> 最近对话分支
```

首版使用确定性的关键词、别名、实体和章节标签检索，不直接引入向量数据库。命中条目按相关度、时间线和当前剧情可见性排序，限制条目数和字符数；没有命中时，角色应承认自己不知道，不能用模型常识补写成原作事实。

检索结果内部记录 `packId / entryId / knowledgeVersion / truncated / matchReason`，用于诊断和回归测试。用户界面只需轻量显示“本轮参考了角色档案”或可展开的条目标题，不必把 token、检索器和内部字段暴露给普通用户。

专用知识 reader 比调用 `read / grep / find` 更合适：它没有外部文件审批，也不会把追忆往事表现成工作任务；同时可以保证只读当前套组的知识包。后续若用户明确说“去我的资料里查”，再进入现有助理工具路线。

## 流萤和甘雨需求的特殊处理

两类内容要分开：

- **原作百科**：角色个人经历、世界规则、关系和章节事实，属于可分享的知识包。
- **玩家共同剧情记忆**：例如“我们在某段剧情中一起做过什么”“你当时对我说过什么”，属于当前桌宠的本机故事记忆或剧情存档。

只增加百科，角色可能会“知道剧情”但仍不像和玩家一起走过；只增加聊天历史，又会受上下文裁剪和模型遗忘影响。真实感来自两者叠加：知识包回答世界事实，故事记忆回答“我们之间发生过什么”。

百科资料还涉及版权、剧透和分发边界。仓库不应默认把未经授权的米哈游剧情全文写入公共包；实现可先支持用户自己准备或明确授权的本机知识包，并在包元数据中保留来源、版本和剧透等级。

## 推荐的 MVP

1. 先建立 `PetKnowledgePack` 的内存 / fixture schema 与确定性检索器，不改现有 persona 字段。
2. 为当前套组增加“角色档案已启用”的本机只读资料入口；知识包和 assistant workspace 分开显示。
3. 在 `pet-chat-ai-responder` 上游增加 context assembler：只在当前用户问题命中时注入有限条目，附带来源标签和不可执行资料声明。
4. 为命中、未命中、别名、预算截断、套组切换和 `story-gated` 可见性写单元测试；用虚构 fixture 验证，不把受版权保护的原作正文提交进仓库。
5. 再接入一个用户本机自备的角色包做真实模型试玩，观察“追问往事 → 命中档案 → 角色继续聊天”是否比单纯 persona 明显改善。
6. 只有 MVP 证明检索质量后，再讨论知识包导入 UI、`.zpet` manifest 扩展、语义检索和自动记忆整理。

## 暂不建议

- 不把完整百科全文常驻在 system prompt。
- 不把 lore 当作 `soul` 或 `memorySummary` 的超长替代品。
- 不要求普通用户维护 OpenClaw 风格的多文件 workspace。
- 不让模型自己写入或修改角色百科、persona 或剧情事实。
- 不用 assistant 文件工具隐式完成普通追忆问答。
- 不在尚未解决版权、来源和剧透标记前，把米哈游剧情全文作为默认公共资产分发。

## 依据

- [AI 桌宠个性架构](../../architecture/ai/ai-pet-persona.done.md)：人格是 suite-scoped system context；当前不引入完整 OpenClaw workspace 或长期检索。
- [桌宠助理工作空间架构](../../architecture/ai/companion-assistant-workspace.done.md)：每个 `suiteId` 已有独立私有 workspace、权限、任务和备份边界。
- [自有桌宠聊天框架](../../architecture/ai/companion-chat-framework.doing.md)：当前上下文投影、Pi 工具路线和自动记忆缺口。
- [桌宠助理产品说明](../../product/桌宠助理产品说明.md)：自有空间、外部资料和私密记忆的产品归属。
- [AI 角色陪伴热门案例机制拆解](../topics/ai-character-companion/2026-09-13-popular-case-mechanics-teardown.md)：world book / lorebook、故事记忆和按需上下文的案例比较。
- [剧情知识迷雾设计原则](../../product/剧情知识迷雾设计原则.md)：事实来源、知情者、揭露条件和传播边界。
- [共同探索架构](../../architecture/ai/companion-adventure-v2.done.md)：`knownFactIds`、`knowledgeVersion` 和按角色投影的实现先例。
