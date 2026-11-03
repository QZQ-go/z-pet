# Pi 收敛退役后 macOS 侧补验收

日期：2026-10-21（Asia/Shanghai，本机时钟）。关联 [ZP-2026-0129](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md) / [ZP-2026-0036](../../tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md)。

本报告承接任务卡中「macOS 的同一 e2e 自退役后未重跑」这一明确缺口。任务文档把同一批退役工作记作 2026-10-22，与本机时钟存在已登记的日期漂移；本报告一律使用本机时钟日期，不据此改写既有记录。

## 范围与方法

退役内容指 `ZPET_AI_BACKEND` / pi-runtime.json `backend` 回滚开关删除、`genai_transport` 与四种手写 native adapter、WebView AI SDK 执行器及其依赖删除、全部受支持路线默认路由到 Pi。本轮在 macOS Apple Silicon 上补齐四类证据：

| 项 | 入口 | 性质 |
| --- | --- | --- |
| 工程门禁 | `npm test` / `npm run build` / `cargo test` / `npm run docs:check` | 本机全量 |
| WebView 三进程全链路 | `npm run ops:pi-responses-webview-e2e` | debug 构建 + loopback fixture，无真实 Key |
| 随包 app 安装运行时自检 | `ops/pi/check-installed-runtime.mjs --app …` | checkout 外 app 副本，无系统 Node |
| 已构建 app 包内真实 provider 验收 | `ops/run-pi-live-webview-e2e.mjs --exe …` | release CI 身份包 + 真实 OpenCode Go 订阅端点 |

- 环境：macOS 27.0.1（报告内 `darwin/27.0.0`）/ Apple Silicon；私有 Node 24.21.0（`src-tauri/binaries/zpet-node-aarch64-apple-darwin`）；Pi AI / Agent Core 1.3.0；基线提交 `991a72ff` 加本轮未提交增量（两项 ops 修复，见下）。
- 真实请求使用用户授权的 OpenCode Go 订阅 key（运行时从私人凭据笔记读取，只写入隔离 HOME 的凭据文件与进程 stdin；key 不进入 argv、环境、仓库、报告，运行结束后立即删除本机临时副本）。
- 真实请求出站预算是上限，不等于实耗；未启用 Console PAYG 额外用量。

## 1. 工程门禁（macOS）

- `npm test`：**362 文件 / 4,828 项通过**（首轮 4,826 项中有 1 项失败，原因见下）。
- `cargo test`：**487 通过 / 7 忽略 / 0 失败**。
- `npm run build`（含 `build:pi` + `tsc` + Vite）：通过，保留既有大 chunk 提示。
- `npm run docs:check`、`git diff --check`：通过。

首轮失败是 macOS 上的真实缺陷，不是环境噪声：`ops/run-pi-live-webview-e2e.test.mjs` 的隔离目录用例把 Windows 的 `AppData/Local|Roaming` 路径写死，而 runner 的 `resolveAppData` 在 macOS 使用单一 `Library/Application Support`。该用例此前只在 Windows 上运行过。已改为按平台断言（Windows 保留 Local/Roaming 与第二候选，macOS 断言单一 Application Support 根）。

## 2. WebView 三进程全链路（退役后重跑）

- 入口 `npm run ops:pi-responses-webview-e2e`；隔离标识 `com.qzq.zpet.pi-responses-1792591763132`；报告 `local/e2e/pi-responses-webview/1792591763132/report.json`（不入库）。
- `outcome=pass`：runner 19/19，保存 8/8、运行 33/33、冷启动 8/8，三个原生进程均干净退出。
- 五次请求全部 `POST /v1/responses`、精确模型与合成授权头，无重试与跨后端回放：

| 场景 | 输出上限 / tools | HTTP / 终态 |
| --- | --- | --- |
| probe | 16 / 0 | 200，completed |
| chat | 8192 / 31 | 200，completed |
| 自动标题 | 8192 / 0 | 200，completed |
| cancel | 8192 / 31 | 200 后主动断流，client-aborted |
| failure | 8192 / 31 | 503，http-error |

