# Pi 执行层

> 状态：done（macOS 文件与笔记助理 v1；受支持路由自动启用）
> 维护人：qzq
> 最后更新：2026-09-15

## 所有权与支持范围

Pi AI / Agent Core 0.85.1 承担一次请求内的模型 HTTP / SSE 调用和 Agent loop。z-pet 拥有会话、人格与上下文、凭据、请求身份与取消、工具授权和桌宠表现，不加载完整 coding-agent、Pi 配置、技能或外部会话。

当前只支持 macOS。Windows / Linux 不选择 Pi；SDK 内包含其他供应商不代表 z-pet 已经支持或验证它们。默认配置为 auto：当前桌宠的兼容 Chat Completions 纯文本流请求，在 Node 与资源自检通过后使用 Pi 文件工具。显式 native 配置可回滚。前提不满足时保留普通聊天，能力查询返回具体缺项；已开始执行后的失败不会重放到其他执行器。

| 能力 | 执行归属 |
| --- | --- |
| 官方 OpenCode Go 根地址、Chat Completions、`deepseek-flash` / `kimi-k3` 文本聊天 | 启用 Pi 时走 Pi；关闭时走现有 native |
| 上述路由的非流式标题 | 收集同一 Pi 流；始终无文件工具权限 |
| 图片请求 | Pi 尚未验收；请求前选择现有 native / genai，仍服从 Gateway 模型视觉能力门控 |
| 结构化桌宠动作工具 | macOS debug、`pet-chat`、显式 Pi 与 `ZPET_PI_PET_FEEDBACK=1` 时注册 `suggest_pet_action`；只产生受控建议，不直接执行 Runtime |
| assistant emoji 表情反馈 | 继续由 z-pet Gateway 归一化并交给受控动作入口 |
| 连接测试、模型发现 | 继续由 native provider 实现；连接成功不等于 Node 环境可用 |
| 其他供应商、模型、API 格式 | 既有路由，不因 Pi SDK 的支持列表扩大承诺 |
| 文件与笔记工具 | macOS、`pet-chat`、有效 suiteId、OpenAI / OpenRouter / OpenAI-compatible Chat Completions 纯文本路线与受支持 Node；自动启用正式原生 broker |

这些是请求发出前的能力分工，不是收到部分回复后的重放策略。`supports_request` 在流式和非流式两个入口一致使用；通用 provider-native 动作工具仍默认关闭，只有 native Pi transport 标记的 `pi-pet-feedback` 建议能越过该默认门控。现有 genai 是关闭 Pi 后的回退及图片路径；扩大 Pi 范围时，应以验收矩阵为单位移除对应旧实现，不再添加第三套同能力默认分支。

## 安装与本机配置

用户自行准备 Node **22.19.0 及以上的 22.x，或 24.x**。Node 不随应用分发。应用不搜索开发者私有 nvm / Codex 路径，也不运行 shell 初始化文件。

通常只需安装受支持的 Node；应用会发现 Homebrew 的 node@24 / node@22。需要指定位置或回滚时，可在 `~/.zpet/pi-runtime.json` 配置：

```json
{
  "backend": "auto",
  "nodePath": "/absolute/path/to/node"
}
```

`nodePath` 必须是用户准备的 Node 可执行文件绝对路径；省略时先尝试 Apple Silicon / Intel Homebrew 的 node@24 / node@22，再尝试通用 node 位置。配置至多 8 KiB，未知字段和无效 JSON 明确报错；配置不保存凭据，也不进入 preferences 或套组导出。

`ZPET_AI_BACKEND=pi` / `native` 优先于配置中的 backend；`ZPET_PI_NODE` 优先于 nodePath。用 `backend: "native"` 或 `ZPET_AI_BACKEND=native` 回退，不改聊天历史和凭据。开发启动 `npm run dev:pet:pi -- --open-chat`，可用 `ZPET_PI_NODE` 指定受支持版本；桌宠动作实验按需追加 `--pi-pet-feedback`。普通 `npm run dev:pet` 清空实验门控，但空 backend 不禁止正式助理自动选择；需要回滚应显式设置 native。旧 `--pi-file-tools` 不再控制正式工具。

启动前用清空环境的 `node --version` 做限时、限长校验；报错分为 `pi-node-missing`、`pi-node-invalid`、`pi-node-version`、`pi-config-invalid`、`pi-runtime-invalid`。聊天错误沿用现有错误气泡，提供对应修复方向；诊断只包含固定类别，不暴露本机路径、API key 或 SDK 原始错误。

安装后的可执行文件提供 `--check-pi-runtime`：用同一 Node 探测、资源校验和真实 worker ready 握手做自检，然后回收 worker，输出固定 JSON 摘要并以退出码 0 / 1 表达结果。不打开桌宠窗口、不读取凭据、不发网络请求、不授予工具权限；整个自检至多 5 秒。环境变量和本机配置同正常应用一致。

## 资源与许可

