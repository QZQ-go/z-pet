ID: ZP-2026-0176
Kind: feature
Priority: P2
Title: Windows NSIS 原位安装与升级体验
Owner: qzq
Created: 2026-11-23
Updated: 2026-12-09
Scope: windows-installer
Source: user-request
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/ops/release-checklist.md, docs/material/reports/windows-nsis-in-place-install-acceptance-2026-12-07.md

# Windows NSIS 原位安装与升级体验

## 当前交接摘要

手动 NSIS 首次安装、同版本重装、升级与降级已在当前模板的隔离 Windows 安装包上验证通过，覆盖英文和简体中文界面、安装目录复用、数据保留及 `allowDowngrades` 开关。应用内 updater 已通过签名下载、原位安装、自动重启和数据哈希复验。旧 WiX MSI 到 NSIS 的 HKLM 卸载迁移也已于 2026-12-09 完成提权实测，原 MSI 卸载、NSIS 安装、数据保留与夹具清理均通过。验收证据见[报告](../../material/reports/windows-nsis-in-place-install-acceptance-2026-12-07.md)。

`npm run build`、`npm run docs:check`、定向 `src/tauri-config.test.ts` / `src/update` 和 Windows Rust `app_update` 30 项均通过。Windows 本机全量 `npm test` 为 6429 通过、16 失败；失败来自该环境未启用的符号链接权限、POSIX 路径语义和进程信号语义，未归因于本任务改动。验收过程与平台差异说明见验收报告。

2026-11-24 起 `windows/installer.nsi` 另叠加了欢迎 / 目录 / 完成页的小Z口吻文案（见 [当日记录](../../records/2026/2026-11/2026-11-24.md)）。本轮复验覆盖了当前模板的英文和简体中文页面。

## 目标

用户手动运行 Windows 安装包时，已有相同或更旧版本的 z-pet 能直接原位安装，不再经过“卸载或保留”维护页。降级仍显示现有确认和保护行为。

## 当前事实与入口

- `src-tauri/tauri.conf.json` 生成 NSIS 安装包；应用内 Windows updater 使用 `passive` 模式。
- Tauri 2.10.1 自带 NSIS 模板为任何已检测到的安装显示维护页，手动升级默认选中先卸载。
- NSIS 的同目录原位更新路径已用于 Tauri updater 和默认模板的“保留现有安装”选项。

## 验收标准

- 新安装流程保持可用。
- 手动安装相同版本和更高版本时不显示维护页，并沿用现有安装目录。
- 安装包版本低于已安装版本时仍显示降级确认，并继续遵循 `allowDowngrades` 配置。
- 从旧 MSI 安装迁移到 NSIS 时保留 Tauri 原有卸载路径。
- 原位升级期间不运行卸载器，不删除 app local data。
- 应用内 updater 的 `passive` 路径保持可用。
- 运行 `npm test`、`npm run build`、`npm run docs:check`，并构建、验证真实 Windows NSIS 工件。

## 实现计划

- 基于与仓库 CLI 版本匹配的 Tauri NSIS 模板增加手动同版本 / 升级的跳页规则。
- 将自定义模板接入 Tauri bundle 配置，并覆盖配置路径测试。
- 更新发行清单的 Windows 安装验收范围。
- 执行检查与隔离的 Windows 安装验证，记录结果后收尾。

## 验收记录（2026-12-07 至 09）

