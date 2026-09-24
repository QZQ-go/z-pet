ID: ZP-2026-0072
Kind: feature
Priority: P1
Title: 头像裁切编辑器全图与裁切框交互优化
Owner: qzq
Created: 2026-09-23
Updated: 2026-09-24
Scope: console-traits, ui, avatar
Source: ZP-2026-0071 验收复核
Related: ../verifying/ZP-2026-0071-suite-avatar-crop-and-portability.md

# 头像裁切编辑器全图与裁切框交互优化

## 调研结论

ZP-2026-0071 当前的裁切窗口可以保存 1:1 成品，但交互模型不直观：画布只绘制最终方形裁切结果，用户看不到原图的完整范围，也看不到可移动的裁切边界。当前缩放值为 1 时，方形图片实际上没有可移动空间；用户必须先猜到要拖动画布或调大缩放，才能改变取景。真实页面截图（`http://localhost:1420/?view=console&section=traits`，2026-09-23，1280×720，DPR 1）确认弹窗内没有裁切框、全图缩略关系或操作提示。

## 推荐方案

将当前单画布改为标准的全图裁切工作区：

1. 左侧（窄窗口时上方）显示按比例完整适配的原图；在原图上叠加半透明遮罩和固定 1:1 裁切框，裁切框可拖动，边界始终限制在原图内。
2. 右侧（窄窗口时下方）显示实时头像预览，明确标注“头像预览”；预览只反映当前裁切框，不承担再次编辑。
3. 缩放滑块调整裁切框在原图中的占比，初始值为“适配全图 + 居中方框”。保留重置、取消、保存和 Escape 行为，让控件本身表达操作方式。
4. 使用现有 `PetSuiteAvatar.source.crop` 的归一化 `x/y/width/height` 持久化格式，不改变资产安装、分享包、备份或 GC 链路。输出仍为 256×256 PNG。

这个模型直接表达用户要做的事：先看全图，再移动方框决定头像取景。Canvas 仍可用于显示和导出；`drawImage` 已支持用源矩形绘制指定裁切区域，现有成品生成逻辑可以继续复用。[MDN CanvasRenderingContext2D.drawImage](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/drawImage)

## 备选方案与取舍

| 方案 | 优点 | 问题 | 结论 |
| --- | --- | --- | --- |
| 仅放大当前单画布 | 改动最小 | 仍然看不到全图和裁切边界，无法解释“拖动什么” | 不推荐 |
| 全图 + 方框 + 实时预览 | 语义清楚，适合竖图、横图和透明图；数据结构不变 | 需要重写绘制和拖动坐标映射 | 推荐 |
| 引入第三方 cropper 组件 | 可快速得到边界、拖动和缩放能力 | 增加依赖、样式适配和包体维护成本；当前需求不需要自由旋转或多比例 | 暂不采用 |

## 需要一并修正的交互细节

- 裁切弹窗应复用 `pet-ui-secondary-window-modal` / `pet-ui-secondary-window`，由共享 primitive 承担窄窗口铺满、body 滚动、footer 可见和统一焦点行为；当前自定义 `.pet-console-avatar-crop-modal` 把整个 dialog 设为滚动容器，窄窗口下 footer 可能随内容滚出视口。
- 画布应继续支持方向键移动，但需要给裁切区域可读的 `aria-label`，并在图片解码完成后让裁切区域成为可操作焦点；Escape 取消后恢复打开编辑按钮焦点。
- 解码失败不能静默关闭窗口；应在弹窗内保留错误状态，原头像保持不变。
- 当原图极端细长时，完整原图可以留白适配，裁切框仍保持正方形；不能为了填满方形视口而再次隐藏原图范围。

## 实现边界

- 不改 `PetSuiteAvatar`、manifest、迁移和 asset store schema。
- 不增加人脸识别、自动构图、旋转或批量裁切。
- 不把套组列表封面、桌宠全身预览或聊天身份图改成头像裁切结果。

## 建议验收

- 竖图、横图、透明图打开时能看到完整原图，方框清晰可见且初始居中。
- 拖动方框、滑块缩放和方向键都能改变同一裁切结果；方框不能越过原图边界。
- 实时预览与保存后的 256×256 成品一致；取消、Escape、解码失败均不改旧头像。
- 在控制台正式档 `1100×760`、`960×600` 和缩小档 `820×620`、`560×420` 检查无横向溢出、footer 可操作、焦点可恢复；原生 WebView 至少复核一次文件落盘路径。

## 实现记录

- 已将旧的单画布缩放窗口替换为全图编辑器：完整原图适配显示，叠加可拖动的 1:1 裁切框、四角缩放手柄和九宫格辅助线；右侧提供实时 256×256 头像预览、范围滑块和重置操作。窗口不再渲染说明性提示或图片更换入口。
- 裁切框支持鼠标 / 触控拖动、四角调整、方向键微调和 Shift 加速；范围始终限制在源图内，透明图保留棋盘格观察背景。
- 继续使用现有归一化 `x/y/width/height` crop schema；新增几何模块覆盖初始居中、旧 crop 恢复、移动边界、四角缩放和范围上限测试。
- 解码失败、保存失败和缺少来源均保留在窗口内显示；取消、Escape、组件卸载和套组并发变化不会提交旧头像，并恢复打开编辑按钮焦点。
- 代码入口：`src/console/avatar-crop-dialog.ts`、`src/console/avatar-crop-geometry.ts`、`src/console/traits-panel.ts`、`src/styles/console-traits.css`。

2026-09-23 实现检查：`npx tsc --noEmit`、`npm run build`、`npm test -- --run`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 均通过。原生文件落盘往返沿用 ZP-2026-0071 的人工验收门禁。

2026-09-23 浏览器复核：URL `http://localhost:1420/?view=console&section=traits`，ego-browser，DPR 1。`1100×760`、`820×620`、`560×420` 三档均无横向溢出；`document.documentElement.scrollWidth` 分别等于 viewport 宽度，裁切窗口 footer 均在 viewport 内，属性页和裁切窗口均未发现 file input 或图片来源入口。图片加载完成后裁切窗口没有可见说明性提示文字。浏览器截图接口本轮超时，因此记录采用实际 DOM 几何与可见性指标。

2026-09-23 产品收窄：移除裁切窗口和属性页中的说明性提示、上传、图片更换和“使用当前人设图”入口；编辑头像固定使用当前桌宠默认人设的 `idle` 图片，已有头像仍可恢复原裁切位置后继续编辑。

2026-09-24 复核补充：仅当当前默认 `idle` 的 asset ref 与已保存 source ref 一致时恢复旧 crop，避免套用到另一张默认图；自定义套组仍使用自身的默认 `idle` 来源。

2026-09-24 最终验证：255 个测试文件通过，2759 项测试通过、1 项跳过；构建、文档与子模块检查通过。上述 URL、DPR 1 下三档窗口的 footer 底边依次为 666、546、403 px，均在 viewport 内，dialog / body 的 scrollWidth 均不超过 clientWidth。560×420 时内容区可纵向滚动，保存 / 取消固定可见。方向键可移动裁切框，Escape 关闭后焦点回到“编辑头像”，背景 inert 已清除。当前套组来源回归测试覆盖自定义甘雨 idle 图；截图接口仍超时，未宣称完成截图视觉验收。
