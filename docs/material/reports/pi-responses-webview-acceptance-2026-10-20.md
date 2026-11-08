# Pi / Responses WebView 全链路验收

日期：2026-10-20（Asia/Shanghai）。关联 [ZP-2026-0129](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md) / [ZP-2026-0036](../../tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md)。

## 范围与方法

本报告承接同日[诊断 / probe / Responses 切片报告](./pi-responses-slice-acceptance-2026-10-20.md)中未完成的专用 WebView 门禁。验收使用 macOS Apple Silicon 原生 Tauri WebView、Rust 宿主、随包私有 Node 24.21.0 和 Pi AI / Agent Core 1.3.0；只有远端模型服务由确定性本机 HTTP fixture 代替。没有把 renderer mock 或单独 worker smoke 当作全链路证据。

- 入口为 `npm run ops:pi-responses-webview-e2e`，建议使用项目准备的 Node 24.21.0；runner 先执行独立 identifier 的 `tauri build --debug --no-bundle`，内含 Pi bundle、TypeScript、Vite 和 Rust 构建。
- 设置页真实控件依次新增 custom compatible 服务、填写 loopback endpoint 与合成 Key、选择 Responses、手工添加模型并“仅保存”。下一进程从磁盘恢复连接后点击模型行测试，设置新会话默认模型与自动命名模型，再点击“开始聊天”。
- 聊天 observer 操作已挂载的生产 composer、发送、停止和新建会话控件，观察原生 SQLite、真实 Runtime / DOM 与私有诊断，不直接写入预期回复或标题。
- 三个阶段 `pi-responses-save`、`pi-responses-run`、`pi-responses-reopen` 是同一隔离 HOME / identifier 下的三次独立原生进程；最后在生产 `pet-chat` 权限窗口读取并呈现历史，不扩张主窗口的聊天数据库权限。
- 使用 `ZPET_AI_BACKEND=pi`，仅允许带端口的 `http://127.0.0.1` 与专用 profile；合成模型为 `pi-responses-model`。保存和冷启动禁止新增 provider 请求；运行阶段严格只有 probe、chat、title、cancel、failure 各一次。
- capability 临时 overlay 只服务验收；生产 Tauri 配置和命令权限清单不变。隔离数据根目录在 runner 结束时清理，不读取用户连接或实际 Key。

## 最终结果

**通过。** 最终运行始于 2026-10-20 18:21:12（Asia/Shanghai），隔离标识 `com.qzq.zpet.pi-responses-1792491672629`。源码基线为 `f3e4a97e0a10665b209dba2f17241210acf8c4ee` 加本轮未提交增量；平台 `darwin/arm64`，内核 `27.0.0`。最终 JSON 为 `local/e2e/pi-responses-webview/1792491672629/report.json`，`outcome=pass`。

| 独立进程 | UI / 持久化断言 | 结果 | provider 请求 |
| --- | --- | --- | --- |
| 保存 | 8 项：空 profile、精确 preset / Responses / URL / 模型、凭据状态、单模型呈现 | 全通过 | 0 |
| 运行 | 46 项：恢复连接、probe、选模、聊天、标题、表情、取消 / 失败、三档窗口 | 全通过 | 5 |
| 冷启动恢复 | 32 项：配置、标题与模型、三会话 / 六消息、逐会话生产 DOM、无新增生成 | 全通过 | 0 |

此外 runner 的 19 项整体门禁，以及各进程 8 / 33 / 8 项退出、receipt、出站观测门禁均通过。所有进程干净退出，原生产 `tauri.conf.json` 哈希不变。

### 实际出站与终态

五次请求均为 `POST /v1/responses`，使用同一精确模型 ID 与合成授权头，`stream=true`、`store=false`。没有 `/chat/completions`、重试、别名尝试或跨后端回放。出站上限不是实际 token 用量；全部流量只到本机 fixture。

