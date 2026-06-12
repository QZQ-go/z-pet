# AI Chat Companion Identity Suite Asset Sync Issue

> 状态：closed（已修复；2026-06-12）
> 日期：2026-06-12
> 关联产品 / 架构 / 设计：`docs/product/AI桌宠聊天产品说明.md`、`docs/product/AI桌宠个性产品说明.md`、`docs/architecture/ai/ai-pet-persona.done.md`、`docs/architecture/state/pet-suite-profile-boundary.done.md`、`docs/design/chat-window-ui-design.md`
> 触发场景：当前激活桌宠已切换到 `Q版流萤`，聊天窗口左侧 embedded stage 显示流萤，但聊天顶部名称、头像和 assistant 消息头像仍显示默认 `猫娘小Z`

## 现象

用户切换到流萤套组后，聊天窗口出现身份割裂：

- 左侧桌宠舞台展示当前套组的流萤全身素材；
- 聊天顶部仍显示 `猫娘小Z`；
- assistant 消息头像仍使用默认猫娘头像；
- 用户感知上像是“正在和猫娘 AI 聊天，而不是和当前流萤桌宠聊天”。

这不符合当前产品和设计文档中“聊天窗口面向当前桌宠”的定位。聊天顶部头像、名称和消息头像应表达当前激活桌宠身份，而不是固定默认 persona。

## 当前事实

长期文档已经明确：

- AI 聊天默认发生在当前激活桌宠套组上下文中；
- AI 个性是 suite-scoped 非敏感配置；
- 聊天顶部名称来自当前 AI persona 或激活套组 fallback；
- 桌宠头像和展示身份属于当前桌宠身份表达，不应被默认猫娘 persona 长期覆盖。

当前代码已经能让 embedded companion stage 使用当前 preferences / runtime projection 渲染当前套组素材，但聊天文字身份层仍是单独解析和静态渲染。

## 已确认根因

### 1. 聊天身份解析会落回默认猫娘 persona

`src/chat/pet-chat-bootstrap.ts` 中 `resolveDefaultCompanionIdentity()` 从 storage 读取 preferences 后，使用：

```ts
const aiPersona = preferences.aiPersona ?? activeSuite?.aiPersona ?? fallbackPersona;
```

但 `preferences.aiPersona` 是 active suite persona 的兼容投影；当 active suite 缺少 persona 时，投影层会补默认猫娘 persona。因此 active suite 即使名字是 `Q版流萤`，也可能被默认猫娘 persona 覆盖。

相关位置：

- `src/chat/pet-chat-bootstrap.ts`
- `src/state/pet-preferences-projection.ts`
- `src/state/pet-preferences-suite-library.ts`

### 2. 流萤导入器只写外观资产，没有写 suite-scoped persona

`src/suite/pet-firefly-suite-import.ts` 创建 `fireflySuite` 时写入了：

- `id`
- `name`
- `appearanceSources`
- `appearanceRefs`
- action / gallery 基础字段

但没有写 `aiPersona`。经过 sanitize 后，这只 suite 的 AI identity 会回退到默认 `猫娘小Z`。

这会让“流萤作为桌宠资产”与“聊天中的 AI 身份”脱节。

### 3. 聊天窗口身份是 mount-time 静态值

`src/chat/pet-chat-app.ts` 在 mount 时解析一次：

```ts
const companionIdentity = resolveCompanionIdentity(options.companionIdentity);
```

后续 render 一直使用这个闭包内的静态 identity 渲染：

- header avatar；
- header name；
- assistant message avatar；
- typing avatar；
- classic companion stage identity summary。

因此即使聊天窗口打开后 active suite 发生变化，聊天身份也不会实时刷新。当前主窗口重新 handoff 可以刷新 embedded stage，但不能更新聊天文字身份层。

## 处理结果

2026-06-12 已完成：

- 新增 `src/state/pet-suite-companion-identity.ts` 作为 active suite companion identity resolver。
- 聊天 bootstrap 不再优先消费顶层 `preferences.aiPersona` 作为展示身份，而是通过 active suite resolver 获取名称与头像。
- user / imported suite 缺少显式 persona 时，聊天展示名和 responder persona 使用 suite name；头像按当前产品决策暂时留空，不派生素材头像，也不回退默认猫娘头像。
- 默认 template-seeded suite 仍使用默认 `猫娘小Z` persona。
- `mountPetChatApp()` 返回 `setCompanionIdentity()` controller，身份变化后可重渲染 header、assistant 历史消息头像、typing 头像和 classic companion stage identity summary。
- `mountDefaultPetChatApp()` 在默认 localStorage 路径上监听 `z-pet:preferences` storage event，用于跨 WebView / 多窗口套组切换后的聊天身份刷新。
- `createDefaultPetChatAiResponder()` 改用同一 active suite resolver，避免 UI 已显示当前套组但 system prompt 仍注入默认猫娘 persona。
- `Q版流萤` 本机导入器写入 suite-scoped persona：`identity.name = "Q版流萤"`，头像字段保持空。

验证：

