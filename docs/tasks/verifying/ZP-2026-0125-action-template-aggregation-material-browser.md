ID: ZP-2026-0125
Kind: feature
Priority: P1
Title: 动作模板按模板聚合与当前动作素材浏览
Owner: qzq
Created: 2026-10-17
Updated: 2026-10-18
Scope: action-template-viewer,current-pet-actions,preview-material-browser,console
Source: user-confirmation-2026-10-17
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: ZP-2026-0100, ZP-2026-0102, ZP-2026-0105
Related: ZP-2026-0109.2, ZP-2026-0123, ZP-2026-0124, docs/draft/action-template-aggregation-assessment.md

# 动作模板按模板聚合与当前动作素材浏览

## 当前交接摘要

2026-10-18 已完成实现、自动化回归、浏览器视觉与键盘验收，以及产品 / 设计 / 架构事实回填。当前桌宠左列按有效模板聚合，右侧按需浏览动作组使用场景与组内素材；停用但可解析素材仅以隔离覆盖预览。默认数据从 17 个动作组行收敛为 8 个模板行，“弹起回落”为 1 行、4 处使用。

分支 `codex/zp-2026-0125-action-template-browser` 的实现已提交，并按维护者指示并入本地 `dev`（未推送远程、未创建 PR）；同工作区原有的 ZP-2026-0124 改动作为独立提交一起并入。实现没有修改主 runtime 调度、动作组 schema、启用素材池或持久化路径。339 个测试文件全绿，4333 项通过、1 项跳过；构建通过。任务按维护者决定继续停留 `verifying/`，仅剩对最终页面的人工验收，验收后可移入 `done/`。可复验入口为 `?view=console-smoke&scenario=action-templates`，使用内存测试套组，不写用户配置。

## 目标与边界

- `当前桌宠动作` 左侧按 `effectiveTemplateId` 聚合，一模板一行；模板库继续一模板一行，现有库页行为不因本任务改变。
- 聚合项保留其可见动作组使用上下文：动作组名称、状态组、插槽、播放方式、时长、停留和回落等信息由右侧展示。
- 右侧按需提供两级浏览：先选动作组使用，再选该动作组的素材。只有一个选项时隐藏或弱化选择器，避免增加无意义操作。
- 缺少可解析素材地址、素材池为空或动作组无法形成可预览表现的 usage 直接过滤，不进入左侧聚合、usage 计数或右侧选择器。
- `enabled: false` 但仍有可解析地址的素材可以作为“停用 / 仅预览”候选；选择后使用页面级单素材隔离预览，不改变启用状态、封面、素材池或任何持久化配置。
- 页面保持只读；本任务不引入动作编辑、素材管理、模板管理或配置保存入口。
- 当前桌宠与模板库的素材来源继续隔离：当前桌宠读取真实动作组素材池，模板库沿用现有临时素材覆盖逻辑。

## 验收标准

### 信息架构与数据语义

- [x] 默认数据中左侧由当前动作组行收敛为按模板聚合的行；同一模板的多个 usage 显示一个模板名和明确的使用数量 / 筛选后数量。
- [x] 聚合键使用有效的 `effectiveTemplateId`，不按显示名称、动作描述或素材 URL 合并；同名不同 ID 仍为不同模板。
- [x] 每个 usage 保留原始 `actionGroupId` 和运行上下文；相同模板跨状态组、跨插槽使用时可分别浏览，不能因为聚合丢失上下文。
- [x] 缺素材、全禁用且不可预览、地址无法解析的动作组不出现在左侧、usage 计数或右侧；过滤结果不会产生空聚合项。
- [x] 停用但可解析素材在右侧素材候选中可见，并有清晰的“已停用 / 仅预览”状态；选择它不会写入任何配置或改变实际运行选择。
- [x] 状态组筛选、深链和刷新恢复都遵循上述语义：筛选先作用于 usage，再重算聚合计数；隐藏当前 usage 时自动选取可见项；存在 `actionGroupId` 深链时优先恢复原 usage。

### 预览与交互

