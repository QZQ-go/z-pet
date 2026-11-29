ID: ZP-2026-0176
Kind: feature
Priority: P2
Title: Windows NSIS 原位安装与升级体验
Owner: qzq
Created: 2026-11-23
Updated: 2026-11-24
Scope: windows-installer
Source: user-request
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/ops/release-checklist.md

# Windows NSIS 原位安装与升级体验

## 当前交接摘要

自定义模板已接入并通过 Tauri 2.10.1 Windows NSIS 构建。同版本重装和升级的交互测试都从欢迎页直接进入原安装目录页，降级仍展示警告页。隔离 CI 包的首次安装、运行时自检、单实例恢复和卸载验收通过。

`npm test`、`npm run build`、`npm run docs:check` 均通过。NSIS `.exe` 已生成，构建命令最后因本机没有 updater 私钥而在签名步骤退出。应用内更新的已签名发行包路径、旧 MSI 迁移和升级前后 app local data 哈希仍需按发行清单复验。

2026-11-24 起 `windows/installer.nsi` 另叠加了欢迎 / 目录 / 完成页的小Z口吻文案（见 [当日记录](../../records/2026/2026-11/2026-11-24.md)），不触及本任务的跳页逻辑。上述 NSIS 构建结论早于该改动，Windows 复验以当前模板为准，并顺带确认英文 / 简中两种安装语言下页面文案完整显示。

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

## 风险与回滚

- 自定义 NSIS 模板需要随 Tauri CLI 升级核对上游变化。
- 回滚可移除 `bundle.windows.nsis.template` 配置并删除本地模板，恢复 Tauri 默认维护页。
