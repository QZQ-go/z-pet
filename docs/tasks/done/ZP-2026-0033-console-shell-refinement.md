ID: ZP-2026-0033
Kind: maintenance
Title: 控制台公共外壳首轮优化
Created: 2026-09-16
Updated: 2026-09-27
Scope: console sidebar, workspace header, compact navigation
Related: docs/tasks/done/ZP-2026-0032-ui-reference-refresh.md

# 控制台公共外壳首轮优化

## 目标与 UI Brief

维护者要求直接实现一版旧 UI 优化以查看效果。当前对象是控制台内的设置页与当前桌宠套组；首轮从每页共用的侧栏和页头入手。参考 AI 设置的轻边界和紧凑操作、快捷键的轻分组，以及蓝图的浅青绿选中态。

布局为当前套组与分组导航 → 页面标题 / 操作 → 业务正文。正文由 `.pet-console-main` 滚动；窄窗口使用横向导航；蓝图保留沉浸式画布。主操作使用现有事件入口，不引入业务配置或数据迁移。

## 实现

- 用轻量 z-pet 标识和当前套组预览替换 Control Panel 大标题及导航说明；套组名称使用实际 active suite，入口直达套组管理。
- 六个导航项目增加统一线性图标、浅青绿选中态和清晰键盘焦点。
- 公共页头只保留标题和操作；去掉重复英文标签与说明，统一内容起点和操作尺寸。
- 属性页的复制人设 / 编辑移到公共页头，继续复用原交互；删除其页头字号和间距覆盖。
- 窄窗口只显示品牌与可滚动导航，不再重复当前页标题；保留 macOS 标题栏避让。
- 更新现有行为验证，增加当前套组入口与切换后身份刷新测试。移除受影响区域的旧 CSS 审美数值断言。

## 验收

2026-09-16，当前分支本地实现：

- `npm test`：212 个文件、2,128 项测试通过。
- `npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。
- 最后调整 macOS 窄窗口品牌避让后，再次完成构建与共享样式相关测试。
- 六页三档的 document 与主滚动域横向溢出均为 0；可见图片加载失败均为 0。

| viewport / DPR | 普通页面正文顶部 | 蓝图正文顶部 | 页面 / 主滚动域横向溢出 |
| --- | --- | --- | --- |
| 1100×760 / 1 | y=100 | y=44 | 0 / 0 |
| 820×620 / 1 | y=100 | y=44 | 0 / 0 |
| 560×420 / 1 | y=132 | y=44 | 0 / 0 |

普通页面指 traits、suite、ai、advanced、gallery。菜单顶部旧 padding 已移除，各页标题与操作同排，正文起点一致。
- 入口：`http://localhost:1420/?view=console&section=traits|suite|ai|advanced|gallery|blueprint`。
- 标准 viewport：1100×760、820×620、560×420；DPR 1。截图仅保留在本机 `/tmp`，不入库。
- 交互实测：属性编辑 / 完成可用；当前套组入口打开套组管理；套组菜单在窗口内展开且可点侧栏关闭；Tab 焦点有可见轮廓，Enter 可通过紧凑导航进入高级页。
- macOS CSS 模拟（非原生窗口验收）：560×420 下左侧保留 84px 标题栏空间，隐藏品牌后六个导航均可见；高级项焦点范围 x=461.05–509.05，未越界。
- 本地证据：`/tmp/zpet-shell-qa.json`、`/tmp/zpet-shell-interaction-qa.json` 与 `zpet-shell-*.png`。首轮三档截图已检查；后续 Ego `Page.captureScreenshot` surface 模式超时，使用 DOM 度量与非 surface 截图复核，未发现产品运行故障。

## 收尾确认

2026-09-27，维护者确认本轮控制台公共外壳和页头操作样式作为当前 UI 基调。页头文字操作统一采用浅色实心胶囊：32px 高、999px 圆角、`5px 12px` 内边距；悬停和展开使用青绿色弱强调。该确认只覆盖控制台页头操作区，正文主流程按钮和图库内部上传 / 筛选 / 分页信息结构继续按各自规则处理。

本轮最终验证：`npm test`（277 个文件、3130 个测试通过，1 skipped）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 与 `git diff --check` 均通过；1100×760、820×620、560×420 三档浏览器验收中，页头按钮尺寸与状态统一，页面和主滚动域横向溢出均为 0。

长期结构已同步 [控制台设计](../../design/control-console-ui-design.md)。
