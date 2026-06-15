# Action Editor Gallery IA Roadmap

> 状态：done
> 创建：2026-06-14
> 最近更新：2026-06-14
> 背景：动作组素材池和 `actionGroupsV2` 底层能力已经落地，但动作编辑 UI 仍主要呈现为动作参数卡片列表，用户第一眼不容易理解“一个动作组可以拥有多个动作素材”。
> 定位：本文只处理动作编辑 UI 信息架构迁移；不重新定义动作组 contract、素材池 schema、运行时随机选择或 `.zpet` 打包规则。

## Problem

动作编辑的产品目标已经从“替换某个动作当前图片”升级为“在动作组上下文里管理动作素材池”。当前底层也已经具备这条能力：

- `PetSuite.actionGroupsV2` 已成为 suite-scoped canonical action group projection / storage。
- 每个动作组的 visual contract 可以直接拥有 material pool。
- 旧单素材字段和 v1 `actionGroupMaterialPools` 只作为 legacy input / package compatibility / 旧 UI 写入兼容字段。
- 运行时进入动作组后，会在该动作组启用素材集合中选择本次表现素材。

但现有 UI 仍然保留上一版心智：

- 一级页是动作组大卡片列表，每张卡以一张 preview 为视觉中心。
- 多素材能力藏在 hover 操作中的 `管理素材池` 或二级素材池页。
- `更换图片` 和 preview 点击仍然容易被理解为单图替换。
- 卡片内仍承载高级参数折叠区，一级页面读起来像“动作参数卡”，不是“动作素材画廊”。
- 分页按卡片数量切分，一屏只能看到少量动作组，不利于扫读各组素材覆盖情况。

这会让用户错过当前最重要的 Basic 主任务：为每个动作组直接添加和查看多张动作素材。

## Current Code Facts

当前相关实现集中在：

- `src/suite/pet-action-editor-model.ts`
  - `PetActionEditorActionGroup.materialPool` 已是 action editor read model 的一等投影。
  - `definition` / `editable` / `materialPool` / `summary` / `authoringPolicy` 已能支撑 Basic 与 Advanced 分层。
- `src/console/action-editor.ts`
  - `renderActionEditorActionCardList()` 仍渲染 `pet-action-editor-action-card-list` 与每个 `pet-action-editor-action-card`。
  - 卡片默认层显示封面 preview、素材摘要和 hover 操作。
  - `renderActionEditorMaterialPoolPage()` 已支持素材池管理：添加、启用 / 停用、移出、设置封面。
- `src/console/action-editor-panel.ts`
  - `ActionEditorPanelState.activeAssetsPage` 已支持 `list`、`picker`、`material-manager`、`create-group`、`create-group-picker`。
  - 素材池写入、恢复默认、时长、模板和触发映射保存逻辑已经拆在 action editor panel 交互层。
  - 现有素材池交互仍主要通过 legacy compatibility 字段 `actionGroupMaterialPools` 写入，再由偏好保存 / 套组投影流程同步生成或保留 `actionGroupsV2`；新增入口必须显式守住 v2 canonical 与 legacy projection 的同步不变量。
- `src/styles/action-editor.css`
  - 仍以 card、preview shell、advanced disclosure 和 picker / material pool 子页样式为主。
  - 当前圆角、gap、shadow 和大 preview 更接近上一版 card-based authoring，而不是资源管理器式素材画廊。
- `src/console/action-editor-card.test.ts`、`src/console/action-editor-panel.test.ts`
  - 测试仍明确断言 flat action-group card list、每页 5 张卡、卡片里的高级区与素材池入口。

这些事实说明：本轮主要是 UI 信息架构和交互入口调整，不需要重新做数据模型或运行时能力。

## Product Decision

动作编辑应从“动作组卡片列表”迁移到“动作组素材画廊”。

### Level 1: Material Gallery

一级页面默认服务 Basic 主任务：

- 直接看到每个动作组。
- 直接看到每个动作组已有的多张动作素材。
- 直接看到哪些素材启用、哪张是封面。
- 直接看到动作组还能继续添加素材。
- 能从当前动作组上下文添加素材，而不是进入全局图库心智。

一级页面不再把时长、动作模板和触发映射作为主要表单露出。它们可以以短摘要存在，但不应抢走素材池主任务。

### Level 2: Action Group Detail

二级页面承接 Advanced 与精细管理：

