# 长会话压缩对标调查：桌宠项目与一级 Agent 对标是否额外发摘要请求

2026-12-23 调查。触发问题：[ZP-2026-0221](../../tasks/done/ZP-2026-0221-hosted-session-compaction.md) 按 [ADR 0015](../../KB/decisions/0015-pi-session-kernel-and-host-control.md) 首版不调用 Pi `compact()`（它会额外发一次模型请求生成摘要），改写确定性有界摘录；维护者指出常用 harness 都会额外发摘要请求，要求核对常对标项目的压缩实现。Z-Pet 核对基线为 `dev` 的 `d7cb4b80`。本文只记录源码证据与对照，不构成产品决定；是否修订 ADR 0015 由维护者裁决。维护者同日据本文第四节的「Pi 原生 `compact()` + 确定性摘录兜底」修订 ADR 0015，实施见 [ZP-2026-0222](../../tasks/verifying/ZP-2026-0222-pi-native-compaction-model-summary.md)。

取证方式：全部为源码阅读，各仓库克隆到本机 `local/reference/` 并固定到下表提交；未运行任何竞品，未测实际延迟或费用。Coopanion / Cortico、LingChat 的关键代码由主调查者二次核对，其余行号来自分路取证。

## 结论

1. **一级 Agent 对标（OpenBitFun / OpenCode / OpenClaw / ZCode）、Pi 1.5.2 自身和 Claude Code 的完整压缩，都额外发一次模型请求生成摘要，都用会话模型，都没有「摘要失败 → 确定性摘要」的回退。** 确定性手段只用于缩小摘要输入或独立清理旧工具结果（ZCode microcompact、Claude Code microCompact、OpenBitFun `/prune`）。维护者的印象与源码一致。
2. **桌宠品类里定位最接近的 Coopanion 走的是另一条路：零额外请求。** 软阈值时先注入 `[system]` 提醒，让模型把要留的内容写进工作区文件；下一批仍超就由程序确定性渲染「交接笔记」（user 消息、事件帧、工具入参与回执，≤ `maxTokens × keepRatio`），然后清空全部旧消息。它用「工作区即记忆」的人设纪律补偿摘要质量。
3. 其他自带会话的桌宠分成四类：airi 有模型摘要压缩但为实验特性、默认关闭，默认只有角色卡轮数窗口；LingChat、lingling 是「记忆段增量模型摘要 + 固定窗口」混合；Miru、NekoAI、dsh-pet 只保留最近 N 条；Open-LLM-VTuber、ZcChat、Agentic-Desktop-Pet 每轮全量发送。cc-haha 内嵌 Claude Code 源码继承其压缩；wimipet-agent 直接启用 Pi 原生 `compact()`，是唯一与 harness 同路的桌宠项目。
4. 对 Z-Pet 的含义：ADR 0015 首版选的确定性摘录在桌宠品类有先例（Coopanion），在一级 Agent 对标中没有先例。当前摘录上限 6,000 字符、只留 user / assistant 散文（`ops/pi/session-turn.mjs:11-42`），比 Coopanion 交接笔记（默认预算 32k token，保留工具入参与回执）更薄，也没有 Coopanion「提前一批提醒模型记笔记」的补偿。
5. 顺带修正：[ZP-2026-0018](../../tasks/done/ZP-2026-0018-companion-chat-foundation.md) 把 OpenBitFun `ContextCompressor` 描述为「保留 system / 当前轮与最近尾部，旧历史只做有界摘要」的轻量策略并不准确——它只是确定性的规划器，摘要文本自 `fcad0152`（2026-10-08）起就由模型生成且强制非空。本文在「OpenBitFun」一节给出证据，不改写已归档任务。

## 固定版本