`ops/pi/build-runtime.mjs` 从锁文件和实际 bundle 模块图构建独立 `worker.mjs`，产物位于忽略的 `src-tauri/resources/pi/`。Tauri 安装包内落在 `Contents/Resources/pi/`，包括版本 / 哈希 manifest、第三方清单和完整许可文本。Pi 代码不进入 WebView bundle；运行时不依赖 npm、node_modules 或源码 checkout。

`pi_runtime.rs` 使用 Tauri resource directory；release 不允许源码回退，debug 的 `.app` 也不允许。只有未打包的 debug checkout 可以读取构建生成的 resources 目录。执行前验证 manifest schema、协议版本、SDK 版本、entrypoint、文件长度和 SHA-256；JSONL ready 再确认协议与 SDK 版本。哈希用于检测错配和损坏，不能替代安装包签名或 OS 沙箱。

第三方清单仅声明实际分发的 Pi 执行资源。Node 由用户自行安装；其他既有前端 / Rust 依赖与角色素材不因此获得许可确认。项目自身 LICENSE 和素材边界仍由维护者决定，第三方许可不能代替该决定。公开发行需要维护者审阅，见 [ZP-2026-0022](../../tasks/verifying/ZP-2026-0022-pi-integration-readiness.md)。

## 请求与进程生命周期

每次请求启动一个可信 Node 子进程；cwd 为执行资源目录。通过 stdin 传入一次请求和工具结果，stdout 仅为严格 JSONL，stderr 丢弃。清空继承环境，只保留必要 OS 路径和临时目录变量，不继承 `NODE_OPTIONS`、其他 provider 凭据或代理配置。

模型活跃等待预算 120 秒，native 审批与工具 RPC 等待不消耗这项预算；Node 版本探测另有限时 3 秒且包含在请求时限内。请求 512 KiB / 128 消息；单帧 64 KiB；累计输出 4 MiB / 32768 帧；每模型回复 8192 tokens。协议 v4 的文件 RPC 与桌宠动作 RPC 分别计数，`suggest_pet_action` 最多一次且不能消耗或扩张文件预算。完成必须有可见文本、唯一完成事件、无额外协议输出和干净进程退出。

受控文件工具调用在 native streaming 边界转换为 provider-neutral `chat-execution-started` / `chat-execution-ended`，一轮内使用短 execution ID 配对。聊天事件仅携带 `category: "work"` 与 `succeeded | failed | cancelled`；审批和文件路径通过当前 suite 的独立 assistant 快照展示。授权通过后才发送 started，拒绝与等待不冒充正在工作。每个已开始的调用在 broker 返回或取消后先发唯一 ended，再把脱敏结果送回 worker。`suggest_pet_action` 不产生 working lifecycle；合法参数被净化为带 `source: "pi-pet-feedback"` 的内部 stream chunk，Gateway 再补齐 conversation、message 和 suite identity。

停止、Channel 断开和流错误显式杀死并等待子进程；future 超时或丢弃由 kill-on-drop 兜底。窗口销毁取消该窗口 registry；宿主退出取消所有 registry 请求。worker 收到 stdin EOF / close 或终止信号会取消 Agent，异常收尾设置短退出上限，防止宿主退出后请求继续运行。套组切换沿用前端 AbortController 和 turn / suite 身份过滤，不允许迟到文本和新工具执行。

正式文件 broker 由 `commands/assistant/` 拥有，取代固定测试目录实验。五个工具共享每任务 24 次调用、每循环 26 次模型请求、单文本 24 KiB、工具结果 48 KiB 上限；搜索另有限制遍历和累计读取预算。相对路径进入该桌宠持久空间，外部范围由任务审批或完全开放策略决定。更新需要读取 hash 并保留备份。空间、授权、取消和私人记录边界见 [助理文件工作架构](./companion-assistant-workspace.done.md)。桌宠建议仍有独立一次调用预算，未知字段与非法动作值 fail closed。

## 代码地图

- `src-tauri/src/commands/ai/pi_runtime.rs`：本机配置、Node 探测和打包资源校验。
- `src-tauri/src/commands/ai/pi_transport.rs`：路由、请求 / JSONL 协议、进程启动和完整退出。
- `src-tauri/src/commands/ai/streaming/pi.rs`：Channel、取消与原生 TaskGuard 工具桥。
- `ops/pi/agent.mjs`、`worker-input.mjs`、`worker-runtime.mjs`：SDK 调用、双向输入和 worker 生命周期。
- `ops/pi/build-runtime.mjs`：可复现资源、实际分发依赖和许可输出。

分发验收与仍待人工确认的事项记录在 [ZP-2026-0022](../../tasks/verifying/ZP-2026-0022-pi-integration-readiness.md)。

助理 v1 的文件、权限、UI 与隔离资料验收见 [ZP-2026-0030](../../tasks/verifying/ZP-2026-0030-companion-assistant-v1.md)。
