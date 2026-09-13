ID: ZP-2026-0020
Kind: research
Priority: P1
Title: Pi AI 与 Agent Core 桌宠接入实验
Owner: qzq
Created: 2026-09-13
Updated: 2026-09-13
Scope: ai, chat, tauri, development
Source: user-request（开发一版接入 pi-ai / pi-agent-core，观察实际效果）
Depends-On: ZP-2026-0018
Related: ZP-2026-0012, ZP-2026-0017, ZP-2026-0019

# Pi AI 与 Agent Core 桌宠接入实验

## 目标

验证第三方模型 SDK 和 Agent 生命周期能否嵌入桌宠现有聊天链路，以及相比原生 rust-genai 的维护与分发代价。不是新建聊天产品，也不把完整编码助手变成桌宠内核。

## 范围与启动

- 使用当前发布包 `@earendil-works/pi-ai`、`@earendil-works/pi-agent-core`，两者锁定 `0.85.1`；历史 `@mariozechner` 命名不作为本次 API 依据。
- `npm run dev:pet:pi` 启动完整桌宠，使用已有 OpenCode Go 连接及凭据，选择 `deepseek-flash` 或 `kimi-k3`。启动前先退出已有开发实例，1420 端口互斥保护不变。
- 关闭实验版，再运行 `npm run dev:pet` 回到默认后端；没有配置文件或聊天数据库迁移。
- Node >= 22.19.0，仅开发模式启用。发布构建不响应 `ZPET_AI_BACKEND=pi`，也不打包 Node 或 Pi 包。
- 其他连接继续走既有路线，不声称已经迁移或验收所有供应商。图片及工具请求在 Pi 路线明确拒绝，不静默切回别的后端。

## 边界

现有 UI / persona / 历史投影 -> Gateway -> Rust 凭据与请求 registry -> 独立 Node 请求进程 -> Pi Agent -> Pi AI -> OpenCode Go。

- `ops/pi/agent.mjs`：调用真正的 `Agent` 和 `streamSimple`，转换既有历史，输出文本与固定错误类别；不注册工具，不加载技能、用户 Pi 配置、OAuth 或外部会话存储。每请求一个 Agent，会话事实仍由 z-pet 保存。
- `ops/pi/worker.mjs`：版本 1 JSONL 输出；Rust 验证 ready / SDK 版本后才通过 stdin 发送一次请求并关闭输入。密钥不进入 argv、环境变量、UI、日志或临时文件。进程 stderr 丢弃，防止上游 SDK 打印原始响应。
- `src-tauri/src/commands/ai/pi_transport.rs`：固定仓库脚本与启动器提供的绝对 Node 路径；清空子进程环境，仅保留必要的 OS 路径和临时目录变量；验证 schema、版本、事件顺序和正常退出。
- 流式复用原生 Channel、窗口请求 registry、取消、120 秒总超时和既有终态；非流式调用收集同一 Pi 流。取消杀死并回收子进程，外层 future 被丢弃时由 kill-on-drop 清理。
- 请求 512 KiB / 128 消息，输出 8192 tokens；这些是本次操作预算，不是模型能力声明。原始 HTTP body 4 MiB、IPC 累计 4 MiB / 32768 帧、单帧 64 KiB。没有对旧 adapter 的预算问题作整体修复声明。
- 本地子进程是可信应用代码，不是 OS 安全沙箱；它在当前用户身份运行。限制工具、环境和凭据流向不能替代未来 Tool Broker / OS 权限治理。

## 验收

2026-09-13 用户进一步确认首次集成的目标：从真实桌宠聊天窗口输入指令，回复以及可选工具执行由底层 Pi 完成。首个里程碑定义为“桌宠聊天运行时与 Pi 执行器的端到端集成”，不等于正式发行、多供应商兼容或完整 Agent 产品已经完成。

### 一级：聊天闭环（必须）

- [ ] 启用 Pi 实验版，在真实 Tauri 聊天窗口发送一条带可核对要求的消息，例如“请用两句话介绍你自己，最后一行输出 PI-E2E-OK”。不是直接调用 SDK、测试脚本或浏览器 mock。
- [ ] 通过本次进程启动配置、Pi 请求进程和事件通道证据确认该请求确由 Pi 执行，不能仅凭模型自称使用 Pi；日志只记录 backend / request ID / lifecycle，不记录 key 或完整对话。
- [ ] 在同一聊天窗口看到流式回复和唯一终态；继续追问能消费该会话历史。
- [ ] 观察桌宠现有忙碌 / 思考与结束反馈能随这轮事件正常恢复，不由 Pi 直接控制素材或窗口。
- [ ] 在窗口点击停止后终止底层请求，没有迟到回复继续写入；失败时展示既有错误状态，不卡在思考中。

这一级全部通过即可宣布首次聊天执行器集成完成。当前只通过下列代码 / SDK / native 自动验证，尚未将本组桌面验收标记为完成。

### 二级：受限文件工具闭环（可选增强）

候选操作是在桌面下专门的 `z-pet-pi-test` 测试目录中新建文本文件并写入本轮指定内容。必须先将范围固定为测试目录，不开放任意路径、终端、删除文件或覆盖用户既有文件；不能把本段目标描述当作全桌面访问授权。

