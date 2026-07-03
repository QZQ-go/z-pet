# Windows Native Renderer Packaged Validation

> 状态：active task；承接 `2026-06-27-windows-native-pet-renderer-roadmap.md` Wave 5 / Wave 6 中 packaged app 验证缺口
> 创建日期：2026-07-03
> 关联路线：`docs/development/2026-06-27-windows-native-pet-renderer-roadmap.md`

## 背景

Windows native renderer 的 dev 与 release-profile dev 证据链已经覆盖 idle、action switch 和 repeated action switching soak。`ops/run-native-renderer-validation.mjs` 当前可复跑的矩阵仍以 `npm run tauri dev` 为启动边界；`idle-release-dev` 只是 `tauri dev --release`，不是 NSIS 安装后的 packaged app。

2026-07-02 的人工 packaged smoke 已经证明这个差异真实存在：安装版实验开关曾经能保存 `windows-native-layered-experimental`，但 packaged runtime 重开后仍回到 WebView。该问题已修复并通过一次覆盖安装后的人工 smoke，但目前缺少可复跑的 packaged validation runner、保存证据矩阵和清晰的 app data / 偏好隔离策略。

本任务的目标是把“安装包人工试过一次”收敛成可重复、可记录、可审阅的发布验证入口；它不改变 Windows native renderer 是否默认启用的产品判断。

## 目标

1. 让 native renderer validation tooling 可以启动并采样 packaged Windows app，而不只覆盖 dev 与 release-profile dev。
2. 为 packaged smoke 保存同 dev runner 一致的证据：run plan、窗口 snapshot、启动路径、测量报告、清理结果和人工观察记录入口。
3. 验证 packaged runtime 中显式实验偏好可以稳定启用 native layered renderer，并且 WebView host 不会首屏闪现后再被隐藏。
4. 明确 packaged validation 如何处理真实用户 app data，避免污染用户当前偏好、套组、位置或聊天数据。
5. 为后续是否需要 packaged action-switch / soak 自动化留下受控决策点。

## 非目标

- 不在本任务中把 Windows 默认 renderer 切到 native。
- 不把 dev-only `VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE` 或 query hook 直接暴露给生产用户路径。
- 不要求第一波完成 NSIS 静默安装、自动卸载或完整发布流水线。
- 不把 packaged validation 做成通用 E2E 框架；首版只服务 Windows native renderer 发布风险。
- 不用 packaged runner 取代人工观察。透明边缘、拖动、点击穿透、右键控制入口、DPI / 多屏和视觉正确性仍需要记录人工结论。

## 当前事实源

- `ops/run-native-renderer-validation.mjs` 当前矩阵：`smoke`、`idle-dev`、`idle-release-dev`、`action-switch-dev`、`action-soak-dev`。
- `idle-release-dev` 启动 `npm run tauri dev -- --release`，window snapshot 虽然指向 `src-tauri/target/release/z-pet.exe`，但仍不是 installed packaged app 证据。
- `src/pet-app/pet-renderer-backend.ts` 已允许 packaged Windows runtime 通过 `rendererPreference=windows-native-layered-experimental` 启用 native backend。
- `src/pet-app/native-renderer-validation-sequence.ts` 仍是 dev-only；packaged action flow 不能直接复用现有 env / query hook。
- 当前 Windows NSIS 产物默认位于 `src-tauri/target/release/bundle/nsis/z-pet_0.1.0_x64-setup.exe`；已安装 app 的 exe 路径需要由 runner 参数或发现逻辑提供。

## Wave 1：Packaged Idle Smoke Runner

目标：在不自动安装 / 卸载的前提下，先让 runner 能验证一个明确的 packaged app exe。

工作项：

- 为 `ops/run-native-renderer-validation.mjs` 增加 packaged smoke 矩阵，例如 `packaged-smoke` 或 `idle-packaged-smoke`。
- 增加 `--app-exe <path>` 参数，要求调用方显式传入已安装或 unpacked packaged app 的 `z-pet.exe`。
- packaged case 直接启动 `--app-exe`，不走 `npm run tauri dev`，并在 `window.json` / run plan 中记录 exe path、process path、runtime commit / script commit。
- 复用 `ops/measure-visible-pet-performance.mjs` 的 `--mode prod` 或新增更精确的 packaged mode metadata，避免和 `release-profile-dev` 混账。
- 等待 native layered window title 或 packaged app 主窗口 title，并保存窗口枚举快照。
- 清理时只停止本次启动的 app process tree；不要扫描并杀掉用户其他安装版进程，除非路径和本次 `--app-exe` 明确匹配。
- `ops/README.md` 补充 packaged smoke 命令、前置条件和证据保存位置。

