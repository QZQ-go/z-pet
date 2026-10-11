ID: ZP-2026-0080
Kind: decision
Priority: P2
Title: 旧 native AI 聊天 adapter 退场裁决
Owner: qzq
Created: 2026-09-26
Updated: 2026-09-28
Scope: ai, chat, tauri
Source: ZP-2026-0019 收尾分流（三类残余流量需产品/架构裁决后才能删除旧实现）
Depends-On: ZP-2026-0019
Related: ZP-2026-0017, ZP-2026-0022

# 旧 native AI 聊天 adapter 退场裁决

## 当前交接摘要

2026-09-28，用户确认推进“保留兼容能力、收紧分流、修复入口并增加观测”的方案。本任务裁决为**迁移期兼容层暂留，不永久固化、不立即删除**；长期执行方向仍遵从 [ADR 0003](../../KB/decisions/0003-pi-provider-and-credential-ownership.md)。实现与自动化验收已完成，本次裁决归档；未来按下述触发条件单独立项删除切片。

## 目标与范围

确认四格式 genai 接入后的实际残余请求，修正误路由与模型 ID 改写风险，用固定原因码解释旧 native HTTP adapter 的去向。本轮不新增 provider wire adapter，不升级 SDK，不迁移或开启默认关闭的 pet action 工具。

## 2026-09-28 裁决

1. **pet action 工具暂留原兼容实现**：仅非流式 `ai_complete_text_chat` 能发送 `suggest_pet_action` schema；产品开关 `AI_PET_ACTION_TOOL_CALLS_ENABLED` 默认关闭，旧流式从不发送 schema。本轮不将其扩建成 genai 工具栈，也不以缺乏调用证据为由删除；未来动作能力按 Pi provider-neutral 工具方向验收。
2. **模型原样发送优先于统一 transport**：以锁定 `genai = 0.6.5` 的实际请求构造为依据，保留必要排除、移除过宽排除，见下表。Go 的 `qwen3-max` 仍会被 SDK 裁剪，必须保留兼容路径。Responses 已显式传 `High`，不会进行后缀推断。
3. **隐式默认 endpoint 已于 09-26 删除**，不再构成第三类残余流量；保留历史裁决如下。
4. **修复并观测保留路径**：兼容网关的 Gemini 格式在 Rust resolver、非流式 fallback 和连接测试中正确分派；旧流式在 HTTP 首包、SSE 和 JSON / 错误正文静默期间可立即取消并释放连接。`backend-selected` 记录 `native-http` 及固定 `fallbackReason`，只读 CLI 汇总显示范围内的后端和原因计数。

| 请求形状 | 本轮结果 | 原因 |
| --- | --- | --- |
| 所有格式含 `::` | legacy | SDK 会移除第一个 namespace |
| 普通 Chat Completions 的 `minimax-*` | genai（若无其他排除） | 普通 OpenAI adapter 不切换协议 |
| Go 根地址 Chat Completions 的 `minimax-*`（大小写不敏感） | legacy | Go adapter 自动改用 Anthropic wire format |
| Chat Completions 后缀 `none/low/medium/high/xhigh/max/minimal` | legacy | SDK 裁剪 ID 并注入 reasoning |
| Responses effort 后缀 | genai | 显式 `reasoning.effort: high` 绕过推断，保留模型 ID |
| Anthropic 后缀 `minimal/low/medium/high/xhigh/max/None` | legacy | SDK 裁剪 ID 并注入 thinking；此前“Anthropic 不裁剪”判断错误 |
| Anthropic 小写 `none/zero` | genai | SDK 保留这两个字面后缀 |
| Gemini 后缀 `none/low/medium/high/xhigh/max/minimal/zero` | legacy | SDK 裁剪 ID；模型 ID 在 URL 中，仍需保真 |

后缀严格区分大小写，表中的排除指请求未先被 Pi 接管时的 genai eligibility；这是请求前分工，不是失败后重放。

## 当前结构与证据边界

- TypeScript Chat / Companion bridge → AI Gateway → Tauri streaming command；Rust 在发出请求前选择 Pi → genai → legacy。Pi 按平台、能力与配置接管已验收的兼容 Chat Completions 纯文本助理请求；图片与其他格式按现有能力路由。浏览器 / 非 native 路线仍有 AI SDK fallback，连接测试与模型发现是独立最小请求。
- 09-27 四协议真实服务验证直接调用 genai transport，未覆盖 Rust command resolver；因此不能证明 compatible Gemini 的完整应用入口正确。本轮以共享命令入口和实际 loopback HTTP 请求回归补齐。
- 本机 09-21 至 09-26 可读详细日志有 36 个请求，后端 genai 22、Pi 14、legacy 0，且集中于一个旧 Go 模型。该样本不覆盖非流式、SDK fallback、其他用户、已清理或关闭采集的请求；部分正文有省略标记，不能用于证明兼容层已无用途。共享仓库不保存私有日志或正文。
- 保留兼容层并非维持双版本 reqwest 的唯一原因：连接测试、模型发现等仍使用项目的 reqwest 0.12；删除聊天 adapter 不能直接消除该依赖。

