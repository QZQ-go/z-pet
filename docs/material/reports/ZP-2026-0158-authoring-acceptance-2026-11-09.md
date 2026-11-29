# ZP-2026-0158 作者闭环验收（2026-11-09，11-10 续验）

2026-11-10 续验已补齐真实 DeepSeek 图片与工具同轮及签名 release bundle 故障 readiness，Mac 范围通过，详见[最终增量报告](./ZP-2026-0158-mac-final-acceptance-2026-11-10.md)。下文未完成描述保留为本报告此前阶段的记录。

本报告记录当前任务的增量验收，历史受管 Python 与 v2 组件报告仍是各自当时版本的证据。当前作者组件为 0.3.0、固定来源 `a61c90105a6289315da131737739bce9c1d432e3`，输出 canonical manifest v3。真实生图明确限制两次提交，未调用第三次生成。

2026-11-10 Windows 续验已修复下文记录的安装失败，并完成四动作 WebView、隔离 NSIS / 离线构包及真实 DeepSeek 图片工具同轮验收，见 [Windows 续验报告](./ZP-2026-0158-windows-acceptance-2026-11-10.md)。下文 Windows 失败及真实 Provider 未验的描述保留为前轮历史事实，由该续验取代。

## 浏览器视觉与交互

使用 ego-browser 检查 Vite 生产聊天装配入口，参考当前 AI 连接列表的共享控件与聊天审批表面；没有另造布局。首轮日期为 2026-11-09；凭据提示变更后的续验日期为 2026-11-10，DPR 均为 1。

入口：`http://127.0.0.1:1420/?view=chat&assistantFixture=skill-approval` 与 `assistantFixture=generation-approval`。这些是 DEV 状态夹具，挂载生产聊天/controller/executor；用于布局与交互，不能代替原生执行证据。

| 窗口 | document scroll/client 宽 | 聊天 log scroll/client 宽 | 观察 |
| --- | --- | --- | --- |
| 1100×760 | 1100 / 1100 | 749 / 749 | Skill 入口、参数、资源、输入和权限边界可读；生图计划可展开完整描述 |
| 820×620 | 820 / 820 | 493 / 493 | 内容在消息区纵向滚动，确认/取消可见，输入框保留 |
| 560×420 | 560 / 560 | 536 / 536 | 侧栏收起，长路径折行；滚动可到卡片主操作，无横向溢出 |

实际查看三档截图，未见导航叠压、空白图片或主操作截断。1100×760 下 hover、Tab 从确认进入取消、`:focus-visible` 和 Enter 取消均通过；取消后卡片消失并显示停止状态，不调用 native。560×420 下用消息区滚动到底部后，确认/取消按钮完整可见且可操作，固定输入区不遮挡按钮；document 宽度与 client 宽度均为 560。DOM 回归覆盖确认才执行、取消后的旧按钮无效、目标图补作与构包区别及完整描述 HTML 转义。凭据用途提示会展示本机连接引用，并明确确认后把凭据发送至 Grsai 地址。续验截图位于 `local/verify/zp0158-20261110/credential-binding-visual/`，包括三档截图与窄屏滚动后状态；忽略目录不提交 Git。

首轮截图保存在本机忽略目录 `local/verify/zp0158-20261109/browser/`，本次续验截图保存在 `local/verify/zp0158-20261110/credential-binding-visual/`，均不提交 Git；这是本机证据，不承诺其他机器可长期取得原图。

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

新增回归专门验证：`retry-slot` 持久保存目标槽位，其他 pending 槽位的 attempts 保持 0；`rerun-qa` / `repackage` 的持久阶段范围不会执行 generate；中断留下的 `.pending` 不阻塞恢复，并发写不能覆盖已有图片。

取消后的恢复由独立 `resume-submission` 确认卡触发，native 从私有 jobs 取回已提交 ID，不对模型暴露该 ID。本地 HTTP mock 覆盖额度 1/1 已耗尽时恢复同一 ID：只发生 GET result 和 GET image，两次请求均为 GET，POST 为 0，attempts 仍为 1；图片下载不携带 provider Authorization。未知提交缺少 ID 时保留取消标记并拒绝恢复；即使存在旧 resumeOnly 标记也不会回退为 POST。测试 override 只由私有测试辅助函数传入，生产入口固定官方 HTTPS endpoint。

