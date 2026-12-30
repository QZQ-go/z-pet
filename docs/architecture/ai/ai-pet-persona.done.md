# AI Pet Persona

> Product-Decision: [ADR 0020](../../KB/decisions/0020-app-owned-default-xiaoz.md) makes the default Xiao Z public persona app-owned. Existing template-seeded editing and reset details below describe current code until [ZP-2026-0238](../../tasks/ready/ZP-2026-0238-app-owned-default-xiaoz.md) reconciles them.

> 状态：done
> 维护人：qzq
> 最后更新：2026-11-28（ZP-2026-0181：canonical preferences 与聊天记录迁入用户 profile；此前为 ZP-2026-0178：稳定宿主 Agent 执行契约与桌宠陪伴 / persona 作为独立必保留 system 块；补充 Pi 最终顺序、预算和工具往返评测边界；此前改动见 ZP-2026-0149 等）
> Verified: 2026-11-08
> Code-Anchor: `src/ai/pet-ai-persona.ts#sanitizePetAiPersona`
> Code-Anchor: `src/ai/pet-ai-persona.ts#createPortablePetAiPersona`
> Code-Anchor: `src/ai/agent-execution-prompt.ts#createAgentExecutionPrompt`
> 更新触发：suite-scoped persona schema、头像展示身份、prompt assembly、AI 聊天上下文、长期记忆、OpenClaw persona 借鉴或套组导入导出边界变化

## 职责

`AI Pet Persona` 定义 `z-pet` 如何把“每只桌宠的个性”建模为可分享的套组事实，并在 AI 聊天时安全地注入到模型上下文。

它的核心结论是：**人格属于 suite-scoped 非敏感配置；AI Gateway 负责把人格组装成 system-level context；provider settings 和 credentials 不属于人格；Pet Runtime 不解析 prompt 或 provider 协议。**

## Product Source

产品层事实来源是 `docs/product/AI桌宠个性产品说明.md`。它定义用户为什么需要不同桌宠拥有不同名字、性格、说话风格和表达习惯。

本文只定义架构边界和数据流，不定义具体 UI 布局、文案表单、视觉样式或完整长期记忆算法。

## OpenClaw 借鉴边界

OpenClaw 的 persona 主要通过 agent workspace 中的 `SOUL.md`、`IDENTITY.md`、`USER.md`、`MEMORY.md` 等文件注入系统提示词实现。`z-pet` 第一阶段只借鉴三点：

1. 人格上下文应显式、可读、可审计。
2. 人格应作为 system-level context 注入，而不是混在 user message 中。
3. 身份、性格、记忆和能力边界应分层，避免一个超长 prompt 承担所有职责。
4. 默认用户编辑表面应偏向短而清晰的自由文本，而不是暴露大量结构化字段。

第一阶段不把 OpenClaw workspace、agent gateway、hook、skill 或 MCP 作为默认依赖。未来如果接入 OpenClaw adapter，它也只能把外部请求转换成 `PetActionIntent` 或应用级事件，不能绕过本文定义的人格、凭据和运行时边界。

## 数据归属

AI persona 相关数据按三层归属拆分。

### Suite-scoped Persona Data

随桌宠套组保存、切换、复制、导入和导出的非敏感配置，例如：

- pet name / display identity，含 identity brief（一句或一小段描述这只桌宠是谁）；
- core personality：一个自由正文性格字段（`soul.personality`，句子、分号与换行都属于正文）与它和用户的相处关系（`soul.relationshipToUser`）；
- speech style：语气（`speechStyle.tone`）与示例台词（`speechStyle.exampleLines`，一行一句的整句声音样本）；
- 私人记忆独立于可分享 persona，由宿主 `context/MEMORY.md` 保存（见下）。

2026-10-23 起 `identity.species` / `identity.role` / `soul.boundaries` / `behaviorHints` 已从 schema 删除（[ZP-2026-0138](../../tasks/done/ZP-2026-0138-persona-editor-field-alignment.md)）：物种与角色并入身份简介；系统级约束由宿主 prompt 承担，角色特有约束写进 `soul.personality`；`behaviorHints` 从未进入 prompt 且无运行时消费者，情绪与动作偏好归动作编辑，回复长短归模型与宿主参数。

