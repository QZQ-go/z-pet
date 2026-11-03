# Pi / Responses WebView 全链路 Windows x64 验收

日期：2026-10-21（Asia/Shanghai）。关联 [ZP-2026-0129](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md) / [ZP-2026-0036](../../tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md)。

## 范围与方法

承接[Pi 收敛 Windows x64 本机验收](./pi-windows-x64-acceptance-2026-10-21.md)中「真实回执由 worker harness 发起、不是已安装 WebView 内的聊天」这一边界，本轮把 macOS 侧已有的 `npm run ops:pi-responses-webview-e2e` 三进程全链路验收在 Windows x64 上跑通。入口、场景与断言沿用同一 runner，不新增验收路径。

- 平台 `win32/x64`，Windows `10.0.26300`，Node `v24.19.0`，隔离标识 `com.qzq.zpet.pi-responses-1792570361945`。
- 远端模型服务由确定性 loopback fixture 代替，只有 `127.0.0.1` 流量；不使用真实 Key、不产生费用、不读取用户连接。
- `pi-responses-save` / `pi-responses-run` / `pi-responses-reopen` 是同一隔离 HOME 与 identifier 下的三次独立原生进程，最后一次在生产 `pet-chat` 权限窗口读取历史。
- 结果是 debug 构建产物上的 WebView 全链路证据，**不是** NSIS 安装版内的聊天，也不是真实 provider 账号回执。

## 先前未记录的失败

仓库 `local/e2e/pi-responses-webview/`（不入库）保留三次同日运行，全部 `outcome=fail`，且都停在第一个 action：应用进程 exit 1、stdout 与 stderr 各 0 字节，`run` / `reopen` 未执行。这三条失败此前在任务卡与报告中均无记录，容易被读成「Windows 尚未尝试」。

## 根因与修复

本轮定位到四个互相独立的原因。前三个属于宿主导航与验收脚本，第四个是退役引入的产品回归。

### 1. 宿主 e2e 导航使用了 Windows 不存在的 URL scheme

`src-tauri/src/lib.rs` 的 chat-transport-smoke、preferences、IPC policy、AI persistence 四个 e2e 入口把打包页地址硬编码为 `tauri://localhost/index.html`。该形态只在 macOS / Linux 成立：Windows 的 WebView2 由 Tauri 挂在 `http://tauri.localhost`（既有 `commands/policy.rs` 的 origin 白名单与 ZP-2026-0061 的实测都确认）。`tauri-runtime-wry` 在 `Navigate` 失败时只 `log::error!`、不向调用方返回错误，因此导航静默失败、e2e view 从不执行、进程永不主动退出，最终由 runner 超时终止（表现为 exit 1 与空日志）。

修复：新增 `app_page_base()`，按 `cfg!(dev)` 与目标平台统一生成基址，四个入口共用；macOS 与 dev 形态不变。

### 2. runner 把同一份结果的两种载体算成两帧

应用有意双通道上报：stdout 始终打印 `ZPET_E2E_RESULT:`，并在设置 `ZPET_E2E_RESULT_FILE` 时另写低敏结果文件（`commands/e2e.rs` 注释假设 Windows GUI 二进制的 stdout 不可靠）。实测 Windows 该构建的 stdout 完整可用，于是 stdout 帧与文件帧同时到达，而 runner 要求「恰好一帧」，两帧相同结果被判失败。

修复：`parsePiResponsesResult` 按载体分别收集。同一 payload 出现在两个载体算一个结果；同一来源重复上报或两处内容冲突仍然失败。既有「重复帧必须失败」的测试意图保持不变。

### 3. runner 在 Windows 上读错隔离目录

runner 用自身进程的 `process.env.LOCALAPPDATA`（真实用户目录）拼 `appData`，而应用进程被指向隔离 HOME，两者不一致，导致 `diagnostics` 与 `storage` 检查读空。同时 Windows 的 AI 设置位于 **Roaming** AppData，聊天历史与诊断位于 **Local** AppData（见 [AI 凭据边界](../../architecture/ai/ai-credential-boundary.done.md)），单一目录无法覆盖两者。

修复：按隔离 HOME 计算 `appData`（Local）并新增 `roamingData`（Roaming），`ai-settings.json` 的存在性检查改读后者。

### 4. 产品回归：自动标题生成在非设置窗口必然报 `missing-credential`

