ID: ZP-2026-0061
Kind: feature
Priority: P1
Title: Windows Pi 桌面助理完整工具链启用
Owner: qzq
Created: 2026-09-20
Updated: 2026-09-20
Scope: windows, pi, assistant, packaging
Related: docs/tasks/verifying/ZP-2026-0049-assistant-pi-operation-baseline.md

# Windows Pi 桌面助理完整工具链启用

## 当前交接摘要

Windows x64 的 Pi、随包 Node、七种通用工具和公共网页搜索已完成并在本机开启。实际 WebView 通过 OpenCode Go `deepseek-flash` 自主执行八种工具共九次操作，全部成功；用户确认完整 PowerShell，并要求保持“需审批”。开发与独立打包运行均验证，NSIS debug 包构建成功且解包后的真实 worker 自检通过。没有提交、推送或公开发布；正式发行签名仍属发布流程。

## 验收

- [x] Windows 随包 Node、worker 完整性及真实 ready 握手通过，无需用户安装 Node。
- [x] 默认兼容纯文本聊天路由启用 Pi，能力查询与实际路由一致。
- [x] 七种通用工具、web_search 与旧文件工具在 Windows 原生 broker 工作。
- [x] 中文/空格路径真实创建、读取、编辑、检索、重命名，保留备份与授权。
- [x] 终端非零退出、超时、取消和后代回收测试通过，明确平台隔离差异。
- [x] 启动 WebView 桌宠，通过实际聊天模型执行文件与搜索任务并核验产物。
- [x] 前端、适用原生、构建、文档和子模块检查通过；原生权限受限测试明确列出，不宣称未过滤全量通过。

## 授权、风险与回滚

本轮用户授权 Windows 实现、本机配置和启用，并明确选择“启用完整 PowerShell”和“保留需审批”。终端与平台权限变化在本任务记录；公开合并仍按 AGENTS.md 需要维护者审核。Windows 当前用户 PowerShell 与 macOS Seatbelt 不是同等级隔离：任意获准命令拥有当前用户真实文件与网络权限，结构化工具的私有目录保护不能约束任意终端。环境清理与 Job Object 只提供相应环境和生命周期合同。只读任务拒绝终端，使用结构化工具；WMI、服务、提权和计划任务等外部委托不属于受支持前台工具合同。模型凭据只写本机私有存储，未进入仓库。

可通过 `ZPET_AI_BACKEND=native` 或本机 `pi-runtime.json` 的 `backend: "native"` 回滚执行器；已完成文件操作不会因关闭 Pi 自动撤销。本机测试优先使用隔离临时材料。

## 实现与复现

- Node 24.21.0 Windows x64 官方 ZIP 校验后仅提取 Node / LICENSE，Tauri Windows `externalBin` 携带 `zpet-node.exe`。应用支持 `--check-pi-runtime`；自定义配置优先使用 Windows `USERPROFILE`。正常开发入口为 `npm run dev:pet -- --open-chat`，默认 auto 已启用助理，无需实验标志。
- 修复目录句柄 BACKUP_SEMANTICS、写入/编辑时读句柄共享、取消创建的对象删除、glob 分隔符。规范化盘符、扩展路径与大小写；拒绝 ADS、设备名、drive-relative、junction、hardlink，并修复尚未创建私有目录的扩展路径别名绕行。
- PowerShell 5.1 使用绝对系统路径、NoProfile、NonInteractive、隐藏窗口和清理环境。固定 bootstrap 在 Job Object 绑定完成后才接收 UTF-8 命令，支持中文、空格、长脚本；Job close 回收受监管进程树。审批、降权、搜索拒绝、资源拒绝和取消沿用原生任务所有权。
- 模型 schema 与每轮上下文明确 Windows PowerShell 语法；能力查询、审批文案与权限选择说明同步返回真实平台边界。
- Windows 回归还修复聊天测试持有 SQLite 连接时删除目录，以及历史清理根路径为普通文件却被 Windows NotFound 误判为成功的问题。没有新增历史迁移或再次清空用户历史。
- 真实验收发现共享 Gateway 逐块丢弃空白，导致文件名空格、工具轮次分段和代码块换行丢失；现保留独立空白块，只在整轮仅空白时按空回复处理，并加入精确文本还原回归。

## 验收证据（2026-09-20）

### 自动检查