- [ ] Pi 接收用户的自然语言指令，模型产生真实 tool call，由 Pi Agent 调度一个注册的受限文件工具，再基于工具结果返回回复；不由前端扫描文本或关键词来写文件。
- [ ] 工具实现校验目录边界、文件名、符号链接、内容大小、调用次数和取消信号；不向工具传递 provider 密钥。
- [ ] 能观察到工具开始、结束 / 失败及对应本轮身份，并从实际文件系统读回指定内容。仅回复“已创建文件”不构成成功证据。
- [ ] 越界路径、覆盖既有文件和被取消的调用被拒绝，失败结果正常回到 Pi 和聊天窗口。

这一级通过才额外宣布工具执行集成完成。文件工具不直接调用 Pet Runtime；桌宠仍只消费归一化的状态与受控表现事件。实现该增强前应补齐工具事件 / 权限契约和回归，当前代码仍明确禁用工具。

### 已有工程验证

- [x] 窄路由、开发启动命令和实际 Pi 请求接线。
- [x] 真实 Pi SDK 的历史、header、流式、错误、取消与禁用工具自动测试。
- [x] 原生 IPC 的畸形帧、截断、退出失败、取消和资源回收测试。
- [x] 通过已有本机凭据完成两个 Go 模型的真实调用。
- [x] 仓库回归、依赖审计与构建验证。
- [ ] 用户在桌宠内试用后决定保留、扩大验证或撤回。

## 决策标准

这版先比较接入稳定性、首段等待、子进程启动成本和维护量，不把同模型回复的随机差异当成 Pi 的效果提升。若继续采用，应先明确 Node 随包分发、升级、安全检查与常驻/按请求进程策略，再决定旧 AI SDK / 原生 transport 哪些退场；不可长期默认维护三套同能力栈。

## 验证记录

2026-09-13，macOS / Node 25.8.0：

- `npm test -- --reporter=dot`：199 文件 / 1,965 测试通过。新增 15 项 Pi SDK 测试及 3 项启动器测试，覆盖 persona / 历史、header、重复增量、Unicode 分帧、首段早于完成、取消、HTTP 错误、畸形 / 空 / 截断响应、原始 body 预算和禁止意外工具循环。
- `cargo test --manifest-path src-tauri/Cargo.toml`：174 通过，两个真实订阅用例默认忽略；新增 6 项 Rust 测试覆盖 route / request、严格 JSONL、退出状态、子进程取消与回收，以及原有 Channel 的文本 / 终态接线。
- 单独执行 `live_pi_opencode_go_chat`：两个模型各两次流式请求均成功，另一次通过 `ai_complete_text_chat` 的真实非流式路由成功；统一短提示 `Reply with exactly OK.`。凭据从既有 store 读取，输出只有低敏耗时 / RSS，不输出 key、prompt 历史或原始响应。
- 两次采样中，`deepseek-flash` 首段约 2.28 / 3.24 秒；`kimi-k3` 约 2.23 / 2.77 秒。Node 进程从启动至 ready 约 184～414 毫秒；第二轮 ready 时 RSS 为 79,296 / 79,472 KiB（约 77.4 / 77.6 MiB）。这是功能验证与冷启动成本样本，不是速度基准，也不是稳态 / 峰值内存测量。
- `npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过；启动器 dry-run 正确设置 Pi 与绝对 Node 路径。
- 锁文件新增 116 个开发依赖条目，没有改变既有条目的版本；包自身会安装多个供应商 SDK，代码只导入 Chat Completions 实现。生产依赖审计 0 漏洞；完整审计仍有既有 Vite / Vitest 链中的 nanoid、postcss、mocker / vitest 共 4 个条目（2 high / 2 moderate），本次没有升级无关测试工具链。
- 当前 1420 端口已有用户开发实例，本轮未停止或替换它。完整桌宠界面手动试用、窗口关闭 / 切换套组、Windows 和生产打包尚未验收；因此任务进入 verifying，不宣称完成正式采用。

真实验证入口：提供非敏感 `ZPET_PI_LIVE_CREDENTIAL_REF`、`ZPET_PI_NODE`（Node 可执行文件绝对路径）与 `ZPET_AI_BACKEND=pi`，运行 `cargo test --manifest-path src-tauri/Cargo.toml --lib live_pi_opencode_go_chat -- --ignored --nocapture`。会消耗 3 次短请求的订阅额度，不需要将密钥放进环境变量或命令行。

初步判断：Pi 可以承担桌宠聊天执行，产品数据仍由 z-pet 管理；是否降低总维护量尚未证明。本次没有开放工具，因此也未验收 Pi 多步工具执行的实际收益。先做桌面试用，再决定下一轮是否验证受控工具或评估发行包；不立即扩大供应商矩阵。

版本依据为 npm 发布元数据与安装包 README / 类型 / 实现，官方项目入口：[Pi Agent Core](https://github.com/earendil-works/pi/tree/main/packages/agent)、[Pi AI](https://github.com/earendil-works/pi/tree/main/packages/ai)。