## 真实聊天 Provider 前置核对（DeepSeek 官方）

2026-11-10 用户指定 DeepSeek 官方 API 承担 E 的真实聊天 Provider。供应商侧 `deepseek-flash` 为 DeepSeek-V4.1-Flash-1017，输入为 `text+image`（原生多模态）且支持 function calling；`deepseek-v4-pro` 输入仅 text，不适用于本项。本机 `com.qzq.zpet` 已存在该连接（preset `deepseek`、`openai-compatible`、`https://api.deepseek.com`、`openai-chat-completions`），模型 `deepseek-flash` 已启用且为默认聊天模型；凭据存放在本机受限文件，未进入仓库、renderer 或本文档。

以 1 次真实 `chat/completions` 调用核对 vendor 能力，未做第二次：请求携带一张 768px JPEG 与 1 个 function 定义，HTTP 200；模型对图片的描述与 `local/verify/zp0158-642f/generated-pet.png` 的青绿色灯灵形象一致（瓜棱纹、金色星形花纹、黄铜提手、星形窗口内的小脸、奶油围巾）；`finish_reason` 为 `tool_calls`，返回 1 个 function 调用并给出可用的图片观察摘要；usage 为 618 输入 / 437 输出 tokens。这证明 vendor 在同一轮内同时接受图片与工具定义并返回 tool_call。

同轮响应中 `content` 长度为 0，正文位于 `reasoning_content`（955 字符）。该表现在 tool_call 轮属正常，但仓库内没有 `reasoning_content` 的解析代码，只有 reasoning 档位传递；纯文本轮次的正文显示仍需端到端确认。

z-pet 侧阻塞点为配置而非能力：`deepseek-flash` 的 `supportsVision` 当前为 `null`，而 `resolveAiModelRoute` 按 ZP-2026-0088 只承认显式 `true`，不从模型名推断。未设置时图片轮次会在 gateway-preflight 以 `route-vision-disabled` 失败。工具调用无需额外声明，原生协议路由固定 `toolCalls: true`。

本节只构成 E-192 的前置核对：它不证明应用内图片轮次、工具结果回传、同一轮最终答复或正文显示。E-192 仍未通过，端到端由用户在把该模型视觉能力改为显式支持后自行执行。

## 原生与发行验证

2026-11-09 暂停时状态：macOS arm64 隔离 WebView 的四动作真实 inbox/安装/激活流程全部通过，receipt 为 `local/verify/zp0158-642f/report.json`，生成图与激活截图均已由原生 snapshot 解码并通过 alpha 非空校验。真实生成宠物截图为 `local/verify/zp0158-642f/generated-pet.png`，已安装并激活宠物截图为 `local/verify/zp0158-642f/activated-pet.png`。生成图是青绿色灯灵，激活图是新套组图片；截图对比可见实际图像正确展示。

已补 Grsai 凭据路由绑定：引用必须唯一对应本机 AI 连接，连接 ID 匹配，provider 为 OpenAI-compatible，HTTPS base URL 主机为 `grsai.dakka.com.cn` 或 `grsaiapi.com`；展示确认卡前、消费确认时、加载密钥并生成前均重验。覆盖错误 provider、endpoint、preset、id、重复引用、缺失/损坏设置，以及展示卡后连接被改成 Anthropic 的拒绝路径。该绑定证明路由配置，不证明密钥有效或服务可用。真实聊天 Provider 与工具同轮闭环仍未完成，vendor 能力核对见上节；E2E 的 loopback fixture 不算真实路线证据。

Windows x64 同版本 WebView 流程仍失败：`suite_package_select` 与 `suite_package_inspect` 成功，`suite_package_install` 返回 `install-failed`，但 runner 超时于完成回复。隔离 profile 保留在 `%USERPROFILE%\.zp-e2e-BU0XAJ`。只读检查未发现 install-jobs 记录，私有 diagnostics 仅记录通用失败；失败发生在安装 job 持久化前，底层错误尚未定位。故本任务仍处于 verifying，不把 Windows 安装验收记为通过。