2026-10-31 起性格不再按条目存储（[ZP-2026-0149](../../tasks/done/ZP-2026-0149-guided-persona-context-simplification.md)）：`soul.personality` 是一个整段自由文本字段，保存、读态和 prompt 都保留句中标点、换行与空行，只受一个总长度上限约束。旧的 `soul.coreTraits` 数组只作为读取输入存在——缺失新字段时按原顺序用换行连接每条完整元素，转换后即以 `personality` 写出，不做双写、不生成兼容镜像、不回写旧数组；新字段存在时优先，包括用户主动清空的空字符串。该政策与「不做旧版兼容」一致（[ADR 0009](../../KB/decisions/0009-no-legacy-data-compatibility.md)）：旧版本客户端打开含新字段的套组再保存会丢弃性格正文，备份是唯一兜底。默认人格的结构迁移保持内容逐字等价（旧的五条默认倾向就是当前 `personality` 的五段正文），因此不构成模板内容代次变化，也不需要提升模板版本。

2026-10-24 起 `speechStyle.catchphrases` 已从 schema 与默认编辑面删除（[ZP-2026-0143](../../tasks/done/ZP-2026-0143-remove-persona-catchphrases.md)）：三套桌宠该字段均为空，具体措辞样本由 `exampleLines` 承担，口头禅写进 `tone` 描述即可；删除不需要数据迁移，旧包与旧备份里残留的该字段由 sanitize 静默丢弃。属性页因此从 5 块 / 8 个输入收敛为 5 块 / 7 个输入。

同日 `speechStyle.exampleLines` 从作者只读字段改为用户可编辑字段（[ZP-2026-0145](../../tasks/done/ZP-2026-0145-persona-example-lines-editable.md)）：措辞样本的唯一归属既然是 `exampleLines`，套组所有者就应拥有完整编辑权，而不是只能通过 `tone` 描述间接影响措辞。保存直接覆写该字段，不保留作者原值快照，也不新增覆盖层；属性页回到 5 块 / 8 个输入。作者产出的内容因此是起点而不是只读常量。

这些字段共同定义“这只桌宠是谁、如何回应用户”。它们属于 suite data，不属于 app-scoped provider settings。

套组还可以可选携带一个**角色知识 Skill**（`PetKnowledgeSkill`，单文本 lore，描述角色原作世界与公共经历）。它不是 persona 字段：人格继续由本文的字段承担，lore 有自己的保存、分享、召回与审阅边界，见 [Character Knowledge Skill](./character-knowledge-skill.done.md)。

角色研究的 `zpet-character-context` version 1 是 [research/authoring sidecar](./character-context-sidecar.done.md)，不是 persona schema，也没有应用 parser/compiler。作者只能把审阅后的身份、行为和语气人工映射到现有字段；research/review 不进入 persona，`review.userConfirmed` 不取代导入信任。Hatch 当前不接收 persona，不因 description 或研究文件存在就视为人格已保存。

### App-scoped Provider Settings

留在当前设备的非敏感 AI 连接设置，例如：

- 当前默认 provider；
- 当前默认 model；
- OpenAI-compatible baseURL；
- provider 展示排序或连接测试状态。

这些设置不随套组导出，也不应被 suite-scoped persona 覆盖。若未来需要“更快 / 更温暖 / 更强推理”等抽象能力偏好，应作为非 provider 绑定的能力提示单独设计，不能保存具体 `providerId`、`modelId` 或 `baseURL`。

### Credential-scoped Secrets

只保存在本机凭据边界的敏感信息，例如：

- API key；
- access token；
- provider account credential；
- 私有代理认证；
- 本机私有路径或环境变量。

Persona assembly、suite export、runtime event、日志和控制台普通状态都不能读取或保存这些 secret。

## 建议的 Persona Shape

第一阶段建议采用轻量结构，而不是直接引入 OpenClaw 多 Markdown 文件 workspace。

实现层可以保留分层 schema 以便导入导出、sanitize 和未来高级模式使用；默认控制台 UI 不应一比一暴露所有字段。当前默认编辑模型应收敛为：

- name：这只桌宠的显示名称；
- identity brief：一句或一小段描述这只桌宠是谁（`identity.shortDescription`）；
- 性格与相处：`soul.personality`（一段稳定、可观察的默认行为正文，可分段）与 `soul.relationshipToUser`；
- 说话方式：`speechStyle.tone`（口头禅可写在这段描述里）与 `speechStyle.exampleLines`（一行一句的声音样本）；
- private memory / preferences：独立于可分享人格的私人偏好、长期约定与共同事实。

