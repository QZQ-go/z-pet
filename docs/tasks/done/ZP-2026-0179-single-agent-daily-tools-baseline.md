ID: ZP-2026-0179
Kind: feature
Priority: P1
Title: 桌宠独立处理日常事务的 Agent 工具基线
Owner: qzq
Created: 2026-11-25
Updated: 2026-11-25
Scope: ai-tools
Source: 用户讨论 OpenBitFun 工具差距与桌宠全流程制作能力
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/product/桌宠助理产品说明.md, docs/KB/decisions/0004-companion-assistant-workspace-and-permissions.md, docs/architecture/ai/pi-execution-layer.done.md, docs/architecture/ai/companion-assistant-workspace.done.md, docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md, docs/tasks/done/ZP-2026-0159-agent-image-reading-and-vision-delegation.md

# 桌宠独立处理日常事务的 Agent 工具基线

## 当前交接摘要

完整聊天已支持公开网页读取、前台命令交互、公开图片导入与区域裁切，复用原生授权、停止和操作记录。macOS Apple Silicon 与 Windows x64 均通过三条 Pi 回环及原生定向验收。本地门禁和 Linux/macOS CI 已通过，维护者于 2026-11-25 确认合入 `dev`。[PR #38](https://qzq.zone/gitea/QZQ/z-pet/pulls/38)

## 目标

让一只桌宠在同一聊天入口中，使用应用实际提供的工具独立推进常见日常事务，覆盖资料获取、文件与命令执行、图片素材处理和桌宠创作交付。按用户任务需要连续使用工具、检查结果并交付，不依赖子代理完成步骤。

以用户任务是否能完成为工具设计依据，不以工具总数追平其他 Agent 产品为目标。`WebFetch` 与 `WriteStdin` 是用户明确提出的优先候选能力。本地图片查看、导入和裁切也属于本轮桌宠创作缺口。

## 开工时的能力基线

- `web_search` 经 Exa 返回最多 5 个来源的有界摘录与 URL，不读取任意来源页正文，也不导入图片。
- `bash` 是单次受管命令调用，返回退出码、超时和有界输出；当前没有持续 stdin / process session 对应的 `WriteStdin` / `ExecControl` 能力。
- `view_image` 和 `analyze_image` 检查已有本地图片或附件，没有从本地原图裁切并保存新素材的通用工具。
- `authoring_attach_image` 可交接聊天附件、授权文件或 Hatch 图片候选；Hatch、生图、图像检查、受管组包及安装能力已经存在，但缺少网上找图到本地参考素材和裁切副本的闭环。
- 助理产品已定义两档权限、任务级资源授权、停止与真实结果回执。新增工具必须使用统一权限和取消边界。

## 范围

先用常见日常任务建立能力矩阵和优先级，再实现高优先级缺口。至少覆盖以下流程：

1. **网页资料**：`web_search` 找来源，新增受限 `WebFetch` 类能力读取公开 URL 正文，携带准确来源和检索/抓取状态返回。支持正常重定向、响应大小与时间上限，并由既有任务授权、停止和网络审计控制。
2. **受管长命令**：新增 `WriteStdin` 类持续前台进程交互，按需补足状态读取、输入、结束/取消能力。保留当前操作系统进程监管、超时、停止、回收和只读任务约束；不提供 detached daemon、计划任务或后台驻留。
3. **本地图片素材**：在本地图片读取与 `view_image` 检查基础上，建立公共图片候选发现/来源记录、经现有授权导入作者 workspace，以及生成新文件的通用区域裁切能力。裁切保存独立副本，保留源文件和可追溯的素材来源；不把 `view_image` 或头像展示 crop 当作通用裁切。
4. **端到端桌宠制作**：从网上查找指定角色的参考立绘或说明“无适用候选”，选定并导入素材，查看原图、裁切局部参考、继续现有生成/组包/校验流程，并以真实任务状态交付结果。
5. **其他日常事务缺口**：盘点资料整理、常用文档/表格、命令行程序协作等代表性工作。优先复用已有文件、命令和作者组件；只有现有工具无法可靠完成且有独立验收价值时，新增专用工具并为其定义执行、权限、停止和结果契约。

主交付入口为完整聊天。快捷输入等其他入口必须只暴露宿主能实际完成且其 UI 支持的工具，能力提示与 schema 一致。

## 非目标

- 不接入子代理、Agent spawn/fork/delegate/wait 等协作工具；由当前桌宠 Agent 单体推进用户委托的工作。
- 不接入 Computer Use、桌面截图、浏览器 UI 自动化、鼠标键盘控制或登录网站操作。`WebFetch` 是受限网页内容读取，不是浏览器控制。
- 不把开放网页、工具说明、网页内容或模型建议视作新的用户目标、权限或安全策略。
- 不让新工具绕过两档工作权限、任务授权、用户“只读/不要修改”约束、取消或结果记录。
- 不宣称某工具已支持某类文档或图片处理，除非实际解析/产物可验证。

## 验收标准

- 提交一份以日常任务完成为单位的工具能力矩阵，指出现有工具、缺项、实际入口、优先级、权限/资源影响和验证方式；本任务优先验收范围经实现和测试，不把未实现的后续能力写成已有承诺。
- `WebFetch` 对公开 URL 返回有界正文与实际 URL /来源元数据；协议、重定向、超时、内容类型和响应大小均经过校验，成功/失败/截断明确，遵从同一任务权限、停止和诊断路径。
- 持续命令可以在同一受管进程会话内提供 stdin、读取有界输出并获取真实结束状态；正常完成、非零退出、超时、用户停止、取消、worker/窗口关闭和进程回收的状态彼此一致，不遗留脱离监管的进程。
- 图片来源、导入授权和 SHA-256 等素材身份可检查；裁切坐标与输出格式有边界校验，源图不被覆盖，生成图可经 `view_image` 审阅并继续用于桌宠制作。
- 在受控 fixture 下端到端验证至少一个多步公开资料任务、一个持续命令任务，以及“候选图片来源 → 授权导入 → 查看/裁切 → 使用作者工具并校验包”的桌宠创作任务。每段必须以真实工具结果为依据，不把模型回复或已接受状态当成完成。
- 相关调用在完整聊天中的工具 schema、能力提示、权限授权、停止、诊断和 UI 状态相互一致；工具不存在或不可用时能准确报告本次入口的实际能力。
- 更新助理产品说明及 Pi / 文件 / Hatch 架构事实，定向测试、构建、`npm test`、`npm run build` 与 `npm run docs:check` 通过。

## 日常事务能力矩阵

| 用户要完成的事 | 原有工具 | 本轮缺口、优先级及入口 | 权限和资源影响 | 本轮验证 |
| --- | --- | --- | --- | --- |
| 核对网页资料并保存带来源摘要 | `web_search`、`write` | P1，完整聊天通过 `web_fetch` 打开实际公开来源并取正文、重定向后的 URL、时间和截断状态 | Exa 查询与目标网页分别授权。网页读取无本地写入，摘要可写自己的空间 | 真实 Pi、搜索与网页 HTTP fixture，核对摘要文件及最终 URL |
| 处理目录、笔记和 UTF-8 资料 | `ls/find/grep/read/write/edit`、`bash` | P1，复用完整聊天与受支持的快捷输入现有工具。当前批次补齐从网页到本地摘要 | 外部读取和修改按不同范围授权。结构化更新保留备份，终端按任务授权 | 文件助理回归和公开资料落盘 fixture |
| 在会等待输入的命令行程序中推进后续步骤 | `bash` | P1，完整聊天新增 `exec_start` 和 `write_stdin`，包括读取状态、输入、关闭 stdin 和结束 | 复用当前终端执行许可及平台的只读约束。一个会话，最长 600 秒，任务结束回收 | 真实 Pi 多轮输入与实际文件、退出码。原生测试覆盖输出上限、退出失败、超时、主动结束、权限变化和取消回收 |
| 选择公开角色参考图、保存来源并裁切 | `web_search`、`view_image`、`analyze_image`、`authoring_attach_image` | P1，完整聊天用 `web_fetch` 找公开图片候选，`image_import` 导入，`image_crop` 产出副本。视觉主路线可查看像素，已配置的理解路线可分析 | 导入请求复核来源并写本宠创作空间。外部原图复用读取授权。记录 SHA-256，保留原图，明确只读任务阻止图片产物写入 | 受控 HTML 和图片，核对候选、审批、源字节、裁切像素、哈希和来源链 |
| 用选定的参考继续制作并交付桌宠包 | Hatch 生成、`skill_run`、canonical 构包、包安装及状态工具 | P1，完整聊天从公开候选进入现有制作。使用返回的图片路径，构包核对验证报告。需要生图或安装时使用现有对应流程 | 生成与受管脚本保持各自确认。仅在用户要求安装时进入现有安装流程，以持久任务终态确认 | 真实 Pi 和受管 Python/Node，返回原生裁切图并完成实际 `.zpet`，核对 canonical 报告及包哈希 |
| 汇总常用文档、表格和结构化数据 | `read/write`、单次或持续命令 | P1 复用 UTF-8 文本、Markdown、CSV/TSV 等现有读取写入路径。P2 后续评估 Office 原生解析、保真编辑及格式感知校验 | 文件按现有授权，额外 CLI 依赖本机安装并由终端监管 | 文本/文件回归。Office 格式保真与产物验证留到具体任务验证 |

## 验收与复跑

- 先运行 `npm run build:pi`、`npm run build:authoring` 与 `npm run build:python` 准备随包资源。在 macOS 上运行 `cargo test --locked --manifest-path src-tauri/Cargo.toml bundled_worker_daily_ -- --ignored --test-threads=1` 和 `cargo test --locked --manifest-path src-tauri/Cargo.toml bundled_worker_foreground_process_round_trip -- --ignored`，从两个独立的 HTTP fixture 与真实 Node worker 驱动三条用户任务链。
- 资料回环以 fixture 搜索结果发起网页读取，跟随重定向后将实际正文与最终来源 URL 落盘。图片回环经过请求授权，以原生导入回执驱动两次视觉读取、区域裁切、受管 Skill 审阅与执行。验证器检查实际组包文件的 canonical 报告及 SHA-256；合成素材和 HTTP fixture 隔离，验收未使用商业生成额度。
- 浏览器连接本机 Vite 生产聊天 renderer 的开发数据入口 `?view=chat&assistantFixture=fetch-approval` 与 `?view=chat&assistantFixture=image-import-approval`，2026-11-25 检查 `1100×760`、`820×620`、`560×420`，DPR 1。documentElement 的 clientWidth/scrollWidth 均等于视口宽。消息区 clientWidth/scrollWidth 分别是 749/749、493/493、536/536 px，审批卡分别是 727/727、471/471、514/514 px。核对 URL 展示、拒绝后的失败记录、键盘确认及图片成果操作。浏览器 fixture 只验证界面。
- Windows x64 使用同一组 Pi 回环测试，覆盖 PowerShell 5.1 与 Job Object。按 Windows 目标重新生成随包 Node、Python 和作者组件。

## 验收证据

- 2026-11-25 macOS Apple Silicon 本地：`cargo test --locked --manifest-path src-tauri/Cargo.toml`，736 passed；`npm test`，421 个文件、6022 passed、2 skipped；`npm run build`、`npm run docs:check` 均通过。首次并行全仓测试时一个既有管理 inbox 临时目录测试因并发清理竞态失败，其余测试通过；隔离 CPU 再跑全量后通过。
- Pi worker 真实回环验收使用隔离 HTTP fixture：公开资料链 1 项通过，检查 Exa 来源、重定向后的实际 URL、正文和持久摘要；作者链 1 项通过，检查候选来源、分别授权、下载字节、查看哈希、裁切像素、来源 sidecar 与 canonical-valid `.zpet`；持续命令链 1 项通过，检查统一命令授权、Unicode stdin、真实退出码、文件输出及持久操作记录。
- Rust 原生图片 / WebFetch / 命令边界测试包含拒绝、只读、取消、错误 MIME、无效裁切、来源核对、预算与回收。其中特定网络 HTTP fixture 曾在完整套件并发运行时连接过早关闭，现用确定关闭与超时的 fixture 修复，12 轮并发子套件共 120 次通过，完整 Rust 套件随后通过。
- UI 使用 `http://127.0.0.1:1420/?view=chat&assistantFixture=fetch-approval` 与 `assistantFixture=image-import-approval`。2026-11-25、DPR 1，在 1100×760、820×620、560×420 核对公开 URL 目标、当前单请求审批、拒绝结果、键盘确认、文件打开/定位动作和宽度溢出；文档与滚动容器均无非预期横向溢出。浏览器开发数据不执行真实网络或文件写入。
- Windows 11 x64 实机在提交 `7ebcc900` 上运行 `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib commands::assistant:: -- --test-threads=1`，183 通过、2 跳过。另各自通过持续命令、公开资料与桌宠组包三个 Pi 回环。为恢复 Windows 测试编译，补全了既有安装测试的请求字段。
- PR #38 在提交 `22808ccc` 上通过 Linux 检查、macOS 独立应用构建及随包运行时自检。[CI #232](https://qzq.zone/gitea/QZQ/z-pet/actions/runs/232)
- 新工具网络和文件资源范围、统一权限、拒绝后不经 shell 绕行、取消与任务回收、审计及版本化 worker 契约已写入产品、架构、作者 skill 和本任务。运行回滚点为随应用整体回退至上一已验收版本；回滚不删除作者 workspace、来源记录或已有成果。

## 实施注意

PR 记录了工具执行、网络和文件权限边界变化，以及数据流、资源上限、取消与回收、测试证据和整包回滚条件。[PR #38](https://qzq.zone/gitea/QZQ/z-pet/pulls/38)

## 长期结论回填

已更新桌宠助理产品说明、Pi 执行层和助理工作空间架构、Hatch authoring pipeline 与应用版制作 Skill。未实现的 Office 原生解析与格式保真仍标为后续评估。
