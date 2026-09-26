ID: ZP-2026-0022
Kind: maintenance
Priority: P1
Title: Pi 执行层正式集成
Owner: qzq
Created: 2026-09-13
Updated: 2026-09-21
Scope: ai, packaging, licensing, lifecycle
Source: user-request（确认纳入 Pi，推进下一步并先提交当前阶段）
Related: ZP-2026-0018, ZP-2026-0019, ZP-2026-0020, ZP-2026-0021, ZP-2026-0023
Evidence: ../../material/reports/openbitfun-macos-javascript-runtime-distribution-2026-09.md

# Pi 执行层正式集成

## 当前交接摘要（2026-09-17）

- 技术实现、本机安装包与已选路线验收已完成；项目代码 / 素材许可证已于 9 月 14 日由维护者确认并落地，不再等待许可证选择。
- 本任务保持 verifying，只剩公开发行前的许可、凭据和权限边界审阅；尚未公开发行。
- 9 月 21 日发行许可交付已补齐：安装包资源包含 z-pet MIT、角色素材 CC BY-NC-SA 4.0 和分发声明，控制台高级页可查看版本并定位完整许可文件；Pi / Node 既有第三方清单继续随包分发。全应用依赖范围审计仍属于公开发行前审阅，不因本次项目 / 素材许可落包而自动关闭。
- 下方“当前事实”描述本任务 9 月 14 日的集成验收范围；后续助理工作能力和权限扩展由 [ZP-2026-0030](../done/ZP-2026-0030-companion-assistant-v1.md) 承接，最新执行范围见 [Pi 执行层](../../architecture/ai/pi-execution-layer.done.md)。
- 9 月 17 日用户确认开箱即用要求，后续 [ZP-2026-0039](../done/ZP-2026-0039-bundled-node-runtime.md) 已将私有 Node 24 纳入安装包；下方用户自行准备 Node 的取舍保留为历史，不再是当前分发目标。正式发行审阅需包含新增的最小 JIT entitlement（Tauri 同时应用于宿主和 Node）、macOS 13.5 最低系统要求及完整 Node 许可。

## 目标与边界

将已通过 macOS 真实聊天和受限工具实验的 Pi AI / Agent Core 推进为可维护、可分发的执行组件。采用方向已经由 qzq 确认，见 [ADR 0001](../../KB/decisions/0001-own-companion-chat-framework.md)。2026-09-14 技术实现和本机安装包验收完成；同日维护者确认项目许可证（代码 MIT、角色素材 CC BY-NC-SA 4.0，见 [ADR 0002](../../KB/decisions/0002-project-and-asset-licenses.md)）并落地根 `LICENSE` 与素材声明，待公开发行前审阅后归档；尚未公开发行。

Pi 负责模型调用、流式响应和 Agent 工具循环；z-pet 继续拥有会话、人格与上下文策略、凭据存储、工具授权和桌宠表现。不接入完整 coding-agent，不承诺支持 Pi 的全部供应商，不开放任意文件操作或终端。

## 当前事实

- `@earendil-works/pi-ai` / `@earendil-works/pi-agent-core` 锁定 0.85.1，作为构建输入生成独立 worker，不要求安装后的用户准备 npm、node_modules 或源码 checkout。每请求启动一个可信 Node 进程，仍仅匹配既有 OpenCode Go 窄路由。
- macOS debug / release 均可显式选择 Pi；默认 native，Windows / Linux 不启用。受限文件工具仍仅在 macOS debug 显式开启，权限没有扩大，见 [ZP-2026-0021](../done/ZP-2026-0021-pi-file-tool-experiment.md)。
- 安装包 `Contents/Resources/pi/` 包含 worker、版本 / SHA-256 manifest、9 个实际分发依赖的来源清单、版权声明和完整许可文本。Pi 上游发布包缺失的全文取自锁定 v0.85.1；OpenAI 及其内嵌组件的许可一并记录。范围和核对依据见 [第三方许可清单](../../../ops/pi/third-party/README.md)。
- Node 由用户自行准备，不随包再分发。第三方清单仅覆盖新增 Pi 执行资源；项目自身代码、其他既有依赖和角色素材不因此获得授权。仓库根 `LICENSE` 已于 2026-09-14 由维护者确认落地：代码与文档 MIT，角色素材 CC BY-NC-SA 4.0（`src/assets/LICENSE.md`），子模块与第三方许可文本不在根 MIT 范围。
- 长期配置、错误诊断、能力分工与进程边界已回填 [Pi 执行层](../../architecture/ai/pi-execution-layer.done.md)、Provider Integration、AI Gateway 与自有聊天框架。

