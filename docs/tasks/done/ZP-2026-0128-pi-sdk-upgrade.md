ID: ZP-2026-0128
Kind: maintenance
Title: Pi SDK 升级至 1.3.0
Created: 2026-10-18
Updated: 2026-10-25
Scope: pi-execution-layer
Related: docs/architecture/ai/pi-execution-layer.done.md

# Pi SDK 升级至 1.3.0

## 当前交接摘要

用户已确认升级并要求提交现有工作。任务分支 `codex/pi-sdk-1.3.0` 已将 Pi AI / Agent Core 从 0.85.1 精确升级至 1.3.0，完成 SDK API、资源清单、native preflight / ready 握手和许可迁移。Pi 专项 250 项、相关 Native 集成、生产前端构建、macOS 应用包 15 项安装自检与文档检查通过。升级阶段的低并发全量曾为 4,312 通过 / 24 失败，失败名单与原 HEAD 基线逐项相同；这是下文保留的历史记录。

2026-10-25 收尾复核：后续 [ZP-2026-0129](ZP-2026-0129-ai-upstream-runtime-convergence.md) 已完成集成基线门禁和平台补验。macOS 的退役后 WebView、随包运行时 15 项自检、安装包内真实 provider 回执见 [macOS 报告](../../material/reports/pi-macos-post-retirement-acceptance-2026-10-21.md)；Windows 的 NSIS / 私有 Node 见 [安装验收](../../material/reports/pi-windows-x64-acceptance-2026-10-21.md)，WebView 三进程链路和已安装包内真实 provider 分别见 [WebView 报告](../../material/reports/pi-windows-x64-webview-e2e-acceptance-2026-10-21.md)、[真实聊天报告](../../material/reports/pi-windows-x64-live-chat-acceptance-2026-10-21.md)。这些后续证据补齐原升级任务的合入基线、Windows 包和 provider 等待项，任务据此移入 done；不改写 10 月 18 日原升级分支的失败记录。

本轮只核对现有代码、精确 SDK 版本和既有报告，没有重跑上述桌面 / 真网验收。正式发行签名与应用内更新仍由 [ZP-2026-0112](../blocked/ZP-2026-0112-desktop-release-and-update-strategy.md) 承接，不由 SDK 升级收尾自动批准。

## 验收标准

- SDK 精确版本及锁文件一致；真实 SDK 的聊天、工具循环、取消、错误、无密钥请求和预算限制回归通过。
- 迁移 `shouldStopAfterTurn` 为 `finishTurn`，检查 pi-ai 消息 / 工具上下文变化；不新增默认能力或改变宿主授权边界。
- worker 产物可离开 checkout 运行，manifest / ready 版本与 Rust 校验一致；拒绝旧版资源，许可和传递依赖按实际 bundle 核验。
- `npm test`、`npm run build`、`npm run docs:check` 和相关 Rust runtime / transport 集成测试通过；受环境限制的验证如实登记。
- 当前事实回填 Pi 执行层、provider 接入和运行资源文档。

## 风险与回滚

0.87.0 移除旧停止钩子；1.x SDK 及传递依赖可能改变请求构造和工具事件。必须以真实 SDK 和本地可复现 provider fixture 验证，不只改版本字面量。Node 运行时和 JSONL 协议沿用现有版本。

0129 已删除 `ZPET_AI_BACKEND` 及旧 native 执行器，不能再按请求回切。应急回滚以整个已验收应用 / worker 版本为单位；依赖、lock、worker 和 native SDK 校验必须整体匹配，不能混用新旧 manifest 或 worker，也不回滚用户连接或聊天数据。

## 上游依据

- npm 包 `@earendil-works/pi-agent-core@1.3.0` 与 `@earendil-works/pi-ai@1.3.0` 的发布元数据、完整性和类型 / 实现。
- 上游版本标签：`https://github.com/earendil-works/pi/releases/tag/v1.3.0`。
- 旧版引入依据保留在原任务与 ADR，不覆盖历史记录。

## 实现与审阅