2026-11-10 macOS Apple Silicon 侧从当前工作树重新构建隔离 `.app`（checkout HEAD `3fe5ef31832d5fc427a104bbee454ccda1b7b91b` 加当时工作树修改；关闭 updater artifacts，身份 `com.qzq.zpet.authoring-acceptance`，ad-hoc 签名），再以 `ditto` 复制到 `local/verify/zp0158-20261110/mac-current.app`。该次工作树为 dirty。源包与副本均通过 `codesign --verify --deep --strict`；副本和源包 `CodeResources` SHA-256 一致：`f71f5114bfe2e6d22e862aa1b35a56ccf67af79ea95b2b677ebc08adf41e45a8`。未做公证、updater 包或发布。

副本大小为 290,442,945 bytes；其中 authoring 资源为 106,330,460 bytes。清洁 PATH（`/usr/bin:/bin`）下直接从副本运行受管 CPython 3.12.16 / Pillow 13.0.0、随包 Node v24.21.0、0.3.0 assembler（来源 commit `a61c90105a6289315da131737739bce9c1d432e3`）和 canonical validator，生成 306,346-byte `.zpet`；receipt 与 canonical v3 parser 均为 passed，包含 1 个图片资源、2 个动作组、1 条路由、2 个 gallery 条目，Python/Pillow 许可存在。包 SHA-256 为 `c4748becfb8de6a190bf7e8222a77d999249365a0149b4edc207322807b54994`。脱敏结果见 `local/verify/zp0158-20261110/mac-offline-receipt.json`；临时 app、产物和截图均留在忽略目录。

同一当前工作树下构建仅省略 authoring 资源的基线包，并比较 app 与 DMG：基线 / 当前 `.app` 为 170,672,609 / 290,442,945 bytes，增量 119,770,336 bytes；基线 / 当前 `.dmg` 为 70,843,121 / 114,063,856 bytes，增量 43,220,735 bytes。比较前后恢复 authoring 资源，再次构建和签名当前包。回执为 `local/verify/zp0158-20261110/mac-size-comparison.json`。

另以隔离副本执行当前包 → 无 authoring 资源基线 → 当前包的替换/回退模拟。每步 `ditto` 后的副本都通过深度签名验证；基线中 authoring/Python manifest 与 runtime 不存在，回到当前包后受管资源哈希与替换前相同，随后离线 canonical 构包再次通过。回执为 `local/verify/zp0158-20261110/mac-replacement-receipt.json`。这验证组件随 app bundle 整体替换和回退，不执行正式 updater、用户数据迁移或应用内升级 UI。

当前包的资源缺失、错配拒绝逻辑由 `authoring_component` / readiness Rust 单测覆盖；本轮干净包报告组件为 ready，但未在签名 bundle 中注入资源损坏。隔离 app bundle 替换/回退和当前 DMG 增量已有本轮回执，正式 updater 与用户数据迁移不在本轮范围。macOS WebView 的四动作成功回执在 `local/verify/zp0158-642f/report.json`，使用 loopback chat fixture；真实 Provider 与工具同轮请求尚未验证。Windows x64 安装器与安装失败由用户在 Windows 侧收尾。


2026-11-09 的源码候选记录为 `3f0c65095fe21dcf2f70f937b64879dd250424c4`，该候选已推送 `dev`。2026-11-10 当前工作树全量前端为 409 文件 / 5,819 passed / 2 skipped；`cargo test --lib` 为 715 passed / 16 ignored；`npm run build`、`npm run docs:check`、`npm run skills:check`、`git diff --check` 通过。`npm run docs:index` 按任务头更新重新生成索引。macOS app-only 构建和副本离线验收通过。当前变更尚未提交或推送。

Windows 实机暴露并修复 MAX_PATH：普通 Python cwd 为 233 个 UTF-16 单位，复制后的图片路径为 293 个单位，`lstat` 返回 winerror 3；同一文件使用扩展绝对路径后可读。受管作者脚本现仅将宿主已授权 run root 转为扩展路径，用户输入仍必须是 `inputs/` 内的相对 PNG/WebP，保留链接拒绝和 8/64 MiB 预算。真实 Node canonical 探针可读取 280 单位的扩展路径包，版本和 hash 保持。对应回归运行真实 Python → assembler → Node validator，图片及 project 路径均超过 260 字符。

最终实机与发行回执随下方验收结果记录。macOS 使用macOS 验收主机的隔离 WebView，Windows 使用Windows 验收主机的当前登录桌面、隔离 identifier 和 NSIS 安装；清洁 PATH 组件运行不依赖 checkout 或系统 Node/Python。正式 updater、公证和 DComp 不在范围。
