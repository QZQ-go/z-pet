# Windows NSIS 原位安装与 updater 验收（2026-12-07）

验收对象为 Windows 11 x64（10.0.26300）隔离构建，源代码基线 `dev` / `68757093a4484997abc19890d574fcc350ddc36f`，之后按本任务修正了 app updater 签名信任配置和 NSIS passive 语言页行为。应用标识为 `com.qzq.zpet.qa0176`，产品名为 `z-pet-qa0176`，安装路径与 AppLocalData 均位于该标识的专用位置。测试使用临时签名密钥和仅监听 127.0.0.1 的 HTTPS feed，不接触发行私钥或正式更新源。

## 手动安装流程

当前 NSIS 模板产物的隔离实测覆盖首次安装、同版本重装、版本升级、降级，以及英文和简体中文界面。

- 首次安装显示欢迎、选择目录和完成页，注册表版本与安装位置正确。完成页默认勾选启动应用和创建桌面快捷方式，测试在完成安装前取消两项。
- 同版本简体中文重装直接进入安装目录页并复用原路径。升级到 0.3.1 同样跳过维护页，复用路径。
- 重装与升级前后，LocalAppData 和 Roaming AppData 中预置哨兵文件的 SHA-256 不变，注册表替换的卸载器探针没有执行。
- 从 0.3.1 启动 0.3.0 时显示降级确认。允许降级的安装器保留选项可用，`allowDowngrades=false` 构建则禁用该选项。取消降级后，注册版本仍为 0.3.1。
- 测试后卸载器、专用注册表项、QA AppData 与测试进程均已清理。

临时结构化回执与原始界面证据位于忽略目录 `local/verify/nsis-0176-manual/`。本机回执 SHA-256 为 `F2E40C26D50033C8BF16290658CA094908E20BFC9ED7F7937EB57E1557DEF8AE`，原始截图未提交。

## 应用内更新与数据连续性

隔离包从 0.3.0 执行真实控制台的检查更新、下载、安装操作到 0.3.1。Tauri updater 下载已签名的 NSIS 安装器并按 passive 模式运行。

- Feed 发现目标 0.3.1，包签名通过 Tauri updater 插件和应用层复核。
- 新版本通过 updater 安装命令重启，在原始安装目录运行。HKCU 安装注册与二进制版本均为 0.3.1。
- `app-update-installed.json` 为 0.3.1，时间戳与新进程启动时间相差 1 秒；`app-update-pending.json` 已清除。
- 更新前后的自动更新设置 SHA-256 均为 `9488f2cdc6346468bf57349301f3a3180e7fb993ca7b29d45aeb8052081f88f5`；嵌套 canary SHA-256 均为 `e2a0d57dabead52b8753375e4309dac5152a19b2f6c339ec4a1b9ed3b933b264`。
- 修正后 passive NSIS 安装器没有显示语言选择或任何安装向导页面；进程以 `/P /UPDATE /R /ARGS` 参数执行完成。

修正后 updater 安装器 SHA-256 为 `464D09E2DAE120DA7DF73004DDE498F32451AA623BF0369F2622F8C321AA8F0E`，0.3.0 基线安装器 SHA-256 为 `58E7508B309B2B14F2C0ACCD84E63F4E008663640092C61BC759B97C9BD5B9F2`。签名私钥和包保留在忽略的 `local/verify/nsis-0176-cda54532/`，此次构建没有使用发行公钥。

### 验收中发现并修正的问题

第一次 updater 测试拒绝了临时 QA 公钥签名的包。应用层附加签名检查从 `include_str!("../../tauri.conf.json")` 读取源码默认公钥，而 Tauri 插件使用的是合并 `--config` 覆盖后的应用配置。应用层现在从 `AppHandle::config()` 读取最终生效的 updater 公钥和 `requireSignedVersion`，并新增配置覆盖下的签名验证回归测试。

第一次被动更新还停在英文 / 简体中文语言选择对话框。`src-tauri/windows/installer.nsi` 现在只在非 passive 安装时显示语言选择器。修正后实际应用内更新完整通过。

