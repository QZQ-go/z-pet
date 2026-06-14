# Development Docs

`docs/development/` 存放正在推进或准备拆分推进的开发任务文档。

这里的文档回答的是：

- 某项较大的工程工作为什么要分波次做
- 每一波次的目标、边界、验收方式是什么
- 哪些长期文档需要在实现稳定后回填

它不同于 `docs/architecture/`：

- `architecture/` 记录长期架构边界、职责划分与当前代码落点
- `development/` 记录尚在推进中的任务计划、迁移路径和阶段性检查点

当一份 development 文档中的结论已经落地并稳定，应先把长期边界提升或同步到 `docs/architecture/`、`docs/product/` 或 `docs/design/`，再把原任务文档移入 `docs/development/done/` 作为历史追溯资料。

维护规则：

- `docs/development/` 根目录只保留 active 任务文档。
- `docs/development/deferred/` 存放已经判断暂缓、post-MVP 或仅在明确需求出现时重启的任务文档。
- `docs/development/done/` 存放已经完成并完成长期文档回填的任务文档。
- 移动任务文档时，同步更新本 README 和仍然引用该文档的路径；不要通过 `.done.md` 文件名表达 development 任务状态。

## Active

- [Open Zpet Format v1 Migration Roadmap](./2026-06-10-open-zpet-format-v1-migration-roadmap.md)
- [Chat Window Cherry Studio Sizing Roadmap](./2026-06-10-chat-window-cherry-studio-sizing-roadmap.md)
- [Agentic UI Development Governance Roadmap](./2026-06-09-agentic-ui-development-governance-roadmap.md)
- [Control Console UI Refactor Blueprint Roadmap](./2026-06-08-control-console-ui-refactor-blueprint-roadmap.md)
- [Windows Resize Slider MVP Roadmap](./2026-06-05-windows-resize-slider-mvp-roadmap.md)
- [Z-Pet Hatch Authoring Pipeline Roadmap](./2026-05-25-zpet-hatch-authoring-pipeline-roadmap.md)

## Deferred / Post-MVP

- [Windows 透明 Overlay Resize Editor Roadmap](./deferred/2026-06-05-windows-resize-editor-roadmap.md)（四角 overlay editor 的平台边界和已实现能力保留为历史路线；Windows MVP 默认体验转向 slider overlay，后续如需恢复四角拖拽或统一跨平台 resize 策略再重启）
- [Open Zpet Package Format Roadmap](./deferred/2026-06-10-open-zpet-package-format-roadmap.md)（历史路线资料；新的开放格式 v1 迁移已拆到 active 文档 `2026-06-10-open-zpet-format-v1-migration-roadmap.md`，旧文档继续保留用于追溯）
- [Chat Window External Pet Companion Roadmap](./deferred/chat-window-external-pet-companion.md)（外置主桌宠编队方向暂缓到 post-MVP；多显示器、焦点层级、用户拖动接管和卡扣 / 重新吸附会扩大 MVP 发布风险，当前先走 embedded stage 精简路线）
- [AI API 格式扩展路线](./deferred/ai-api-format-expansion.md)（波次 0-4 与产品化清理已完成；波次 5 高级方言暂缓到 post-MVP，仅在出现明确用户需求时重启）
- [Large Source File Parallel Decomposition Roadmap](./deferred/large-source-file-parallel-decomposition.md)（AI native command 与 CSS contract tests 两条拆分线已完成；chat database command 与 pet chat app 已恢复为独立 active 文档，本文只保留历史并行拆分范式）
- [System Presence Entry Roadmap](./deferred/system-presence-entry-roadmap.md)（Wave 1-3 功能开发和 macOS dev smoke 已完成；生产包 smoke、Windows smoke 与图标 polish 暂缓到发布桌面包前恢复）

## Done

