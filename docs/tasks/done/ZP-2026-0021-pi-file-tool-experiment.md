ID: ZP-2026-0021
Kind: research
Priority: P1
Title: Pi 受限文件工具桌面验收
Owner: qzq
Created: 2026-09-13
Updated: 2026-09-14
Scope: ai, chat, tauri, local-files
Source: user-request（直接验证下一阶段受限文件工具）
Parent: ZP-2026-0020

# Pi 受限文件工具桌面验收

## 目标与授权

在真实桌宠聊天窗口输入指令，由 Pi Agent 产生和执行真实 tool call、消费结果，再生成回复；从文件系统读回实际内容。用户确认的范围是桌面专用 `z-pet-pi-test` 目录内创建并写入新文本文件，不是全桌面、任意终端或覆盖已有文件的授权。

本实验只在 macOS debug 构建、Pi 后端、显式 `--pi-file-tools` 开关和 `pet-chat` 窗口同时匹配时启用。普通聊天、非流式标题任务、其他窗口及发布构建不获得工具能力。启动命令为 `npm run dev:pet:pi -- --open-chat --pi-file-tools`，需要先退出原有开发实例。

## 最小契约

- Pi 注册唯一 `create_text_file(filename, content)` 工具，负责工具调度与模型后续轮次；不由前端扫描文本创建文件。Pi 持有的工具函数只能经受限 IPC 请求 Rust broker。
- Rust 从宿主路径 API 获取 Desktop，只允许其下固定子目录；模型和 WebView 不能指定工具根目录。`FileToolBroker` 不接收 provider 凭据。
- 单层 ASCII `.txt` 名称，最长 80 字节；内容最多 16 KiB；每用户轮次最多 3 次工具尝试。目录 `0700`、文件 `0600`，只新建，不读取任意现存文件、不覆盖、不删除、不执行命令。
- 逐级 `openat` / `O_NOFOLLOW` 验证祖先及根目录；目录 FD 锚定、`O_EXCL` 创建、写入前检查取消与目录身份。完成的写入不会因之后停止模型回复而撤销；失败清理仅 best-effort 移除仍匹配本次 inode 的新文件。
- JSONL 协议升级为 2：单行初始请求、生成的 `tool-1` 到 `tool-3` 调用 ID、匹配 ID 的固定工具结果；验证版本、严格事件 shape、预算、事件顺序及正常退出。非流式和未授权请求拒绝工具事件。
- 结果只包含成功 / 固定错误码 / 字节数，不输出内容、文件名、绝对路径、原始错误或凭据。模型已知道自己提交的参数，可根据结果自然回复用户。
- 工具开始 / 完成 / 失败写入现有低敏 native diagnostics：backend、requestId、toolCallId、固定工具名、state、code、bytes 和固定 scope。诊断不保存参数和文件内容，不占用 `chat_action_events`，不冒充 PetActionIntent。本轮不新增工具 UI 卡片；聊天仍展示 Pi 的自然语言结果。

## 验收清单

- [x] 真实 Pi SDK 自动测试覆盖 tool-call / tool-result / 后续回复、错误回传、调用预算和取消。
- [x] Rust 测试覆盖路径、符号链接、覆盖、字节预算、取消、协议与结果脱敏。
- [x] 真实桌宠窗口指令创建文件；确认 Pi 进程、工具 lifecycle 与文件内容三类证据相符。
- [x] 覆盖 / 越界请求被拒绝，失败结果回到模型和聊天窗口。
- [x] 窗口停止请求后没有新文件写入；保留已完成写入的准确语义。
- [x] 仓库测试、构建、文档和子模块检查通过。

## 风险与回滚

事实源是锁定 Pi 0.85.1 的源码 / 测试、宿主 broker 和实际文件读回；本轮范围由用户确认。它是应用级 allowlist，不是 OS 沙箱，不能声称抵御当前用户恶意并发操作的一切文件系统竞态，也不能视为正式工具权限产品。Node 进程仍是可信应用代码。

