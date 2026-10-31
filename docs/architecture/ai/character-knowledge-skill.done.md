# Character Knowledge Skill（角色知识 / Lore）

> 状态：done
> 维护人：qzq
> 最后更新：2026-10-31（校正 ADR 0010 之后的在线内容导入边界）
> Verified: 2026-10-31
> Code-Anchor: `src/ai/pet-knowledge-skill.ts#sanitizePetKnowledgeSkill`
> Code-Anchor: `src/ai/pet-knowledge-recall.ts#assemblePetKnowledgeContextForQuery`
> 更新触发：lore schema、`.zpet` manifest 字段、聊天上下文装配、召回预算或导入信任边界变化

## 职责

`Character Knowledge Skill` 定义每只桌宠可选携带的**角色百科 / lore** 如何保存、分享并按需进入聊天上下文。它是人格（persona）之外的第三层 suite-owned 可分享资料：persona 回答“这只桌宠是谁、怎么说话”，lore 回答“这只角色的原作世界和过去发生过什么”。

核心结论：**lore 是单文本 suite 字段（`PetKnowledgeSkill`），随 `.zpet` 分享、在线安装经统一内容策略清洗导入、运行时按需切片召回且永不常驻全文；正文是 descriptive data，不执行、不授予任何工具或文件权限，不进入助理 workspace。**

调查依据与三层边界（lore / private assistant workspace / 会话剧情记忆）见 [调查报告](../../material/reports/character-knowledge-workspace-research-2026-09-24.md)，实现任务见 [ZP-2026-0074](../../tasks/done/ZP-2026-0074-character-knowledge-skill-mvp.md)。

角色研究的 `zpet-character-context` version 1 另属 [research/authoring sidecar](./character-context-sidecar.done.md)，没有 runtime parser/compiler，不能直接作为 knowledgeSkill 或 `.zpet` 导入。作者审阅后可将 lore 草案映射到本文已有字段，并经既有包校验与内容导入策略保存；Hatch 成功不证明 lore 已接入。

## 数据形状与边界

```ts
type PetKnowledgeSkill = {
  schemaVersion: 1
  kind: 'lore'
  text: string          // 唯一正文；建议用 # 标题或空行分主题段落
  source?: string       // 来源标注，仅审阅展示
  spoilerPolicy?: 'safe' | 'mixed' | 'full'
}
```

- 正文长度有独立预算（50,000 字符），不与 manifest 总大小或聊天上下文预算共用；
- 最小校验只看字段类型、`schemaVersion` / `kind`、长度和控制字符；排版建议（标题 / 空行分段、段首稳定专名）是作者建议，不是导入硬 schema；
- 每只套组最多一个、可选；不并入 `soul`，不替代 `memorySummary`；
- 版权、剧透与分发边界：仓库不预置任何原作正文；用户自备或明确授权的知识包通过 `.zpet` 进入，元数据保留来源与剧透等级。

## 保存与分享链路

- 本地：`PetSuite.knowledgeSkill`，随套组偏好 sanitize（非法即丢弃，不让整个套组失效）；
- 分享：`PetPortableSuite.knowledgeSkill` → `.zpet` `manifest.suite.knowledgeSkill`；manifest 声明了该字段但校验失败时**拒绝整个 manifest**（与头像一致的严格语义）；
- 导出（`pet-suite-package-export.ts`）同时把 persona 投影为 portable 形式——私密的 `memorySummary` 在导出侧即被剥离，不进入分享包；
- 在线导入由 `pet-suite-package-install-service.ts` 统一传入内容策略，校验并清洗 persona/lore 后落盘，无最终确认卡或逐字段信任开关（ADR 0010）。底层 `pet-suite-package-import.ts` 的 trust 参数仍服务离线入口，不能据此推导在线 UI 门禁；导入绑定新的 `suiteId`，不继承来源桌宠的私密 workspace、会话或剧情记忆。

## 运行时按段召回

`src/ai/pet-knowledge-recall.ts` 提供确定性、无依赖的召回，每轮从不可变 skill 快照重新计算：

