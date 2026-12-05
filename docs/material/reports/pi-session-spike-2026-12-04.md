# Pi 会话托管可行性实验

2026-12-04 在 macOS 27.2.1（26B131）、Apple M6 arm64、24 GiB 内存上验收。worker 使用与应用一致的 Node 24.22.3，独立 WebView 探针使用 Rust 1.94.1、Tauri 2.12.2 和系统 WKWebView。输入是脚本控制的模型、两段可暂停文本和一个临时文件计数工具，配置和会话位于每次运行生成的临时 profile。 [任务](../../tasks/done/ZP-2026-0195.1-pi-session-spike.md) · [探针源码](../../../ops/pi/session-spike/)

## 复现

在仓库根目录安装开发依赖和探针依赖。探针使用 Node 24.x，下面的回执使用应用锁定的 24.22.3。WebView 命令需要带图形会话的 macOS 和仓库开发所需的 Rust / Tauri 工具链，复用仓库锁定的 Tauri 依赖。各命令输出可公开复现的 JSON，临时 profile 随执行结束清理。

```sh
npm ci
npm ci --prefix ops/pi/session-spike --ignore-scripts
node ops/pi/session-spike/audit-dependencies.mjs
node ops/pi/session-spike/headless.mjs
node ops/pi/session-spike/webview/run.mjs
node ops/pi/session-spike/webview/run.mjs --crash
```

## 版本与分发