| 场景 | 请求数 | 输出上限 / tools schema 数 | HTTP / 结果 | requestId |
| --- | --- | --- | --- | --- |
| probe | 1 | 16 / 0 | 200，非空文本、completed | `connection-test-20989-1` |
| chat | 1 | 8192 / 31 | 200，completed | `chat-35bc0db4-16e0-4c65-9e1c-7f102118274f` |
| 自动标题 | 1 | 8192 / 0 | 200，completed | `chat-4cd5a356-b954-40df-8ba4-c09102226b57` |
| cancel | 1 | 8192 / 31 | 200 后主动断流，cancelled | `chat-c5cbe00c-6d1c-4c78-8c05-5568564c3720` |
| failure | 1 | 8192 / 31 | 503，failed | `chat-f99bcfdd-3954-4f47-9c8f-0b1e0a9f3329` |

- 正常回复为合成文本“链路已接通 😊”；自动标题“Responses 链路验收”持久化为 `ai-generated`，标题模型准确，冷启动后原样显示。
- emoji 建议只持久化一次、adapter 接受一次，真实聊天宠物 stage 出现 `expression-happy` 并恢复 idle。三次聊天的 thinking 均有开始 / 结束，不残留反馈状态。
- 取消在收到部分回复后连续点击停止两次，仅一个 cancelled 终态，保存“取消前的部分回复”和 `user-stop`；失败仅一个 failed 终态。二者退出 AI 历史，恢复草稿与可编辑 composer，显示“已停止”或错误状态，不生成标题、表情或自动重试。
- fixture 生命周期序列为 cancel request=4、abort=5、failure request=6；取消请求开始后 16 ms 观测到断流，且比 failure 请求早 798 ms。该证据在应用退出前已成立。
- 第三进程确认原 active failure 会话恢复，再逐一定位 hello / cancel / failure 验证 DOM；始终只有三会话、三条用户消息、六条总消息，恢复阶段零出站请求。

### 诊断与脱敏

五份请求日志全部读取，backend 全为 Pi，各只有一个 `request-end` 且 outcome 分别正确；provider request 与 fixture 数量一致。`coverage.structuralComplete=true`，没有 `capture-limit`、整事件裁剪、缺文件或缺终态。

正文覆盖仍如实标为 `coverage.complete=false`：chat / cancel / failure 三份带 `bounded-content-marker`，嵌套正文 / schema 有受限省略，不能声称记录了完整上下文。probe / title 无该警告。runner 保留这种内容局限，同时对结构丢失失败关闭。

隔离 HOME 的 12 个文件共 421,592 字节完成扫描，除了预期专用 credential store 外合成 token 命中 0；脱敏报告及 8 份进程 / 构建日志的 9 个文件共 63,930 字节扫描命中 0，无无法读取文件。这里是固定合成 token 精确检测，不冒称对任意秘密的通用审计。

## 工程门禁与工件

- 最终私有 Node 24.21.0 下 `npm test`：**361 个文件、4,738 项通过、0 跳过**，18:22:18 开始，30.18 秒。包含新增隔离边界、fixture / runner 和两项假绿负例。
- 最终原生 runner 的 build hook 完成 `npm run build`（Pi bundle、`tsc`、Vite），Rust debug build 成功。保留既有大 chunk 提示、6 条 Rust dead-code 警告和 STATIC_VCRUNTIME 弃用提示；无新增构建失败。
- 独立 Agent 完成只读 review：两项假绿修复关闭；定向 25/25 通过；reopen 仍遵守生产窗口权限，没有用主窗口特权绕开问题。
- 回填后的 `npm run docs:check` 与 `git diff --check` 通过；验收阶段未推送或发行。开工前已有的 `package-lock.json` 18 行删除保持原状，本轮未改依赖；下面锁文件哈希仅记录真实构建输入。