- `package.json` / lock 精确锁定两个 Pi 包 1.3.0；`finishTurn` 接替已移除的 `shouldStopAfterTurn`。
- 使用 `getCurrentTools(context.messages)` 读取 transcript 工具声明；预算耗尽时仅对本次模型请求追加 `toolsRemoved`。保留人格、工作区、历史、工具结果及其他尚有预算的工具。新增搜索独立预算、66 轮上限与上限后越权工具拒绝回归。
- Native 统一 `SDK_VERSION`，worker / fixture / 安装自检同步 1.3.0；新增旧版 ready、旧版及非目标 patch manifest 的拒绝测试。JSONL 仍为 v6，私有 Node 仍为 24.21.0。
- 实际 bundle 为 5 个 npm 包，按官方 tarball integrity 和安装文件逐字节核验；补齐 Pi v1.3.0 官方完整 LICENSE，构建将 reviewed integrity 与 lock 强制比对。详细依据见 `ops/pi/third-party/README.md`。
- 独立兼容性复核未发现可复现的新增高/中严重度问题；原始工具 JSON、业务白名单与 SDK schema 校验保留。

## 验证记录（2026-10-18，macOS Apple Silicon）

验证使用私有 Node 24.21.0。本机系统 Node 22.15.0 低于 SDK 要求，不用作 SDK 验收运行时；本机忽略目录 `local/pi-upgrade-node-bin/node` 指向随包 Node，命令前置 `PATH="$PWD/local/pi-upgrade-node-bin:$PATH"`。这是本机复现辅助路径，不是发布依赖。

| 验证 | 结果 |
| --- | --- |
| `npx vitest run ops/pi --maxWorkers=2 --minWorkers=1` | 10 文件 / 250 项通过；包括真实 SDK、独立 worker、取消、无密钥、错误、预算、历史、资源可复现性和许可 |
| `npm run build` | 通过；生成 SDK 1.3.0 worker、私有 Node manifest，然后通过 `tsc && vite build`；保留既有大 chunk 提示 |
| Tauri debug `.app` 构建与 `ops/pi/check-installed-runtime.mjs` | 构建通过 / 安装自检 15 项全部通过；实际 app 复制到 checkout 外验证 |
| `npm run docs:index` / `npm run docs:check` | 通过；最后一次文档修改后再次检查 |
| `cargo test --manifest-path src-tauri/Cargo.toml --lib commands::ai::pi_ -- --nocapture` | 25 通过 / 2 ignored；其中本地诊断 ignored 项另行通过 |
| `cargo test --manifest-path src-tauri/Cargo.toml --lib commands::ai::streaming::pi::assistant_integration -- --include-ignored --nocapture` | 4 通过，覆盖真实 bundled SDK 七工具、文件审批/拒绝/取消、搜索来源和工作生命周期 |
| `cargo test --manifest-path src-tauri/Cargo.toml --lib commands::assistant::history_integration_tests -- --nocapture` | 1 通过，真实 worker + native skill/history broker |
| `cargo test --manifest-path src-tauri/Cargo.toml --lib development_journal_captures_real_worker_http_failure_and_survives_process_read -- --ignored --nocapture` | 1 通过 |
| `rustfmt --check` / `git diff --check` | 通过 |

### 全量测试与升级前基线

首次 `npm test` 为 339 文件、4,305 通过 / 31 失败。Pi worker abrupt-host 测试使用默认 1 秒等待，在并发编译/测试时超时；已与同文件其他生命周期测试统一为 10 秒，最终 Pi 250 项全过。另 6 个界面测试在低并发复跑通过，未修改其产品代码或断言。

最终重新运行 `npm test -- --maxWorkers=2 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/zpet-pi-upgrade-full-final.json`，结果为 **339 文件（336 通过 / 3 失败），4,336 项（4,312 通过 / 24 失败）**。与原 HEAD 基线 24 个失败逐名比对，升级分支新增失败与基线独有失败均为空。命令仍以 exit 1 结束，不宣称全量通过。日志 `/tmp/zpet-pi-upgrade-full-final.{log,json}`。

在 detached worktree 对原 HEAD `b6f275ba7e677d6df9f186bc92d1c49e9f789db8` 使用原 lock 执行 `npm ci --ignore-scripts`，与升级分支分别以 Node 24.21.0、`--maxWorkers=2 --minWorkers=1` 运行以下 7 文件；两边均为 **233 项、209 通过 / 24 失败，24 个失败名称集合完全相同**。基线 lock SHA-256 为 `ce63b30a1481c7224a3af8e8d18852fd577ff062ad3b00e5e307c762e77950a4`，验证后未变。临时 worktree 已删除。

