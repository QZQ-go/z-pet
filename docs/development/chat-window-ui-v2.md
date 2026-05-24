# AI 聊天窗口 UI v2 改进计划

> 类型：development task plan
> 创建日期：2026-05-16
> 状态：done
> 参考方向：Open WebUI 的成熟聊天交互清单；z-pet 自身的 companion chat 产品定位

## 进度记录

- 2026-05-17：完成 Wave 1 主体实现。聊天窗口已升级为更稳定的三层结构：左侧会话搜索与摘要、顶部当前桌宠上下文、连接 / 能力 / 状态条、消息区和带能力提示的 composer；同时补充窄窗口样式规则。验证通过 `npm test` 与 `npm run build`。
- 2026-05-17：完成 Wave 2 主体实现。消息区新增低噪音 hover/focus 操作栏，支持复制消息、复制代码块、用户消息线性编辑后重发、assistant 重新生成和可恢复失败重试；补充基础安全 Markdown 渲染（段落、列表、inline code、fenced code block），错误消息继续保持 `includeInAiHistory: false`。验证通过 `npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-bootstrap.test.ts src/chat/pet-chat-history-store.test.ts src/styles.test.ts` 与 `npm run build`。
- 2026-05-17：完成 Wave 3 主体实现。聊天 UI 现在从 `currentMessageId` 派生当前可见链路，`childrenIds` 仅在运行时由 `parentId` 计算；编辑历史 user 消息、assistant 重新生成和失败重试会保留旧分支并切换到新分支，存在 sibling 分支时显示轻量切换控件。验证通过 `npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-bootstrap.test.ts src/chat/pet-chat-history-store.test.ts src/styles.test.ts` 与 `npm run build`。
- 2026-05-17：完成 Wave 4 主体实现。聊天窗口新增低噪音桌宠运行状态条，覆盖本地模拟、仅文本 route、thinking、streaming、脱敏错误、情绪建议和动作建议；默认挂载会按当前 AI route 的 `toolCalls` 能力显示“文本与 AI 动作”或“仅文本聊天”，聊天 UI 仍只展示动作建议，不直接执行动作。验证通过 `npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-bootstrap.test.ts src/chat/pet-chat-history-store.test.ts src/styles.test.ts` 与 `npm run build`。

## 背景

当前聊天窗口已经完成从“前端假聊天壳”到“可连接 AI Gateway、保存会话历史、接收动作建议”的基础演进，但 UI 仍然保留了早期验证阶段的粗糙感。

仓库长期产品定位已经明确：AI 聊天不是普通 LLM 客户端，也不是给通用聊天窗口套一层桌宠皮肤，而是服务当前桌宠的人格、情绪和动作表现。因此这次 UI v2 不应把目标写成“复刻 Open WebUI”，而应把 Open WebUI 当作成熟聊天产品的交互 benchmark，从中抽取适合 z-pet 的能力。

当前已存在的基础：

- `src/chat/pet-chat-app.ts` 已有会话列表、消息列表、输入区、重命名、删除、AI responder 和模拟 fallback。
- `src/chat/pet-chat-history-store.ts` 已持久化 session/message，并保留 `parentId` 与 `currentMessageId`，为后续分支对话留下结构基础。
- `src/shell/pet-chat-window.ts` 已把聊天窗口作为独立 `pet-chat` WebviewWindow 打开，并按可用屏幕尺寸约束窗口。
- `docs/architecture/ai/ai-chat-runtime-events.done.md` 已说明第一阶段 UI 仍线性渲染，但历史结构应支持类似 OpenWebUI 的分支对话。

## 目标

- 让聊天窗口从“能用的工程表面”升级为“可长期停留的 companion chat 表面”。
- 参考 Open WebUI 的成熟聊天交互，补齐会话管理、消息操作、分支、composer 和状态反馈的关键体验。
- 保持 z-pet 的桌宠陪伴感：当前桌宠、连接能力、情绪/动作状态应成为窗口里的第一等上下文。
- 保持聊天窗口和 provider 设置、凭据、运行时动作执行之间的既有边界。
- 分波次推进，每一波都能独立验证和回滚。

## 非目标

- 不把聊天窗口改成通用 AI 工作台。
- 不在聊天窗口首屏堆满 RAG、代码执行、Web 搜索、自动化、团队协作等重功能。
- 不让聊天 UI 读取或保存明文 API key、Authorization header 或 provider 原始响应。
- 不绕过 AI Gateway、action dispatcher 或 runtime adapter 直接驱动桌宠动作。
- 不在第一版 UI v2 中实现完整 Open WebUI 级别的多模型对比、共享、插件或复杂工具系统。

## Open WebUI 对标边界

Open WebUI 适合作为交互清单参考，尤其是：

