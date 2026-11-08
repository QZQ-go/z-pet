# Pi 诊断 / probe 闭环与 Responses 文本切片验收

日期：2026-10-20（Asia/Shanghai）。关联 [ZP-2026-0129](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md) / [ZP-2026-0036](../../tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md)。

## 结论与范围

本轮完成 P2a operation 详细诊断及固定预算 probe 闭环，并交付一个显式 custom Responses 文本迁移切片。Chat 与 Responses 的聊天、无工具标题、auth-status 和 probe 共用 Pi resolver、连接认证与 SDK；未改变用户默认连接或凭据存储，Responses 仍由显式 Pi 开关选择。这里的完成不包括全部 provider / 平台默认推广或旧执行层全部退役，两份任务保持 doing。

已验证的真实 provider 请求来自 macOS 应用包内私有 Node / worker，在 checkout 外临时 cwd 运行。它们不是通过 GUI 点击发送；宿主桥接和前端入口另由真实 SDK loopback、配置 / runner / 标题 / Console 回归覆盖。现有 WebView E2E 固定 native Chat，不能作为 Pi Responses 的全链路 GUI 证据。

## 版本与方法

- 源码基线 `a7a5d048`；本轮增量与本报告一并提交归档。Pi AI / Agent Core 固定 1.3.0；私有 Node 24.21.0；chat protocol 6，operation / catalog protocol 7。
- macOS Apple Silicon debug 应用，最终 `tauri build --debug --bundles app --no-sign`，关闭 updater artifacts；应用路径 `src-tauri/target/debug/bundle/macos/z-pet.app`。构建包含 Pi bundle、`tsc`、Vite 和 Rust。
- 显式开关使用现有 `ZPET_AI_BACKEND=pi` / 配置；开发可用 `npm run dev:pet:agent:pi`。不批量改写已有协议、模型或默认选择。
- 用户明确授权使用现有 ICU 配置，最多三次短请求。端点从当前配置读取，凭据在验收进程内读取并通过 stdin 交给当前 worker，不写入 renderer / repository / 报告。请求清空继承凭据和系统 Node 环境；SDK `maxRetries=0`。
- 三次 Responses 请求分别为 probe 16 token、短聊天 128 token、标题 128 token；所有工具关闭。probe 固定应用 prompt，无聊天历史；标题使用产品标题规则。上限是出站预算，不等于实耗 / 费用。
- 原 Chat 回归仅额外执行 DeepSeek 和 Go 各一次 16-token probe。请求不因失败增加预算、改模型或改计费端点。
- stdout / stderr 在内存中检查不含实际 Key，报告仅保存有限摘要、requestId、版本和工件哈希；私有源笔记与密钥不入库。

## 真实请求结果

全部请求为 HTTP 200、唯一业务终态、干净 exit 0、零工具调用，且输出不含实际凭据。probe 的业务 DTO 不返回正文，因此 stdout 文本长度 0 是契约行为；可见助手文本存在由 probe 结果和共享执行器终态共同确认。

| 场景 | 原模型 ID / 出站预算 | requestId | 耗时 | 验证结果 |
| --- | --- | --- | --- | --- |
| custom Responses probe | `gpt-6-luna` / `max_output_tokens=16` | `live-icu-probe-1792484509986` | 5,398 ms | `response.completed`、非空助手文本、唯一 operation-result |
| custom Responses 短聊天 | `gpt-6-luna` / `max_output_tokens=128` | `live-icu-text-1792484583306` | 13,003 ms | 精确返回合成测试预期，`response.completed` |
| custom Responses 标题 | `gpt-6-luna` / `max_output_tokens=128` | `live-icu-title-1792484596313` | 12,784 ms | 单行 8 字标题，`response.completed`，无工具 |
| DeepSeek Chat probe | `deepseek-flash` / `max_tokens=16` | `live-deepseek-probe-1792484611753` | 767 ms | `thinking.type=disabled`，非空文本、stop、唯一 operation-result |
| OpenCode Go Chat probe | `kimi-k3` / `max_tokens=16` | `live-go-probe-kimi-1792484612523` | 2,620 ms | 原 `/zen/go/v1` 连接，provider-default reasoning、非空文本、stop |

ICU 实测恰好三次，没有追加重试。`auth-status` 不发生成请求；其 Pi `checkAuth()`、双连接隔离、keyless 和秘密不回传通过独立 fixture / 宿主 loopback 验证。此次并未在线验证官方 OpenAI 或 xAI 账号权益，不能从 compatible 请求推断。

10 月 19 日的 Go / DeepSeek probe 失败属于旧实现的真实历史，见 [旧报告](./pi-convergence-live-acceptance-2026-10-19.md)。本轮新结果不改写旧回执。

## 修复与回归

