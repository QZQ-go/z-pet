# Docs 目录说明

`docs/` 保存当前规范、任务进度和历史证据；2026-09-04 起采用《AI 协作项目文档范式 v2.0》。

## 从哪里开始

代码工作前先读本页。已有明确任务或长期文档链接时，直接进入相关正文；需要定位时查 [AGENT_NAV.md](./AGENT_NAV.md)，归属或领域规则不清楚时再查对应 `INDEX.md` / `README.md`。不必每次依次全文阅读所有入口。

- 查当前工作：[任务看板](./tasks/INDEX.md)；创建、移动和收尾规则见 [tasks/README.md](./tasks/README.md)。
- 找当前事实：按问题进入 [architecture](./architecture/INDEX.md)、[product](./product/INDEX.md)、[design](./design/INDEX.md)；跨域决策见 [KB/decisions](./KB/decisions/README.md)。
- 查资料与历史：按需进入 [material](./material/README.md)、[records](./records/README.md) 或下表中的历史区；默认检索不展开完成任务正文。

## 事实源和可信度

按问题判断以什么为准：

- **已实现什么**：当前运行结果、代码、测试和生成契约优先。
- **应该怎么做**：人类确认的产品、架构、设计与 ADR 决策优先；任务记录目标状态。
- **外部系统怎么约定**：实测结果与带版本的官方资料共同判断，冲突必须登记。
- **为什么这样做、发生过什么**：任务、material、records 与 Git 历史用于追溯，不能冒充当前实现。

Agent 在当前工作中同步代码位置、已验证行为和失效说明；产品方向、权限与重大架构取舍由人类裁决，已确认范围内的事实同步不另求批准。出现冲突先核对代码与运行证据，需要独立跟进时再创建或更新任务。

高风险动作必须记录事实来源、假设、验证、决策人和回滚条件；具体权限与提交门禁以根 `AGENTS.md` 为准。

## 子目录职责

| 目录 | 用途与边界 |
| --- | --- |
| [tasks/](./tasks/README.md) | 开发、bug、调研、运维和治理的统一生命周期；状态目录是唯一状态源，任务 ID 全仓库唯一 |
| [architecture/](./architecture/INDEX.md) | 稳定技术边界、职责与当前代码位置 |
| [product/](./product/INDEX.md) | 用户能力、范围与产品定义 |
| [design/](./design/INDEX.md) | 视觉语言、布局与交互规则 |
| [KB/](./KB/README.md) | 薄桥接层：承接全局 ADR 与跨域事实，不复制上述长期正文 |
| [material/](./material/README.md) | 外部资料、报告与证据；稳定结论提升到长期事实层 |
| [assets/](./assets/) | README 与文档的展示图；由已授权角色素材缩放拼接，不是运行时素材，也不放 QA 截图 |
| [records/](./records/README.md) | 追加式事件账本；已有任务、提交或回执足够时不重复补记 |
| [ops/](./ops/release-checklist.md) | 发行与运维检查清单。开源发行门禁见发行清单，源码公开与 GitHub 迁移见[迁移检查表](./ops/public-source-migration-checklist.md) |
| [draft/](./draft/README.md) | 尚未确认的协作草案；确认后注明提升去向 |
| [development/](./development/README.md)、[issue/](./issue/README.md) | 2026-09-04 前的历史区；活跃项已迁入 tasks，新任务不在旧目录新增正文 |
| [learning/](./learning/README.md) | 历史排障线索，使用前核对当前代码 |
| [navigation/](./navigation/README.md) | 旧外部调查，供历史参考；新资料写入 material |

历史正文原地保留；需要追溯时按任务 ID 或主题检索，不把旧路径当作当前代码地图。`records/` 在 2026-09-09 前名为 `logs/`。

## 架构文档状态命名

只有 `architecture/` 中可由实现验证的长期架构文档使用 `name.status.md`，如 `pet-runtime.done.md`。状态定义、改名与索引维护见 [architecture/INDEX.md](./architecture/INDEX.md)；产品、设计与任务不套用这套文件名状态规则。

## 工作完成后

- 在当前工作中更新受影响的长期事实、代码入口和导航；跨会话或有独立验收的工作更新任务及证据，低风险小修复可由提交或简短记录承接。
- 任务状态变化时移动原文件并更新看板和引用，不复制正文；只有实际通过验收且必要结论已回填，才进入 `done/`。
- 新的产品或架构取舍记录依据与确认结果；外部研究和未验证建议留在证据或草案层。
- 同一条当前规则只在所属规范中展开；索引和上层文档保留范围说明与链接，不复制参数或验收记录。任务保存进度与验收，决策保存取舍理由，已有主记录载体时不另抄一份。

## UI 工作流与证据

UI 改动按 [z-pet-ui-workflow](../.agents/skills/z-pet-ui-workflow/SKILL.md) 选择真实参考、相关规范并验收；本页不再维护另一套阅读顺序。旧 Apple-inspired 资料仅作历史参考。

本地视觉 QA 截图、baseline PNG 和浏览器截图不提交 Git；任务保留入口、尺寸、DPR、日期、度量和观察结论。关键不可重放验收的持久脱敏报告、原始证据保留期和临时路径限制统一见 [material 入库规则](./material/README.md#入库规则)。

## 本机参考资料

`local/reference/` 是被 Git 忽略的本机外部参考目录，不属于当前包、workspace 或 monorepo。只读任务所需文件；测试、构建、Vite、TypeScript 与文档检查默认不扫描它。

## 桌宠制作方法与工具边界

公共制作方法统一在 [zpet-character-production](../.agents/skills/zpet-character-production/SKILL.md)，按必要能力、完整桌宠、创作工程、画风、工具、经验六块路由。工程约定唯一正文是[桌宠创作工程规范](./product/桌宠创作工程规范.md)。应用与个人环境统一使用 `zpet-character-production` 身份，安装副本由同源同步产生，不是两套制作逻辑；维护和分发命令见 [authoring pipeline](./architecture/assets/zpet-hatch-authoring-pipeline.done.md#制作知识与分发)。个人位置、provider 和素材库不进入公共正文。


`z-pet-tool` 自 2026-10 起是独立外部仓库，不再以子模块挂载；它承接生图、抠图、打包 / 校验和 `zpet-hatch` 产线，不是 Tauri 运行时依赖。`src/runtime/` 与素材解析代码不能直接依赖它，主应用只通过 `.zpet` 导入消费产物；详见 [authoring pipeline 边界](./architecture/assets/zpet-hatch-authoring-pipeline.done.md)。

## 使用建议

入口只负责路由，规则与正文保留在各自领域。无法确定某篇文档是当前事实、目标方案还是历史证据时，先查其目录说明与相关任务，再决定是否作为实现依据。
