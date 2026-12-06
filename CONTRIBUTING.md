# Contributing to z-pet

感谢参与 z-pet 开发。`main` 是稳定集成分支，`dev` 用于日常开发。代码和文档改动通过 GitHub Pull Request 合并。

## 开发环境

- Node.js 22.19 或更高的 22.x 版本，或者 Node.js 24.x
- Rust 工具链和当前平台所需的 Tauri 依赖（开发桌面应用时使用）
- npm

首次准备依赖。

```bash
npm ci
```

常用命令：

```bash
npm run dev             # 浏览器预览，端口 1420
npm run tauri dev       # Tauri 桌面应用
npm test
npm run build
npm run docs:check
```

## 开始工作前

1. 从目标分支的最新提交创建任务分支。没有具体约定时，从 `main` 开始。
2. 先阅读 [文档入口](docs/README.md)，再查阅改动相关的产品、架构或设计文档。
3. 一个分支只处理一个主题；发现无关问题时另开 Issue 或分支。

分支名使用以下形式之一：

```text
feature/<topic>
fix/<topic>
docs/<topic>
chore/<topic>
```

## 提交与 Pull Request

- 提交信息使用简短、清晰的动词开头，例如 `fix: ...`、`docs: ...`、`refactor: ...`。
- Pull Request 应说明改动目的、主要变更、验证命令和已知风险。
- UI 改动附上验证入口、视口尺寸和必要的截图；本地 QA 截图不要提交到 Git。
- CI 未通过或存在未解决的 Review 意见时不要合并。
- GitHub Actions 在 GitHub 托管的 Linux runner 上检查 Pull Request（包括来自 fork 的 PR）。维护者在受控的 macOS Apple Silicon 和 Windows x64 环境执行原生构建验证。
- DComp、窗口、托盘、透明命中或 WebView2 等平台行为改动，在自动编译通过后仍需对应平台的真机 smoke 记录。
- 不要对共享分支执行强制推送，不要把构建产物、个人数据或密钥提交到仓库。

合并前至少运行：

```bash
npm test
npm run build
npm run docs:check
```

## 文档

如果代码改变了长期架构、产品能力或 UI 约束，请在同一个 Pull Request 中同步相关文档。

## Agent 协作边界

Agent 可以在任务分支上读写代码、运行检查、提交并推送分支、创建 Pull Request 和处理 Review 意见。涉及凭据、Tauri 权限、数据迁移、安全策略和正式发布的改动由仓库维护者人工确认。完整协作约定见 [仓库指南](AGENTS.md)。

## 安全问题

不要在公开 Issue 中发布密钥、个人数据或可利用的安全细节。请按照 [SECURITY.md](./SECURITY.md) 私下报告。
