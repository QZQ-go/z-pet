ID: ZP-2026-0030
Kind: feature
Priority: P1
Title: 桌宠助理 v1：文件与笔记
Owner: qzq
Created: 2026-09-15
Updated: 2026-09-26
Scope: assistant, chat, native-file-tools
Related: docs/product/桌宠助理产品说明.md

# 桌宠助理 v1

用户授权按已确认的产品目标完成实现。事实源为 [产品说明](../../product/桌宠助理产品说明.md) 与 [ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md)。

## 验收目标

- 同一聊天入口，按本机 suite identity 自动创建并跨会话保留空间。
- Markdown / 文本列目录、搜索、读取、创建、更新；成果默认进入自有空间。
- 默认需审批；外部资源按本任务、规范化资源范围、操作类型授权。完全开放免应用重复审批。
- 目录只读授权覆盖连续读取；修改需新增授权。拒绝不能通过子路径绕过。
- 原件修改前保存可恢复版本，检查读取版本与写入版本一致，记录实际结果。
- 用户停止、关窗、切宠、宿主退出停止新操作。重启将未完成任务标为中断，不自动继续。
- 聊天显示权限、真实任务状态、审批、成果入口与折叠变更记录；旧成果可找回。
- 私人工作空间、权限和任务记录不进入套组导出；复制/导入生成独立身份，改名保留空间，删除保留成果。

## 实现分工与契约

- 原生 assistant 模块拥有磁盘目录、任务状态、权限、文件执行及审计。
- Pi 执行组件拥有模型工具循环，所有文件调用必须通过原生 broker。
- 前端 Gateway 传递 suite 身份，聊天消费原生快照并通过明确用户操作处理审批。
- v1 不提供 shell、网页研究、Office 解析、删除/移动工具和后台调度；工具提示如实表达可用能力。

## UI shape brief

Surface lane: companion conversation workspace
Current object: 当前桌宠与当前任务
Primary user task: 交代笔记工作、审批新增范围、找回成果
Main layout: 保留聊天消息和 composer，轻量工具条与按需空间面板
Information hierarchy: 当前任务/审批优先，历史记录折叠
State expression: 原生任务状态与执行结果，等待审批独立于模型请求超时
Action area: 空间/权限在轻工具条，审批按钮紧邻实际目标
Density budget: 正文 12–14px，间距 8–12px
Card / surface budget: 一个活动任务区域；成果使用文件行
Scroll owner: 消息区与按需空间面板分别滚动，禁止页面横向溢出
Narrow fallback: 1100×760、820×620、560×420 可读可操作
Anti-pattern to avoid: 项目选择前置、日志工作台、模型文字冒充审批或成果

## 风险与回滚

这是应用级文件权限变更，完全开放可修改外部文本。权限逻辑由原生工具层执行；路径、符号链接、拒绝、过期授权、取消和并发修改均须验证。没有 OS 沙箱承诺。公开合并前需维护者 review；实现和本机验证属于用户本次授权。

回滚可恢复旧应用/提交并停用助理执行入口；保留 assistant 本机数据目录及变更前备份，不自动删除用户成果。

## 验证记录

2026-09-15，用户选择使用隔离资料验收。本次不读取真实笔记，不调用真实模型执行文件任务。

- `npm test`：210 文件、2119 项通过。
- `npm run build`：Pi 资源构建、TypeScript、Vite 生产构建通过；9 个执行资源依赖，未扩大许可范围。
- `cargo test --lib`：205 项通过，3 项需要特定运行环境的测试默认忽略。修正一个旧 legacy 路由测试，改为纯路由断言加 loopback 请求，不再因开发者已保存凭据访问真实 provider。
- 显式执行 `bundled_worker_native_files_approval_denial_and_cancel`：使用 Node 24、实际打包 Pi SDK、本地 HTTP 模拟模型及原生 TaskGuard 通过。列目录 → 读取 → 搜索 → 自有空间创建摘要 → 原位更新，目录只读仅一次审批，更新单独一次；核对实际产物、原文和原件备份。额外覆盖拒绝与等待审批时取消，均无写入、无虚假 working / completion。
- 16 个原生隔离目录用例覆盖跨宠与重启、审批复用、拒绝别名 / 子路径绕行、读写升级、完全开放下只读限制、路径替换、链接、hash 冲突、持久化失败回滚及工具预算。
- 新身份测试覆盖删除后新建、改名、复制与两次导入，不继承原空间 / 模式；套组导出排除注入的私人字段。
- `npm run check:submodules` 通过，无子模块变更。

### 视觉验收

入口 `http://localhost:1420/?view=chat&assistantFixture=approval`，DEV 限定的真实聊天组件加内存快照；生产包不包含 fixture。2026-09-15，Ego Chromium，DPR 1。

| 窗口 | 消息滚动区高度 | composer 底部 | 页面横向溢出 | 观察 |
| --- | ---: | ---: | --- | --- |
| 1100×760 | 503px | 740px | 无 | 舞台、审批、输入框完整 |
| 820×620 | 363px | 600px | 无 | 审批范围、按钮和输入框可见 |
| 560×420 | 190px | 412px | 无 | 默认收起侧栏，导航浮层；审批区独立滚动，范围和授权按钮可见 |

实测批准、拒绝、选择资料写入草稿、切换权限、打开空间和打开失败反馈。修复首次审批被空白欢迎区推到视口外的问题，新审批自动滚动到操作区域；空间按钮定位空间面板。最大可见标题 18px，任务仅一个主要卡片，成果为文件行；截图仅保留本机临时文件，不入 Git。

### 能力与剩余审阅

当前交付为 macOS 文件与笔记助理；要求支持工具调用的 Chat Completions 纯文本连接和 Node 22.19+ 的 22.x / 24.x。Windows 文件层交叉编译通过，但无 Windows 实机 / Pi 验收，界面如实显示不支持；按仓库规则未跑 DComp。

权限范围、私有存储和备份实现已回填 [架构](../../architecture/ai/companion-assistant-workspace.done.md)，产品和 ADR 导航同步更新。原始产品方向不变。代码及隔离验证已完成，公开合并与正式发布保留维护者人工审阅门槛。

### 桌面构建与交付

`tauri build --bundles app --no-sign --ci` 完成 macOS release 应用，包内 `--check-pi-runtime` 在 Node 24 下返回 `ok: true`、SDK 0.85.1。产物位于 `src-tauri/target/release/bundle/macos/z-pet.app`，仅本机未签名构建，不是正式发布。测试使用临时准备的 Node 24，不改写用户运行环境配置。

审阅分支 `codex/assistant-v1` 基于任务开始时的 `codex/interaction-blueprint-polish-v3`，避免将已有的 27 个开发提交混入本次审阅 diff。公开合并仍由维护者确认。尚未验证 Windows 助理运行、真实模型对任意任务的完成质量、应用签名和发布流程。

## 收尾记录

2026-09-26 归档：

- 用户确认助理文件与笔记能力自交付后长期日常真实使用，无问题；真实使用覆盖了当时隔离资料验收未触达的范围。
- 维护者人工审阅通过，本任务保留的公开合并权限审阅门槛视为解除。
- Windows 助理侧验收由 [ZP-2026-0061](./ZP-2026-0061-windows-pi-assistant.md) 承接完成；操作能力扩展见 [ZP-2026-0049](./ZP-2026-0049-assistant-pi-operation-baseline.md)。
- 应用签名与正式发布流程不属于本任务范围，随后续发布任务处理。