| 最终构建输入 / 工件 | SHA-256 |
| --- | --- |
| `src-tauri/target/debug/z-pet` | `f1f73a3885b57e722bce32ea3caee46805f453203a12ce63d38ff59ad6c7b2f7` |
| `package-lock.json` | `661edd5c2457ad63ec8a4db56d69e2cd7d866bddf7bc254f24b0782bc687ad7b` |
| `worker.mjs` | `785eab928cfb3a8dc6013fb8a70cf530862e1c699559e000bf940a71c9adcf18` |
| `probe-worker.mjs` | `40b6b4bff01ca51c9d02422a19a525de3a7b89d1d756bc66e6d1108664eca3ec` |
| `auth-status-worker.mjs` | `f1b394ef1a9b760d511d970bc4129f521290d9e4efd4e9c7b0a374342ef75101` |
| `runtime-manifest.json` | `6101c2e2b04e9831ec8e27bb6ebbb39fb583cef9d209e203fea3e61626c90c17` |

## 验收脚本修正

本轮复测发现并修正的是验收脚本的问题，没有借此修改产品状态机或放宽业务成功条件：

1. 取消后产品会恢复未发送草稿；连接切换的 busy 状态包含该草稿，不能用它判断生成仍在运行。验收改为检查实际停止按钮、composer 可编辑状态及取消终态，并核对草稿恢复。
2. 一次真实聊天还会产生本地 thinking 锚点；exactly-once 统计区分该本地信号与 gateway 的真实模型启动，并由 HTTP fixture 的严格请求总数交叉验证。
3. 主窗口不能读取聊天 SQLite。冷启动验收进入真实 `pet-chat` 窗口，保留生产调用者权限边界。
4. 独立审阅指出仅在应用退出后观察 socket close 会产生取消假绿。fixture 记录同一时钟下的请求 / abort 顺序，要求取消断流发生在 failure 请求开始前；真实 HTTP 晚取消负例必须失败。
5. 诊断的内容省略警告也可能表示整段事件丢失。runner 区分嵌套 depth / image / string 内容省略与 `capture-limit`、整事件裁剪、worker 截断；后者必须失败，不能仅凭 warning 文案接受。

## 界面检查

- 设置页：`http://127.0.0.1:1421/?view=console-smoke&scenario=ai-empty`；实际新增、保存、重新编辑 Responses 连接。浏览器三档 `1100×760`、`820×620`、`560×420`，DPR 1，横向溢出均为 0；主区宽度分别为 880、600、558。窄窗口允许纵向滚动到操作区；未见横向截断或空白素材。此 smoke 的内存持久化只验证页面操作，不替代原生回执。
- 编辑弹窗 Escape 关闭并将焦点恢复到“编辑 pi-responses-model”按钮；该附加检查在浏览器原生 viewport `1908×844`、DPR 2 下通过，横向溢出 0。
- 原生聊天：observer 通过真实窗口 API 分别设置 `1100×760`、`820×620`、`560×420`，DPR 2；实际 innerWidth / innerHeight 均与目标相等，composer 和发送按钮均在视口内，三档横向溢出均为 0。这是原生 DOM / Runtime 度量，不冒称已逐帧截图验收动画画质。最小尺寸是验收 overlay 的窗口缩小保护，不改变产品窗口默认约束。
- 本轮没有修改布局、CSS、文案或交互产品语义。截图只留本机，不提交 Git。

## 证据边界与保留

这是 macOS WebView + 真实 Pi SDK 的 loopback 集成验收，不是新的付费 provider 请求或官方 OpenAI / xAI 账号验收。真实 compatible 账号的三次有预算回执仍由同日先前报告承接。Windows x64、DComp、安装 / 发行、默认执行推广、Anthropic / Gemini、图片、OAuth / secure backend 和旧执行层退役不在本轮，0129 / 0036 继续保持 doing。

表情反馈覆盖助手文本 emoji → 动作建议 → adapter → 真实聊天宠物 Runtime / stage → idle；没有将这一结果扩张为本轮已经执行 structured `suggest_pet_action` 工具。正常聊天携带生产工具 schema，但 fixture 不发工具调用；probe 和标题严格无工具。

脱敏本地回执与构建日志位于忽略的 `local/e2e/pi-responses-webview/`，仅保留到任务合入或最长 30 天后清理；隔离 HOME 已由 runner 自动清除。普通截图位于临时目录，可随时清理。本报告持久保存方法、结果、工件哈希与局限，不承诺原始临时文件永久存在。