涉及本机写权限，后续 Pull Request 必须注明上述边界、测试证据和风险，并等待维护者人工确认；不修改 Tauri capabilities、正式发布设置或凭据存储。回滚只需关闭实验实例、去掉 `--pi-file-tools` 或运行普通 `npm run dev:pet`；保留已生成文件，不自动删除用户数据。

## 验证记录

2026-09-13，macOS / Node 25.8.0 / WebView / OpenCode Go `deepseek-flash`：

- 保留用户的 1420 开发服务，直接启动已构建 debug 二进制作本机验证，明确设置 Pi、文件实验和打开聊天开关。测试 app PID 88793；通过精确 PID 的 Accessibility 输入 / 点击真实 Tauri `z-pet Chat` 窗口，不使用 browser mock 或 SDK 直调代替桌面输入。
- 创建请求 `chat:session-4:message-16` 对应 Pi worker 88862。native diagnostics 在 23:15:06（本地时间）记录 `tool-1` started -> completed、code `created`、bytes 15。桌宠回复创建成功，文件系统读回 `pi-e2e-20260913-2316.txt` 恰好为 `PI-TOOL-E2E-731`，无换行、15 字节、权限 0600。
- 覆盖请求 `message-18` / worker 89128：started -> failed、`already-exists`；Pi 最终回复同一拒绝码，未改名重试。实际回读仍为原始内容。
- 越界请求 `message-20` / worker 89789：工具参数原样带 `../pi-escape-20260913.txt`，started -> failed、`invalid-arguments`；Pi 将错误解释回聊天窗口。Desktop 外层目标文件不存在，测试目录仍只有最初的证明文件。
- 取消请求 worker 89897：在等待首段时点击原生停止按钮，发送后约 2.24 秒进程已退出、界面恢复；继续观察超过 3 秒，`pi-cancelled-20260913-2320.txt` 不存在。没有产生工具开始记录，证明这次取消发生在工具执行前，而非撤销已经完成的写入。
- 随后的普通对话 worker 90160 正常回复，没有重新执行已取消的文件任务。诊断仍只有上述 3 次调用的 6 条 lifecycle 记录，目录内仍仅有 1 个文件。能力提示明确最后一条用户消息才是当前请求；这不是持久化取消轮次的完整上下文策略，也不是逐次批准保证。
- 原生截图：窗口 1040 x 641 logical px、DPR 2，聊天、桌宠素材、工具成功 / 拒绝后的自然语言回复和停止后输入框正常显示，无新增前端布局。截图仅保留本机，不提交 Git。
- `npm test -- --reporter=dot`：200 文件 / 1,988 测试通过；`cargo test --manifest-path src-tauri/Cargo.toml --lib`：188 通过，2 个真实订阅用例仍默认 ignored。本轮真实订阅证据来自上述桌面请求。
- `cargo build`、`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过；未新增依赖、Tauri capability 或数据库迁移。
- 临时验收 app 已退出，无遗留 Pi worker；用户原开发实例保留。证明文件保留在测试目录供查看，没有删除或覆盖用户原有文件。

首次受限工具闭环验收通过。任务保留 verifying，等待维护者审阅本机写权限实验的实现；不据此扩大工具范围或宣布正式分发。

### 2026-09-14 提交前复测限制

- 本轮只补充采用方向与后续任务文档，没有修改上一轮已通过验收的实现或测试断言。
- 重新执行了 `npm test -- --reporter=dot`、`cargo test --manifest-path src-tauri/Cargo.toml --lib`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 和 `git diff --check`。
- 文档、子模块和差异格式检查通过。主机 load average 在本轮观测中由约 184 上升至 223；前端全量测试出现失败，Rust 的 6 项既有 genai transport 测试也显示失败，其他测试及构建长时间未结束，未获得完整失败报告。不能仅凭高负载断言全部失败都由环境造成。
- 停止本次高并发前端测试后，以 `--maxWorkers=1 --no-file-parallelism` 重跑仍未及时完成；随后结束本次测试与构建，不停止用户桌宠或其他应用，不放宽断言、不修改超时设置。
- 本次按用户要求保存阶段性提交，不作为全绿复测或发布验收。上一节的 1,988 / 188 通过数属于 2026-09-13 的完整运行；合并前应在负载恢复后重新完成全量测试与构建，并审阅写权限实现。

### 2026-09-14 上午复测通过，复测限制解除

- 环境前提：主工作区切入本分支后需先 `npm install` 补齐 v3 新增的 Pi 开发依赖；系统默认 Node 为 22.15.0，低于 Pi 门槛 22.19.0。本轮前端测试与构建使用临时解压的 Node 25.8.0 运行，未改动系统 Node。
- 在系统 Node 22.15.0 且未安装依赖的状态下，先复现 3 项 `launch-dev-pet` 测试失败与 `ops/pi/agent.test.mjs`、`ops/pi/worker-input.test.mjs` 两个 suite 因缺依赖加载失败；更换 Node 25.8.0 并安装依赖后全部通过。上轮前端失败不能仅以高负载解释，Node 版本不足与依赖缺失两个因素各自足以造成失败。
- `npm test -- --reporter=dot`：200 文件 / 1,988 测试通过，与 2026-09-13 完整运行一致。
- `cargo test --manifest-path src-tauri/Cargo.toml --lib`：188 通过 / 0 失败 / 2 ignored；`genai` 专项过滤 10 项全部通过，覆盖上轮显示失败的 6 项 genai transport 测试。
- `npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。
- 复测期间机器 load 约在 10-50 区间，来自用户日常应用，未干预任何外部进程。
- 上一节的复测限制宣告解除；本任务仍保留 verifying，唯一剩余门槛是维护者对写权限实现的人工审阅。