## 后续删除的触发条件

- SDK 升级或 Pi 覆盖某个当前缺口后，先验证模型 ID、显式协议、鉴权、图片、取消、错误与预算契约，再逐项移除对应 legacy 分支；升级 genai 时必须重新执行模型形状矩阵。
- pet action 正式迁入 Pi 并验收，或用户明确取消该能力后，单独删除原 native 工具切片；默认关闭不等于已取消产品能力。
- 观察 `fallbackReason` 的真实调用分布辅助排序。零样本不是删除依据；非流式不在这套日志范围内。无需为等待统计设定阻塞本次交付的期限。

## 已裁决项

3. **隐式默认 endpoint**（未配置根地址时的 wecodemaster 兜底；本机凭据已失效 401）——**2026-09-26 裁决：改为显式报错消灭隐式兜底**（qzq 确认：wecodemaster 是其早期写代码时硬编码的个人中转站，应删除）。

   - `normalize_openai_compatible_base_url` 不再兜底 wecodemaster，缺失/空白根地址返回 `None`；`openai-compatible` 的 chat-completions / responses 聊天（流式与非流式）、连接测试、模型发现统一以新错误种类 `missing-base-url`（stage `request-build`）显式失败，诊断 `base_url_origin` 为空而非伪装成默认站。
   - Pi 路线 `supports_route` 对缺失根地址返回 false（不再隐式发往默认站）；Anthropic / Gemini / openai / openrouter 官方默认 endpoint 不受影响；显式配置任意根地址（含显式 wecodemaster）行为不变。
   - 前端错误契约新增 `missing-base-url`（`ai-chat-events.ts` 枚举 + 桌宠聊天错误文案）。老配置若依赖该隐式默认值，聊天/测试/发现将得到可修正的配置错误——预期行为变化。
   - 验证：cargo test 357 项（新增缺失根地址回归 6 处）、npm test 3015 项、`npm run build` / `docs:check` / `check:submodules` 通过；loopback 级验证（无真实服务依赖，错误在请求发出前产生）。
   - 本项不再阻塞旧实现删除；当时剩余第 1、2 项已在上述 2026-09-28 裁决中确认为迁移期暂留。

## 验收与收尾

- 自动化：`cargo test --manifest-path src-tauri/Cargo.toml --lib` 430 通过、13 个真实服务 / 特殊环境用例默认忽略；`npm test` 281 文件、3,190 通过、1 跳过；`npm run build`、`npm run docs:check`、`npm run check:submodules` 与 `git diff --check` 通过。Rust 首轮两个 Pi 资源自检失败，按测试提示由 build 重新生成 Pi 资源后，全量重跑通过；未修改 Pi 生产逻辑。
- 关键 HTTP 回归：共享非流式 command 与连接测试的 compatible Gemini；流式 resolver + backend dispatch；保留的 Gemini / Anthropic 模型 ID；普通 MiniMax 与 Responses suffix 放行的流式 / 非流式 wire body；旧 HTTP 首包、SSE、JSON / 错误正文取消与 socket 释放。
- 诊断回归：固定原因枚举与低敏投影、历史无原因日志、筛选后的后端 / 原因计数、内容不泄漏到默认输出。
- 本轮不读取真实凭据、不发真实服务请求、不以 loopback 结果宣称桌面实机或远端服务验收。
- 长期结论回填：ADR 0003、Provider Integration、AI Gateway、Companion Chat Framework 与本机诊断文档。

独立只读代码复核未发现阻塞问题，覆盖锁定 SDK 的后缀规则、取消竞态、凭据 lookup 抽取与原因码低敏投影。本轮验证以仓库测试和 loopback 为证据；真实服务用例保持显式执行。

## 背景事实源

- 迁移现状与边界：[ZP-2026-0019](../done/ZP-2026-0019-rust-genai-chat-transport.md) 的"旧实现保留边界"、[Provider Integration](../../architecture/ai/ai-provider-integration.done.md#rust-genai-native-transport)。