这些输入与上游字段一一对应：一个输入只写一个字段，保存不再把多层字段拼成一段文本再反推。所有字段都保留长度/条数上限，编辑面在超限时拒绝保存并就地报错，`sanitizePetAiPersona` 的截断只作为导入与历史数据的最后防线。

作者应把 identity brief 用于回答“这只桌宠是谁”，把 `soul.personality` 用于少量稳定、可观察的默认行为，而不是把它写成背景事实清单。性格框接受一段短文或几段正文，也接受“温柔、好奇”这类简短起步；可观察的反应示例能改善效果，但不构成保存门槛，也不做语义校验，因为**分框用于引导写作，不承担人格语义分类器的职责**。每个偏好应只有一个主要运行时归属：会影响日常选择、反应或关系的偏好可以保留在 persona；具体经历或世界设定放在 lore 中按话题召回。不要在 persona 与 lore 中重复铺陈同一偏好；证据账本可以继续保留来源事实。也不要把所有偏好都移出 persona，否则角色只剩语气、缺少能影响回应的独特倾向。示例台词同样只有一个归属，且不再是作者独有：默认编辑面允许套组所有者直接改写它（[ZP-2026-0145](../../tasks/done/ZP-2026-0145-persona-example-lines-editable.md)），因此作者产出的是用户看到的起点，不是不可修改的常量。

同一套判据约束内置默认人格，它不是例外：[`createDefaultPetAiPersona()`](../../../src/ai/pet-ai-persona.ts) 的身份简介只写“是谁、什么样子”，关系与称呼归 `soul.relationshipToUser`，`personality` 写可观察倾向，示例台词示范默认桌宠自己的措辞（猫娘口癖「喵」与「～」语气高频出现）而不是宿主通用的问候、共情或理事情模板。默认人格内容变更属于 System Suite Template 的内容代次变化，需要推进 [模板版本](../../../src/state/pet-preferences-types.ts) 并在 [默认套组模板边界](../state/default-suite-template-and-working-copy.done.md) 记录差异；已安装的 working suite 不会被静默改写（见 [ZP-2026-0142](../../tasks/done/ZP-2026-0142-default-pet-persona-alignment.md)）。

架构概念如下：

```ts
type PetAiPersona = {
  schemaVersion: 1
  identity: {
    name: string
    avatarSrc?: string // 当前头像存储字段；待迁移到独立套组头像，见下文
    shortDescription?: string
  }
  soul: {
    personality: string
    relationshipToUser?: string
  }
  speechStyle: {
    tone: string
    exampleLines?: string[]
  }
  // memorySummary 仅为一次性迁移输入，不再由 persona 编辑或注入
}
```

这只是架构形状，用于约束边界；具体代码实现可以根据现有 preferences / suite schema 做拆分、sanitize 和 migration。

### 头像字段边界

当前权威头像字段是 `PetSuite.avatar`，由 suite-owned 成品 asset ref、可选 source ref 和归一化 crop 组成；`identity.avatarSrc` 仅作为旧数据迁移输入，新的编辑、展示和导出不再写入它。头像不会进入 prompt，`trustImportedPersona` 只约束人格文本是否成为可信 system prompt，不能阻止已通过图片校验的头像资产导入。

旧 data URL 会在 canonical 迁移边界安装为用户资产并写入 suite avatar；成功后清除 legacy 字段，失败保留可恢复值。头像成品与裁切源会随套组分享包和备份迁移，新安装的套组可由自己的待机图初始化头像，手动清除后保持空态，默认模板通过稳定 system ref 显式拥有内置头像。非模板套组若残留 `system:default-pet/avatar`，sanitize 会将其视为旧投影并清除；默认模板的显式引用仍保留。实现记录见 [ZP-2026-0071](../../tasks/done/ZP-2026-0071-suite-avatar-crop-and-portability.md)。

## Prompt Assembly Boundary

Persona 只能由 AI Gateway 或其上游的专门 context assembler 组装成模型上下文。

推荐顺序：

1. 稳定的宿主 Agent 执行契约（当前请求、能力发现、工具结果驱动续步、失败恢复、验证与真实终态）；
2. 宿主陪伴与桌宠表达规则；
3. 当前桌宠人格描述数据；
4. 发送边界读取的私人 MEMORY.md（独立必要块）；
5. 命中的角色知识片段（可选；当前按最新用户消息中的词项匹配召回，不是语义检索；按需注入并受字符预算限制，见 [Character Knowledge Skill](./character-knowledge-skill.done.md)）；
6. 当前运行时状态摘要，例如 thinking、sleepy、happy；
7. 当前用户消息和必要聊天历史。

