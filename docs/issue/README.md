# Issue Index

`docs/issue/` 是文档治理 v2.0（2026-09-04）之前的问题记录目录。自 2026-09-04 起，issue 不再单独维护平行生命周期：新问题以 `kind: bug / security / risk` 的任务写入 [docs/tasks/](../tasks/README.md)，原根目录 3 个 open issue 已迁入 tasks（2 个 ready、1 个 deferred）。

本目录保留 `closed/` 历史诊断与防复发记录。这里是排查入口，不是默认长期事实来源；进入代码前应先跳到对应 architecture / product / design 文档确认当前事实。

## Active

已迁移至 [docs/tasks/](../tasks/INDEX.md)：

- [Windows Rust 测试 Unix API 未门控](../tasks/ready/ZP-2026-0009-windows-rust-tests-unix-only-gating.md)（ZP-2026-0009，ready）
- [Resize 交互策略统一](../tasks/deferred/ZP-2026-0003-pet-resize-interaction-strategy-unification.md)（ZP-2026-0003，deferred）
- [Resize 拖拽后 click-through 短暂失效](../tasks/invalid/ZP-2026-0004-resize-native-drag-click-through-stale-interactivity.md)（ZP-2026-0004，invalid）

## Closed

Closed issue 是历史诊断与防复发记录。复查同类问题时可以先读，但不要把文中的旧文件路径直接当成当前代码地图。

### [Suite-scoped Gallery Storage Boundary](./closed/2026-04-28-suite-scoped-gallery-storage-boundary.md)

- 适用场景：复查 suite gallery membership 从全局图库收口到 `PetSuite.galleryItems` 的历史，以及为什么重复导入 `.zpet` 当前会创建新的本地 suite 副本。
- 先读当前事实来源：`docs/architecture/state/pet-suite-gallery-space.done.md`、`docs/architecture/assets/pet-suite-package-and-asset-store.done.md`、`docs/architecture/state/pet-suite-profile-boundary.done.md`。
- 当前处理：suite-scoped gallery boundary 已落地；重复导入创建副本是当前确认的产品语义，历史 storage-level dedupe / 自动合并不再作为 active issue 跟踪。

### [Pet Traits Panel Suite Persona Fallback](./closed/2026-06-12-pet-traits-panel-suite-persona-fallback.md)

- 适用场景：复查控制台 `桌宠属性` 面板曾经在切换到流萤或其他非默认套组后仍显示默认 `猫娘小Z` 的历史问题。
- 先读当前事实来源：`docs/product/桌宠套组产品说明.md`、`docs/product/AI桌宠个性产品说明.md`、`docs/architecture/state/pet-suite-profile-boundary.done.md`、`docs/architecture/ai/ai-pet-persona.done.md`、`docs/design/control-console-ui-design.md`。
- 当前处理：已按缺显式 persona 回落空、默认小Z历史污染清理、属性面板保存写回 active suite 的规则修复。

### [AI Chat Companion Identity Suite Asset Sync](./closed/2026-06-12-ai-chat-companion-identity-suite-asset-sync.md)

- 适用场景：复查聊天窗口顶部名称、头像、assistant 消息头像曾经在切换到流萤或其他自定义套组后仍显示默认 `猫娘小Z` 的历史问题。
- 先读当前事实来源：`docs/product/AI桌宠聊天产品说明.md`、`docs/product/AI桌宠个性产品说明.md`、`docs/architecture/ai/ai-pet-persona.done.md`、`docs/architecture/state/pet-suite-profile-boundary.done.md`、`docs/design/chat-window-ui-design.md`。
- 当前处理：已抽出 active suite companion identity resolver，聊天 bootstrap / responder / identity refresh 共享同一套 active suite 身份解析。

### [Chat Window Resize Cropping and Stage Fit](./closed/2026-06-12-chat-window-resize-cropping-and-stage-fit.md)

