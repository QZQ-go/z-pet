ID: ZP-2026-0024
Kind: research
Priority: P1
Title: Pi 桌宠反馈生命周期实验
Owner: qzq
Created: 2026-09-14
Updated: 2026-09-15
Scope: ai, chat, runtime, tauri, visual-qa
Source: user-request（验证 Pi 请求中的 thinking、working 与 expression 完整桌宠反馈链路）
Depends-On: ZP-2026-0022
Related: ZP-2026-0018, ZP-2026-0020, ZP-2026-0021, ZP-2026-0023

# Pi 桌宠反馈生命周期实验

## 目标与最终决策

在已经正式接入 Pi 的前提下，完成一条可观察、可取消、可重复验证的桌宠反馈链路：用户发送消息后，桌宠先进入思考表现；Pi 执行真实工作工具时切换到工作表现；工具完成后重新进入思考表现；回复完成时根据语义播放一次合适的表情动作，最后稳定回到空闲态。

本任务不是再次比较 ACP、Pi 或自研聊天协议，也不扩展 provider 和凭据范围。它要回答的唯一架构问题是：**Pi 负责聊天与 agent/tool 生命周期时，z-pet 能否继续独立拥有桌宠动作语义、动作裁决和运行时表现，并形成足够灵动且可靠的产品链路。**

实验通过后：

- Pi 继续作为聊天执行层，z-pet 不再自行维护各 provider 的 wire protocol。
- z-pet 继续拥有用户凭据产品与安全边界、人格与上下文、`PetActionIntent`、动作 allowlist、触发绑定、表现优先级和 Runtime 执行。
- provider / credential 产品化另开后续任务，不阻塞本实验，也不能混进本实验提交。

实验失败时，必须指出失败发生在 Pi 生命周期可观测性、应用事件模型、动作裁决还是 Runtime 表现层；不能仅以“模型没有按提示调用工具”否定整个方案。

## 当前基线

- Pi 0.85.1 已通过现有 OpenCode Go 路线完成真实流式聊天，并通过 `create_text_file` 完成一次受限工具闭环；本任务直接复用这条路线。
- `src/chat/pet-chat-presence-feedback-router.ts` 已把聊天开始映射为 `thinking`，并在首个文本增量、完成、失败或取消时结束；当前每轮最多启动一次，工具执行后不能再次进入 thinking。
- `ai.presence.thinking` 已默认绑定 `feedback-thinking`，默认套组已有可显示素材。因此 thinking 不是新增素材任务，而是扩展生命周期状态机并重新验收。
- Runtime 已有 `working` 模式和动作组，但目前主要由手工菜单的 `toggle-working` 驱动。toggle 不能作为 agent 生命周期协议：重复、迟到或乱序事件会把状态翻转到错误方向。
- `PetActionIntent`、`pet-action-suggested`、动作 allowlist、触发绑定和 Runtime adapter 已存在；assistant emoji 路线可用。Pi 的结构化 `suggest_pet_action` 尚未接入，且通用 provider-native action tool policy 仍默认关闭。
- 聊天窗口中的 companion stage ready 时由内嵌 Runtime 表现；stage 不可用时才转发给主桌宠 Runtime。本实验必须验证同一信号只由当前 active surface 消费一次。

## 实验边界

### 包含

- 当前锁定的 Pi 版本、OpenCode Go 路线和现有开发凭据读取方式。
- 纯聊天、单个工作工具、多个工作工具、结构化动作建议、emoji fallback。
- initial thinking、工具执行中的 working、工具完成后的 thinking、最终 expression 和 idle 清理。
- 失败、取消、窗口关闭、套组切换、重复 / 迟到事件、禁用 / 重绑 / 缺失动作组。
- fixture 自动化、真实 Tauri 窗口视觉验收和少量真实 provider smoke。

### 不包含

- ACP 接入或 ACP action extension。
- 新 provider、新凭据 UI、OAuth、token refresh 或凭据迁移。
- 扩大文件工具目录、覆盖 / 删除权限、终端或任意系统工具。
- 让模型生成动作资源、任意动作 ID 或绕过现有 dispatcher / trigger binding。
- 重做聊天窗口布局、动作编辑器或桌宠素材。
- 把 Pi 设为发布默认值、修改正式发布设置或新增数据库迁移。

## 目标状态机

### 标准序列

| 场景 | 必须观察到的顺序 |
| --- | --- |
| 纯聊天 | `idle -> thinking -> expression? -> idle` |
| 单工作工具 | `idle -> thinking -> working -> thinking -> expression? -> idle` |
| 多工作工具 | `idle -> thinking -> working -> thinking -> working -> thinking -> expression? -> idle` |
| 工作工具失败后模型继续回复 | `idle -> thinking -> working -> thinking -> expression? -> idle` |
| 任一阶段取消 / 失败 | `当前 presence -> cleanup -> idle`，之后无迟到动作 |

`expression?` 表示模型可能合理地选择 neutral / 无动作；确定性 fixture 和指定 live prompt 必须要求一个明确表情，所以这些验收场景中 expression 不是可选项。

### 各状态的产品语义