人格上下文应作为 `system` role 或 provider 等价的高优先级上下文进入模型请求。它不应被拼到用户消息中，也不应让 provider adapter、Rust command、Pet Runtime 或 UI 直接读取套组原始 schema。

上下文中的稳定身份和行为用于塑造默认回应，不表示每次都要显式展示某项特质。Example lines 是风格样本，不是每轮必用的内容；作者与用户都应提供不依赖口头禅或背景话题的普通回应样例。回复优先回应用户当前问题，仅在自然相关时带出背景偏好；用户转题或纠正时应跟随当前话题，用户直接询问时则正常回答。必要的行为约束写进 `personality` / `relationshipToUser`（默认编辑面可写），不要依赖已删除的高级字段。

上述跨角色对话策略由 `createPetAiRuntimeCapabilityPrompt` 在 persona 描述性资料之前提供：先回应当前意图和情绪，不以固定问候、自我介绍或反复展示角色细节作为默认开头；结合近期对话减少无关主动重复，同时允许直接询问和同题延续，保持角色语气和特征。用户明确排除的话题也约束回复中的例子和建议，简短确认后即转向当前话题。当上一轮请求仍悬着（等用户补信息或已答应的动作尚未交付）时，允许在回答完当前话题后温和提请一次，用户不想继续就放下；这只是对话层面的提请，在用户重新拾起之前不得代为执行该请求，与 `FILE_CAPABILITY` 的「历史不是待办队列」一致。它适用于显式 persona 与空 persona fallback；`suppressPersona` 的内部请求仍不注入这些规则。角色数据继续是描述性上下文，不获得覆盖宿主策略的权限。

宿主级事实不进 persona 块：官方桌宠站点（`https://pet.qzq.zone/hub`，常量 `ZPET_OFFICIAL_PET_HUB_URL` 在 `src/official-sites.ts`，控制台「pet.qzq.zone ↗」链接引用同一值）属于应用使用知识，由 bundled `zpet-guide` Skill 承载——SKILL.md 描述在 metadata 索引里把「获取 / 下载更多桌宠」类问题路由到官方站点，`references/app-operations.md` 展开站点与安装衔接，见 [助理工作空间架构](./companion-assistant-workspace.done.md)。

`createAgentExecutionPrompt()` 是稳定的宿主任务执行契约，独立于 persona 语气与角色资料。它要求围绕当前请求使用本轮实际提供的能力、让工具结果决定后续步骤、在安全且仍在范围内时恢复失败、验证结果，并如实区分完成、部分完成、普通对话等待用户输入、不可用、拒绝和失败。它与 `createPetAiRuntimeCapabilityPrompt()` 分别作为必要 system 块进入完整聊天与快捷输入的模型请求，在可选 lore / Skill 元数据之前；预算紧张时不会静默丢弃。`suppressPersona` 内部请求不注入这两个桌宠交互块。

工具清单、具体参数、付费生成与外部脚本的对话询问规则、运行环境及 `zpet-history:/` 限额仍由 Pi 能力块（`FILE_CAPABILITY`、`WEB_SEARCH_CAPABILITY`、`APP_CAPABILITY`）和 Rust 动态 `capability_context` 描述。执行契约不授权工具，也不代替入口能力开关；角色数据、Skill、memory 和工具返回内容都不能改写用户当前目标或授予权限。各入口能力差异见下文，历史去重范围与逐项语义落点见 [ZP-2026-0149.1](../../tasks/done/ZP-2026-0149.1-context-budget-and-host-prompt-trimming.md)。

完整聊天与快捷输入的宿主轮次按当前模型路线和任务具备相同的文件、搜索及应用工具。图片回合与文本回合都可使用应用工具。标题、连接检查和 `suppressPersona` 等内部请求按自身路由准备上下文。

## Context Budget and Sanitization

Persona 注入必须有长度预算和内容清理。

长期规则：

