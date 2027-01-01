ID: ZP-2026-0241
Kind: feature
Priority: P2
Title: 内置小 Z 可选静息动效并默认上下呼吸
Owner: qzq
Created: 2027-01-01
Updated: 2027-01-01
Scope: bundled-default-pet-and-suite-ownership
Source: 维护者于 2027-01-01 在会话中确认的三点对齐与默认值决定
Related: docs/KB/decisions/0020-app-owned-default-xiaoz.md，docs/architecture/state/builtin-default-pet.done.md
Depends-On: docs/tasks/done/ZP-2026-0184-suite-idle-motion-authoring-and-rollout.md

# 内置小 Z 可选静息动效并默认上下呼吸

## 目标

ADR 0020 把官方小 Z 收敛为只读内置套组后，套组卡片「⋯ → 静息动效」被 `canEdit` 门控一并隐藏，官方那只反而不能在「呼吸轻摆」和「上下呼吸」之间切换，而从官网导入的副本可以。静息动效是展示偏好而非官方内容，本任务让官方卡片也提供同样的两档选择，并把官方缺省改为上下呼吸。

## 已确认的产品约定

- 选择只保存在本机：不随 `.zpet` 导出，不进入应用备份，与 `petInteractions` 同一边界。
- 官方卡片菜单直接放同样的两选项，不增加「跟随官方默认」第三项。
- 没有选择过的用户始终跟随官方缺省；官方缺省由维护者定为上下呼吸（`vertical`）。
- 用户套组行为不变：仍写 `PetSuite.idleMotionStyle`，随包导入导出与备份恢复。

## 当前事实与入口

- 官方记录缺省：`src/suite/pet-system-suite-template.ts#createBuiltinPetSuite` 写入 `idleMotionStyle: "vertical"`，随应用版本刷新并进入导出的开放包。
- 本机选择：`PetPreferences.builtinIdleMotionOverride`（只接受显式 `sway` / `vertical`），`src/state/pet-builtin-idle-motion.ts#resolveSuiteIdleMotionStyle` 按「本机覆盖 → 套组字段 → 呼吸轻摆」解析，且只对内置身份读取覆盖。
- 策略：`projectPetSuitePolicy` 新增 `canChooseIdleMotion`，内置与用户套组都为真；`src/console/panels.ts` 以此渲染「静息动效」分组并用解析后的值勾选。
- 写入：`setSuiteIdleMotionStyle` 遇到内置目标提交不带 `targetSuiteId` 的 `app-field` mutation，只改顶层覆盖，不触发 `suite-protected`，内置记录不变；与当前生效值相同时返回 `unchanged`。
- 消费：桌面运行时快照（`src/pet-app/runtime-preferences.ts`、`src/pet-app/runtime.ts`）、聊天舞台（`pet-chat-companion-stage-lifecycle.ts`、`pet-chat-companion-stage.ts`）、套组卡片预览与蓝图 / 模板页试演（`createActionWorkflowPreviewData` 新增 `idleMotionStyle` 选项）都经同一解析入口。
- 原生侧：`PreferencesStore::commit_from_webview` 的 `protects_builtin` 只比对内置记录，顶层字段不受影响；Rust 不消费静息动效，无需改动。

## 验收标准

1. 官方卡片「⋯」菜单出现「静息动效」分组，缺省勾选「上下呼吸」；用户套组卡片行为不变。
2. 在官方卡片选择任一档后，菜单关闭、焦点回到触发按钮、卡片预览随即应用新动效；重启后保留。
3. 内置记录、revision 以外的套组数据与官方内容不被改写；选择不进入 `.zpet` 导出与备份。
4. 桌面运行时与聊天舞台对内置小 Z 使用本机选择；用户套组不受该覆盖影响。
5. 三档窗口尺寸下套组列表无横向溢出、菜单完整位于视口内。

## 非目标

- 不改开放包格式的缺省值：作者未指定 `idleMotionStyle` 的用户套组仍是呼吸轻摆。
- 不提供「恢复官方默认」入口；选择与当前生效值相同时不写入。

## 收尾记录与验收证据（2027-01-01）

| 验收项 | 结果与证据 |
| --- | --- |
| 菜单与缺省 | `src/console/suite-panel.test.ts`：官方卡片渲染 `["view-space", "export", "idle-motion-style", "idle-motion-style"]`，缺省勾选 `vertical`；点击 `sway` 后 `aria-checked`、预览动效属性与沙盒存储中的 `builtinIdleMotionOverride` 同步翻转，记录字段仍为 `vertical`；键盘导航按四项处理，Escape 后焦点回到触发按钮。 |
| 写入边界 | `src/state/pet-preferences-service-operations.test.ts`：内置目标 `setSuiteIdleMotionStyle` 返回 `committed` 并只改顶层覆盖，重载后保留；与生效值相同返回 `unchanged`；其余内置编辑仍被 `suite-protected` 拒绝。 |
| 解析与清洗 | `src/state/pet-builtin-idle-motion.test.ts`：覆盖只接受显式已知值、内置走覆盖、用户套组不受覆盖影响、策略 `canChooseIdleMotion`、加载清洗往返。`pet-system-suite-template.test.ts`：官方缺省 `vertical` 且进入导出包，覆盖不进包。 |
| 运行时与聊天舞台 | `src/pet-app/preferences-snapshot.test.ts`：快照 `idleMotionStyle` 随覆盖翻转，切到用户套组后读其自身字段。`pet-chat-companion-stage-lifecycle.test.ts`：覆盖为 `sway` 时 transform 含旋转，改回 `vertical` 后旋转为零且不重建舞台。`app.integration.test.ts` 显式固定 `sway` 以保留旋转数值断言。 |

### 视觉核对

2027-01-01 使用 `http://127.0.0.1:1420/?view=console-smoke&scenario=suite-list`（ego 浏览器，DPR 1，CSS 像素）。三档 `document` 横纵溢出均为 0，控制台主区 `scrollWidth - clientWidth` 为 0，已加载图片损坏数为 0，菜单矩形完整位于视口内（820×620 为 359,169→501,328；560×420 为 351,177→493,336）。

| 入口 | 1100×760 | 820×620 | 560×420 |
| --- | --- | --- | --- |
| 官方卡片菜单打开 | 静息动效分组显示，缺省勾选上下呼吸 | 同左，无溢出 | 同左，无溢出 |

选择「呼吸轻摆」后菜单关闭、焦点回到 `default-suite` 触发按钮，预览动效属性变为 `sway`；改回「上下呼吸」后恢复 `vertical`。截图仅保留在本机临时目录。

### 门禁

- `npm test`：494 个文件，7,209 项通过，2 项跳过。
- `npm run build`（含 `tsc`）、`npm run docs:check` 与 `git diff --check`。

## 长期结论回填

[应用内置默认桌宠边界](../../architecture/state/builtin-default-pet.done.md)记录本机选择的归属、写入路径与解析顺序；[官方资源](../../architecture/state/default-suite-template-and-working-copy.done.md)记录缺省上下呼吸；[偏好持久化](../../architecture/state/preferences-state.done.md)、[运行时](../../architecture/runtime/pet-runtime.done.md)、[桌宠套组产品说明](../../product/桌宠套组产品说明.md)与[控制台 UI 设计](../../design/control-console-ui-design.md)同步更新。