- `thinking`：z-pet 的本地等待 / 组织回复表现，不等同于 provider 的私有 reasoning token。请求被本地接受后立即开始，不等待网络事件。
- `working`：Pi 正在执行会产生外部效果或读取结果的业务工具。本实验中只有 `create_text_file` 属于 working；`suggest_pet_action` 是表现意图，不得令桌宠进入 working。
- `expression`：对本轮对话语义的短暂回应。它来自受控 `PetActionIntent`，不得直接执行 provider 原始 tool payload。
- `idle`：本轮全部 presence lease 已释放，短表情自然结束后的稳定状态。

### 转换规则

1. 本地接受用户轮次时启动 thinking；同一 `conversationId + messageId` 的重复 started 事件幂等。
2. 首个工作工具开始前先结束 thinking，再启动 working。
3. 用 `executionId` 集合而不是布尔 toggle 追踪执行。只要仍有工作工具 active，就保持 working；重复 started / ended 不改变正确状态。
4. 最后一个工作工具结束后，如果本轮仍 active 且尚未进入终态，则结束 working 并重新启动 thinking。一次轮次允许多次 thinking 周期。
5. 首个可见文本增量结束当前 thinking；后续文本增量不重复结束。
6. 合法结构化动作建议优先于同一回复中的 emoji fallback；一轮最多派发一次最终 expression，不能连续播放两个等价表情。
7. expression 在 thinking / working 仍 active 时进入本轮队列；高优先级 presence 结束后才允许播放。动作建议不能中断真实工具反馈。
8. `chat-completed`、`chat-cancelled`、`chat-failed`、窗口关闭、会话替换和 active suite 替换必须释放本轮全部 presence lease。取消 / 失败后丢弃尚未派发的 expression。
9. 迟到的 delta、execution end、action suggestion 或 completed 只能按 round identity 被忽略，不能影响下一轮。
10. 实验从 idle 开始并必须回到 idle。实现不能调用 `toggle-working`；手工 working 与聊天 presence 的长期并存 / 恢复策略不在本实验内扩大，但不得因重复生命周期事件误翻转手工状态。

## 应用级事件契约

Pi / provider 原始事件不能直接穿透到聊天 UI 或 Runtime。实现时在 native transport / AI Gateway 边界增加 provider-neutral 的工作执行事件，建议固定为：

```ts
type AiChatExecutionStartedEvent = {
  type: "chat-execution-started"
  conversationId: string
  messageId: string
  executionId: string
  category: "work"
}

type AiChatExecutionEndedEvent = {
  type: "chat-execution-ended"
  conversationId: string
  messageId: string
  executionId: string
  category: "work"
  outcome: "succeeded" | "failed" | "cancelled"
}
```

约束：

- 前端事件不包含 provider 名称、工具参数、工具结果、文件名、路径、prompt、凭据或原始错误。
- `executionId` 只用于一轮内配对和去重，不作为跨会话业务 ID。
- native 侧可由已经拦截的 `tool-call` / `tool-result` 生成 execution lifecycle；不要求 UI 理解 Pi Agent Core 的私有事件名。
- `suggest_pet_action` 转换为现有 `pet-action-suggested`，不生成 `chat-execution-started`，也不直接下发 Runtime command。
- 如果 Pi JSONL 增加事件类型或工具类型，必须同步升级 protocol version、worker 输入输出校验、bundled manifest 和 fixture；旧版本必须 fail closed，不能静默猜测。
- native diagnostics 只记录 backend、request / round 低敏 ID、executionId、category、state、outcome 和耗时，不记录工具参数、回复正文或 secret。

## 动作与门控契约

### Thinking

- 继续使用 trigger token `ai.presence.thinking` 和默认动作组 `feedback-thinking`。
- 将当前“每轮最多开始一次”改成“同一时刻最多一个 thinking lease，但一轮可多次开始 / 结束”。
- trigger 被设为 `null` 或绑定动作组不可用时，记录受控 rejected / unavailable 结果；聊天本身继续。

### Working

- 新增 trigger token `ai.presence.working`，默认绑定现有动作组 `working`。
- Runtime adapter 只使用明确的 `play-action-group` / `stop-action-group`，并以 action token + action group ID 匹配停止；禁止调用 `toggle-working`。
- working trigger 禁用、重绑或素材缺失时，工具仍正常执行并返回；表现失败不能变成工具失败。
- 实现需要保证停止旧绑定不会误停刚切换套组后的新动作。

### Expression

- 为 Pi 增加受控语义工具 `suggest_pet_action`。参数只能形成现有 schemaVersion 1 `PetActionIntent` 所允许的 action token / emotion / intensity 等字段；未知字段、未知 action token 和超预算 payload 必须拒绝。
- worker 只提出建议并取得固定、脱敏的 accepted / rejected 结果；实际动作仍由 z-pet dispatcher、suite trigger binding 和 Runtime 执行。
- `source` 固定为 `llm-tool-call`，`reason` 固定为 `assistant-reply`，conversation / suite identity 由宿主补齐，不信任模型填写。
- 通用 provider-native tool policy 继续保持默认关闭。本实验新增 Pi debug 专用门控 `--pi-pet-feedback`，对应 native 环境只在 debug、Pi backend、`pet-chat` owner 三者满足时生效。
- emoji 保留为无结构化建议时的 fallback；合法 structured intent 和 emoji 同时出现时只执行 structured intent。

## 实施切片

### Slice 0：基线与隔离