- `npx vitest run src/chat/pet-chat-bootstrap.test.ts src/chat/pet-chat-app.test.ts src/chat/pet-chat-ai-responder.test.ts src/suite/pet-firefly-suite-import.test.ts`
- `npm run build`

## 原建议处理方向

### 1. 抽出统一 active suite companion identity resolver

新增统一 resolver，例如：

```ts
resolveActiveSuiteCompanionIdentity(preferences)
```

建议优先级：

1. active suite 显式 `aiPersona.identity.name` / `avatarSrc`；
2. active suite `name`；
3. 默认 template-seeded suite 使用默认 persona fallback。

说明：本次修复根据当前需求把 user / imported suite 的头像 fallback 收敛为“暂时留空”，不从 active suite 资产派生头像，也不回退默认猫娘头像。

这个 resolver 应服务聊天 UI、后续 persona 面板 summary 和可能的 companion identity diagnostics，避免每个 surface 自己拼 fallback。

### 2. 缺 persona 的 suite 不应被默认猫娘身份静默覆盖

当前投影层把缺失 persona 补成默认 persona 对旧默认套组友好，但对用户 / imported suite 会造成身份污染。

后续需要区分：

- 默认 template-seeded suite 可以使用默认猫娘 persona；
- user / imported suite 缺少 persona 时，应使用 suite name + suite asset 作为展示身份 fallback；
- 是否把派生身份写回 suite，需要评估 migration 与导入信任边界。

### 3. 流萤专用导入器补 suite-scoped persona

短期可对 `Q版流萤` 专用导入器做本地修复：

- `aiPersona.identity.name = "Q版流萤"`；
- `aiPersona.identity.avatarSrc` 使用安装后的 `idle` 或 `expression` asset src；
- `shortDescription` / `soul` 只写轻量非敏感描述，或者先保持空白，让聊天 prompt 主要继承名称。

这能修复当前本机导入套组的直观问题，但不应替代通用 resolver。

### 4. 聊天窗口订阅 active suite identity 变化

聊天窗口打开期间应在 active suite / suite persona / suite appearance 变化后刷新 companion identity。

可选路线：

- 在 `mountDefaultPetChatApp()` 层创建 preferences service / storage listener，把 identity update 传入 `mountPetChatApp()`；
- 或在聊天 app 内引入受控 identity store，提供 `setCompanionIdentity()` 后触发 render；
- 跨 Tauri 多窗口时需要确认 storage event / app scoped preferences 变更事件是否可靠，避免只在同 WebView 内生效。

刷新范围至少包括：

- header name / avatar；
- assistant 历史消息头像；
- typing 头像；
- companion stage identity summary；
- 新请求的 persona context，避免 UI 已切换但 responder 仍读取旧 persona。

## 验收标准

- [x] 激活 `Q版流萤` 后打开聊天，顶部名称显示 `Q版流萤` 或该套组显式 persona 名称。
- [x] 激活 `Q版流萤` 后打开聊天，header / assistant message / typing avatar 不再使用默认 `pet-xiaoz-avatar.webp`；缺显式头像时暂时显示名称首字 fallback。
- [x] 聊天窗口已打开时切换 active suite，聊天身份层可通过 `setCompanionIdentity()` 刷新；默认 bootstrap 已接入跨窗口 storage event。
- [x] active suite 有显式 persona 时，显式 persona 优先。
- [x] user / imported suite 缺少 persona 时，不被默认 `猫娘小Z` 静默覆盖。
- [x] 默认 template-seeded suite 仍能显示默认 `猫娘小Z` persona。
- [x] AI responder 读取当前 active suite persona / identity，不出现 UI 已切换但 prompt 仍使用旧桌宠身份的情况。

## 建议测试

- `src/chat/pet-chat-bootstrap.test.ts`：覆盖 active suite 缺少 persona 但有 suite name / appearance source 时，聊天 identity 从 active suite 派生。
- `src/chat/pet-chat-app.test.ts`：覆盖 companion identity 更新后 header 和消息头像重渲染。
- `src/suite/pet-firefly-suite-import.test.ts`：覆盖流萤导入后 suite 写入 `aiPersona.identity.name` 和头像来源。
- `src/state/pet-preferences.test.ts` 或新增 resolver 测试：覆盖默认套组、user suite、imported suite 的 persona / asset fallback 优先级。

## 当前代码入口

- `src/chat/pet-chat-bootstrap.ts`：聊天 companion identity 启动解析。
- `src/chat/pet-chat-app.ts`：聊天 companion identity 静态保存与渲染。
- `src/chat/pet-chat-message-rendering.ts`：assistant 消息头像渲染。
- `src/chat/pet-chat-companion-stage.ts`：聊天内 embedded runtime 舞台，当前已消费 active preferences。
- `src/chat/pet-chat-ai-responder.ts`：AI responder 从 active suite preferences 读取 persona 并注入 system message。
- `src/state/pet-preferences-projection.ts`：active suite persona 投影到顶层 `preferences.aiPersona`。
- `src/state/pet-preferences-suite-library.ts`：suite sanitize 对缺失 persona 的默认回填。
- `src/suite/pet-firefly-suite-import.ts`：流萤本机套组导入器。