- 适用场景：复查聊天窗口被拉到矮宽比例后，rail-stage 桌宠舞台底部裁切、composer 可达性或 stage fit diagnostics 的收口历史。
- 先读当前事实来源：`docs/product/AI桌宠聊天产品说明.md`、`docs/design/chat-window-ui-design.md`、`docs/architecture/runtime/pet-runtime.done.md`、`docs/architecture/assets/pet-asset-geometry-boundary.done.md`。
- 当前代码入口：`src/shell/pet-chat-window.ts`、`src-tauri/src/platform/windowing.rs`、`src/chat/pet-chat-companion-stage.ts`、`src/runtime/pet-stage-viewport.ts`、`src/runtime/pet-stage-diagnostics.ts`、`src/styles/app-shell.css`、`src/styles/chat.css`。

### [Windows Resize Dual-window Preview Route](./closed/2026-06-08-windows-resize-dual-window-preview-route.md)

- 适用场景：复查 Windows resize editor 曾尝试拆成 preview 窗口与 controls 小窗后暴露的 controls 不跟随、取消后两个桌宠、click-through 与拖拽互相拉扯等问题。
- 先读当前事实来源：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/state/control-surface.done.md`、`docs/tasks/doing/ZP-2026-0002-windows-resize-slider-mvp-roadmap.md`。
- 当前处理：该路线已判定为失败路线存档，后续默认不再沿用；新方案应优先保证桌面上只有一个桌宠实例。

### [AI Chat Thinking Feedback Observability Gap](./closed/2026-06-01-ai-chat-thinking-feedback-observability-gap.md)

- 适用场景：复查聊天 thinking presence 链路、跨窗口 trace、runtime command result、render snapshot、trigger binding 诊断、以及 thinking 最短可见时长 / 缺素材回落的收口历史。
- 先读当前事实来源：`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-pet-action-intents.done.md`、`docs/architecture/runtime/pet-runtime.done.md`、`docs/architecture/runtime/pet-orchestrator-design.done.md`。
- 当前代码入口：`src/chat/pet-chat-app.ts`、`src/chat/pet-chat-presence-feedback-router.ts`、`src/chat/pet-chat-thinking-presence-visibility.ts`、`src/chat/pet-chat-action-events.ts`、`src/chat/pet-chat-action-runtime-adapter.ts`、`src/chat/pet-chat-companion-stage-runtime-bridge.ts`、`src/pet-app/chat-action-bridge.ts`、`src/pet-app/runtime-projection.ts`、`src/runtime/pet-runtime.ts`。

### [Pet Resize Scale Config Boundary](./closed/2026-06-08-pet-resize-scale-config-boundary.md)

- 适用场景：复查主桌宠 resize 打开时从 100% / 94% 这类默认快照或屏幕约束值开始的历史问题。
- 先读当前事实来源：`docs/architecture/state/preferences-state.done.md`、`docs/architecture/state/control-surface.done.md`、`docs/architecture/host-shell-windowing.done.md`。
- 当前代码入口：`src/pet-app/initial-mount-state.ts`、`src/pet-app/control-surface.ts`、`src/pet-app/preferences-snapshot.ts`、`src/pet-app/window-listeners.ts`、`src/state/pet-preferences-service.ts`。

### [Large Source File Decomposition](./closed/2026-06-02-large-source-file-decomposition.md)

- 适用场景：复查核心源码文件拆分历史，或判断后续是否需要重新开启某条大文件治理 scope。
- 先读当前事实来源：`docs/architecture/codebase-organization.done.md`、`docs/development/done/2026-06-06-pet-chat-app-decomposition-roadmap.md`。
- 当前代码入口：`src-tauri/src/commands/ai.rs`、`src-tauri/src/commands/ai/`、`src-tauri/src/commands/chat_database.rs`、`src-tauri/src/commands/chat_database/`、`src/chat/pet-chat-app.ts`、`src/chat/pet-chat-*.ts`、`src/styles.test.ts`、`src/styles-*.test.ts`。

### [Pet Action Handoff Motion Layer Reset](./closed/2026-04-24-pet-action-handoff-motion-layer-reset.md)

- 适用场景：动作结束后抽帧、突然回正、motion layer ownership 或 once action cleanup 问题。
- 先读当前事实来源：`docs/architecture/runtime/pet-action-handoff-stability.done.md`、`docs/architecture/runtime/pet-action-motion-semantics.done.md`、`docs/architecture/runtime/pet-runtime.done.md`。
- 当前代码入口：`src/runtime/pet-motion-contract.ts`、`src/runtime/pet-runtime-renderer.ts`、`src/runtime/pet-motion-lifecycle.ts`、`src/runtime/pet-action-template-catalog.ts`、`src/styles/motion-keyframes.css`、`src/styles.test.ts`。

### [Pet Blurry After Display Scale Change](./closed/2026-04-24-pet-blurry-after-display-scale-change.md)

- 适用场景：外接屏 / DPI scale factor 变化后，桌宠画面发糊、WebView / compositor 没有完整刷新。
- 先读当前事实来源：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/runtime/pet-runtime.done.md`、`docs/architecture/overview.md`。
- 当前代码入口：`src/shell/pet-window.ts`、`src/pet-app/window-listeners.ts`、`src/pet-app/scale-style.ts`、`src/pet-app/visual-geometry.ts`、`src/runtime/pet-runtime-renderer.ts`、`src/styles/pet-stage.css`。

