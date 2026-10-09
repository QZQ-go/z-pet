ID: ZP-2026-0112
Kind: feature
Priority: P1
Title: 桌面发行与应用内更新策略
Owner: qzq
Created: 2026-10-09
Updated: 2026-10-09
Scope: release-updater
Source: 用户提出开源桌面应用更新体验与发行策略需求
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/material/reports/open-source-desktop-update-strategy-2026-10.md

# 桌面发行与应用内更新策略

## 当前交接摘要

本任务当前只完成外部调研和开发方案，尚未修改运行时代码、Tauri 配置或发行 workflow。推荐采用 Tauri v2 updater 的签名整包更新：延迟 / 周期检查，下载和安装分离，用户主动重启更新。正式开工前需要维护者确认发布源、签名密钥托管和 Windows runner 计划。

## 目标

让公开发行的 z-pet 安装版可以在不要求用户手工卸载和重装的情况下检查、下载和安装新版本，同时保持套组、偏好、聊天历史、凭据和其他 app local data 的连续性。

## 方案摘要

- 发行包：macOS `.app` / `.dmg`、Windows NSIS；Linux 以后按 AppImage 或系统包渠道分别处理。
- 更新源：stable 静态 `latest.json`，通过自建 Gitea Release 资产或专用 HTTPS 静态存储提供。
- 安全：Tauri updater 签名强制开启；公钥进应用配置，私钥只进 CI secret；TLS 生产强制。
- 默认节奏：启动后约 30 秒首检，之后 12 小时周期；失败退避；手动检查始终可用。
- 安装体验：更新可用 → 用户选择下载 → 显示进度 → 用户点击“重启更新”。Windows 安装器按平台限制退出并负责安装器侧重启，macOS/Linux 安装后显式 relaunch。
- UI：沿用控制台“高级 → 关于”，展示当前版本、可用版本、变更说明、下载进度和安装 / 重试动作。
- 数据保护：安装前检查 Hatch、AI 请求、聊天流等活动；不强制打断正在进行的本地任务。
- 宿主边界：更新 manager 由 Rust app-managed state 唯一持有，多窗口只订阅状态；安装前由 native quiesce gate 统一处理退出、持久化和活动任务，优先由 native manager 重启，避免扩大 WebView 的 process 权限。
- 策略边界：第一版只承诺失败后重新下载，不承诺跨进程断点续传或把 updater artifact 签名当成 macOS notarization。

完整的竞品证据、发行事实和分阶段方案见 [调研报告](../../material/reports/open-source-desktop-update-strategy-2026-10.md)。

## 验收标准

### 发行基础设施

- [ ] 选定 stable endpoint 和 Gitea/CDN 资产布局。
- [ ] macOS、Windows runner 可构建目标包；Windows 当前 runner 缺失问题有明确恢复或手工发布方案。
- [ ] CI secret 保存 updater 私钥和密码；仓库不出现私钥。
- [ ] 发布产物包含 updater 包、`.sig` 和完整 `latest.json`；缺资产或缺 secret 时 release gate 失败。

### 客户端

- [ ] 已安装版本能在后台检查更新，且不阻塞启动或桌宠运行。
- [ ] 更新状态至少覆盖 idle、checking、available、downloading、ready、installing、up-to-date、error、unsupported。
- [ ] 下载与安装分离；未点击安装前不退出；Windows / macOS 行为按 Tauri 官方限制处理。
- [ ] 签名错误、网络失败、下载中断后的重新下载、重复检查和已下载更新都有可恢复行为；不把跨进程断点续传列为第一版能力。
- [ ] 更新后 app local data、套组、偏好、聊天历史和凭据可读取。

### 验证

- [ ] 单元测试覆盖更新状态机、节流、单飞、资源 close 和错误分类。
- [ ] 隔离静态 endpoint fixture 覆盖版本矩阵、坏签名和失效 JSON。
- [ ] 在至少一个真实 macOS 包和一个真实 Windows 包上完成安装 / 重启更新验收。
- [ ] `npm test`、`npm run build`、`npm run docs:check` 与发行检查清单通过。

## 分阶段计划

1. **前置决策**：确定发布源、keypair 托管、稳定渠道、Windows runner 和 NSIS / MSI 关系。
2. **发行链路**：接入 updater artifacts、签名、latest JSON、Gitea release workflow 和 release gate。
3. **客户端服务**：实现独立 `AppUpdateService`、节流检查、下载进度、安装 / relaunch 与 app-scoped 偏好。
4. **控制台交互**：把状态和操作接入“高级 → 关于”，保持低噪声设置行与可恢复错误反馈。
5. **任务保护与实机验收**：接入活动任务 gate，完成 macOS / Windows 包更新测试和文档回填。

## 风险与回滚

- 私钥丢失会使既有安装无法接收后续签名更新；必须由维护者管理 secret 和恢复副本。
- 当前 Windows runner 已下线；在恢复前不能把 Windows 自动发布当作已验证能力。
- Tauri updater 替换的是整包；如果应用把用户数据错误写入安装目录，更新可能丢数据，因此必须继续使用现有 app local data 边界。
- 首版不做自动回滚；验收必须确认坏签名 / 坏下载在安装前被拒绝，当前版本可继续运行。
- 任务仍处于 `proposed`，方案确认后再移动到 `ready`，不得因本调研文档自动接入 updater。

## 外部证据

- [Tauri v2 updater](https://v2.tauri.app/plugin/updater/)
- [Tauri updater JavaScript API](https://v2.tauri.app/reference/javascript/updater/)
- [Tauri macOS signing and notarization](https://v2.tauri.app/distribute/sign/macos/)
- [VS Code FAQ](https://code.visualstudio.com/docs/supporting/faq)
- [Obsidian updates](https://obsidian.md/help/updates)
- [Joplin AutoUpdaterService](https://raw.githubusercontent.com/laurent22/joplin/dev/packages/app-desktop/services/autoUpdater/AutoUpdaterService.ts)
- [Element Desktop updater](https://raw.githubusercontent.com/element-hq/element-web/develop/apps/desktop/src/updater.ts)
- [KeePassXC release notes](https://keepassxc.org/blog/2020-07-07-2.6.0-released/)
- [OpenBitFun Releases](https://github.com/GCWing/OpenBitFun/releases)
- [OpenClaw update CLI](https://github.com/openclaw/openclaw/blob/main/docs/cli/update.md)
- [OpenClaw releases](https://github.com/openclaw/openclaw/releases/)
- [OpenCode repository](https://github.com/anomalyco/OpenCode)
