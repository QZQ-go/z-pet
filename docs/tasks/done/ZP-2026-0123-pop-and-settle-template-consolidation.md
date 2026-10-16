ID: ZP-2026-0123
Kind: maintenance
Title: 单次弹起动作模板三合一：弹起回落
Owner: qzq
Created: 2026-10-16
Updated: 2026-10-16
Scope: action-template-catalog, runtime-action-selection
Source: 2026-10-16 用户确认三合一方案及 MVP 不兼容旧模板 ID 的取舍
Related: ZP-2026-0103, ZP-2026-0104, ZP-2026-0107

# 单次弹起动作模板三合一：弹起回落

## 当前交接摘要

方案已由维护者于 2026-10-16 确认。本轮已完成核心内置模板、默认候选、播放迁移、套组 / 控制台回归、长期事实文档同步和验收。

已确认的产品取舍：将“强调弹出”“嘿！”“注意到你”收敛为一个“弹起回落”模板；保留 `expression-pop` 的现有效果与技术 ID；直接退役 `double-take`、`notice-pop`，接受旧模板选择失效，不建设兼容映射或迁移层。“轻快回应”是独立的循环模板，继续保留。

以下步骤与验收项记录本次实施边界和证据；旧 ID 的文字引用仅作为失效负例或历史记录保留。

## 目标与已确认决定

| 项目 | 决定 |
| --- | --- |
| 唯一保留模板 | `expression-pop`，中文名称改为“弹起回落” |
| 用户可读说明 | 放大并向上弹起，再轻轻回弹，恢复原位。 |
| 动作效果 | 保持现有 `alert-pop + scale-pulse`、单次播放和 preset 节奏，不重新设计曲线 |
| 退役模板 | 删除 `double-take / 嘿！`、`notice-pop / 注意到你` 的内置定义、注册及生产引用 |
| 旧 ID 策略 | 不设 alias、不自动转换、不静默回退、不保留专供这两个 ID 使用的历史定义或循环副本生成逻辑 |
| 旧配置影响 | 接受旧模板选择失效；保留所在动作组、素材、触发、停留时长及回落配置，用户可重新选择有效模板 |
| 循环模板 | 保留 `notice-loop / 轻快回应` 的现有效果与循环语义 |

维护目标是只保留一套通用的单次弹起效果；不能只从界面隐藏两个条目，却继续在兼容层维护三套内置实现。模板库净减少两项，实际总数在开工时重新核对，不锁定并行工作中的中间计数。

## 调研事实与代码入口

以下是 2026-10-16 的工作区调研基线，实施前应复核。

- [内置模板定义](../../../src/runtime/pet-action-template-builtin.ts)：三个模板均包含 `alert-pop`，分别叠加 `scale-pulse`、`freeze-then-release`、`translate-y-bob`；均为 once。
- [动效关键帧](../../../src/styles/motion-keyframes.css) 与 [舞台样式](../../../src/styles/pet-stage.css)：共用的 `alert-pop` 已包含向上放大、向下回弹和归位；本任务不修改共享关键帧。
- [应用模板与默认候选](../../../src/runtime/pet-applied-actions.ts)：`expression-pop` 默认用于 `rest-tiptoe`、`expression`、`expression-happy`，并作为电话反馈默认项及电话 / 摸头的共享单次候选。
- [编排器](../../../src/runtime/pet-orchestrator.ts)：未显式配置的摸头反馈只使用 loop 候选；显式选择遵循模板自己的播放类型。本次不把摸头默认改成单次弹起。
- [模板元数据](../../../src/runtime/pet-action-template-metadata.ts) 与 [registry](../../../src/runtime/pet-action-template-registry.ts)：清理退役模板定义、注册和分组，保留有效模板的统一查询路径。
- [旧播放迁移](../../../src/suite/pet-action-template-playback-migration.ts)：无播放版本的旧摸头默认 / `peek-out` 仍按既有循环语义迁移，其他可查询到的 once 模板可克隆为 legacy loop；退役的 `double-take` / `notice-pop` 不再有专门救援，保持失效引用。
- [动作组持久化](../../../src/suite/pet-action-group-v2.ts) 与 [套组包清单](../../../src/suite/pet-suite-package-manifest.ts)：旧 ID 可能存在于已保存配置和导入包中；保留其无效引用不等于删除整个动作组。