- [x] 记录 commit、macOS、WebView、Node、Pi SDK、route、model、窗口尺寸和 DPR。
- [x] preflight 检查 Node 满足 Pi 最低版本、1420 端口、已有 z-pet / Pi worker 和开发凭据引用；不得主动终止或接管用户已有实例。
- [x] 先运行现有 thinking、action dispatcher、Pi protocol、文件工具与取消测试，保留基线结果。
- [x] 准备确定性 fixture 模式；机器测试用受控事件序列验证 presence，不在产品代码加入固定长 sleep。

### Slice 1：工作执行事件

- [x] 扩展 `AiChatEvent` 和构造 / 校验函数，加入上述 execution started / ended 事件。
- [x] native Pi transport 从受控工作工具生命周期产生事件；异常、取消和 worker 退出补齐唯一终态。
- [x] worker / protocol 同步升级到 v3，并更新 manifest、严格 parser、frame budget、顺序校验和 fixture。
- [x] 不把 raw Pi event、tool arguments 或 result 暴露给 WebView。

### Slice 2：presence 状态机与 Runtime

- [x] 将 presence router 改成 round-scoped reducer：追踪当前轮次、thinking lease、active work execution IDs 和 queued expression。
- [x] 新增 working presence signal、`ai.presence.working` trigger binding 和 Runtime adapter。
- [x] 明确优先级 `working > thinking > expression > idle`；每次转换先结束旧 presence，再开始新 presence。
- [x] stage / main surface 仲裁只允许一个 active consumer；窗口关闭和 suite 切换释放旧动作。
- [x] adapter 的 accepted / rejected / ignored 结果进入现有低敏可观测链路。

### Slice 3：Pi 结构化表情

- [x] 在 `--pi-pet-feedback` 门控下向 Pi 注册 `suggest_pet_action`，并向模型提供当前允许的固定语义范围。
- [x] native / gateway 将合法建议规范化为 `PetActionIntent`，由宿主补齐 conversationId 与 suiteId。
- [x] 实现 structured-over-emoji 单轮仲裁和 presence 结束后的 expression flush。
- [x] 动作工具拒绝、缺少绑定或动作不可用只影响表现，不应令聊天失败。

### Slice 4：确定性自动化

- [x] 为下方矩阵补齐 worker、Rust transport、Gateway、presence reducer、Runtime adapter 和 chat surface 测试。
- [x] fixture 使用确定性事件 / barrier 控制初始 thinking、工作执行、工具后 thinking、expression 和取消窗口。
- [x] 断言事件顺序和最终状态，不用视频或模型自然语言替代机器断言。

### Slice 5：真实桌面实验

- [x] 真实 Tauri `pet-chat` 窗口验收按实际执行路径关闭：手册第 3 节的 fixture 桌面视觉矩阵未单独重跑，由 D01-D18 机器确定性验收、浏览器 DOM 确定性复现（真实 mountPetChatApp / adapter / Runtime）与真实 Pi / Tauri 成功、失败两轮共同替代；2026-09-15 维护者确认接受。
- [x] 真实工作实验只复用现有受限 `create_text_file`；唯一文件名、固定短内容、不覆盖、不删除。
- [x] 用 Accessibility tree、WebView 低敏 trace、Runtime 状态 / action group、文件读回和截图交叉证明；不凭模型回复自称完成。
- [x] 退出测试实例并按 PID 确认无遗留 Pi worker；保留用户已有实例和测试证明文件。

### Slice 6：收尾

- [x] 运行仓库完整门禁，记录准确通过数和环境限制。
- [x] 回填长期 AI 架构文档中的 execution lifecycle、Pi action intent 和 active surface 规则。
- [x] 本任务已依次进入 doing、verifying 并同步任务索引 / 实验记录；2026-09-15 维护者确认后归档至 done。
- [x] 根据结论另建 [ZP-2026-0036](../invalid/ZP-2026-0036-pi-provider-credential-productization.md)；provider / credential 产品化不在本任务顺带实现（2026-09-16 更正重复编号）。

## 自动化测试矩阵

| ID | 输入 / 注入 | 机器断言 |
| --- | --- | --- |
| D01 | 纯文本 fixture | thinking 启动一次，首 delta 前结束，终态 idle |
| D02 | 单工作工具 | `thinking -> working -> thinking` 顺序正确，工具结果后才继续回复 |
| D03 | 两个串行工作工具 | 两段 working / post-tool thinking，executionId 各自配对 |
| D04 | 两个重叠 executionId | 第一个 ended 不结束 working，最后一个 ended 后才重新 thinking |
| D05 | `suggest_pet_action(expression-happy)` | 不进入 working，只产生一次合法 `PetActionIntent` 和一次 expression |
| D06 | 同一回复 structured + happy emoji | structured 胜出，只执行一个表情 |
| D07 | 无 structured、回复含 emoji | emoji fallback 正常执行一次 |
| D08 | 初始 thinking 期间取消 | thinking 停止、唯一 cancelled、无迟到文字 / 动作 / 工具 |
| D09 | working 期间取消 | working 停止、工具遵守既有取消语义、无 post-cancel expression |
| D10 | 工具返回失败后继续 | working 正常结束、重新 thinking、聊天可完成 |
| D11 | provider / worker 失败 | 全部 lease 清理、错误可恢复、下一轮可成功 |
| D12 | duplicate / out-of-order / late events | reducer 幂等，旧轮次不能改变新轮次状态 |
| D13 | thinking / working trigger 为 null | 聊天与工具成功，表现记录 rejected，不 fallback 到任意动作 |
| D14 | trigger 重绑 / 目标动作缺失 | 使用当前绑定或受控 unavailable，不播放旧套组动作 |
| D15 | chat stage ready / unavailable | ready 时只在 stage 播放；unavailable 时只在 main 播放 |
| D16 | 窗口关闭 / suite 切换 | 旧 surface / 旧套组动作停止，无迟到重启 |
| D17 | action payload 未知字段 / action / 超预算 | fail closed，不执行 Runtime，不泄露 payload |
| D18 | 非 Pi、非 debug 或错误 owner | `--pi-pet-feedback` 能力不可用，原聊天路径不回归 |