- 会话历史：新建、搜索、最近会话、重命名、删除、空状态。
- 消息操作：复制、编辑、重新生成、失败重试、错误提示。
- 分支对话：从某条历史消息编辑后形成替代分支，并能切换分支。
- Composer：多行输入、发送/停止、禁用态、快捷键、附件入口的占位能力。
- Chat state：流式回复、thinking 状态、模型/连接能力提示。
- Markdown rendering：段落、列表、代码块、复制代码。

不适合直接照搬的部分：

- 重 provider / model 工作台心智。
- 默认暴露大量工具、RAG、代码执行、Web 搜索和自动化入口。
- 团队协作、权限、分享和管理后台能力。
- 把桌宠只降级成普通头像或 bot 名称。

这次 UI v2 的准则是：**交互成熟度参考 Open WebUI，视觉和产品心智回到 z-pet companion chat。**

参考资料：

- Open WebUI features: `https://docs.openwebui.com/features/`
- Open WebUI chat features: `https://docs.openwebui.com/features/chat-conversations/chat-features/`

## 信息架构目标

### 整体布局

推荐采用稳定的三层结构：

1. 左侧会话栏：会话搜索、新建会话、最近会话列表、会话管理菜单。
2. 中央聊天区：顶部当前桌宠/连接状态，中部消息时间线，底部 composer。
3. 轻量上下文条：表达当前 provider route 是否支持“文本 + AI 动作”，以及当前桌宠是否接收到 thinking/action/emotion 状态。

在窄窗口下，左侧会话栏应可折叠为图标按钮或抽屉，不应挤压消息正文到不可读。

### 顶部区域

顶部不应是通用“Chat”标题，而应显示：

- 当前桌宠名称或“当前桌宠” fallback；
- 当前聊天连接状态；
- 当前 route 能力，例如“文本聊天”或“文本 + AI 动作”；
- 必要时提供进入 AI 设置的轻量入口。

### 会话栏

会话栏应更接近成熟聊天产品：

- 明确的新建会话按钮；
- 搜索/过滤入口；
- 当前会话高亮；
- 最近消息预览；
- 会话菜单中的重命名、删除；
- 删除确认保持现有安全弹窗；
- 空状态文案保持陪伴感，不写成后台管理系统。

### 消息区

消息区要从简单气泡升级为可操作消息：

- assistant / user 消息视觉层级更稳定；
- assistant 消息支持流式追加时的稳定占位；
- 消息操作栏在 hover/focus 时出现；
- 支持复制消息；
- 支持失败重试；
- 支持用户消息编辑并重新发送；
- 支持 assistant 重新生成；
- Markdown 与代码块在视觉上可读、可复制。

消息操作必须是低噪音的，不应让每条消息常驻一排按钮。

### Composer

Composer 是底部输入与发送区域，应升级为完整消息提交控件：

- 多行输入；
- Enter 发送，Shift+Enter 换行；
- 发送中显示停止按钮或禁用发送；
- 空输入禁用；
- 失败后保留用户输入或提供重试入口；
- 附件按钮可以先作为 disabled/coming-later 状态，但不要承诺未实现能力；
- 显示当前能力提示，例如“当前模型可建议桌宠动作”。

Composer 不承担 provider 配置表单。需要切换 provider 或补充 key 时，只提供去设置的入口。

## 波次计划

### Wave 0：UI 对标审计与现状截图

目标：

- 确认当前聊天窗口在桌面宽度、最小宽度和高 DPI 下的真实观感。
- 列出 Open WebUI 中适合借鉴的交互，不做视觉照抄。
- 固定 UI v2 的最小验收截图和关键 DOM contract。

建议动作：

- 用 `npm run dev` 打开 `?view=chat`，对桌面和窄窗口分别截图。
- 记录当前会话栏、消息区、composer 的主要粗糙点。
- 在计划或 issue 中补充一张 UI v2 目标结构草图。

验收：

- 有当前 UI 截图或文字审计记录。
- 明确 v2 首轮只做聊天 surface，不改 provider/credential 架构。

### Wave 1：聊天窗口骨架与视觉层级

目标：

- 调整整体布局，让会话栏、聊天区和 composer 的层级更像正式产品。
- 保持 Apple-like 克制视觉，避免网页聊天室或后台控制台感。

建议改动：

- 重构 `src/chat/pet-chat-app.ts` 的 render 结构，拆出更清晰的 history/header/messages/composer 区域。
- 调整 `src/styles/chat.css` 中 `.pet-chat-*` 样式，稳定窗口 min-width 下的布局。
- 顶部状态改为当前桌宠上下文 + 连接能力摘要。
- 会话栏增加搜索框 UI，第一版可只做本地 session title/message preview 过滤。

验收：

- 最小窗口宽度下无文本重叠、按钮溢出或消息区被 composer 挤没。
- 当前会话、新建会话、会话菜单、消息列表和 composer 一眼可辨。
- `npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-bootstrap.test.ts src/styles.test.ts` 通过。