## 开发步骤

### 1. 接手基线并收敛模板定义

- 已核对当前 Agent 的重叠工作、最新提交、工作区与任务文档，并保留无关改动。
- 将 `expression-pop` 的名称改为“弹起回落”，同步说明、英文显示文案及 notes，保留技术 ID、效果组合、播放类型和现有节奏参数。
- 删除 `double-take`、`notice-pop` 的内置定义和元数据，更新 registry 投影及相关 fixture。不要把仍被其他模板使用的基础 effect preset 一并删除。
- 清理生产代码对退役 ID 的依赖；历史记录与明确验证“旧 ID 已失效”的负例允许保留文字引用。

### 2. 更新默认绑定并落实失效边界

- 将电话反馈的内置默认模板改为 `expression-pop`，同时纳入该槽位的共享候选；只改默认表而遗漏候选表不可验收。
- 将 `expression-pop` 作为摸头槽位可选的共享单次模板，替代原 `notice-pop` 入口；未配置的摸头反馈继续使用既有循环候选。
- 保留表情、开心和踮脚等现有 `expression-pop` 默认用途；其他触发、素材、时长及回落机制保持原语义。
- 移除旧播放迁移对退役 ID 的专门救援，例如 `notice-pop → notice-loop`；不引入历史 registry、副本生成或新版本迁移来维持它们。
- 保持缺失模板的通用处理：显式引用退役 ID 时报告不可用 / 返回无应用动效，不自动替换成“弹起回落”或“轻快回应”。确认动作组仍可编辑，并能重新选择有效模板恢复动效。
- 已经保存的用户自建模板、导入模板及独立 legacy 副本按自身定义继续处理，不批量清除用户数据；本任务也不顺带删除其他模板所需的全局迁移设施。

### 3. 回归验证并同步长期文档

- 更新模板目录、registry、默认候选、运行时标签和相关预览 / 编辑器的测试；重点验证新建配置与显式旧 ID 两条路径。
- 验证旧配置重载、旧包导入和无播放版本的摸头配置不会复活退役内置模板，也不会为其生成兼容循环副本。
- 按仓库 UI 工作流，在真实 WebView 相关表面检查模板库、蓝图选择与预览、电话反馈和摸头单次选择；确认预览与运行时使用同一效果。
- 已同步动作语义架构、运行时和动作编辑产品说明，并记录 MVP 的局部兼容断点；套组 / 偏好契约也已按实际行为更新。

## 验收标准

- [x] 模板库及可选列表只展示一项“弹起回落”，canonical ID 为 `expression-pop`；两个退役模板不再作为内置模板解析或播放。
- [x] 保留模板的轨迹、附加缩放、单次播放和节奏与原“强调弹出”一致，共享 effect preset 不因这次收敛发生变化。
- [x] 电话反馈、默认表情、开心表情、踮脚的有效默认选择均能正常播放；摸头可显式选择“弹起回落”，默认循环行为保持。
- [x] `notice-loop / 轻快回应` 仍可独立选择并循环播放。
- [x] 旧配置中的 `double-take`、`notice-pop` 明确失效，不被 alias、自动替换或历史副本恢复；无版本旧摸头配置也遵守本次决定。
- [x] 旧 ID 失效不会删除动作组或清空素材、触发、停留及回落配置，重新选择有效模板后可保存、重载并播放。
- [x] 有独立 ID 的用户模板与既有副本仍可正常处理，不因这次退役被批量删除。
- [x] 定向测试以及 `npm test`、`npm run build`、`npm run docs:check` 通过。
- [x] WebView 在 `1100x760`、`820x620`、`560x420` 完成模板入口、预览与布局验证，记录 URL、DPR、溢出指标和观察结论；不以 DComp 实机验收作为本任务门禁。
- [x] 长期文档与实际行为一致，验收完成后任务移入 `done/` 并运行 `npm run docs:index`。

