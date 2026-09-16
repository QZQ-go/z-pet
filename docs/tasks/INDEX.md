# Tasks Index

当前任务看板。**本文件是导航缓存，不是状态源**：任务状态以文件所在的状态目录为唯一权威，状态变化后同步更新本表。

## verifying

| ID | 任务 | 说明 |
| --- | --- | --- |
| [ZP-2026-0033](./verifying/ZP-2026-0033-console-shell-refinement.md) | 控制台公共外壳首轮优化 | 侧栏、当前套组与单行页头；待维护者查看视觉效果 |
| [ZP-2026-0015](./verifying/ZP-2026-0015-data-integrity-review-fixes.md) | 数据完整性与资源加载修复 | 修复与自动检查完成；待桌面重启后聊天图片加载验收 |
| [ZP-2026-0022](./verifying/ZP-2026-0022-pi-integration-readiness.md) | Pi 正式集成 | 技术实现、macOS 安装包与真实路由验收完成；待项目许可证决定及维护者审阅 |
| [ZP-2026-0030](./verifying/ZP-2026-0030-companion-assistant-v1.md) | 桌宠助理 v1 | 代码、隔离闭环、2119 项前端测试与 macOS 打包通过；待权限改动人工审阅 |

## doing

| ID | 任务 | 说明 |
| --- | --- | --- |
| [ZP-2026-0019](./doing/ZP-2026-0019-rust-genai-chat-transport.md) | rust-genai 聊天传输迁移 | OpenCode Go 首轮接线和真实服务验收完成；其余协议与预算待推进 |
| [ZP-2026-0018](./doing/ZP-2026-0018-companion-chat-foundation.md) | 自有桌宠聊天框架 | 现状与调研基线、最小轮次边界已接线；下一阶段为 native 增量 / 取消及会话身份 |
| [ZP-2026-0001](./doing/ZP-2026-0001-hatch-authoring-pipeline-roadmap.md) | Hatch Authoring Pipeline | 从批量素材生产走向一键生成可安装桌宠套组 |
| [ZP-2026-0002](./doing/ZP-2026-0002-windows-resize-slider-mvp-roadmap.md) | Windows Resize Slider MVP | Windows resize 默认表面为 slider，Wave 1/2 已实现 |
| [ZP-2026-0005](./doing/ZP-2026-0005-open-zpet-format-v1-migration-roadmap.md) | Open Zpet Format v1 | 开放包格式 v1；主应用与 CLI 已落地，示例包与公开说明待推进 |
| [ZP-2026-0006](./doing/ZP-2026-0006-dcomp-revival-roadmap.md) | DComp Revival | DComp 渲染主线（P1） |
| [ZP-2026-0008](./doing/ZP-2026-0008-dcomp-and-rig-animation-work-plan.md) | DComp 与高自由度动画总计划 | 双会话共享总协议（P1） |
| [ZP-2026-0010](./doing/ZP-2026-0010-action-orchestration-workflow-demo.md) | 交互蓝图工作区 | 当前分支 `bitfun/action-orchestration-workflow-demo`（P1） |

## ready

| ID | 任务 | 说明 |
| --- | --- | --- |
| [ZP-2026-0025](./ready/ZP-2026-0025-pi-provider-credential-productization.md) | Pi provider 与凭据产品化 | 按 ADR 0003 收敛 Pi Models、连接级 typed secret 与安全凭据产品表面 |
| [ZP-2026-0023](./ready/ZP-2026-0023-agent-driven-desktop-e2e-harness.md) | Agent 驱动的桌面 E2E Harness | 隔离真实 Tauri 窗口自动化、确定性断言、可选 live smoke 与 Agent 视觉验收 |
| [ZP-2026-0017](./ready/ZP-2026-0017-native-ai-response-budget.md) | Native AI 响应体预算 | security；native provider 与 SSE 读取存在无界 body 风险，待独立修复 |
| [ZP-2026-0004](./ready/ZP-2026-0004-resize-native-drag-click-through-stale-interactivity.md) | Resize 拖拽后 click-through 短暂失效 | bug；验证顺序已列，待单独处理 |
| [ZP-2026-0009](./ready/ZP-2026-0009-windows-rust-tests-unix-only-gating.md) | Windows Rust 测试 Unix API 未门控 | bug；修复走独立小 PR |

## proposed

| ID | 任务 | 说明 |
| --- | --- | --- |
| [ZP-2026-0007](./proposed/ZP-2026-0007-dcomp-rig-animation-roadmap.md) | DComp 骨架动画（RA 系列） | research；待用户评审 |
| [ZP-2026-0012](./proposed/ZP-2026-0012-deepseek-harness-integration-decision.md) | DeepSeek Harness 可选高级后端 | 保留调查与可选 PoC 提议；默认自有框架已由 ADR 0001 确认，不阻塞 0018 |

