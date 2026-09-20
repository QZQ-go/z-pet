ID: ZP-2026-0058
Kind: bug
Title: 修复工作姿态静止和聊天刷新重复入场
Created: 2026-09-20
Updated: 2026-09-20
Scope: chat-presence, pet-runtime
Related: ZP-2026-0050

# 工作姿态的动画连续性

## 当前交接摘要

用户授权按调查结论修复，代码和验收已完成。working 入场完成后交回基础持续动效，聊天刷新保留舞台及祖先连续挂载，保留节点的监听器不会累积。调查基线、截图会话核对及修复前浏览器复现见[报告](../../material/reports/chat-working-motion-investigation-2026-09-20.md)。

## 验收

- [x] working 入场完成后保持语义态、素材和租约，基础轻微动效持续；自定义 loop 不被覆盖。
- [x] 工作入场期间和完成后的密集文字、短工具与心跳不重播入场；下一轮仍可正常启动一次。
- [x] classic / rail-stage 的舞台及祖先保持挂载；多次刷新后触摸/菜单事件不重复绑定。
- [x] 失败/取消及时退出，审批暂停恢复沿用原语义；现有隐藏恢复和低功耗 driver 回归通过。
- [x] WebView 浏览器三档桌面尺寸及相关交互验证，补充自动化回归。
- [x] 全量测试、构建、文档和子模块检查通过，回填长期架构事实。

## 实施边界

只调整动作完成接管和聊天 DOM 更新；复用现有基础呼吸与轻摆，不生成新素材、不把大幅入场改为无限循环。聊天状态与工具执行仍遵守整轮 presence；浏览器必须实际检查 animationstart 与时间连续性，不能以 projection 不变替代视觉验收。

## 实现与自动化

- `src/runtime/pet-runtime.ts` 放行 working 的 once 完成处理，使用原有 motion lifecycle token 防止旧回调影响新动作。新增回归验证真实 CSS 变量继续变化、素材池不重抽、续租不重播、自定义 loop 和被新轮次替换；旧实现下先确认相关四项断言失败。
- `src/chat/pet-chat-layout-dom.ts` 只替换舞台祖先分支周围的节点，兼容 classic / rail-stage；`pet-chat-app.ts` 对保留节点上的事件绑定使用 AbortController，避免点击累积。
- 聊天集成测试通过 MutationObserver 检查舞台及祖先从未被移除，覆盖两种布局；五次刷新后一次触摸仅派发一次反馈。
- `npm test -- --maxWorkers=2`：236 个文件通过、1 个跳过；2521 项通过、10 项按现有平台/测试条件跳过，109.22 秒。审批暂停恢复、取消/失败和低功耗/隐藏恢复沿用相关自动化覆盖。
- `npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。未改动 Rust 或素材子模块。

## 2026-09-20 浏览器验收

Windows Chromium 129.0.6668.29、DPR 约 1，入口 `http://127.0.0.1:1420/working-presence-investigation`。用生产聊天组件、样式、默认套组和完整 embedded runtime，从真实输入框提交并注入本地事件；没有请求模型或运行真实工具。DComp 不在本次验收范围。

| 布局 / 窗口 | 页面 client / scroll 宽度 | 消息区 client / scroll 宽度 | 工作入场次数 | 舞台祖先移除次数 |
| --- | --- | --- | --- | --- |
| rail-stage 1100×760 | 1100 / 1100 | 750 / 750 | 1 | 0 |
| rail-stage 820×620 | 820 / 820 | 494 / 494 | 1 | 0 |
| rail-stage 560×420 | 560 / 560 | 537 / 537 | 1 | 0 |
| classic 1100×760 | 1100 / 1100 | 486 / 486 | 1 | 0 |

入场期间每 80 ms 注入一段文字，共六段；入场后约每 200 ms 注入文字并穿插五个短工具。四组均只有一次实际 `overshoot-once` animationstart；入场后 applied action 清除，基础 motion active，间隔 500 ms 的 transform 不同。1100×760 另外跨越 15 秒续租心跳，保持 working 且没有重播。

逐张检查三档截图：无横向溢出、缺图或新增操作遮挡；窄窗按现有设计展开覆盖侧栏，折叠后 composer 与停止按钮可达。补充真实菜单 Escape、Tab 方向键、下一轮、取消和失败检查。普通截图、脚本和结构化采样保留在被忽略的 `local/qa/working-presence-*`，可随本机 QA 清理，不提交图片；持久证据为本文的方法、计数与结论。

## 长期结论与收尾

实现事实已回填 [Pet Runtime](../../architecture/runtime/pet-runtime.done.md) 和 [聊天运行时事件](../../architecture/ai/ai-chat-runtime-events.done.md)。一次入场完成可以改变动画投影，持续 presence 不等于冻结入场动作；DOM 引用相同也不等于浏览器动画连续。

只读复核另发现既有首次异步挂载时 `waitForMount()` 可能因重复 sync 提前返回的问题，修复前后均存在，与已挂载舞台的本次两项缺陷不同；未纳入本次修改。

## 回滚

回退本任务 runtime once 完成条件、聊天布局挂载更新和对应测试即可；无数据迁移、权限或持久配置变更。