## 证据与回执

- 核心实现：`expression-pop` 保留 `alert-pop + scale-pulse`、1200ms preset 和 once 语义，展示文案统一为“弹起回落 / pop and settle”；`double-take` 与 `notice-pop` 已从内置定义、元数据、registry fixture 和生产引用移除。电话默认与共享候选改为 `expression-pop`，摸头新增共享单次候选，默认仍为 `happy-sway` 循环；`notice-loop` 保持独立 loop。
- 失效边界：旧显式 ID 在 runtime / migration 中保持不可用，不 alias、不自动替换、不生成专用副本；动作编辑器和蓝图 inspector 显示“不可用：ID”并保留选择，修改时长不会清空，改选有效模板后可保存。
- 定向回归：17 个受影响测试文件、396 个测试通过；覆盖 registry、默认候选、runtime once 生命周期、旧套组迁移、动作编辑器持久化、模板库和蓝图分组。
- 全量回归：最终 `npm test -- --reporter=dot` 通过，339 个测试文件、4308 个测试通过、1 个既有跳过项。
- 构建：`npm run build` 通过，包含 Pi 资源构建、TypeScript 类型检查和 Vite production build。
- WebView：入口 `http://127.0.0.1:1420/?view=console&section=action-templates` 与 `http://127.0.0.1:1420/?view=console&section=blueprint`；DPR 1，尺寸 `1100x760`、`820x620`、`560x420`。三种尺寸均 `scrollWidth === clientWidth`、`scrollHeight === clientHeight`，页面和文档 overflow 均为 hidden。模板库 runtime 卡片为 10 项且仅有一个 `expression-pop`；预览在动作执行阶段同步 `data-pet-applied-action-id=expression-pop`、`data-pet-applied-action-label=弹起回落`、`data-pet-effect-presets=alert-pop scale-pulse`、`data-pet-playback-mode=once`。蓝图中摸头选项包含本地 `happy-sway` / `notice-loop`、共享 `expression-pop` 和跨槽位候选；电话默认选中 `expression-pop`，重载后摸头改选仍保持并显示单次播放。测试期间的浏览器存储已恢复原值。
- 视觉限制：Ego Lite `Page.captureScreenshot` 在本机持续超时，未保留截图文件；DOM、可访问性树、运行时属性和溢出指标均已完成核验，未以截图缺失替代交互验证。
- 长期事实已同步至动作模板运动语义、动作组契约、runtime、偏好状态、套组包格式、桌宠套组和动作编辑产品说明。

## 非目标、风险与回滚

- 非目标：调整通用曲线、合并循环回应、重做模板库 UI、全面删除历史迁移、修复其他 Agent 的并行工作。
- 已接受风险：旧套组中显式选择退役 ID 的动作失去该模板动效，需要用户手动重新选择；不承诺恢复原视觉。该决定仅针对本任务的两个内置 ID，不推广为任意数据可丢弃。
- 若缺失引用导致整个套组不可编辑或无关数据丢失，应修复通用失效处理，不能借机恢复两个模板的专用兼容层。
- 回滚通过撤销本任务实现提交恢复定义与默认绑定；本任务不改写旧 ID 或清除用户数据。用户期间手动改选的配置不自动回滚。

## 实施状态

- 已按 `deferred/ → doing/ → verifying/ → done/` 完成实现、回归、证据回填和文档健康检查；不兼容取舍无需重复确认。
- 验收已通过，任务文件随本次收尾移入 `done/` 并刷新任务索引。
- 截图接口超时仅影响临时视觉文件，不影响已完成的 DOM、运行时和布局验收；不恢复已退役模板的兼容层。

## 实际变更范围

本次实际范围包括内置模板目录与 registry、默认候选和迁移边界、动作编辑器 / 蓝图的失效引用呈现、相关回归测试，以及动作模板、runtime、偏好、套组包和产品说明等长期事实文档。未修改共享 `alert-pop` 关键帧、DComp 渲染路径、用户自建模板数据或其他无关 Agent 改动。