- 动作时长。
- 动作模板。
- 触发方式。
- 播放类型 / 模板兼容摘要。
- 素材池完整管理：启用 / 停用、移出、设封面、恢复默认。
- 未来素材级权重、标签、冷却、排序或批量整理。

换句话说，一级页面回答“这个动作组有哪些图片表现”，二级页面回答“这个动作组的行为和素材细节怎么调”。

## UI Shape Brief

```text
Surface lane: desktop authoring tool inside control console
Current object: 当前激活桌宠套组的动作组素材池
Primary user task: 为动作组查看、添加和整理多张动作素材
Main layout: toolbar + compact filter row + vertical action-group rows with horizontal material galleries
Information hierarchy: 动作组名称 / 状态组 / 触发摘要 -> 素材缩略图 -> 添加素材 -> 详情调参
State expression: 素材数量、启用数量、封面、未配置素材、受保护 idle fallback
Action area: 每行动作组右侧或素材轨末尾的添加 tile；详情 / 更多操作集中在行尾
Density budget: resource-manager density, 8-12px gaps, 12-14px body controls
Card / surface budget: no large section cards; repeated rows and material tiles only
Typography budget: row title 15-17px, labels 12-13px, no hero typography
Anti-pattern to avoid: card stack, hidden hover-only primary action, single-image replacement wording
Standalone QA URL: http://localhost:1420/?view=console with action editor section; if the main worktree already owns 1420, use a worktree-local fallback port and record it in Verification Notes.
```

## Proposed UX

### Gallery Row

每个动作组在一级页呈现为一条稳定行，而不是一张大卡。

建议结构：

```text
[动作组信息] [素材 tile] [素材 tile] [素材 tile] [+ 添加素材] [详情] [更多]
```

动作组信息区：

- 动作组名称，例如“手机动作组”“摸头反馈组”“开心表情组”。
- 状态组 tag，例如“自由活动”“用户反馈”“表情”。
- 一行短摘要，例如 `3 张素材 · 2 张启用 · 点击头部`。
- 空素材状态显示 `未配置素材`，不借用默认角色素材制造假覆盖。

素材 tile：

- 固定尺寸缩略图，优先使用当前 material pool 的素材。
- 封面素材有轻量标记，例如 `封面`。
- 停用素材有低饱和遮罩或 `停用` 标记。
- hover / focus 可出现次级动作，但一级主路径不能只靠 hover 才可发现。

添加 tile：

- 永远出现在素材轨末尾。
- 使用清晰的 `+` 图标或加号卡片形态。
- 文案可短到 `添加素材`。
- 点击后进入当前动作组上下文的 picker / add flow。

详情入口：

- 行尾使用 icon button 或短按钮进入动作组详情。
- 详情承接高级参数和完整素材管理，不和添加素材抢主视觉。

### Picker / Add Flow

第一波可以复用现有 picker / material manager 能力，但要改变用户心智：

- `更换图片` 应降级为兼容入口或重命名为 `添加素材`。
- 从一级页点击 `+ 添加素材` 后，结果应加入素材池，不移除已有素材。
- `设为封面` 和 `只使用这一张` 必须与 `添加素材` 区分。
- 当前套组图库空间仍是默认素材来源；系统素材只作为可用补充。

### Detail Page

第一波不需要一次性做完整复杂详情页，可以先把现有 `material-manager` 子页扩展为动作组详情页：

- 顶部对象摘要：动作组名称、状态组、素材覆盖、触发摘要。
- 主区：素材池管理。
- 右侧或下方 inspector：时长、动作模板、触发方式。
- 底部或行内：恢复默认、删除动作组等低频操作。

后续如果二级页面变重，再拆成 `素材` / `参数` 两个 tab。

## Development Waves

### Wave 0: Roadmap And UI Contract

状态：done。

- 新增本文，固定一级素材画廊与二级调参的方向。
- 与现有产品文档对齐 Basic / Advanced 边界。
- 明确本轮不改 action group v2 storage、不改 runtime random material selection。

### Wave 1: Level-1 Gallery Read Model And Markup

状态：done。

目标：把一级页从 action card list 改为 action-group gallery rows。

- 保留 `PetActionEditorActionGroup.materialPool` read model。
- 新增或替换 `renderActionEditorActionCardList()` 的一级渲染结构。
- 每个动作组行展示 material pool 中的素材 tile、封面、启用状态、数量摘要。
- 在每行动作组素材轨末尾加入 `+ 添加素材` tile。
- 保留 filter，但一级默认不再按 5 个动作组截断用户第一眼认知；优先改为按状态组分段 + 垂直滚动，只有当动作组数量明显膨胀或性能需要时再引入虚拟化 / 分页。
- 如果第一波因实现范围必须暂保分页，分页必须改成行列表语义并提高默认可见数量，同时把“不能继续每页 5 张大卡心智”作为临时验收门槛。

