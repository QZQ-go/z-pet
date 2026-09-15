# Docs 目录说明

`docs/` 用来存放项目的长期文档、长期规范与可追溯设计资料。

当前仓库文档分两个平面（基于《AI 协作项目文档范式 v2.0》，2026-09-04 起）：

**控制平面（指导下一步做什么、现在确信什么）**

- `AGENT_NAV.md`：Agent 开工前的任务型快速导航，从“我要改什么”映射到应读文档和当前代码区域
- `tasks/`：统一任务生命周期（开发、bug、调研、运维、治理），状态目录是任务状态的唯一权威，任务用 `ZP-YYYY-NNNN` ID 检索
- `architecture/`：稳定的技术边界、职责划分与代码位置；内部按运行时、素材、状态与 AI 做浅层分组
- `product/`：面向用户能力的产品定义、信息架构与长期 authoring 主线
- `design/`：视觉语言、布局、交互与 UI 设计规范
- `KB/`：当前事实与决策的薄桥接层——事实主体仍是 architecture / product / design，KB 目录承接全局 ADR（`KB/decisions/`）和未来跨域事实

**证据平面（证明发生过什么、可按需查阅的原始材料）**

- `records/`：追加式事件账本；主记录载体不足时才补记（目录名用 `records/` 不用 `logs/`，避免与运行日志混淆，见 [records/README.md](./records/README.md)）
- `material/`：外部资料快照、报告、回执与证据包；存量调查报告仍在 `navigation/`
- `draft/`：尚未进入正式路线的协作草稿（控制性质，允许保留）
- `development/`、`issue/`、`learning/`、`navigation/`：v2.0 治理前的历史与经验目录，见各自 README 的迁移期声明

重要：如果你当前需要改动某个模块，不要只靠文件名猜。先读对应目录的 `INDEX` 或 `README`，确认这份文档到底属于产品、架构、视觉设计、调查报告还是开发任务，再决定应该跟随哪一条约束。

## 事实源和可信度

按问题分类回答“以什么为准”：

- **已实现什么**：当前运行结果、代码、测试和生成契约优先。
- **应该怎么做**：人类确认的 KB / 决策优先（`KB/decisions/`、architecture / product / design 的稳定结论），任务记录目标状态。
- **外部系统怎么约定**：实测结果与带版本的官方资料共同判断，冲突必须登记。
- **为什么这样做、发生过什么**：tasks、material、records 和历史目录（development/done、issue/closed、learning）用于追溯，不能冒充当前实现。

高风险动作必须记录事实来源、假设、验证、决策人和回滚条件。文档与代码冲突时，先以当前代码 / 运行事实为准，创建或更新任务，再修正文档。

## 架构文档状态命名

只有 `docs/architecture/` 下的架构文档使用文件名状态标记，用来让架构落地进度在文件树中可见。其他目录仍保持普通文件命名，避免把临时状态扩散成全仓库文档规则。

这套规则只用于同时满足以下条件的文档：

- 描述长期架构边界、职责划分或代码落点
- 能被当前代码事实验证
- 需要表达架构方案的落地进度

`product/`、`design/`、`navigation/`、`draft/`、`development/` 和 `learning/` 不使用该命名规则；`issue/` 继续通过目录位置（如 `issue/closed/`）表达问题状态。

状态命名格式为：

```text
name.status.md
```

例如：

```text
pet-runtime.done.md
ai-gateway.planned.md
```

具体状态定义与维护规则以 `docs/architecture/INDEX.md` 为准。读取或修改架构文档时，应优先确认文件名状态是否仍然符合当前代码事实。

## 子目录职责

### `architecture/`

存放项目的长期技术边界与代码地图，例如：