- [x] 选中模板后，右侧能在多个 usage 间切换；切换后同步更新动作组名称、状态组、插槽、时长、播放方式、描述和回落信息。
- [x] 选中 usage 后，右侧能在多个素材间切换；切换立即重播当前模板表现，并保留当前 usage 的其他运行上下文。
- [x] 指定素材通过页面级、可恢复的 preview resolver 进入 `ActionPreviewSession`；停止、重播、返回基础状态、切换页面或异常销毁后均恢复真实运行时。
- [x] 预览请求的重播 / 去重身份至少包含 source、templateId、actionGroupId 和页面级 material identity，不能只比较模板 ID。
- [x] 当前桌宠选择停用素材时只显示预览结果；不调用会持久化 suite/actionGroupsV2/gallery/preferences 的路径，不改变 scheduler 或 runtime 的正常素材选择。
- [x] 单 usage 或单素材时不显示多余的切换控件；多 usage / 多素材时控件有清楚的当前项、数量和键盘焦点状态。

### UI、无障碍与验证

- [x] 左侧聚合列表和右侧素材区在 WebView `1100×760`、`820×620`、`560×420` 下无横向溢出；长模板名、动作组名和素材名可读且不破坏布局。
- [x] 素材候选区有独立滚动与选中态；停用素材的状态文案和视觉标记不只依赖颜色。
- [x] 键盘可完成模板、usage、素材切换；焦点可见；Escape / 返回基础状态不会留下孤立的临时预览覆盖；减少动态效果设置下不强制额外动画。
- [x] 补充 view-model、页面、preview session 的单元测试，覆盖聚合顺序、筛选计数、跨插槽 usage、缺素材过滤、停用素材预览和恢复行为。
- [x] 完成浏览器 WebView 手工验收并记录入口、尺寸、overflow 和关键 DOM / 运行时观察。
- [x] 交付前通过 `npm test`、`npm run build`、`npm run docs:check`、`git diff --check`；DComp 不作为默认门禁。

## 当前事实与入口

- 页面状态、列表渲染、筛选、深链和预览请求：`src/console/action-templates-page.ts`。
- 当前桌宠 / 模板库读模型：`src/console/action-templates-view-model.ts`；保留原 `currentSuiteGroups` 兼容投影，新增 `currentSuiteTemplates` 的 template → usage → material 聚合与筛选子集计数。
- 预览覆盖与恢复：`src/runtime/action-preview-session.ts`；当前桌宠真实素材选择：`src/runtime/pet-runtime.ts`。
- 动作组材料投影：`src/suite/pet-action-editor-model.ts`；页面级 material identity 应优先使用组内 material ID，必要时回退到稳定的页面会话键，不作为持久化 ID。
- 持久化边界：`src/state/pet-preferences-types.ts` 与 `docs/architecture/runtime/pet-action-group-contract.done.md`；动作组素材池仍是 group-scoped，不能因页面聚合而合并或迁移。
- 样式与响应式：`src/styles/console-action-templates.css`。
- 现有测试：`src/console/action-templates-page.test.ts`、`src/console/action-templates-view-model.test.ts`、`src/runtime/action-preview-session.test.ts`。
- 调研证据与当前基线：[动作模板聚合评估草案](../../draft/action-template-aggregation-assessment.md)。调研基线观察到当前桌宠为 17 个 action-group 行、8 个有效模板；「弹起回落」在多个动作组重复出现。

## 计划分步交付

### Wave 0：语义与契约

- [x] 将本任务移入 `doing/`，在实现分支记录当前基线和本任务决策。
- [x] 对照动作组契约、预览会话和产品 / 设计文档，明确“聚合只改变读模型和页面呈现，播放运行时仍按原 actionGroup 选择”的边界。
- [x] 先固定缺素材过滤、停用素材可预览、页面只读、模板库隔离和无持久化覆盖规则，避免实现中重新引入产品分歧。

### Wave 1：读模型

- [x] 在 view-model 中建立 template → usage → material 的页面读模型，保留首见顺序、原始 actionGroupId、状态组、插槽和完整播放上下文。
- [x] 在读模型层过滤缺素材 usage，同时保留有地址的 disabled material 并提供 preview-only 标记。
- [x] 为聚合、筛选子集计数、跨插槽 usage、同 URL 不同 material entry 和无空聚合项补充测试。

### Wave 2：左列聚合与上下文

- [x] 改造 current-pet 列表为一模板一行，显示模板元信息与 usage 计数；保留模板库现有列表。
- [x] 重新定义 selected template / selected usage 的恢复和降级策略，修复 view mode、筛选、深链切换时的陈旧 actionGroupId。
- [x] 确保左列聚合不会改变当前动作组的实际触发、停留、回落和运行时选择。