| 项目 | 提交 | 日期 | 备注 |
| --- | --- | --- | --- |
| Coopanion | `7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2` | 2026-12-11 | v0.2.28；[releases/v0.2.28.md:25](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/docs/releases/v0.2.28.md#L25) 写明 cortico 子模块升到 v0.2.21 |
| Cortico | `110568e79ed0c2a56cdb09cac654b0de1680a75f` | 2026-12-10 | 0.2.21；Coopanion `vendor/cortico` 指向的子模块提交 |
| airi | `fb310abbc6d996fe66a5466a132a42846028008f` | 2026-12-23 | `main` |
| Open-LLM-VTuber | `992309c0aa19845960228f880013d4685fde93b5` | 2026-05-15 | `main` |
| LingChat | `848fd344` | 2026-09-13 | `main` |
| Miru | `cbea20b4` | 2026-10-14 | `main` |
| cc-haha | `b6766f96` | 2026-12-23 | `main` |
| wimipet-agent | `bedba992` | 2026-06-01 | `master` |
| NekoAI（`nucket/NekoAI`） | `c8d2a93c` | 2026-11-12 | 与 [运行时调查](./nekoai-sprite-pet-runtime-research-2026-12-07.md) 同一提交 |
| lingling-desktop-pet | `07d73827` | 2026-12-01 | `main` |
| Agentic-Desktop-Pet | `1b1340b1` | 2026-01-10 | `master` |
| ZcChat | `fce55035` | 2026-04-03 | `main` |
| dsh-pet | `41adc398` | 2026-12-12 | `main` |
| OpenBitFun | `e293b480d5def5827bdb12d8dc270b8da2972ef3` | 2026-12-23 | 仓库已迁至 `openBitFun/OpenBitFun`，`main`；旧引用 `fcad0152` 为 2026-10-08 提交 |
| OpenCode | `fafe77b58fc43a6cc8ba4e97e3327ebd47ce5c61` | 2026-12-23 | `anomalyco/opencode`，`dev` |
| OpenClaw | `6ee9c2c0c8c7528f3365efc2bb2eefbbf48593ae` | 2026-12-23 | `main` |
| 智谱 ZCode | `82a618d43999f50222115cfba5d602ec2c6b9e8b` | 2026-12-07 | `zai-org/ZCode`，"sync ZCode source v4.2.0" |
| Pi | `@earendil-works/pi-coding-agent` 1.5.2 | — | 本仓库 `node_modules` 锁定版 |

## 一、桌宠项目

### Coopanion / Cortico：模型记笔记 + 确定性交接，零额外请求

以下 `C/` 指 Cortico，`P/` 指 Coopanion。

- **触发分软硬两层。** 软阈值由 Persona 发起：`C/bots/cormini/persona/persona.ts:660-693 onBatchEnd()` 在每个批末读 `estTokens`，首次超过 `maxTokens × softRatio` 只注入 `pressureNote()` 提醒（`:684-691`），下一次批末仍超才 `core.requestContextHandoff()`（`:692`）。硬上限由 Core 强制：[core.ts:330](https://github.com/Pal-AI-Lab/Cortico/blob/110568e79ed0c2a56cdb09cac654b0de1680a75f/src/core/core.ts#L330) `hardTokens = window − maxTokens`，[loop.ts:1189-1195](https://github.com/Pal-AI-Lab/Cortico/blob/110568e79ed0c2a56cdb09cac654b0de1680a75f/src/core/loop.ts#L1189-L1195) 超限即结束本批并在批末交接；上游返回上下文溢出也置 `handoffRequested`（`:1363-1368`）。token 计数混合：有上游 usage 锚点时取锚点加本地估算尾部，否则纯估算（`loop.ts:1648-1656`）。
- **交接本身不发模型请求。** `persona.ts:756-783 onHandoff()` 是同步渲染加写文件：
  ```ts
  const note = renderHandoffNote(snapshot, { ..., budgetTokens: Math.floor(maxTokens * keepRatio), splitAtMs: this.pressureSplitAt });
  writeFileSync(abs, note.text, 'utf8');
  this.core?.injectInternal(this.handoffNote(), 'handoff');
  for (const part of note.parts) this.core?.injectExternal(part.text, HANDOFF_NOTE_TYPE);
  return { tail: this.handoffTail(snapshot) };
  ```
  `C/bots/cormini/persona/handoffNote.ts:1-4` 文件头：「将交接前的 session 消息渲染为纯文本笔记，不做 I/O」，收录 user 消息、事件帧、工具入参与回执，不收录 assistant 正文、思维链和上一份笔记。
- **`keepRatio` 是笔记预算比例，不是保留比例。** `persona.ts:786-788 handoffTail()` 返回 `[]`：「新 session 只有前缀、醒来那句话和交接笔记」。Coopanion 默认 `maxTokens 128_000 / keepRatio 0.25 / softRatio 0.85`（`P/core/companion.ts:530`，softRatio 来自 `CORMINI_CONTEXT_DEFAULTS` `persona.ts:198`），即 108.8k 触发、笔记预算 32k token。
- **「记笔记」的主体是模型自己。** `P/core/persona.ts:263-266 pressureNote()`：「A handoff is coming. It clears everything above; … Whatever from long before you are still following or still mean to do, write it into a file now; soon the context will be gone.」常驻前缀 `C/bots/cormini/persona/ORIENTATION.md:3-5`：「Your workspace is your memory. … everything else is forgotten when the context is handed over.」
- **失败处理。** `onHandoff` 抛错时 Core 记录「上下文交接策略失败,继续机械重建」并走 `truncate.ts:20-59 rebuildTail` 从尾部机械保留（`loop.ts:1770-1804`）。交接后第一次请求仍超软阈值时精简前缀清单再交接一次，仍超则 `handoffUnreachableAt` 停止自动交接（`persona.ts:708-725`）。
- **存储与分支。** `session-main.jsonl` 在交接时整文件重写，被裁掉的早期消息不在会话文件里；完整副本留在 `data/runs/<run>/transcript.jsonl`（[transcript.ts:2-4](https://github.com/Pal-AI-Lab/Cortico/blob/110568e79ed0c2a56cdb09cac654b0de1680a75f/src/core/transcript.ts#L2-L4)）。没有从旧消息分叉或编辑的功能；UI 历史由 desktop-pet World 自己的事件重建，与模型上下文不是同一份数据。
- **可见性。** 聊天输入框的上下文圆环（`P/console/features/chat/context.ts:62-105`）读 `/api/status`，满环取 `min(maxTokens × softRatio, hardTokens)`，交接中转圈；默认关闭（`companion.ts:531 contextRing: false`）。设置项 `context.maxTokens / keepRatio / softRatio / firstTurn`（`C/bots/cormini/persona/config.ts:13-62`）。没有手动交接按钮；`P/CONTRIBUTING.md:54,60` 把「显眼的清空上下文入口」列为不做。

### airi：模型摘要压缩为实验特性，默认关闭

- 自有循环：[chat.ts:2436](https://github.com/moeru-ai/airi/blob/fb310abbc6d996fe66a5466a132a42846028008f/packages/stage-ui/src/stores/chat.ts#L2436) `send()` → [chat-orchestrator-runtime.ts:786](https://github.com/moeru-ai/airi/blob/fb310abbc6d996fe66a5466a132a42846028008f/packages/core-agent/src/runtime/chat-orchestrator-runtime.ts#L786) → [text-stream.ts:8](https://github.com/moeru-ai/airi/blob/fb310abbc6d996fe66a5466a132a42846028008f/packages/core-agent/src/runtime/text-stream.ts#L8) 用 `@xsai/text` 的 `streamText`。
- 默认路径只有角色卡轮数窗口：`chat-orchestrator-runtime.ts:735-784 trimConversationHistory` 按 `extensions.airi.contextWindow` 保留最近 `ceil(N × 0.9)` 个完整轮，无摘要；默认 `-1` 为全保留。
- Conversation Compact（[conversation-compact.ts:97-399](https://github.com/moeru-ai/airi/blob/fb310abbc6d996fe66a5466a132a42846028008f/packages/core-agent/src/messages/conversation-compact.ts#L97-L399)）：触发为 token 软阈值 `inputTokens ≥ 0.75 × (窗口 − 输出预留 − 安全余量)`，否则字节 ≥ 256 KiB（`:273-280`，`context-budget.ts:37,117,137`）。机制是独立 `summarize` 调用（`chat.ts:1388-1427`），同模型、`temperature: 0`、`maxTokens: 2048`、禁用工具；只替换旧 assistant 文本与图片，user 消息与工具回执原样保留，保留最近 2 个 assistant round（`chat.ts:407`）。`synchronous` 模式阻塞主请求，`background` 模式后台调度（`compact-priority.ts:60-101`）。空摘要或不缩小体积记 `failed`，主请求照常发出（`:299-307`）。摘要只在内存缓存，不改持久化历史（`:11-15,96`）。
- 可见性：设置 → 实验 → 「对话压缩」开关与同步 / 后台选项，`defaultEnabled: false`（[feature-flags.ts:91-105](https://github.com/moeru-ai/airi/blob/fb310abbc6d996fe66a5466a132a42846028008f/packages/stage-ui/src/libs/feature-flags.ts#L91-L105)）。无手动触发。

### Open-LLM-VTuber：没有裁剪

[basic_memory_agent.py:128-174](https://github.com/Open-LLM-VTuber/Open-LLM-VTuber/blob/992309c0aa19845960228f880013d4685fde93b5/src/open_llm_vtuber/agent/agents/basic_memory_agent.py#L128-L174) 直接 `self._memory.append`，`:242 _to_messages()` 每轮把全部历史发出；每会话一个 JSON 文件（`chat_history_manager.py:41-60`）。全仓没有 token、轮数或定时阈值。README 声明「长期记忆功能暂时下线」；配置里的 `mem0_agent` 对应 `agents/mem0_llm.py` 是空文件。

### LingChat：记忆段增量模型摘要 + 固定窗口

[persistent_memory_system.rs](https://github.com/SlimeBoyOwO/LingChat/blob/848fd344/src-tauri/src/ai_service/game_system/persistent_memory_system.rs) 的 MemoryBank 把记忆分 short_term / long_term / user_info / promises 四段，可见台词累计到 `update_interval`（默认 250，`config/app_config.rs:37-42`）时在后台任务里对每段各发一次增量压缩：
```rust
let full_prompt = format!("{}\n\n【旧内容】：\n{}\n\n【新增对话】：\n{}\n\n【新内容】(直接输出结果，不要废话)：", prompt_req, old, chat_text);
let response = llm.complete(&messages).await?;
```
空响应视为失败并保留重试语义（`:619-625`）。主对话历史从「已归档指针往回 `recent_window`（默认 30）条可见台词」处切片（`:283-294`，`role_manager.rs:331-335`），记忆文本运行时按字数上限截断。设置项 `MEMORY_UPDATE_INTERVAL / MEMORY_RECENT_WINDOW` 及各段上限；无手动触发。

### 其他桌宠（快速分诊）

| 项目 | 归类 | 证据 |
| --- | --- | --- |
| Miru | 固定窗口 | `core.py:2622 history = storage.get_chat_history(limit=20)`；另有独立的 LLM 记忆系统与日记，不进主聊天上下文 |
| cc-haha | 继承 Claude Code 压缩 | 仓库内嵌整套 Claude Code 源码（`package.json` `claude-code-local`），[autoCompact.ts:157-161](https://github.com/NanmiCoder/cc-haha/blob/b6766f96/src/services/compact/autoCompact.ts#L157-L161) 阈值 `窗口 − min(13k, 窗口/3)`，`compact.ts` 模型摘要，`microCompact.ts:36` 确定性清空旧工具结果；桌宠 [observer.ts:5-6](https://github.com/NanmiCoder/cc-haha/blob/b6766f96/src/buddy/observer.ts#L5-L6) 自述无 LLM 调用 |
| wimipet-agent | 继承 Pi | `src-node/run-pi.mjs:330 compaction: { enabled: piSettings.autoCompactionEnabled !== false }`，设置文案「接近上下文上限时允许 Pi 自动 compact」 |
| NekoAI | 固定窗口 | [useChat.ts:34-35](https://github.com/nucket/NekoAI/blob/c8d2a93c/src/hooks/useChat.ts#L34-L35) `get_recent_messages limit: 20` |
| lingling-desktop-pet | 固定窗口 + 事实提炼 | `ling/pet.py:1633` 最近 10 条；`:1671-1690` 每 8 轮让模型提炼事实进 system |
| Agentic-Desktop-Pet | 全量 | `backend/learn_agent/agent/memory.py get_context()` 返回全部消息，注释留有「可以优化超出 max_tokens 的情况」 |
| ZcChat | 全量 | `galgamedialog.cpp:246-248` 把 `llm_messages` 全部推入请求 |
| dsh-pet | 固定窗口 | `config/save.ts:306 messages.slice(-rounds × 2)`，默认 `chatMemoryRounds: 10` |
| EchoBird | 不适用 | 仓库只有网站与文档，会话循环在外部 CLI 或闭源应用内 |

CrossPet 自身零模型调用（只有名为 `compact` 的姿态镜像宿主工具的压缩事件）；NSH、VPet、Shijima-Qt 是渲染 / 素材运行时参考，没有会话压缩可查。

## 二、一级 Agent 对标与 Pi

四家的完整压缩都是「额外一次模型请求生成摘要」，差异在摘要模型可否单独配置、是否后台预取、失败后怎么收场。

| 项目 | 摘要请求 | 触发 | 保留 | 失败回退 | 可见 / 控制 |
| --- | --- | --- | --- | --- | --- |
| OpenBitFun | 1 次，会话模型；接近阈值时后台预取 | usage 锚点 + 估算 ≥ 窗口 × (80% → 50%，`context.rs:7-8,53-56`)；`/compact` | system + 逐字 user 消息 ≤ min(窗口/10, 20k) + 摘要 + 最近 10k token 尾部 + todo 快照（`compressor.rs:455-476`） | 无；重试 / 缩输入至多 4 次，仍失败则本回合报错；仅超硬窗口才 L2 截断（`execution_engine.rs:4653-4681`） | `/compact`；Started / Completed / Failed 事件；开关与预取开关 |
| OpenCode | 1 次，可配 compaction agent 模型否则会话模型；另有 provider native 与 hook 供给路径 | 实测 + 估算 ≥ 窗口 − max(15%, 16k)（`compaction.ts:1229-1236`）；距上限 60k 内后台预摘要 | 摘要 + 最近 15k token 消息文本，渲染为单条 `<conversation-checkpoint>` | 无；标题缺失 nudge 1 次；too-long 时按 85/70/50/35% 缩摘要输入 | `/compact`；`compaction.auto / background / keep / buffer` |
| OpenClaw | 1 次，会话模型，`toolChoice: "none"`，warm → cold | usage + 估算 ≥ min(窗口 − 16384, 85%) | 6k token 结构化 checkpoint + 20k 尾部 + 逐字 user 引用 ≤ 16k | 无；校验不过带问题清单重试 1 次，仍失败「nothing was compacted」（`checkpoint.ts:962-965`） | `/compact`；`notifyUser` 文案；`enabled / idle / keepRecentTokens / timeout` |
| ZCode | 1 次，会话模型；另有确定性 microcompact 清旧工具结果 | 有效窗口 − 13k；连续失败 3 次熔断（`compact/policy.ts:14,143-151`） | `<analysis>/<summary>` + 尾部 | 无 | `/compact` |
| Pi 1.5.2 | 1 次，`this.model`；切点落在轮次中间时 2 次（历史 + turn-prefix） | `contextTokens > window − reserveTokens`（`compaction.js:173-176`） | 摘要 + `keepRecentTokens`（默认 20k） | 无；失败只 emit `compaction_end` 带 `errorMessage`（`agent-session.js:2712-2737`） | `compaction_start / end` 事件；`session_before_compact` 扩展钩子 |

OpenBitFun 的摘要证据：[compressor.rs:625-639](https://github.com/openBitFun/OpenBitFun/blob/e293b480d5def5827bdb12d8dc270b8da2972ef3/src/crates/assembly/core/src/agentic/session/compression/compressor.rs#L625-L639) 的 prompt「You are performing a CONTEXT CHECKPOINT COMPACTION. Create a handoff summary for another LLM that will resume the task…」；调用方 `execution/compression_job.rs:255-263` → `compression_request.rs:20-30` `send_message_once_with_trace_and_request_context`；`compressor.rs:441-453` 的空摘要只用作节省量比较，不会安装。旧提交 `fcad0152` 的 `compressor.rs:407-416` 已是 `compress_plan_with_contract(..., model_summary)` 并要求非空，即 ZP-2026-0018 引用时摘要文本就是模型生成。

Pi 的摘要 prompt 为结构化 checkpoint（`compaction.js:379` 起：Goal / Constraints & Preferences / Progress / Key Decisions / Next Steps），与 OpenClaw 的 checkpoint 标题同源。

## 三、与 Z-Pet 当前实现的对照

ZP-2026-0221 的实现：worker 在当前用户消息落盘后调用 Pi `prepareCompaction()` 取切点（`ops/pi/session-turn.mjs:137-140`），把切点前的消息交给 `createDeterministicCompactionSummary`（`:26-42`，上限 6,000 字符，toolResult 一律写 `[tool result omitted]`，assistant 只取文本块），再由同一个 worker `appendCompaction()` 写入 Pi 原生条目；保留 `min(20k, max(2k, 窗口/4))` token 尾部（`:131-132`）。零额外请求， Pi 会话文件保留完整历史与分支语义，用户看到一次「已压缩」轮次提示。

| 维度 | Z-Pet 当前 | Coopanion | Pi / 一级对标 |
| --- | --- | --- | --- |
| 额外模型请求 | 0 | 0 | 1（Pi 分轮时 2） |
| 压缩后更早内容的载体 | 6k 字符 user / assistant 散文摘录 | ≤ 32k token 笔记（含工具入参与回执）+ 模型自己写的工作区文件 | 模型生成的结构化摘要 |
| 提前提醒模型保存状态 | 无 | 有（软阈值时提前一批） | 无（OpenBitFun / OpenCode 后台预取属同类「提前」但仍是摘要） |
| 保留尾部 | 约 20k token | 0 条旧消息（全清） | 10k–20k token |
| 完整历史可展示 / 可分支 | 是 | 展示靠 World 事件重建；无分支 | 是 |
| 摘要失败回退 | 不适用 | 机械保留尾巴 | 无 |

## 四、可选路径（非决策）

- **维持现状。** 与 Coopanion 同为零额外请求，且保留完整历史与分支；代价是摘录薄，工具入参与结果全部丢失，也没有 Coopanion 的提前提醒。
- **启用 Pi 原生 `compact()`，以现有确定性摘录作失败兜底。** 与一级对标、Pi 自身和 wimipet-agent 同路；worker 已接 `prepareCompaction()` 与 `appendCompaction()`，改动集中在传入模型凭据、处理 `compaction_start / end` 事件与失败回退。Z-Pet 会成为这批产品里唯一有「摘要失败 → 确定性摘录」回退的实现。ADR 0015 的 Alternatives 已把模型摘要列为「后续升级」，修订只需更新决定与任务，不推翻 Pi 内核方向。
- **Coopanion 式提前提醒。** 在软阈值轮次注入提醒，让模型把待办与约定写进私人记忆或工作区，再走确定性交接。不增加请求，但依赖模型遵守，且会把「记笔记」变成产品记忆的一部分。

## 证据局限

- 全部结论来自源码阅读，没有运行竞品，没有测量摘要请求的实际等待、费用或质量。
- Coopanion 的软阈值和交接行为以其自带 WebUI 注释和测试为证，桌面气泡路径是否另有提示未核对。
- OpenCode、OpenClaw 在查询与克隆之间主分支各前进一次，行号以本文固定提交为准；ZCode 的 UI 与配置项名称未核实。
- airi 的 ADR [2026-11-09-compact-scheduling.md](https://github.com/moeru-ai/airi/blob/fb310abbc6d996fe66a5466a132a42846028008f/docs/ai/adr/2026-11-09-compact-scheduling.md) 写的 512 KiB 硬上限与其当前源码（40 MiB）不一致，本文以源码为准。
