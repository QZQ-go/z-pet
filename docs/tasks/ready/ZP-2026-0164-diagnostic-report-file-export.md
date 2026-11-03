ID: ZP-2026-0164
Kind: bug
Priority: P1
Title: 诊断报告生成修复与单入口文件导出
Owner: qzq
Created: 2026-11-03
Updated: 2026-11-03
Scope: console-advanced, diagnostic-report, diagnostic-query-boundary
Source: 用户反馈诊断报告生成失败，并确认只保留「导出诊断报告」文件出口
Depends-On: -
Related: ZP-2026-0162, docs/architecture/local-diagnostics.done.md, docs/design/control-console-ui-design.md

# 诊断报告生成修复与单入口文件导出

## 当前交接摘要

2026-11-03：用户反馈高级页的复制、保存诊断报告入口均显示「报告生成失败」，随后确认将产品入口收敛为文件导出，并指定按钮文案为 **「导出诊断报告」**，恰好六个字，不加省略号。本轮只建立任务，产品代码尚未修改；目标、范围和验收已明确，进入 `ready/`。实施时移动本文件到 `doing/`，继续使用同一 ID。

代码与命令策略核对已找到确定的调用冲突：控制台生成报告前调用仅允许聊天窗口访问的聊天数据库命令；前置读取失败会中止整份报告。下一步先补能命中此冲突的回归，再修复诊断查询边界、可选来源降级和导出交互。

本任务承接已完成的 [ZP-2026-0162](../done/ZP-2026-0162-local-diagnostics-reliability-and-lifecycle.md)，不重开旧任务。此次用户决定替代旧任务 §7.2 的「复制 / 保存双入口及共享确认面板」和 browser-only 复制路径；报告低敏边界、来源覆盖说明、JSON 格式及大小预算继续有效。

## 已确认的产品方案

- 高级页诊断行只保留一个标准次级按钮，文案严格为 **「导出诊断报告」**。移除「复制诊断报告」「保存诊断报告…」及其重复操作入口，保留当前分组、设置行和按钮样式。
- 点击后生成本次报告快照，随后直接打开系统保存对话框，默认导出 `.json` 文件；不再打开应用内报告确认面板，也不要求再次选择复制或保存。
- 设置行保留简短说明：**「导出本机诊断摘要，用于排查问题；不会自动上传。」** 来源状态、缺失原因和省略项写入报告，不新增常驻诊断详情或查看器。
- 导出进行中禁用按钮，避免重复生成或重复打开保存对话框；操作结束恢复可用。按钮常态文案保持上述六个字。
- 文件实际写入成功后给出简短成功反馈；取消系统保存对话框安静返回，不写文件、不显示失败。生成或保存失败时给出可重试的简短提示，不暴露原始内部错误。
- 某个可选数据源不可用时仍导出其他可用内容，并在报告中明确标注缺失；只有无法组装有效报告或无法保存时才按整体失败处理。

## 已确认的故障与证据范围

1. [控制台接线](../../../src/console/app.ts) 中 `mountLocalDiagnosticCopyAction` 的 `buildReport` 先等待 AI 失败摘要。默认桌面提供器 `createDefaultAiFailureDiagnosticsProvider` 调用 `driver.initialize()`，再读 `getAiFailureDiagnostics`。
2. [聊天 SQLite adapter](../../../src/chat/conversation-tauri-sqlite-store.ts) 将上述操作映射为 `initialize_chat_database` 和 `chat_get_ai_failure_diagnostics`。
3. [命令策略](../../../contracts/tauri-command-policy.v1.json) 的 `chat-database` 组只允许 `pet-chat`、`pet-quick-input`；[原生 IPC 守卫](../../../src-tauri/src/commands/policy.rs) 对 `pet-console` 返回 `caller-window-not-allowed`。第一个调用被拒绝后，报告 assembler 尚未执行。
4. [现有报告面板](../../../src/console/diagnostic-report-panel.ts) 的 `prepare` 捕获所有异常并展示同一条「报告生成失败」提示，复制与保存因此同时禁用。

上述结论来自当前源码和策略的静态核对，与用户截图所示失败阶段一致；本轮未从用户运行中的 WebView 捕获实际 IPC 错误。排查时运行 `npm test -- --run src/console/app.test.ts src/diagnostics/diagnostic-report.test.ts src/diagnostics/diagnostic-report-export.test.ts`，3 个文件、66 项测试通过；控制台导出用例注入了成功的摘要提供器，未覆盖默认桌面调用与窗口权限组合，不能作为问题已修复的证据。

## 实施范围

### 1. 修复查询边界与来源降级

- 控制台导出不再以初始化聊天数据库为前置条件。优先复用或抽出只返回低敏 AI 失败摘要的诊断查询边界；数据库确实不可用时返回可辨识的不可用状态。
- 正常可查询时保留现有 AI 失败摘要内容。不能通过永久删除该来源、无条件返回空数组或永远标为不可用来消除报错；「查询成功且零条」与「查询失败」必须区分。
- 在各可选来源的读取边界隔离异常，至少覆盖此次 AI 失败摘要前置读取；沿用原生事件、运行摘要、sink health、retention 等已有降级语义。报告的 `coverage.sources` 与必要 `notes` 明确来源、可用性及低敏原因码。
- 不把 `pet-console` 加进整个 `chat-database` 读写权限组。若恢复摘要需要调整授权，限定为独立的只读摘要命令或拆出的单命令策略，同步 Rust/TS 契约和正反权限测试；不得连带开放聊天正文查询、增删会话、附件或数据库初始化能力。
- 错误信息沿用低敏投影，不将原始 SQL、路径、凭据、聊天正文或 provider payload 写进普通报告或 toast。

