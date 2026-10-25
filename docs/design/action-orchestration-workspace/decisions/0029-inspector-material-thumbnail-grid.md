# 0029：inspector 动作素材使用三列图像网格

> 状态：accepted
> 日期：2026-10-25
> 影响范围：正式控制台与 standalone 蓝图的 inspector 动作素材摘要
> 关系：落实 [0028](./0028-inspector-action-first-hierarchy.md) 留下的素材区压缩方向；不改变其章节顺序、触发、试演或素材管理语义

## 背景

维护者审阅「害羞反馈组」的 3 / 3 素材区时指出，纵向列表浪费横向空间，可参照图片库一行展示三张卡片，因为这里的主要信息是图像。原实现每行只有 42px 缩略图，却在左右两端重复「素材 N」与「已启用」，三条素材占掉较多首屏高度，正常状态扫读反而不集中。

## 决定

1. 素材摘要改为 `repeat(3, minmax(0, 1fr))` 三列等宽网格，使用接近图片库的方形媒体区、轻边界与完整 `contain` 图片。超过三张自然换行，全部素材继续渲染；不截断为 `+N`，不引入横向滚动。
2. 正常素材卡只显示图像，不再逐张重复可见的素材名与「已启用」。标题保留 `启用数 / 总数`，素材名保留在悬停提示、按钮无障碍名称与大图预览标题中。
3. 封面使用右下角小徽标；禁用素材只淡化图片，并在左上角显示「已禁用」，不淡化角标或键盘焦点。封面与禁用可以同时存在。无图素材显示「无图」占位且不可发起预览；零素材空态横跨整个网格。
4. 点击图片仍只打开既有大图预览，不设封面、不切换启用。加入、移除、启停、设封面与恢复默认继续由「管理素材」二级窗口承接。
5. 只借图片库的媒体优先结构，不搬入其批量选择、锁定、更多菜单或最小列宽，也不把摘要改成另一套素材选择器。

## 影响与边界

- `src/playground/pet-playground-action-orchestration-workflow-demo.ts` 的素材项改为纯图卡，继续复用现有 `renderMaterialThumb`、预览弹层与管理入口。
- `src/styles/playground-action-orchestration-workflow.css` 只调整蓝图素材网格、媒体尺寸和状态角标；不新增共享 primitive，不影响图片库、动作编辑或画布节点。
- 素材数据、启停与封面事实、保存链路、试演资格、蓝图上下文恢复均不变。

## 验收记录

- 2026-10-25，真实入口 `http://127.0.0.1:1420/?view=console&section=blueprint`，Kimi Code 内置浏览器，DPR 2，选中「害羞反馈组」。窗口设置 `1100x760` 时实际 CSS viewport 为 `1034x714`；另验证 `820x620`、`560x420`。三档截图均未见页面级横向溢出、卡片重叠或图片裁切，三张素材保持一排，行为参数明显前移；`560x420` 下单素材靠左且不被拉伸，焦点轮廓仍可见。
- 在 `1100x760` 档实际点击素材打开大图，标题保留素材名称，Escape 关闭正常。封面加禁用、无图与第四张素材由 jsdom 回归验证，使用隔离测试数据而非本机套组状态。
- `npx vitest run src/playground/pet-playground-action-orchestration-workflow-demo.test.ts` 84 项通过；`npm test` 370 个文件、4963 项通过、1 项跳过；`npm run build` 与 `npm run docs:check` 通过。截图仅保留在本机会话，不提交 Git。

## 关联文档

- [0028：inspector 以动作内容优先](./0028-inspector-action-first-hierarchy.md)
- [交互模型](../interaction-model.md)
- [控制台 UI 设计](../../control-console-ui-design.md)
- [开发路线](../../../tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md)