### [Pet Suite Resize Geometry Fallback](./closed/2026-04-27-pet-suite-resize-geometry-fallback.md)

- 适用场景：切换套组或自定义素材后进入 resize，视觉几何 pending / failed 导致 overlay 或保存取消入口异常。
- 先读当前事实来源：`docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/design/resize-bottom-toolbar-design.md`、`docs/architecture/host-shell-windowing.done.md`。
- 当前代码入口：`src/asset-store/pet-asset-geometry.ts`、`src/asset-store/pet-geometry.ts`、`src/asset-store/pet-visual-frame.ts`、`src/pet-app/visual-geometry.ts`、`src/pet-app/window-layout-sync.ts`、`src/styles/pet-stage.css`。

### [AI Chat Diagnostic History Gap](./closed/2026-05-16-ai-chat-diagnostic-history-gap.md)

- 适用场景：聊天窗口失败后只看到“当前 AI 连接设置没有通过验证”，需要判断 provider、model、apiFormat、endpoint、credential source 或 native HTTP 映射是否异常。
- 先读当前事实来源：`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-provider-configuration.done.md`、`docs/architecture/ai/ai-credential-boundary.done.md`。
- 当前代码入口：`src/chat/pet-chat-history-store.ts`、`src/chat/pet-chat-app.ts`、`src/chat/pet-chat-ai-responder.ts`、`src/ai/ai-gateway.ts`、`src/ai/ai-gateway-service.ts`、`src/ai/ai-connection-diagnostic.ts`、`src/ai/ai-tauri-text-chat-runner.ts`、`src-tauri/src/commands/ai.rs`。

### [AI Chat Image Request Route Diagnostics Gap](./closed/2026-06-02-ai-chat-image-request-route-diagnostics-gap.md)

- 适用场景：聊天窗口图片预览正常，但发送后返回“当前模型还不支持这类聊天请求”，需要判断图片 part、route vision gate、native adapter 或 provider response 哪一跳失败。
- 先读当前事实来源：`docs/architecture/ai/ai-provider-integration.done.md`、`docs/architecture/ai/ai-gateway.done.md`、`docs/development/done/ai-chat-attachments.md`。
- 当前代码入口：`src/chat/pet-chat-app.ts`、`src/chat/pet-chat-ai-responder.ts`、`src/ai/ai-gateway.ts`、`src/ai/ai-tauri-text-chat-runner.ts`、`src-tauri/src/commands/ai.rs`、`src/chat/pet-chat-observability.ts`。

## 使用建议

- 排查 resize：先走 `docs/learning/README.md` 的 resize 分组，再回到本目录 closed issue 看历史坑位。
- 排查 motion handoff：优先读 architecture 中的 handoff / motion semantics，再读 closed issue 和 learning 复盘。
- 排查 AI diagnostic history：closed issue 可作为历史脉络，但当前聊天历史允许保存什么、禁止保存什么，以 AI architecture 文档为准。