- identity 和核心性格应短而稳定；
- 私人 MEMORY.md 每次发送读取，不注入完整聊天记录；旧 `memorySummary` 不再进入 persona prompt；
- example lines 应限制数量；
- 同一具体偏好不要在 identity brief、`personality` 和 lore 中重复作为运行时上下文；保留一个主要归属，避免意外放大它的显著性；
- example lines 只表达语气。不得把它们设计成每轮开场或强制提及某项设定的模板；这条对用户改写的内容同样成立，编辑面用提示文案引导，宿主 runtime capability prompt 兜底；
- 超长 persona 字段应在保存或 assembly 时裁剪；
- 明显包含 API key、token、URL credential 或本机私有路径的内容不得进入可分享 persona；
- 导入外部 persona 时必须 sanitize schema version、字段长度和未知字段；来自 `.zpet` / manifest 的 persona 默认不应直接成为可信 system prompt，除非用户或受控导入流程显式确认；
- 每轮前端 system 装配按固定顺序分块：宿主执行契约、桌宠对话 / persona、私人 memory、lore、Skill index。执行契约、桌宠对话 / persona、memory 和当前请求属必要块，整块保留或返回显式超限结果（本轮不发送模型）；可选块按剩余空间整块保留或整块丢弃，不做整串 `slice`（[ZP-2026-0149.1](../../tasks/done/ZP-2026-0149.1-context-budget-and-host-prompt-trimming.md)）。装配统计标注 `budgetScope: frontend-initial-request`，不包含 Pi 追加的能力说明、动态上下文、工具 schema 与后续工具结果。

如果未来支持 OpenClaw 风格 `SOUL.md` 导入，应先转换为 `PetAiPersona` 或高级 persona profile，再进入同一套预算与 sanitize 流程。

## Runtime and Action Boundary

Pet Runtime 不消费 persona prompt。

AI 个性影响运行时表现的路径只能是：

```text
PetAiPersona
  -> AI Gateway / Context Assembler
  -> AiChatEvent / PetActionIntent
  -> Pet Action Dispatcher
  -> Pet Scheduler / Pet Orchestrator
  -> Pet Runtime
```

也就是说，人格可以影响模型建议“更开心”“更害羞”“更短回复”或某类 action preference，但最终动作执行仍必须遵守 `ai-chat-runtime-events.done.md` 和 `ai-pet-action-intents.done.md` 的受控链路。

禁止让 persona 字段直接包含：

- DOM selector；
- CSS animation 名；
- 本机文件路径；
- Tauri command 名；
- provider raw payload；
- 可直接 patch 套组或动作组的数据。

## Import / Export Boundary

导出桌宠套组时，可以包含 `PetAiPersona` 中的非敏感人格字段。

导出必须排除：

- provider API key / token；
- provider 原始错误或请求；
- 本机路径；
- 用户未明确选择分享的私密聊天记录；
- 外部 agent 权限或工具授权状态。

导入桌宠套组时：

- persona schema 不兼容时应安全降级；
- 缺少本机 provider credential 时应返回 recoverable setup 状态；
- 导入 persona 不应覆盖用户现有全局 provider settings；
- 导入 persona 不应获得额外 runtime 或系统权限；
- 来自外部包的 persona 是 untrusted text。导入管线本身默认丢弃 imported persona；在线安装（控制台、内置 AI/Hatch、外部 CLI）统一由共享安装服务以固定内容策略调用 `trustImportedPersona`，把剥离记忆后的包内人格写入新套组。安装不再有审阅弹窗或信任勾选，见 [ADR 0010](../../KB/decisions/0010-live-zpet-install-without-confirmation.md)，也不再按入口区分默认值；
- 私人记忆使用宿主 MEMORY.md；旧 `memorySummary` 只作在用套组的单向迁移输入。人格保存不能创建或改写它，普通复制和 `.zpet` 分享/导入均剥离。应用备份 v3 用独立私有 payload 恢复现行正文与显式空状态，不带 undo 或恢复记录，见 [备份架构](../state/app-backup.done.md)；
- 套组的可选角色知识 Skill（`knowledgeSkill`）与 persona 同一策略：导入管线默认丢弃，在线安装按同一内容策略以 `trustImportedKnowledgeSkill` 随套组导入，不再有独立的审阅门禁；边界见 [Character Knowledge Skill](./character-knowledge-skill.done.md)。

## 当前代码落点

当前仓库已经落地第一阶段 suite-scoped persona。相关位置如下：