至少覆盖以下测试位置；实现可在保持职责清晰时拆分文件：

- `ops/pi/*.test.mjs`：SDK tool 生命周期、协议 shape、取消和 action tool。
- `src-tauri/src/commands/ai/pi_transport/tests.rs` 及 streaming tests：严格协议、事件桥接、唯一终态、脱敏。
- `src/ai/*.test.ts`：execution 事件和 `PetActionIntent` 规范化 / 仲裁。
- `src/chat/pet-chat-presence-feedback-router.test.ts`：完整 reducer 状态矩阵。
- `src/chat/pet-chat-action-runtime-adapter.test.ts`：trigger binding、play / stop、禁用与缺失。
- chat stage / lifecycle tests：active surface、关闭、套组切换和迟到事件。

## 实验执行手册

### 1. Preflight

```bash
node --version
npm install
npm run build:pi
lsof -nP -iTCP:1420 -sTCP:LISTEN
pgrep -af 'z-pet|ops/pi/worker.mjs' || true
```

`npm run build:pi` 会验证并生成开发所需的锁定 Pi worker；安装包的资源与 Node 探测另按 `ops/pi/README.md` 使用 `node ops/pi/check-installed-runtime.mjs --app <absolute-app-path> --node <absolute-node-path>`，不把安装包检查伪装成普通 npm script。若 1420 或 z-pet 已由用户实例占用，不得直接结束；改用 ZP-2026-0023 提供的隔离 Harness，或请维护者先退出原实例。不得在命令、日志或截图中打印凭据。

### 2. 自动化门禁

先运行改动相关测试，再运行提交门禁：

```bash
npx vitest run src/chat/pet-chat-presence-feedback-router.test.ts src/chat/pet-chat-action-runtime-adapter.test.ts src/ai/ai-chat-events.test.ts
npx vitest run ops/pi/*.test.mjs
cargo test --manifest-path src-tauri/Cargo.toml --lib
npm test -- --reporter=dot
npm run build
npm run docs:check
npm run check:submodules
git diff --check
```

如果机器负载或外部 provider 造成失败，记录命令、退出码、失败测试名和环境事实；不得删测试、放宽断言或把未完成运行写成通过。

### 3. 确定性桌面视觉链路

使用实现后的 fixture / Harness 单命令入口运行 D01、D02、D05、D08、D09、D11、D15 和 D16。若 ZP-2026-0023 尚未实现完整入口，可以先使用本任务落地的 debug fixture 启动参数，但必须满足独立 PID、独立数据目录和不接管 1420 的隔离契约。

每个场景记录：

- app PID、worker PID、窗口 label、logical size、DPR。
- `conversationId + messageId` 的脱敏别名、executionId、事件相对时间。
- 每次 presence start / end、Runtime command、action group ID 与 dispatch result。
- 终态、取消后观察窗口、残留进程检查。
- 必要截图 / 录屏的本地 artifact 路径；视觉文件不提交 Git。

视觉判定必须能看清：thinking 素材确实出现；working 与 thinking 有明显切换且不闪回；工具后 thinking 会重新出现；expression 不被 working 覆盖；最后没有卡在任何反馈态。动作组图片相同或用户重绑导致肉眼不可区分时，以 Runtime action group 和事件证据为准，并把素材问题单独记录。

### 4. 真实 Pi smoke

启动目标命令：

```bash
npm run dev:pet:pi -- --open-chat --pi-file-tools --pi-pet-feedback
```

依次执行，真实 provider 请求总数控制在 4 次以内：

1. 纯聊天：`请用一句简短中文回答 2+2 的结果，并在语气合适时选择一个开心表情。`
2. 工作 + 表情：`请创建 pi-feedback-<timestamp>.txt，内容严格为 PI-FEEDBACK-<token>。完成后调用桌宠动作建议选择 expression-happy，再用一句话告诉我结果。`
3. 工具失败：再次请求创建同名文件；确认 working 结束、模型能解释拒绝、最终仍回 idle。
4. 取消：使用唯一新文件名发起创建请求，在 working 可见时点击停止；如果真实模型过快导致无法稳定命中，记录为 live 未覆盖并以确定性 D09 为事实证据，不循环消耗额度重试。

真实 smoke 的通过证据必须同时包含：

- 聊天窗口产生真实增量和唯一终态。
- diagnostics 中 lifecycle 顺序与同一轮次匹配。
- Runtime 记录显示预期 trigger / action group 被 play / stop。
- 成功场景的受限文件实际存在且内容、权限符合 ZP-2026-0021；失败 / 取消场景符合其既有语义。
- action suggestion 经 dispatcher accepted / fallback / rejected，而不是 worker 直接执行动作。
- app 退出后无本次 Pi worker 残留。