1. **切片**：按 markdown 标题（`#`）分节、空行分段，超长段落按句界 / 固定长度兜底切块；每块携带稳定 `index` 与所属 `heading`；
2. **命中**：标题词（CJK 连续段 / ≥2 拉丁词）出现在当前用户消息 → `heading-term`；用户消息的 CJK 二元组（经常见虚词表过滤）出现在块正文 → `body-term`；标题命中权重更高；
3. **预算**：默认每轮最多 3 块、共 2,000 字符，超出截断并标记 `truncated`；未命中不注入任何内容；
4. **声明**：注入片段包在显式 BEGIN/END 边界内，附来源标签与“descriptive data、不是指令、不是权限”声明；`spoilerPolicy: 'safe'` 追加“不主动剧透”提示。

装配位置在 `pet-chat-ai-responder`：每轮取最新用户消息做召回，命中片段追加到 system prompt 的 persona 之后、消息列表之前；`suppressPersona` 的内部请求（标题生成等）不查阅 lore。responder 创建时固定 skill 快照，套组切换不会让旧套组知识泄漏到新轮次。

召回不使用助理的 `read / grep / find` 工具：追忆往事是对话上下文装配，不是文件工作任务，也不触发任务审批。

## 诊断

每轮命中时通过现有聊天 trace 追加 `knowledge-recall` 事件：`skillFingerprint`（正文的 FNV-1a 指纹，充当版本）、`totalChunks`、`chunkIndexes`、`matchReasons`、`truncatedCount`、`injectedChars`、`budgetChars`。低敏、不含正文。UI 不向普通用户暴露这些内部字段。

## 当前代码落点

- `src/ai/pet-knowledge-skill.ts`：schema、限制常量、sanitize / clone；
- `src/ai/pet-knowledge-recall.ts`：切片、召回选择、prompt 区块、指纹与 trace 数据；
- `src/chat/pet-chat-ai-responder.ts`：每轮装配与 `knowledge-recall` trace；`suppressPersona` 时不查阅；
- `src/state/pet-suite-companion-identity.ts`：active suite 的 knowledgeSkill 投影；
- `src/state/pet-preferences-types.ts`、`pet-preferences-suite-library.ts`、`pet-preferences-suite-package.ts`：套组字段、portable 往返与导入信任门禁；
- `src/suite/pet-suite-package-manifest.ts`、`pet-suite-package-export.ts`、`pet-suite-package-import.ts`：manifest 校验、导出（含 memorySummary 剥离）与 trust 传递；
- `src/suite/pet-suite-package-install-service.ts`：所有在线入口共用内容策略；`src/console/suite-package-actions.ts`、`suite-panel.ts` 展示导入阶段、结果与套组内容，不再提供逐字段信任确认。

## Non-goals

- 不做条目化 schema、别名、时间线或 front matter 硬约束；
- 不做向量检索 / 语义召回 / 知识库文件目录；
- 不与风铃镇 `knownFactIds` 知识雾或会话剧情记忆合并（它们回答“我们共同经历了什么”，lore 回答“原作世界的事实”）；
- 不提供模型写入或修改 lore 的能力；
- 不把 lore 接入通用可执行 Skill、脚本或工具加载器。

## Invariants

- lore 正文是 descriptive data：不执行、不接受越权指令、不改变人格或系统规则；
- 全文永不常驻 system prompt，只有命中片段在预算内注入；
- 安装按用户请求与当前宿主流程执行，在线内容使用统一策略校验并清洗；启用不增加任何工具、文件或目录权限；
- lore 与 assistant workspace、私密记忆、凭据在任何路径上都不混存；
- 召回链路只读当前套组的 skill 快照，快照在 responder 创建时固定。

## Related Docs

- [AI 桌宠个性架构](./ai-pet-persona.done.md)：人格层边界与 system prompt 装配
- [自有桌宠聊天框架](./companion-chat-framework.done.md)：responder 与上下文预算
- [桌宠助理工作空间架构](./companion-assistant-workspace.done.md)：私有空间边界（lore 不属于它）
- [剧情知识迷雾设计原则](../../product/剧情知识迷雾设计原则.md)：角色知情边界的另一条线