### 2. 收敛文件导出流程

- 以现有 [报告 assembler](../../../src/diagnostics/diagnostic-report.ts)、[控制台报告适配](../../../src/diagnostics/local-diagnostics-copy.ts) 和 [文件导出管线](../../../src/diagnostics/diagnostic-report-export.ts) 为基础，统一为「生成一次快照 → 系统保存对话框 → 原生写入 → 反馈」。
- 调整 [高级页 renderer](../../../src/console/app-rendering.ts) 和控制台接线，移除诊断专用复制动作、共享确认面板及不再使用的样式/测试；按调用者清点处理遗留 copy 命名，不为改名扩展成全仓重构。
- 继续使用现有 schema v2、合法 JSON、2 MiB 预算、来源/省略说明及保存前二次脱敏；不读取或打包私人聊天 JSONL。每次用户重新导出可以生成新快照，同次保存不在后台替换内容。
- 保存失败后允许再次导出，取消不作错误处理。browser-only 缺少原生保存能力时如实提示不可用，不恢复复制出口，也不显示虚假成功；新增浏览器下载能力不在本任务范围。

## 验收标准

- [ ] 高级页诊断行只有一个按钮，文字严格等于「导出诊断报告」；无省略号、复制入口或应用内重复确认面板，辅助说明符合已确认方案。
- [ ] 从真实 `pet-console` 导出入口进入默认桌面提供器，在当前窗口权限策略下生成有效报告并打开系统保存对话框；回归必须覆盖这条组合路径，不能只注入成功提供器。
- [ ] AI 失败摘要可用且存在记录时，报告包含对应低敏摘要；零条成功与权限拒绝/数据库不可用可区分。注入来源失败后其他来源仍保留，`coverage` 明确标为不可用，最终 JSON 可保存并读回。
- [ ] 原生事件或运行摘要等其他可选来源失败时，仍生成可解释的部分报告；有效来源不因其他来源失败被清空或冒充成功。
- [ ] 保存成功后读回实际文件，检查 schema、摘要、缺失来源及大小；取消不产生文件和失败提示；写入失败无成功提示，按钮恢复且能重试。连续点击至多触发一次导出流程。
- [ ] 若改命令权限，摘要查询的允许/拒绝矩阵通过，`pet-console` 仍不能调用普通聊天数据库读写/初始化命令。文件保存继续只接受受控诊断文档和用户本次选择的目标。
- [ ] 脱敏与预算回归通过：报告不含凭据、完整本机路径、聊天正文、图片 bytes 或私人 JSONL；超预算裁剪仍是完整可解析 JSON，并记录省略。
- [ ] 按 [UI 工作流](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 在 `1100×760`、`820×620`、`560×420` 检查真实高级页的按钮、忙碌状态、键盘可达性与布局；记录 URL、viewport、DPR 和溢出观察，截图不入 Git。
- [ ] 用隔离 WebView 实测系统保存、取消和文件读回，默认跳过 DComp。桌面验收遵守既有私有宿主路由与 Agent 隔离入口；macOS/Windows 分别记录已验证范围，浏览器 mock 不代替原生权限与保存链路证据。
- [ ] 运行诊断相关 Vitest；涉及 Rust/策略时运行相关 Rust 测试。提交前按仓库门禁运行 `npm test`、`npm run build`、`npm run docs:check`、`git diff --check`，多人协作时协调全量门禁串行执行。

## 边界、风险与回滚

范围限于本次生成故障、单出口交互及直接相关回归。不新增遥测上传、诊断查看器、ZIP、私人日志导出或数据迁移，不修改聊天业务存储和生命周期采集策略。

主要风险是修复时扩大控制台的数据访问范围，或以空数据掩盖来源故障。若涉及 Tauri 权限调整，在 PR 中明确具体命令、低敏返回范围和正反测试，按仓库规则由维护者人工确认后合并。当前建文档不修改权限。

按本任务代码切片回退，不清理用户数据库、日志或已有导出文件；源码回退不等于用户数据回退。

## 文档回填与收尾

实施完成后同步 [控制台设计](../../design/control-console-ui-design.md)、[UI 参考页面](../../design/ui-reference-surfaces.md) 和 [本机诊断架构](../../architecture/local-diagnostics.done.md)：将旧复制/双入口/确认面板描述更新为经验证的文件导出行为，补齐来源降级与实际命令边界。只更新相关现行规范，旧任务的阶段证据保留为历史。

特别核对本机诊断架构中「固定 app local data 保存位置」「同一 runId 保存去重」等描述与当前实现的差异，以实际验证结果回填，不能把旧文本当作本次新增产品要求。

实现与自动回归完成后进入 `verifying/`；完成原生链路、UI 验收与长期事实回填后进入 `done/`。移动原文件、更新 `Updated`，运行 `npm run docs:index` 并检查引用。