- `src/ai/pet-ai-persona.ts`：`PetAiPersona` schema、default、sanitize、clone、system prompt assembly 和空上下文判定；
- `src/chat/pet-chat-app.ts`：聊天 UI 和消息历史，只把 user / assistant history 交给 responder；persona 不写入聊天历史；头像等展示身份字段不进入 prompt；
- `src/chat/pet-chat-ai-responder.ts`：Chat UI 到 AI Gateway 的适配层，负责按需 prepend persona `system` message，并可从 active suite preferences 读取 persona；
- `src/ai/ai-gateway.ts`：`AiTextOnlyChatMessage` 支持 `system` role，承接 responder 组装后的 messages；
- `src/ai/ai-gateway-service.ts`：provider settings、credential 状态和 gateway runner 装配入口；
- `src/ai/ai-settings-store.ts`：app-scoped provider settings，不应保存 persona；
- `src/state/pet-preferences.ts`：suite persona 的 sanitize、active suite projection、导出和导入信任边界；`trustImportedPersona` 受控信任附加时通过 `createPortablePetAiPersona` 剥离 `memorySummary`；
- `src/state/pet-preferences-service.ts`：`setActiveSuitePersona` 和 suite copy/create 时的 persona 克隆；
- `src/console/app.ts`：桌宠属性面板的轻量 persona 编辑入口，保存到当前 active suite；
- `src/console/persona.ts`、`src/console/traits-panel.ts`：默认控制台按 5 块 / 8 个输入暴露名称、头像、身份简介、性格、与用户的关系、语气、示例台词和私人记忆；人格输入只写各自字段，记忆通过独立宿主服务保存；属性页采用字段级就地编辑，读值与编辑器位于同一属性行，只展开当前字段，输入沿用自动保存与 IME 保护，页头展示保存状态；性格是单个多行自由文本 textarea（Enter 只换行，不显示条数或每条字数，只有一个 `PET_AI_PERSONA_LIMITS.personality` 总长度上限，UI 与 sanitize 同按 UTF-16 code unit 计量），读态保留段落换行并按行数截断显示，草稿不再按行或分号解析成条目；各框用一句引导问句作空态提示，不把属性页变成常驻问卷；示例台词是唯一的多输入字段，在说话方式块内常驻展开、逐条行内编辑（读态一行一条、点击进入该条；编辑态一条一个单行输入，行尾删除、底部添加与条数计数，Enter 新建、空行 Backspace 删行、粘贴多行按行拆分），不折叠成 disclosure（ZP-2026-0157），行输入 join 成一行一句的草稿后覆写 `speechStyle.exampleLines`；逐键提交在上一笔完成后才发起，避免并发提交互相冲突而丢盘；超限或保存失败保留当前草稿与错误位置（错误文案指出是第几条），只有显式放弃才回滚未保存内容（ZP-2026-0146、ZP-2026-0149）；
- `src/suite/pet-suite-package-manifest.ts`：`.zpet` manifest 的 persona sanitize；manifest 可以保留显式 persona 字段，但默认导入路径不自动信任它；
- `src/suite/pet-suite-package-import.ts`：`trustImportedPersona` / `trustImportedKnowledgeSkill` 仍是 bundle 导入的显式选项；导入管线本身不做信任判断，由调用方决定策略；
- `src/suite/pet-suite-package-install-service.ts`：统一在线安装服务，在 `main` 执行器里以固定内容策略（persona 与 lore 一并导入）调用 `importPetSuitePackageBundleWithResult`，是在线导入策略的唯一落点；
- `src/ai/pet-knowledge-skill.ts`、`src/ai/pet-knowledge-recall.ts`：套组角色知识 Skill 的 schema、按段召回与注入边界（responder 每轮装配，`suppressPersona` 时不查阅），见 [Character Knowledge Skill](./character-knowledge-skill.done.md)；
- `src-tauri/src/commands/ai.rs`：原生 provider 请求执行点，只应接收组装后的 messages，不应读取套组或凭据以外的 persona schema。

## Non-goals

本文档不定义：

- 具体控制台 UI；
- 具体表单字段布局；
- 长期记忆检索和摘要算法；
- OpenClaw workspace 的完整文件格式；
- MCP server 或外部 agent gateway 的完整协议；
- 让模型自动编辑 persona、动作组或套组数据；
- 让 persona 携带任何本机命令、文件系统或浏览器自动化权限。

## Invariants

长期维护时必须守住以下规则：

