# Done Development Docs

`docs/development/done/` 存放已经完成的 development 任务文档（v2.0 治理前历史区；治理后的完成任务进入 `docs/tasks/done/`）。

## Agent 读取规则

默认只读本 README 中的一行摘要，不打开具体 done 文档正文。只有在以下情况才进入具体文档追溯：

- 当前任务明确要求复盘某次实现、验证记录或历史决策。
- `docs/AGENT_NAV.md`、active / deferred 路线或 issue 文档明确指向某份 done 文档。
- 当前代码事实和长期文档冲突，需要查完成记录判断迁移来源。

进入具体 done 文档后，仍应以 `docs/product/`、`docs/architecture/`、`docs/design/` 和当前代码作为事实源；done 文档只提供历史上下文。

准入条件：

- 任务主体已经完成，且不再作为 active development 路线推进。
- 需要长期保留的产品、架构或 UI 结论已经同步到 `docs/product/`、`docs/architecture/` 或 `docs/design/`。
- `docs/development/README.md` 的 Done 清单已经指向这里的文档。

这里的文档只作为历史追溯资料，不应替代长期事实源。若后续重新启动某个方向，应在 `docs/tasks/` 新建任务（`ZP-YYYY-NNNN` ID），并明确引用这里的历史文档。

## One-line Index

