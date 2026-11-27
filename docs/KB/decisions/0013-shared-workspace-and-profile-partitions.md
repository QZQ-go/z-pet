# 共享工作区、单宠专属绑定与用户 profile 分区

- Status: accepted
- Date: 2026-11-28
- Deciders: qzq
- Sources: 用户在发布前调试中确认共享默认工作区、单宠专属绑定与创作成果落入工作区，并确认共享工作区与用户持久数据物理分离的方向：[ZP-2026-0181](../../tasks/doing/ZP-2026-0181-assistant-shared-workspace.md)；产品口径见[桌宠助理产品说明](../../product/桌宠助理产品说明.md)，路径合同见[用户 profile 存储](../../architecture/state/user-profile-storage.doing.md)。本决策承接 [ADR 0004](./0004-companion-assistant-workspace-and-permissions.md) 的“自有空间”，把“每只桌宠一个私有空间”修订为“默认共享、可切专属”。

## Context

ADR 0004 让每只桌宠自动拥有自己的空间。实际使用里，桌宠切换后新桌宠找不到上一只做过的工程：每宠目录互相私有，设定、候选图和阶段记录都留在旧目录，用户也不清楚成果在哪里。同时所有用户数据都堆在 Tauri 的 AppData / AppLocalData 下，与运行状态混在一起，无法整体备份或在重装后保留。

对标 OpenBitFun 与 Codex 后确认的原则是：profile 可定位、项目工作区独立、用户数据与 application support 分区。上游把人格、记忆和多种内部格式也放进 profile，不照搬。

## Decision

- **默认共享，可切专属。** 所有桌宠默认解析到 `<profile>/workspace`；用户可在聊天空间窗把单只桌宠切换为专属工作区 `<profile>/workspace-<sha256(suiteId) 前 12 位>`。绑定是本机设置，保存在该 suite 私有目录的 `workspace.json`，不进入套组包、改名不变、只影响后续新任务，切换不搬运文件。
- **profile 分四区。** 用户 profile（默认 `~/.zpet`）分为工作区根、`data/` 下的 canonical user data（settings、suite-library、conversations、assets、skills、assistant-private、backups）、`credentials.json`，以及 profile 之外由系统目录 API 解析的 application support。`~/.zpet` 整体不是模型可访问的工作区；通用文件工具只把当前绑定的工作区子树当作自有空间。
- **私有边界精确到路径。** profile 根之下除当前工作区外全部私有；profile 之外只精确登记 application support 两个根与凭据文件（含原子写临时文件），不把凭据所在的整个目录设为私有。不采用“把整棵 `~/.zpet` 设为私有再给工作区开洞”的粗粒度做法，也不靠删除目录根保护后依赖模型自觉。
- **共享的是资料与成果，不是人格、记忆或授权。** 人格的唯一事实源仍是套组 `aiPersona`；私人记忆、工作权限与操作审计按本机 suite ID 绑定在 `data/assistant-private/`，只经专用接口读写。共享工作区不生成竞争性的 `SOUL.md` 或 MEMORY 副本，不继承其他桌宠的审批许可；工作区文件（包括 `AGENTS.md`）只说明约定，不是权限来源，也不能覆盖用户本轮目标或宿主策略。
- **工作区是用户可打开的目录。** 首次使用时建立，带简洁的 `AGENTS.md`、`PROJECTS.md`、`work/`、`projects/` 等入口；不强制 Git，不建空项目，已有文件不覆盖。跨桌宠续作靠工程自己的 README 与 records，不依赖旧聊天历史。
- **创作工程落在工作区。** 从聊天启动的桌宠创作在 `projects/<工程>/` 建立或选择工程根，生成任务 run 与可编辑工程都由工程承接，宿主维护 `project.json` 与工程索引；用户点名别的位置时在既有授权模型内写入并如实回报。Hatch 成品包的安装仍走 app-owned install job，安装不自动激活桌宠，工程文件不进入运行时套组或 `.zpet`。
- **程序包只含程序、运行资源与不可变默认模板。** 安装、更新、重装与卸载不删除也不覆盖用户数据；canonical `data/` 不由升级器清理。
- **用户数据可整体或分区导出与恢复。** 导出是版本化、原子生成、带完整性清单的目录，SQLite 取一致快照；恢复前校验、替换后复核、失败回滚。凭据默认不导出，导出与恢复各自需要显式选择。恢复是停机操作。
- **不做旧每宠目录的兼容、合并或迁移**，与 [ADR 0009](./0009-no-legacy-data-compatibility.md) 一致；旧目录原样保留，不后台清理。

## Consequences

- 文件工具、Bash、空间列表、收件箱、创作工具、`TMPDIR` 与结果打开入口都从同一个解析结果得到当前工作区；在共享工作区里，一只桌宠的文件对其他桌宠可见，这是设计意图而非泄漏。需要隔离的用户选择专属绑定。
- suite 删除不删除共享工作区；专属工作区在 suite 删除后成为保留项，可从控制台的空间管理继续打开。
- application support（诊断、运行状态、安装 job、控制台启动的 Hatch 任务）与 WebView profile 是可重建的运行状态，不进入导出，也不要求在重装后保留。
- 按 identifier 隔离的开发、QA 与 E2E 实例各自使用 application support 下的独立 profile，无论用什么 HOME 启动都不会写进日常 profile。
- 不做迁移意味着新构建第一次打开日常 profile 时套组库、聊天与设置从空开始，旧数据留在原位置不读不删；是否另立“采用旧库”工具是独立决定。
- 路径变更需要完整启动、并行开发实例、安装版与平台验收；Windows 的路径身份与 reparse point 行为需在 Windows 上验证。

## Alternatives

- 保持每宠一个私有工作区：桌宠切换后成果找不到，用户需要知道每只桌宠各自的隐藏目录。
- 继续把全部数据放在 Tauri AppData / AppLocalData：与 WebView profile、缓存和运行状态混在一起，无法整体备份，也不能保证重装后保留。
- 只用 Tauri 的路径 override 搬动两棵目录：无法把领域数据彼此分开，会改变 Windows / Linux 的 WebView 数据目录，也无法表达凭据与工作区的边界。
- 把人格或记忆放进共享工作区（`SOUL.md`、MEMORY 副本）：形成第二个人格事实源，并让共享目录泄漏私密记忆与授权。
- 生成任务的 run 留在 application support：候选图与参考图不在用户能找到的位置，工程无法独立续作。
- 在线恢复（应用运行中替换数据）：打开的数据库连接会读到被替换的文件，首版只提供停机恢复。

## Implementation follow-up

- 实现与验收矩阵见 [ZP-2026-0181](../../tasks/doing/ZP-2026-0181-assistant-shared-workspace.md)。
- 待维护者裁决、不影响其余部分的两项：新构建打开日常 profile 时从空开始是否需要“采用旧库”工具；`dev:pet:agent*` 隔离入口的凭据默认继续读取日常 `~/.zpet/credentials.json`（可用 `ZPET_DEV_ISOLATED_CREDENTIALS=1` 完全隔离），是否翻转为默认隔离。
- 导出 / 恢复目前只有命令行入口；控制台界面、清缓存 / 重置配置 / 清除全部资料的统一入口属于后续任务。