生产 worker 在每次请求创建 `@earendil-works/pi-agent-core` 的 `Agent`，用宿主传入的历史初始化，并为这一轮配置 provider stream 和受控工具。候选通过 `@earendil-works/pi-coding-agent` 的 ESM 根入口 `dist/index.js` 导入 `createAgentSession`、`SessionManager`、`ModelRuntime`、`SettingsManager` 与 `DefaultResourceLoader`。Pi AI、Agent Core 和候选 SDK 均锁定 `1.5.2`。候选 archive 的 SHA-512 完整性见探针锁，SDK 声明 Node `>=22.19.0`。 [现有 Agent](../../../ops/pi/agent.mjs) · [生产 Pi 依赖锁](../../../ops/pi/upstream-lock.json) · [实验依赖锁](../../../ops/pi/session-spike/package-lock.json) · [上游包清单](https://github.com/earendil-works/pi/blob/v1.5.2/packages/coding-agent/package.json)

| 口径 | 现有 worker | 候选会话 worker |
| --- | ---: | ---: |
| 单个 esbuild ESM 的 JS 字节，十进制 MB | 4.02 | 14.93 |
| 同一 JS 经 gzip，十进制 MB | 0.70 | 2.82 |
| npm 解包体积，仅候选与其探针依赖树 | — | 118.09 MB，130 个包实例 |
| 许可证清单 | 现有全部 Pi 工件审核 37 个包版本 | 候选 worker 引用 78 个包版本。并行分发合计 80 个，增加 43 个具体包版本 |

候选 npm 包本身解包约 24.40 MB。解包树包含 Pi TUI 的六个 `.node` 预构建文件（包括 macOS arm64 和 Windows x64）、Photon 图像处理 WASM（1,881,634 B）、QuickJS WASM（637,405 B）和 Doom 示例（380,169 B）。实际打包探针用现有 esbuild 配置，仅给 banner 的 `createRequire` 起别名以消除重复绑定。在空目录用 bundle 和独立 Node 进程完成两轮并重开同一会话。这个受限文本路径只用 JS bundle，另生成 `.LEGAL.txt`。附件处理、Codemode 和 TUI 分别可能触及 Photon、QuickJS 和终端资源，后续接入需逐项核对。gzip 数字是 JS 载荷度量，安装包增量和 Windows x64 实机留待发行阶段测量。 [依赖审计脚本](../../../ops/pi/session-spike/audit-dependencies.mjs)

与当前审核清单相比，候选引入 `ws@8.23.1` 和 `standardwebhooks@1.4.1`，现有 worker 仍锁定两者的旧版本。若并行分发，按包名和版本校验许可证、integrity 和归档来源。新增贡献含 MIT、Apache-2.0、BSD-3-Clause、ISC 和 BlueOak-1.0.0。四个 Pi 归档（coding-agent、tui、mcp、codemode）和 `standardwebhooks@1.4.1` 的 npm 归档缺完整许可文本，锁定后从官方源码补齐。分发还需校验 checkout 外启动，验证随包 Node 与 worker/manifest 一致，并在 macOS arm64 与 Windows x64 实际运行。 [现有构建](../../../ops/pi/build-runtime.mjs) · [现有许可清单](../../../ops/pi/third-party/runtime-dependencies.json) · [Pi MIT 许可](https://github.com/earendil-works/pi/blob/v1.5.2/LICENSE) · [Standard Webhooks MIT 许可](https://github.com/standard-webhooks/standard-webhooks/blob/1b26acab97e04d7350341a632999ef3d45fea966/LICENSE)

## 两轮上下文与能力隔离

第一轮在 profile 的 `data/conversations/pi-session-spike/` 创建指定文件，写入 `Remember the word amber.` 和 `remembered amber`。关闭会话对象后按原路径重开，Pi 会话 ID 相同。第二轮的实际模型输入包含第一轮的用户消息及回复，接着是新的提问，得到 `recalled amber`。另用打包后的两个独立进程复验冷启动接续。 [无界面探针](../../../ops/pi/session-spike/headless.mjs)

| 验证项 | SDK 默认路径，合成全局目录 | 显式限制的实验路径 |
| --- | --- | --- |
| 配置来源 | 访问指向诱饵目录的 `PI_CODING_AGENT_DIR`，载入其 settings、AGENTS、技能、模板、扩展与 `auth.json` 的合成 OpenAI Key 元数据 | 指定独立 `cwd`、`agentDir`、system prompt 和会话文件。通过内存 settings、显式 loader 禁用资源发现，载入的扩展、技能、模板、主题、上下文文件均为 0，模型请求没有全局标记 |
| 模型与工具 | 显式提供合成模型，默认仍启用 `read`、`bash`、`edit`、`write` | 显式模型、内存模型／凭据存储和工具白名单。文本轮次工具清单为空，计数轮模型只看见 `increment_counter`。凭据清单为空 |
| 重试 | 默认会话重试开启，最多 3 次重试，初始延迟 2 s。诱饵配置改为最多 1 次，合成 429 观察到 2 次请求与 `auto_retry_start` / `auto_retry_end` | 禁用会话重试，传给合成 provider 的 `maxRetries` 为 0，同样的 429 只触发 1 次调用 |

探针清理子进程环境并使用合成 `HOME` 和全局 Pi 目录。默认路径能载入诱饵，受限路径的能力及模型输入与 Z-Pet 注入一致。这里验证的是配置加载行为，HTTP 传输层的重试由接入各生产 provider 时实测。 [上游 SDK 文档](https://github.com/earendil-works/pi/blob/v1.5.2/packages/coding-agent/docs/sdk.md)

## 轮次事件与跨窗接手

| SDK 信号 | 宿主可据此确认的事实 |
| --- | --- |
| `message_update` | 流中新片段，可加入宿主展示快照和待写入缓冲。 |
| assistant `message_end` | 一次模型步骤结束，读取该回调时当前消息尚未追加到 JSONL。 |
| `turn_end` | 当前 SDK 步骤的 assistant 与本步工具结果已追加，同一个产品轮次可以有多次该事件。 |
| `agent_end` | 一次底层 Agent 循环结束，`willRetry` 反映 SDK 是否计划续跑。 |
| `agent_settled` 与 `prompt()` resolve / `isIdle` | 可确认整次运行收敛。终态还要核对 assistant 的 `stopReason`、正文以及 Pi 文件和宿主记录的写入结果。停止使用 `await session.abort()`，随后确认空闲和目标轮次终态。 |

上表中的可读性指新进程可从已写文件读取。`SessionManager` 在有首条用户或助手消息后创建 JSONL，此后逐条同步追加。v1.5.2 追加路径没有 `fsync`，也有原地重写路径，掉电、撕裂写入和跨文件事务应由后续持久化切片单独验证。打开旧格式时 SDK 可执行迁移写入，产品查询应采用独立的读路径。 [AgentSession v1.5.2](https://github.com/earendil-works/pi/blob/v1.5.2/packages/coding-agent/src/core/agent-session.ts) · [SessionManager v1.5.2](https://github.com/earendil-works/pi/blob/v1.5.2/packages/coding-agent/src/core/session-manager.ts)

独立 Tauri 宿主在 quick WebView 提交后持有 Pi worker。第一段 `first fragment` 到达闸门时调用 `WebviewWindow::destroy()`，收到 `WindowEvent::Destroyed` 且 quick 已从注册表移除，随后创建 control WebView。新窗口通过宿主快照渲染第一段，订阅收到 ` second fragment` 后，用相同会话和轮次身份调用停止。回执中宿主 PID 为 `32569`，worker PID 全程为 `32616`，产品会话为 `webview`，Pi 会话为 `01a2410c-147c-76e6-9151-e7de4adffe60`，轮次为 `turn-1`。事件顺序如下。 [独立 WebView 探针](../../../ops/pi/session-spike/webview/run.mjs)

```text
quick-submit → turn-started → model-started → text-delta → stream-paused
→ destroy-requested → window-destroyed (registered=false)
→ control-attached → control-rendered-snapshot
→ text-delta → stream-paused → control-stop
→ model-step-ended (aborted) → pi-turn-ended → run-ended (willRetry=false)
→ run-settled (aborted=true) → turn-finished (stopped, idle=true, modelCalls=1)
→ control-observed-stopped
```

## 强退与恢复

在原生 quick WebView 提交计数轮次后，宿主批准 `spike-counter-call`，观察 `tool-execution-ended` 成功。第二次模型调用发出 `unsaved final fragment` 并进入闸门。监督进程校验宿主 `35455` 和 worker `35460` 同属独立进程组，对该组发送 `SIGKILL`。新 worker `35479` 只读打开原 Pi 会话 `01a24113-4ce7-7119-af1a-5714485abc39`，只发出 `ready` 和 `inspected`。同一计数文件前后均为一行，Pi 已保存工具调用与结果，最终片段仍只在宿主收到的流里。

| 故障点 | 工具次数，强退前 → 重开 → 再读 | Pi 重开后的条目 | 最小宿主记录还原 |
| --- | --- | --- | --- |
| 工具成功且最终模型步骤尚在流式输出 | 1 → 1 → 1 | 模型、思考、system、user、assistant tool call、tool result。最终片段未进入 Pi | 轮次 `interrupted`，保留已批准、执行成功及已收到片段，旧审批失效 |
| 待审批、工具尚未执行 | 0 → 0 → 0 | 模型、思考、system、user、assistant tool call | 轮次 `interrupted`，保留曾请求审批的事实，旧审批失效 |

无界面探针在派发前写受理事件，并逐条 flush 宿主日志中的待审批、批准、工具成功和正文片段。恢复用已记录的身份和结果重建展示，两次读取均没有发起模型或工具。生产持久化还需覆盖副作用已生效但回执未落盘的间隙，记录结果未知并禁止自动执行。 [.4 持久化与恢复](../../tasks/verifying/ZP-2026-0195.4-session-persistence-and-recovery.md)

## 启动耗时与内存

同机五次独立运行。耗时与 `process.memoryUsage.rss()` 均取中位数，括号是最小值至最大值。冷进程计时包含模块加载，复用计时从轮次命令发送到第一段正文。活动会话在合成流闸门暂停，测量值是整个 Node 进程的 RSS。

| 场景 | 耗时，ms | RSS，MiB |
| --- | ---: | ---: |
| 瞬态 Core Agent，对照进程从 spawn 到合成回复和退出 | 30.82（30.53–30.98） | 56.2（56.1–56.3），Agent 创建前 |
| 候选 worker 从 spawn 到 ready | 200.84（198.30–209.31） | 137.4（136.7–137.6） |
| worker 已就绪，首次创建会话到首段 | 6.60（6.54–6.65） | 140.1（139.8–140.3），轮次结束后空闲 |
| 复用空闲会话到首段 | 0.33（0.32–0.38） | — |
| 一个活动会话到首段 | 0.34（0.29–0.44） | 140.6（140.3–140.8） |
| 加入第二个活动会话到首段 | 0.45（0.43–0.50） | 140.8（140.5–141.1） |
| 停止、释放两个会话对象 | — | 141.3（141.0–141.6） |

同一 worker 中两个会话同时暂停，停止第一轮后第二轮仍活动。释放会话对象后进程 RSS 未下降。退出 worker，再用新进程打开，当次两个会话的历史均可读，五次均通过。样本使用短文本和合成 provider，资源占用随真实历史及工具的变化留到集成测量。

## 后续实现取舍

- 由应用持有 worker，复用热进程并按空闲状态回收，确保每个 Pi 会话只有一个写入者。现有 Gemini 路线按轮次替换进程级 `globalThis.fetch`，早期接入可按 worker 隔离活动轮次并复用空闲的 worker。消除共享可变状态后，再验证多会话共用一个 worker。空闲时长和容量按集成实测确定。 [当前 provider 适配](../../architecture/ai/pi-execution-layer.done.md#请求与进程生命周期)
- 采用同一 profile 内的 Pi JSONL 作为候选有效历史，产品存储按轮次记录受理、缓冲正文、Pi 提交位置和 broker 审计。重开先走只读，核对文件和宿主提交位置并补投影。最终可读后发布产品完成通知。中断时用宿主记录还原已存片段、撤销审批，并从有效历史边界开始新的显式尝试。 [.4 持久化与恢复](../../tasks/verifying/ZP-2026-0195.4-session-persistence-and-recovery.md)