验收：

- `--matrix packaged-smoke --dry-run --app-exe ...` 写出准确 run plan。
- 在已安装 app 且实验偏好已开启时，runner 能启动 packaged app、等待 native layered window、采样短 smoke、保存 report 并清理本次进程。
- 报告中能看出这是 packaged app，而不是 `tauri dev --release`。
- 没有要求用户重新构建或重新安装；这些仍由调用方在本波次前置完成。

## Wave 2：偏好与 App Data 隔离

目标：让 packaged smoke 不依赖用户手动打开实验开关，同时不污染真实用户数据。

候选方案：

- 优先支持可配置 app data root / WebView data root 的 packaged validation profile，如果 Tauri / WebView 边界允许可靠隔离。
- 如果无法隔离真实 installed app data，则提供显式 `--use-existing-app-data` 选项，并在 run plan 中记录风险与人工确认。
- 支持 runner 在 validation profile 内预置 `rendererPreference=windows-native-layered-experimental`，只写 app-scoped 偏好，不写 suite-scoped 数据。
- 保存 before / after preference summary，只记录低敏字段，不记录本机完整路径、套组内容、聊天内容或素材 bytes。

验收：

- packaged smoke 可以在隔离 profile 下自动启用 experimental native renderer。
- 使用真实用户 app data 必须显式 opt in，默认不改用户现有偏好。
- 失败时报告能区分：app 未启动、偏好未生效、native attach fallback、窗口枚举失败或采样失败。

## Wave 3：Packaged Action Flow Decision

目标：决定是否需要把 action-switch / soak 也扩展到 packaged app。

可选路线：

- 保持 packaged 自动化只覆盖 idle smoke，把 action-switch / soak 继续留在 dev 和 release-profile dev，并用人工 packaged action smoke 补充发布观察。
- 增加一个 packaged-safe validation command / IPC，只在明确 validation profile 或 signed internal build 中启用，触发现有 runtime command 链路，而不是让 native renderer 直接解释动作。
- 增加独立 packaged validation build flavor；该方向只有在发布前必须自动复跑 action soak 时才值得做。

决策条件：

- 如果 packaged idle smoke 继续暴露安装包专属问题，优先补 action smoke 入口。
- 如果 packaged idle smoke 稳定、release-profile dev action soak 稳定，且没有用户路径能在 packaged runtime 自动触发同类动作切换，则可以暂缓 packaged action automation。
- 任何 packaged action hook 都不能成为普通生产用户可随意触发的隐藏后门。

## 证据口径

第一波正式记录至少包含：

- `RUN_PLAN.md`
- 每个 case 的 `window.json`
- packaged app stdout / stderr 或等价启动日志，如果可捕获
- `ops/measure-visible-pet-performance.mjs` 生成的 Markdown report
- exe path、process path、app version、script commit、runtime commit
- 手工观察摘要：native 是否可见、WebView 是否未闪现、透明边缘、拖动、点击穿透、右键控制台、退出清理

本机 raw report 继续放在 gitignored `local/performance/visible-pet/native-renderer-validation/`。长期文档只回填简短摘要和关键判断。

## 完成条件

- `ops/run-native-renderer-validation.mjs` 至少支持 packaged idle smoke。
- `ops/run-native-renderer-validation.test.mjs` 覆盖 packaged matrix、`--app-exe` 参数、run plan metadata 和 unsupported 参数错误。
- `ops/README.md` 记录 packaged smoke 的前置条件与命令。
- `docs/development/2026-06-27-windows-native-pet-renderer-roadmap.md` Wave 5 回填 packaged runner 的完成状态与首轮证据摘要。
- 如果 Wave 2 或 Wave 3 被判断暂缓，本文记录原因，并把剩余工作明确移到 deferred 或 native renderer roadmap 的开放问题中。