### Wave 2: Add-Material Entry Rewire

状态：done。

目标：让一级主操作变成添加素材，而不是替换当前图。

- 将一级 `+ 添加素材` 接到现有素材池 add flow。
- 弱化或移除一级 `更换图片` 文案。
- 保留 legacy 单图 picker 兼容路径，但不作为默认视觉主操作。
- 添加成功后回到动作组画廊行，并更新素材 tile / 数量摘要。
- 写入路径必须验证 active suite 的 `actionGroupsV2.groups[].visual.materialPool` 与 legacy `actionGroupMaterialPools` compatibility projection 同步；如果实现仍复用 legacy write helper，应在同一交互后通过当前偏好快照或保存后的 sanitize 结果确认 v2 material pool 已更新。

### Wave 3: Detail Page / Advanced Parameter Move

状态：done。

目标：把行为参数从一级行移出，进入动作组详情。

- 新增 `activeAssetsPage` 状态，例如 `action-group-detail`，或复用并扩展 `material-manager`。
- 将时长、动作模板、触发方式和播放类型摘要迁入详情页 inspector。
- 详情页继续保留完整素材池管理。
- 删除、恢复默认等低频操作集中到详情页或行尾菜单。

### Wave 4: Visual Hardening

状态：done；浏览器三档 QA 记录见下方 Verification Notes。

目标：让动作编辑符合控制台 desktop authoring 工具气质。

- CSS 从 large card / preview shell 收敛到 resource-manager row + gallery tile。
- 固定 tile 尺寸、缩略图比例、行高和 action area，避免 hover 或长文案导致布局跳动。
- 降低圆角、阴影和卡片堆叠感，遵守 `ui-agent-contract` 的密度预算。
- 检查窄窗口 fallback：`1100x760`、`820x620`、`560x420`。

### Wave 5: Tests And Documentation Backfill

状态：done。

目标：替换旧卡片断言，补齐新 IA 行为测试。

- 更新 `action-editor-card.test.ts`：
  - 不再断言 5 张大卡分页。
  - 断言每个动作组行能看到素材 tile 和 `+ 添加素材`。
  - 断言多素材池、单素材 legacy、空素材状态都能正确呈现。
- 更新 `action-editor-panel.test.ts`：
  - 断言从一级添加 tile 添加素材会写入 action group material pool。
  - 断言同一次添加会保持 active suite `actionGroupsV2` material pool 与 legacy `actionGroupMaterialPools` 投影一致。
  - 断言详情页仍能保存时长、模板和触发绑定。
- 更新 `action-editor-duration-template.test.ts`：
  - 不再依赖一级动作组卡片内的时长 / 模板控件。
  - 断言详情页 inspector 中的时长、动作模板、播放类型摘要和回退原因仍按原语义保存与展示。
- 需要时更新 `docs/design/` 或 `docs/product/`，把稳定后的一级画廊形态提升为长期 UI / 产品事实。
- 完成实现和文档回填后，将本文移入 `docs/development/done/`。

## Acceptance Criteria

- [x] 用户进入动作编辑一级页时，第一眼能看到动作组与其多张素材，而不是只看到一张 preview 卡片。
- [x] 一级页默认不再沿用每页 5 张大卡的截断心智；当前默认每页 24 条行式动作组，内置动作组可在一页扫读，后续动作组数量明显膨胀时再引入分组滚动或虚拟化。
- [x] 每个动作组行都有可见的 `+ 添加素材` tile，不依赖 hover 才能发现主操作。
- [x] 添加素材默认加入当前动作组素材池，不移除已有素材。
- [x] 添加素材后，active suite 的 `actionGroupsV2` canonical material pool 与 legacy `actionGroupMaterialPools` compatibility projection 保持一致。
- [x] 封面素材、启用素材、停用素材和空素材状态能被清楚区分。
- [x] 时长、动作模板和触发方式位于二级详情 / 高级调参层，不再成为一级主表单。
- [x] 旧单素材 preferences 和旧 `.zpet` 包仍可投影为单素材画廊行。
- [x] 非默认 / 导入套组缺少 optional action material 时继续显示空态，不借用默认角色素材。
- [x] 运行时行为、action group v2 storage 和 package compatibility 不因本轮 UI IA 调整发生语义变化。

