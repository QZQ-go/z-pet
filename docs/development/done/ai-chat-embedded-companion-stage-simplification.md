# AI Chat Embedded Companion Stage Simplification Roadmap

> 类型：development task plan
> 创建日期：2026-06-04
> 状态：done
> 前置路线：`docs/development/done/ai-chat-companion-stage.md`
> 暂缓替代：`docs/development/deferred/chat-window-external-pet-companion.md`
> 前置文档：`docs/product/AI桌宠聊天产品说明.md`、`docs/design/chat-window-ui-design.md`、`docs/design/context-menu-ui-design.md`、`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`

## 背景

聊天内 companion stage 已经落地为默认陪伴形态：`pet-chat` 右侧渲染 embedded 桌宠舞台，ready 后 shell handoff 隐藏主桌宠窗口，并把 thinking presence、emoji emotion、action suggestion 和错误反馈优先路由到聊天内 runtime。

曾评估过外置主桌宠编队方向，让 `main` 移动到聊天窗口外侧陪聊。这个方向复用主桌宠窗口，心智更像“桌宠走到聊天旁边”，但多显示器、窗口贴边、焦点层级、用户拖动接管和卡扣 / 重新吸附会显著扩大 MVP 发布风险。

当前 MVP 决策是：**继续使用 embedded companion stage，但精简它的产品职责和 UI 表面。** 右侧舞台只负责陪伴表现，不承担第二套控制入口。

## 产品决策

1. **保留右侧 embedded companion stage**：聊天窗口继续保持会话栏 + 聊天区 + 右侧桌宠舞台的稳定布局，避免外置窗口在多显示器和贴边场景破坏陪伴构图。
2. **删除右侧舞台三点菜单**：聊天窗口内部不再提供 companion stage 局部菜单。桌宠相关快捷动作仍由主桌宠右键菜单、控制台和系统级入口承接。
3. **收窄舞台职责**：右侧舞台只显示当前桌宠和反馈状态，不新增设置卡、动作编辑入口、素材编辑入口、provider 表单或控制台导航。
4. **保持 handoff 稳定原则**：embedded stage ready 前主桌宠保持可见；ready 后隐藏 `main`；聊天关闭、失败或异常销毁时恢复 `main`。

## 目标

- `pet-chat` 继续渲染右侧 embedded companion stage，并保持跨显示器稳定布局；
- 删除聊天右侧舞台三点菜单、菜单动作和相关事件绑定；
- 保留 provider / model route chip、composer 菜单、会话行菜单等聊天本体入口；
- 右侧舞台继续承接 thinking presence、assistant emoji emotion、AI action suggestion 和错误反馈；
- 主桌宠 handoff 隐藏 / 恢复语义保持不变，避免双份完整桌宠同时可见；
- 降低右侧舞台视觉负担：不新增状态卡或第二控制台，只保留桌宠主体、舞台空间和必要阴影 / floor；
- 浏览器 fallback 下聊天页面仍可运行；没有 Tauri handoff 时不强制隐藏主桌宠。

## 非目标

- 不在 MVP 实现外置主桌宠窗口编队；
- 不把主桌宠原生窗口嵌入 `pet-chat`；
- 不在右侧舞台内提供右键菜单、拖拽、resize 编辑、套组编辑或素材设置；
- 不让聊天内部菜单复制主桌宠右键菜单动作；
- 不改变桌宠套组、素材、动作组、AI provider 或 runtime 长期数据结构；
- 不重做单 runtime 多 renderer 架构。

## 体验规则

### 右侧舞台职责

右侧 stage 是陪伴区，不是工具区。它应显示当前桌宠的 embedded runtime、舞台背景 / floor / shadow，并响应聊天反馈。

它不应再出现局部三点菜单，也不应提供“打开 AI 设置 / 打开控制台 / 显示桌宠”这类与主桌宠右键菜单或系统入口重复的动作。

### Handoff 与可见性

继续沿用当前 embedded stage handoff 原则：

- 打开聊天后先创建或聚焦 `pet-chat`；
- `pet-chat` 右侧 stage ready 前，`main` 保持可见；
- stage ready 后，controller 隐藏 `main`，聊天反馈优先路由到 `pet-chat` embedded runtime；
- stage failed、ready timeout、聊天关闭、窗口 destroyed / error 或恢复失败时，controller 恢复或保持 `main` 可见；
- 用户显式隐藏主桌宠的长期意图不得被聊天 handoff 覆盖。