## 分发取舍（2026-09-14 用户确认）

当前优先级是把 Pi 能力在开源项目的维护能力范围内做好，不追求首版环境绝对干净或绝对无外部依赖。维护者接受用户在 macOS 上自行安装或指定受支持的 Node；需要一定环境配置不构成当前集成阻塞条件。

这不降低正式集成的可复现性要求：“不依赖开发机 Node 路径或仓库源码目录”是指安装后的应用不得偶然复用开发者机器上的硬编码路径、临时源码或未声明依赖，并不等于“最终用户无需准备 Node”。首版应明确运行前提、支持版本和配置方式，并为缺失、版本不兼容或路径无效提供可行动的诊断。

将私有 Node / Bun runtime、签名 sidecar、下载校验、自动升级和卸载流程纳入安装包，作为后续用户体验优化处理，不列入本任务当前完成门禁。外部参照和发布包证据见 [OpenBitFun macOS JavaScript 运行时分发调查](../../material/reports/openbitfun-macos-javascript-runtime-distribution-2026-09.md)。

## 分步验收

- [x] 清点实际分发依赖，交付来源、版权与完整许可文件；构建拒绝未知依赖、版本漂移、许可缺失和未解析的外部 import。
- [x] 维护者确认 z-pet 自身许可证及代码 / 素材边界：2026-09-14 qzq 决定代码 MIT、角色素材 CC BY-NC-SA 4.0；根 `LICENSE`、`src/assets/LICENSE.md`、`package.json` license 字段与 [ADR 0002](../../KB/decisions/0002-project-and-asset-licenses.md) 已落地。
- [x] macOS 安装包移出仓库后的真实二进制自检通过；Node 22.19.0 / 24.19.0、资源定位、ready 协议 / SDK / Node 握手及错误提示已验收。
- [x] 停止、超时 Drop、Channel 断开、窗口 registry 取消、套组切换、worker 崩溃 / SIGTERM、宿主 SIGKILL / stdin EOF 自动验收通过，无迟到文本或取消后新工具执行。
- [x] macOS arm64 `.app` 和选定 Go 文本路由已验收；Windows / Linux 明确禁用 Pi。
- [x] 文本聊天和标题由同一 Pi 流承接；图片在请求前选 native / genai，结构化桌宠工具明确拒绝，emoji 反馈、连接测试、模型发现继续由 z-pet 拥有。关闭 Pi 保留 native 回退；不对 Pi 已覆盖的请求执行双栈重试。
- [x] 仓库测试、构建、文档和子模块检查通过。
- [ ] 公开发行前由维护者审阅许可、凭据和权限边界。本轮只生成本机测试 `.app`，未签名发布、推送或提交 PR。
- [x] 项目 MIT、角色素材 CC BY-NC-SA 4.0 与分发声明进入应用资源目录，控制台提供可发现入口，并由配置测试锁定映射与必要署名。2026-09-21 浏览器三视口（1100×760 / 820×620 / 560×420，DPR 1，`?view=console&section=advanced`）复核关于区块：无横向溢出、按钮与文案无重叠、版本与署名齐全，浏览器环境点击「打开许可证目录」按预期给出降级 toast。

## 2026-09-14 验收回执