- `npm test`：236 个测试文件通过，1 个既有文件跳过；2517 项通过、10 项跳过。诊断脚本路径按显式目标平台生成；Windows 文件 symlink 测试仅在系统报 EPERM 时明确跳过，directory junction 检查通过。
- `npm run build`：Pi bundle、TypeScript、Vite 通过。
- Windows 原生适用套件：292 项通过、7 项既有 ignored、10 项按名称过滤。首次未过滤运行明确遇到系统 code 1314（无创建 symlink 特权）；没有提高系统权限或把它们记作已验证。过滤项是 `local_credentials_read_rejects_symlinked_parent_directory`、四项 `app_data_asset_*symlink*`、两项 `hatch_task_*symlink*`、三项 `suite_package_*symlink*`；完整名称及运行日志保留在忽略目录 `local/windows-pi/cargo-test-final.log`。无过滤的 `cargo test --lib` 在当前机器权限下仍不全绿。
- `cargo test --lib assistant_integration -- --ignored --test-threads=1`：3 项通过。真实打包 Pi SDK → loopback provider → native broker，验证审批/拒绝/取消、七工具重命名、非零退出及 web_search 生命周期；不使用远端模型伪装确定性测试。
- PowerShell 6 项实盘测试、Windows 文件 7 项实盘测试通过。覆盖长命令、5 MiB 输出限流、非零退出、环境 canary、前台及后代取消/超时/成功收尾、权限撤销、中文目录、备份、hardlink 与无需额外特权的 junction。
- `npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过；没有修改素材工具子模块。

### 真实桌宠与模型

默认 auto、WebView、OpenCode Go `deepseek-flash`，request ID `chat-0a894c44-a3ea-44f3-b703-1c5c66dc61e0`。在当前桌宠自有空间新建 `Windows 验收 2026-09-20/原始 笔记.txt`，连续完成 write / web_search / read / edit / ls / find / grep / bash / read，共九项原生操作均成功。PowerShell `Rename-Item -LiteralPath` 退出码 0；最终 `验收 完成.txt` 29 字节，完整内容为 `Windows Pi 验收：verified\n`，旧路径不存在，edit 备份保留 draft 原文。Exa 返回实际 Tauri 官方文档来源，模型回复提供链接。另一次单命令验证 `chat-2a0d8d10-efe7-46af-a917-d3dc71f61d43` 输出 Windows PowerShell 已就绪、退出码 0。

已有 Mac 连接经已核对的私人 SSH 目标同步到本机，旧 Windows 空设置保留备份；只复制选中连接凭据，没有把私人正文或凭据写进共享文档。用户数据留在 Tauri 私有目录，验收只操作新建材料。

最后重建的分发实例再次执行 `chat-bc420345-27c2-4aed-b70e-a38aff2eb68d`，ls / find / read 三项成功；已保存回复精确保留 `text` 代码块与 `Windows Pi 验收：verified` 中的空格和换行，DOM 正确渲染代码块，原始文件内容未变。权限选择值为 `approval`。验收完成后关闭 CDP 调试端口，再启动相同分发实例供日常使用。

### 分发与 UI

- `npm run tauri -- build --debug --bundles nsis` 成功，产生 `z-pet_0.1.0_x64-setup.exe`；SHA-256 `190e9ae86e8d3d73fd056e3fbff3e790304e5c34e4b7fa7f15647c2a71efa15d`。包内核对 Node、worker、manifest 和完整 LICENSE。
- 把宿主、Node、Pi 资源移到 checkout 外运行位置，从临时 cwd、无 Node PATH 环境执行 `--check-pi-runtime` 成功；分别移走 worker / Node 均失败且报 `pi-runtime-invalid`，没有源码或系统 Node 回退。
- 实际 NSIS 解包目录再次自检成功，随后从该目录启动 WebView，URL 为 `http://tauri.localhost/`；停止 Vite 后能力仍可用，原会话与需审批状态正常恢复。此证据是未签名 debug 安装包及分发内容验收，不声称完成正式签名发布或安装器升降级测试。
- 依 UI workflow 观察既有 AI 设置样板；真实 Windows PowerShell 审批在 1100×760、820×620 清楚显示当前用户权限/非沙箱、完整命令和授权范围。另用正式聊天 fixture 在浏览器验证 1100×760、820×620、560×420，DPR 1，scrollWidth = clientWidth，无横向溢出；窄窗口可滚动查看命令，允许/拒绝按钮完整可见；真实审批经键盘 Enter 继续并完成。原生 WebView 560 宽模拟首次截图捕获到侧栏收起过渡，未当作通过证据，稳定浏览器复核通过。
- 原始截图、日志与包位于忽略的 `local/windows-pi/` / 生成目录，可能被清理；本任务保留脱敏可复现结论，未提交图片或私人诊断正文。

## 长期事实与参考

已同步 [Pi 执行层](../../architecture/ai/pi-execution-layer.done.md)、[助理架构](../../architecture/ai/companion-assistant-workspace.done.md)、[聊天事件](../../architecture/ai/ai-chat-runtime-events.done.md)、[产品说明](../../product/桌宠助理产品说明.md) 和 [运行时开发说明](../../../ops/pi/README.md)。参考 [Pi 0.85.1 shell 实现](https://github.com/earendil-works/pi/blob/v0.85.1/packages/coding-agent/src/utils/shell.ts) 和 [Microsoft Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects) 核对平台与进程合同；未把第三方产品的权限承诺自动套用到 z-pet。
