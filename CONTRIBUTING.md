# Contributing to z-pet

感谢参与 z-pet 开发。主仓库的 `main` 分支是稳定集成分支，所有代码和文档改动都通过 Pull Request 合并。

## 开发环境

- Node.js 20+
- Rust 工具链和当前平台所需的 Tauri 依赖
- npm

首次准备：

```bash
npm install
git submodule update --init --recursive
```

常用命令：

```bash
npm run dev             # 浏览器预览，端口 1420
npm run tauri dev       # Tauri 桌面应用
npm test
npm run build
npm run docs:check
npm run check:submodules
```

## 开始工作前

1. 从最新的 `main` 创建任务分支。
2. 先阅读 `docs/README.md` 和 `docs/AGENT_NAV.md`，再阅读任务对应的产品、架构或设计索引。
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
- 同仓库可信分支的 Pull Request 会在 Linux、macOS 与 Windows 三个平台运行 required checks；外部 fork PR 不会自动执行 PR head 代码，维护者审阅后需要从可信分支或隔离 Runner 复跑。平台 Runner 离线时检查会保持排队，恢复在线后自动继续。
- DComp、窗口、托盘、透明命中或 WebView2 等平台行为改动，在自动编译通过后仍需对应平台的真机 smoke 记录。
- 不要对共享分支执行强制推送，不要把构建产物、个人数据或密钥提交到仓库。

合并前至少运行：

```bash
npm test
npm run build
npm run docs:check
npm run check:submodules
```

## 文档和子模块

如果代码改变了长期架构、产品能力或 UI 约束，请在同一个 Pull Request 中同步相关文档。`tools/z-pet-tool` 是独立 Git 子模块；修改它时必须先在子模块仓库提交并推送，再回主仓库提交新的子模块指针，最后运行 `npm run check:submodules`。

## Agent 协作边界

Agent 可以在任务分支上读写代码、运行检查、提交并推送分支、创建 Pull Request 和处理 Review 意见。Agent 不应直接推送 `main`，不应修改成员权限、分支保护或 CI Secret，也不应在没有人工审批的情况下发布版本、重写历史或执行大范围删除。涉及凭据、Tauri 权限、数据迁移、安全策略和正式发布的改动必须由仓库维护者人工确认。

## 安全问题

不要在公开 Issue 中发布密钥、个人数据或可利用的安全细节。请按照 [SECURITY.md](./SECURITY.md) 私下报告。
