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

## 未完成项

旧 WiX MSI 的 HKLM 注册卸载迁移仍需最终验证。已生成匹配产品名 `z-pet-qa0176` 和发布者 `qzq`、使用唯一 ProductCode 的最小 MSI。per-user MSI smoke 安装 / 卸载通过，但当前 NSIS 模板只枚举 HKLM 的 x64 卸载项，per-user smoke 不能替代机器级迁移验收。机器级测试需要一次 Windows UAC 提权，以安装这个无应用载荷的隔离 MSI，再让当前 NSIS 调用其原始 `MsiExec.exe /X{ProductCode}` 卸载命令。用户已确认测试，但本次 PowerShell `RunAs` 返回“操作已被用户取消”；提升后的 runner 未启动，确认没有安装 MSI、NSIS、注册表标记或运行测试应用。需要用户实际批准 UAC 提示后重试。该缺口完成前，ZP-2026-0176 保持 verifying。
