# AI 可触发动作目录与动态 Tool Call 草案

> 类型：draft
> 创建日期：2026-05-15
> 状态：讨论中
> 背景：动作编辑允许用户自由新增和修改动作组，但当前 AI tool-call 主要依赖静态低风险 `actionToken` allowlist。

## 问题

当前 AI 动作链路适合内置低风险动作，但不完全适合用户自由 authoring。

现状中，LLM 必须通过 `suggest_pet_action` tool/function call 产生受控动作建议。这个工具里的 `actionToken` 是一组静态枚举，例如 `expression-happy`、`expression-sleepy`、`feedback-shy`。这保证了安全边界，但也带来一个产品和架构不一致点：

- 产品上，用户可以新增、删除、重命名或改写非静息动作组；
- 运行时上，这些动作组可以存在并被动作编辑消费；
- AI tool-call 上，LLM 只能选择静态 token，无法稳定触达用户新增的动作组；
- 如果把用户动作组 id 直接开放成任意字符串，又会把 tool-call 变成过宽的运行时入口。

## 目标

- 让 LLM 能触发用户明确允许的自定义动作组；
- 保留“AI 只能建议，应用负责裁决和执行”的安全边界；
- 不要求用户理解 `actionToken`、tool schema、provider payload 或 runtime command；
- 允许用户通过动作名称和语义描述告诉 AI 这个动作适合什么场景；
- 让用户可以改动作组名称，而不破坏执行身份和权限边界。

## 非目标

- 不让 LLM 新增、删除、重命名或修改动作组配置；
- 不让 LLM 传任意 Tauri command、DOM selector、本机路径或素材路径；
- 不把 provider raw tool payload 传给 runtime；
- 不把用户可编辑名称作为唯一执行主键；
- 不要求所有 provider / route 立刻支持动态动作目录。

## 推荐方向

引入 suite-scoped 的 AI 可触发动作目录。

`actionToken` 继续保留为内置稳定 token，用于兼容当前内置低风险动作；新增动作组则通过当前套组内的受控引用触发。LLM 看到的是语义目录，tool-call 返回的是本轮请求可验证的 `actionRef`，应用再把 `actionRef` 映射回真实 `actionGroupId`。

示例目录：

```json
[
  {
    "ref": "action_1",
    "name": "开心转圈",
    "description": "用户开心、庆祝、被夸奖或完成一件事时播放。",
    "stateGroup": "expression",
    "emotionTags": ["happy"]
  },
  {
    "ref": "action_2",
    "name": "困困打哈欠",
    "description": "聊天内容提到疲惫、休息、晚睡或犯困时播放。",
    "stateGroup": "expression",
    "emotionTags": ["sleepy"]
  }
]
```

示例 tool-call：

```json
{
  "actionRef": "action_1",
  "emotion": "happy",
  "confidence": 0.82
}
```

执行时只信任应用侧目录映射：

```ts
type AiCallableActionCatalogEntry = {
  ref: string;
  actionGroupId: string;
  name: string;
  description: string;
  enabledForAi: boolean;
  risk: "low";
  stateGroupId: string;
  emotionTags?: AiPetEmotion[];
  aliases?: string[];
};
```

## 为什么不直接传套组名称

套组名称和动作组名称应该负责语义表达，不应作为权限或执行主键。

当前聊天会话已经有 active suite 上下文，tool-call 不需要再传 suite id 或 suite name。套组名称可以帮助 LLM 理解当前桌宠是谁、风格是什么；动作组名称和 description 可以帮助 LLM 判断何时触发动作。但执行边界应依赖应用生成的受控引用。

这样可以避免：

- 用户改名后旧 tool-call 失效；
- 导入、复制或重命名套组时发生名称碰撞；
- 模型拼错名称、混用同义词或输出同形字符；
- 可编辑字符串被误用为权限边界。

如果需要调试，可以允许 tool-call 带 `actionName` 作为说明字段，但执行只认 `actionRef`。

## 用户编辑入口

AI 触发语义应放在动作编辑 UI 的动作组卡片里，而不是放在全局 AI 设置页。

原因是 description 描述的是“这个动作组什么时候适合出现”，它属于动作组 authoring 的一部分。建议每个动作组卡片新增一块“AI 触发语义”：

- `允许 AI 触发`：开关；
- `触发描述`：textarea，回答“什么时候让 AI 使用这个动作？”；
- `情绪标签`：开心、难过、害羞、疑惑、困倦、中性等 chips；
- `别名`：可选，用于补充用户自然叫法。

内置动作组可以提供默认描述，用户改过后随套组保存、导入和导出。

示例持久化形态：

```ts
type PetActionGroupAiTriggerProfile = {
  enabled: boolean;
  description: string;
  emotionTags: AiPetEmotion[];
  aliases: string[];
};
```

## 运行时边界

推荐把“AI 可调用动作”和 `PetMode` 解耦。

现有静态 `actionToken` 与部分 runtime visual slot / mode 基本同名，这对内置动作足够，但对用户新增动作组不够。长期应让内置 token 成为 alias，真正执行目标是当前 active suite 中通过校验的 action group。

建议执行顺序：

1. Chat / AI gateway 为本次请求构建 active suite 的 AI 可触发动作目录；
2. Tool schema 或 prompt context 暴露 `actionRef` 选择空间和语义描述；
3. LLM 返回 `actionRef` 或内置 `actionToken`；
4. Dispatcher 校验 `actionRef` 是否存在于本次目录、是否启用 AI、是否低风险、是否仍属于当前套组；
5. Runtime adapter 派发 `play-action-group`，目标为解析出的 `actionGroupId`；
6. Runtime 继续按现有调度、持续时间、打断和回退规则执行。

## 需要后续决策

- 动态目录是放进 native provider 的 tool schema enum，还是作为 prompt context 加 `actionRef` 字符串校验；
- Rust native command 如何获得当前 active suite 的 AI 可触发动作目录；
- SDK fallback 和 native tool-call 是否共用同一份 TypeScript 业务 schema；
- 用户新建动作组默认是否允许 AI 触发；
- 是否需要每个 state group 的风险分级，而不是一律 `risk: "low"`；
- 是否给 AI 触发动作增加冷却、频率限制和最近触发记忆；
- 动作组被删除、禁用或导入覆盖时，旧 `actionRef` 如何失效。

## 提升路径

如果该方向确认，应拆分提升到：

- `docs/product/动作编辑产品说明.md`：补充“AI 触发语义”作为动作组可编辑内容；
- `docs/product/AI桌宠聊天产品说明.md`：补充 LLM 可触发当前套组允许的动作目录；
- `docs/architecture/ai/ai-pet-action-intents.done.md`：补充 `actionRef` / catalog 到 `PetActionIntent` 的边界；
- `docs/architecture/runtime/pet-action-authoring-freedom.done.md`：补充用户自定义动作组与 AI trigger binding 的关系；
- `docs/development/`：形成具体实施路线、测试矩阵和迁移计划。