`src/chat/conversation-title-generator.ts` 用同步的 `credentialStore.getCredentialStatus()` 判断凭据存在性。该状态来自 intent store 的本地 ref 集合，而 `ai_list_local_credential_refs` 按窗口白名单只允许 `main` / `pet-console` / `pet-lab`；`pet-chat` 等窗口按边界拿不到枚举，集合恒为空。ZP-2026-0129 退役把标题路径的 `storedKey` 改为 `undefined` 后，这个恒空集合就成了唯一的判断依据，标题请求因此从未出站，会话落库为 `title_generation_error_code = missing-credential`。

聊天路径不受影响，因为 `ai-gateway` 对 native credential boundary 有显式豁免（`isNativeOpenAiCompatibleCredentialBoundary`），由宿主解析 key。标题路径缺少同一豁免。

修复：标题路径采用与聊天完全一致的判断——当 runner 与 route 都处于 native credential boundary 时，不把本地 ref 集合的空值当作缺 Key。凭据仍由宿主解析，WebView 不读回明文。

**这是跨平台回归**：任何非设置窗口的自动标题都会失败，macOS 同样受影响，只是 macOS 的同一 e2e 自退役后未重跑。

## 通过结果

最终运行 `local/e2e/pi-responses-webview/1792570361945/report.json`，`outcome=pass`，runner 级 19 项检查全通过，三个进程均干净退出。

| 进程 | 断言 | 结果 | 出站请求 |
| --- | --- | --- | --- |
| 保存 | 8 项：空 profile、精确 preset / Responses / URL / 模型、凭据状态、单模型呈现 | 全通过 | 0 |
| 运行 | 33 项：恢复连接、probe、选模、聊天、自动标题、表情反馈、取消 / 失败、三档窗口 | 全通过 | 5 |
| 冷启动恢复 | 8 项：配置、标题与模型、三会话 / 六消息、逐会话生产 DOM、无新增生成 | 全通过 | 0 |

五次请求全部为 `POST /v1/responses`、`stream=true`、`store=false`，精确模型 ID 与合成授权头，无重试与跨后端回放：

| 场景 | 输出上限 / tools | HTTP / 终态 |
| --- | --- | --- |
| probe | 16 / 0 | 200，completed |
| chat | 8192 / 31 | 200，completed |
| 自动标题 | 8192 / 0 | 200，completed |
| cancel | 8192 / 31 | 200 后主动断流，client-aborted |
| failure | 8192 / 31 | 503，http-error |

- 诊断侧五个请求 backend 全为 `pi`，终态分别为 completed / completed / cancelled / failed，`structuralComplete=true`；正文覆盖仍如实标为不完整。
- 宠物反馈链路出现 `feedback-thinking → expression-happy → idle` 的真实 stage 序列，聊天会话 `titleSource=ai-generated`。
- 三档窗口 `1100×760`、`820×620`、`560×420`（DPR 2）实测 viewport 与请求一致，横向溢出均为 0。
- 密钥扫描在排除已登记的平台产物后完整：22 个文件、852,275 字节，业务数据命中 0。Windows 的 WebView2 引擎目录（`webview2`）与系统缓存（`AppData/Local/Microsoft`）按平台产物单独登记，理由是浏览器运行时的 code cache 与进程锁不承载应用业务数据；其余隔离 HOME 内容仍全量扫描。

## 工程门禁

本机（Windows x64）在当前工作区实测：

- `npm test`：358 个文件通过 / 1 跳过（359），4,767 项通过 / 10 跳过。
- `npm run build`：通过（Pi bundle、`tsc`、Vite；保留既有大 chunk 提示）。
- `cargo test`：486 项通过、7 项忽略、**10 项失败**。失败全部是符号链接越权用例，原因是 Windows 未开开发者模式时创建 symlink 返回 `ERROR_PRIVILEGE_NOT_HELD (1314)`，与本轮改动无关；该平台事实此前未在任务中登记。
- `npm run docs:check`、`git diff --check`：通过。

## 证据边界

- 仍是 SDK / native loopback 集成，不是真实 provider 账号或付费请求；Windows 真实文本回执由[前一份报告](./pi-windows-x64-acceptance-2026-10-21.md)的 worker harness 承接，两者组合仍不等于「已安装 NSIS 应用内发起真实聊天」。
- 运行的是 `tauri build --debug --no-bundle` 产物，NSIS 安装版内尚未发起过聊天。
- DComp、Linux / Windows ARM64、更新签名与发行签名不在本轮；官方 Anthropic 端点仍按既有决定暂缓。
- 报告不声称原始临时文件永久存在：隔离 HOME 默认由 runner 清理，`local/e2e/pi-responses-webview/` 保留到任务合入或最长 30 天。