### Wave 3：右侧素材浏览与隔离预览

- [x] 增加 usage 选择器和素材选择区；单项时自动降级，多项时展示当前项、数量和状态。
- [x] 将选中的 material 转成 preview session 的单素材隔离覆盖；切换、播放、重播、停止和异常路径都能恢复真实状态。
- [x] 扩展预览请求身份和测试，避免同模板不同 usage / material 被错误复用。

### Wave 4：UI、无障碍与响应式

- [x] 按现有 console token 完成布局、选中态、停用态、素材缩略 / 信息呈现和局部滚动。
- [x] 覆盖键盘焦点、Escape / 返回、减少动态效果和三档 WebView 尺寸；检查左列、右侧预览与说明区不互相挤压。

### Wave 5：全面验收与事实回填

- [x] 运行 focused tests、全量测试、构建、文档检查和 diff 检查；失败时回到 `doing/` 修复。
- [x] 用浏览器验证 current-pet 聚合、重复模板 usage 切换、停用素材预览、模板库不回归和响应式布局。
- [x] 更新 `docs/product/动作编辑产品说明.md`、`docs/product/桌宠动作开发控制台.md`、`docs/design/control-console-ui-design.md` 及需要变更的架构事实，移除“当前桌宠按 action group 重复列出”的过时描述。
- [x] 生成 `docs/tasks/INDEX.md`，附测试与浏览器证据后移入 `verifying/`。
- [ ] 维护者完成人工验收后移入 `done/`。

## 非目标、风险与回滚

- 非目标：合并或迁移动作组；改变 scheduler、runtime 正常素材选择、动作组持久化 schema、gallery / preferences 数据；新增动作编辑器或素材管理器；重做模板库的完整画廊。
- 风险：旧页面深链只携带模板 ID 时无法唯一确定 usage；通过保留首见 usage、优先 actionGroupId、最后回退到可见第一项处理，并在测试中固定规则。
- 风险：素材投影中的旧格式可能只有位置 ID；material identity 仅在页面会话内稳定，若未来需要跨会话恢复应另建数据契约，不在本任务中偷偷扩大范围。
- 风险：停用素材可能能解析但视觉资源不完整；读模型必须以可解析地址 / 可形成预览为准，异常项过滤并记录可诊断原因。
- 回滚：撤回页面、view-model、样式、preview resolver 和测试 / 文档变更即可；不需要数据迁移，也不触碰用户已保存的动作组与素材配置。

## 证据与回执

- 调研草案记录了代码入口、运行时边界、当前页面观察、建议读模型、验收矩阵和已知文档漂移：`docs/draft/action-template-aggregation-assessment.md`。
- 调研阶段 focused baseline 已通过：`action-templates-page.test.ts`、`action-templates-view-model.test.ts`、`action-preview-session.test.ts` 共 90 项测试通过。
- WebView 入口：`http://127.0.0.1:1420/?view=console&section=action-templates`。基线 DOM 观察为当前桌宠 17 个 action-group 行、8 个有效模板；截图接口当时超时，因此后续视觉验收需以可复现浏览器步骤和 DOM / overflow 结果为准。
### 实现与回归（2026-10-18）

- 读模型：按有效模板 ID 和首见顺序聚合，筛选先作用于 usage；空池、不可解析地址过滤，disabled-only 但有地址的组仍可预览。同 URL 的不同条目保持独立 material identity。
- 页面：模板、usage、素材三级选择一致；actionGroupId 深链优先，筛选隐藏当前项时回落到可见 usage。单项控件隐藏，详细上下文由注解保留。素材切换、同模板不同组与重播均使用完整请求身份。
- 隔离会话：单素材覆盖只进入 preview runtime；停止、重播、自然 idle、隐藏、销毁、resolver 抛错和 dispatch 失败均恢复原动作组投影。页面没有 suite / gallery / preferences 写路径。
- 集成复审修复两项：初始选择协调后的标题与预览 aria-label / img alt 同步；同 usage 素材切换保留列表 scrollTop 并让当前焦点进入可见范围。均增加回归测试。
- focused：view-model 18、page 49、preview session 48，共 115 项；smoke 场景 18 项。全量已覆盖这些测试。
- `npm test`：339 个文件通过，4333 项通过、1 项跳过（4334 总计，61.08s）。与生产构建并行的前一次运行出现既有 `action-editor-panel` 素材管理用例 5000ms 超时；未放宽超时或修改该测试，单独重跑完整测试集后全绿。
- `npm run build`：通过（Pi 资源构建、TypeScript 和 Vite）；保留已有大于 500kB chunk 提示。
- `npm run docs:index` 已生成 148 项任务看板，`npm run docs:check` 与 `git diff --check` 均通过。实现提交在分支 `codex/zp-2026-0125-action-template-browser` 上落地，并按维护者指示以合并提交并入本地 `dev`；本轮未推送远程、未创建 PR 或发布。

