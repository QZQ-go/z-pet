# 0026：预览卡实心白底改半透磨砂

> 状态：accepted
> 日期：2026-10-22
> 影响范围：正式控制台与 standalone 蓝图的实时预览卡片材质
> 关系：partial supersedes [0009](./0009-canvas-first-workspace.md) 与 [0014](./0014-preview-dock-top-left.md) 中预览卡"实心白底"的底色部分；其余卡片 chrome（边框、圆角、投影、标题栏）与 0014 的停靠 / 折叠 / 避让规则继续有效。满足 [0025](./0025-transparent-floating-preview.md) 的重试门槛：不移除任何容器边界元素

## 背景

0025 的透明悬浮方案因丢失容器身份被否决并撤回后，预览卡恢复为实心白底卡片。维护者仍认为白底卡片在画布上显眼碍眼，但认可"保留可识别容器身份"是前提。本次方向是在卡片 chrome 全部保留的情况下，只把实心白底换成半透磨砂：画布网格与经过内容以模糊色块透过卡片，卡片在视觉上归属画布，同时第一眼仍能识别这是一块有边界的实时预览区域。

## 决定

1. 预览卡容器底色改为 `color-mix(in srgb, var(--pet-ui-surface) 45%, transparent)`，叠加 `backdrop-filter: blur(10px) saturate(1.1)`（含 `-webkit-` 前缀）。深色主题经 `--pet-ui-surface` token 自动适配，不单独写深色参数。
2. 容器身份元素全部保留：1px 细边框（`--pet-ui-border-strong`）、10px 圆角、既有投影、38px 标题栏与「实时预览」标题、舞台与标题栏之间的上边框分隔线、舞台左上角状态 HUD。
3. 布局与行为不变：停靠位置（左上角 12px）、视口固定、不随画布变换、折叠行为、窄窗口默认折叠、遮挡避让与指针行为（`pointer-events: auto`、`overflow: hidden`）继续按 [0014](./0014-preview-dock-top-left.md) 执行。
4. inspector 卡保持实心白底卡片 chrome，不受本决策影响；本决策只作用于 `.pet-action-workflow__live-preview`。
5. 0025 的否决继续有效：本决策不移除任何边界元素；未来任何进一步降低预览权重的方案仍须先满足 0025 的重试门槛（保留可识别容器身份、新用户视角实机验收）。

## 影响与边界

- 代码改动只有 `src/styles/playground-action-orchestration-workflow.css` 的 `.pet-action-workflow__live-preview` 规则新增 3 行（半透底色与两行 backdrop-filter），不涉及结构、布局与行为。
- 磨砂观感随背景内容变化：空旷网格下卡片接近浅灰白、略柔于原纯白；节点或线路经过卡片底下时以模糊色块透出，"玻璃"感明确。宠物可读性依赖 45% 底色 + 模糊共同保证。
- 模糊面积上限约 300×250px，与既有状态 HUD chip 的 backdrop-filter 同级；实测画布平移时透出的模糊内容跟随正常，无可见异常。
- 设计索引、交互模型、控制台设计与 UI 参考页面中的"白底预览卡"当前事实表述同步更新为本形态。

## 验收记录

- 2026-10-22，入口 `http://127.0.0.1:1421/?view=console&section=blueprint`（Kimi Code 内置浏览器，DPR 2）。1100×760：展开预览，宠物与 HUD 可读，边框 / 标题栏 / 投影完整；平移画布使状态锚点与连线经过卡片底下，内容以模糊色块透过卡片，平移跟随正常；点击「摸头」线路完成一次试演，重播按钮恢复可用。820×620 与 560×420：卡片无横向溢出，560×420 下折叠 / 展开正常。深色主题（`?view=console-smoke&scenario=blueprint-notices&theme=dark`，1100×760）：半透深色玻璃观感协调，卡片与画布可区分。截图只保留在本机会话，不提交 Git。
- 维护者实机查看后确认该形态（"不犯冲了"），定为当前基线。

## 关联文档

- [0014：预览卡停靠画布左上角](./0014-preview-dock-top-left.md)
- [0025：预览去卡片化，桌宠透明悬浮于画布（rejected）](./0025-transparent-floating-preview.md)
- [交互模型](../interaction-model.md)
- [当前 UI 参考页面](../../ui-reference-surfaces.md)
- [控制台 UI 设计](../../control-console-ui-design.md)
