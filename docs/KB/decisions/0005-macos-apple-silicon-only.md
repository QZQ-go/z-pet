# macOS 仅支持 Apple Silicon

- Status: accepted
- Date: 2026-09-17
- Updated: 2026-12-18
- Deciders: qzq
- Sources: 用户明确确认“我们不支持 mac Intel 机型，所以不做”；[ZP-2026-0039](../../tasks/done/ZP-2026-0039-bundled-node-runtime.md)。

## Context

文件助理已改为随应用提供私有 Node 24，普通用户无需安装开发环境。实现初期曾准备 macOS arm64 / x64 两套归档，并把 Intel 实机验证列为后续事项。维护者决定收窄 macOS 支持范围，避免引入不打算维护的构建、运行时和验收矩阵。

2026-12-18，维护者在验收 [ZP-2026-0213](../../tasks/done/ZP-2026-0213-compare-nsh-and-webview-idle-animation.md) 后决定将最低系统版本从 macOS 13.5 提高到 14.0，与 NSH 原型的系统要求对齐。渲染器选型另行决定。

## Decision

- z-pet 的 macOS 产品只支持 Apple Silicon（`aarch64-apple-darwin`），最低系统版本为 macOS 14.0，由 [Tauri macOS 配置](../../../src-tauri/tauri.macos.conf.json) 声明。
- 不支持 Intel Mac，不构建、不分发、不维护 macOS x64 或 Universal 安装包，也不安排 Intel 实机验收。
- macOS 私有 Node 仅锁定并分发 arm64 归档。Node 准备脚本在下载前拒绝 Intel / Universal 目标；原生构建拒绝非 aarch64 的 macOS 目标，避免绕过前端构建钩子生成不受支持的应用。
- macOS CI 与发布验收以 Apple Silicon 为准。Windows 等平台的既有支持范围由各自文档维护，本决策不将 macOS 架构限制套用到其他平台。

## Consequences

- 新构建不再支持 macOS 13，也不为该系统维护兼容路径或安排验收。已发布安装包的系统要求不变。
- 文件助理的运行环境仍由产品负责，用户无需配置 Node；私有运行时随应用升级。
- 安装说明和验收清单明确 Apple Silicon 与最低系统版本，不再把 Intel 视为待完成事项。
- 若未来恢复 Intel 支持，需要新的维护者决策及完整构建、签名、运行和文件工具验收；不能仅恢复一项归档配置便宣称支持。
- 本次不迁移用户数据或更改文件访问授权，回滚架构限制需要同步修订决策与构建检查。

## Alternatives

- 同时维护 arm64 / x64：增加当前明确不投入的发布和验证成本，未采用。
- 分发 Universal 应用：仍需要维护和验证 Intel 运行路径，未采用。
