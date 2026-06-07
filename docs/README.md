# Docs 目录说明

`docs/` 用来存放项目的长期文档、长期规范与可追溯设计资料。

当前仓库的长期文档主要分成四条主线，另有五条补充调查、草稿、开发、经验与问题目录：

- `AGENT_NAV.md`：Agent 开工前的任务型快速导航，从“我要改什么”映射到应读文档和当前代码区域
- `architecture/`：稳定的技术边界、职责划分与代码位置；内部按运行时、素材、状态与 AI 做浅层分组
- `product/`：面向用户能力的产品定义、信息架构与长期 authoring 主线
- `design/`：视觉语言、布局、交互与 UI 设计规范
- `navigation/`：外部项目、生态方案或未来方向的调查报告；用于路线判断，不作为当前产品承诺或长期架构事实
- `draft/`：尚未进入正式路线的协作草稿、方案假设与待评审设计；稳定后应提升到 product / architecture / design / development
- `development/`：正在推进或准备分波次推进的开发任务、迁移路线与验收清单
- `superpowers/`：agent 生成的 specs / plans，保留为历史追溯资料，而不是默认长期事实来源
- `learning/`：疑难问题、排障经验与后续可复用的经验记录
- `issue/`：已发现但尚未彻底系统化解决的问题记录，作为后续架构或产品修复入口

重要：如果你当前需要改动某个模块，不要只靠文件名猜。先读对应目录的 `INDEX` 或 `README`，确认这份文档到底属于产品、架构、视觉设计、调查报告还是开发任务，再决定应该跟随哪一条约束。

## 架构文档状态命名

只有 `docs/architecture/` 下的架构文档使用文件名状态标记，用来让架构落地进度在文件树中可见。其他目录仍保持普通文件命名，避免把临时状态扩散成全仓库文档规则。

这套规则只用于同时满足以下条件的文档：

- 描述长期架构边界、职责划分或代码落点
- 能被当前代码事实验证
- 需要表达架构方案的落地进度

`product/`、`design/`、`navigation/`、`draft/`、`development/`、`learning/` 和 `superpowers/` 不使用该命名规则；`issue/` 继续通过目录位置（如 `issue/closed/`）表达问题状态。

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

- `DESIGN.md`：项目当前收口后的通用视觉参考
- `desktop-pet-ui-design.md`：桌宠卡片 UI 设计
- `control-console-ui-design.md`：独立控制台 UI 设计
- `context-menu-ui-design.md`：右键菜单 UI 设计

说明：`design/` 现在应优先理解为**视觉 / 交互设计**，而不是所有“设计想法”的总目录。若一份文档主要定义系统职责、数据边界、触发时机或运行时协作，它应进入 `architecture/`，而不是继续混放在 `design/`。

### `navigation/`

存放外部项目、生态方案或未来能力方向的调查报告。

这一层回答的是：

- 某个外部项目或方向是什么
- 它和当前 `z-pet` 产品 / 架构可能怎样连接
- 更推荐哪种探索形态，为什么
- 哪些风险、不确定点和后续验证项需要保留

`navigation/` 不是当前产品承诺、长期架构事实或已经排期的开发任务。调查结论稳定后，应按性质提升到 `product/`、`architecture/` 或 `development/`，并在调查报告中保留来源和状态说明。

### `draft/`

存放尚未进入正式开发路线或长期事实层的协作草稿。

这一层回答的是：

- 某个方向是否值得继续推进
- 当前讨论中的方案假设、取舍和开放问题是什么
- 后续如果落地，应提升到哪些正式文档目录

`draft/` 不应被当作当前产品承诺或架构事实来源。草稿稳定后，应按性质提升到 `product/`、`architecture/`、`design/` 或 `development/`，并在草稿中保留状态说明或迁移去向。

### `development/`

存放正在推进或准备分波次推进的开发任务文档。

这一层回答的是：

- 某个较大的工程工作为什么要拆分
- 每一波次的目标、边界和验收方式是什么
- 哪些长期文档需要在实现稳定后回填

`development/` 不应被当作长期架构事实来源。任务中的结论稳定落地后，应把长期边界同步到 `architecture/`、`product/` 或 `design/`，并把完成的任务文档移入 `development/done/` 保留为历史追溯资料。

`development/` 根目录只保留 active 任务文档；`development/deferred/` 存放已经判断暂缓、post-MVP 或仅在明确需求出现时重启的任务文档；`development/done/` 只存放已经完成并完成长期文档回填的任务文档。development 任务状态通过目录位置表达，不使用 `.done.md` 文件名。

本地视觉 QA 截图、baseline PNG 和浏览器验证截图不提交到 Git。需要长期追溯时，在 development 文档中记录入口 URL、尺寸、DPR、日期、DOM / overflow 度量和人工观察结论；图片文件仅作为本机临时产物保留。

### `superpowers/`

该目录由 agent workflow 产生（通常是在设计某个大组件、写实现计划或保留设计演化记录时）。

该目录的文档主要用于：

- 追溯某次需求或设计是如何形成的
- 保留 specs / plans 的历史上下文
- 为后续正式提升到 `product/`、`architecture/` 或 `design/` 提供来源

它不是默认的长期事实来源；若某条结论已经变成稳定规范，应把长期版本沉淀到前三条主线目录中。

### `learning/`

存放一些攻关疑难杂症的成功经验，供后续参考。

### `issue/`

存放已经确认存在风险、当前只做了局部修复或暂缓系统化处理的问题。

已确认完成的问题文档应移入 `issue/closed/`。如果某个问题实际已经修复，但文档状态尚未回填，不要仅凭文件名移动；先确认对应修复、验证结果或当前事实，再决定是否归档。

这一层回答的是：

- 当前观察到的问题是什么
- 已经做了哪些局部缓解
- 为什么还需要后续彻底修复
- 后续应从哪个架构或产品方向继续推进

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
- Agent 开工前可先读 `docs/AGENT_NAV.md`，再按任务跳到长期事实源；如果任务是研究外部生态、方案对比或未来路线判断，再查 `docs/navigation/`。
- 产品问题先找 `product/`，架构边界先找 `architecture/`，UI / 视觉问题先找 `design/`。
- 如果只在 `superpowers/` 找到内容，默认把它当作历史 spec，而不是已经完成提升的长期规范。
- 如果你要理解“桌宠套组是什么、动作编辑为什么存在、用户在里面编辑什么、素材替换怎么走”，建议先按 `docs/product/INDEX.md` -> `桌宠套组产品说明.md` -> `动作编辑产品说明.md` -> `桌宠编辑模型.md` -> `桌宠素材编辑流程.md` 的顺序阅读。

## 额外要求

如无特殊要求，项目的 UI 设计首先读取 `docs/design/DESIGN.md`，遵从该文件的设计理念；若是控制面板，再补充阅读 `docs/design/control-console-ui-design.md` 确认适用范围。
