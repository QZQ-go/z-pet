# 表情动作组基础版设计

> 日期：2026-05-01  
> 状态：approved-for-planning  
> 范围：动作编辑栏目「表情」与 LLM 受控动作组基础版

## 背景

本次需求是在动作编辑中新增一个「表情」栏目。它不是一个绕过运行时的新控制入口，而是文档中由 LLM 通过受控动作意图驱动的低风险动作组。图库中已经存在表情类素材，基础版应优先把这些素材纳入现有动作组、图库与 runtime-facing action 链路，而不是让 LLM 直接写入素材路径、DOM、CSS 或动作组配置。

长期事实来源如下：

- `docs/architecture/runtime/pet-action-group-contract.md` 定义动作组是可选择、可调度、可执行的表演单元；动作编辑只暴露素材、时长、动作模板这些可编辑投影。
- `docs/architecture/ai/ai-pet-action-intents.md` 定义 LLM -> AI Gateway -> `PetActionIntent` -> dispatcher -> scheduler/orchestrator/runtime 的受控链路；LLM 只能建议动作，应用决定是否执行。
- `docs/product/动作编辑产品说明.md` 定义动作编辑是持续编辑当前激活套组动作组表现的主表面。

## 目标

1. 在动作编辑中出现「表情」动作组栏目，内部稳定状态组使用 `expression`，UI 标签显示为「表情」。
2. 基础版提供 5 个图库表情动作组：`expression`（星星眼）、`expression-singing`、`expression-crying`、`expression-angry`、`expression-angry-2`。
3. LLM 通过 `PetActionIntent.actionToken` 指向上述受控表情 token，或通过 `emotion` / `fallbackEmotion` 表达可降级情绪建议。
4. dispatcher 只接受 allowlist 内的动作 token；不可用时降级到 `emotion`，不能失败到未定义状态。
5. 表情素材仍走现有图库 / asset store / appearance slot 解析链路；动作组只引用对应 `visualSlot`，不写死文件路径。

## 非目标

- 不让 LLM 新增、删除、重命名或改写动作组配置。
- 不把 provider 原始 tool/function calling payload 透传给 runtime、动作编辑或套组数据。
- 不新增高风险能力，例如本机文件读写、素材安装、窗口移动或套组配置 patch。
- 不重构 motion lifecycle、runtime renderer 或 scheduler 的边界。
- 不在基础版引入复杂表情编排、概率权重或多图序列。

## 推荐方案

采用「表情状态组 + 5 个受控图库表情动作组 + emotion fallback」方案。

动作编辑层新增或保留 5 个内置动作组，均属于 `expression` 状态组：

```ts
{
  id: "expression",
  behaviorState: "expression",
  visualSlot: "expression",
  name: "星星眼表情组",
  stateGroupName: "表情状态组",
  stateGroupTag: "表情",
  stateGroupRuleSummary: "由 LLM 受控触发，短暂表达后回到静息态。",
}
```

同组还包括 `expression-singing`、`expression-crying`、`expression-angry`、`expression-angry-2`。运行时动作模板层为每个表情槽提供默认 applied action：

```ts
DEFAULT_APPLIED_ACTION_ID_BY_MODE.expression = "expression-pop"
DEFAULT_APPLIED_ACTION_ID_BY_MODE["expression-singing"] = "expression-singing-pop"
DEFAULT_APPLIED_ACTION_ID_BY_MODE["expression-crying"] = "expression-crying-pop"
DEFAULT_APPLIED_ACTION_ID_BY_MODE["expression-angry"] = "expression-angry-pop"
DEFAULT_APPLIED_ACTION_ID_BY_MODE["expression-angry-2"] = "expression-angry-2-pop"
```

dispatcher 层把上述 5 个 `expression*` token 加入低风险 action token allowlist，并继续保留 `happy | sad | shy | confused | sleepy | neutral` 作为 emotion/fallback emotion。这样 LLM 可以稳定请求具体表情动作，应用再根据当前套组、素材可用性和冷却规则决定执行或降级。

## 备选方案与取舍

### 方案 A：表情状态组下的 5 个图库表情动作组（推荐）

- 优点：直接复用图库里已有表情素材；符合现有 action group contract；可直接通过 `PetActionIntent.actionToken` 触发具体表情；用户也能分别替换每个表情素材。
- 缺点：比单一卡片多一些 `PetMode` / `PetVisualSlot` exhaustiveness 工作。

### 方案 B：单一 `expression` 栏目

- 优点：改动面最小。
- 缺点：无法完整利用图库里的多个表情素材，也不能让用户分别编辑唱歌、大哭、生气等表情。

### 方案 C：每个 emotion 一个动作组

- 优点：用户在动作编辑中可以分别编辑 happy/sad/shy 等素材和动作模板。
- 缺点：会显著扩大动作编辑列数和偏好持久化复杂度；也容易让 LLM 看起来能直接控制多个动作组配置，不适合作为基础版。

