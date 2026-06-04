# 聊天窗口外置桌宠陪伴草案

> 类型：draft
> 创建日期：2026-06-04
> 状态：已评审，外置编队方向暂缓到 `docs/development/deferred/chat-window-external-pet-companion.md`
> 背景：聊天窗口右侧 companion stage 能增强陪伴感，但当前右侧常驻栏存在空间利用、UI 维护和不同桌宠比例适配风险。

## 提升状态

2026-06-04 曾评估按外置桌宠陪伴方向实施；后续因多显示器、窗口贴边、焦点层级和用户拖动接管会扩大 MVP 发布风险，已暂缓到 `docs/development/deferred/chat-window-external-pet-companion.md`。MVP 当前改走 embedded companion stage 精简路线；本文保留为方案形成过程的草稿追溯。

## 问题

当前长期产品与设计文档中，AI 聊天窗口方向是三栏结构：左侧会话栏、中间聊天区、右侧 companion stage。聊天打开期间，当前桌宠进入聊天窗口右侧舞台，主桌宠窗口隐藏，聊天 lifecycle、emoji 情绪和动作建议优先在右侧舞台表达。

这个方向的陪伴感更一体，但实际设计和实现上会遇到几个问题：

- 右侧区域如果只放桌宠，空白感明显，容易显得像临时拼上的栏位；
- 为了让右侧区域不空，可能需要重新设计局部菜单、状态、背景、地面阴影、附属信息等 UI；
- 用户未来可以导入或创造不同比例、不同视觉边界的桌宠，固定右侧栏容易被超宽、超高或留白很大的素材撑坏；
- 聊天正文、composer 和右侧舞台之间要持续做响应式协调，长期维护成本高；
- embedded runtime 与主桌宠 runtime 会形成两个舞台，必须维护严格的可见性和事件优先级，避免用户感知到“双份桌宠”。

## 草案

不在聊天窗口内部新增右侧桌宠常驻栏。用户打开 AI 聊天时，把现有主桌宠窗口移动到聊天窗口旁边，让桌宠像贴在聊天窗口外侧陪聊。

基本行为可以是：

1. 用户从主桌宠、系统菜单栏或控制台打开聊天窗口。
2. 应用记录打开前的主桌宠窗口位置和可见性。
3. 聊天窗口创建或聚焦后，主桌宠窗口保持使用原有透明、无边框、置顶和 runtime UI。
4. 应用将主桌宠窗口移动到聊天窗口右侧；如果右侧空间不足，则移动到左侧或屏幕内的最近安全位置。
5. 聊天窗口移动或缩放时，桌宠窗口跟随重新定位。
6. 聊天 lifecycle、thinking presence、assistant emoji 情绪和 AI 动作建议继续作用于主桌宠 runtime。
7. 聊天窗口关闭、销毁、出错或 handoff 恢复时，桌宠回到打开聊天前的位置和日常形态。

这不是把桌宠嵌入聊天窗口，而是把聊天窗口与主桌宠窗口临时组成一个窗口编队。

## 技术可行性判断

从当前代码事实看，这个方向可行，而且不需要重写桌宠 runtime。

已有基础：

- `src/shell/pet-chat-handoff.ts` 已经有聊天 handoff 状态机，负责聊天窗口 ready 后切换主桌宠可见性，并在失败、关闭或超时时恢复；
- `src/shell/pet-window.ts` 已提供主桌宠窗口显示、隐藏、移动、读取位置、读取尺寸和同步尺寸等能力；
- `src/pet-app/chat-action-bridge.ts` 已经能把聊天动作事件和 presence feedback 转给主桌宠 runtime；
- `src/chat/pet-chat-app.ts` 当前在 embedded companion stage 不可用时会 fallback 到外部回调，因此事件链路可以调整为优先主窗口；
- 主桌宠窗口已天然适配当前桌宠素材、缩放、命中区域、右键菜单和动作表现，不需要为聊天侧栏再做一套舞台 UI。

需要改动的方向大致是：