### 菜单与控制入口

需要保留的入口分工：

- 聊天设置、provider / model route chip 仍属于 composer 和 AI 设置链路；
- 会话重命名 / 删除仍属于会话列表右键菜单；
- 桌宠相关动作不在 stage 内复制。聊天期间如果 `main` 被 handoff 隐藏，用户仍可通过系统级入口或控制台找回 / 配置；
- context menu 视觉 primitive 继续归主桌宠右键菜单和会话行菜单使用，不再作为 stage 局部菜单存在。

## 技术方案

### UI 收口

`src/chat/pet-chat-app.ts`、`src/styles/chat.css` 和 `src/styles/app-shell.css` 应删除或重构以下默认表面：

- `.pet-chat-companion-stage__menu-wrap`；
- `.pet-chat-companion-stage__menu-trigger`；
- `.pet-chat-companion-stage__menu`；
- `PetChatCompanionMenuAction` 默认动作；
- `data-chat-companion-menu-trigger` 和 `data-chat-companion-action` 事件绑定；
- 右侧 stage 菜单测试和样式断言。

保留：

- `.pet-chat-companion-stage` 默认右侧栏；
- `.pet-chat-companion-stage__runtime`；
- `.pet-chat-companion-stage__floor`；
- embedded runtime bridge 与 ready / failed / closing 协议；
- provider / model route chip、composer 附件入口、会话行菜单等聊天本体 UI。

### 布局与尺寸

因为右侧舞台仍保留，聊天窗口不需要回到纯两栏宽度。但删除局部菜单后，应重新检查：

- 右侧舞台顶部留白是否过大；
- 桌宠主体、floor 与阴影是否在窄窗口下仍完整；
- 窄窗口 bottom stage 规则是否仍必要且不遮挡 composer；
- stage 区域是否不再为了菜单预留额外点击区。

### Feedback 路由

继续保持当前 active feedback target 语义：

- companion stage ready 时，thinking presence、emoji emotion、action suggestion 和错误反馈优先驱动 `pet-chat` embedded runtime；
- stage 不可用时，允许 fallback 到主窗口 runtime bridge；
- 主窗口 bridge 在 `chatStageActive` 时继续忽略同一批聊天 feedback，避免双执行；
- 所有动作仍必须经过 trigger binding、runtime command、duration 和 fallback 规则。

## 分波次实现

### Wave 0：路线切换与文档状态

状态：done（2026-06-04 已核验）。

进展：

- 外置主桌宠编队路线已在 `docs/development/deferred/chat-window-external-pet-companion.md` 标记为 deferred / post-MVP；
- 本文已列入 `docs/development/README.md` Active；
- MVP 默认路线明确切回 embedded companion stage 精简，不推进外置窗口编队。

目标：

- 将外置主桌宠编队路线移入 `docs/development/deferred/`；
- 将 embedded stage 精简路线列入 `docs/development/README.md` Active；
- 明确 MVP 不做外置窗口编队，优先保证聊天陪伴布局稳定。

验收：

- `docs/development/deferred/chat-window-external-pet-companion.md` 状态为 deferred / post-MVP；
- 本文列入 `docs/development/README.md` Active；
- 后续实现任务以本文为准。

### Wave 1：删除右侧 stage 局部菜单

状态：done（2026-06-04 已完成并通过定向测试 / build）。

进展：

- 已从聊天 DOM 中删除 companion stage 局部三点菜单、菜单动作和事件绑定；
- 已清理 stage 菜单专属 CSS，并补充样式负断言；
- 保留 composer route menu、会话行菜单、embedded runtime bridge 与 stage handoff 链路。

目标：

- 从聊天 DOM 中移除 companion stage 三点菜单；
- 删除 `PetChatCompanionMenuAction`、stage menu actions 和对应事件绑定；
- 清理相关测试与 CSS；
- 保留 composer route menu、会话行菜单等聊天本体菜单。
- 清理 `src/styles/chat.css` 和 `src/styles/app-shell.css` 中只服务 stage 局部菜单的死样式。

验收：

- 聊天右侧 stage 不再渲染三点菜单；
- 不存在 `data-chat-companion-menu-trigger` 默认 DOM；
- 不存在 `data-chat-companion-action="open-ai-settings" | "open-console" | "show-pet"` 默认 DOM；
- provider / model menu 和会话 row context menu 仍正常；
- stage ready / failed / closing handoff 不受影响。
- 主桌宠被聊天 handoff 隐藏后，系统级入口或控制台入口仍能找回 / 配置桌宠，不依赖已删除的 stage 菜单动作。

