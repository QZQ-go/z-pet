ID: ZP-2026-0031
Kind: feature
Title: 小Z的桌面异闻簿单章原型
Created: 2026-09-15
Updated: 2026-09-15
Scope: companion-story
Source: docs/material/topics/ai-character-companion/2026-09-13-popular-case-mechanics-teardown.md

# 小Z的桌面异闻簿单章原型

## 目标与范围

将热门案例报告中的首篇《零点后的第七条提醒》推进为可玩的短篇原型。复用当前小Z人格、聊天内桌宠舞台与受控动作；故事实例、正文和摘要只留本机，不进入日常聊天或 `.zpet` 导出。

首章包含冷开场、两个调查节点、情绪转折和两个结局；自由输入与建议行动并存。应用拥有线索、进度和结局，模型负责表达；关键进度不从任意模型输出推断。

## 验收

- [x] 显式进入、选择称呼、可退出回到聊天。
- [x] 首章完整，两个结局可达；自由输入不会暗中改变关键状态。
- [x] 本机存档支持继续、重开；重开保留旧结果。
- [x] 本章摘要可查看、编辑、删除；异闻档案仅含公开故事事实。
- [x] 剧情请求不开放文件 / 系统工具，不消费日常聊天或工作资料。
- [x] 取消、失败、迟到回复、切换套组、刷新与存储异常有明确行为。
- [x] 受控动作反馈与三档 WebView 视觉验收完成。
- [x] 测试、构建、文档与子模块检查通过，稳定结论回填。

## UI shape brief

Surface lane: companion conversation workspace。
Current object: 小Z与《零点后的第七条提醒》的当前存档。
Primary user task: 和小Z调查异常、作出决定、回看本章记忆。
Main layout: 复用聊天内桌宠舞台，剧情工作区承载正文与输入。
Information hierarchy: 章节与当前目标 → 对话 → 建议行动；记忆按需展开。
State expression: 当前调查、已暂停、已完成或可恢复错误。
Action area: 集中于剧情工具栏与底部输入区。
Density budget: 13–14px 正文 / 控件，标题不超过 20px，8–12px 间距。
Card / surface budget: 不新增卡片墙；只为存档结果与必要对话框设置边界。
Scroll owner: 正文区域滚动；短窗口保留退出和输入操作。
Narrow fallback: 三档 1100×760、820×620、560×420，无页面横向溢出。
Anti-pattern to avoid: 提示词工程、文件权限、复杂世界书和剧情状态调试进入陪伴主层。

## 非目标

不扩展多角色、世界书、主动消息、社区、付费或通用剧情编辑器。不把技术完成等同于真实用户转化、留存或内容质量验证。

## 验收证据与收尾（2026-09-15）

- `npm test`：215 个文件、2159 项测试通过；其中 `src/story/` 22 项覆盖模型与业务事实隔离、两种结局、公开档案隐私、存档重放、跨套组隔离、损坏 / 并发写入、摘要删除、失败重试、取消及迟到结果、普通聊天草稿恢复。
- `npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。
- 浏览器入口：`http://localhost:1420/?view=chat` → “小Z的异闻簿”；Ego Browser，DPR 1。两种结局均通过真实点击完成；刷新后两份存档均可回看；摘要删除、存档删除确认、Tab 焦点循环、Escape 取消与返回聊天通过。测试建立的两份存档已通过 UI 删除。
- 标准与紧凑窗口中，小Z通过既有翻牌 / 表情链路反馈，未出现缺图或空白舞台。极小窗口沿用聊天 rail 折叠保护，正文和底部输入仍可操作。

| Viewport | Workspace rect（x, y, w, h） | 最大字号 | card-like 节点 / shadow | 页面横向溢出 | Composer 底边 |
| --- | --- | --- | --- | --- | --- |
| 1100×760 | 287, 0, 813, 760 | 18px | 23 / 0 | 无 | 740px |
| 820×620 | 263, 0, 557, 620 | 18px | 23 / 0 | 无 | 600px |
| 560×420 | 0, 0, 560, 420 | 16px | 23 / 0 | 无 | 412px |

card-like 口径为剧情区有底色且圆角 ≥6px 的节点，包含 15 条正文 / 选择消息和共享控件，不代表 23 个顶层卡片。截图保留在本机 `/tmp/zpet-story-*.png`，不提交。

浏览器不能访问桌面版 native 凭据，因此真实模型的自由对话使用注入流完成确定性验证；没有声称完成 native 实时模型调用、模型叙事质量、真实 5–10 分钟体验时长或用户价值验收。未运行 DComp，符合默认 WebView 范围。

稳定结论回填[小Z剧情体验](../../product/小Z剧情体验.md)、[剧情架构边界](../../architecture/ai/companion-story-prototype.done.md)与[聊天 UI](../../design/chat-window-ui-design.md)；研究报告保留原调查时点并附晋升链接。后续用户试用、通用场景系统和世界书属于独立工作，不把本任务重新打开。