- `overview.md`：项目整体架构概览
- `host-shell-windowing.done.md`：Tauri 壳层、窗口、权限、asset protocol 与原生命令边界
- `runtime/pet-scheduler-design.done.md`：桌宠调度器边界，负责触发时机、持续时间与切换资格
- `runtime/pet-orchestrator-design.done.md`：桌宠编排器边界，负责行为语义、动作组与回退组织
- `runtime/pet-runtime.done.md`：桌宠运行时边界，负责行为与视觉语义的运行时消费
- `assets/pet-image-manager-design.done.md`：桌宠图片管理器边界，负责语义槽位、素材绑定与图片解析
- `assets/pet-suite-package-and-asset-store.done.md`：可分享套组包、素材引用与本机 asset store 边界
- `state/preferences-state.done.md`：共享偏好设置、应用状态与设置表面边界
- `state/pet-suite-profile-boundary.done.md`：桌宠套组、本机应用状态与敏感凭据之间的边界
- `state/pet-suite-gallery-space.done.md`：每只桌宠套组自己的可分享图库空间边界
- `state/control-surface.done.md`：控制面或交互入口边界，在本项目中主要指右键菜单、控制台入口与临时编辑表面
- `ai/ai-gateway.done.md`：AI 接入层总边界；provider 接入、provider 配置、桌宠个性、凭据隔离、聊天运行时事件和 AI 动作意图分别由 `ai/ai-provider-integration.done.md`、`ai/ai-provider-configuration.done.md`、`ai/ai-pet-persona.done.md`、`ai/ai-credential-boundary.done.md`、`ai/ai-chat-runtime-events.done.md`、`ai/ai-pet-action-intents.done.md` 承接

### `product/`

存放长期有效的产品定义与用户能力说明。

这一层回答的是：

- 某个表面是给用户做什么的
- 用户可以编辑或配置什么
- 某条 authoring 主线的长期目标、范围与默认入口是什么

当前 `product/` 已经承接桌宠套组、动作编辑、素材编辑、AI 聊天与 AI 个性等长期产品主线；新增或调整用户能力时，应优先在这里更新稳定产品定义，再把内部职责变化同步到 `architecture/`。

### `design/`

存放视觉语言、UI 布局、交互规则与界面级设计规范。

当前示例：

- `ui-reference-surfaces.md`：维护者认可的真实页面、适用场景与代码起点
- `ui-north-star.md`：项目当前 UI 设计的最高层视觉 / 交互事实源
- `history/apple-inspired-design-reference.md`：早期 Apple-inspired 视觉参考的历史归档
- `desktop-pet-ui-design.md`：桌宠卡片 UI 设计
- `control-console-ui-design.md`：独立控制台 UI 设计
- `context-menu-ui-design.md`：右键菜单 UI 设计

说明：`design/` 现在应优先理解为**视觉 / 交互设计**，而不是所有“设计想法”的总目录。若一份文档主要定义系统职责、数据边界、触发时机或运行时协作，它应进入 `architecture/`，而不是继续混放在 `design/`。

### `navigation/`

存放外部项目、生态方案或未来能力方向的调查报告（v2.0 治理前的存量，原地保留）。

这一层回答的是：

- 某个外部项目或方向是什么
- 它和当前 `z-pet` 产品 / 架构可能怎样连接
- 更推荐哪种探索形态，为什么
- 哪些风险、不确定点和后续验证项需要保留

`navigation/` 不是当前产品承诺、长期架构事实或已经排期的开发任务。自 2026-09-04 起，新的外部调查、参考资料和第三方文档快照写入 `material/`（默认 `material/external/`）；调查结论稳定后，按性质提升到 `product/`、`architecture/`、`design/` 或 `KB/`。

### `draft/`

存放尚未进入正式开发路线或长期事实层的协作草稿。

这一层回答的是：

- 某个方向是否值得继续推进
- 当前讨论中的方案假设、取舍和开放问题是什么
- 后续如果落地，应提升到哪些正式文档目录

`draft/` 不应被当作当前产品承诺或架构事实来源。草稿稳定后，应按性质提升到 `product/`、`architecture/`、`design/`，或以任务（`kind: feature` / `research`）进入 `docs/tasks/`，并在草稿中保留状态说明或迁移去向。

### `development/`

