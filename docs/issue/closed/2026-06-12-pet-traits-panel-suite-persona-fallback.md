# Pet Traits Panel Suite Persona Fallback Issue

> 状态：closed（已修复；2026-06-12；已按“缺显式 persona 回落空”修复投影与保存链路）
> 日期：2026-06-12
> 关联产品 / 架构 / 设计：`docs/product/桌宠套组产品说明.md`、`docs/product/AI桌宠个性产品说明.md`、`docs/architecture/state/pet-suite-profile-boundary.done.md`、`docs/architecture/ai/ai-pet-persona.done.md`、`docs/design/control-console-ui-design.md`
> 触发场景：用户切换到 `Q版流萤` 套组后，控制台 `桌宠属性` 面板仍显示默认 `猫娘小Z` 的名称、头像和灵魂设定

## 现象

用户已经使用流萤套组时，控制台 `桌宠属性` 仍展示默认猫娘小Z那套属性。

直观表现包括：

- 属性面板名称仍是 `猫娘小Z`；
- 头像仍是默认猫娘头像；
- 身份简介和灵魂设定仍是默认猫娘描述；
- 用户会自然理解为“桌宠属性没有跟当前桌宠套组走”。

## 产品预期

这不是预期产品行为。

长期产品和架构文档已经明确：桌宠套组是一只完整桌宠，应该承接“这只桌宠是谁、长什么样、怎么动、如何表达个性”。因此名称、头像、展示身份、非敏感 persona / prompt / 偏好等都属于 suite-scoped data，应随当前 active suite 切换。

控制台 `桌宠属性` 面板应编辑当前 active suite 的 persona，而不是固定默认套组或全局猫娘 persona。

## 当前代码观察

初步排查显示，属性面板本身已经通过 `preferences.aiPersona` 读取当前投影，并通过 `setActiveSuitePersona()` 保存到 active suite：

- `src/console/preferences-projection.ts`
- `src/console/persona.ts`
- `src/console/traits-panel.ts`
- `src/state/pet-preferences-service.ts`

问题更可能出在 active suite 缺少显式 persona 时的 fallback：

- `src/state/pet-preferences-projection.ts` 会把 active suite 的 `aiPersona` 投影到顶层 `preferences.aiPersona`；
- `src/state/pet-preferences-suite-library.ts` / sanitize 链路在 suite 缺少 `aiPersona` 时会回填默认 `createDefaultPetAiPersona()`；
- `src/suite/pet-firefly-suite-import.ts` 创建 `Q版流萤` suite 时写入了外观素材、gallery 和基础套组字段，但没有写入 suite-scoped `aiPersona`。

结果是：流萤套组虽然外观已经切换，但它的人格属性缺失，于是投影层用默认猫娘 persona 补齐，属性面板就继续显示猫娘小Z。

2026-06-12 修复后，缺少显式 `aiPersona` 的 user / imported / custom suite 不再被投影、sanitize、复制、导出或导入链路自动补成默认猫娘 persona。控制台 `桌宠属性` 面板以空 persona 草稿打开，只有用户在当前套组中保存属性后，才写入该 suite 的 `aiPersona`。

2026-06-13 补充修复：已有本机数据里，部分非默认套组可能已经在旧 sanitize 链路下持久化了“显式默认小Z persona”。这类数据不再表现为“缺字段”，因此单纯修复缺失 fallback 仍会在 `Q版甘雨` 等套组中显示小Z。当前 sanitize 会把非 `template-seeded` suite 上与默认小Z完全一致的 persona 视为历史污染并清理为空；默认模板套组不受影响。

## 相关问题

这条 issue 与 `docs/issue/closed/2026-06-12-ai-chat-companion-identity-suite-asset-sync.md` 相关，但表面不同：

- 本 issue 聚焦控制台 `桌宠属性` 面板；
- 关联 issue 聚焦聊天窗口顶部身份、消息头像和 companion identity；
- 两者共同指向一个长期边界：user / imported / built-in custom suite 缺少显式 persona 时，不应被默认 `猫娘小Z` 静默覆盖。

## 建议处理方向

### 1. 流萤套组导入器补 suite-scoped persona

短期修复可以在 `src/suite/pet-firefly-suite-import.ts` 创建 `fireflySuite` 时写入轻量 persona：