建议测试：

```bash
npx vitest run src/chat/pet-chat-app.test.ts src/styles-chat.test.ts src/styles-shared-ui.test.ts
npm run build
```

### Wave 2：舞台视觉减负与响应式 QA

状态：done（2026-06-04 已完成桌面 / 窄屏视觉 QA）。

进展：

- 删除菜单后右侧 stage 保持纯陪伴区，不新增工具按钮、状态卡或第二控制面；
- 已压缩窄屏 bottom stage 高度和桌宠缩放，修复 bottom stage 与 composer 重叠问题；
- 已确认 1280x800 桌面和 680x820 窄屏下 stage 菜单 DOM 不存在，桌宠主体、floor / shadow 可见，composer 不被遮挡。

目标：

- 检查右侧 stage 删除菜单后的视觉重心；
- 保留桌宠主体、floor 和 shadow；
- 避免新增状态卡、工具按钮或第二控制面；
- 对桌面宽窗口、窄窗口、底部 stage responsive 规则做截图或手工 QA。

验收：

- 右侧 stage 看起来是安静陪伴区，而不是工具栏或设置区；
- 桌宠主体、脚下阴影 / floor 在默认与窄窗口下不被裁切；
- 消息区和 composer 不被 stage responsive 规则挤压到不可读；
- 样式测试不再约束 stage 菜单存在，但继续约束 stage 作为默认陪伴栏存在。

建议测试：

```bash
npx vitest run src/styles-chat.test.ts src/styles.test.ts
npm run build
```

### Wave 3：长期文档回填

状态：done（2026-06-04 已完成长期文档回填并归档）。

进展：

- 已同步 `docs/product/AI桌宠聊天产品说明.md`，明确右侧 stage 是陪伴表现区，不是第二控制面；
- 已同步 `docs/design/chat-window-ui-design.md`，固定无局部菜单、三栏 / bottom stage 布局和 `.pet-context-menu` 适用范围；
- 已同步 `docs/architecture/host-shell-windowing.done.md` 与 `docs/architecture/ai/ai-chat-runtime-events.done.md`，保留 handoff / active feedback target 职责，不把 stage 解释为控制入口；
- 本文已移入 `docs/development/done/`。

目标：

- 把“embedded stage 保留但局部菜单删除、职责收窄”的 MVP 结论同步到长期 product / design / architecture 文档；
- 将本文完成后移入 `docs/development/done/`。

验收：

- `docs/product/AI桌宠聊天产品说明.md` 明确右侧 stage 是陪伴表现区，不是第二控制面；
- `docs/design/chat-window-ui-design.md` 删除 companion stage 局部三点菜单规范，保留三栏 stage 布局规范；
- `docs/design/chat-window-ui-design.md` 不再把 `.pet-context-menu` 视觉 primitive 应用于 companion stage 局部菜单，只保留给主桌宠右键菜单、会话行菜单和其他明确菜单表面；
- `docs/architecture/host-shell-windowing.done.md` 继续记录 embedded stage handoff 与恢复职责；
- `docs/architecture/ai/ai-chat-runtime-events.done.md` 继续记录 stage ready 时 feedback 优先承载面为 `pet-chat` embedded runtime；
- `npm test` 与 `npm run build` 通过。

## 验收清单

- 聊天窗口保留右侧 embedded companion stage；
- 聊天右侧 stage 没有局部三点菜单；
- 桌宠相关控制入口不在聊天 stage 内复制；
- stage ready 后主桌宠 handoff 隐藏 / 恢复继续稳定；
- thinking、emoji emotion、AI action suggestion 和错误反馈仍能驱动聊天内桌宠；
- provider / model route chip、composer 和会话行菜单仍可用；
- 右侧 stage 在桌面与窄窗口下不裁切桌宠主体、floor 或 shadow；
- 浏览器 fallback 不依赖 Tauri handoff 能力。

## 风险与注意事项

- 删除 stage 菜单时不要误删 composer route menu 或会话行菜单；
- 不要用隐藏 CSS 保留不可达菜单 DOM；
- 右侧 stage 删除菜单后可能需要调整顶部留白和视觉重心；
- 主窗口 handoff 仍需避免 ready 前提前隐藏 `main`；
- 长期如果重启外置编队，应从 deferred 路线重新评估多显示器与窗口交互风险。