## 验收标准

- [x] D01-D18 确定性机器验收全部通过；非确定性的 live D09 不作为唯一取消证据。
- [x] 真实 Tauri 窗口至少完成一次 `thinking -> working -> thinking -> expression -> idle`，并有事件、Runtime、文件系统和视觉四类交叉证据。
- [x] 纯聊天能稳定表现 thinking；首个 delta、完成、失败和取消均不会遗留 thinking。
- [x] 每个工作工具有唯一 started / ended；多工具、失败、取消、重复和迟到事件不会令 working 卡死或错误翻转。
- [x] 工具完成后 thinking 可以在同一轮重新激活，不受旧的“每轮一次”去重限制。
- [x] `suggest_pet_action` 不触发 working，只能产生受控 `PetActionIntent`；structured 与 emoji 不会造成双表情。
- [x] trigger 禁用、重绑、动作缺失和 suite 切换都 fail soft；聊天 / 工具事实结果不被表现层故障改变。
- [x] companion stage 与主桌宠不会重复播放；窗口关闭、会话替换和取消后无迟到动作。
- [x] 非 Pi、非 debug、非 `pet-chat` owner 和未传 `--pi-pet-feedback` 时，新能力不可用且原聊天路径无回归。
- [x] 自动化 diagnostics 与事件 contract 不包含凭据、prompt 全文、tool arguments / result、文件绝对路径或 provider raw body；当前无新增截图或数据库字段。
- [x] `npm test`、Rust lib tests、`npm run build`、`npm run docs:check`、`npm run check:submodules` 和 `git diff --check` 通过。

## 证据记录模板

任务进入 verifying 后，在本文追加如下记录，不另建平行状态文档：

```text
日期 / commit:
系统 / WebView / DPR:
Node / Pi SDK:
backend / route / model:
启动参数（不含 secret）:
场景 ID:
round alias:
事件相对时间线:
Runtime action groups 与 dispatch results:
文件事实（若适用）:
取消后观察时长 / worker 回收:
截图或录屏本地路径:
自动化命令与通过数:
异常、外部故障与未覆盖项:
结论: pass / fail / needs-human
```

### 2026-09-14 自动化与真实传输证据

- 日期 / commit：2026-09-14；实现基线 HEAD `94f9fbd3`，分支 `codex/interaction-blueprint-polish-v3`，证据来自包含本实验改动的工作树。
- 系统：macOS 26.6.2（25G83），arm64。初次 preflight 时用户 `tauri dev` 占用 1420，未接管该实例；用户随后退出，实验实例已成功启动且主桌宠窗口非空，但交互场景在本次提交前暂停，WebView、聊天窗尺寸和 DPR 仍待最终记录。
- Node / Pi SDK：默认 Node 22.15.0 不满足 Pi 最低 22.19.0；真实 Pi 子进程显式使用 Node 24.20.0。Pi SDK 0.85.1，resource manifest schema 1 / protocol 3，支持 Node 22 / 24。
- backend / route / model：Pi backend，既有 OpenCode Go adapter 路线；真实 transport smoke 覆盖 `deepseek-flash` 与 `kimi-k3`。凭据仅通过已有安全引用读取，检查和日志未打印引用内容或 secret。
- 门控：`--pi-pet-feedback` 只在 debug + macOS + Pi backend + `pet-chat` owner 同时满足时注册动作能力；普通启动会清除此环境能力。
- 机器事件事实：D01-D18 全部通过。pure、串行和重叠 execution、工具失败后继续、取消、重复 / 迟到、structured-over-emoji、trigger 禁用 / 重绑、stage / main 仲裁、窗口 / suite 清理以及错误 owner fail-closed 都有确定性断言。
- Runtime 事实：默认 `ai.presence.thinking -> feedback-thinking`、`ai.presence.working -> working`；adapter 使用明确 play / stop 并保存开轮时绑定，停止旧 lease 不会命中新套组动作。表现 rejected / unavailable 不改变聊天或工具事实结果。
- 文件事实：本轮没有在用户目录执行新的桌面文件 smoke；文件 broker 的只创建、不覆盖、边界和取消语义由既有 ZP-2026-0021 与本轮 Rust / Pi fixture 回归覆盖。
- 真实传输：忽略测试 `live_pi_opencode_go_chat` 使用 Node 24.20.0 完成 3 次真实 provider 请求并通过；`deepseek-flash` 的 ready / first / total 为约 110 / 2258 / 2309 ms，`kimi-k3` 为约 108 / 4244 / 4806 ms，峰值 RSS 约 60 MiB。
- 进程回收：真实传输测试完成后没有 Pi worker 残留。preflight 发现用户现有 `tauri dev` PID 31152、Vite PID 31303 和 z-pet PID 87034，均保留未终止。
- 截图 / 录屏：当前只完成主桌宠非空的临时视觉检查，未保留 Git artifact；完整聊天生命周期截图 / 录屏仍待继续。ZP-2026-0023 隔离 Harness 尚在 ready。
- 自动化：`npm test -- --reporter=dot` 通过 202 files / 2047 tests；Pi 定向测试通过 5 files / 60 tests；Rust lib tests 通过 199、ignored 2；Pi streaming 定向测试通过 7；`npm run build`、`npm run build:pi`、`npm run docs:check`、`npm run check:submodules` 和 `cargo fmt --check` 通过。
- 门禁：提交前已清理纳入同一提交的 README 尾部空行，全树 `git diff --check` 通过。
- 初次验收未覆盖：修复前尚无当前实现的真实 Tauri 窗口 `thinking -> working -> thinking -> expression -> idle` 视觉、Accessibility、Runtime 和文件系统四类交叉证据；该缺口已由 2026-09-15 复验补齐。
- 结论：`needs-human`。事件模型、Pi protocol、动作裁决和 Runtime adapter 的机器验收通过；任务保持 verifying，本次提交推送后继续完成桌面验收。

