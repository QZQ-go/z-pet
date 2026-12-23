ID: ZP-2026-0222
Kind: feature
Priority: P1
Title: 启用 Pi 原生 compact() 模型摘要，确定性摘录作失败兜底
Created: 2026-12-23
Updated: 2026-12-23
Depends-On: ZP-2026-0221
Related: ZP-2026-0220, ZP-2026-0018, docs/material/reports/session-compaction-benchmark-research-2026-12-23.md

# 启用 Pi 原生 compact() 模型摘要，确定性摘录作失败兜底

## 当前交接摘要

实现、回环测试、文档与真实 provider 压缩冒烟均已完成（2026-12-23），任务关闭。ADR 0015 已按[压缩对标调查](../../material/reports/session-compaction-benchmark-research-2026-12-23.md)修订：一级 Agent 对标与 Pi 自身的完整压缩都额外发会话模型的摘要请求且无回退，z-pet 改用 Pi 1.5.2 原生 `compact()`，并保留 ZP-2026-0221 的确定性有界摘录作为摘要失败的兜底。改动只在 `ops/pi` worker 与回环测试：`session-commit` 协议、Rust 宿主、前端与 Pi 会话文件格式均不变，无 schema 迁移。真实 provider 冒烟见[压缩冒烟](#真实-provider-压缩冒烟2026-12-23)。

独立复核两轮：计划复核提出的阻塞项（Pi 把 abort 当正常返回、keyless 路线必须传 `undefined` apiKey）与应修项（空正文加文件清单、补 length / tool / 网络用例、摘要 token 与时间上限、诊断 purpose）均已处理；代码复核结论为无阻塞，运行时路径逐项确认，其指出的文档不一致与时序建议已在收尾前修正。

## 背景与决定

- [ADR 0015](../../KB/decisions/0015-pi-session-kernel-and-host-control.md) 2026-12-19 首版决定不发摘要模型请求，ZP-2026-0221 因此只调用 Pi 的 `prepareCompaction()` 取切点，再以 6,000 字符的 user / assistant 散文摘录填入 `compaction` 条目，工具入参与结果全部省略。
- 对标核实：OpenBitFun、OpenCode、OpenClaw、ZCode 与 Pi 1.5.2 的 `compact()` 都用当前会话模型额外发一次摘要请求（Pi 在切点分轮时发两次），失败时都没有确定性回退；桌宠品类里 wimipet-agent 直接启用 Pi `compact()`，Coopanion 走「提前提醒模型记笔记 + 确定性交接 + 清空旧消息」的零请求路线。
- 决定：启用 Pi 原生 `compact()` 取得结构化 checkpoint 摘要；任何摘要失败回退到既有确定性摘录并写入同一个 Pi 原生条目，使压缩不因摘要失败而丢失。宿主取消发生在摘要期间时不写条目。

## 目标与验收

- 压缩触发时 worker 调用 Pi 1.5.2 `compact()`：用当前会话模型、连接凭据与同一条 `providerFetch` 发摘要请求（切点分轮时两次），摘要文本与 usage 写入 Pi 原生 `compaction` 条目；`session-commit` 仍只上报种类、ID 与父 ID（compaction 条目 0 字段），Rust 宿主与前端零改动。
- 摘要请求 HTTP 失败、网络错误、`stopReason` 为 `error` / `length`、空文本或试图调用工具时，回退到确定性有界摘录，同一条目写入，本轮对话继续完成并得到完整回复。
- 宿主取消或 worker 活动期限到达发生在摘要期间：不写压缩条目、不回退，进程按既有取消路径退出；显式重试从同一 Pi 边界重新压缩一次。
- 摘要请求不携带工具声明与桌宠 persona 前缀，使用 Pi 自带的 summarization system prompt；不计入 `modelTurns`、工具预算或 Responses 终态校验；失败的摘要请求不改变本轮的失败分类（`status` / `responseFailureKind` 在摘要后恢复）。
- 短对话零变化：不触发压缩、不多一次请求。
- 诊断只新增低敏事实：`agent.compaction.summarySource`（`model` | `deterministic`）、摘要 usage、`provider.request.purpose = compaction-summary`（含摘要自己的输出上限）、`compaction.summary_failed` 的原因种类；摘要正文不进入宿主索引或提交帧。
- 回环矩阵覆盖：模型摘要成功（条目含模型摘要、主请求输入含该摘要、摘要请求不含 persona 与工具）、四类摘要失败分别回退且诊断原因正确（503、网络错误、token 上限、工具调用）、摘要期间取消（无条目，重试从同一边界重新压缩）、短对话不变、只压缩一次、分支 / 重试 / 编辑在含模型摘要条目的会话文件上行为不变。
- 提交前运行 `npm test`、`npm run build`（含 Pi runtime bundle）与 `npm run docs:check`。

## 非目标

- 不新增 worker 帧类型，不改 Rust 宿主与前端：摘要来源只进诊断，用户仍看到既有「本轮已压缩较早内容」提示；「正在整理上下文」的提示与摘要来源持久化另立任务，当前等待由既有 working presence 覆盖。
- 不配置独立摘要模型，不做后台预取摘要，不加入 Coopanion 式提前提醒；不升级 Pi，不改变压缩触发阈值与保留边界。

## 实施入口与取舍

- `ops/pi/pi-session-surface.mjs`：从 Pi 内部模块导出 `compact`（与 `prepareCompaction` 同源）与 `formatFileOperations`；runtime bundle 因此多打包 `dist/core/usage-totals.js`（`compact()` 分轮时用 `combineUsage` 合并两次摘要 usage），打包清单断言已同步。
- `ops/pi/agent.mjs`：专用摘要 stream function 复用 `providerFetch`、`models`、请求头与三分支 reasoning 分派，但保留 Pi 的 summarization system prompt，输出上限 `min(输出预算, 8192)`、单次请求 60 秒超时、`maxRetries: 0`；`summarizeCompaction` 包装 `compact()`，apiKey 传 `undefined` 以沿用 keyless 路线，await 后先检查 `signal.aborted`（Pi 把 abort 当正常返回脚手架），再以 `summaryModelText` 判定空摘要：剥离 Pi 追加的文件操作清单与分轮脚手架后为空即视为失败；catch 按 `tool-call` / `token-cap` / `provider-error` / `cancelled` / `exception` 分类；finally 恢复 `status` / `responseFailureKind` / `wireOutputBudget`。`transformContext` 把 `summarize` 与 `signal` 传入 `compactIfNeeded`，诊断 `agent.compaction` 增加 `summarySource` 与 `summaryUsage`。
- `ops/pi/session-turn.mjs`：`compactIfNeeded` 先模型后兜底，取消时不写条目，返回 `{ entry, summarySource, usage }`。
- `ops/pi/build-runtime.test.mjs`：`sessionFixture` 按 system prompt 以 `You are a context summarization assistant` 开头识别摘要请求并返回固定摘要；`summary-fails-model` 返回 503、`summary-network-error-model` 抛网络错误、`summary-length-model` 以 `finish_reason=length` 截断、`summary-tool-model` 返回 `tool_calls`、`summary-hangs-model` 挂起。取消用例改为轮询夹具的 `seen.jsonl` 出现摘要请求后再发 SIGTERM，不再依赖固定延迟。
- 文档：ADR 0015、`docs/architecture/ai/pi-execution-layer.done.md`、`docs/product/AI桌宠聊天产品说明.md`、`docs/material/README.md` 的报告索引。

## 风险与回滚

- 每次压缩多一次（分轮时两次）provider 请求与等待，费用按会话模型计；worker 120 秒活动期限覆盖该请求，超时按取消处理，用户可重试。
- 已知限制：历史逼近窗口时 pi-ai 会把摘要请求的 `max_tokens` 压到很小，真实模型更可能触顶并回退到确定性摘录；回退本身按设计记录诊断，不影响本轮完成。
- 回滚方式：移除 `compactIfNeeded` 的 `summarize` 参数即回到 ZP-2026-0221 的纯确定性路径。Pi 会话文件格式不变，已写入的模型摘要条目在回滚后仍由 Pi 内核正常读取。

## 真实 provider 压缩冒烟（2026-12-23）

维护者授权复用日常 profile 中已有的「智谱 GLM Coding Plan（BigModel）」凭据（`https://open.bigmodel.cn/api/coding/paas/v4`），在隔离开发实例（identifier `com.qzq.zpet.agent.53441d718b`，Vite `1421`，工作区 HEAD 即实现提交 `d5dae0d8`）完成冒烟。模型为维护者指定的 `glm-5.3-flash`（先经该端点 `/models` 实查确认存在）。凭据只把 GLM 单条目复制进隔离 profile 的 `credentials.json`（0600），隔离实例不接触其余凭据；AI 设置经外部写入种入该连接，并为模型设 `contextWindowTokens: 40000` 人工缩小窗口，让压缩阈值在小对话内到达。

- 过程：普通短消息一轮确认链路可用；随后分三条约 1 万字符的中文长文累积历史（单条 3 万字符消息会被前端整轮 over-limit 检查拒绝并保留草稿，属既有产品行为，不属本任务缺陷）。第 2 条分片的轮次开始时压缩触发，聊天窗口出现「本轮已压缩较早内容」提示，该轮正常完成完整回复。
- 诊断证据（请求 `turn-7aadf618ea8e60e3d242716d903e4bc9`，诊断文件 `request-a4b52f553299ffce03aec051`）：`agent.compaction.summarySource = "model"`，`summaryUsage = {"input": 8293, "output": 521}` 为真实模型回报；`provider.request.purpose = "compaction-summary"` 出现两次（对应 Pi 切点分轮的两次摘要请求），摘要请求带自己的输出上限（`max_tokens = 8000`）；无 `compaction.summary_failed`，未走确定性兜底；摘要后主请求 `purpose` 恢复为 `"turn"`。
- 压缩边界之后的下一轮：追问长文内容，模型答「是风铃镇的守灯人……赶在第一声晚钟前把从桥头到旧钟楼的所有灯点亮」，证明模型摘要写入 Pi 原生条目后在后续轮次真实可用。
- 已知限制未触发：本次历史未逼近窗口，摘要请求 `max_tokens` 未被 pi-ai 压小，一次成功。失败回退、摘要期间取消、短对话零变化等矩阵项由回环测试覆盖，未在真实 provider 重复。
- 隔离 profile 保留该 GLM 凭据副本与连接配置供复测；临时观察截图未入库。

## 验收与收尾

2026-12-23 实现完成并自测。`npx vitest run ops/pi` 23 个文件 715 项通过，其中 `build-runtime` 回环矩阵 21 项含压缩成功、四类失败回退（逐一断言 `compaction.summary_failed` 的原因与 503 状态码）、摘要期间取消与同边界重试；取消用例在并行跑完整 `ops/pi` 套件的负载下重复 5 次全部通过。`summaryModelText` 的六种摘要形状有单元测试覆盖。`npm run build`（含 Pi runtime bundle）通过。全量 `npm test` 与 `npm run docs:check` 结果见提交说明。

独立复核两轮均已完成：计划复核要求修正的阻塞与应修项、代码复核指出的五处文档不一致与取消用例时序均已处理。真实 provider 压缩冒烟已于同日由维护者授权的 Agent 会话按上节证据完成（`summarySource = model`），任务关闭。「正在整理上下文」提示与摘要来源持久化另立任务，当前等待由既有 working presence 覆盖。Rust `cargo test --lib` 未重跑：本任务零 Rust 改动。