### WebView 浏览器验收（2026-10-17 至 2026-10-18）

- 环境：本机 Ego Lite / Chromium、Vite `127.0.0.1:1420`，DPR 1。参考表面为现有高级设置页；使用生产 renderer 的浏览器路径，未执行 DComp 或原生 Tauri 实机验收。
- 默认套组入口：`http://127.0.0.1:1420/?view=console&section=action-templates`。确认 17 个动作组聚合为 8 行，弹起回落 4 处使用。
- 边界 fixture：`http://127.0.0.1:1420/?view=console-smoke&scenario=action-templates`。长名称模板含 3 个跨状态组 / 插槽 usage；手机组 3 个可预览条目，包含停用素材和同 URL 不同条目；空池和无法解析条目不进入候选。

| 视口 | document clientWidth / scrollWidth | 主区 clientWidth / scrollWidth（稳定后） | 观察 |
| --- | --- | --- | --- |
| 1100×760 | 1100 / 1100 | 880 / 880（导航展开） | 左右两列，舞台、使用场景、素材与控制条完整可见；长模板名称换行，未破坏布局 |
| 820×620 | 820 / 820 | 820 / 820（导航收起） | 单列主滚动，键盘可滚动到素材和播放控件，控件无横向溢出或遮挡 |
| 560×420 | 560 / 560 | 560 / 560（导航收起） | 长标题换行；素材区 clientHeight 126 / scrollHeight 134，局部纵向滚动；播放 / 重播 / 停止完整留在主区宽度内 |

- 三档均无失败图片；截图逐一检查首屏与滚动后的素材 / 播放控件。截图只在临时目录用于本轮视觉核对，不作为长期证据或提交到 Git；上述入口、尺寸和观察可重复验证。
- Tab 移至第二个素材时 `:focus-visible=true`，轮廓为 2px 实线；Enter 触发停用图片预览，两面图片均为 `pet-xiaoz-rest-phone-2.webp`。Escape 经过 fallback 后回到 idle。
- 选择 disabled-only 的工作场景：单素材控件隐藏、注解显示“已停用 / 仅预览”，播放可用。筛选“用户反馈”后聚合显示 `1 / 3 处使用`，原手机 usage 自动切到摸头反馈，usage 和素材单项选择器隐藏，停留 2.4s 与回到触发前状态同步。
- 模板库选择“打个盹”临时图，切到当前桌宠恢复其组内素材，切回模板库保留临时图；恢复默认与 Escape 后 idle 正常，图库选择没有污染当前组。
- `prefers-reduced-motion: reduce` 生效时列表 transition 为 0.001ms、素材控件为 0s，无新增强制动画。深色 `&theme=dark` 在 1100×760 下截图确认可读，主区 880 / 880 无横向溢出。

## 长期结论回填

已回填：

- [动作编辑产品说明](../../product/动作编辑产品说明.md)：模板聚合、组内素材浏览与只读边界。
- [桌宠动作开发控制台](../../product/桌宠动作开发控制台.md)：两个分区、usage 计数、深链恢复、停用素材与来源隔离。
- [控制台 UI 设计](../../design/control-console-ui-design.md)：聚合行、按需选择器、选中与停用状态、长名称和局部滚动。
- [动作组契约](../../architecture/runtime/pet-action-group-contract.done.md)：页面读模型、单素材内存覆盖、请求身份及恢复生命周期，不改主运行时与持久化。
- [真实 UI 参考场景](../../design/ui-reference-surfaces.md)：可重复的 action-templates 内存验收 fixture。调研草案保留历史基线并指向本任务。

## 收尾回执

开发与浏览器验收完成，`npm test`、`npm run build`、`npm run docs:check`、`git diff --check` 全部通过，实现已按维护者指示并入本地 `dev`。等待维护者人工验收最终页面，任务停留 `verifying/`，不将 Agent 检查冒充维护者确认。