## Verification Notes

- `2026-06-14`：`npx vitest run src/console/action-editor-preview.test.ts src/console/action-editor-create-group-panel.test.ts src/styles-action-editor.test.ts src/console/action-editor-card.test.ts src/console/action-editor-panel.test.ts src/console/action-editor-duration-template.test.ts` 通过，共 68 个动作编辑相关测试，覆盖一级素材画廊、添加素材写入、详情 inspector 保存、新建动作组、样式合约和 v2 / legacy material pool 同步。
- `2026-06-14`：`npm run build` 通过。
- `2026-06-14`：`npm test` 已执行；动作编辑相关测试全部通过，但完整套件仍有 14 个失败，集中在默认套组图库投影、旧 `appearanceSources` 期望和 AI shared UI 样式合约（如 `src/console/gallery-panel.test.ts`、`src/suite/pet-suite-package-import.test.ts`、`src/pet-app/app.integration.test.ts`、`src/state/pet-control-surface-settings.test.ts`、`src/styles-shared-ui.test.ts`、`src/console/app-render-model.test.ts`）。这些失败不在本轮修改文件范围内，作为独立验证残留记录。
- `2026-06-14` 浏览器 QA：在独立工作树服务 `http://127.0.0.1:1421/?view=console` 打开控制台并进入 `动作编辑` section；主工作区当时占用 1420，因此本次用 1421 作为 fallback 端口。
- `2026-06-14` 浏览器 QA 视口记录：
  - `1100x760 @ DPR 1`：17 条动作组行、17 个可见 `+ 添加素材` 入口、17 个 hidden detail controls；`scrollWidth=clientWidth=1100`，无横向溢出；首行动作组高 138px，添加 tile 86x112，hidden detail controls computed `display: none`。
  - `820x620 @ DPR 1`：17 条动作组行、17 个可见 `+ 添加素材` 入口、17 个 hidden detail controls；`scrollWidth=clientWidth=820`，无横向溢出；主内容区内部滚动可达。
  - `560x420 @ DPR 1`：17 条动作组行、17 个可见 `+ 添加素材` 入口、17 个 hidden detail controls；`scrollWidth=clientWidth=560`，无横向溢出；主内容区内部滚动后首行可进入视口，hidden detail controls computed `display: none`。

## Non-Goals

- 不新增素材级权重、冷却、标签或单素材时长。
- 不改变 scheduler 如何选择动作组。
- 不改变 runtime 进入动作组后如何随机选择素材。
- 不改变 `.zpet` 当前公开格式版本。
- 不把动作编辑升级成完整全局图库管理器。
- 不把 Hatch run folder、AI 生图 provider 结果或本机路径引入动作编辑主层。

## Open Questions

- 一级页是否还需要分页，还是改成按状态组分段 + 滚动更符合资源管理器心智？
- `+ 添加素材` 点击后应直接打开 picker，还是进入动作组详情并聚焦添加区？
- 二级详情第一波是复用 `material-manager`，还是新增更明确的 `action-group-detail` 页面状态？
- 旧 `更换图片` 是否保留为行尾菜单里的 `只使用一张素材`，还是完全隐藏到详情页高级操作？
- 默认展示名是否要把 `冰棍动作组` 这类具体物品名进一步泛化为“吃东西动作组”？

## Related Docs

- `docs/product/动作编辑产品说明.md`
- `docs/product/桌宠编辑模型.md`
- `docs/product/桌宠素材编辑流程.md`
- `docs/design/ui-agent-contract.md`
- `docs/design/modern-desktop-tool-ui-design.md`
- `docs/design/control-console-ui-design.md`
- `docs/development/done/2026-06-13-action-editor-basic-advanced-split-roadmap.md`
- `docs/development/done/2026-06-13-action-group-material-pool-roadmap.md`
- `docs/development/done/2026-06-14-action-group-data-model-v2-roadmap.md`
- `docs/architecture/runtime/pet-action-group-contract.done.md`

## Related Files

- `src/suite/pet-action-editor-model.ts`
- `src/console/action-editor.ts`
- `src/console/action-editor-panel.ts`
- `src/styles/action-editor.css`
- `src/console/action-editor-card.test.ts`
- `src/console/action-editor-panel.test.ts`
- `src/console/action-editor-duration-template.test.ts`