### Wave 2：消息操作与 Markdown 可读性

目标：

- 让每条消息具备成熟聊天产品的基础操作。
- 优先补齐低风险本地 UI 行为，不扩大 AI Gateway contract。

建议改动：

- 为消息增加 hover/focus 操作栏：复制、编辑、重新生成、重试。
- 用户消息编辑后重新提交时，优先先走线性替换/追加策略；分支切换放到 Wave 3。
- assistant 回复失败时显示脱敏错误摘要和重试按钮。
- 增加基础 Markdown rendering：段落、列表、inline code、fenced code block。
- 代码块提供复制按钮。

验收：

- 复制、编辑、重新生成和失败重试均有测试覆盖。
- 错误消息不进入 AI history，继续遵守 `includeInAiHistory: false`。
- Markdown rendering 不允许注入未净化 HTML。

### Wave 3：分支对话基础版

目标：

- 把已经预留的 `parentId` / `currentMessageId` 从数据结构推进到可见 UI。
- 实现类似 OpenWebUI 的轻量分支体验，但保持第一版范围可控。

建议改动：

- 当用户编辑历史 user 消息并重新发送时，创建新的后续消息链，而不是覆盖旧消息。
- 在有多个 sibling 分支时，在消息附近显示分支切换控件。
- `PetChatHistorySession.currentMessageId` 成为当前可见链路的事实来源。
- 派生 `childrenIds` 只在运行时计算，不写入持久化 snapshot。

验收：

- 同一会话中可从历史消息生成分支。
- 切换分支不会丢失原分支消息。
- 旧线性历史仍可被 sanitize/hydrate。
- `src/chat/pet-chat-history-store.test.ts` 覆盖分支历史兼容性。

### Wave 4：桌宠生命感状态条

目标：

- 让聊天窗口不只是文本界面，而能看见“当前桌宠正在如何回应”。

建议改动：

- 在顶部或消息区附近增加低噪音状态条：thinking、收到动作建议、动作被接受/降级/拒绝。
- 消费现有 `AiChatEvent` / `onPetActionSuggested` / `onPetEmotionSuggested`，不新增 provider 原始事件。
- 对仅文本 route 显示“当前连接仅支持文本聊天”的明确但不打扰提示。

验收：

- thinking/streaming/error/action suggestion 状态不会互相覆盖成矛盾文案。
- 不支持动作的 provider route 不显示“可触发动作”的误导。
- 桌宠动作建议仍由主桌宠窗口的 runtime adapter 执行，聊天 UI 只展示状态。

## 建议文件落点

主要可能涉及：

- `src/chat/pet-chat-app.ts`
- `src/chat/pet-chat-app.test.ts`
- `src/chat/pet-chat-bootstrap.ts`
- `src/chat/pet-chat-bootstrap.test.ts`
- `src/chat/pet-chat-history-store.ts`
- `src/chat/pet-chat-history-store.test.ts`
- `src/shell/pet-chat-window.ts`
- `src/shell/pet-chat-window.test.ts`
- `src/styles/chat.css`
- `src/styles.test.ts`

必要时可把 `pet-chat-app.ts` 拆成更小的 render/helper 模块，但不应为了拆分而提前引入复杂框架。

## 测试与验证

每个实现波次至少运行：

```bash
npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-bootstrap.test.ts src/chat/pet-chat-history-store.test.ts src/styles.test.ts
npm run build
```

涉及窗口尺寸时补充：

```bash
npx vitest run src/shell/pet-chat-window.test.ts
```

涉及完整聊天接入时补充：

```bash
npx vitest run src/ai/ai-gateway.test.ts src/chat/pet-chat-ai-responder.test.ts src/chat/pet-chat-action-runtime-adapter.test.ts
```

视觉验收应至少覆盖：

- 默认桌面窗口尺寸；
- 最小宽度；
- 长消息；
- 多会话；
- streaming 中；
- provider 错误；
- 仅文本 route；
- 支持 AI 动作 route。

## 文档回填

实现稳定后需要评估并同步：

- 如果 UI v2 形成长期设计规则，更新或新增 `docs/design/` 下聊天窗口 UI 设计文档。
- 如果分支对话 contract 正式落地，更新 `docs/architecture/ai/ai-chat-runtime-events.done.md` 的 Chat History Persistence 部分。
- 如果用户可见能力边界发生变化，更新 `docs/product/AI桌宠聊天产品说明.md`。
- 本文档状态应从 `planned` 更新为对应 wave 完成状态。

## Summary

聊天窗口 UI v2 的方向是：**用 Open WebUI 校准成熟聊天交互的完整度，用 z-pet 的桌宠人格和生命感决定最终呈现。**

第一优先级不是堆功能，而是把会话栏、消息区、composer、状态反馈和分支基础做稳，让聊天窗口成为用户愿意长期打开的桌宠陪伴表面。