### 方案 D：只在 dispatcher 层支持 emotion，不增加动作编辑栏目

- 优点：实现最少。
- 缺点：不满足“新增动作编辑栏目【表情】”的产品要求；用户无法在动作编辑中查看或替换表情素材。

## 数据流

```text
LLM / classifier / structured output
  -> AI Gateway
  -> PetActionIntent(actionToken?: "expression-singing", emotion?: ...)
  -> Pet Action Dispatcher(allowlist + fallback)
  -> Chat Action Runtime Adapter
  -> Runtime command play-action-group
  -> Runtime mode "expression-singing"
  -> Image Manager resolves visualSlot "expression-singing"
  -> Gallery / asset store supplied image source
```

动作编辑的保存路径仍是现有偏好结构：`actionGroupSettings[slot]` 保存 duration/template 选择；`appearanceSources[slot]` 或 slot binding 保存素材替换结果。基础版不新增独立持久化 schema。

## UI 行为

- 动作编辑列表中，「表情」应位于用户反馈组之后、工作组之前。
- 卡片名称显示「星星眼表情组」「唱歌表情组」「大哭表情组」「生气表情组」「生气-2 表情组」。
- 状态组显示「表情状态组」/「表情」。
- 规则摘要显示「由 LLM 受控触发，短暂表达后回到静息态。」
- 用户可以替换动作素材、调整持续时间、切换动作模板。
- 用户不能在基础版下新增自定义表情动作组；新增动作组继续只开放在当前已批准的自由活动范围内。

## 运行时和降级规则

- `expression` / `expression-singing` / `expression-crying` / `expression-angry` / `expression-angry-2` 是低风险动作 token，可由聊天自动建议，但仍需 dispatcher allowlist 和未来冷却规则。
- 如果请求的表情 token 当前不可用，且 intent 带有 `fallbackEmotion` 或 `emotion`，dispatcher 返回 `fallback-emotion`。
- 如果既没有可用 action token，也没有合法 emotion，dispatcher 拒绝该 intent。
- 表情动作结束后应回到静息主线，而不是串到另一个临时态。

## 测试要求

至少覆盖：

1. `pet-action-editor-model.test.ts`
   - 5 个 expression action group 都能解析到对应 `visualSlot`。
   - 默认扁平 action group 顺序包含 5 个 expression 组，且位于反馈组之后、工作组之前。
   - summary 中包含 `stateGroupId: "expression"`、`stateGroupTag: "表情"`。

2. `pet-applied-actions.test.ts`
   - 5 个 expression mode 都有对应默认 applied action。
   - `getAppliedPetActionsForMode("expression-singing")` 包含 slot-local action，并保留 idle fallback。

3. `pet-action-dispatcher.test.ts`
   - 5 个 expression action token 都被接受。
   - 表情 token 不可用时回退到合法 emotion。
   - 非 allowlist token 被拒绝。

4. appearance / preferences 相关测试
   - 默认 appearance config 包含 5 个 expression asset 和 slot binding。
   - 偏好持久化 / sanitize / suite manifest 不会丢弃 expression 设置。

5. runtime / adapter 相关测试
   - chat action runtime adapter 只把 accepted action suggestion 转换为 `play-action-group` runtime command。
   - runtime 收到 `play-action-group` 后进入对应 expression mode，播放对应 applied action，并在短暂表现后回到 idle。

## 风险与约束

- 当前仓库中已有多处未提交源码改动，实施时必须先确认这些改动是否已经部分完成本设计，避免覆盖他人工作。
- `PetVisualSlot` 当前等价于 `PetMode`；新增 5 个 expression slot 必须在所有 `PetMode` 相关 exhaustiveness 位置闭合。
- 表情素材来自图库，但动作组不应直接依赖具体文件名；必须通过 asset id / slot binding / installed asset 解析。
- 不应把 `emotion` token 与 `actionToken` 混为同一字段：`actionToken` 表示受控动作候选，`emotion` 表示可降级情绪语义。

## 验收标准

- 动作编辑 UI/model 中存在 5 个「表情」动作组，并能展示基础素材、时长和动作模板投影。
- LLM 相关动作意图可以通过 expression action token 或 emotion fallback 进入 dispatcher，并通过 adapter 转成 runtime command。
- 缺素材或 token 不可用时不会崩溃，按 emotion fallback 或 reject 规则收敛。
- `npm test` 和 `npm run build` 通过。

## Spec 自检

- 无未决事项或待补内容。
- 设计只覆盖基础版「表情」动作组，不扩展到高风险 agent 能力。
- 与 action group contract 的素材/时长/动作模板投影边界一致。
- 与 AI action intent 文档的“AI 建议、应用裁决”规则一致。
