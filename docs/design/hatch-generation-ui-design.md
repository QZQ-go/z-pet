# Hatch 生成入口 UI 设计规范

## 文档目的

这份文档保留 Hatch / Lab authoring UI 的历史设计边界，并继续约束 `.zpet` / Hatch 结果安装前审阅。App 内控制台 Lab section 产品入口已冻结，不再作为当前长期界面继续开发。

它只负责用户界面如何组织信息、反馈状态和承接安装前审阅，不定义 task snapshot、Tauri command、CLI run folder、provider 协议或 `.zpet` manifest。内部职责以 `docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md` 为准，产品定位以 `docs/product/Hatch一键生成桌宠产品说明.md` 为准。

## 界面定位

历史 Hatch 生成入口曾定位为桌面端 authoring 工作面，而不是营销页、provider 调试台或素材批处理器。当前 App 内生成入口冻结；后续生成默认走外部 Agent skill / toolchain，App 只保留 `.zpet` 导入和安装前审阅。

如果未来重启 App 内 Lab，界面应按生成阶段组织成工作区，而不是把所有能力堆在同一页。冻结的 Lab 至少曾区分：

- 人设图：名字、描述、画风、参考图和创建任务入口；
- 槽位素材：当前任务状态、阶段进度、slot profile、继续生成、取消、重试和清理；
- 配置：provider 凭据状态、保存 / 清除动作和本机生成环境说明；
- 安装前审阅：从 `needs-review` 任务进入 `.zpet` review，并确认安装为本地套组。

它不应把用户带到一段产品介绍，也不应把 prompt、provider payload、run folder、内部脚本路径作为主层信息展示。

## 信息层级

Hatch 表面应保持控制台既有的 summary-first、低噪音风格。

推荐信息顺序：

1. 人设图输入表单；
2. 人设任务创建结果；
3. 槽位素材任务摘要；
4. 阶段进度和状态消息；
5. 安装前 review；
6. 低频清理 / 失败修复动作；
7. 配置页中的 provider 凭据摘要与配置动作。

任务摘要应优先使用用户能理解的阶段：

- 等待生成；
- 生成素材；
- 背景移除；
- QA 检查；
- 打包结果；
- 等待审阅；
- 已取消；
- 失败。

provider polling 计数可以作为生成阶段的辅助进度，例如“生成素材 provider 1/3”。它仍是低敏摘要，不应展示 provider job id、asset id、HTTP 状态、原始响应或请求 payload。

## 表单与控制

生成输入表单应保持紧凑但明确：

- 桌宠名字是主输入；
- 描述用于表达角色、性格、陪伴方式或外观方向；
- 画风是普通文本或受控选项；
- 参考图选择使用明确的选择按钮和文件摘要；
- 缺少参考图时应表达为“可选”或“尚未选择”，不是错误。

凭据配置应放在独立配置页，只展示配置状态和保存 / 清除动作。密码输入保存后应清空，不应回填明文 secret。凭据错误应提示用户回到本机配置，而不是展示 provider 内部认证 payload。

按钮应遵守控制台按钮层级：

- 主路径动作使用明确文字按钮；
- 同一任务上的操作保持成组排列；
- 取消和清理不应伪装成主成功动作；
- 任务 pending 时禁用会造成重复提交或状态错乱的按钮。

## 任务状态反馈

状态反馈应放在任务卡片或任务区域内，而不是依赖用户去看日志。

任务运行中应展示：

- 当前阶段；
- slot 级总体进度；
- provider polling 子进度；
- 一句短状态消息。

失败时应展示可执行的下一步，例如重试某个 slot、重跑 QA 或重新打包。失败文案应是低敏、可理解的摘要，不应包含本机路径、prompt 原文、provider token 或原始响应。

取消时应明确表达“任务已取消”，并保留清理入口。取消不应让用户误以为生成结果已安装或当前桌宠已改变。

## 安装前审阅

`needs-review` 状态进入安装前审阅，而不是自动安装。

Review surface 应展示：

- 生成桌宠名称；
- `.zpet` package 可用状态；
- 素材数量和图库项数量；
- required slot 覆盖是否满足；
- 可用时展示 contact sheet preview；
- 安装和取消安装动作。

