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
- `blocked/`：有可描述、可验证的阻塞；正文写清解除条件，顶部用 `Review-After: YYYY-MM-DD` 记录下次复查日期。
- `deferred/`：主动不做；写清重启条件。
- `invalid/`：目标取消、前提证伪、重复或被合并；保留原因，不删除。

首次使用时按需创建状态目录，不预建空目录。

**任务所在的状态目录是状态的唯一权威**：文件在 `tasks/doing/` 就表示 doing，移动文件就是状态变化。不要在文件顶部或事件记录中再维护一个可能冲突的 `status` 字段。[INDEX.md](./INDEX.md) 只列开放任务，`done` / `invalid` 见 [HISTORY.md](./HISTORY.md)；两份索引按目录和顶部字段自动生成，只列 ID、标题、更新时间，不另写进度摘要。

## ID 与命名

- 任务 ID 格式：`ZP-YYYY-NNNN`，例如 `ZP-2026-0006`。全仓库唯一，按创建顺序分配。
- 分配前检索现有任务；并行分支仍可能撞号，整合后由 `npm run docs:check` 强制检查全局唯一性。发现冲突时给其中一项分配未占用的新 ID，同步它的引用并注明更正，不改写历史提交。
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

跨多轮推进、正文混有历史基线的任务，在标题后维护简短的“当前交接摘要”：已完成、剩余或待确认事项、下一步及当前事实入口。历史阶段保留日期，不让早期“下一步”继续指挥开工。只在任务正文维护进度，更新时同步 `Updated`；小任务不增加固定表单。决策已记录时先引用现有决定，不因旧摘要再次请求确认。

验收记录说明验证范围和证据位置。普通本机截图按仓库规则不入 Git；需要跨机器独立复核的关键原始证据，使用有保留期限的 CI artifact、发布回执或既有持久存储引用。只有临时文件时明确注明，保留可复现步骤和观察结论，不声称原始证据可长期访问。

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
3. 运行 `npm run docs:index` 同时重新生成 [INDEX.md](./INDEX.md) 与 [HISTORY.md](./HISTORY.md)，不要手工编辑索引。
4. 检查仓库内对该任务旧路径的引用（`rg "ZP-2026-NNNN" docs/` 或按文件名检索）。

新增任务、修改标题或更新时间后也运行 `npm run docs:index`。`npm run docs:check` 只读检查任务身份、字段、两份索引覆盖和状态 / 元数据同步；失败不会自动改文件。生成器遇到重复 ID 或无效字段时拒绝覆盖索引。检查通过不证明任务正文、验收结论或外部证据仍然正确，这些仍需按本次变更范围核对。

开放任务有轻量复查提醒：`doing` 的 `Updated` 超过 30 天、`verifying` 超过 14 天时，`docs:check` 输出 warning；这是记录年龄，不代表实际阻塞持续时间。`blocked` 缺少有效 `Review-After` 或已过复查日也输出 warning（复查当日不算逾期）。日期按 UTC 日历日计算，不自动改状态、不阻断门禁；复查时核对当前证据、剩余项和解除条件，再更新记录，不只刷新 `Updated` 消除提醒。其他状态不要求增加复查字段。

门禁还会扫描 `done/` 任务的“当前交接摘要”，将 `待验收`、`待复核`、`待修复`、`未完成`、`TODO`、`进行中` 和未勾选项报告为 warning，附文件与行号；它不根据词语自动改状态。明确历史阶段标题（例如 `历史记录（2026-09-01）`、`历史阶段：Phase 1`）或显式 `（历史）` 标记、用 `历史：` 标注的单行记录不参与扫描，代码示例和注释也跳过。`历史记录清理`、`性能基线` 等当前工作标题不因提及历史 / 基线而豁免；`TODO 已全部关闭` 等明确完成表述不会误报，同一句中的其他真实剩余事项仍会报告。当前范围完成但另有后续工作时，摘要应给出后续任务 / 非目标归属；不能把当前未满足的验收项改名为历史来绕过门禁。

## 小任务豁免

一次会话、低风险、容易回滚的小任务（L0）不必强行建任务文档：只要已有提交、PR、回执或一条 [records](../records/README.md) 简短记录能说明做了什么、结果如何即可。跨会话、需要交接或有独立验收的工作（L1）才建任务；生产、权限、安全、不可逆变更（L2）必须有任务文档、事实来源、验证、门禁和回滚条件。
