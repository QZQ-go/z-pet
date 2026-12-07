ID: ZP-2026-0064
Kind: bug
Priority: P1
Title: Windows NSIS CI 实构建与单实例保护
Owner: qzq
Created: 2026-09-20
Updated: 2026-09-22
Scope: ci-windows, host-shell
Source: ZP-2026-0064
Parent: -
Children: -
External-Issue: -
Severity: high
Depends-On: -
Related: -

# Windows NSIS CI 实构建与单实例保护

## 当前交接摘要

代码修复与本机 Windows release NSIS 完整验收已通过，包括静默安装、Pi/Node 自检、隐藏后重复启动恢复、四进程同时冷启动只保留一个可见桌宠，以及同步卸载和清理。前端 2563 项测试、6 项单实例 Rust 测试、构建、文档及子模块检查通过。远端回执已补：PR #19 合入 main 后 run 168/170/171 的 windows-compile 均 failure，失败步骤为 NSIS 打包 `timeout: global`（远端 cargo check 与 single_instance 测试通过）。2026-09-22 维护者决策退役自托管 Windows runner，job 改为手动触发，远端 NSIS CI 验收不再作为本任务遗留；任务收尾。

## 目标

1. Windows CI 真实构建 NSIS 安装器并做静默安装验证，而不是 `--no-bundle` 只编译裸 exe。
2. 为应用接入单实例保护：重复启动第二个实例立即退出，并把已运行实例的桌宠唤起，消除多桌宠/多托盘/多进程并发写数据的风险。

## 当前事实与入口

- CI：`.gitea/workflows/ci.yml` windows-compile job 末步原为 `npm run tauri:build -- --no-bundle`，NSIS 打包路径（图标、`zpet-node` sidecar 布局、`resources/pi` 落盘、WebView2 bootstrapper）从未被 CI 验证；macOS job 有 `ops/pi/check-installed-runtime.mjs` 安装验证，Windows 无等价物。
- 单实例：仓库原先无任何跨进程互斥。`TRAY_ID` 是应用内 ID；两个进程会各自创建托盘与桌宠窗口，并并发写 chat SQLite、窗口状态与 store 文件。1420 strictPort 只能防止多个 dev server，无法替代已安装应用的互斥。
- `--check-pi-runtime` 在 `src-tauri/src/main.rs` 中先于 `run()` 处理，不走单实例握手，CI 验证脚本可反复调用。

## 实现

- `src-tauri/Cargo.toml` + `src-tauri/src/lib.rs`：接入锁定的 `tauri-plugin-single-instance` 2.4.5 并保持为第一个插件。重复启动分派既有 `ShellPresenceAction::ShowPet`，第二进程退出；桌面态恢复主桌宠，聊天停靠态展开并聚焦聊天 Presence。Windows 插件使用 named mutex + IPC HWND，macOS 2.4.5 实际使用 Unix socket，并非空实现。
- `src-tauri/src/platform/single_instance.rs`：插件在发现 mutex 已存在但找不到首实例 IPC HWND 时会放行，额外的启动 mutex 因此串行化 `Builder::build()`；等待超时 / API 失败时拒绝继续启动，处理 abandoned mutex。Ready 前请求先合并排队，避免在 shell state 初始化之前分派。普通启动不强制显示窗口。
- `.gitea/workflows/ci.yml`：真实执行 `--bundles nsis --ci --config ops/pi/tauri.windows-ci.conf.json`，然后执行安装验收，并增加 `cargo test --locked ... single_instance`。修正 Windows cmd 多行步骤中 `npm.cmd` 缺少 `call` 的问题，确保后续 cargo 命令运行；Pi 资源构建失败立即返回非零。
- CI 配置只覆盖产品名、主程序名和 identifier，安装名为 `z-pet-ci`、数据命名空间为 `com.qzq.zpet.ci`，其余资源、sidecar、WebView2 和 NSIS 设置继承生产。Known Folders 不受 APPDATA / LOCALAPPDATA 环境变量重定向，不能把旧脚本的环境覆盖称为数据隔离。
- `ops/pi/check-installed-runtime-windows.mjs` + `inspect-installed-windows.ps1`：安装到含空格路径（`/D=` 最后且不加引号），校验资源哈希和 Node 版本，用不含系统 Node 的 PATH 运行 Pi 自检。只按本次安装路径 / WebView 沙箱识别和结束进程，禁止 `/IM z-pet.exe` 全局清理。隐藏操作通过本次 CI 进程的原生快捷键 handler，Rust 测试核对 ID；不使用绕过 Tao 可见性缓存的 Win32 ShowWindow 隐藏。
- 卸载使用复制后的 uninstaller 加 `_?=<安装目录>` 同步执行，等待主程序、sidecar、资源、安装目录和卸载注册项全部移除。卸载失败保留安装目录与卸载器供恢复，不能先删除文件掩盖残留注册项。预先存在 CI 安装 / 数据时拒绝运行。