1. **operation 私有诊断闭环**：连接测试 / auth-status 有窗口归属与唯一 requestId，worker 共用该 ID。密钥先注册脱敏，详细 stderr 经既有 journal 保存实际 SDK 请求、HTTP / 错误预览、reasoning 与终态；普通诊断不含正文。ready、EOF、单一终态、exit、deadline、取消、窗口关闭、stderr 排空与进程回收均有回归；release 不能开启正文采集。
2. **固定预算推理策略**：Pi 1.3 对 `thinkingLevelMap.off=null` 的模型会把 off 提升到支持档位。probe 现在省略该显式 reasoning，记录 provider-default；不是宣称服务端推理已关闭。DeepSeek 的受支持 off 仍发出原 disabled 参数。16-token / 非空文本标准未修改。
3. **Responses SDK 切片**：注册 Pi 公开 Responses API；协议与 wire model 贯穿 v6 / v7、标题和宿主。公开 payload hook 保证预算未被 SDK auth 推断移除；缺预算在出站前失败。公开 provider-event hook 要求终态事件 / status 一致，拒绝重复与终态后事件。沿用既有产品语义：completed，或 max_output_tokens incomplete，均需非空助手文本；probe 拒绝 refusal-only、reasoning-only、user echo。
4. **连接身份与配置**：Responses 执行元数据要求目录 endpoint 精确匹配，不套用同名官方模型能力。官方 OpenAI 显式 C/R 使用宿主凭据边界，缺省根地址沿用原官方地址；自定义端点不猜测。修正 TS 显式 Chat 错落 Responses fallback，补齐 OpenAI 预设选择项、保存重载与默认选择回归。
5. **能力与权限保持**：persona / 历史 / emoji 文本经真实 SDK fixture 保持；`suggest_pet_action` 一次受控建议往返、取消和不重放有回归。动作最终裁决、thinking / working 生命周期、工具审批仍由 z-pet 控制；标题与 probe 禁用文件、搜索、应用及动作工具。真实 ICU 三次请求没有调用工具，不将 fixture 证据说成实网动作验收。

两处 SDK 防御检查基于锁定 Pi 1.3.0 的公开 hook，没有新增品牌 HTTP / SSE parser。上游修复预算处理、终态严格性或 unsupported-off 行为后，升级切片应先重跑现有反例，再删除不再需要的防御适配。

## 接管、删除与保留

| 分类 | 本轮结果 |
| --- | --- |
| 接管 | 显式 Pi Responses 的 text chat / title / auth / probe；操作型 worker 私有诊断与宿主归属 / 生命周期 |
| 删除 | 移除无生产调用者的 `start_stream` / `start_stream_with_preset`、`complete_text_chat` / `complete_text_chat_with_preset` 中间包装；统一到带 route 的入口 |
| SDK 分派减少 | 显式 OpenAI C/R 不再进入 renderer AI SDK 分派；未设置协议 / SDK 默认仍保留 |
| 保留旧调用者 | native 迁移回滚与尚未验收平台；Anthropic / Gemini、图片、OpenAI / OpenRouter 默认 SDK 等现有调用者，继续引用 legacy / genai / AI SDK |
| 依赖 / 许可 | 没有新增依赖或修改锁；仍为 5 个分发包，许可证与确定性重建测试通过。未提前删除整个 SDK / genai 依赖 |

## 工程与工件验证

- 私有 Node 24.21.0 下最终 `npm test`：**358 个文件、4,713 项通过、0 跳过**（16:26 起，41.92 秒）。包含 `ops/pi` 18 文件 / 397 项、Responses 30 项、配置 / 标题 / Console 和既有桌宠生命周期回归。
- 完整 `cargo test`：**573 通过、13 有意忽略、0 失败**；其中 `commands::ai::` 定向为 196 通过 / 11 忽略。新增确定性 Responses stream / title / probe / auth loopback 正常执行，没有以外网 ignored 测试冒充通过。
- 最终 macOS debug 应用重新构建通过，包含最后的 OpenAI 协议选项；内部 build hook 完成 `npm run build`（Pi、TypeScript、Vite）。保留已有大 chunk 提示和 Rust 6 条警告。
- 最终应用复制到 checkout 外，**installed-runtime 15/15 通过**：无系统 Node / 配置、污染 PATH / NODE_OPTIONS、hardened sidecar loopback、旧系统 Node 22.15 拒绝、损坏 / 缺失资源失败关闭等。
- UI 只增加既有兼容模式 select 的选择项，无布局或样式修改；测试验证触发器、真实 select、选择保真和单选项服务仍禁用。没有扩大到视觉重设计或声称专用 WebView 全链路通过。
- 验收过程中重复并发启动全量测试曾造成超时；随后停止重复运行，用单次私有 Node 完整终态作为最终证据。新增选项也暴露两处旧 UI 断言，修正并补充行为回归后全绿，没有提高测试超时掩盖错误。

最终 `npm run docs:check` 与 `git diff --check` 均通过。额外对本轮变更 / 新增文件执行实际凭据值匹配检查，命中 0；检查只输出计数，不输出凭据。

### 最终应用内文件哈希

最终重新打包后的这三个文件与上述实网请求使用的文件逐字节一致：

| 文件 | SHA-256 |
| --- | --- |
| `worker.mjs` | `785eab928cfb3a8dc6013fb8a70cf530862e1c699559e000bf940a71c9adcf18` |
| `probe-worker.mjs` | `40b6b4bff01ca51c9d02422a19a525de3a7b89d1d756bc66e6d1108664eca3ec` |
| `auth-status-worker.mjs` | `f1b394ef1a9b760d511d970bc4129f521290d9e4efd4e9c7b0a374342ef75101` |
| `package-lock.json` 构建输入 | `ed9e17ffc6ec3b25536f52631f8c4ef2f996d9ea1fbfe31b7e4a56f963e65695` |

## 未覆盖与下一门禁

- Windows x64 新工件 / 对应真实连接、官方 OpenAI / xAI 账号、专用 Responses WebView 从配置到聊天的全链路仍待验收。
- 当前 `connection-entry` E2E 强制 native、硬编码 Chat，Responses fixture 只有非流式 JSON；需另加支持 Pi / Responses 的 action 才能提供 GUI 证据。
- Responses 默认切换与旧 wire 删除必须按 provider / 平台门禁推进；本轮没有自行推广或正式发布。Anthropic / Gemini、图片、OAuth / OS secure backend、CI 自动升级 PR 不在本切片。
- 本地 `local/` 脱敏摘要和临时构建日志仅用于本轮复核，可在任务合入后清理；本报告持久保留结果与哈希，不把 `/tmp` 当永久原始证据。没有保存原始密钥、私人响应正文或私人笔记。