Review surface 只展示包摘要和预览，不展示 `.zpet` 本机路径、run folder、provider payload 或 prompt 原文。用户取消 review 时不改变现有套组；确认安装后复用普通套组导入语义。

## 与动作编辑的衔接

安装成功后，界面应把用户自然带向“继续编辑这只桌宠”的路径。

可接受的衔接方式包括：

- 在成功反馈中明确新套组已安装；
- 聚焦或提示“切换到此套组”；
- 切换后引导用户进入交互蓝图；
- 由交互蓝图中的素材与行为命令承接后续微调。

Hatch 表面本身不应扩展成完整动作编辑器。生成结果的后续素材替换、时长和动作模板调整，应回到交互蓝图的动作创作流程。

## 视觉与布局

App 内 Lab / Hatch authoring surface 当前已冻结，不再作为控制台内的产品功能区继续开发。控制台侧边栏不显示 `实验室 / 生成桌宠`，右键菜单和聊天态菜单也不显示“桌宠实验室”。当前仍有效的产品 UI 是控制台套组面板中的 `.zpet` / Hatch 结果导入与安装前审阅。

它应遵守 `ui-north-star.md` 与 `control-console-ui-design.md` 的低噪音 authoring surface 方向：

- 使用浅色、克制、信息密度适中的表面；
- 避免营销式 hero、装饰性大图和夸张渐变；
- 表单、状态和 review 区域应清晰分组；
- 卡片只用于任务、review 或重复项目，不做层层嵌套；
- 进度信息应可扫读，不用长段解释生成原理。

窄桌面窗口下可以单列排列，但这只是桌面窗口缩放 fallback，不是移动端产品承诺。

## Lab Blueprint 与真实实现（冻结）

Lab / Hatch authoring surface 的 App 内产品化已暂停。本节保留为历史设计资产和开发 fallback 说明，不再作为后续必须迁移真实业务 UI 的 active 基线。后续桌宠生成默认通过外部 Agent skill / toolchain 产出 `.zpet`，再回到控制台套组导入链路。

历史 Lab / Hatch authoring surface 曾通过 `?view=playground&demo=lab-blueprint` 固定静态蓝图，再迁移真实业务 UI。

蓝图用于审阅窗口结构、状态层级、三档桌面尺寸 fallback 和共享 primitive 接入方式；它不接真实 task runner、credential store、本机文件或 provider 状态。如果未来重新启动 App 内 authoring UI，应重新评审产品边界，而不是直接沿用本节蓝图。

真实 Lab 应优先组合 `docs/design/ui-governance.md` 中的 shared primitive。页面专属样式只负责 Hatch 领域布局和特殊状态，例如 task summary、persona preview、stage progress、slot coverage、package review、credential section、canvas / inspector 分区和 action row；不要在 `lab.css` 中重新定义基础按钮、表单、empty state、dialog、toast、surface card、menu 或 tag 外壳。

当前 hardened 审阅入口是：

```text
http://localhost:1420/?view=playground&demo=lab-blueprint&frame=standalone
```

截至 2026-06-08，Lab Blueprint 已修订为 `v2`。这次修订的原因是：第一版虽然完成了 toolbar、canvas、inspector 和 shared primitive 的结构迁移，但人工审阅认为它的 UI 理念和美术观感仍偏普通卡片工作台，没有达到现代开源桌面 authoring 系统应有的密度、chrome 和对象感。因此后续不应继续把旧 Wave 1 蓝图视为可执行审美基线；真实 Lab 继续迁移或重绘时，应以 `data-lab-blueprint-version="v2"` 的静态蓝图为准。

`v2` 蓝图必须体现最新视觉调查的收敛结果：

- Chatbox：紧凑 workspace shell、轻 sidebar、顶部对象路径和 toolbar。
- Cherry Studio：provider / inspector object header、credential section、紧凑 row density。
- Open WebUI：split pane / artifact canvas、status strip、阶段与 review 工作区。