v2.0 治理（2026-09-04）前的开发任务目录，现为**迁移期历史区**：根目录 7 个 active 文档已全部迁入 `docs/tasks/`（见 [development/README.md](./development/README.md) 与 [tasks/INDEX.md](./tasks/INDEX.md)），本目录不再新增任务正文。

- `development/deferred/` 存量暂缓文档原地冻结；新的暂缓任务写入 `tasks/deferred/`。
- `development/done/` 只存放已完成并完成长期文档回填的历史任务文档，默认只读 `done/README.md` 索引。
- 历史 done 文档中引用 `docs/development/` 根目录路径的，对应任务已迁至 `docs/tasks/`，以任务 ID 检索为准。

本地视觉 QA 截图、baseline PNG 和浏览器验证截图不提交到 Git。需要长期追溯时，在任务文档中记录入口 URL、尺寸、DPR、日期、DOM / overflow 度量和人工观察结论；图片文件仅作为本机临时产物保留。

### `learning/`

存放一些攻关疑难杂症的成功经验，供后续参考。

### `issue/`

v2.0 治理（2026-09-04）前的问题记录目录，现为**迁移期历史区**：根目录 3 个 open issue 已以 `kind: bug / risk` 任务迁入 `docs/tasks/`（见 [issue/README.md](./issue/README.md)），新问题不再写入本目录。

`issue/closed/` 保留历史诊断与防复发记录。复查同类问题时可以先读，但不要把文中的旧文件路径直接当成当前代码地图。

## 本机参考资料

`local/reference/` 是本机外部项目参考资料目录，已被 `.gitignore` 忽略；其中的源码不属于当前 `z-pet` 包，不应被 `npm test`、`npm run build`、Vite、TypeScript 或文档检查默认扫描。需要参考时只读具体文件，不能把它当作 workspace / monorepo 成员。

## 子模块开发交付

`tools/z-pet-tool` 是独立 git 子模块。主仓库只记录它的 commit 指针，不包含子模块提交本身；因此凡是修改 `tools/z-pet-tool`，交付必须按两个仓库处理。

推荐流程：

1. 在子模块内完成代码提交并推送：

```bash
cd tools/z-pet-tool
git status
git add <files>
git commit -m "..."
git push
```

2. 回到主仓库提交新的子模块指针：

```bash
cd ../..
git status --recurse-submodules
git add tools/z-pet-tool
git commit -m "chore: update z-pet-tool submodule"
git push
```

3. 交付或换机器前运行检查：

```bash
npm run check:submodules
```

这个检查会确认子模块没有未提交内容、主仓库没有未提交的子模块指针变化，并确认当前子模块 HEAD 已存在于远程跟踪分支。若检查失败，先修复子模块提交 / 推送 / 主仓库指针提交，再继续交付。

## 使用建议

- 先读对应目录索引，再读具体文档。
- Agent 开工前可先读 `docs/AGENT_NAV.md`，再按任务跳到长期事实源；查当前任务看 `docs/tasks/INDEX.md`；研究外部生态、方案对比或未来路线判断时，先查 `docs/material/`，存量报告在 `docs/navigation/`。
- 产品问题先找 `product/`，架构边界先找 `architecture/`，UI / 视觉问题先找 `design/`，跨域决策找 `KB/decisions/`。
- 如果你要理解“桌宠套组是什么、动作编辑为什么存在、用户在里面编辑什么、素材替换怎么走”，建议先按 `docs/product/INDEX.md` -> `桌宠套组产品说明.md` -> `动作编辑产品说明.md` -> `桌宠编辑模型.md` -> `桌宠素材编辑流程.md` 的顺序阅读。

## 额外要求

如无特殊要求，项目的 UI 设计先通过 `docs/design/ui-reference-surfaces.md` 选择维护者认可的真实页面参考，再读取 `docs/design/ui-north-star.md`，遵从该文件的产品气质、参考组合和逐页治理原则；若是控制面板，再补充阅读 `docs/design/control-console-ui-design.md` 确认适用范围。旧的 Apple-inspired 资料只保留在 `docs/design/history/apple-inspired-design-reference.md` 作为历史追溯，不再作为当前 UI 事实源。