- 当前 Windows x64 模板构建了隔离的 `z-pet-qa0176` NSIS 包；独立 Win32 桌面验收使用临时安装目录和专用应用 identifier，未触及日常安装。首次英文安装显示欢迎、目录和完成页，完成页启动与桌面快捷方式默认勾选，验收器取消两项后完成。相同版本的简体中文重装直接进入安装目录页并复用路径，0.3.1 升级也直接进入目录页并复用路径。两次都保留 Local / Roaming AppData 哈希且未调用注册的卸载器探针。
- 从 0.3.1 安装较低的 0.3.0 显示英文降级提示；`allowDowngrades=true` 时“保留现有安装”可用，false 时禁用。取消降级后注册版本仍为 0.3.1。
- 隔离应用内更新用临时 minisign 密钥、本地 HTTPS feed 和唯一 identifier 执行 0.3.0 → 0.3.1。manifest 发现、签名包下载、NSIS 原位替换、自动重启、原安装目录和 AppLocalData canary 均通过，启动回执版本与新进程启动时间一致，设置和 canary SHA-256 前后相同，pending intent 在新版本启动后清除。验收回执和构建证据在被忽略的 `local/verify/nsis-0176-cda54532/` 下。
- 第一次 updater 运行暴露两项问题：测试配置公钥能用于 Tauri updater 插件，但 Rust 补充验签器读取源码默认 `tauri.conf.json`，拒绝了按打包覆盖公钥签名的包；此外 /P updater 参数仍显示语言对话框。验签器现读取 Tauri 最终生效的应用配置，签名覆盖回归测试加入 `app_update`；NSIS 现只在非 passive 启动时显示语言选择。修正后的隔离 updater 再跑通过，安装器进程无语言对话框或其它页面。
- 旧 WiX MSI 的 HKLM 迁移于 2026-12-09 通过真实 UAC 验收。runner 安装唯一 ProductCode `{1E73EA43-918D-4C3E-9982-BB30A338976C}` 的 `z-pet-qa0176` 0.3.0 MSI，确认其机器级卸载注册与标记后启动当前 0.3.1 NSIS。实测维护页选择卸载、Windows Installer 确认框、NSIS 安装目录页和完成页，NSIS 自动卸载原 MSI 并完成安装。runner 验证新 NSIS 注册、二进制与卸载器，且 43 个既有 profile 文件哈希不变。最终回执为 `ExitStatus=0`、`MSIRegistered=false`、`MarkerRemains=false`、`InstallFolderRemains=false`、`CleanupErrors=[]`。结构化回执、界面截图与 MSI 日志保存在忽略目录 `local/verify/nsis-0176-cda54532/msi-fixture/`。
- 验收时修正了忽略目录内的 PowerShell 7 启动参数和 UI driver 缺陷，包括截图封装、中文 MSI 确认按钮选择与页面断言。产品代码没有因此产生额外改动。一次失败尝试留下的 MSI 确认进程按唯一 ProductCode、注册表标记、启动时间与 NSIS 父进程核对后停止，后续 runner 清理成功并恢复原安装语言注册表快照。
- 工程验证：`cargo test --lib --no-run` 通过，添加 Common-Controls v6 manifest 后 Windows `app_update` 30 项通过。Rust 全量测试为 844 通过、22 失败、20 忽略，失败依赖该 runner 不提供的 symlink 创建与 POSIX 路径语义；日志保留在忽略目录。`npm run build`、`npm run docs:check`、`npx vitest run src/tauri-config.test.ts src/update`（19 项）通过。Windows 全量 Vitest 6390 项通过、16 项因该 shell 的 symlink / POSIX 路径 / SIGKILL 语义差异失败；日志保留在忽略目录。

- 2026-12-09 最终检查中，`npm run build`、`npm run docs:check` 和 `git diff --check` 通过。全量 `npm test` 有 6429 项通过、16 项失败、22 项跳过。16 项失败分布在 6 个 ops 测试文件，涉及 Windows 未启用的符号链接权限、POSIX 路径分隔符断言和子进程 `SIGKILL` 语义，未涉及本任务安装器改动。完整日志保存在忽略目录 `local/verify/nsis-0176-cda54532/npm-test-final.log`。

## 风险与回滚

- 自定义 NSIS 模板需要随 Tauri CLI 升级核对上游变化。
- 回滚可移除 `bundle.windows.nsis.template` 配置并删除本地模板，恢复 Tauri 默认维护页。