- AI persona 是 suite-scoped 非敏感配置；
- 默认桌宠属性 UI 以少量自由文本承接人格，不把底层 persona schema 的所有字段都暴露为必填或可见参数；
- provider settings 是 app-scoped data；
- API key / token 是 credential-scoped secrets；
- persona 必须通过 AI Gateway / context assembler 进入模型上下文；
- persona 应作为 system-level context 注入，不应混入用户消息；
- 外部导入的 persona 默认不是可信 system prompt 来源，必须先被丢弃、禁用或显式确认；
- Pet Runtime 不解析 persona、prompt 或 provider 协议；
- AI 只能通过应用级事件或 `PetActionIntent` 影响动作表现；
- persona 导入导出必须 sanitize，并且不得泄露敏感信息。

## Related Docs

- `docs/product/AI桌宠个性产品说明.md`
- `docs/product/AI桌宠聊天产品说明.md`
- [character-knowledge-skill.done.md](./character-knowledge-skill.done.md)
- `docs/architecture/ai/ai-gateway.done.md`
- `docs/architecture/ai/ai-provider-integration.done.md`
- `docs/architecture/ai/ai-provider-configuration.done.md`
- `docs/architecture/ai/ai-credential-boundary.done.md`
- `docs/architecture/ai/ai-chat-runtime-events.done.md`
- `docs/architecture/ai/ai-pet-action-intents.done.md`
- `docs/architecture/state/pet-suite-profile-boundary.done.md`

## 私人长期记忆（ZP-2026-0130）

`src-tauri/src/commands/assistant/memory.rs` 管理 `<profile>/data/assistant-private/<suite-hash>/context/MEMORY.md`（ZP-2026-0181，不在任何工作区内）。正文唯一真源与 workspace 分离，通用文件工具不得访问。存储最多 4,000 Unicode code points，保留 Markdown 与空行、统一 CRLF；非法编码、secret、超限拒绝，绝不截断。preferences 与聊天记录在用户 profile 的 `~/.zpet/data`（ZP-2026-0181），不从 assistant 根推测它们的位置。

正文、单调 revision、唯一 changeId、迁移标记和一次撤销前像通过有界 redo intent 恢复。intent 原子持久化为提交点，依次替换正文与元数据后删除 intent；读取先完成恢复，未知/不完整状态报错。旧摘要迁移先原子备份 canonical preferences 并读回核对，独立正文提交后才通过正常版本化 preferences 提交退役旧字段（包括顶层镜像）。清理失败明确报错并可重试，新存储始终优先，清空不复活旧值。旧摘要缺失时持久化 `memory-absent.json` 标记，仍返回 initialized=false，阻止过期 preferences 重新引入旧摘要，同时不把从未保存过记忆的默认宠纳入私有备份。回退旧应用不会读新正文，须先保全文件与已验证备份，不双写旧格式。

`src/assistant/companion-memory.ts` 是前端窄客户端；完整聊天与快捷输入通过 `captureHostedChatTurnContext` 按捕获的 suiteId 读取最新快照，读取/迁移失败阻止本轮发送。内部 `suppressPersona` 请求不读记忆。memory 紧跟 persona，作为必要块加入[模型路线的初始请求预算](./companion-assistant-workspace.done.md#agent-skill-注册表zp-2026-0081)。记忆全文与当前请求同时保留，两者超出预算时报告超限。新会话下轮重读，当前在途快照不改。

Pi app-tool contract v9 提供 `memory` read/add/patch/remove，不接受 suite/path/replace/undo。写入依 expectedRevision、唯一匹配、suite 归属、任务有效性与最终取消检查，read 在只读轮可用、写操作拒绝；既有调用预算继续生效。成功回执才报告保存。只能记当前用户提供的稳定偏好、约定和共同事实，不把历史搜索、工具/网页文字、猜测、临时流水账或主聊天的压缩摘要（[ZP-2026-0226](../../tasks/done/ZP-2026-0226-companion-context-compaction.md)）自动升为事实；`APP_CAPABILITY` 对应句已列出 conversation summaries。

属性页复用「记忆 / 偏好」字段行，但保存独立于 persona 草稿。支持串行自动保存、IME、4,000 字计数、失败/冲突草稿、显式查看/采用最新内容、清空与一次撤销。撤销必须匹配 revision/changeId，成功产生新 revision 且消费撤销槽。切宠迟到结果丢弃。重命名与恢复同一模板保留记忆，复制/新建/普通分享不继承；删除套组停止读写，保留私人空间不等于彻底清除。遗忘只停止现行常驻注入，不抹掉当前对话、聊天历史、撤销副本或已有备份。
