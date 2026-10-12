ID: ZP-2026-0119
Kind: feature
Priority: P1
Title: 图片库批量操作
Owner: qzq
Created: 2026-10-11
Updated: 2026-10-12
Scope: console-gallery
Source: user-request
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/architecture/state/pet-suite-gallery-space.done.md

# 图片库批量操作

## 当前交接摘要

批量选择、跨页全选、确认删除、目标套组绑定和最新引用重检已实现，任务进入 verifying。选择集合只存在于控制台 surface state；系统素材与全库引用素材不可选，删除只更新套组成员，不删除底层 user asset。待维护者复核当前分支，并处理环境相关的 Pi runtime 依赖审计 / 构建网络问题后再决定是否进入 done。

## 目标

为当前套组图片库增加批量选择和删除能力，支持快速清理未使用的候选素材。沿用系统内置图片不可删除、被任一套组的动作组或外观引用的图片不可删除，以及图库成员按套组归属的现有边界。

## 验收标准

- 图片库操作菜单可以进入和退出选择态。
- 选择态支持跨页选择用户图片，并可全选当前筛选结果；系统图片和被引用图片不可选。
- 删除前显示数量确认；确认时基于最新偏好重新检查引用，不能删除刚被引用的图片。
- 删除只移除发起确认时所属套组的图库成员；重试不能跟随新的激活套组。批量操作一次提交，不逐张保存偏好。
- 删除操作不删除底层 user asset 文件，也不触发垃圾回收；本轮不承诺磁盘空间立即回收。
- 删除成功、无可删除项、冲突或存储失败都有明确反馈，失败不清空当前选择。
- “未被动作组使用”筛选改为按实际引用状态表达，避免把外观引用误报为可删除。
- 确认弹窗有初始焦点、Tab 焦点约束、取消 / Escape 和关闭后焦点回收；提交中禁用重复确认。
- 覆盖批量删除、跨套组引用、并发重检、取消、提交失败和构建 / 测试门禁。

## 当前事实与入口

- `src/console/panels.ts` 渲染图库卡片、引用锁定提示、筛选和分页（每页 24 项）；当前没有选择态。
- `src/console/gallery-panel.ts` 挂载单张删除、上传、筛选和分页交互；单张删除调用异步 preferences operations。
- `src/console/surface-state.ts` 保存当前窗口的图库菜单、筛选和页码；选择集合应放在同一层，经 `app-render-model` / `app-rendering` / `app-section-interaction-context` 接入。
- `src/gallery/pet-gallery-usage.ts` 的 `collectGalleryAssetUsage` 收集整个套组库的外观、V2 动作素材池和兼容字段引用；批量入口应复用这份锁定事实。
- `src/state/pet-preferences-service-operations.ts` 和 `pet-preferences-service.ts` 已有单张删除重检；批量方法沿用 repository 的一次提交与目标套组绑定规则。
- `src/asset-store/pet-app-data-asset-store.ts` 已有独立的垃圾回收函数，但当前图库删除未接入自动调用；不把已有函数当成自动回收保证。

## 非目标与风险

- 本轮不增加批量重命名、移动、加入动作组、图片编辑、回收站或撤销删除。
- 不在删除接口内直接删除物理文件，避免误删其他套组仍引用的共享 user asset。
- 选择态只属于当前控制台窗口；切换套组、离开图库或退出选择态时清空集合和待确认请求。
- 保留当前跨套组引用锁定规则。本轮不改变“其他套组正在使用的同一资产也不可从本套组图库移除”的产品行为。

## 方案决策

