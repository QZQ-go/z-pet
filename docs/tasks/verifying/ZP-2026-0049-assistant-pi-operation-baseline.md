ID: ZP-2026-0049
Kind: feature
Priority: P1
Title: 桌宠助理 Pi 操作能力基线
Owner: qzq
Created: 2026-09-18
Updated: 2026-09-18
Scope: assistant, native-tools, pi, chat
Related: docs/tasks/verifying/ZP-2026-0030-companion-assistant-v1.md

# 桌宠助理 Pi 操作能力基线

## 当前交接摘要

用户反馈完全开放模式仍不能给笔记重命名，要求桌宠至少拥有 Pi agent 的操作能力，并在本轮明确选择“直接推进实现”。已把 `read / write / edit / bash / grep / find / ls` 接入原生授权、执行记录和取消链路，保留两档权限与自动空间。代码、确定性联调和 UI 验证在本轮完成；公开合并前仍需维护者审阅终端执行权限。未提交推送、未发布、未重启用户正在使用的桌宠实例。

## 事实与决策依据

- v1 的五个文本工具、24 KiB 文件限制以及 `No shell, move, delete` 提示共同构成缺口；截图中的重命名请求无法完成是现有工具限制。
- 对照版本为当前锁定的 Pi 0.85.1。[官方 README](https://github.com/earendil-works/pi/blob/v0.85.1/packages/coding-agent/README.md) 的默认执行工具为 read/write/edit/bash，工具选项另外包含 grep/find/ls。上游会话、CLI、认证、扩展包和完整产品 UX 不随本次工具基线迁入。
- 延续 [ADR 0003](../../KB/decisions/0003-pi-provider-and-credential-ownership.md) 与 [ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md)：Pi 提供工具循环，z-pet 拥有权限、空间、会话、凭据和执行事实。参数 schema 不等于授权。
- 用户明确授权本次实现和验证；公开合并仍按根 AGENTS.md 由维护者审阅权限风险。无需为本地代码实施再请求相同确认。

## 验收范围

- [x] 七种通用工具接入模型请求与原生 broker；不再限制新工具只能处理 Markdown/TXT。
- [x] 分段读取、创建嵌套目录、备份覆盖、唯一匹配的批量精确替换、正则搜索和 glob 查找。
- [x] 通过终端在隔离目录真实完成中文 / 空格路径的重命名，旧路径消失且内容一致。
- [x] 命令的非零退出、输出截断、超时和取消如实返回；停止回收进程及同组后代，不能假报成功。
- [x] 外部读取与写入授权继续隔离；终端以真实“本次任务的系统命令执行”授权，工作目录不是权限边界；完全开放直接执行。
- [x] 已拒绝的资源不能借终端绕行；应用私有数据不通过终端暴露；只读任务的终端禁止文件写入，结构化工具仍允许在自有空间创建新总结。
- [x] 聊天按实际工具显示操作记录，审批明确展示当前命令与执行范围；命令工作目录不冒充成果。
- [x] 打包 Pi SDK + loopback provider + native broker 联调；前端三档尺寸、针对性测试及必要检查。
- [x] 更新长期产品、架构事实和运行限制。

## 风险与回退

命令执行显著扩大外部文件、网络和系统能力。需审批模式不能沿用普通文件读写许可自动放行 bash，也不能把 cwd 文案包装成文件系统沙箱。完全开放按用户任务免应用审批，仍保留操作系统限制、应用私有数据隔离、明确只读约束和停止机制。终端停止/超时只保证回收初始进程组；setsid 或 POSIX_SPAWN_SETSID 主动脱离的程序仍可能留存，模型明确不得启动脱离或守护程序。此边界需维护者在公开合并前接受或更换执行隔离方案；不能以进程组测试宣称所有后代都会被回收。命令产生的修改不自动拥有结构化 write/edit 的原件备份；如实呈现已有副作用，不能承诺停止会回滚。

本轮在 macOS 现有助理路线实现；不改变 Windows / Intel 支持范围，不增加 Tauri renderer 任意 shell command 权限。浏览器自动化、办公文件解析、持久后台任务与多模态工具输入仍须按自身能力验收。普通 CLI 可以由 bash 调用，但“能启动命令”不能替代某种文件格式或服务集成的验收。

回退可恢复旧五工具目录和 native broker 路由；新增审计字段保持可选、旧持久状态可读，无用户数据迁移。命令对用户文件已造成的更改不能通过代码回退撤销。

## 验收证据与复现

- `npm test`：229 个文件、2427 项通过；覆盖现有前端与 Pi 协议测试。权限复核后对受影响协议的 4 个测试文件、85 项再次定向验证通过；最后前台命令约束提示更新后，工具及 Agent 的 59 项再次通过。
- `npm run build`：TypeScript、Vite 及 Pi bundle 构建通过。
- `cargo test --lib`：原生全量 235 项通过、5 项按既有约定 ignored；其中助理联调的 2 项另行显式运行通过。一次并行回归曾出现 fixture worker ready 阶段的意外 EOF，定向复跑及随后全量复跑均通过，未复现；未把猜测原因记录为结论。
- `cargo test --lib assistant_integration -- --ignored --test-threads=1`：2 项通过。使用实际打包 Pi SDK、loopback provider、native broker 与临时假笔记，依次调用七种工具；中文/空格文件名真实重命名，旧路径不存在、字节一致；JSON 创建和精确更新有备份；非零退出 7 的 stderr 与 exitCode 回到后续模型请求。原有目录读取授权、外部更新授权、拒绝、取消用例仍通过。该证据不是远端模型自主规划或真实用户笔记验收。
- 原生假凭据测试检查实际独立凭据目录的路径边界、祖先递归、大小写和链接别名。shell 测试覆盖重命名、拒绝、只读空间旧文件保护、超时、停止、失败输出和截断。全部使用隔离临时数据，不读取真实凭据或修改用户笔记。
- UI 使用隔离 Vite 1421 的 `?view=chat&assistantFixture=command-approval`。Ego 浏览器在 1100×760、820×620、560×420 检查完整命令、长中文路径换行、任务授权说明、键盘允许/拒绝、详情退出码及输出入口。无横向溢出；560 高度下审批区滚动，聚焦按钮后按钮完整可见。对照了控制台 AI 列表/编辑/模型设置表面，不改其布局。
- 本机临时截图 `/tmp/zpet-0049-approval-1100.png`、`/tmp/zpet-0049-approval-820.png`、`/tmp/zpet-0049-approval-560-focused.png` 不入 Git，不作为跨机长期原始证据。命令审批通过后只展示实际 outputPath，cwd 不作为成果。浏览器 fixture 无真实文件 IO。
- `npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过；子模块检查已刷新远端引用，未改子模块。

## 长期事实回填与待验收范围

已更新 [产品说明](../../product/桌宠助理产品说明.md)、[助理架构](../../architecture/ai/companion-assistant-workspace.done.md)、[Pi 执行层](../../architecture/ai/pi-execution-layer.done.md)、聊天框架与 `ops/pi/README.md`。

按根 AGENTS.md，终端扩大执行能力的权限风险需在 PR 中明确，并等待维护者人工确认后公开合并；本轮没有创建或合并 PR。正式安装包签名/公证和远端模型的日常工作体验验收也不由临时目录联调替代。用户现有运行实例需要重启才能加载新 Rust broker。

权限复核同时试验了限制 setsid/setpgid 的 Seatbelt 规则，但 posix_spawn 新会话属性仍可脱离；禁用整个 posix_spawn 会破坏通用命令兼容性，因此未引入不完整的后台回收保证。普通前台/同组后代超时与取消测试仍是当前可验证合同。