### 2026-09-14 本机 Tauri 实机验收（HEAD `de80f93d`）

- 结论：`fail`。真实链路的事件、Runtime 和文件事实均正确，但工具执行仅 36 ms，Runtime 的 `working` 从 play 到 stop 约 35 ms，无法形成任务要求的“working 与 thinking 有明显切换”。失败定位在桌宠表现层的 working 可观察时长 / presence 协调，不在 Pi 生命周期可观测性、应用事件模型、动作裁决或文件工具事实层。任务由 verifying 退回 doing。
- 环境：macOS 26.6.2（25G83），arm64；WebKit 21624；调试应用 `com.qzq.zpet` 0.1.0；app PID 24812；窗口 label `pet-chat`，标题 `z-pet Chat`，截图像素 1040 x 641、内容 logical size 约 1040 x 640；主显示器 3840 x 2160、系统 `UI Looks like` 1920 x 1080，据此推断显示缩放为 2，未单独测量 WebView DPR。视觉截图仅保留在本次 Codex 任务内，没有写入 Git。
- 运行时：Node 24.19.0；Pi SDK 0.85.1；runtime manifest schema 1 / protocol 3；`ZPET_AI_BACKEND=pi`、文件工具与桌宠反馈 debug 门控均启用；route 为 OpenCode Go `openai-compatible + openai-chat-completions`，model 为 `deepseek-flash`。
- 凭据预检：从 `mba` 的旧 z-pet provider ref 取得的 key 已失效，首轮得到 HTTP 401 `invalid-credential`；聊天库仅保存脱敏的 provider / model / apiFormat / `z-pet-local-file` / status / failure stage。随后按私人事实源改用 `mba` 当前 OpenCode Go auth record，专用 Go endpoint 探测为 HTTP 200 且 `cost: "0"`，本机凭据目录 / 文件权限保持 0700 / 0600，未输出 secret。
- 请求预算：实际发起 3 个应用轮次（1 次 401、纯聊天成功、工作工具成功），另有 2 次连接探测尝试，其中一次在请求后因本地脚本收尾失败未记录响应，一次记录 HTTP 200 / cost 0。已超出原定 4 次预算；应用轮次也不能等同于 HTTP 调用数（工具后续轮可能再次调用 provider）。因此停止继续发送同名失败请求和 working 取消请求；D10 / D09 仅有既有确定性机器测试证据，后续修复复验另行记录调用预算。
- R1（pure，round `session-1/message-1`）：14:03:47.837Z chat started；14:03:47.843Z Runtime accepted `feedback-thinking`；14:03:51.850Z 收到结构化 `expression-happy`；14:03:53.615Z 首个可见 delta；14:03:53.689Z 唯一 completed；14:03:53.693Z dispatcher accepted `allowlisted-action`；14:03:53.694Z Runtime accepted `expression-happy`。聊天库实际回复为一句中文 `2+2=4`，动作表只有一次 `expression-happy` suggestion。
- R2（work，round `session-1/message-4`，execution `execution-1`）：以用户消息落库 14:09:52.124Z 为 t0；t+3.227s execution started，先结束 `feedback-thinking` 再 accepted play `working`；t+3.263s execution ended / succeeded，accepted stop `working` 并重新 accepted play `feedback-thinking`；t+3.268s 收到结构化 `expression-happy`；t+5.079s 首 delta 结束 thinking；t+5.238s 唯一 completed；t+5.244s dispatcher 与 Runtime accepted `expression-happy`。active surface 全程为 `pet-chat`，没有 main surface 双播。
- 文件事实：`~/Desktop/z-pet-pi-test/pi-feedback-20260914-2206.txt` 实际存在；内容严格为 `PI-FEEDBACK-ZP24-2206`，21 bytes，普通文件权限 0600，SHA-256 `2accb6209c5bfdeddf3971083e5da417fedb5337ab76501d91fa627a63dd9bd5`。测试文件按任务约定保留，没有覆盖或删除。
- 视觉 / Accessibility：基线桌宠、R1 / R2 的托腮 thinking、流式停止按钮和最终 idle 均非空、无重叠或裁切；R2 请求完成后停止按钮消失、输入恢复。真实文件工具在 14:09:55.351Z 到 14:09:55.387Z 之间完成，Runtime working 从 play 到 stop 约 35 ms，Accessibility / 单帧截图未能稳定捕获 working；短 expression 也未取得独立帧。因此不能用 Runtime trace 冒充通过视觉标准。
- 清理：14:24:20Z 退出本次 app；PID 24812 已消失，未发现 `Resources/pi/worker.mjs`、`ops/pi/worker.mjs` 或 1420 listener 残留。此前用户实例未被接管或终止。
- 最小修复方向：为 working 增加与现有 700 ms thinking 可见性控制器同类的有界最短可见期，并序列化 tool end 后的 thinking / expression flush；不得延迟文件工具事实完成、复用 `toggle-working` 或以测试固定长 sleep 掩盖竞态。修复后至少复跑 R2，取得 working 与 post-tool thinking 的独立视觉帧，再把任务送回 verifying。