1. **入口**：图片库右上角“图片库操作”菜单增加“选择图片”；选择态提供直接的“退出选择”入口。普通浏览保持现有预览、单张操作和上传流程。
2. **选择范围**：用户图片卡片显示复选框，系统图片和当前被外观 / 动作组引用的图片禁用。选择集合存放在控制台 surface state，不写入套组偏好；翻页和筛选只改变视图，已选 ID 继续保留。
3. **批量工具**：工具条显示总已选数量、“全选当前筛选”、“清空”和“删除所选”，必要时补充不在当前筛选内的已选数量。全选把当前筛选全部页面的可选 ID 加入选择集合；清空取消全部选择；没有选择时删除按钮禁用。选择态点击可选图片切换选择，预览仍可从卡片菜单访问。
4. **删除确认**：点击“删除所选”冻结 `{ suiteId, itemIds }`，弹窗明确显示套组名称和请求数量。取消、遮罩和 Escape 关闭弹窗并保留选择；Tab 保持在弹窗内。确认后只在成功 outcome 返回时提示成功，提交中禁用重复操作。
5. **反馈与并发**：操作层按冻结的套组 ID 查找图库，在最新快照上重算全库引用后删除可删成员。去重请求 ID，对已不存在项做幂等处理；结果明确区分删除、锁定跳过和已不存在，不能把失败或 `unchanged` 直接报成“全部已删除”。成功后退出选择态；失败保留请求供重试。套组切换应清空旧窗口选择，旧请求回执不得清空新套组的新选择；目标套组已删除时返回冲突。
6. **兼容边界**：单张删除继续复用现有入口和锁定重检；“未被动作组使用”筛选应改名为“未被引用”，并与外观引用锁定逻辑一致，避免筛选结果暗示可删除但实际不可删除。

## 实施顺序

1. 在 `surface-state` 与渲染模型增加选择态、已选 ID、含套组 ID 的待确认删除请求；在套组切换、离开图库、退出选择态和外部成员删除时协调临时状态。
2. 在同步偏好服务和异步 operations 服务增加批量删除方法；保持显式目标套组、最新快照引用重检和一次提交。复用既有 `PetPreferencesSubmitOutcome`，在提交重算与成功回执中提供或可靠推导删除 / 跳过 / 已不存在数量。
3. 扩展 `panels.ts`、`gallery-panel.ts` 与图库 CSS，接入选择复选框、跨页全选、确认弹窗、键盘关闭和焦点回收。
4. 增加渲染、surface state、交互挂载、偏好服务和 operations 测试，覆盖空选择、重复 / 已不存在 ID、外观和动作引用、其他套组引用、翻页 / 筛选全选、提交期间新增引用或切换套组、取消、重复确认、冲突及存储失败。
5. 运行 `npm test`、`npm run build`、`npm run docs:check`，并按 UI workflow 在 `1100x760`、`820x620`、`560x420` 检查图库布局、弹窗、溢出、焦点和锁定提示。

## 实现与验证证据（2026-10-12）

- 状态层新增 `src/gallery/pet-gallery-batch-deletion.ts`，同步 service 与 repository operations 均按显式 `suiteId` 一次提交；CAS 重试重新收集全库引用，并清理兼容图库投影中的已删成员，不触发物理 asset 删除或 GC。
- 控制台新增 surface selection state、跨页全选和冻结 `{ suiteId, itemIds }` 的确认弹窗；成功、无可删除项、冲突和存储失败均反馈，失败保留当前选择。系统素材与引用素材在渲染层和操作层双重保护；“未被动作组使用”改为“未被引用”。
- `npx tsc --noEmit`：通过。
- `npx vite build`：通过（2585 modules transformed）。`npm run build` 在 `build:pi` 的远程依赖 fetch 阶段失败，Node 报 `self-signed certificate`；不是 TypeScript / Vite 编译错误。
- `npm test`：`4240 passed、8 skipped、1 failed`。唯一失败为 `ops/pi/build-runtime.test.mjs` 的既有依赖审计：`@earendil-works/chord@0.85.1` 未被锁定 / 审核；图库相关 `src/console/gallery-panel.test.ts` 为 23 tests 全部通过，批量 operations / service / surface-state 测试也通过。
- `npm run docs:check`：通过；`git diff --check`：通过。
- 浏览器 QA 使用 `http://127.0.0.1:1422/?view=console-smoke&section=gallery`。在 `1100x760`、`820x620`、`560x420` 下检查了 DOM 布局：页面宽度无横向溢出，选择工具栏在窄视口保持可见并换行；截图接口在当前 ego-browser 会话中因 `Page.captureScreenshot` 超时，未产生可持久化 PNG。烟雾 fixture 只有系统图库成员，因此全选按钮按预期禁用；确认弹窗的用户素材路径由渲染测试覆盖。
