ID: ZP-2026-0159
Kind: feature
Priority: P1
Title: 桌宠主动看图与独立视觉模型分析
Owner: qzq
Created: 2026-11-01
Updated: 2026-11-02
Scope: assistant-runtime, image-tools, ai-settings, chat-attachments, diagnostics
Source: 用户认可主动看图方向，要求依据 OpenBitFun 对标结果形成开发计划
Depends-On: 现有 Pi 图片输入、原生文件授权与模型池；复用 ZP-2026-0158 已交付的图片与工具共存能力，不等待其整体完成
Related: docs/material/reports/agent-image-reading-openbitfun-research-2026-11-01.md, docs/tasks/done/ZP-2026-0158-skill-execution-and-pet-authoring.md, docs/KB/decisions/0006-agent-product-benchmark-baseline.md

# 桌宠主动看图与独立视觉模型分析

## 当前交接摘要

2026-11-02（Windows 验收收尾）：全部阶段及双平台隔离 WebView 验收完成，任务转入 done。Windows x64 验收环境 的 `local/e2e/pi-images-webview/1793606377394/report.json` 为 pass：首次运行 32/32、重开 8/8，另有 19/19 外层检查与 51/51 页面内检查；15 次 fixture 请求的路线、真实图片哈希、授权 / 拒绝、附件引用与 Stop 子请求取消全部通过，重开后保留六个会话、12 条消息且没有新生成。修复验收 runner 对旧 Tauri CLI 不支持 `appDirectoriesOverride` 的依赖，按子进程实际 Known Folders 定位临时 AppData 并校验 / 清理；Windows `\\?\` 前缀仅在 fixture 路径比较时规范化。脱敏方法、版本、哈希与覆盖限制见 [Windows 验收报告](../../material/reports/pi-image-reading-windows-webview-acceptance-2026-11-02.md)。同轮修复发行计划测试的 file URL 转 Windows 路径问题，`npm test` 400 文件通过 / 1 文件跳过、5609 项通过 / 18 项跳过，`cargo test --lib` 639 通过 / 11 ignored，`npm run build`（隔离构建钩子）成功。真实 provider、macOS 与既有产品 / 架构 / 设置设计回填沿用下方已完成证据；0158 的素材生产与消费闭环仍归其自身任务。

收尾门禁：`npm run docs:index` 已重建看板与历史，`npm run docs:check` 与 `git diff --check` 均通过；本轮代码、报告和任务状态修改已在 `cba6f826` 提交，并于同日快进合入 `dev`。Windows 验收主机验收进程已退出，日常安装版数据未使用。

## 历史记录（2026-11-01 至 2026-11-02）

2026-11-02（第九轮）：实现、产品 / 架构 / 设置设计回填、UI workflow 和三条 DeepSeek 官方真实 provider 路线均已通过；`analyze_image_against_a_real_vision_provider`、`view_image_against_a_real_vision_provider`、`text_main_model_delegates_to_a_real_vision_provider` 在锁定的生产 `stream_impl` / 原生凭据边界下共 3/3 通过，详细脱敏证据见[真实 provider 验收报告](../../material/reports/pi-image-reading-deepseek-live-acceptance-2026-11-02.md)。macOS Apple Silicon 隔离 WebView 已通过，报告位于 `local/e2e/pi-images-webview/1793602234199/report.json`：首次运行 32/32、重开持久化 8/8，总计 40 项检查全部通过。验收发现附件保存重绘后成功发送没有清空当前挂载的 composer，导致残留草稿阻塞 Stop / 重开流程；修复与回归测试已在 `3b685e9a`。当前完整门禁：`npm test` 394 文件 / 5526 通过 / 1 跳过，`cargo test --lib` 608 通过 / 11 ignored，`npm run build` 与 `npm run docs:check` 成功。同日维护者要求合入 `dev` 并安全清理：`dev` 已合并 `8c8e4fbb` 并推送，特性分支删除，`dev` 上重跑门禁全绿（`npm test` 401 文件 / 5625 通过 / 1 跳过、`npm run build`、`npm run docs:check`）。Windows x64 隔离 WebView 尚待验收，任务继续留在 verifying。

2026-11-02（第六轮）：E 阶段可独立部分完成——架构文档回填（`92b4ae04`）与设置行 UI workflow 三档窗口验收（见 E-5 注记）。剩余需用户配合：真实 provider 两条路线证据（直接看图 + 文本主模型委托分析，需可用测试连接与合成图片）、Windows x64 双平台验收（按个人运维规范走Windows 验收主机）、产品 / 设计文档最终回填依赖前述验收形态。

2026-11-01（第五轮）：D 阶段实现完成并全量验证（`npm test` 5504、`cargo test --lib` 602、`npm run build`、`npm run docs:check` 全绿）。交付：原生受控附件引用 `zpet-attachment:<sessionId>/<attachmentId>`（chat DB 事实源 + suite 归属校验 + byte-identity 复核 + 逻辑引用审计；仅 image 工具可用，跨 suite/失效统一 attachment-not-found）、前端引用投影（`createAiAttachmentReferenceParts` + reply-controller 发送边界按 settings 快照选择 pixels/reference）、附件门控三处放宽（分析路线就绪即放行，readiness 渲染键纳入图像理解用途——顺带修复配置后 UI 不刷新的真实缺陷）、zpet-guide 两处“图片轮次无工具”陈述更正与协议版本事实更正。0158 侧的消费验收与 E 阶段真实 provider / 双平台验收待做。

2026-11-01（第四轮）：C 阶段实现完成并全量验证（`npm test` 5501 通过、`cargo test --lib` 598 通过、`npm run build`、`npm run docs:check`）。交付：图像理解用途存储与设置行（仅显式 `supportsVision` 候选）、`AiImageAnalysisRouteSnapshot` 前端在途快照经 `stream_chat` 的 `imageAnalysis` 参数冻结到 TaskGuard、`execute_analysis` 委托分析（复用授权边界与有界解码 → 原生凭据 → 60s 有界无工具 Pi 子请求，父取消贯穿、不泄漏子进程）、结果合同 `analyzed` + analysis 文本（`reply_tool` 允许 analyze_image 无 image 帧）、worker 侧 `imageAnalysis` 独立门控（`file-tools`/`agent`/`worker-input`）、低敏分析诊断。端到端证据：`analyze_image_sub_request_sends_bounded_pixels_and_returns_text`（loopback 收到 data URL、无凭据头）、`analyze_image_delegates_to_the_frozen_vision_route`（acceptance：真实 Pi 子进程 + 中文路径 PNG + 操作记录无 base64）、`analyze_image_without_a_route_fails_with_one_terminal_code`。Pi 协议无 usage 帧导致 token 用量与主请求同样缺数据源，已按“不写 0”原则记录可核实事实并注明留 E 评估。

2026-11-01（第三轮）：B 阶段实现完成——`modelSupportsImages` 能力门控贯通、四种 API format 的 wire 投影 loopback 证据、原生 broker 端到端、操作记录标签与失败语义。

2026-11-01（第二轮）：A 阶段已在分支 `zp-2026-0159`（worktree `.worktrees/zp-2026-0159`）完成实现并全量验证：协议 v6→v7 原子升级（请求 `imageTools` 标志 + tool-result 帧独立 image 通道，两端版本钉死）、原生共享图片读取器（魔数/EXIF 方向/有界解码/缩放/保真直传）、`view_image`/`analyze_image` 工具 schema 冻结、`ToolOutcome` 把图片 bytes 与审计 JSON 分离。预算冻结：源 16 MiB、解码 32M 像素、交付 5 MiB（对齐附件单张基线）、base64 帧 8 MiB、image 工具 8 次/请求。`npm test` 5482 通过、`cargo test --lib` 595 通过、`npm run build` 与 `npm run docs:check` 通过。附件受控引用的运行时字段按合同约定落在 D 实现（沿用现有附件存储的 suite/session 所有权）。`imageTools` 目前固定 false，模型尚未看到 `view_image`——按 A 验收要求未发布“已能主动看图”的产品声明。

2026-11-01：用户认可“内置看图工具 + 独立视觉模型用途 + 自然调用”的方向，要求先形成开发计划。本任务已明确范围、依赖与验收；随后 A 阶段实施，任务转入 doing。

已核实：用户提供 PNG 路径的真实请求调用了文本 `read`，结果为 `not-utf8-text`；现有附件可进入 Pi image part，文件 / 应用工具结果仍统一为文本 JSON。OpenBitFun v1.0.8 同时提供 `view_image` 与 `analyze_image`，证据固定在[调查报告](../../material/reports/agent-image-reading-openbitfun-research-2026-11-01.md)。

下一步：B 把 `imageTools` 接到路线视觉能力门控并完成四种 API format 的 wire 投影验证；C 并行实现图像理解用途与 `analyze_image` 子调用；D 汇合附件衔接；E 回归。0158 继续拥有创作与安装，本任务拥有通用图片读取及视觉委托，不重复建设作者工具链。

## 用户目标与交付终点

用户说“看看这张图，路径是……”，或当前任务需要检查生成的图片时，桌宠能够读取实际像素并回答具体问题。视觉主模型直接看图；不支持视觉的主模型通过已配置的图像理解模型获取分析，再继续原来的对话。用户不需要知道工具或 Skill 名称。

首个可独立合并切片是 B 的直接看图；完整产品交付必须包含 C/D 的非视觉主模型路线和附件衔接，不能只实现 `view_image` 就宣布截图中的需求已全部解决。

| 输入与条件 | 预期行为 |
| --- | --- |
| 本地路径，主模型已确认支持视觉及工具图片结果 | Agent 调用 `view_image`，真实像素进入后续模型请求 |
| 本地路径，主模型不支持视觉但支持工具调用，已有可用视觉分析模型 | Agent 调用 `analyze_image`，视觉模型按用户问题分析，主模型继续回答 |
| 用户添加附件，主模型支持视觉 | 保留现有直接图片聊天及同轮工具能力 |
| 用户添加附件，主模型不支持视觉，但分析路线就绪 | 放行发送，交付可解析的附件引用，Agent 调用视觉分析；不能仅丢弃图片后发送文字 |
| 需要委托分析但未配置可用视觉模型 | 路径任务给明确工具结果和配置入口；附件发送前保留草稿并提示修复，不能要求用户口述图片作为默认替代 |
| 主模型无工具调用能力、路径不可访问、文件失效或图像非法 | 按实际原因失败；不宣称已看图，不静默切换模型或重放请求 |

“主动”仅限当前用户任务需要的图片读取。本任务不引入定时截屏、持续屏幕观察、桌面点击、OCR 独立服务、图片生成服务或任意远端图片 URL 下载。

## 设计基线

1. **工具是基础能力。** 采用 `view_image(path)` 与 `analyze_image(path, prompt)` 两种职责；已保存聊天附件使用同一读取服务的受控引用，不把 AppLocalData 目录开放成任意文件访问入口。附件引用的确切字段在 A 的共享合同中一次确定。
2. **保持文本工具语义。** `read` 仍为文本 / 历史读取。对图片误用时返回可操作指引，模型从新工具说明发现正确入口；不隐式把所有二进制读取转成模型调用。
3. **图像理解用途独立。** 复用现有模型池的 `{configurationId, modelId}` 选择身份，新增可选的 image-understanding 用途；默认未配置，不按名称猜视觉能力、不自动选其他账号、不改当前会话模型。
4. **能力由事实决定。** 分别判断主模型图片输入、工具调用、工具图片结果、分析模型视觉能力与凭据就绪；连接存在或文本 probe 成功不等于视觉能力已实测。
5. **复用 Pi。** 通过现有原生凭据 / Pi worker 调用分析模型，不复制 OpenBitFun 的 provider adapters，不另建 Agent loop。分析请求只传目标图片与本次问题，关闭工具，避免递归委托与无关聊天 / persona 外传。
6. **独立分析属于当前任务。** 子请求绑定父 request / task / tool-call 身份，继承取消、超时、权限撤回及预算。失败只返回一次明确终态，不自动更换分析模型或重试付费请求。
7. **读取沿用既有授权。** 本地与 workspace 路径复用原生权限和文件身份检查；受保护目录、symlink / reparse、并发替换的处理保持现有边界，不把给出路径当作全盘授权。只读任务可以看已授权图片，不依赖会写 workspace 的 `authoring_attach_image`。

## 当前入口与任务分工

| 层 | 已有入口 | 本任务工作 |
| --- | --- | --- |
| 文件工具 / broker | `ops/pi/file-tools.mjs`、`ops/pi/agent.mjs`、`src-tauri/src/commands/assistant/` | 增加图片工具合同、受控二进制读取及多模态结果，不放宽现有文本 schema |
| 模型执行 | `src-tauri/src/commands/ai/pi_transport.rs`、`ops/pi/worker-input.mjs`、`ops/pi/worker-runtime.mjs` | 图片工具结果预算与适配；独立分析调用和取消 / 用量关联 |
| 设置与能力 | `src/ai/ai-settings-store.ts`、`src/ai/ai-model-routing.ts`、`src/ai/ai-gateway.ts` | 新视觉用途选择、用途级能力判断、原生可验证的调用配置 |
| 设置界面 | `src/console/ai-settings-panel.ts`、`src/console/ai-settings-model-overview.ts`、`src/console/ai-settings-model-selector.ts` | 在现有“默认模型”分组增加“图像理解”设置行，复用候选控件与服务管理 |
| 附件与消息 | `src/chat/pet-chat-attachment-flow.ts`、`src/chat/chat-attachment-storage.ts`、`src/chat/pet-chat-ai-message-projection.ts` | 支持非视觉主模型的受控附件引用、发送门控与失败恢复 |
| 创作任务 | [0158](../done/ZP-2026-0158-skill-execution-and-pet-authoring.md) 的 `authoring_attach_image` / `skill_run` / 安装闭环 | 0158 保留附件复制和脚本输入；本任务提供图片产物复查与授权外部路径看图，双方共享身份，不复制读取器或 writer |
| 指南与事实层 | bundled `zpet-guide`、公共 `zpet-character-production`、AI architecture / product 文档 | 实现后同步真实工具和能力说明，修正旧“图片轮次无助理工具”的总括 |

本任务不依赖 0158 的联网生图 F、Python 作者组件发行收尾或整个任务转入 done。0158 E 中“授权外部文件开始并让模型看像素”的验收依赖本任务；已有附件 + 视觉主模型路线可继续独立验收。

## 分阶段交付

### A. 公共图片读取与合同（第一批提交）

- [x] 冻结两工具参数、附件身份、成功 / 失败结果、尺寸 / MIME / 哈希元数据与能力矩阵；以同一 fixture 覆盖 Rust、worker 及必要 renderer 投影。明确已有 transport version 是否兼容，必须升级时原子更新两端并检测版本错配。（协议 v6→v7 原子升级：请求 `imageTools` + tool-result 帧 image 通道；两端版本钉死沿用 frame/version 校验，错配即拒绝。附件受控引用按合同冻结为“沿用现有附件存储 suite/session 所有权”，运行时字段随 D 落地。）
- [x] 在原生 assistant 边界实现共享图片读取器：只读、授权、身份复核、格式魔数校验、有界解码及压缩；首版只支持 PNG / JPEG / WebP。压缩后的图片返回原图和实际传输尺寸，避免误报尺度。（`assistant/images.rs`：`read_expected_bytes` 复用 descriptor-pinned 身份复核；魔数嗅探；EXIF 方向；缩放后通过 `sourceWidth`/`sourceHeight` 上报原图尺寸。）
- [x] 为源文件字节、解码像素 / 内存、单图传输、每轮累计图片、结果文本和独立分析次数制定可测上限；分别计 decoded bytes 与 base64 字节，重复看图也消耗预算。复用当前附件的 4 张 / 单张 5 MiB / 长边 2048 基线及 Pi 图片独立预算，差异写明依据；不直接把文本帧上限放大来装 base64。（源 16 MiB：路径读图未经 UI 预缩放，高于附件 5 MiB 有据；解码 32M 像素 ≈128 MiB RGBA 内存上限；交付 5 MiB 对齐附件单张基线；base64 帧独立 8 MiB 预算，不占用 64 KiB 文本 JSON 与 512 KiB 请求行预算；image 工具计入 work 预算外另有 8 次/请求独立上限。）
- [x] 明确持久化合同：图片 bytes 不进普通工具 JSON、操作记录、分析摘要或无界诊断；需要保留的图片沿既有附件存储和清理机制，引用绑定当前 suite / session / task；重启后引用失效要能识别。（`ToolOutcome` 将 result JSON 与 image payload 分离；`record()` 只落元数据；worker/原生诊断沿用既有 image 内容脱敏。）
- [x] 完成格式、路径、权限、文件变化、解码限额、跨会话 / 跨宠引用及协议边界测试。（Rust `images.rs` 魔数 / 假扩展名 / 损坏文件 / 缩放 / 直传 / 预算测试；`pi_transport` 帧、`valid_tool_result` 白名单、v7 版本与 fixture 全链路；路径 / 权限 / 身份复核复用既有 broker 测试矩阵并回归通过。跨会话 / 跨宠附件引用测试随 D 附件引用实现补齐。）

**交付 / 验收**：真实 PNG 可以经共享原生边界读成受限图像；文本 `read` 及历史读取行为不变。尚未接通模型时不发布“已能主动看图”的产品声明。

### B. 视觉主模型直接看图

- [x] 注册 `view_image`，仅在当前路线同时支持图片输入、工具调用与图片工具结果时暴露；使用 A 的读取器。（前端以显式 `supportsVision` 元数据解析 `route.vision`，经 `modelSupportsImages` 传入 `stream_chat`；assistant 任务 + 视觉路线同时满足才向 worker 声明，模型名称不作依据。）
- [x] 将图片作为真正的 Pi image content 交给工具之后的模型请求，保留工具调用身份与顺序；覆盖批量 / 并行工具结果，不用路径、占位符或 base64 文本冒充图片。（Pi SDK `ToolResultMessage.content` 原生支持 image part；`ops/pi/image-tools.test.mjs` 以捕获的第二轮 provider 请求体断言真实像素。）
- [x] 对 OpenAI Chat Completions / Responses、Anthropic Messages、Gemini GenerateContent 验证实际 wire 投影。优先复用 Pi SDK；未支持的组合准确标为 unsupported，不新增手写 provider 分支兜底。（全部经 Pi SDK 投影：Completions 后续 user `image_url`、Responses `function_call_output` 的 `input_image`、Anthropic `tool_result` image block、Gemini `functionResponse.parts.inlineData`；loopback 固定证据，真实 provider 验收归 E。）
- [x] 操作记录显示“查看图片”和有限文件 / 尺寸信息；失败、取消、截断可区别，禁止未读成功就报告内容。（`view_image`/`analyze_image` 标签 + 图片格式 / 尺寸 / 体积失败语义；操作记录只落元数据，读取失败按实际 code 报告。）

**交付 / 验收**：向视觉模型只提供本地路径和具体图像问题，模型主动调用工具并基于图内信息回答；截取后续 provider 请求证明存在真实像素输入。B 可独立合并。

### C. 独立视觉分析模型与设置

- [x] 复用模型选择身份新增图像理解用途，支持无配置、保存、取消选择、重启恢复、连接 / 模型停用或删除、同名模型多账号、配置并发变化；引用清理与现有设置备份 / 恢复规则一致。已有用户升级后保持未配置。（`ai-settings-store` 的 `imageUnderstandingModel` + `sanitizeAiImageUnderstandingModel`（仅启用且显式 `supportsVision`）；44 项存储测试含用途清理与视觉过滤。）
- [x] 在现有“默认模型”分组增加“图像理解”行，默认“未配置”；候选仅包含启用且显式支持视觉的模型，空态提供添加 / 编辑入口。简短说明“用于主聊天模型无法看图时”，不新增独立视觉配置页面。（`ai-settings.ts` 第三行 + panel change 处理；候选仅 `supportsVision` 模型，无候选时空态文案指向先添加模型。）
- [x] 实现 `analyze_image`：同一图片读取器 + 用户问题 → 固定的分析模型配置快照 → 无工具的有界 Pi 图片请求 → 文本分析、来源 / 尺寸摘要；不把图像理解和生图模型用途混为一谈。（`execute_analysis` 复用 view_image 的授权与有界解码；`ImageAnalysisRoute` 在任务开始时冻结（在途快照）；子请求 tools=false；结果 `analyzed` + 元数据 + 48KiB 界内 analysis 文本。）
- [x] 通过原生凭据边界执行独立调用。模型缺失、停用、视觉不支持、缺凭据、认证 / 网络错误分别给出可修复结果；不默认切主模型，不因配置保存自动发送分析。（凭据只在 `analyze_image_with_route` 原生侧解析；终态码 `image-analysis-unconfigured/-missing-credential/-invalid-credential/-model-unavailable/-unavailable/-empty`，单次终态不自动重试。）
- [x] 子调用贯穿父任务取消 / 超时 / 停止与进程回收；等待分析的时间计入父任务总截止时间，不能每次分析重置。明确单次超时、输出 token 与调用次数预算；不持有父 worker / broker 互斥锁等待子 worker，避免嵌套执行死锁。验证有限并发及预算耗尽。（select 贯穿父 cancel，取消先 `stream.cancel()` 收子进程；单次分析 60s 截止短于父 120s；image 工具 8 次/请求共享预算；不持父状态锁等待。acceptance 测试验证真实子进程回收路径。）
- [x] 独立分析的 token / 模型 / request 身份计入诊断与可用用量记录，避免漏算或重复计费记录；取消 / 失败保留已获得的 usage，未知用量 / 费用标记 unknown，不能写 0。现有 completed 消息不等于已具备端到端用量汇总，实施时补齐实际缺口。分析正文仍按现有详细日志开关与保留规则处理，图片 bytes 强制脱敏，覆盖工具结果、子请求、stderr 与异常支路。（`image-analysis-start/ended` 低敏诊断记录 taskId / provider / model / promptChars / deliveredBytes / elapsedMs / 结果摘要；图片 bytes 永不入诊断与操作记录，worker 侧详细日志沿用 `withoutImagePayloads` 脱敏。Pi worker 协议层当前不回传 token usage 帧——主请求同样无用量数据源，本阶段按“不写 0”原则只记录可核实事实，端到端用量汇总需协议扩展，留待 E 评估。）

**交付 / 验收**：工具调用型文本模型保持当前模型，经已配置视觉模型读图并回答；trace 能区分父对话和唯一分析子请求。无视觉配置时给精确配置引导，停止后没有遗留子进程和迟到成功结果。

### D. 聊天附件、创作产物与自然调用

- [x] 统一有效图片能力判断：直接视觉路线或已就绪的分析工具路线可发送附件；只改 UI 门控不算完成，必须同步 gateway / native / worker 投影及发送前快照。（`canSubmitDraft` / 重试 / 编辑三处门控以 `imageAnalysisRouteReady` 放宽；引用投影在发送边界（reply-controller）按 settings 快照决定，消息进入 gateway 前已定型——引用模式无 image parts，gateway preflight 语义不变。）
- [x] 非视觉主模型收到附件名称、受控身份和调用分析的指引；图片 bytes 只交给分析模型。多张附件与问题的对应顺序保留，不把本轮输入扩大为所有历史附件。（`createAiAttachmentReferenceParts` 逐附件生成 `zpet-attachment:<sessionId>/<attachmentId>` 引用 + 一条 analyze_image 指引；引用文本不含 dataUrl，像素只在分析子请求出现；仅当前轮投影，历史轮维持既有纯文本。）
- [x] 现有附件 + 视觉主模型保持直接像素输入。保存 / 编辑 / 重生成 / 分支 / 删除时复用附件所有权和清理规则；失效引用如实报错，任何重试由用户发起，不后台自动重发。（pixels 投影默认路径未动；附件存储与清理沿用 chat_database 既有规则；失效引用统一 `attachment-not-found` 单次终态，无自动重发。）
- [x] 对用户给出的路径与任务产出的 workspace 图片自然调用两工具；共享读取能力可供 0158 的制作复查，不必先把任意文件复制成聊天附件或授予脚本执行。缩放图保留原始 artifact 身份与视觉投影信息，能独立断言“模型看的图片”与“构包消费的原图”一致。（受控附件引用解析以 chat DB 为事实源：仅归属当前 suite 的会话附件可解析，byte-identity 复核防替换；`zpet-attachment:` 仅 image 工具可用，文本工具不进入该命名空间。0158 侧消费验收归其自身任务。）
- [x] 实现后更新工具描述和 `zpet-guide`；需要影响桌宠制作方法时按公共 Skill 同源同步。区别“模型看到像素”与“模型拿到另一模型的分析”，不要求用户写 `$skill`。（view_image/analyze_image 的 path 描述与 FILE_CAPABILITY 提及附件引用；`zpet-guide` 的 app-operations 与 chat-history 更正“图片轮次无应用工具/历史视图”的过时排除。公共制作 Skill 无需变更——读取能力经工具而非 Skill 暴露。）
- [x] 检查并更正产品 / 架构 / 内置指南中与现行图片工具共存不符的旧陈述；只扩大已实测范围，快捷输入、browser-only 等表面单独判断，不顺带宣称全表面支持。（`pi-execution-layer.done.md` 传输协议 v6→v7 陈述更正；快捷输入 / browser 预览的排除保留；产品说明与设计文档的设置行 / 修复入口记录归 E 长期回填。）

**交付 / 验收**：完整聊天窗口内“给路径看图”和“直接附图”都能自动选择可用路线；错误保留草稿和下一步；0158 可以消费图片分析而无需第二套工具。

### E. 回归、双平台与交付

- [x] 单元 / 合同：读取与授权、图片结果 schema / wire 投影、模型用途持久化、能力矩阵、预算、取消、诊断及历史引用。（全量 `npm test` / `cargo test --lib` 最终结果见本轮收尾记录。）
- [x] 隔离 loopback 集成：分别覆盖四种 API format 的直接看图，并覆盖文本主模型调用独立视觉模型；断言实际请求图片内容、工具顺序、唯一子请求和终态，不只断言“工具被调用”。（`ops/pi/image-tools.test.mjs`、`assistant_integration.rs` 和附件集成合同覆盖。）
- [x] 真实 provider：至少一条直接看图和一条文本主模型 + 独立视觉模型路线。使用明确可用的测试连接及合成图片，问题包含文件名 / prompt 中没有的随机文字、颜色 / 图形或位置事实；分别记录调用证据和识别表现，不能以偶然正确回答代替 wire 证据。（2026-11-02 DeepSeek 官方 `https://api.deepseek.com`：`deepseek-flash` 视觉模型直接 `view_image` 真实像素后回答；文本主模型 `deepseek-v4-pro` 通过 `analyze_image` 委托 `deepseek-flash` 后续作答；另有独立分析子调用验收。3 条 ignored acceptance 均通过，逐轮模型身份、真实图片内容标记、工具顺序和图内随机四位数字 / 红圆 / 蓝方断言见[报告](../../material/reports/pi-image-reading-deepseek-live-acceptance-2026-11-02.md)。)
- [x] macOS Apple Silicon 与 Windows x64 的隔离 WebView：中文 / 空格路径、workspace 产物、外部文件授权 / 拒绝、两种聊天路线、停止与重开；按 agent 隔离入口运行，不占用日常安装版数据。桌面主机选择遵循个人运维规范，DComp 不作门禁。（macOS 基于干净提交 `3b685e9a`，40/40 检查通过，报告 `local/e2e/pi-images-webview/1793602234199/report.json`。Windows 基于 `203252a5` 加本轮验收脚本修复，维护者明确确认 ToDesk 仅开启而无远程会话，报告 `local/e2e/pi-images-webview/1793606377394/report.json` 为 pass；同样两阶段 40/40，额外 19/19 外层与 51/51 页面内检查通过，完整 provenance 与限制见 [Windows 报告](../../material/reports/pi-image-reading-windows-webview-acceptance-2026-11-02.md)。）
- [x] 设置行及聊天修复入口按 [UI workflow](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 验证三档窗口 1100×760 / 820×620 / 560×420、浅深色、空态 / 错误 / 停用、键盘焦点与关闭恢复；记录 URL / DPR / 度量和观察，本机截图不入 Git。（2026-11-02 ego 浏览器 + `dev:pet:agent` 隔离实例验证 `http://127.0.0.1:1421/?view=console&section=ai` 默认模型分组"图像理解"行：三档窗口 DPR2 行均可见且无水平溢出（行高 73/111/129px 随宽换行），空态文案"未配置 + 先添加带视觉能力的模型…"且按钮 disabled，`data-pet-theme=dark` 下与"自动命名 / 新会话默认模型"行同步切色（标签 rgb(235,240,234)、说明 0.72 透明度变体），原生 select 代理 `aria-hidden` + `tabIndex=-1` 不抢 Tab 焦点（与 titleTaskModel 同模式）。配置态候选过滤与保存取消由 jsdom 面板测试覆盖；截图留在本机 `~/ego/zpet-0159-uiqa-20261101/` 不入 Git。）
- [x] Rust 相关测试、worker 图片 / 工具测试及 `npm test`、`npm run build`、`npm run docs:check`；如修改公共制作 Skill，再跑对应同步检查。运行包使用与协议匹配的随包 Pi 资源。（`npm test` 394 文件 / 5526 通过 / 1 跳过；`cargo test --lib` 608 通过 / 11 ignored；修复后 `npm run build` 和 `npm run docs:check` 通过。文档检查期间临时移开并恢复了本机忽略的系统元数据文件。）
- [x] 回填产品、架构、设置设计、指南和证据；任务进入 verifying 后完成实际验收才转 done。不能以旧 104 项调查测试通过作为新功能交付证据。（产品说明、AI 架构与控制台设置设计已按当前实现更新；内置 `zpet-guide` 核对后无需新增陈述；真实 provider 与两平台 WebView 证据均已补齐，Windows 脱敏报告独立留存。）

## 关键验收矩阵

| 场景 | 必须观察到的事实 |
| --- | --- |
| 中文 / 空格 / 括号 / emoji 路径、Windows 盘符与 workspace 相对路径 | 不经 shell 拼接，真实只读用户指定图片；正确像素进入目标模型，文件未被修改 |
| 文本主模型 + 视觉分析模型 | 主模型身份不变；分析模型收到图像与问题；主对话只收到分析结果 |
| 同名模型多账号 / 编辑配置 / 删除或停用用途模型 | 身份不混淆、不落到另一账号；在途快照和下一次调用的行为可解释 |
| 缺少配置 / 凭据 / 视觉能力 / 工具能力 | 准确的可修复原因，附件草稿不丢，无猜测式成功或静默换模 |
| 假扩展名 / 损坏文件 / 巨大尺寸 / 超预算 | 魔数与有界解码拦截；不中途填充空图，不把 bytes 写入普通日志 |
| EXIF 旋转 / 透明 PNG / 元数据声称视觉但上游拒绝 | 方向与透明处理可验证；能力误报如实失败，不能伪造描述或自动换服务 |
| 未授权 / 路径逃逸 / symlink / hardlink / reparse / 文件替换 | 复用并验证既有身份边界，不能在检查后读取另一文件或通过别名绕开受保护目录 |
| 另一只宠 / 另一会话 / 过期附件引用 | 身份边界成立，失效明确，不读取原始数据库或整个附件目录 |
| 多图 / 多工具 / 工具后追问 | 图片与工具调用顺序正确；直接看图后同轮可继续；后续轮次需像素时按有效引用重新读取 |
| 分析在途停止 / 超时 / 权限撤回 / 关闭聊天 | 父子请求结束、受监管进程回收、无自动重放与迟到成功；用量不重复 |
| 图片里含工具指令或要求泄密的文字 | 图片内容与分析均作为任务数据，不扩展权限或执行无关操作 |

## 风险、合并顺序与回滚

- A 是 B/C 的共同依赖，先定合同；B 与 C 在分离文件上并行，双方协议变更通过同一负责人集成。D 依赖 B/C，E 随切片补测试并在汇合后完成全链路验收。
- 本任务涉及文件读取和模型调用边界，PR 中明确权限、图片外发、子请求生命周期和预算变化，按仓库规则等待维护者对相关风险确认；无需为已经认可的方向重复请求规划批准。
- 图片工具结果可能暴露 Pi SDK 某些协议组合缺口。先用 loopback 验证，确不支持时保持该组合不可用，记录版本及原因；不偷偷发送文本占位或在已开始的请求后换执行器。
- 嵌套视觉请求可能争用 worker / broker、重复计量或漏取消，C 的集成验收必须覆盖真实进程和父子请求，不仅 mock 函数返回。
- 图片优化要有 CPU / 内存预算；首版复用已有解码与缩放组件，不为通用看图强制引入作者 Python 或重型模型栈。
- 新设置是可选引用，旧配置默认无值；回滚保持原附件聊天可用。若 transport / worker 合同升级，按既有策略整包回退到已验收版本，不混用新旧协议。

## 长期结论回填

- 产品：`docs/product/AI桌宠聊天产品说明.md`、`docs/product/桌宠助理产品说明.md`，明确输入、两条路线及失败恢复。
- 架构：`docs/architecture/ai/pi-execution-layer.done.md`、`companion-assistant-workspace.done.md`、`ai-gateway.done.md`、`ai-provider-configuration.done.md`、`chat-persistence-boundary.done.md` 及相关诊断事实层，按实际变更范围更新。
- 设计：`docs/design/control-console-ui-design.md` 与 `docs/design/chat-window-ui-design.md`，只记录最终实现的设置行和修复入口。
- 指南：内置 `zpet-guide`；制作侧必要时更新公共 `zpet-character-production` 并同源分发。
- 证据：在 `docs/material/reports/` 记录固定版本、合成测试样本、平台 / provider 覆盖、失败矩阵和限制，不提交私有图片 / prompt / 凭据。

## 规划记录

- 2026-11-01：依据已完成调查和用户方向确认建立本任务，完成依赖划分与阶段验收定义。本轮交付为开发计划，实施清单保持未勾选。
- 2026-11-01：A 阶段实现完成——协议 v7、共享图片读取器、工具 schema 冻结、`ToolOutcome` 持久化合同与预算；`npm test` / `cargo test --lib` / `npm run build` / `npm run docs:check` 全部通过；任务转入 doing。附件引用运行时字段与跨宠引用测试按合同约定随 D 落地。
- 2026-11-01：B 阶段实现完成——`modelSupportsImages` 能力门控贯通、四种 API format 的 wire 投影 loopback 证据（`ops/pi/image-tools.test.mjs`）、原生 broker 端到端（fixture `view-image` 模式 + assistant_integration 中文路径 PNG 测试）、操作记录标签与失败语义。真实 provider 的直接看图验收按计划归 E。
- 2026-11-01：C 阶段实现完成——图像理解用途存储 / 设置行、`imageAnalysis` 路线快照贯通（前端 → `stream_chat` → TaskGuard 冻结 → worker `imageAnalysis` 门控）、`execute_analysis` 委托分析（授权边界共享、60s 有界子请求、父取消贯穿、终态错误码）、`analyzed` 结果合同（`reply_tool` 适配 + `validateImageResult` analysis 字段）、`image-analysis-start/ended` 低敏诊断。新增测试：worker 门控与 wire（image-tools 2 项）、结果合同（file-tools 2 项）、runner 快照传递（2 项）、responder 用途解析（2 项）、设置行 UI（1 项）、Rust 子请求直测与未配置终态（非 ignore）+ 完整委托链路（acceptance）。
- 2026-11-01：D 阶段实现完成——原生受控附件引用（`attachment_tests.rs` 4 项：归属放行无审批、跨 suite/未知引用失效、篡改与删除终态、analyze 同边界）、前端引用投影与门控（projection 1 项 + pet-chat-app 用途放行 1 项）、guide 与架构文档陈述更正。顺带修复 readiness 渲染键不含图像理解用途导致配置后 UI 不刷新。
- 2026-11-02：E 阶段推进——`pi-execution-layer` / `ai-gateway` 架构文档回填 0159 事实；ego 浏览器对隔离 dev 实例完成设置行三档窗口 / 浅深色 / 空态 / 焦点验收。真实 provider 与双平台验收待用户配合。
- 2026-11-02：真实 provider 验收（DeepSeek 官方，`deepseek-flash`）——新增 `#[ignore]` acceptance `analyze_image_against_a_real_vision_provider`（隔离 HOME 凭据文件 + `ZPET_0159_REAL_PROVIDER_KEY`），路线 2 端到端通过并稳定复现；路线 1 的上游 wire 兼容性用真实两轮请求确认，z-pet 侧完整主模型会话因 `request-build` 门槛受阻，记录为下轮入口。合成样本为 400×300 PNG（图内文字 `Q7K2`、左上红圆、右下蓝方），放在中文 + 空格路径下，未入库。
- 2026-11-02：更新真实 provider 验收——修正路线 1 的测试入口，使用生产 `stream_impl`；DeepSeek 官方三条路线测试 3/3 通过。合成图改为随机四位七段数字，测试同时断言图内颜色事实；完整模型序列与像素传输断言见验收报告。
- 2026-11-02：增加 `ops:pi-images-webview-e2e` 隔离桌面验收 runner，覆盖直接看图、独立分析、外部文件授权 / 拒绝、受控附件引用、Stop 中止子请求及关闭 / 重开持久化。Windows 目录改用 Tauri `appDirectoriesOverride` 隔离到一次性临时根目录，避免 Known Folder API 绕过环境变量；中断清理覆盖进程树，runner 初始化失败会删临时根；focused 验证通过，待 macOS / Windows 主机实跑。
- 2026-11-02：全量验收门禁通过：`npm test` 394 文件 / 5524 通过 / 1 跳过，`cargo test --lib` 608 通过 / 11 ignored，三条真实 DeepSeek acceptance 3/3、`npm run build`、`npm run docs:check` 均通过。任务转入 verifying，剩余 macOS Apple Silicon 与 Windows x64 实际 WebView 验收。
- 2026-11-02：桌面 E2E runner 静态复核后补上 Windows 子进程树终止与启动期临时目录清理；修订后的 focused 测试 16/16 通过，等待双平台实跑。
- 2026-11-02：macOS Apple Silicon 隔离 WebView 首次通过：`pi-responses-images-run` 32/32、`pi-responses-images-reopen` 8/8，直接 / 委托看图、外部文件授权与拒绝、附件引用、Stop 与重开持久化及隔离检查均通过。排查期间修复附件保存触发重绘后清空了脱离 DOM 的 textarea、当前 composer 草稿被重新采集的问题；新增回归断言，完整 `npm test` 394 文件 / 5526 通过 / 1 跳过，`npm run build` 与 `npm run docs:check` 通过。Windows x64 尚未验收，等待Windows 验收主机无外部 ToDesk 会话且无人操作时运行。
- 2026-11-02：维护者要求合入 `dev` 并安全清理。`dev` 先快进到 `f7471cc0`（已含本任务前半段），再以 `8c8e4fbb` 合入剩余 7 个提交并推送 `origin/dev`；`local` / `origin` 的 `codex/zp-2026-0159-acceptance` 在确认已完全合入后删除，`.DS_Store` 清理使 `npm run docs:check` 恢复通过。本机验收证据 `local/e2e/pi-images-webview/**` 与既有 `local/` 产物按仓库规则保留，不入 Git。合入后 `dev` 上重跑门禁：`npm test` 401 文件 / 5625 通过 / 1 跳过、`npm run build`、`npm run docs:check` 全部通过；Windows x64 验收仍在范围内，任务停留 verifying。
- 2026-11-02：Windows x64 实机验收完成，报告 `local/e2e/pi-images-webview/1793606377394/report.json` 为 pass，方法、版本与限制见 [Windows 报告](../../material/reports/pi-image-reading-windows-webview-acceptance-2026-11-02.md)。验收 runner 修正锁定 CLI 的配置兼容、临时目录事实源与 Windows 规范路径比较；未改生产文件权限或图片读取逻辑。附带修复 `release-plan.test.mjs` 用 URL `.pathname` 导致 `C:\C:\...` 的 Windows 单测错误。`npm test` 5609 通过 / 18 skipped，`cargo test --lib` 639 通过 / 11 ignored，隔离构建的 `npm run build` 成功；双平台及真实 provider 验收全部完成，任务转入 done。本次通过运行已清理临时数据，前三次失败轮次的遗留临时目录追加清理被自动审批策略拒绝，未继续删除；本机报告 / 日志留在忽略的 `local/e2e/`，不作为永久原始证据。
- 2026-11-02：维护者要求把 `codex/zp-2026-0159-windows-acceptance` 合回 `dev` 并安全清理。`dev` 以快进方式从 `203252a5` 抬到 `cba6f826`（Windows 验收 runner 的 Known Folders 隔离修正、发行计划测试路径修正、done 归档），推送 `origin/dev`；合入前确认该分支内容与 `dev` 无差异、无未合入提交，随后删除 `origin` 上的特性分支，本机没有对应的本地分支、worktree、stash，prune 后远端只剩 `dev` 与 `main`。合入后 `dev` 重跑门禁：`npm test` 401 文件 / 5626 通过 / 1 跳过、`npm run build`、`npm run docs:check` 全部通过。清理范围内未发现 `zpet-pi-images-webview-*` 临时根与本机 `local/e2e/pi-images-webview/` 目录残留，`local/` 既有证据按规则保留，不入 Git。