## 2026-09-14 审阅归档

维护者 qzq 确认接受本文风险声明（应用级 allowlist，不是 OS 沙箱；Node 进程为可信应用代码），授权通过人工审阅；实现核对由 Agent 执行，逐项与"最小契约"一致：

- 写权限契约：根目录固定 `z-pet-pi-test`（宿主 path API 提供，模型 / WebView 不能指定）、单层 ASCII `.txt` 文件名 <= 80 字节、内容 16 KiB、每用户轮次 3 次尝试（无效参数计入）、仅 `O_CREAT | O_EXCL` 新建、目录 `0700` / 文件 `0600`，且启动时校验根目录属主与 `0o077 == 0`。
- 路径安全：从 `/` 逐级 `openat` + `O_NOFOLLOW`（祖先 symlink 全拒）、每次写入前 `dev`/`ino` 身份复核、`fstatat(AT_SYMLINK_NOFOLLOW)` 确认 pending 文件未被替换、失败清理仅移除仍匹配本次 inode 的未提交文件；完成写入后 commit，不因后续取消回滚。
- 启用门控：`debug_assertions` + macOS + `owner == "pet-chat"` + `ZPET_AI_BACKEND=pi` + `ZPET_PI_FILE_TOOLS=1` 五重条件，desktop 路径仅由 native `window.path().desktop_dir()` 提供；未发现旁路。
- 凭据隔离：`FileToolBroker` 结构与调用链不接触 provider 密钥；密钥仅经 stdin 请求进入 worker，子进程 `env_clear`。
- 协议与脱敏：JSONL v2 严格 shape、tool call ID 顺序匹配（`tool-1`~`tool-3`）且 transport 侧另有 3 次上限、tool-result <= 1 KiB 且白名单校验；发给模型的结果经 `tool_result()` 脱敏为固定 `code` + `bytes`，filename 不离开 native 层（native 测试断言锁定）。worker 侧还拒绝执行 Pi 流式修补出的 salvaged tool call，超出本文声明范围的额外防御。
- 一处措辞级偏差已核实无影响：broker 内部成功对象含 filename，native 边界剥离后模型不可见，对外契约"结果仅 ok / code / bytes"成立。

收尾：任务归档 done；扩大工具范围、正式工具权限 UX 与分发仍需按 [ZP-2026-0022](../verifying/ZP-2026-0022-pi-integration-readiness.md) 单独评审。