## deferred

| ID | 任务 | 说明 |
| --- | --- | --- |
| [ZP-2026-0003](./deferred/ZP-2026-0003-pet-resize-interaction-strategy-unification.md) | Resize 交互策略统一 | risk；主路径已统一，跟踪四角拖拽实验重启/删除条件 |

## done

| ID | 任务 | 说明 |
| --- | --- | --- |
| [ZP-2026-0035](./done/ZP-2026-0035-ai-connection-session-selection.md) | AI 连接管理与会话选模分离 | 去除激活、会话独立选模与测试记录；自动检查及三档浏览器验收通过 |
| [ZP-2026-0034](./done/ZP-2026-0034-console-collapsible-navigation.md) | 控制台可折叠导航 | 蓝图进入自动折叠、顶部与侧栏一体化；维护者确认效果，2,133 项测试通过 |
| [ZP-2026-0032](./done/ZP-2026-0032-ui-reference-refresh.md) | UI 参考体系更新 | 真实页面参考与组件状态检查台；旧样板退役，2,127 项测试与三档浏览器验收通过 |
| [ZP-2026-0031](./done/ZP-2026-0031-xiao-z-story-prototype.md) | 小Z的桌面异闻簿单章原型 | 两个结局、独立存档与摘要；2159 项测试、构建与三档 WebView 视觉验收通过 |
| [ZP-2026-0028](./done/ZP-2026-0028-thinking-presence-duration-mismatch.md) | 思考状态与 thinking 动作组时长不同步 | presence 按轮次续租、失联回收；2,137 项测试与 WebView 浏览器验证通过 |
| [ZP-2026-0029](./done/ZP-2026-0029-ai-settings-ui-refinement.md) | AI 设置流程与界面精简 | 开源源码调研、连接与模型流程降噪、三档视觉与键盘验收；2088 项测试通过 |
| [ZP-2026-0027](./done/ZP-2026-0027-companion-assistant-product-direction.md) | 桌宠助理产品方向 | 用户确认自有空间与两档权限；正式产品定义及 ADR 0004 已记录，未开始实现 |
| [ZP-2026-0025](./done/ZP-2026-0025-context-menu-window-placement.md) | 桌宠右键菜单动态扩窗与定位 | macOS / Windows WebView 用户验收通过；Windows 文本缩放回归已修复，检查通过；DComp 按用户要求跳过，归档 |
| [ZP-2026-0026](./done/ZP-2026-0026-chat-configuration-readiness.md) | 聊天配置就绪与未配置空态 | 空态、当前连接模型、凭据预检与三档浏览器 QA 完成 |
| [ZP-2026-0024](./done/ZP-2026-0024-pi-pet-feedback-lifecycle-experiment.md) | Pi 桌宠反馈生命周期实验 | D01-D18 与真实 Tauri 成功 / 失败链路验收通过；取消以确定性 D09 为事实源，维护者确认归档 |
| [ZP-2026-0021](./done/ZP-2026-0021-pi-file-tool-experiment.md) | Pi 受限文件工具实验 | 创建 / 越界 / 覆盖 / 取消验收、全量复测与实现审阅通过，归档 |
| [ZP-2026-0020](./done/ZP-2026-0020-pi-chat-experiment.md) | Pi AI 与 Agent Core 接入实验 | 真实聊天与受限工具闭环验收、复测与权限审阅通过，用户确认采用 |
| [ZP-2026-0016](./done/ZP-2026-0016-production-dependency-security-audit.md) | 生产依赖安全审计 | 已修复 `linkify-it` 与 AI SDK provider-utils 生产漏洞，审计清零并完成全量回归 |
| [ZP-2026-0014](./done/ZP-2026-0014-blueprint-independent-action-nodes.md) | 蓝图独立动作节点与素材总览退场 | 独立动作、多个触发入口、单动作素材流程与三档视觉验收 |
| [ZP-2026-0013](./done/ZP-2026-0013-action-group-canonical-writes.md) | 动作组 V2 写入与投影收敛 | V2 统一读写，旧输入与 v1 包兼容，1,899 测试通过 |
| [ZP-2026-0011](./done/ZP-2026-0011-docs-governance-v2.md) | 文档治理 v2.0 落地 | 引入 tasks/KB/material/logs，活跃任务迁移完毕 |

## 历史区（迁移前存量）

- `docs/development/done/`：完成任务索引见 [done/README.md](../development/done/README.md)
- `docs/development/deferred/`：暂缓任务历史，见 [deferred/README.md](../development/deferred/README.md)
- `docs/issue/closed/`：已关闭问题历史，见 [issue/README.md](../issue/README.md)
