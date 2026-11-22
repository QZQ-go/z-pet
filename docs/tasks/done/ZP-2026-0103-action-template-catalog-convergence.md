---
ID: ZP-2026-0103
Kind: maintenance
Priority: P1
Title: 动作模板重复效果收敛
Owner: qzq
Created: 2026-10-04
Updated: 2026-10-04
Scope: action-template-catalog, runtime-defaults, action-template-viewer, docs
Source: user-request-2026-10-04
Parent: ZP-2026-0010
Children: -
External-Issue: -
Severity: -
Depends-On: ZP-2026-0101, ZP-2026-0102
Related: docs/material/reports/action-template-runtime-consistency-investigation-2026-10-04.md

# 动作模板重复效果收敛

## 目标

调查动作模板是否存在“运动预设组合和播放类型相同，只靠额外名称区分”的重复项，并收敛一轮确认重复的模板。动作组、素材槽位和触发语义继续独立存在；模板只表达运动方式。

## 当前调查结论

运行时已注册的 18 个模板中，发现两组完全相同的运动组合与播放类型：

- `stumble-bounce` / `paw-tap`：`overshoot-bounce + micro-tilt`、均为 `once`；仅基础槽位、文案和一次性完成预算不同。
- `expression-angry-pop` / `panic-shake`：`alert-pop + micro-tilt`、均为 `once`；仅基础槽位、文案和一次性完成预算不同。

`drowsy-drop`、`smug-tilt` / `expression-singing-pop` 仍保留，因为它们在 `once` / `loop` 播放语义上有明确区别；`soft-breath` / `follow-look` 另有基础槽位和 fallback 语义差异，单独列为体验复核候选。未注册的 `loading-sway`、`slow-blink`、`shy-hide`、`tiny-wave` 不属于当前展览页可执行模板，本轮不把它们和注册项混并。

其中 `soft-breath` / `follow-look` 虽然都使用上下轻晃和细小歪头，但 preset 顺序、基础槽位语义和 idle fallback 角色不同；它们先作为体验复核候选保留，不把“跟随视线”静默改成“轻呼吸”。

## 本轮范围

- 删除 `stumble-bounce` 和 `panic-shake` 两个重复模板定义及 runtime 注册项。
- 保留 `paw-tap` 与 `expression-angry-pop` 作为代表模板，改用可跨槽位复用的中性标签。
- 将工作槽位默认动作改为 `paw-tap`，并让害羞反馈共享 `expression-angry-pop`；动作候选解析允许代表模板跨基础槽位复用。
- 更新动作模板查看器、编辑器模型、runtime / orchestrator 测试与长期动作语义文档。
- 保留缺失旧 ID 的显式诊断语义，不静默迁移用户保存的无效引用。

## 验收

- runtime 注册模板由 18 个降为 16 个；模板查看器默认展览列表同步减少两项。
- 工作、休息手机、生气表情和害羞反馈都能解析到可用代表模板，预览与 runtime 的 effect presets / playback 保持一致。
- `npm test`、`npm run build`、`npm run docs:check` 和 `git diff --check` 通过。
- 动作模板页在 1100×760、820×620、560×420 三档无页面横向溢出，模板列表与详情仍可操作。

## 后续候选

本轮不合并只在播放模式或基础槽位语义上不同的模板。后续若有真实体验证据，可继续评估 `soft-breath`、`drowsy-drop`、`follow-look` 三者是否仍需分别保留，以及是否需要把 preset 顺序提升为明确的动作语义。

## 验收证据

- catalog 定义从 22 个动作定义收敛为 20 个，runtime 注册项从 18 个收敛为 16 个；`paw-tap`（轻巧回弹）覆盖 `rest-phone` / `working`，`expression-angry-pop`（警觉歪头弹出）覆盖 `expression-angry` / `feedback-shy`。
- `npm test -- --maxWorkers=4`：305 个测试文件通过，3693 个测试通过，1 个跳过。
- `npm run build`：`tsc` 与 Vite 生产构建通过。
- `npm run docs:index` 后 `npm run docs:check`：文档索引生成，健康检查通过；`git diff --check` 通过。
- ego-browser TaskSpace 16 的动作模板页在 1100×760、820×620、560×420 均无横向溢出（`scrollWidth === clientWidth`）；1100×760 可打开“警觉歪头弹出”详情并看到单次播放、预置节奏和动作组上下文。

## 追注

- 2026-11-14：上文「未注册的 `loading-sway`、`slow-blink`、`shy-hide`、`tiny-wave` 不属于当前展览页可执行模板」已不是现状。这四个模板现已全部注册为可播放模板，`loading-sway` 的基础姿态同时由 `idle` 改为 `working`，内置模板目录改为“除系统基线 `idle-baseline` 外，能定义就能播放”。这条状态变化不推翻上面 2026-10-04 的范围决定，模板库是否冗余仍按本文口径另行评估；事实见 [2026-11-14 记录](../../records/2026/2026-11/2026-11-14.md)。