- [Suite Library Asset Card Roadmap](./done/2026-06-12-suite-library-asset-card-roadmap.md)（Wave 0-4 已完成；控制台套组页已升级为 active suite summary toolbar + 横向资产行卡，支持静态 / hover 动态预览、installed asset index 体积 / PNG-WebP / 最大边尺寸统计、三档浏览器 QA 与长期控制台设计文档回填）
- [Action Group Data Model v2 Roadmap](./done/2026-06-14-action-group-data-model-v2-roadmap.md)（Wave 0-5 已完成；新增 `actionGroupsV2` canonical projection / storage、v2 sanitize / clone / save 双写、runtime v2 adapter、v1 `.zpet` import -> local v2 projection 与 v1 export compatibility，长期 action group / preferences / package 文档已回填）
- [Diagnostics SQLite Roadmap](./done/2026-06-13-diagnostics-sqlite-roadmap.md)（Wave 0-5 已完成；native diagnostics 已升级为独立 `diagnostics/diagnostics.sqlite`，renderer / native producer 复用统一 redaction facade，SQLite 不可用时回退进程内 ring buffer，retention / prune / clear vacuum / copy status 已落地，控制台入口降噪为“诊断”，长期架构与控制台设计文档已回填）
- [Action Editor Basic / Advanced Split Roadmap](./done/2026-06-13-action-editor-basic-advanced-split-roadmap.md)（Wave 0-4 已完成；动作编辑默认卡片聚焦预览、素材摘要和素材池管理，时长、动作模板、播放类型与触发绑定已迁入卡片高级参数折叠区，主摘要已从行为参数降噪为状态组与素材状态）
- [Action Group Material Pool Roadmap](./done/2026-06-13-action-group-material-pool-roadmap.md)（Wave 0-5 与 import / review polish 已完成；动作编辑已支持动作组素材池 read model、管理 UI、持久化、`.zpet` 导入导出、运行时随机素材选择、默认恢复和高级参数折叠；AI 生成结果批量 intake 按产品决策暂缓到 post-MVP，当前 MVP 以图库素材加入素材池为收口边界）
- [Chat Window Resize and Stage Fit Roadmap](./done/2026-06-12-chat-window-resize-stage-fit-roadmap.md)（Wave 0-6 已完成；聊天窗口最小高度提升到 `760 x 560` 合同，rail-stage 接入 contain-first `PetStageViewport` policy、full / compact / hidden stage mode、reserved inset floor safety、最终裁切 diagnostics、浏览器矮宽 QA 与长期聊天设计 / issue 回填已收口；Tauri 真机 outer / inner 尺寸记录作为后续人工补充风险保留）
- [Embedded Pet Stage Viewport and Diagnostics Roadmap](./done/2026-06-12-embedded-pet-stage-viewport-roadmap.md)（Wave 0-4 已完成；聊天 rail-stage 已接入共享 `PetStageViewport` contract，stage fit / health diagnostics、debug copy、复现路径浏览器 QA、长期聊天设计和 runtime / asset geometry 架构文档回填已收口）
- [Open Package Directory and Zip Import Roadmap](./done/2026-06-11-open-package-directory-and-zip-import-roadmap.md)（Wave 0-4 已完成；主应用已支持 authoring directory、`.zip` 与 `.zpet` 三种载体导入，三者复用同一套 package validation / import service，普通导入 review 展示来源类型、metadata、素材数量、图库项数量与 preview 状态，README / 产品 / 架构文档已回填 `.zpet` 是 branded zip extension 的定位）
- [Pet Resize Scale State Boundary Roadmap](./done/2026-06-08-pet-resize-scale-state-boundary-roadmap.md)（Wave 0-4 已完成；主窗口 resize scale 已拆分 configured / effective / draft / canvas 语义，configured 写入入口、native echo 防线、回归测试与长期架构文档回填已收口）
- [Lab UI Hardening and Visual Direction Roadmap](./done/2026-06-07-lab-ui-hardening-visual-direction-roadmap.md)（Wave 0-6 已完成；Lab 主参考收敛、visual translation table、standalone blueprint、硬 UI primitive、蓝图和真实 Lab hardened workspace 迁移、三档视觉 QA 与长期设计文档回填已收口）
- [UI Modernization, Conversation / Settings Reference, and Lab Blueprint Roadmap](./done/2026-06-07-ui-modernization-and-lab-blueprint-roadmap.md)（Wave 0-7 已完成；外部源码调研、长期设计文档提升、Lab Blueprint、真实 Lab shared primitive 迁移、conversation / settings workspace showcase、三档视觉 baseline 与归档收口已完成）
- [Pet Chat App Decomposition Roadmap](./done/2026-06-06-pet-chat-app-decomposition-roadmap.md)（当前 scope 已完成；`pet-chat-app.ts` 已收窄到 1500-2000 行目标区间，session / persistence / search / attachment / companion lifecycle / AI reply 周边 helper 已拆入共置模块，长期代码地图已回填）
- [Pet Chat Reply Controller Decomposition Roadmap](./done/pet-chat-reply-controller-decomposition.md)
- [Hatch Tasks Command Decomposition Roadmap](./done/2026-06-06-hatch-tasks-command-decomposition-roadmap.md)（Wave 0-6 已完成；native Hatch task command 已收窄为 facade，并拆出 snapshot、path safety、reference staging、executor、pipeline、markers、package、cleanup、diagnostics 与主题化测试模块，长期架构文档已回填）
- [Chat Database Command Decomposition Roadmap](./done/chat-database-command-decomposition-roadmap.md)（Wave 0-6 已完成；聊天数据库 native command 已收窄为 command facade，schema / connection / sessions / messages / action events / attachments / sanitize / rows / tests 已拆入 `src-tauri/src/commands/chat_database/`，长期代码地图已回填）
- [Chat Window Zero Rail Collapse Roadmap](./done/chat-window-zero-rail-collapse-roadmap.md)（Wave 0-4 已完成；聊天历史栏收起时零宽隐藏，窗口级 titlebar toolbar 承接展开 / 新建入口，CSS / DOM 契约与长期聊天窗口设计文档已回填）
- [Unified Pet Presence Chat Roadmap](./done/unified-pet-presence-chat-roadmap.md)（Wave 0-5 已完成；聊天打开时收束为同一只桌宠的 `chatDocked` Presence，系统入口按 active presence 显隐，聊天态桌宠复用右键菜单、触摸反馈和受控 runtime 入口，长期产品 / 设计 / 架构文档已回填）
- [AI Chat Embedded Companion Stage Simplification Roadmap](./done/ai-chat-embedded-companion-stage-simplification.md)（Wave 0-3 已完成；外置主桌宠编队路线暂缓，聊天右侧 embedded companion stage 保留但删除局部菜单，职责收窄为陪伴表现区，完成 responsive QA 与长期产品 / 设计 / 架构文档回填）
- [Local Diagnostics Foundation Roadmap](./done/local-diagnostics-foundation.md)（当前范围已完成；renderer / native 本机诊断底座、高风险 producer、command 失败摘要、控制台复制 / 清除入口、AI chat trace 分组导出与长期架构文档回填已收口）
- [AI 服务商预设补全路线](./done/ai-service-preset-expansion.md)（Wave 1a、Wave 1b、Wave 2、Wave 3 已完成；主流云厂商、国内常用厂商、本地模型入口、credential policy、模型发现策略、测试与长期架构文档回填已收口）
- [AI Chat Observability and Diagnostics Roadmap](./done/ai-chat-observability-and-diagnostics.md)（Wave 1-6 已完成；AI chat action / presence flight recorder、transport ack/dedupe、runtime command result、render snapshot、诊断复制入口与 dev/prod 多窗口 smoke 已收口）
- [AI Chat Attachments Roadmap](./done/ai-chat-attachments.md)（当前图片附件 scope 已完成；composer 图片选择、附件持久化、provider-neutral parts、native provider vision input、端到端 UX 与长期文档回填已收口；后续文档 / RAG 附件路线另开 development 文档）
- [AI Chat Conversation Auto Title Roadmap](./done/ai-chat-conversation-auto-title.md)（Wave 0-4 已完成；首条消息兜底标题、标题来源 metadata、标题优化模型、异步 AI 标题任务与长期产品 / 设计 / 架构文档已收口）
- [AI Chat Companion Stage Roadmap](./done/ai-chat-companion-stage.md)（Wave 0-5 已完成；聊天内 companion stage、主窗口 handoff 隐藏/恢复、active feedback target、三栏视觉 QA 与长期架构 / 设计文档已收口）
- [产品可信度与可恢复体验路线](./done/product-trust-and-recovery.md)（Wave 0-6 已完成；AI 失败诊断、最近失败入口、suite / gallery 保守恢复、动作编辑失败保持与长期产品 / issue 文档已收口）
- [AI Chat Presence Feedback Routing Roadmap](./done/ai-chat-presence-feedback-routing.md)（Wave 0-4 已完成；聊天 lifecycle thinking presence、`ai.presence.thinking` trigger binding、runtime adapter 接入与长期产品 / 架构文档已收口）
- [UI Governance and Consistency Roadmap](./done/ui-governance-and-consistency.md)（Wave 0-5D 已完成；共享 UI token / app shell / primitive / adapter / playground 审阅入口 / 截图 baseline / 长期设计文档已收口）
- [AI Provider Form Flow Productization Roadmap](./done/ai-provider-form-flow-productization.md)（Wave 0-5 已完成；AI 服务商连接首配流已收口为“选择服务商 -> Key / 地址 -> 默认模型 -> 测试并保存”，并完成视觉 QA 与长期文档回填）
- [AI Pet Tool Call Runtime Disablement Roadmap](./done/ai-pet-tool-call-runtime-disablement.md)（MVP 前 provider tool-call 运行时默认关闭；SDK fallback、Tauri native、AI Gateway 和设置页诊断已收口）
- [AI Chat Emoji Emotion Routing Roadmap](./done/ai-chat-emoji-emotion-routing.md)（assistant emoji -> emotion -> pet expression 路由、冷却 / trigger binding、persona prompt 和 AI 设置页文案已收口）
- [Chat Database Foundation Roadmap](./done/chat-database-foundation.md)（SQLite 聊天数据库底座、localStorage v1 迁移、异步 ConversationStore 默认路径、搜索、低敏诊断与 pet suggestion event 摘要已完成；FTS、诊断 UI、动作执行结果摘要、message blocks、附件与记忆摘要后续按独立路线评估）
- [Docs 系统整理路线](./done/documentation-system-refresh.md)
- [AI Provider Settings UI Productization Roadmap](./done/ai-provider-settings-ui-productization.md)（Wave 0-4 已完成；AI 设置页已收口为 summary-first 连接表面）
- [AI 连接与模型管理改进路线](./done/ai-connection-model-management.md)（波次 0-4 已完成；后续只保留风险与注意事项）
- [AI 桌宠动作 Tool Call 能力扩展路线](./done/ai-pet-action-tool-call-capability-expansion.md)（已落地的 native 与 OpenAI / OpenRouter SDK fallback tool-call 切片保留为历史和 advanced 能力；MVP 前不再作为普通聊天表情主路径继续扩展）
- [AI 聊天窗口 UI v2 改进计划](./done/chat-window-ui-v2.md)
- [AI 服务预设与 OpenCode Go 改造路线](./done/ai-service-preset-and-opencode-go.md)