`v2` 的视觉方向应比第一版更像“系统工作台”：薄边界、低阴影、surface ladder、编号阶段导航、顶部 topbar、强 canvas、右侧 inspector 和短状态摘要。卡片只保留在安装审阅这类需要边界的对象上；普通输入和状态不得回退为 section card stack。

`frame=standalone` 用于隐藏 playground 外层侧栏，让 `1100x760` 标准窗口直接审阅目标 Lab chrome。普通 playground 入口仍保留用于和其他 demo 并排管理。

建议固定三档桌面窗口审阅尺寸：

- 标准：`1100x760`
- 紧凑：`820x620`
- 极小：`560x420`

三档下都应保证 titlebar 安全区、滚动容器、长中文文案、slot 名称、按钮组和主操作不会互相遮挡。

## 现代 Authoring Workspace

历史真实 Lab 迁移曾要求从“说明型页面 + section 卡片堆叠”收敛为现代 authoring workspace。当前该方向冻结，不继续产品化。

推荐结构：

- 阶段导航：人设图、槽位素材、安装前审阅、配置。
- Task summary toolbar：当前阶段、任务状态、slot 覆盖摘要和主操作。
- Canvas / preview：人设图预览、slot contact sheet 或 package preview 是视觉重心。
- Inspector：名字、描述、画风、参考图、凭据状态和保存动作。
- Summary / coverage：阶段进度、slot coverage、needs-review、失败恢复和安装前 review 摘要。
- Action row：创建任务、继续生成、取消、重试、清理、审阅安装等动作集中呈现，并根据 pending 状态禁用。

当前真实 Lab 业务 UI 曾采用上述 hardened 结构，但默认产品入口已隐藏。历史 `?view=console&section=lab` 回落到控制台默认 section；`?view=lab` 可作为开发 fallback / 局部验证入口保留。

- `.pet-lab-toolbar` / `data-lab-task-summary-toolbar` 承接当前阶段、短摘要、状态和主操作。
- `.pet-lab-canvas` / `data-lab-canvas-preview` 承接人设预览和任务流程，是视觉重心。
- `.pet-lab-inspector` / `data-lab-inspector` 承接名字、描述、画风和参考图。
- `data-lab-stage-progress` 与 `data-lab-slot-coverage-row-list` 以 row list 承接阶段进度和 slot coverage。
- `data-lab-credential-section` 采用 provider object header + credential fields + action row。
- `data-lab-package-review` 只在安装前 review 作为有边界对象出现。
- `.pet-lab-shell--embedded` 表示控制台内嵌模式，不渲染独立 Lab 侧边栏或独立 titlebar drag region；内部三页导航保持在 Lab 顶部局部导航中。

共享 primitive 接入范围：

- 使用 `.pet-ui-button`、`.pet-ui-field`、`.pet-ui-text-input`、`.pet-ui-textarea`、`.pet-ui-select`、`.pet-ui-surface-card`、`.pet-ui-empty`、`.pet-ui-tag`、`.pet-ui-list-row`、`.pet-ui-status-strip`、`.pet-ui-disclosure`、dialog、toast 和 menu 的基础外壳。
- `lab.css` 只保留 Hatch 领域布局、canvas / inspector 分区、stage progress、slot coverage、review summary、credential section、特殊状态和窄窗口 fallback。

不应采用：

- 每个 section 都包成浮动卡片。
- 第一屏由大标题、长说明和单个主按钮主导。
- provider 调试、payload、run folder、prompt、原始日志或 task snapshot 进入主层。
- 在 Lab 内扩展完整动作编辑器、artifact IDE、RAG 后台、provider marketplace 或素材批处理后台。

## 非范围

Hatch UI 不承接：

- provider 调试控制台；
- prompt 编辑器；
- run folder 文件浏览器；
- 原始日志查看器；
- 云端市场发布流程；
- 动画 atlas 编辑器；
- 完整动作编辑能力。

## Summary

Hatch 生成入口的设计目标是：**让用户用最少的表单输入发起生成，清楚理解任务状态，在安装前审阅结果，并把生成结果安全地变成一只本地桌宠套组。**

它应保持控制台式、工作流式、可取消和可恢复，而不是把生成过程暴露成 provider 技术界面。
