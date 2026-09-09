# Tasks

`docs/tasks/` 是 z-pet 的统一任务生命周期目录。进入 tasks 的标准不是"是不是代码任务"，而是"是否值得拥有一个可跨会话推进、可独立验收的工作单元"。开发、bug、调研、运维、治理统一为任务。

本目录基于《AI 协作项目文档范式 v2.0》的任务模型建立；范式文件位于仓库外 Obsidian，核心原则：任务驱动、事实分层、证据留痕、索引导航。

## 状态目录

```text
proposed → ready → doing → verifying → done
                  ┌────────────┼────────────┐
                  ↓            ↓            ↓
               blocked      deferred     invalid

blocked/deferred → ready
verifying → doing（验证失败或需要返工时）
```

- `proposed/`：想法已记录，尚未确认值得执行。
- `ready/`：目标、范围、验收和依赖已明确，可以开工。
- `doing/`：正在推进，代码、文档和环境允许短暂不同步。
- `verifying/`：实现基本完成，等待测试、联调、发布或人工验收。
- `done/`：验收证据已附；长期结论已回填 KB（architecture / product / design）。
- `blocked/`：有可描述、可验证的阻塞；写清解除条件和复查时间。
- `deferred/`：主动不做；写清重启条件。
- `invalid/`：目标取消、前提证伪、重复或被合并；保留原因，不删除。

首次使用时按需创建状态目录，不预建空目录。

**任务所在的状态目录是状态的唯一权威**：文件在 `tasks/doing/` 就表示 doing，移动文件就是状态变化。不要在文件顶部、索引或事件记录中再维护一个可能冲突的 `status` 字段。

## ID 与命名

- 任务 ID 格式：`ZP-YYYY-NNNN`，例如 `ZP-2026-0006`。全仓库唯一，按创建顺序分配。
- 文件名：`ZP-YYYY-NNNN-slug.md`，例如 `ZP-2026-0006-dcomp-revival-roadmap.md`。
- 一个任务只有一个 Markdown 文件。状态变化用 `git mv` 移动文件并同步更新顶部 `Updated` 字段，不复制第二份正文。
- `done`、`invalid` 不原地重开；有新工作则创建新任务并在 `Related` 关联原任务。
- 大任务用父 ID 管整体范围，子任务用 `ZP-2026-0042.1`、`.2` 拆成可独立验收的切片。

## 顶部字段块

任务文件顶部使用固定键值字段块（不用 YAML，不重复记录状态）。最小必填：`ID`、`Kind`、`Title`、`Created`、`Updated`；其余按需裁剪：

```text
ID: ZP-2026-0006
Kind: feature
Priority: P1
Title: DComp Revival Roadmap
Owner: qzq
Created: 2026-08-28
Updated: 2026-09-04
Scope: windows-renderer
Source: dcomp-spike-unblock
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/learning/2026-08-28-dcomp-spike-transparency-unblock.md

# 标题
```

正文小节按需使用（不要求填满）：目标 / 验收标准 / 当前事实与入口 / 计划分步交付 / 非目标、风险与回滚 / 证据与回执 / 长期结论回填 / 收尾记录。`done` 任务应有收尾记录或明确的证据链接（提交、PR、回执均可）。

## Kind 枚举

| kind | 含义 |
| --- | --- |
| feature | 新增用户能力、页面、API |
| bug | 已确认错误或回归 |
| ops | 发布、迁移、备份、证书轮换 |
| research | 方案调研、架构探测、性能验证 |
| security | 凭据、权限、泄露、合规风险 |
| risk | 已确认但尚未解决的技术风险或债务 |
| maintenance | 重构、升级、清理、文档治理 |
| decision | 需要人类裁决的产品 / 架构选择，结论进入 KB/decisions |

## 与旧目录的关系（迁移期声明）

自 2026-09-04 起，**新任务一律写入 `docs/tasks/`**。旧目录保留为迁移期历史区：

| 旧目录 | v2.0 归属 | 说明 |
| --- | --- | --- |
| `docs/development/`（根目录 active） | `tasks/` 各状态目录 | 已全部迁入并分配 ZP- ID |
| `docs/development/deferred/` | 历史区 + `tasks/deferred/` | 存量暂缓文档原地冻结；新的暂缓任务进 `tasks/deferred/` |
| `docs/development/done/` | 历史区 | 已完成任务索引，默认只读 `done/README.md` |
| `docs/issue/`（根目录 open） | `tasks/`（kind=bug/risk） | 已全部迁入；issue 不再单独建平行生命周期 |
| `docs/issue/closed/` | 历史区 | 历史诊断与防复发记录 |

历史正文不重写；需要引用当前事实时，链接到新任务路径或 KB 文档。

## 状态变化操作

1. `git mv docs/tasks/<old-state>/ZP-....md docs/tasks/<new-state>/`
2. 更新文件顶部 `Updated` 日期。
3. 更新 [INDEX.md](./INDEX.md)（导航缓存，不是状态源）。
4. 检查仓库内对该任务旧路径的引用（`rg "ZP-2026-NNNN" docs/` 或按文件名检索）。

## 小任务豁免

一次会话、低风险、容易回滚的小任务（L0）不必强行建任务文档：只要已有提交、PR、回执或一条 [records](../records/README.md) 简短记录能说明做了什么、结果如何即可。跨会话、需要交接或有独立验收的工作（L1）才建任务；生产、权限、安全、不可逆变更（L2）必须有任务文档、事实来源、验证、门禁和回滚条件。
