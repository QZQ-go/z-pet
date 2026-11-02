# OpenBitFun 诊断与错误日志调查

核对基线：2026-11-01（Asia/Shanghai）。类型：client-derived，官方固定版本源码与 z-pet 当前实现的只读审计。本文记录外部事实、差距与建议；未实施运行时修改，建议尚未成为产品或架构决定。

后续承接（2026-11-02）：正式开发范围、实施契约与验收见 [ZP-2026-0162：本机诊断可靠性、运行生命周期与低敏取证](../../tasks/verifying/ZP-2026-0162-local-diagnostics-reliability-and-lifecycle.md)。本文保留调研时点的事实与限制；后续进度以任务所在目录及正文为准。

## 结论

z-pet 已有统一低敏事件、SQLite 保留策略、renderer 全局异常捕获、聊天请求关联和独立开发正文日志，不能概括成“没有日志规范”。目前更明显的不足是：普通错误输出没有全面进入诊断体系、通用事件缺少启动/版本上下文、Rust 崩溃没有完整的启动到退出证据链，以及日志存储自身失败时的完整性反馈不足。

OpenBitFun 最值得参考的是把 **统一采集入口 → 分级和模块归属 → 持续落盘 → 启动与崩溃追踪 → 用户可取得的支持包** 连起来。它并非所有层面都更规范：通用日志主要仍是文本，部分规范与默认值存在漂移，诊断 ZIP 原样复制历史日志，没有统一导出脱敏。适合借鉴机制，不适合直接复制其日志格式或隐私边界。

建议保留 z-pet 的低敏 SQLite 与私人请求日志隔离，在其上统一 logger 接口、公共上下文、错误语义和崩溃记录；先修采集可信度，再扩展导出形态。

## 版本与验证范围

