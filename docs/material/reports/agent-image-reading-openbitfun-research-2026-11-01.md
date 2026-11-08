# Agent 主动看图与 OpenBitFun 对标调查

核对日期：2026-11-01（Asia/Shanghai）。类型：client-derived，当前源码、用户提供的截图对应本机诊断、上游官方固定版本源码。本文记录事实与建议；没有实施新工具，也不把建议视为已确认的产品或架构决定。

后续：2026-11-01 用户认可看图方向并要求开发计划，建立的 [ZP-2026-0159](../../tasks/done/ZP-2026-0159-agent-image-reading-and-vision-delegation.md) 已于 2026-11-02 完成实现、真实 provider 与 macOS / Windows 隔离 WebView 验收。本报告保留调查时的证据与建议；当前实现与证据以任务记录为准。

## 结论

z-pet 已有“用户附图 → 当前视觉模型”的链路，缺少“Agent 收到本地图片路径 → 主动读取像素 → 继续回答”的工具链。当前普通文件读取只接受 UTF-8 文本，文件与应用工具结果又被统一编码成文本 JSON；添加一个 Skill 文件不能补齐图像输入。

OpenBitFun 把这项能力作为内置工具提供：`view_image` 把图片交给支持视觉的主模型，`analyze_image` 调用用户单独配置的图像理解模型并返回文字。推荐 z-pet 采用这一能力分工，继续使用现有 Pi 执行层与原生文件权限边界。

这里的“主动”指根据当前用户任务决定读取指定图片或任务中产生的图片，不是后台定时截屏、持续观察屏幕或自动控制桌面。

## 版本与证据范围

