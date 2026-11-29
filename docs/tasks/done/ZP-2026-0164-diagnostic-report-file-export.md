ID: ZP-2026-0164
Kind: bug
Priority: P1
Title: 诊断报告生成修复与单入口文件导出
Owner: qzq
Created: 2026-11-03
Updated: 2026-11-04
Scope: console-advanced, diagnostic-report, diagnostic-query-boundary
Source: 用户反馈诊断报告生成失败，并确认只保留「导出诊断报告」文件出口
Depends-On: -
Related: ZP-2026-0162, docs/architecture/local-diagnostics.done.md, docs/design/control-console-ui-design.md

# 诊断报告生成修复与单入口文件导出

## 当前交接摘要

2026-11-04：在当前 `macOS 验收主机`（macOS 27.2 ARM64）隔离 WebView 完成系统保存对话框的保存、取消、写入失败和重试验收。保存与重试文件均读回为合法 schema v2 报告，包含摘要和 AI 失败来源缺失原因，大小分别为 4,873 / 6,805 字节；取消与只读目录失败均未写文件，失败反馈可重试且未暴露原始错误。临时报告位于 `/tmp/zp-2026-0164-acceptance/success/`。DComp 默认跳过，Windows 原生链路未覆盖。

历史实施记录（2026-11-03）：高级页已收敛为唯一「导出诊断报告」按钮，点击后生成一次报告并直接调用系统保存对话框；复制入口与确认面板已删除。默认桌面查询改为 `diagnostics_get_ai_failure_summaries`，该命令仅让 `pet-console` 查询最多 10 条低敏摘要，并通过 read-only SQLite 打开，不创建或迁移聊天库；其他聊天数据库命令仍拒绝控制台。可选来源失败会在 `coverage.sources` 中带固定原因码降级，失败反馈不暴露原始错误。聚焦 TypeScript 92 项通过；全量 Vitest 402 个文件、5,646 项通过、1 项跳过；构建、文档检查、Rust 摘要 3 项 / policy 1 项与 diff 检查通过。真实高级页三档 viewport 与键盘焦点检查通过。macOS 验收主机隔离 `ops:ipc-policy-e2e` 通过（`ipc-policy-passed`、138 项检查、9 个窗口）；该套件不操作诊断保存对话框。

故障来自控制台在 assembler 之前初始化聊天数据库，并调用受 `chat-database` 策略保护的摘要命令。当前已替换为专用只读摘要命令，并补默认控制台调用回归及权限正反矩阵；2026-11-04 已在隔离 Tauri WebView 中实测系统保存面板 accept、cancel、原生写入失败和重试，浏览器 mock 未作为替代证据。

本任务承接已完成的 [ZP-2026-0162](../done/ZP-2026-0162-local-diagnostics-reliability-and-lifecycle.md)，不重开旧任务。此次用户决定替代旧任务 §7.2 的「复制 / 保存双入口及共享确认面板」和 browser-only 复制路径；报告低敏边界、来源覆盖说明、JSON 格式及大小预算继续有效。

## 已确认的产品方案

- 高级页诊断行只保留一个标准次级按钮，文案严格为 **「导出诊断报告」**。移除「复制诊断报告」「保存诊断报告…」及其重复操作入口，保留当前分组、设置行和按钮样式。
- 点击后生成本次报告快照，随后直接打开系统保存对话框，默认导出 `.json` 文件；不再打开应用内报告确认面板，也不要求再次选择复制或保存。
- 设置行保留简短说明：**「导出本机诊断摘要，用于排查问题；不会自动上传。」** 来源状态、缺失原因和省略项写入报告，不新增常驻诊断详情或查看器。
- 导出进行中禁用按钮，避免重复生成或重复打开保存对话框；操作结束恢复可用。按钮常态文案保持上述六个字。
- 文件实际写入成功后给出简短成功反馈；取消系统保存对话框安静返回，不写文件、不显示失败。生成或保存失败时给出可重试的简短提示，不暴露原始内部错误。
- 某个可选数据源不可用时仍导出其他可用内容，并在报告中明确标注缺失；只有无法组装有效报告或无法保存时才按整体失败处理。