- 上游仓库：[GCWing/OpenBitFun](https://github.com/GCWing/OpenBitFun)。本轮 GitHub 官方 API 查询的最新稳定版为 [v1.0.8](https://github.com/GCWing/OpenBitFun/releases/tag/v1.0.8)，发布于 2026-10-29 17:13:32（北京时间），tag 指向 `cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d`。
- 同时核对 main `2644c2ed3c5d0701341d22a14018c12f62c1115e`，提交时间 2026-11-01 02:24:14（北京时间）。原生日志、crash/ZIP、前端 logger、日志规范、FlowChat recorder、诊断设置页和服务层 redaction 等本次关键文件与稳定版一致；下文引用稳定版。没有声称整个 main 与 release 相同。
- z-pet 初始源码审计基线 `f14fa89c40dfb1983cb745aab46334c38c3e6440`；并行工作推进后收尾核对 HEAD 为 `778e5d3a816a95151ee3fa3abd64c0d215a13766`。本报告所列本地诊断核心文件在两次基线间没有变化。
- 上游结论来自官方 API、固定 SHA 的原始源码和源码内测试阅读；没有启动 OpenBitFun 安装包，没有执行上游测试或故障注入。本地差距区分源码事实与控制流推导，未读取用户真实聊天日志。
- 原始源码缓存位于被忽略的 `local/reference/openbitfun-diagnostics-20261101/`，仅供本机复核；固定 SHA 链接是可重取的证据入口。旧 `openbitfun-71bc498a` 快照不作为当前行为依据。

## 1. 业务如何记录一条错误

### 前端：统一带模块名的 logger

前端使用 `createLogger('ModuleName')`，提供 trace、debug、info、warn、error 和 off；规范要求短消息、英文、无 emoji，把补充数据和 Error 分开传入，避免高频正常流程刷日志。统一计时 helper 使用 `durationMs`。

Tauri 环境通过 `@tauri-apps/plugin-log` 进入 native 日志；普通浏览器回退 console。启动时也 patch `console.*`，使存量业务与依赖的 console 输出可进入 native，并保留原 console 输出。桥接是 best-effort，失败不会阻断业务。

错误格式化特别处理 WebKit 的 stack 只有调用帧、不包含 message 的情况，补上 `Error.name: message`；第一层 Error 单独输出 stack，避免 JSON 序列化后只剩 `{}`。它没有自动递归整理所有嵌套 Error/cause。

证据：[前端规范](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/LOGGING.md#L3)、[console 汇流](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/shared/utils/logger.ts#L103)、[Error 序列化](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/shared/utils/logger.ts#L244)、[输出与 scoped logger](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/shared/utils/logger.ts#L331)、[回归用例](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/shared/utils/logger.test.ts#L21)。

### Rust：统一宏与 target 分流

后端通过 Rust `log` 宏和 `tauri-plugin-log` 统一写入。规范要求带 session/request/operation 等上下文、避免敏感数据、统一 `duration_ms`，错误用 Display 格式输出。实现按 target 将日志送往 app、ai、webview、flashgrep 等文件。

普通日志行格式是 `[本地时间][tid:线程][等级][target] message`。前端虽然先构造 level/message/timestamp/context/data，最终也拼成字符串交给 native，时间由 native formatter 输出。**这不是每条都强制携带 requestId/sessionId/errorCode 的统一 JSON 事件协议**；关联字段依赖调用者提供。

证据：[后端规范](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/crates/LOGGING.md#L3)、[目标分流](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/logging.rs#L525)、[文本格式](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/logging.rs#L691)。

### 动态等级与真实默认值

设置页可动态调整日志等级，前后端监听配置变更；前端优先使用 native 注入的 bootstrap 值。没有有效注入值时，前端开发环境 fallback 是 DEBUG，生产是 WARN。Rust `resolve_default_level` 则忽略 `is_debug`、返回 DEBUG，后续配置可覆盖。不能依据规范中“开发 INFO、生产 WARN”断言最终运行阈值。

另一个静态推导限制：原始 console 的转发阈值在 `setLevel` 中只允许调高。生产 console 初始 WARN，之后设置 DEBUG 不会放宽原始 console.debug；scoped logger 的等级仍可放宽。该行为没有实机复现。

证据：[前端初值](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/shared/utils/logger.ts#L216)、[console 阈值](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/shared/utils/logger.ts#L295)、[配置同步](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/infrastructure/config/services/FrontendLogLevelSync.ts#L83)、[native fallback](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/logging.rs#L296)。

## 2. 日志如何落盘和控制容量

| 环节 | OpenBitFun 已实现的行为 | 解释边界 |
| --- | --- | --- |
| 每次启动 | 在 logs root 下创建 `YYYYMMDDTHHMMSS` 目录 | 这里的 session 是进程启动会话，不是聊天会话 |
| 极早期启动 | 安装 `early-startup.log` 文件 logger，每条写入后 flush；运行期切换到 Tauri backend | 能覆盖运行期 logger 尚未就绪的错误，不承诺覆盖 logger 安装前所有失败 |
| 日常日志 | `app.log`、`ai.log`、`webview.log`、`flashgrep.log` 按 target 分流 | 非所有文件在每次启动都必然生成；E2E 有特别目标配置 |
| 轮转 | 常规目标单文件约 10 MiB，1 个活动文件 + 2 个备份；FlowChat 也单独实现同类轮转 | 不代表所有诊断文件和 ZIP 都被全局总字节预算覆盖 |
| 会话保留 | 启动后延迟约 10 秒清理，只保留最近 10 个符合日期格式的启动目录 | 不清理 `diagnostics/` 下累积的导出 ZIP |
| 热路径降噪 | 对依赖与事件路由 target 单独设阈值 | 避免机械 trace 淹没业务现场 |

证据：[早期 logger 与交接](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/logging.rs#L34)、[会话目录](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/logging.rs#L506)、[轮转及 target 阈值](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/logging.rs#L619)、[清理策略](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/logging.rs#L713)。

## 3. 高频聊天诊断使用另一条有界通道

FlowChat recorder 按需启用，仅在 Tauri 环境工作。它记录 sequence、timestamp、performanceTimeMs、location、message、hypothesis 与 data，按 150 ms 或 128 条批量发送，队列最多 1024 条。队列溢出或写入失败后，后续可写入明确的 droppedEntries 和序号范围标记；这比静默丢弃更利于判断证据是否完整，但不是保证永不丢失。

Native 接受 JSON object 批次，单条最多 32 KiB、单批最多 256 条/1 MiB，并按 JSONL 写 `flowchat.log`。这是一条专项诊断通道，不是其全部日志的通用协议；hypothesis 也不应照搬为 z-pet 全局必填字段。

证据：[队列与批次](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/infrastructure/diagnostics/flowChatDiagnostics.ts#L7)、[丢失标记与失败处理](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/infrastructure/diagnostics/flowChatDiagnostics.ts#L182)、[native 校验与写入](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/logging.rs#L439)。

## 4. 全局异常、崩溃与下次启动

前端捕获全局 error、资源错误和 unhandledrejection，区分白屏与普通页面错误；React ErrorBoundary 也接入。z-pet 不是 React 应用，应学习错误采集与启动失败识别，不必移植 React 组件。

Rust 侧建立更完整的生命周期：

1. 启动早期读取上一次 `run-state.json`，再写入本次 appVersion、PID、启动时间、日志目录、startupTraceId、`cleanShutdown:false`。
2. 安装 panic hook，记录 message、源码位置、线程；单独写 `crash-report.json`，包括强制捕获的 backtrace、OS/arch 和构建信息。
3. 正常退出完成清理后标记 `cleanShutdown:true`。
4. 下次启动发现未 clean 且有 crash-report，分类为 crash，向 UI 提供提示；没有 crash-report 则分类为 unclean shutdown，不直接认定崩溃，也不弹同样的 crash 通知。
5. 启动通知和诊断设置页提供打开日志目录、导出诊断包入口。

Panic hook 不能捕获所有原生崩溃、断电或 SIGKILL；它提供系统 crash 报告位置提示，但没有自动收集系统 dump。worker 线程 panic 记录后交运行时处理，不能把任意 worker panic 都等同于整个应用已经退出。

证据：[前端全局异常](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/main.tsx#L85)、[启动状态](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/crash_diagnostics.rs#L97)、[panic 接线](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/lib.rs#L2324)、[crash 报告](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/crash_diagnostics.rs#L182)、[上次退出分类](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/crash_diagnostics.rs#L271)、[启动通知](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/app/App.tsx#L878)。

## 5. 诊断 ZIP 包含什么，哪些地方不能照抄

导出位于 `logs_root/diagnostics/`，包含 `diagnostic-metadata.json`、根 `run-state.json` 和最近 5 个启动目录。Metadata 包括版本、OS/arch、构建类型、PID、当前日志路径/等级、上次异常退出与系统 crash 位置提示。已有启动目录中的常规日志、轮转文件、启动 trace、crash-report 等递归进入 ZIP。

它没有按 requestId、时间范围或用户选定启动会话筛选；也没有文件白名单或 ZIP 总字节上限。16 KiB 读取 buffer 是复制块大小，不是导出容量限制。

尤其需要注意：

- 导出器直接复制文件，**没有调用服务层已有的 `redact_diagnostic_log_text`**；metadata 也含路径。不能因为项目有 redaction 模块就声称整个诊断包完成脱敏。
- 前端通用 logger 本身不自动脱敏。敏感采集开关由部分 producer 使用，例如 EventBatcher 在摘要与完整事件 payload 之间切换；它不是所有日志的统一过滤器。
- 关闭敏感采集开关不会重写过去的日志；ZIP 导出 API 接收空请求，没有“这次按低敏模式重新导出”的参数。
- 设置页的导出确认会区分敏感开关，普通提示也承认可能包含本机路径、环境与错误详情；启动 crash 通知的导出按钮直接调用 API，未走同一确认弹窗。
- 能力文档中的系统/配置健康/恢复表述，比实际 exporter 明确生成的 metadata 更宽；没有独立配置健康报告字段，不能把文档概述当作 ZIP manifest。

证据：[ZIP 内容](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/crash_diagnostics.rs#L213)、[原样文件复制](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/apps/desktop/src/crash_diagnostics.rs#L389)、[独立 redaction 函数](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/crates/services/services-core/src/diagnostics/redaction.rs#L22)、[producer 开关示例](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/flow_chat/services/EventBatcher.ts#L67)、[设置页导出](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/app/scenes/settings/pages/data/DiagnosticsSettingsPage.tsx#L150)、[启动通知导出](https://github.com/GCWing/OpenBitFun/blob/cbe1fb8972b22609fcd2f5d7fc1ac703e18b1d2d/src/web-ui/src/app/App.tsx#L902)。

## 6. 对照 z-pet 当前基础

| 维度 | z-pet 当前事实 | 适合吸收的改进 |
| --- | --- | --- |
| 事件格式 | TS/Rust 已有 id、createdAt、source、surface、category、severity、message、reason、stack、payload | 保留结构化事件，增加稳定事件码、模块与公共启动上下文 |
| 全局采集 | 已捕获 renderer error/unhandledrejection；native 多个命令有显式 producer | 接入漏掉的普通错误与 Rust panic，明确开发者写日志的统一入口 |
| 普通持久化 | SQLite 优先，失败回内存；按级别/天数/条数裁剪 | 补充存储健康状态、fallback 可见性和丢失统计，无需为模仿上游改成纯文本 |
| 聊天证据 | debug-only JSONL，request/run/trace/session 等 ID，阶段、序号和终态，CLI coverage warnings | 把已有成熟关联能力提升到其他模块；不把私人正文混入普通报告 |
| 崩溃闭环 | 未发现统一 Rust logger/panic hook/run-state 恢复链 | 增加早期记录、panic 报告、正常退出标记和下次启动分类 |
| 用户取证 | 低敏剪贴板 JSON，汇总事件、AI trace、最近失败和数据库状态 | 补 appVersion/build/platform/run 身份；再考虑有 manifest 和限额的文件支持包 |

本地基础依据：[诊断架构](../../architecture/local-diagnostics.done.md)、[事件与全局捕获](../../../src/diagnostics/local-diagnostics.ts#L3)、[native facade](../../../src-tauri/src/commands/diagnostics.rs#L36)、[SQLite retention](../../../src-tauri/src/commands/diagnostics_database/retention.rs#L6)、[独立请求 JSONL](../../../src-tauri/src/commands/ai/chat_diagnostics.rs#L132)、[报告组装](../../../src/diagnostics/local-diagnostics-copy.ts#L258)、[CLI coverage](../../../ops/read-chat-diagnostics.mjs#L163)。

### 已找到的具体缺口

1. **普通输出漏接。** 预览关闭失败仅 console.warn；第二实例激活失败、AI 设置广播失败、已安装更新确认失败有只写 eprintln 的路径。并非全部 console/eprintln 都是问题，部分 lib.rs 调用已经同时写诊断事件，应逐处核对。证据：[预览关闭](../../../src/gallery/pet-gallery-preview-app.ts#L834)、[单实例路径](../../../src-tauri/src/platform/single_instance.rs#L33)、[更新确认](../../../src-tauri/src/commands/app_update.rs#L512)。
2. **公共字段与错误语义不足。** 通用事件没有强制 runId/appVersion/pid；native helper 固定 surface=unknown、stack=None，command failure helper 一律 warn；原生 severity/source 等只截断，未校验枚举。普通报告 app 部分只有 view。证据：[native producer](../../../src-tauri/src/commands/diagnostics.rs#L303)、[command 等级](../../../src-tauri/src/commands/diagnostics.rs#L355)、[报告 app](../../../src/diagnostics/local-diagnostics-copy.ts#L308)。
3. **fallback 证据可能被正常查询隐藏。** SQLite 写入失败时进内存 ring；之后 SQLite 恢复，list 直接返回库中数据，不合并 ring，也没有重放。这个控制流说明“近期错误仍在内存，但报告查不到”是可能路径；未做故障注入。证据：[append/list](../../../src-tauri/src/commands/diagnostics.rs#L364)。
4. **清理失败可能被报告为成功。** native clear 忽略 SQLite 返回值；UI 主要按 invoke 是否 reject 判断成功。数据库清理失败时可能仍得到 ok。属于源码控制流结论，尚未实机复现。证据：[native clear](../../../src-tauri/src/commands/diagnostics.rs#L385)、[UI clear](../../../src/diagnostics/local-diagnostics-copy.ts#L340)。
5. **部分全局错误会丢掉原 message。** event.error 缺失时 stringifyUnknownError 返回非空 unknown-error，后面的 `errorSummary.message || event.message` 不会采用实际 event.message。证据：[unknown 转换](../../../src/diagnostics/local-diagnostics.ts#L261)、[全局 error](../../../src/diagnostics/local-diagnostics.ts#L401)。
6. **脱敏规则多份维护。** Renderer/report、native、Pi 等分别实现，路径匹配不完全一致，例如 renderer 的 Windows 反斜杠模式与 native 同时支持正/反斜杠的模式。应共享契约和测试样本，仍保留低敏/私人正文的不同策略。证据：[renderer 规则](../../../src/diagnostics/local-diagnostics.ts#L93)、[native 路径处理](../../../src-tauri/src/commands/diagnostics.rs#L141)。

## 7. 建议的改进顺序（尚未立项实施）

### 第一阶段：让错误记录可靠且可关联

- 明确 scope、eventCode、severity、operation、result、cause/errorCode 的语义；公共 context 提供 runId、appVersion、build、platform、process/window，业务按需补 requestId/traceId/sessionId。沿用已有 ID，避免为同一动作另造不可关联身份。
- 提供统一 TS/Rust 业务 logger facade，先迁移明确漏接的失败路径。是否 bridge console 单独评估；不直接把所有 console 原文无条件送入低敏 SQLite。
- 修复 fallback 查询、清理失败反馈和 event.message 丢失；暴露 sink 状态、降级和丢失计数，保持日志失败不阻断业务。
- 用字段 allowlist 与错误分类保留有效原因；统一 redaction contract fixtures，验证路径、凭据、嵌套错误、截断及重复记录。

### 第二阶段：补齐启动到退出证据

- 增加早期有界低敏启动记录、run-state 和 panic 报告；区分 panic、子进程异常退出、未正常关闭和业务请求失败。
- 正常退出写 clean 标记；下次启动展示可理解的摘要，不把所有 unclean 状态都称为崩溃。
- Panic 路径避免依赖已损坏的业务数据库或复杂异步服务；具体 writer 与锁策略需要实现时验证。

### 第三阶段：增强用户取证

- 先在现有报告补齐版本、平台、运行实例和 coverage；文件导出沿用同一份低敏内容契约。
- 若提供 ZIP，使用明确 manifest、范围、总量/单项限额和截断说明；私人请求正文保持独立、显式选择，不能递归打包整个目录。
- 设置页与崩溃提醒共用导出流程及隐私说明；普通低敏导出不因新增支持包而退化为原始日志分享。

实施验收应覆盖：有/无 Error 对象的前端异常、命令失败等级、相同 request/run 关联、SQLite 写入失败后恢复、清理失败、进程 panic 与非正常终止的区别、轮转/限额、敏感样本，以及日志系统自身失败不会递归刷屏。以上是建议验收项，本轮没有宣称其通过。

## 本轮交付与限制

本轮只新增本报告和 material 导航，未修改运行时代码、未提交或推送。文档链接和 `npm run docs:check` 作为本轮验证；完整测试、构建、上游运行、崩溃注入与导出包实测不属于此次源码调研结果。后续如进入实施，应建立独立任务并遵守仓库对应门禁。
