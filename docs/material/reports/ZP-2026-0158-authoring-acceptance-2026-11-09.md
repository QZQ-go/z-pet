# ZP-2026-0158 作者闭环验收（2026-11-09）

本报告记录当前任务的增量验收，历史受管 Python 与 v2 组件报告仍是各自当时版本的证据。当前作者组件为 0.3.0、固定来源 `a61c90105a6289315da131737739bce9c1d432e3`，输出 canonical manifest v3。真实生图明确限制两次提交，未调用第三次生成。

## 浏览器视觉与交互

使用 ego-browser 检查 Vite 生产聊天装配入口，参考当前 AI 连接列表的共享控件与聊天审批表面；没有另造布局。日期为 2026-11-09，DPR 为 1。

入口：`http://127.0.0.1:1420/?view=chat&assistantFixture=skill-approval` 与 `assistantFixture=generation-approval`。这些是 DEV 状态夹具，挂载生产聊天/controller/executor；用于布局与交互，不能代替原生执行证据。

| 窗口 | document scroll/client 宽 | 聊天 log scroll/client 宽 | 观察 |
| --- | --- | --- | --- |
| 1100×760 | 1100 / 1100 | 749 / 749 | Skill 入口、参数、资源、输入和权限边界可读；生图计划可展开完整描述 |
| 820×620 | 820 / 820 | 493 / 493 | 内容在消息区纵向滚动，确认/取消可见，输入框保留 |
| 560×420 | 560 / 560 | 536 / 536 | 侧栏收起，长路径折行；滚动可到卡片主操作，无横向溢出 |

实际查看三档截图，未见导航叠压、空白图片或主操作截断。hover 正常，Tab 从确认进入取消且 `:focus-visible` 为 true，Enter 取消后卡片消失并显示停止状态；取消不调用 native。DOM 回归额外覆盖确认才执行、取消后的旧按钮无效、目标图补作与构包区别、完整描述 HTML 转义及连接凭据引用不显示。

截图保存在本机忽略目录 `local/verify/zp0158-20261109/browser/`，不提交 Git；这是本机证据，不承诺其他机器可长期取得原图。

## 真实图像服务与续作

用户选择个人 Grsai，最多两张验收图。实际 native 路线为 `https://grsai.dakka.com.cn`、`gpt-image-2.5-sunburst`、xhigh、2880×2880、透明 PNG；无参考图的原创灯灵采用完整 prompt，`maxRequests=2`、`maxAttemptsPerOutput=2`。服务密钥只从本机受限文件传入测试原生执行器，没有进入仓库、renderer、公开回执或截图。

同一 app-owned 任务 `hatch-5365019b40ba1d8b` 先生成候选，再只补同一个 idle/main 目标。第一张下载短暂失败；持久化 provider ID 后，恢复只轮询该任务，没有重发 POST。续作启动前保留第一张及其包历史。第二张完成 native 下载、透明归一化、QA、canonical 构包；最终 attempts 为 2，再次补图返回额度拒绝。

| 结果 | provider job ID | 原始 PNG SHA-256 |
| --- | --- | --- |
| 第一候选 | `1-ddb32426-0c80-4aa9-8d4c-960becbec331` | `d01bce56077381fda96ac007c70d6dae952a29d7988325bf92b06cf82d78422c` |
| 单图续作 | `12-33cec9b3-9e7f-475a-9297-6057bbf63892` | `c3bf37fe6bc6cadf9af4211b864ef4219231b35810d9c247801ae54afd862fab` |

人工视觉观察：续作图保留青绿色陶瓷灯身、星形暖色面孔、黄铜提手、奶油围巾与双脚；完整居中，外轮廓可辨，没有肢体/提手裁切。透明边缘与最终桌面表现由下方原生显示验收继续核对。本轮结果的 Media trace 为 `e89b9705-6e8b-4e88-b23b-fdc8d921362e`；它只做前两次结果的追溯归档，没有新增网络生成，原始调用及中断由此前两条 trace 串联。

## 原生与发行验证

本轮实机回执和最终门禁结果随任务收尾填入此节。macOS 使用隔离 WebView；Windows 使用隔离 identifier 的 NSIS 安装与清洁 PATH 组件运行，不触碰用户日常 profile。正式 updater、公证和 DComp 不在范围。