## 已确认的故障与证据范围

1. [控制台接线](../../../src/console/app.ts) 中 `createDefaultAiFailureDiagnosticsProvider` 直接调用 `diagnostics_get_ai_failure_summaries`，不初始化聊天数据库。
2. [只读摘要命令](../../../src-tauri/src/commands/chat_database.rs) 固定最多 10 条、只返回聚合元数据；底层使用 `SQLITE_OPEN_READ_ONLY`，数据库缺失时返回通用不可用错误，不创建目录、不运行迁移或恢复。
3. [命令策略](../../../contracts/tauri-command-policy.v1.json) 为只读摘要命令单独授权 `pet-console`；`chat-database` 的初始化、正文查询和读写命令保持原允许窗口矩阵，并有 Rust 正反测试。
4. 高级页已删除原报告确认面板，独立文件保存流程经 `saveDiagnosticReportFile` 直接调用现有受控原生写入命令。

最初结论来自源码与策略静态核对，未从用户运行中的 WebView 捕获原始 IPC 错误。修复回归已覆盖未注入 provider 的 `pet-console` 导出调用、摘要命令名称和不再初始化聊天数据库；策略矩阵与只读数据库访问由 Rust 测试覆盖。2026-11-04 已通过隔离 WebView 实测系统文件对话框 accept/cancel、保存失败和重试，并读回核对导出文件；浏览器 mock 未作为原生链路证据。

## 实施范围

### 1. 修复查询边界与来源降级

- 控制台导出不再以初始化聊天数据库为前置条件。优先复用或抽出只返回低敏 AI 失败摘要的诊断查询边界；数据库确实不可用时返回可辨识的不可用状态。
- 正常可查询时保留现有 AI 失败摘要内容。不能通过永久删除该来源、无条件返回空数组或永远标为不可用来消除报错；「查询成功且零条」与「查询失败」必须区分。
- 在各可选来源的读取边界隔离异常，至少覆盖此次 AI 失败摘要前置读取；沿用原生事件、运行摘要、sink health、retention 等已有降级语义。报告的 `coverage.sources` 与必要 `notes` 明确来源、可用性及低敏原因码。
- 不把 `pet-console` 加进整个 `chat-database` 读写权限组。若恢复摘要需要调整授权，限定为独立的只读摘要命令或拆出的单命令策略，同步 Rust/TS 契约和正反权限测试；不得连带开放聊天正文查询、增删会话、附件或数据库初始化能力。
- 错误信息沿用低敏投影，不将原始 SQL、路径、凭据、聊天正文或 provider payload 写进普通报告或 toast。

### 2. 收敛文件导出流程

- 以现有 [报告 assembler](../../../src/diagnostics/diagnostic-report.ts)、[控制台报告适配](../../../src/diagnostics/local-diagnostics-report.ts) 和 [文件导出管线](../../../src/diagnostics/diagnostic-report-export.ts) 为基础，统一为「生成一次快照 → 系统保存对话框 → 原生写入 → 反馈」。
- 调整 [高级页 renderer](../../../src/console/app-rendering.ts) 和控制台接线，移除诊断专用复制动作、共享确认面板及不再使用的样式/测试；按调用者清点处理遗留 copy 命名，不为改名扩展成全仓重构。
- 继续使用现有 schema v2、合法 JSON、2 MiB 预算、来源/省略说明及保存前二次脱敏；不读取或打包私人聊天 JSONL。每次用户重新导出可以生成新快照，同次保存不在后台替换内容。
- 保存失败后允许再次导出，取消不作错误处理。browser-only 缺少原生保存能力时如实提示不可用，不恢复复制出口，也不显示虚假成功；新增浏览器下载能力不在本任务范围。

## 验收标准