| 测试文件 | 通过 | 失败 | 观察 |
| --- | ---: | ---: | --- |
| `src/console/gallery-panel.test.ts` | 15 | 15 | 默认全部来源、头像过滤及相关选择/菜单 fixture 断言 |
| `src/bootstrap/console-smoke-view.test.ts` | 10 | 8 | 图库 fixture 数量及本机 storage spy 断言 |
| `src/console/surface-state.test.ts` | 6 | 1 | 实际 `all`，旧断言要求 `user` |
| `src/console/action-editor-panel.test.ts` | 28 | 0 | 低并发通过 |
| `src/chat/pet-chat-context-budget-feedback.test.ts` | 5 | 0 | 低并发通过 |
| `src/console/ai-settings-panel.test.ts` | 98 | 0 | 低并发通过 |
| `src/styles.test.ts` | 47 | 0 | 低并发通过 |

历史阶段结论：该升级分支当时全量门禁未绿；以上对照只证明这些失败在升级前存在，不豁免门禁。后续共享工作区重跑结果见当前交接摘要，不覆盖当时的失败证据。本次升级没有扩大范围修改图库或界面行为。

原始本机日志为临时证据，不保证跨会话持久：`/tmp/zpet-pi-upgrade-tests.log`、`/tmp/zpet-pi-upgrade-pi-final.{log,json}`、`/tmp/zpet-pi-upgrade-focused.{log,json}`、`/tmp/z-pet-pi-sdk-baseline-{tests,extra-tests}.{log,json}`、`/tmp/z-pet-pi-sdk-baseline-summary.json` 和 `/tmp/zpet-pi-upgrade-build.log`。Native 首轮结果由本次执行回执记录，未单独保存原始日志；可用上述命令复现。

### macOS 应用包安装自检

以系统 Node 仅启动 Tauri CLI、构建 hook 使用私有 Node 24；避免 Tauri CLI 把私有二进制的 `zpet-node-*` 文件名误认成子命令。以下命令在仓库根目录执行：

```sh
PATH="$PWD/local/pi-upgrade-node-bin:$PATH" /usr/local/bin/node node_modules/@tauri-apps/cli/tauri.js build --debug --bundles app --no-sign --config '{"bundle":{"createUpdaterArtifacts":false}}'
src-tauri/binaries/zpet-node-aarch64-apple-darwin ops/pi/check-installed-runtime.mjs --app "$PWD/src-tauri/target/debug/bundle/macos/z-pet.app" --unsupported-node /usr/local/bin/node
```

生成应用为 `src-tauri/target/debug/bundle/macos/z-pet.app`；没有启动正常桌宠或覆盖日常安装版。检查器将实际 app 复制到临时目录、隔离 HOME/PATH，自检后删除临时副本。15 项覆盖无系统 Node、忽略污染 PATH/NODE_OPTIONS、私有 Node hardened ad-hoc 签名后的握手与真实 loopback HTTP、无效/过旧 Node、Finder 配置、损坏配置、缺失/损坏/版本不匹配 Node、错误架构、旧 SDK manifest、损坏/缺失 worker，全部通过。

命令和原始输出存放于本机忽略目录 `local/pi-sdk-1.3.0-validation/commands.txt`、`macos-debug-app-build.log` 和 `macos-installed-runtime-check.log`，未纳入 Git，不保证跨机器可用。构建使用 `--no-sign` 并仅在命令行关闭 updater 产物；临时副本的 Node ad-hoc 签名只用于验证，不属于正式签名、公证或发布。

### 历史验证边界（2026-10-18）

以下只描述升级当日覆盖；Windows 和真实 provider 的后续补验已在当前摘要关联。

- 未运行使用真实 OpenCode Go 订阅凭据/外网额度的 `live_pi_opencode_go_chat`；模型调用验收采用实际 SDK + 本机确定性 HTTP/SSE fixture。
- 未执行 Windows 新安装包实机验收、正式签名、公证或发布；本次不构成发布批准。
- `npm audit` 报告 6 个既有开发工具依赖告警（`@vitest/mocker`、`nanoid`、`postcss`、`source-map-js`、`tinypool`、`vitest`），对应版本与原 lock 一致，不属于本次实际分发的 5 个 Pi worker 包；未运行扩大范围的自动修复。

## 收尾记录（2026-10-25）

确认 `package.json` 的 Pi AI / Agent Core 与 `pi_runtime.rs` 的 `SDK_VERSION` 均为 1.3.0；SDK 迁移、资源与许可证据保留于本任务，跨平台集成证据归并到 0129。所有本任务范围内的验收已有对应记录，移入 `done/`；正式签名、公证和发布不属于本任务完成结论。
