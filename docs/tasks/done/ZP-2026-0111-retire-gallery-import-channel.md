ID: ZP-2026-0111
Kind: maintenance
Priority: P1
Title: 退役硬编码私人路径的临时图库导入通道
Owner: qzq
Created: 2026-10-08
Updated: 2026-10-08
Scope: tauri-commands, suite-import
Source: personal-asset-library-migration
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/architecture/assets/pet-suite-package-and-asset-store.done.md

# 退役硬编码私人路径的临时图库导入通道

## 目标

删除历史路径 `src-tauri/src/commands/gallery_import.rs` 及其前端配套——一组硬编码 `/Users/qzq/Pictures/Z-Pet图像资源/...` 单机绝对路径的临时图库 reimport 通道。正式替代通道（控制台套组面板「导入文件 / 导入目录 / 安装 Hatch 结果」，`suite_package.rs` + 原生对话框 + policy 授权链）已长期可用，本通道仅作者本机可用且契约 `paths: bundled-resource-root` 声明与实际读取目录不符。

## 当前事实与入口

- 正式通道（保留，不受本次影响）：`src/console/app-rendering.ts` 按钮渲染、`src/console/suite-package-actions.ts` importer 装配、`src/suite/pet-suite-package-open*.ts` 原生对话框、`src-tauri/src/commands/suite_package.rs`。
- 存量数据：已通过旧通道导入的 `user-ganyu-suite` / `user-firefly-suite` 套组是持久化偏好中的普通套组，由通用 suite library 代码读取，删除通道不影响其显示与切换；仅失去「重新导入刷新」能力（退役目标本身）。需要刷新时可导出/重导 `.zpet` 走正式通道。

## 变更清单

删除（8 文件，以下均为旧路径，2026-10-08 删除）：

- 旧路径 `src-tauri/src/commands/gallery_import.rs`
- 旧路径 `src/gallery/pet-gallery-import.ts`、`src/gallery/pet-gallery-import.test.ts`
- 旧路径 `src/suite/pet-ganyu-suite-import.ts`、`src/suite/pet-ganyu-suite-import.test.ts`
- 旧路径 `src/suite/pet-firefly-suite-import.ts`、`src/suite/pet-firefly-suite-import.test.ts`
- 旧路径 `src/suite/bundled-suite-import-preferences-port.ts`（唯一消费方均在上述删除集内）

修改（5 处）：

- `src-tauri/src/commands/mod.rs`：删模块声明
- `src-tauri/src/lib.rs`：删 use 项与三行 invoke_handler 注册
- `src-tauri/src/commands/policy.rs`：从 `include_str!` 扫描列表删 `gallery_import.rs`（编译期强耦合）
- `contracts/tauri-command-policy.v1.json`：删 `gallery-import` domain 行（与 lib.rs 注册必须同提交，否则注册集合一致性测试失败）
- `src/bootstrap/console-view.ts`：删 URL 参数分支（`dryRunGanyuSuite` / `importGanyuSuite` / `dryRunFireflySuite` / `importFireflySuite`）与 port 构造，保留 `mountConsoleView` 主体

文档同步：AGENT_NAV、architecture overview / codebase-organization / pet-suite-package-and-asset-store / pet-suite-profile-boundary / pet-asset-geometry-boundary 已更新；ZP-2026-0067 消费者表加历史注记；navigation 历史研究文档按「历史正文不重写」规则不动。

## 非目标、风险与回滚

- 非目标：不改正式 suite package 导入链路；不迁移 URL 参数功能（无外部使用证据，全仓 grep 仅剩被删代码与文档记载）。
- 风险：Tauri 权限契约变更（删 policy domain 行）与命令注册强耦合，见上；对存量套组只读无影响。
- 回滚：revert 本提交即可恢复通道（私有数据不在删除范围内）。

## 验收

- `npm test`、`npm run build`、`npm run docs:check` 全绿。
- CI 双绿（2026-10-08，run 176）：`CI / checks`（vitest 全量）与 `CI / macos-compile`（cargo 编译 + Rust 测试，覆盖 `policy.rs` 注册集合一致性与 `include_str!` 边界）均 success。
- 替代能力验收（仓外事实）：作者私人工具链（zpet-personal-ops skill 的 Python 打包器 `build_zpet_package.py`，零第三方依赖）已从同一素材目录产出 `.zpet`，与既有 Node 版产物 manifest 语义一致、34/34 资产逐文件 sha256 一致；新角色走 `.zpet` 正式导入。

## 收尾记录

- 2026-10-08：经 PR #24 rebase 合入 `dev`（799b3a2a）；维护者确认豁免独立 PR 等待，按 dev → main 统一 PR 策略后续合并。CI 首跑因 runner（mymac）外网抖动连续三次失败于 `npm ci` 拉包（ECONNRESET / ETIMEDOUT / undici 超时），与代码无关；为 runner HOME 配置 npmmirror registry 后网络恢复窗口内重跑通过。Windows runner 侧 `windows-manual.yml` 为手动触发，未在本次范围。

## 交接摘要

- 已完成：全部代码、文档、门禁与 CI 验证；任务收尾。
- 后续（非本任务）：dev → main 统一 PR 时随批审阅；runner npm 镜像配置属仓外运维事实，已记录于私人 skill（zpet-personal-ops gitea-runner 运维）。