- z-pet：工作区 HEAD `3628bb50cf60eaa282d8063122da2ff571f37d2b`；开始调查时有其他工作留下的未提交 UI / runtime 修改。本次未修改这些文件。
- OpenBitFun：GitHub 官方 API 本轮查询的最新稳定版为 [v1.0.8](https://github.com/GCWing/OpenBitFun/releases/tag/v1.0.8)，发布于 2026-10-29 17:13:32（北京时间），tag 指向 `cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d`。
- 同时核对当日 main `2644c2ed3c5d0701341d22a14018c12f62c1115e`，提交于 2026-11-01 02:24:14（北京时间）。`view_image_tool.rs`、`analyze_image_tool.rs`、`image_analysis/image_processing.rs` 在稳定版与 main 逐字节一致；下文优先引用稳定版。
- 仓库 `local/reference/openbitfun-71bc498a` 是旧快照，只作定位线索，没有将其视为当日实现。
- 上游结论是源码审计，没有运行 OpenBitFun 安装包、调用付费视觉服务或执行截图 / 桌面操作验收。

## 截图对应请求的实际原因

按仓库规范先运行 `npm run ops:chat-diagnostics -- --latest`。CLI 未找到顶层失败请求，并对部分文件发出 incomplete coverage warning；这不能证明全部工具调用成功。进一步按截图中文件名定位到 2026-11-01 22:05:30（北京时间）的具体请求后，检查到了完整的 `request-end`，且前后两次 provider request 提供了工具调用证据：

1. 实际 API 请求模型为 `deepseek-flash`，用户消息中的 PNG 只是路径文本，没有图片 part。
2. Agent 调用 `read`，参数为用户指定的桌面 PNG 路径。
3. 下一次 provider request 的 tool message 是 `not-utf8-text`。
4. 当轮实际工具清单没有 `view_image` / `analyze_image` 或其他任意本地图片读取工具。
5. 模型最终给出截图中的无法看到画面的解释；请求整体 completed，不等于读图成功。

因此，这次失败已定位为文本读取工具拒绝 PNG，不是从角色口吻或模型自述推测。该证据没有测试 `deepseek-flash` 的视觉能力，不能据此断言模型本身支持或不支持图片。本文不保存完整 prompt、人物设定、私有聊天正文或用户绝对图片路径。

## z-pet 当前边界

| 环节 | 当前事实 | 源码依据 |
| --- | --- | --- |
| 用户图片附件 | 接受 PNG / JPEG / WebP；最多 4 张、单张 5 MiB、最长边 2048 | [`chat-attachment-draft.ts`](../../../src/chat/chat-attachment-draft.ts#L1) |
| 图片送模型 | user message 的 image part 转为 Pi 的 `type: image`、MIME 与实际数据，不是路径占位 | [`agent.mjs`](../../../ops/pi/agent.mjs#L333) |
| 视觉能力门控 | 仅显式 `supportsVision === true` 放行，不从模型名称猜测 | [`ai-model-routing.ts`](../../../src/ai/ai-model-routing.ts#L56) |
| 文件读取 | `read` 明确为 UTF-8 文本；native 转码失败或发现 NUL 返回 `not-utf8-text` | [`file-tools.mjs`](../../../ops/pi/file-tools.mjs#L42)、[`files.rs`](../../../src-tauri/src/commands/assistant/files.rs#L228) |
| 工具结果 | 文件 / 应用结果目前转为文本 JSON，未建立图片工具结果契约 | [`agent.mjs`](../../../ops/pi/agent.mjs#L395)、[`file-tools.mjs`](../../../ops/pi/file-tools.mjs#L77) |
| 创作图片交接 | `authoring_attach_image` 把已有聊天附件交接给创作 workspace，不是任意路径看图 | [`authoring_attach.rs`](../../../src-tauri/src/commands/assistant/app_tools/authoring_attach.rs#L70) |

所以通过 shell 输出 base64 也不会自动使模型看到像素；需要真正的 image content 与下一轮模型适配。Skill 可以教模型何时调用工具，不能替代工具、图像处理和模型能力。

当前图片轮次已经可以保留助理 / 应用工具，见 [`pi-execution-layer.done.md`](../../architecture/ai/pi-execution-layer.done.md#L30) 与 [`pi_transport.rs`](../../../src-tauri/src/commands/ai/pi_transport.rs#L92)。部分旧产品说明和内置 `zpet-guide` 仍称图片请求不提供助理能力，与当前实现不一致；后续实施需要按真实能力分别核对更新，不能继续沿用旧“纯文本才有工具”的总括。

## OpenBitFun 的做法

### 直接交给主模型：view_image

- 输入为本地绝对路径、workspace 相对路径或它自己的精确工具 URI。
- 同时检查主模型支持 image input，以及当前 API 支持多模态工具结果；不满足时工具不可用。
- 读取实际图片、识别格式、根据 provider 限制优化图片，并保留原始 / 处理后尺寸。
- 返回 `ToolResult::ok_with_images`，其中带真实 `ToolImageAttachment`；主模型下一轮可以观察像素。

依据：[能力门控与可用性](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/crates/assembly/core/src/agentic/tools/implementations/view_image_tool.rs#L45)、[图片结果](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/crates/assembly/core/src/agentic/tools/implementations/view_image_tool.rs#L400)。

### 委托视觉模型：analyze_image

- 输入为 `path` 和可选 `prompt`，即可以针对图片询问具体问题。
- 读取图片后调用独立的图像理解模型，给主 Agent 返回文字分析。主聊天模型无须直接消费图片。
- 图像理解模型来自显式设置 `ai.default_models.image_understanding`；未配置、找不到、停用或不具备视觉能力时均明确失败，不偷偷选择任意其他模型。
- 这次额外模型调用单独记录 token 用量。

依据：[工具说明与输入](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/crates/assembly/core/src/agentic/tools/implementations/analyze_image_tool.rs#L217)、[独立视觉调用](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/crates/assembly/core/src/agentic/tools/implementations/analyze_image_tool.rs#L382)、[模型配置约束](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/crates/assembly/core/src/agentic/image_analysis/image_processing.rs#L62)。

### Agent 默认就能发现，附件也有衔接

个人助理 Claw 的默认工具清单含 `Read`、`view_image`、`analyze_image`，两种图片工具由 image-analysis feature 注册，属于内置能力，不要求用户先安装 Skill。

当主模型不能直接看附件时，当日 main 的消息投影会提供附件路径，并明确指导使用 `analyze_image` 和用户的问题获取分析，不直接要求用户口述图片。历史图片缺失像素与路径时，才提示重新附图。

依据：[稳定版 Claw 默认工具](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/crates/assembly/core/src/agentic/agents/definitions/modes/claw.rs#L25)、[当日 main 注册](https://github.com/GCWing/OpenBitFun/blob/2644c2ed3c5d0701341d22a14018c12f62c1115e/src/crates/assembly/core/src/agentic/tools/product_runtime/materialization.rs#L113)、[当日 main 非视觉附件投影](https://github.com/GCWing/OpenBitFun/blob/2644c2ed3c5d0701341d22a14018c12f62c1115e/src/crates/assembly/core/src/agentic/execution/execution_engine.rs#L2601)。

## 对 z-pet 的实施建议（待决策）

1. **建立原生图片读取能力。** 增加 `view_image(path)` 或同义工具，复用现有路径授权、文件身份校验、大小限制及取消语义，检查格式、解码尺寸并作有界压缩。不要把二进制伪装成 UTF-8 文本。
2. **补齐多模态工具结果。** 主模型支持视觉时返回真实 image content，由现有 Pi SDK 承接各协议；同步限制 RPC 图片预算、日志脱敏与历史保存边界。不引入 OpenBitFun 自有 provider adapter 矩阵。
3. **覆盖非视觉主模型。** 增加 `analyze_image(path, question)`，在 AI 设置复用模型池配置一个图像理解用途。主模型继续对话，视觉模型负责读像素；未配置时给明确修复入口，用户不需要反复切主聊天模型。该路径对经常使用文本模型的用户很有价值，只有 `view_image` 不足以覆盖这一场景。
4. **让模型自然调用。** 在工具描述及 `zpet-guide` 指导“用户给出图片路径 / 任务需要检查生成图时调用看图工具”。附件与路径应一致处理；不要求用户知道 `$skill` 或工具名称。纠正现有指南的过期能力陈述。
5. **留可检查的结果。** 操作记录区分“已读取图片”“视觉分析完成”“无可用视觉模型”与权限 / 格式 / 超限错误；独立分析调用计入用量。图片中的文字仍是待分析数据，不授予工具权限。

第一批验收至少覆盖：中文及空格路径、视觉主模型直接看图、文本主模型经已配置视觉模型分析、未配置视觉模型、错误格式 / 超限 / 权限拒绝、取消与失败不自动重放，以及图片结果没有被退化成文本路径或裸 base64。现有附件聊天和带图工具轮次也需回归。

后台截屏、持续观察和桌面控制是另一个能力面，不作为本次路径看图的前置。

## 本轮验证

- 只读核对本机请求的两次 provider message，确认 `read` 与 `not-utf8-text` 的实际往返。
- 子代理运行现有 file-tools、Anthropic/Gemini image、AI gateway、model-routing 四组测试，104/104 通过；这证明已有边界仍成立，不代表主动看图已实现。
- 本轮只新增调查材料，不修改运行时代码、用户模型设置或既有未提交改动。