第一次手动指定英语后 updater 到达 0.3.1，能证明同目录安装和新进程回执，但语言对话框阻断自动流程，因此不作为 passive 通过结果。此行为已修复并通过上述重跑。

## 工程检查

- `npm run build` 通过。
- `npm run docs:check` 通过。
- `npx vitest run src/tauri-config.test.ts src/update`：19 项通过。
- Windows `cargo test --lib --no-run` 通过。在生成的库测试 exe 旁放置 common-controls v6 manifest 后，`app_update` 模块 30 项通过。同一 Rust 库测试 exe 全量执行为 844 通过、22 失败、20 忽略。22 项失败依赖该会话未启用的符号链接创建权限和 POSIX 路径语义，失败都不在 `app_update` 模块；完整输出保留在 `local/verify/nsis-0176-cda54532/rust-tests.log`。
- Windows 本机全量 `npm test`：6390 项通过、16 项失败。失败位于 6 个测试文件，原因包括 Windows shell 的符号链接创建权限、POSIX 路径断言，以及子进程信号语义；与本任务安装器和 updater 改动无关。全量输出保留在忽略目录 `local/verify/nsis-0176-cda54532/vitest-after-trust-fix.log`。
- `docs:check`、格式检查和 `git diff --check` 通过。全局 `cargo fmt -- --check` 会报告本任务之外多个既有 Rust 文件格式差异，未对这些文件做格式化改写。

## 旧 MSI 到 NSIS 的 HKLM 迁移

2026-12-09 在 Windows 11 x64 上完成机器级验收。用户通过 UAC 批准隔离 runner。runner 安装匹配产品名 `z-pet-qa0176`、发布者 `qzq`、版本 `0.3.0` 和唯一 ProductCode `{1E73EA43-918D-4C3E-9982-BB30A338976C}` 的最小 MSI 夹具，并在 HKLM x64 卸载项与专用标记键中确认测试产品已安装。

当前 0.3.1 NSIS 工件 SHA-256 为 `464D09E2DAE120DA7DF73004DDE498F32451AA623BF0369F2622F8C321AA8F0E`。真实向导显示 `Already Installed` 维护页，选择 `Uninstall before installing` 后 Windows Installer 显示卸载确认框。NSIS 调用原 MSI 卸载路径并继续到安装目录和完成页。runner 验证 0.3.1 NSIS 注册及二进制、卸载器均已生成，测试结束后安装进程退出码为 0。

迁移前后 43 个 Local / Roaming AppData profile 文件哈希一致。runner 随后卸载精确 ProductCode、删除唯一 NSIS 测试安装目录并恢复原安装语言注册表快照。最终 `migration-receipt.json` 记录 `ExitStatus=0`、`MSIRegistered=false`、`MarkerRemains=false`、`InstallFolderRemains=false`，无清理错误。界面截图、结构化 UI 报告、MSI 安装与清理日志位于忽略目录 `local/verify/nsis-0176-cda54532/msi-fixture/`，未提交原始截图。

首轮提权验收暴露的是本机忽略验证夹具的问题，包括 PowerShell 7 启动路径、截图函数缺失和中文 Windows Installer 确认按钮文本匹配。仅更新了 `local/verify/nsis-0176-cda54532/msi-fixture/` 下的临时验收脚本，随后完整重跑通过。测试期间一条孤立 MSI 确认进程以 ProductCode、HKLM 标记、启动时间及已退出的 NSIS 父进程做精确核对后停止，runner 最终完成卸载和快照恢复。
## 2026-12-09 最终仓库检查

`npm run build`、`npm run docs:check` 和 `git diff --check` 通过。全量 `npm test` 有 6429 项通过、16 项失败、22 项跳过，失败分布在 6 个 ops 测试文件。失败原因包括 Windows shell 未启用符号链接权限、POSIX 路径分隔符断言，以及 Windows 子进程退出信号与 POSIX `SIGKILL` 语义不同。这些失败与安装器改动无关，完整日志位于忽略目录 `local/verify/nsis-0176-cda54532/npm-test-final.log`。
