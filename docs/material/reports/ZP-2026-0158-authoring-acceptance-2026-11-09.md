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

人工视觉观察：两张图在浅色背景合成后轮廓清楚，未见残留矩形底或黑白边。续作图保留青绿色陶瓷灯身、星形暖色面孔、黄铜提手、奶油围巾与双脚；完整居中，没有肢体/提手裁切。续作 final 为 2048×2048 WebP，alpha 范围 0–255，阈值 8 下可见区域 `[430,94,1686,1918]`，四边保留空白。选定成品经随包 Skill 重新导出为 1.0.1，canonical 包 SHA-256 为 `bbb6f9780b016f0c0c8ab1034d21cf4ef08e54a72b6148e4416f55316d3aab94`；工程保留两张原图、独立 picture 成品和 1.0.0 / 1.0.1 历史包。

实际图片、脱敏 receipt 和可续作工程保存在忽略目录 `local/verify/zp0158-20261109/grsai/`。本轮结果的 Media trace 为 `e89b9705-6e8b-4e88-b23b-fdc8d921362e`；它只做前两次结果的追溯归档，没有新增网络生成，原始调用及中断由此前两条 trace 串联。临时密钥及签名下载 URL 文件已删除。

另以同一个真实已生成任务执行受支持的 `pet_hatch_status` → `authoring_attach_image(hatchTaskId, slotId)` → 原生 image decoder 链路，最终 WebP 的 SHA-256 保持 `60b27f3f850bc04fd108f517df4ecbad8f3ec4a0879732ac1d2b33e5d2db837e`，2,366,652 字节；源 jobs 文件逐字不变，attempts 仍为 2，新增网络调用为 0。回执在 `local/verify/zp0158-20261109/grsai/native-handoff/receipt.json`。这证明生成图能通过公开工具进入工程审阅，未用私有路径代替产品交接。

新增回归专门验证：`rerun-qa` / `repackage` 的持久阶段范围不会执行 generate，未生成素材 attempts 保持 0；中断留下的 `.pending` 不阻塞恢复，并发写不能覆盖已有图片。

## 原生与发行验证

本轮实机回执和最终门禁结果随任务收尾填入此节。macOS 使用隔离 WebView；Windows 使用隔离 identifier 的 NSIS 安装与清洁 PATH 组件运行，不触碰用户日常 profile。正式 updater、公证和 DComp 不在范围。