## 非目标、风险与回滚

- macOS job 仍只打 `--bundles app` 不打 dmg（同类 gap，另行处理）。
- tauri-cli 首次打 NSIS 需下载 NSIS 工具链到本机缓存：自托管 runner 需要出网或预装缓存；CI 首跑若失败按此排查。
- 单实例 E2E 依赖 runner 会话能创建 WebView2 窗口及注册 Ctrl+Alt+P；如果服务会话限制导致失败，必须保留失败结果再核对 runner，不能跳过并报成功。本次未改 live runner 服务身份 / 权限。
- 本次未覆盖 DComp、安装升降级或正式签名发布。Mac/Linux 的插件路径由依赖提供，本机未实测。
- 回滚：还原插件注册、启动互斥模块和 Windows CI 步骤，无数据迁移。

## 验收标准

- 本地 Windows：`cargo check --locked`、针对性 Rust tests、`npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过；按当时的 runner 说明（`ops/gitea-runner/README.md`，已于 2026-12-07 随 Gitea 工作流移除）实跑 NSIS 构建与完整安装验收。
- CI：windows-compile job 产出 NSIS 安装器且安装验证步骤通过。
- 行为：安装版双开时第二实例立即退出且第一实例桌宠被唤起。

## 证据与回执

- 2026-09-20 本机 Windows x64：NSIS release 构建 exit 0，构建 hook 包含 `npm run build`（Pi resources + tsc + Vite）。安装包 `z-pet-ci_0.1.0_x64-setup.exe` SHA256：`c72e3a4d313143d6d8045542e9bd212b9fecaa6e4f559d244d73a92845b28de5`；随包 Node 24.21.0、Pi SDK 0.85.1、manifest packages 9。
- 安装脚本 exit 0，7 项全部通过：含空格路径静默安装、manifest/private Node、无系统 Node 的 Pi 自检、隐藏后第二实例退出并恢复原 PID 的桌宠、主应用运行时自检、四进程同时冷启动只保留一个可见桌宠、静默卸载。清理后 CI 注册项和应用进程均不存在。
- `npm test`：238 files passed、1 skipped；2563 tests passed、10 skipped。`cargo test --locked --manifest-path src-tauri/Cargo.toml single_instance`：6 passed；覆盖等待/释放/abandoned mutex、Ready 并发请求和原生隐藏快捷键契约。`cargo check --locked`、docs health、submodule check 均通过。
- 本机原始输出是临时日志，不作为永久证据：`%TEMP%/zpet-nsis-build.log`、`zpet-nsis-installed.log`、`zpet-nsis-tests.log`、`zpet-single-instance-tests.log`。上面的命令、版本、校验和与结果摘要是可复核回执；远端 CI conclusion 尚待推送后记录。
- 命令语义核对：[NSIS command line](https://nsis.sourceforge.io/Docs/Chapter3.html)、[Tauri single instance](https://v2.tauri.app/plugin/single-instance/)。长期事实已回填 [Host Shell](../../architecture/host-shell-windowing.done.md) 与 runner 说明。

## 收尾记录

- 2026-09-20：接手未完成改动，修复冷启动竞态、提前激活和不安全的验收清理；完成本机 NSIS 安装 / 运行 / 卸载闭环，进入 verifying 等待远端 CI 回执。
- 2026-09-22：远端回执：run 168/170/171 的 windows-compile 均 failure，失败步骤为 `npm run tauri:build -- --bundles nsis` 报 `failed to bundle project: timeout: global`；同批 checks 与 macos-compile 成功，远端 cargo check 与 6 项 single_instance 测试通过。同日维护者决策退役自托管 Windows runner：ci.yml windows job 改为仅 `workflow_dispatch` 手动触发，runner 注销，其部署目录清理。Windows 侧回归防护退回 macOS 上的 `cargo check --target x86_64-pc-windows-gnu`，发布前按需手动执行 Windows job。本机安装闭环与远端编译结论已覆盖核心验收；远端 NSIS 安装验证未达成，随 runner 退役关闭，不再作为本任务遗留。
- 2026-09-22（追加）：PR #22 合并后实测发现 Gitea 对无匹配 runner 的 `if=false` job 保持 queued 而非 skipped（run 173 windows-compile 永久 queued）。跟进 PR 将 windows-compile 整体拆至 `.gitea/workflows/windows-manual.yml`（仅 `workflow_dispatch` 触发），`ci.yml` 不再包含该 job，push/PR 的 run 只含 checks 与 macos-compile。