- **退役引入的自动标题回归在 macOS 已验证修复**：标题请求真实出站并 `completed`，会话 `titleSource=ai-generated`，冷启动后标题与模型原样显示；`title:automatic-title-persisted` / `title:automatic-title-visible` 均通过。这正是任务卡登记「macOS 同一 e2e 自退役后未重跑」的缺口。
- 诊断侧 5 个请求 `diagnostics:pi-only`、`diagnostics:five-outbound-requests`、逐场景唯一终态全部通过，`structuralComplete=true`；正文覆盖仍如实标为不完整（3 条受限省略警告）。
- 三档窗口 `1100×760`、`820×620`、`560×420`（DPR 2）viewport 与请求一致、横向溢出 0；宠物反馈出现 `feedback-thinking → expression-happy → idle`。
- 隔离数据与报告 24 文件 / 842,678 字节全量扫描，合成 token 命中 0、无不可读文件；生产 `tauri.conf.json` 哈希不变。
- 工件：`worker.mjs bc2ee02b…`、`probe-worker.mjs d4030a18…`、`auth-status-worker.mjs 2d9fa114…`、`runtime-manifest.json 43b2f44b…`；隔离 debug 二进制 `5181d895…`。

## 3. 随包 app 安装运行时自检

- 构建：`tauri build --debug --bundles app` 产出 `src-tauri/target/debug/bundle/macos/z-pet.app`（debug 身份 `com.qzq.zpet`）。Tauri 在产出 app 后的 updater 签名步骤因本机缺少私钥报错，与 Windows 侧同一边界，不影响 app 工件本身。
- `node ops/pi/check-installed-runtime.mjs --app <app> --unsupported-node /usr/local/bin/node`：**15 项全部通过**，报告 `platform=darwin`、`nodeVersion=24.21.0`、`packages=36`。覆盖 checkout 外启动、无系统 Node / 无用户配置、PATH 与 NODE_OPTIONS 污染、损坏或架构错误的私有 Node、旧 SDK 版本、缺包时无 checkout 回退。

## 4. 已构建 app 包内的真实 provider 验收

验收包按 CI 身份构建（`--emit-config` 生成的 `productName=z-pet-ci` / `identifier=com.qzq.zpet.ci` + 验收授权覆盖，生产配置与正式身份未改写），release `.app` 内含 `zpet-node` 24.21.0 与 `pi/` 资源；入口 `ops/run-pi-live-webview-e2e.mjs --exe <app>/Contents/MacOS/z-pet-ci --model qwen3.8-flash`。

- `outcome=pass`：runner 23/23；`pi-live-save` / `pi-live-run` / `pi-live-reopen` 各 7/7。
- 三次真实请求全部唯一 `completed`、`backend` 仅 `pi`、`providerId=openai-compatible`、模型 `qwen3.8-flash`，release 构建正文采集保持关闭：

| 请求 | requestId | 终态 | 说明 |
| --- | --- | --- | --- |
| 连接 probe（16-token） | `connection-test-6605-1` | completed | 连接摘要 `result=success`、`servicePresetId=opencode-go`、`endpointKind=chat-completions`、`apiFormat=openai-chat-completions` |
| 聊天 | `chat-4aea1acf…` | completed | 回复落库并在生产聊天窗口可见，唯一聊天开始、无自动重试 |
| 自动标题 | `chat-9ce3dae5…`（`messageId=title-task`） | completed | 标题 8 字、`titleSource=ai-generated` |

- 隔离与脱敏：隔离 HOME 与应用数据各 6 文件 / 231,403 字节、报告 9 文件 / 9,729 字节全量扫描，真实 key 命中 0、无不可读文件；key 只出现在隔离凭据文件（已排除扫描）。
- **生产用户数据未被写入**：运行前后对真实 `~/Library/Application Support/com.qzq.zpet` 快照完全一致（178 文件 / 72,704,627 字节 / 同一最新 mtime），`com.qzq.zpet.dev` 前后均不存在。该断言已固化进 runner（见下），不再依赖人工核对。
- 模型选择沿用既有登记的限制：Go 路线的 16-token probe 对推理型模型（含默认 `kimi-k3`）必然无文本，因此验收模型显式使用 `qwen3.8-flash`。

