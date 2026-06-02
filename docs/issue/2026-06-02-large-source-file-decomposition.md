# Large Source File Decomposition Issue

> 状态：active（技术债记录；暂缓拆分）
> 日期：2026-06-02
> 关联架构：`docs/architecture/ai/ai-gateway.done.md`、`docs/architecture/ai/ai-provider-integration.done.md`、`docs/architecture/ai/ai-credential-boundary.done.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/state/preferences-state.done.md`
> 后续开发文档：`docs/development/large-source-file-parallel-decomposition.md`
> 触发场景：代码推进到 AI 聊天、原生 provider、聊天持久化和控制台设置后，部分核心文件明显膨胀，后续维护和局部修改成本开始升高

## 背景

2026-06-02 对仓库源码文件做了一次只读体积检查，排除了 `node_modules/`、`dist/`、`src-tauri/target/`、`.worktrees/` 和 `tools/z-pet-tool/` 等非运行时噪声。

当前 `src/` 与 `src-tauri/` 下 `.ts` / `.tsx` / `.rs` / `.css` 文件共 355 个，行数分布大致为：

- p50：181 行
- p75：389 行
- p90：707 行
- p95：1081 行
- p99：3094 行

超过 1000 行的源码 / 测试 / 样式文件共有 20 个。其中第一梯队已经明显高于仓库常态，应作为后续拆分专项入口。

## 第一梯队文件

### `src-tauri/src/commands/ai.rs`

当前约 5747 行，是全仓库最膨胀的源码文件。

主要混合职责：

- AI provider 请求 / 响应结构体；
- OpenAI compatible、Anthropic、Gemini 等 provider 的 native HTTP 组装；
- 本机凭据读取、写入、keychain 与 local file fallback；
- 连接测试、状态码映射、transport error 映射；
- 聊天请求、图片 attachment 校验、工具调用 / 桌宠动作建议解析；
- provider base URL normalization 与脱敏展示。

后续拆分方向：

- 把凭据边界拆到 `src-tauri/src/commands/ai_credentials.rs` 或 `src-tauri/src/ai/credentials.rs`；
- 把 provider request / response schema 与 HTTP runner 拆成 provider-scoped 模块；
- 把 connection test 和 chat stream / chat request 分离；
- 把 pet action tool parsing 单独拆出，避免继续堆在 native provider 命令中。

### `src-tauri/src/commands/chat_database.rs`

当前约 3882 行，是聊天持久化原生命令的主要膨胀点。

主要混合职责：

- SQLite schema 与 migrations；
- session / message / action event CRUD；
- active session 与 search；
- attachment metadata、data URL decode、文件路径安全校验、storage ref 生成；
- row mapper、sanitizer、pagination 与 metadata 清洗。

后续拆分方向：

- 将 migration/schema 常量和初始化逻辑独立；
- 将 session、message、action event、attachment repository 分层；
- 将 attachment storage path / data URL / safety validation 独立；
- 保留 Tauri command 表面为薄入口，内部调用 repository / service 模块。

### `src/chat/pet-chat-app.ts`

当前约 3274 行，是前端聊天 UI 的主要膨胀点。

主要混合职责：

- 聊天窗口整体 mount 与局部状态；
- message / session / sidebar / context menu / rename / delete dialog 渲染；
- conversation store 持久化队列；
- session search；
- image attachment draft 与保存；
- AI responder streaming 状态、runtime status、presence feedback；
- companion stage 挂载与跨窗口 handoff。

后续拆分方向：

- 将 render helpers 拆为 `pet-chat-rendering.ts` 或按 message / session / dialog 分文件；
- 将 session state 与 persistence queue 抽为 chat app state controller；
- 将 attachment draft UI 与保存流程拆出；
- 将 companion stage mount / request listen lifecycle 拆出；
- 保持 `mountPetChatApp` 作为组合入口，而不是继续承载所有闭包状态。

### `src/styles.test.ts`

当前约 3094 行，是 CSS 契约测试的主要膨胀点。

主要混合职责：

- 全局 stylesheet entrypoint 检查；
- runtime animation / once preset CSS contract；
- console、chat、playground、action editor、UI primitive 等多个样式域的 selector / declaration contract；
- CSS rule parsing helper。

后续拆分方向：

- 将 CSS rule helper 独立为测试 helper；
- 按 stylesheet 或产品域拆分测试，例如 chat、console、runtime motion、playground、ui primitives；
- 保留入口样式 import 顺序测试在一个小文件中。

## 风险

- 大文件让局部修改需要阅读过多无关上下文，容易误改相邻职责。
- AI native 命令与聊天 UI 是当前高频演进区域，继续堆叠会增加测试定位和 review 成本。
- Rust 原生命令文件过大后，provider 适配、凭据安全与聊天行为修复会相互牵连。
- CSS 契约测试集中在一个文件中，失败时定位变慢，也不利于按功能域增删样式规范。

## 暂不立即拆分的原因

当前这些文件虽然膨胀，但还没有确认存在单一行为 bug 需要立刻借拆分修复。贸然拆分会触碰 AI 聊天、provider、持久化与控制台多个正在快速变化的表面。

短期策略：

- 后续改到对应模块时顺手抽离局部稳定职责；
- 如果要做专项拆分，应先按第一梯队逐个建开发任务，避免一次性跨 AI native、chat UI、database 和 CSS test；
- 拆分后必须跑 `npm test` 与 `npm run build`，Rust/Tauri 命令拆分还需要覆盖 `npm run tauri dev` 或至少相关 native command smoke。

## 建议拆分顺序

1. `src-tauri/src/commands/ai.rs`：优先拆 provider / credentials / diagnostics，因为这是最大且最容易继续增长的核心文件。
2. `src/chat/pet-chat-app.ts`：优先拆 rendering、session persistence、attachment 与 companion stage lifecycle，降低 UI 行为修改成本。
3. `src-tauri/src/commands/chat_database.rs`：在新增聊天持久化能力或 attachment 行为前拆 repository / storage 层。
4. `src/styles.test.ts`：在下一次样式规范调整时按域拆分，降低 CSS contract 维护成本。

## 验收标准

- [ ] 第一梯队任一文件拆分后，入口文件职责能用一段话说明，不再承载跨域 helper 堆叠。
- [ ] 拆出的模块边界能对应现有 architecture / product 事实来源，而不是按偶然函数顺序拆文件。
- [ ] 拆分不改变外部行为，现有测试通过。
- [ ] 后续同类体积检查中，第一梯队文件不再继续无边界增长。