- macOS arm64，Node 24.19.0：最终全量 Vitest 202 文件 / 2,027 测试通过，Rust 全量 197 项通过 / 2 个 live 用例默认忽略，TypeScript 检查通过。Pi live 用例另行显式执行成功，见下方真实网络记录。
- `npm run build`、`npm run tauri:build -- --bundles app`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。本机 `.app` 约 42 MiB，Pi 资源 1,334,397 字节；资源产物不入 Git。
- `ops/pi/build-runtime.test.mjs` 验证实际 Pi / OpenAI SDK 的仓库外文本和工具 RPC、非法请求、全 artifact 哈希及重复构建一致性；只给本机 fixture，不访问 provider。Node 22.19.0 下 5 项均通过，ready 约 57-65 ms、峰值 RSS 约 60 MiB；Node 24.19.0 下 ready 约 41-101 ms、峰值 RSS 约 69 MiB，仅为本机样本。
- `ops/pi/check-installed-runtime.mjs` 复制实际 release `.app` 到新临时目录，使用独立 HOME 和 `/usr/bin:/bin` PATH。8 项均通过：Node 24.19.0、22.19.0、无效 Node 路径、22.15.0 版本拒绝、仅配置文件的 Node 路径、无效配置、损坏资源、资源缺失时禁止 checkout 回退；各项退出码和固定 JSON 摘要符合预期。自检不读取凭据或发送模型请求，临时复制品自动清理。
- 真实网络：把 `.app` 移到 `/tmp` 后，以 `ZPET_PI_LIVE_RESOURCE_DIR` 将 native live 用例绑定到该包的 Resources。两个模型各一次流式和一次 `deepseek-flash` 非流式调用成功，凭据仅从原 store 读取。`deepseek-flash` ready 213 ms / 首段 2,310 ms / 总 2,358 ms / ready RSS 61,088 KiB；`kimi-k3` ready 100 ms / 首段 2,286 ms / 总 2,299 ms / ready RSS 60,672 KiB。没有把模型自述当作执行器证据。
- 生命周期补齐：纯文本和待工具请求均响应 EOF；即使 executor 忽略取消，worker 也在短限时内退出。Rust 测试核验 PID 已回收、无成功终态；套组切换测试核验 AbortSignal、旧 / 新会话无迟到持久化及无晚到情绪事件。
- UI 仅新增五类环境错误在既有气泡中的修复提示，没有布局 / 样式变化；错误与历史恢复测试验证类别保真和原始路径 / 敏感字段丢弃。本轮没有重复进行整套桌面聊天手工点击，既有真实 UI 证据沿用 0020 / 0021，新增安装包验证使用真实二进制自检及真实 native / worker 网络链路。
- 复核修正：本机 Pi 错误标为 `native-runner`，不归因到 provider 响应；显式动作工具保持拒绝，避免现有 legacy 流式 builder 忽略 tools。此限制已写入能力矩阵。

## 剩余人工决定

项目自身许可证和代码 / 素材边界已于 2026-09-14 确认并落地（代码 MIT、角色素材 CC BY-NC-SA 4.0，见 [ADR 0002](../../KB/decisions/0002-project-and-asset-licenses.md)），本任务的许可决定项已关闭。剩余人工项仅为公开发行前由维护者审阅许可、凭据和权限边界（含现有素材和全应用依赖范围；Pi 清单不能被当作全应用许可审计），任务继续留在 verifying，发行启动时处理。

## 风险与回滚

Node 子进程不是 OS 沙箱；采用第三方执行器不能替代应用级授权与供应链检查。许可清点、打包试验可先推进，项目许可选择、权限扩大和正式发布必须取得相应人工确认。

当前默认仍为 native；macOS 显式配置后可在 release 使用 Pi，文件工具保留 debug 门控，不迁移用户数据。回退为 `ZPET_AI_BACKEND=native` 或本机配置 `backend: "native"`；开发环境使用普通 `npm run dev:pet`。保留既有聊天和已生成文件。正式默认切换、更多模型 / 系统以及扩大工具范围需独立验收。