### 4b. 退役放开的 A/G 单模型图片覆盖路由

退役在 Rust 侧放开了 openai-compatible 连接的单模型 A/G 协议覆盖与全部受支持格式图片路由，因此本轮额外取该路线的真实回执（同一条 Go 连接、模型级协议覆盖，走网关原生协议端点）：

| 路线 | 端点 | 模型 / 出站预算 | 终态 | 回复与断言 |
| --- | --- | --- | --- | --- |
| anthropic-messages | `/inference/go/anthropic/v1` | `claude-haiku-5-5` / 128 | `completed`，HTTP 200，4.4 s | 12 字符回复同时含左橄榄与右紫；`imageParts=1`、零工具、exit 0、无泄漏 |
| gemini-generate-content | `/inference/go/google/v1beta` | `gemini-4-argon-contributor` / 128 | `completed`，HTTP 200，49.0 s | 同上；`rawStopReason=STOP` |

- 测试图为合成 128×128 PNG（左半橄榄 `rgb(128,128,0)`、右半紫 `rgb(128,0,128)`），空间与不常见颜色组合无法在未看到图片时答对，因此证明图片未被静默降级。
- gemini 首次尝试在 harness 60 s 上限内被终止（既有登记的 Cloudflare IPv6 抖动），放宽图片用例超时后复测 49 s 成功；anthropic 一次成功。
- 出站尝试计数（含过程失败）：anthropic 1×400（首版请求形态错误，见下）+ 1×200；gemini 1×400 + 1×超时终止 + 1×200。
- 过程发现：harness 首版只发 `parts` 未带 user 消息的 `content`，被 v6 契约拒绝（请求不出站）；补齐 `content` 后出站。这是验收脚本缺陷，不是产品缺陷。

### 4c. 受控工具真实回执

退役同样改动了工具请求的传输路径，因此补取一次真实工具往返：`deepseek-v4.1-flash`、每轮 1,024 token 预算、声明 12 个工具，模型恰好调用一次 `read` 读取临时合成文件，工具结果回传后给出正确内容（45 字符）。

- 两轮请求均 HTTP 200，`stopReason` 依次为 `toolUse` / `stop`，唯一 `completed` 终态、exit 0、零泄漏；随机内容不出现在 prompt 中，模型必须经工具结果才能答对。

## 本轮发现与修复（ops 工具，2 文件 + 3 项单测）

| # | 问题 | 处置 |
| --- | --- | --- |
| 1 | 隔离目录用例把 Windows AppData 路径写死，macOS 必然失败 | `ops/run-pi-live-webview-e2e.test.mjs` 按平台断言 |
| 2 | 随包 Pi 资源路径在 macOS 指向 `Contents/MacOS/pi`（不存在），报告缺工件哈希 | 新增 `resolvePiArtifactDirectory`：macOS 用 `Contents/Resources/pi`，Windows 仍取可执行文件旁 |
| 3 | macOS 缺少「真实用户数据未被写入」的可验证断言（Windows 有 `existsSync` 检查，macOS 候选只有隔离根） | 新增运行前后目录状态快照检查 `storage:production-identity-unmodified`（darwin） |

## 未覆盖与保留边界

- **官方 Anthropic 账号端点**：用户 2026-10-21 明确决定不测（需 console 充值），作为豁免项不阻塞 ZP-2026-0129 收尾；官方 Google 端点沿用 2026-10-20 报告。
- openai 家族图片路线在退役后的新真实回执未在本轮重取；该路线真实回执仍以 [2026-10-20 报告](./pi-openai-ag-image-live-acceptance-2026-10-20.md) 为准，本轮只补了退役中放开的 A/G 覆盖路线。
- loopback e2e 是 debug 构建产物，不等于安装版；安装版（CI 身份 release `.app`）内的真实聊天由第 4 节承担，两者不互相替代。
- 未做：DComp、Linux / Windows ARM64、更新签名 / 公证 / Authenticode、目录热更与 OAuth。
- 本机 `local/e2e/`、`local/*-app-acceptance.json` 与私有 Node 副本保留到任务合入或最长 30 天；报告不承诺原始临时文件永久存在。