- `identity.name = "Q版流萤"`；
- `identity.avatarSrc` 优先使用安装后的 idle / expression 资产；
- `identity.shortDescription` 可写轻量非敏感身份摘要，或先保持最小描述；
- `soul.coreTraits` 不宜强行写重 prompt，可先只保留名称与身份，避免过度拟人设定。

如果甘雨专用导入器也存在同类问题，应同步评估 `src/suite/pet-ganyu-suite-import.ts`。

### 2. 区分默认模板 suite 与其他 suite 的 persona fallback

长期应避免所有缺 persona 的 suite 都自动继承默认猫娘 persona。

已采用规则：

- 默认 `template-seeded` suite 由系统模板显式携带默认猫娘 persona；
- user / imported / custom built-in suite 缺少 persona 时，suite persona 保持缺失，顶层 `preferences.aiPersona` 也保持空；
- user / imported / custom built-in suite 如果已经持久化了完全等同默认小Z的 persona，会在 sanitize 时清理为空；
- 控制台属性表单缺 persona 时显示空名称、空头像字段、空身份简介、空灵魂设定和空记忆摘要；
- 聊天窗口顶部 companion identity 可以用套组名做展示身份，但不会把套组名合成为 AI persona / system prompt。

### 3. 抽出 active suite identity / persona fallback resolver

建议把属性面板、聊天窗口和后续 persona summary 共享的 fallback 逻辑收口到一个 resolver，避免各 surface 自己拼：

```ts
resolveActiveSuiteCompanionIdentity(preferences)
resolveActiveSuiteTraitsDraft(preferences)
```

resolver 应明确优先级：

1. active suite 显式 `aiPersona`；
2. template-seeded suite 的显式模板 persona；
3. active suite name 仅用于非 prompt 展示身份；
4. 缺显式 persona 的 user / imported / custom suite 回落为空 persona。

## 验收标准

- [x] 激活 `Q版流萤` 后打开控制台 `桌宠属性`，名称不再显示 `猫娘小Z`。
- [x] 激活 `Q版流萤` 后属性面板头像字段不再保存或展示默认 `pet-xiaoz-avatar.webp` 作为 suite persona；渲染层仍可用默认头像作为空头像预览占位。
- [x] 属性面板保存后写入当前 active suite，不污染默认套组。
- [x] 默认 template-seeded suite 仍显示默认 `猫娘小Z` persona。
- [x] user / imported / custom built-in suite 缺少 persona 时，不被默认猫娘 persona 静默覆盖。
- [x] user / imported / custom built-in suite 已持久化的历史默认小Z persona 污染会被清理为空。
- [x] 聊天窗口身份 issue 与属性面板 issue 的 fallback 规则保持一致：展示身份可用 suite name，AI persona / prompt 不合成。

## 建议测试

- `src/suite/pet-firefly-suite-import.test.ts`：覆盖流萤导入后 suite 包含 `aiPersona.identity.name = "Q版流萤"`，并在激活后顶层 projection 不再是 `猫娘小Z`。
- `src/console/preferences-projection.test.ts`：覆盖 active suite 缺少显式 persona 但有 suite name / asset 时，属性草稿不回落到默认猫娘。
- `src/state/pet-preferences.test.ts` 或新增 resolver 测试：覆盖默认 template suite、user suite、imported suite 的 persona fallback 优先级。
- `src/console/traits-panel.test.ts`：覆盖编辑属性时只更新 active suite persona。

## 当前代码入口

- `src/console/preferences-projection.ts`：控制台从 preferences 投影属性草稿。
- `src/console/persona.ts`：persona 与属性草稿互转。
- `src/console/traits-panel.ts`：属性面板交互与保存。
- `src/state/pet-preferences-projection.ts`：active suite 投影到顶层 preferences。
- `src/state/pet-preferences-suite-library.ts`：suite sanitize、缺失 persona fallback。
- `src/state/pet-preferences-service.ts`：`setActiveSuitePersona()` 与 suite-scoped 更新。
- `src/suite/pet-firefly-suite-import.ts`：流萤套组导入器。
- `src/suite/pet-ganyu-suite-import.ts`：甘雨套组导入器，可能存在同类问题。