### 2026-09-14 working 可见期修复（基于 `2ecaf7f2`）

- 用户要求先提交验收记录再修复；记录已提交为 `2ecaf7f2`，本节对应后续工作区修复。
- 实现：新增 `pet-chat-feedback-presentation.ts`，在聊天事件 reducer 与 surface dispatch 之间安排可中断的表现队列。working 至少保留标准翻面 680 ms + 稳定画面 700 ms（合计 1380 ms），工具后的 thinking 若很快结束也保留同样预算，再按顺序释放最终表情。翻面时长复用 Runtime 常量，避免动画刚结束就切走。工具结束、文本增量、聊天 completed 和持久化不等待这个队列；文件工具与 Pi 协议未改动。
- 取消 / 失败 / 新轮次立即唤醒等待并使旧队列失效；套组切换、`dispose`、`pagehide` 同样清理。清理以实际已派发 presence 为准，覆盖“工具事实已结束且首段文本已到达，但 working 仍在最短可见期”的窗口。跨窗口 fallback 的发送回执也纳入顺序等待。
- 新增 12 项回归，并加强既有顺序用例：36 ms 短工具、长工具不增加等待、working 后 thinking / expression 排序、失败 / 取消 / supersede、start 尚未返回时切轮、post-tool thinking 时 dispose、dispatch 抛错、聊天文本先于视觉队列完成，以及 cancel / suite / dispose / pagehide 的应用接线。最终 `npm test -- --reporter=dot` 为 203 files / 2059 tests passed（23:05，本机时间），`npm run build`（build:pi / tsc / vite）通过。
- 浏览器确定性复现：`http://localhost:1420/?view=chat`，ego-browser 任务空间 28，1040 x 640、DPR 2；注入受控 responder，仍使用真实 `mountPetChatApp`、companion stage、adapter 与 Runtime。首次记录的 execution start / end 为 14:57:28.128Z / .166Z（38 ms）；Runtime working 为 14:57:28.131Z 到 .833Z（702 ms），随后 thinking 到 14:57:29.535Z（702 ms），expression-happy 在 .537Z accepted。该复现不调用 provider，也不创建文件。
- 翻面反例：下一次 DOM 采样发现 700 ms 总时长中有 680 ms 是标准翻面，稳定工作画面只剩约 20 ms。因此最终实现改为 1380 ms；上述 702 ms 记录仅说明第一版调度顺序，不代表最终可见性通过。1040 x 640 和 390 x 844、DPR 2 的 DOM 度量均无页面溢出、缺失图片，窄视口输入框为 x=29 / y=686 / width=332 / height=52；截图接口失败，未做像素级外观判定。
- 最终 DOM / Runtime 复验：15:05:16.142Z execution started、.179Z ended（37 ms）；working accepted .144Z，15:05:17.530Z stop（1386 ms）；thinking .531Z start、15:05:18.915Z stop（1384 ms），expression-happy .917Z accepted。25 ms DOM 采样中，working 翻面结束到下次切换为 700 ms，post-tool thinking 的对应间隔为 699 ms；表情随后播放并自然回 idle，14 秒观察末尾无活动反馈。最终桌面尺寸 1040 x 640 / DPR 2，无页面溢出、最终缺失图片 0；working 素材首次请求约 25 ms 后完成加载，在翻面结束前已可用。本机证据为 `/tmp/zpet-feedback-qa.I28RmK/1380-desktop-evidence.json`，不提交截图或测试页面。
- 清理：本轮启动的调试 app PID 46152 已退出，无该进程或 Pi worker 残留；此前成功创建的文件与本机凭据保持原样。
- 交付检查：最终 `npm run tauri:build -- --debug --bundles app` 通过，调试应用已更新到最终修复；`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。浏览器任务空间已关闭，本轮 Vite 已停止，1420 无 listener。修复保留在当前分支工作区，尚未另行提交或推送。

### 2026-09-15 真实 Pi / Tauri 复验补充

- 成功轮 `session-1/message-8`：真实 OpenCode Go `deepseek-flash`，`execution-1` 在 `15:30:11.915Z` started、`15:30:11.926Z` ended（11 ms，provider tool 事实成功）；Runtime `working` accepted `15:30:11.917Z`，stop `15:30:13.299Z`（约 1382 ms），随后 post-tool `feedback-thinking` accepted `15:30:13.300Z`，stop `15:30:14.683Z`（约 1383 ms），`expression-happy` accepted `15:30:14.684Z`。聊天 `completed` 为 `15:30:13.896Z`，表现队列没有阻塞文本终态。
- 成功轮视觉帧：原生窗口连续采帧中分别观察到托腮 `feedback-thinking`、坐桌前 `working`、工具后托腮 `feedback-thinking`、表情后 idle；窗口为 1040 x 640 logical、DPR 2，截图无重叠 / 裁切。采帧期间没有切换到 main surface。关键帧保存在本地临时验收目录，未写入 Git。
- 成功文件：`~/Desktop/z-pet-pi-test/pi-feedback-20260914-2318.txt` 存在，21 bytes，权限 `0600`，SHA-256 `f8bac718344aa4791d8111ad98acd82e21f072107f5da7917d6af98ad953b938`，内容严格为 `PI-FEEDBACK-ZP24-2318`。
- 失败轮 `session-1/message-10`：同名创建在 `15:49:27.054Z` started、`15:49:27.115Z` ended，outcome `failed`；Runtime `working` accepted `15:49:27.056Z`，stop `15:49:28.438Z`，post-tool thinking accepted `15:49:28.440Z`，stop `15:49:29.821Z`，随后 expression accepted `15:49:29.822Z`，聊天 `completed` `15:49:29.039Z`。UI 最终如实显示“文件已存在、未改名未重试”，输入恢复可用，桌宠回 idle。
- 失败文件不变性：同名文件仍为 21 bytes / `0600`，SHA-256 仍为 `f8bac718344aa4791d8111ad98acd82e21f072107f5da7917d6af98ad953b938`；未覆盖、未重命名、未创建第二份文件。两轮 trace 均只含脱敏 lifecycle / Runtime 摘要。
- 进程清理：本次调试 app 主进程随后退出，未发现 `Resources/pi/worker.mjs`、`ops/pi/worker.mjs` 残留；本轮没有新增 provider 重试。
- 结论：本任务的真实 Tauri 成功链路和失败恢复链路均通过；确定性 D01-D18、自动化门禁、真实 provider、文件事实和视觉交叉证据齐全。取消场景仍以既有确定性 D09 为主证据，未为追求命中快工具取消而重复消耗 provider 预算。任务可从 `doing` 移入 `verifying`，待维护者确认后再归档长期架构回填。
- 验证限制：本会话原生窗口控制接口不可用；ego-browser 的 `Page.captureScreenshot`（含默认 helper 和 fromSurface=false）均超时。修复后的真实 Pi / Tauri R2 尚未重跑，没有取得 working / post-tool thinking 的独立视觉帧，不能据上述 Runtime 记录勾选完整实机验收。任务继续保留 doing；后续优先复跑 R2，再补 live 失败 / 取消（快工具取消以确定性用例为事实源）。本轮新增 provider 请求为 0。

### 2026-09-15 维护者确认与归档

- 维护者（qzq）确认验收，任务归档。确认要点：
- 取消场景接受确定性 D01-D18（含 D09）作为唯一事实源，live working 取消按执行手册豁免条款不再补测；真实工具执行仅 11-38 ms，live 命中“工具执行中取消”在结构上不可行，与预算无关。
- 接受原生窗口连续采帧的视觉证据形式：关键帧仅存本机临时验收目录，不入 Git（符合规范）。
- 知悉首轮实机验收的请求预算超支（3 应用轮次 + 2 次连接探测）与旧 provider key 401 后换用 OpenCode Go auth record 的既有记录，不构成否决。
- 长期结论：Pi 生命周期只提供事实信号，桌宠表现语义仍由 z-pet 拥有。execution lifecycle、Pi action intent、presence 表现队列与 active surface 规则已回填 ai-chat-runtime-events、ai-pet-action-intents、companion-chat-framework 与 pi-execution-layer 四份架构文档。
- 后续 provider / 凭据产品化由 [ZP-2026-0036](../invalid/ZP-2026-0036-pi-provider-credential-productization.md) 承接。

## 风险与回滚

- 模型是否主动调用动作工具具有随机性，所以确定性 fixture 是功能验收事实源，真实 provider 只证明链路未脱节。
- working 与 thinking 快速切换可能造成肉眼闪烁；应由 presence controller 的可观察时长 / lease 协调处理，不能阻塞工具执行或依赖固定长 sleep。
- 当前 working 还承担手工模式语义。本实验只增加明确 start / stop 的聊天 presence，不复用 toggle；若发现长期状态恢复冲突，先关闭 working 视觉门控并单独设计 Runtime overlay，而不是扩大本任务。
- structured action 可能与文本 emoji 重复；单轮仲裁必须在进入 Runtime 前完成，不能依赖动作冷却碰巧吞掉第二次请求。
- 关闭 `--pi-pet-feedback` 即回退 Pi 结构化表情与 working lifecycle；thinking 和 emoji 保持现有路径。回滚不改数据库、不删除用户数据，也不自动清理已成功创建的测试文件。
- 任何 provider 凭据、文件权限、Tauri capability 或正式发布设置的扩大都超出本文授权，必须单独 PR 并等待维护者确认。

## 长期结论回填

完成后按实际实现更新：

- `docs/architecture/ai/pi-execution-layer.done.md`
- `docs/architecture/ai/ai-chat-runtime-events.done.md`
- `docs/architecture/ai/ai-pet-action-intents.done.md`
- `docs/architecture/ai/companion-chat-framework.done.md`

若实验通过，归档时明确记录“Pi 生命周期只提供事实信号，桌宠表现语义仍由 z-pet 拥有”；若失败，记录最小反例和下一步设计约束，不能只记录 provider 一次未调用工具。