- 将 handoff 语义从 `chatStageActive` 扩展或替换为类似 `chatExternalCompanionActive` 的窗口编队状态；
- 打开聊天时不再等待 embedded companion stage ready 后隐藏主桌宠，而是显示主桌宠并移动到聊天窗口旁边；
- 给 `pet-chat` 窗口增加 move / resize / close 监听，用于同步主桌宠位置和关闭恢复；
- 删除或隐藏聊天 UI 中的右侧 companion stage，聊天布局回到左侧会话栏 + 中间聊天区，或保留更窄的消息工作区边界；
- 调整主窗口 runtime bridge 的 `isChatStageActive` 判断，避免聊天打开期间主桌宠错误忽略动作事件；
- Rust 系统级入口中的 native chat handoff 也要同步新策略，避免菜单栏打开聊天时仍走隐藏主桌宠的旧流程。

## 交互取舍

优点：

- 复用现有桌宠 UI、runtime、动作和缩放逻辑，开发与维护成本较低；
- 不需要为右侧栏设计大量填充信息；
- 对不同尺寸、比例和视觉留白的桌宠更宽容；
- 桌宠仍然是桌面宠物，而不是聊天窗口里的头像或装饰图；
- 关闭聊天后恢复桌宠位置的心智更自然。

代价：

- 聊天窗口与桌宠不是同一个原生窗口，视觉一体感弱于内嵌右侧舞台；
- 用户拖动聊天窗口时需要做窗口跟随，否则两者会分离；
- 多显示器、窗口贴边、macOS Spaces、全屏应用旁边等场景需要更细的位置策略；
- 置顶桌宠可能覆盖聊天窗口或其他应用，需要仔细处理 z-order 和 click-through；
- 如果用户在聊天期间手动拖动桌宠，需要定义是继续跟随聊天窗口，还是用户手动位置优先。

## 待验证问题

- 聊天窗口右侧空间不足时，优先放左侧、下方，还是保持在屏幕内最近位置？
- 聊天窗口移动时，桌宠是实时跟随、节流跟随，还是移动结束后吸附？
- 用户手动拖动桌宠后，是否暂停跟随当前聊天窗口？
- 聊天窗口最小宽度是否可以因为去掉右侧舞台而降低？
- 主桌宠窗口在聊天期间是否继续允许右键菜单、缩放编辑和控制入口？
- 如果用户通过系统级入口显式隐藏桌宠，聊天窗口是否仍应保持打开但停止外置陪伴？
- 聊天窗口关闭后恢复旧位置时，是否要恢复旧缩放、旧 click-through 和旧 visible reason？
- 浏览器 dev fallback 下是否完全禁用该窗口编队，只保留普通聊天页面？

## 如果采纳需要提升的文档

如果这个草案进入正式路线，需要同步更新：

- `docs/product/AI桌宠聊天产品说明.md`：把“聊天内右侧舞台”改为“聊天窗口打开期间与主桌宠组成外置陪伴编队”，并重新定义单一可见性原则；
- `docs/design/chat-window-ui-design.md`：移除三栏 companion stage 作为默认布局，补充外置桌宠陪伴时聊天窗口本体的视觉边界；
- `docs/architecture/host-shell-windowing.done.md`：更新 chat handoff 的窗口状态机、native tray 打开聊天行为和恢复规则；
- `docs/architecture/ai/ai-chat-runtime-events.done.md`：如果事件优先级从 embedded stage 改回主窗口，需要同步说明聊天状态和动作建议的优先承载面；
- 相关测试与代码地图：`src/shell/pet-chat-handoff.ts`、`src/shell/pet-chat-window.ts`、`src-tauri/src/platform/windowing.rs`、`src/chat/pet-chat-app.ts`、`src/pet-app/chat-action-bridge.ts`。

## 当前建议

这个方案适合作为 MVP 或近期降复杂度方向继续验证。它牺牲一部分聊天窗口内部的一体化舞台感，但能显著降低右侧栏 UI 设计成本、素材比例适配风险和 embedded runtime 维护成本。

在正式改动前，可以先做一个窄范围原型：保留现有聊天窗口，临时隐藏右侧 companion stage，把主桌宠窗口移动到聊天窗口旁边，并验证移动、关闭、失败恢复和动作反馈是否顺滑。