- [x] 高级页诊断行只有一个按钮，文字严格等于「导出诊断报告」；无省略号、复制入口或应用内重复确认面板，辅助说明符合已确认方案。
- [x] 控制台接线回归覆盖未注入的默认 Tauri 摘要 provider，确认生成报告前调用窄只读摘要命令且不初始化聊天数据库。
- [x] AI 失败摘要成功且有记录时保留低敏字段；成功零条与 provider 查询失败在 `coverage` 中可区分。来源失败不会清空已成功来源；报告 assembler JSON 回归通过。
- [x] 原生事件、runtime summary、sink health、retention、chat trace、AI 摘要与已保存连接摘要分别降级；失败原因不包含原始异常，成功来源仍保留。
- [x] 在隔离 WebView 中通过系统保存对话框完成实际保存、取消、失败后重试；两份文件读回均为合法 `kind: "z-pet-diagnostic-report"` / schema v2，包含摘要及 `ai-failure-summaries` 的固定缺失原因 `ai-failure-summary-unavailable`，文件大小 4,873 / 6,805 字节（均低于 2 MiB）。取消和受限目录写入失败均未产生文件；失败 toast 提供重试且不泄露原始错误。
- [x] 摘要查询 allow/deny 矩阵通过；`pet-console` 仍不能调用常规聊天数据库查询、搜索、写入或初始化命令。原生保存命令仅接受用户目标路径和合法诊断 JSON。
- [x] 脱敏和预算相关回归通过：报告二次脱敏、路径 / 凭据屏蔽及 2 MiB 裁剪已有测试；不读取或打包私人 JSONL。
- [x] 按 [UI 工作流](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 检查真实高级页 `http://127.0.0.1:1421/?view=console&section=advanced`：`1100×760` / `820×620` / `560×420`，DPR 1；document/main 无横向溢出（scrollWidth=clientWidth），按钮标签不截断、布局不重叠，窄窗口侧栏按既有断点收起；Tab 可到达按钮且显示 focus-visible 环。截图保留在 `/tmp/zp-2026-0164-stable-*.png`，未入 Git。
- [x] 在 `macOS 验收主机`（macOS 27.2 ARM64）隔离 debug `.app` 实测上述原生链路，Bundle ID 为 `com.qzq.zpet.zp-2026-0164.53441d718b`；临时读回文件位于 `/tmp/zp-2026-0164-acceptance/success/`，截图未入 Git。DComp 默认跳过；Windows 当前没有仓库 E2E 宿主 / 套件，仍未覆盖。
- [x] 运行完整 `npm test`、`npm run build`、`npm run docs:check`、`git diff --check`；诊断与权限 Rust 测试及 TypeScript 聚焦测试通过。

## 边界、风险与回滚

范围限于本次生成故障、单出口交互及直接相关回归。不新增遥测上传、诊断查看器、ZIP、私人日志导出或数据迁移，不修改聊天业务存储和生命周期采集策略。

主要风险是修复时扩大控制台的数据访问范围，或以空数据掩盖来源故障。本次只新增固定上限的低敏只读摘要命令，并以独立 policy group 授权 `pet-console`；常规聊天命令仍受原矩阵拒绝。PR 应明确命令、返回字段和正反测试，按仓库规则由维护者人工确认后合并。

按本任务代码切片回退，不清理用户数据库、日志或已有导出文件；源码回退不等于用户数据回退。

## 文档回填与收尾

2026-11-04 已核对 [控制台设计](../../design/control-console-ui-design.md)、[UI 参考页面](../../design/ui-reference-surfaces.md) 和 [本机诊断架构](../../architecture/local-diagnostics.done.md)：当前规范描述单一文件导出、来源降级与实际只读命令边界；架构文档的报告通道表述已从“普通剪贴板报告”更新为“导出的诊断报告”。实际系统保存、取消、失败重试与文件读回均已通过，任务进入 `done/`。Windows 原生链路仍未覆盖，DComp 按仓库约定跳过。