- [DComp Gate PR Review Fixes & Windows Validation](./2026-09-01-dcomp-gate-pr-review-fixes-and-windows-validation.md): dcomp gate PR review blockers were fixed on `e444bb9`, Windows MSVC compile gates and real-machine interactive validation passed on 2026-09-02, and PR #2 was merged into main.
- [UI Interaction Source Decomposition Roadmap](./2026-07-04-ui-interaction-source-decomposition-roadmap.md): action editor CSS, action editor panel helpers and control surface helpers were split, with code maps and focused verification recorded.
- [Windows Performance and Native Renderer Asset Cleanup](./2026-07-03-windows-performance-and-native-renderer-asset-cleanup.md): Windows WebView performance, layered native renderer evidence, MVP product decision and local evidence retention rules were consolidated.
- [Windows Native Pet Surface Spike](./2026-06-26-windows-native-pet-surface-spike.md): layered native surface beat WebView idle baselines, passed basic visual / input smoke, paused DirectComposition and handed formalization to the native renderer roadmap.
- [Windows Visible Pet Performance Roadmap](./2026-06-25-windows-visible-pet-performance-roadmap.md): WebView idle driver, layout contraction, low-power profile and measurement tooling landed; FPS / CSS tuning was judged insufficient as a structural Windows power fix.
- [Windows Native Renderer Packaged Validation](./2026-07-03-windows-native-renderer-packaged-validation.md): packaged native renderer smoke runner, dry-run / short smoke evidence, app data isolation deferral and packaged action automation decision landed.
- [Control Console Framework Refactor Roadmap](./2026-06-15-control-console-framework-refactor-roadmap.md): real console workspace scaffold, compact nav, page migrations, overflow gates and full control-console QA landed.
- [Desktop Pet Global Shortcut Roadmap](./2026-06-15-desktop-pet-global-shortcut-roadmap.md): fixed global hide/show shortcut, Host Shell registration, diagnostics, chat handoff behavior and advanced-page visibility landed.
- [Console Source Decomposition Roadmap](./2026-06-14-console-source-decomposition-roadmap.md): control-console CSS, action editor helpers and AI settings helpers were split into focused surface modules.
- [Chat Window Cherry Studio Sizing Roadmap](./2026-06-10-chat-window-cherry-studio-sizing-roadmap.md): chat window default sizing, rail widths, composer density and native recovery window dimensions were aligned with the design docs.
- [Control Console UI Refactor Blueprint Roadmap](./2026-06-08-control-console-ui-refactor-blueprint-roadmap.md): static console blueprint and migration target were completed, then superseded by the real console framework refactor.
- [Agentic UI Development Governance Roadmap](./2026-06-09-agentic-ui-development-governance-roadmap.md): UI Agent Contract, governance docs and agentic UI gates landed; later Lab / Hatch migration waves were frozen, with real console migration handed to the 2026-06-15 framework roadmap.
- [Diagnostics Export Simplification Roadmap](./2026-06-14-diagnostics-export-simplification-roadmap.md): diagnostics panel now has one clipboard JSON export report with structured renderer/native/AI sections and no local AI diagnostic copy buttons in production UI.
- [Action Editor Gallery IA Roadmap](./2026-06-14-action-editor-gallery-ia-roadmap.md): action editor level-1 moved to action-group material gallery rows with visible add-material tiles, detail inspector ownership and responsive QA.
- [Action Group Data Model v2 Roadmap](./2026-06-14-action-group-data-model-v2-roadmap.md): actionGroupsV2 canonical projection / storage, runtime adapter, import projection and v1 export compatibility landed.
- [Diagnostics SQLite Roadmap](./2026-06-13-diagnostics-sqlite-roadmap.md): native diagnostics moved to SQLite with redaction facade, retention, fallback ring buffer and console diagnostics entry.
- [Action Editor Basic / Advanced Split Roadmap](./2026-06-13-action-editor-basic-advanced-split-roadmap.md): action editor default cards focus on preview/material summary, with duration/template/playback/trigger moved into advanced controls.
- [Action Group Material Pool Roadmap](./2026-06-13-action-group-material-pool-roadmap.md): action group material pools landed across read model, UI, persistence, import/export and runtime random selection.
- [Suite Library Asset Card Roadmap](./2026-06-12-suite-library-asset-card-roadmap.md): suite page gained active suite summary toolbar and horizontal asset cards with static/hover previews and asset index stats.
- [Chat Window Resize and Stage Fit Roadmap](./2026-06-12-chat-window-resize-stage-fit-roadmap.md): chat window minimum sizing and rail-stage contain-first PetStageViewport policy landed with diagnostics and QA notes.
- [Embedded Pet Stage Viewport and Diagnostics Roadmap](./2026-06-12-embedded-pet-stage-viewport-roadmap.md): chat rail-stage adopted shared PetStageViewport contract, stage health diagnostics and debug copy support.
- [Open Package Directory and Zip Import Roadmap](./2026-06-11-open-package-directory-and-zip-import-roadmap.md): authoring directory, `.zip` and `.zpet` imports now share package validation / import review.
- [Pet Resize Scale State Boundary Roadmap](./2026-06-08-pet-resize-scale-state-boundary-roadmap.md): resize scale split into configured / effective / draft / canvas semantics with native echo guards.
- [Lab UI Hardening and Visual Direction Roadmap](./2026-06-07-lab-ui-hardening-visual-direction-roadmap.md): Lab visual direction, blueprint and hardened workspace migration were completed before Lab was later frozen as fallback.
- [UI Modernization, Conversation / Settings Reference, and Lab Blueprint Roadmap](./2026-06-07-ui-modernization-and-lab-blueprint-roadmap.md): external UI references, long-term design docs, Lab blueprint and baseline QA were completed.
- [Pet Chat App Decomposition Roadmap](./2026-06-06-pet-chat-app-decomposition-roadmap.md): `pet-chat-app.ts` was narrowed and helper responsibilities moved into colocated chat modules.
- [Hatch Tasks Command Decomposition Roadmap](./2026-06-06-hatch-tasks-command-decomposition-roadmap.md): native Hatch task command became a facade with snapshot, path safety, executor, pipeline, package and diagnostics modules.
- [Chat Database Command Decomposition Roadmap](./chat-database-command-decomposition-roadmap.md): chat database native command became a facade over schema, connection, sessions, messages, action events, attachments, sanitize, rows and tests.
- [Pet Chat Reply Controller Decomposition Roadmap](./pet-chat-reply-controller-decomposition.md): AI reply orchestration responsibilities were split out of the chat surface into a focused reply controller path.
- [Chat Window Zero Rail Collapse Roadmap](./chat-window-zero-rail-collapse-roadmap.md): collapsed chat history rail now reaches zero width and titlebar toolbar owns expand / new-session entry.
- [Unified Pet Presence Chat Roadmap](./unified-pet-presence-chat-roadmap.md): chat mode unified around one `chatDocked` pet presence with shared menu, feedback and controlled runtime entry.
- [AI Chat Embedded Companion Stage Simplification Roadmap](./ai-chat-embedded-companion-stage-simplification.md): external pet companion route was deferred and embedded companion stage was simplified.
- [Local Diagnostics Foundation Roadmap](./local-diagnostics-foundation.md): renderer / native local diagnostics foundation, command failure summaries and copy / clear entries landed.
- [AI Service Preset Expansion](./ai-service-preset-expansion.md): mainstream cloud, domestic and local model provider presets plus credential policy and model discovery strategy landed.
- [AI Chat Observability and Diagnostics Roadmap](./ai-chat-observability-and-diagnostics.md): AI chat flight recorder, transport ack/dedupe, runtime command result, render snapshot and diagnostics copy landed.
- [AI Chat Attachments Roadmap](./ai-chat-attachments.md): image attachment selection, persistence, provider-neutral parts and native provider vision input landed.
- [AI Chat Conversation Auto Title Roadmap](./ai-chat-conversation-auto-title.md): fallback titles, title metadata, async AI title task and related docs landed.
- [AI Chat Companion Stage Roadmap](./ai-chat-companion-stage.md): in-chat companion stage, main-window handoff, active feedback target and three-column QA landed.
- [Product Trust and Recovery Roadmap](./product-trust-and-recovery.md): AI failure diagnostics, conservative suite/gallery recovery and action editor failure preservation landed.
- [AI Chat Presence Feedback Routing Roadmap](./ai-chat-presence-feedback-routing.md): chat lifecycle thinking presence and `ai.presence.thinking` trigger binding landed.
- [UI Governance and Consistency Roadmap](./ui-governance-and-consistency.md): shared UI tokens, app shell, primitives, playground review entry and screenshot baseline rules landed.
- [AI Provider Form Flow Productization Roadmap](./ai-provider-form-flow-productization.md): provider setup flow became provider -> key / endpoint -> default model -> test and save.
- [AI Pet Tool Call Runtime Disablement Roadmap](./ai-pet-tool-call-runtime-disablement.md): provider tool-call runtime was disabled by default before MVP while preserving advanced fallback paths.
- [AI Chat Emoji Emotion Routing Roadmap](./ai-chat-emoji-emotion-routing.md): assistant emoji to emotion to pet expression routing, cooldown, trigger binding and persona prompt updates landed.
- [Chat Database Foundation Roadmap](./chat-database-foundation.md): SQLite chat database, localStorage v1 migration, async ConversationStore path, search and low-sensitivity diagnostics landed.
- [Documentation System Refresh](./documentation-system-refresh.md): docs taxonomy and long-term documentation routing were reorganized.
- [AI Provider Settings UI Productization Roadmap](./ai-provider-settings-ui-productization.md): AI settings page was simplified into a summary-first connection surface.
- [AI Connection and Model Management Roadmap](./ai-connection-model-management.md): AI connection and model management waves landed; remaining content is historical risk context.
- [AI Pet Action Tool Call Capability Expansion Roadmap](./ai-pet-action-tool-call-capability-expansion.md): native and SDK fallback tool-call slices landed as advanced historical capability, not the normal chat emotion path.
- [AI Chat Window UI v2](./chat-window-ui-v2.md): historical chat window UI v2 improvements landed.
- [AI Service Preset and OpenCode Go Roadmap](./ai-service-preset-and-opencode-go.md): historical AI service preset and OpenCode Go adaptation work landed.
