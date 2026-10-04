---
ID: ZP-2026-0104
Kind: maintenance
Priority: P1
Title: 动作模板视觉同类项收敛
Owner: qzq
Created: 2026-10-04
Updated: 2026-10-04
Scope: action-template-catalog, runtime-defaults, action-template-viewer, docs
Source: user-request-2026-10-04
Parent: ZP-2026-0103
Children: -
External-Issue: -
Severity: -
Depends-On: ZP-2026-0103
Related: docs/material/reports/action-template-runtime-consistency-investigation-2026-10-04.md

# 动作模板视觉同类项收敛

## 目标

从真实渲染的运动层、关键帧幅度、播放生命周期和可见语义出发，继续收敛只占用额外名称但用户难以区分的动作模板。目标是让动作模板页的 runtime 可见模板进入十几个以内，同时保留会改变观感或生命周期的动作类别。

## 视觉调查结论

本轮分析前 runtime 的 16 个模板实际只组合了 8 种 preset。CSS 关键帧显示以下几组可以按视觉骨架合并：

| 视觉家族 | 当前模板 | 实际差异 | 处理 |
| --- | --- | --- | --- |
| 回弹 + 缩放 | `stretch-pop`（overshoot）与 `expression-pop`（alert） | 一次性关键帧同为下坠 → 上弹 → 回位；最大位移约差 2px、最大缩放约差 5%，小尺寸桌宠上难以区分 | 保留 `expression-pop`，共享给 `rest-tiptoe`，删除 `stretch-pop` |
| 回弹 + 歪头 | `paw-tap`（overshoot）与 `expression-angry-pop`（alert） | 与上一组相同的 frame 层差异，只叠加同一个 900ms 细小歪头 | 保留 `expression-angry-pop`，改用中性标签并共享给 `working` / `rest-phone`，删除 `paw-tap` |
| 探头显隐 | `peek-out`（peek + tilt）与 `edge-peek`（peek + alert） | 两者都由同一个显隐 mask 主导；第二层只是在歪头和弹起之间切换，没有独立的边缘运动 | 保留 `peek-out`，共享给 `rest-looking`，删除 `edge-peek` |
| 轻柔循环 | `soft-breath` 与 `follow-look` | 同为 bob + tilt loop；顺序不同不会改变 CSS selector 或实际动画层，基础槽位和名称是主要差异 | 保留 `soft-breath`，删除 `follow-look` |

`scale-pulse + micro-tilt` 的 loop / once、`freeze-then-release`、`soft-opacity-breath` 和 `peek-hide-reveal` 仍保留，因为播放生命周期或实际运动层不同。`notice-pop` 的 alert + bob、`double-take` 的 alert + freeze 也保留，它们的第二运动层会改变观感。

## 本轮范围

- runtime 注册模板从 16 个收敛为 12 个。
- 删除 `stretch-pop`、`paw-tap`、`edge-peek`、`follow-look` 的定义及 runtime 注册项。
- 用 `expression-pop` 覆盖 `rest-tiptoe`，用 `expression-angry-pop` 覆盖 `working` / `rest-phone`，用 `peek-out` 覆盖 `rest-looking`。
- 保留缺失旧 ID 的显式诊断语义，不静默迁移用户保存的无效引用。
- 更新编辑器候选、默认动作、测试与长期动作语义文档。

## 验收

- runtime 模板数量为 12 个，动作模板页默认展览列表与之同步。
- `working`、`rest-phone`、`rest-tiptoe`、`rest-looking` 都能解析到代表模板，effect presets 与 playback 不发生意外变化。
- 动作模板页在 1100×760、820×620、560×420 三档无横向溢出，模板列表和详情可操作。
- `npm test`、`npm run build`、`npm run docs:check` 和 `git diff --check` 通过。

## 验收证据

- catalog 从 20 个动作定义收敛为 16 个，runtime 注册项从 16 个收敛为 12 个；`expression-pop` 覆盖 `rest-tiptoe`，`expression-angry-pop` 覆盖 `working` / `rest-phone` / `feedback-shy`，`peek-out` 覆盖 `rest-looking`。
- 对照 [`motion-keyframes.css`](../../../src/styles/motion-keyframes.css) 与 [`pet-stage.css`](../../../src/styles/pet-stage.css) 的关键帧确认：`overshoot-bounce` 与 `alert-pop` 的 once 回弹只差约 2px 位移和约 5% 缩放；两个探头模板共用同一显隐 mask；`soft-breath` 与 `follow-look` 都是 bob + tilt loop。保留项仍由播放生命周期或第二运动层区分。
- 全量 `npm test -- --maxWorkers=4`：305 个测试文件通过，3689 个测试通过，1 个跳过。
- `npm run build`：`tsc` 与 Vite 生产构建通过；`npm run docs:index && npm run docs:check` 与 `git diff --check` 通过。
- Ego 浏览器中的动作模板页已显示 12 个候选，旧的“跳一跳 / 轻巧回弹 / 边缘探头 / 跟随视线”不再出现在列表；动作详情仍能显示单次 / 循环播放语义和动作组上下文。
