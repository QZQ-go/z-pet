# 自由活动中性化：原生与控制台验收

日期：2026-11-08。关联任务：[ZP-2026-0167](../../tasks/done/ZP-2026-0167-free-activity-semantic-decoupling.md)。实现基线：主仓已推送提交 `de3249a3`；工具仓及 authoring 组件沿用任务登记的 `a61c90105a6289315da131737739bce9c1d432e3` / 0.3.0，没有重新生成角色素材或迁移正式数据。

## 结论与范围

配套新客户端在**正式 revision 134 的同字节副本**上完成真实原生 WebView 验收，49/49 项检查通过，运行 261 秒，无失败。五套升级角色逐一切换、自动自由活动和回 idle；四足猫四组自然动作、AI 中性请求和切宠后过期请求拒绝均通过。原生内容快照已经两名 Agent 肉眼审阅；另补齐控制台编辑、创建、蓝图和模板的三档尺寸、焦点与溢出观察。

本轮没有在日常正式 identifier 上启动或切宠，不把隔离副本的 revision 143 写成正式数据的新 revision。正式 canonical 和资产索引在采集及验收后仍与 2026-11-06 迁移回执一致。维护者于 2026-11-08 明确接受“副本验收，完成 0167”，据此关闭原任务中的正式实例在线抽样项；任务已归档 `done/`，本报告保留实际验证范围。

## 输入与可追踪证据

- 正式 canonical：revision/watermark 134，SHA-256 `04a3f71d2bd8cabb2f520cc623bdf718cd0dd02763072d0b950f5e43b22bb7fe`。
- 正式 installed-assets 索引：SHA-256 `7e935ff44bb60d9cbbd9f6fb5bda3f3d5cc06f3addd7c20dddf98867413d98d8`。
- 输入快照只复制 canonical、last-good、watermark 和完整 pet-images，不复制聊天库、模型设置或凭据。压缩快照 SHA-256 `459b5bfb1a13852f189325530626dd23ddb0eaeb4a93904867d1e36a1369b070`；独立读回解压后的 canonical 与正式回执逐字节相同。
- 原生最终报告 SHA-256 `55d33cf3690adfc5eefdd8c44494e8ff6b02bd4b489c0937b8811e62cccfea53`；provider 摘要 SHA-256 `6dafbc5776a8b6cb538e6a84b2953743f11bad6431e3830dacefe8fd11edb0c0`。
- 原始 observer、launcher、fixture、内容快照采集器、JSON 回执与 PNG 保存在忽略的私有 QA 目录；保留到任务验收结束及维护者接受恢复点后再清理，未上传公共存储。普通截图不入 Git。本报告保留脱敏方法、结论和限制，不保证其他环境能访问原始文件。

## 原生方法与结果

在指定验收宿主使用已推送提交、独立 identifier / AppLocalData 和 Vite `1459`，完整副本启动 revision 134。页面 URL 路径为 `/local/qa/zp0167-acceptance-20261108/observer.html`；通过生产 `createDefaultPetBootstrapContext`、`bootstrapPetPreferences`、`mountMainPetView` 和 native repository CAS，逐一执行 active suite 切换。最后恢复副本原选中小 Z，副本 revision 推进到 143；正式数据保持 134。

实测 viewport **341×442、DPR 2**，outerSize 682×884 物理像素，AppleWebKit 605.1.15；这是窗口恢复后的实际大小，不采用配置请求的 392×512 代替。全部 60 条 DOM 观测中页面 scrollWidth/scrollHeight 与 viewport 一致。以下组名只是稳定 opaque ID；播放 mode 和 visual slot 均为 `free-activity`。

| 对象 / 场景 | 观察结果 |
| --- | --- |
| 流萤、甘雨、鲸鱼娘、香奈美、小 Z | 五套均真实 CAS 切换、图片完整加载、自动从各自自由池播放并回 idle；显示各角色自己的素材，动效/once/loop 使用组配置 |
| 自动→AI→自动 | 首套的实际顺序 `rest-phone → rest-tiptoe → rest-popsicle`；中间组 ID 取自 runtime accepted 结果并验证属于当前四成员池，非从 undefined 或显示名推断 |
| 四足猫自动 | 原包 route 的 `20000ms ± 2000ms` 保留；本轮依次甩尾、理毛、打滚、伸懒腰，每次回 idle，四组覆盖且无紧邻重复 |
| 四足猫 AI | 中性请求经当前猫池选择 `tail-swish`，runtime accepted，原生渲染和回 idle |
| 切宠后的旧请求 | 保留猫的真实模型建议，切至另一宠后再投递；认证事件收到，但 adapter 以 `stale-suite` 拒绝，无 runtime-command，当前宠保持 idle |
| UI 视觉 | 五角色及猫四姿态主体完整，未见缺图、异常镜像或停在半翻面；猫保持四足/猫科姿态，没有手机、冰棍或人形动作要求 |

空池、单组、至少五组、组/素材两层随机、single/pool、资格拒绝不消耗 bag、禁用/删除/空素材、once/loop/preview、菜单/拖拽/点击与旧 token 的边界继续由当前完整自动回归覆盖。猫只有四个自由活动组，不能把本轮猫原生观察说成原生五组实测；五组共用 bag 的结果来自 `pet-scheduler.test.ts`。升级全字段/素材保真、源同步和失败恢复证据沿用[正式迁移报告](./free-activity-upgrade-inventory-2026-11-06.md)，未以新截图代替数据审计。

### 实际 AI 通道

使用既有 debug `ZPET_PI_PET_FEEDBACK=1`，在 `pet-chat` WebView 经生产 responder、gateway、`createTauriAiTextStreamRunner`、Rust `ai_stream_text_chat` 和随包 Pi worker 请求 loopback provider。fixture 返回 `suggest_pet_action(actionToken=free-activity)`；随后 Pi 执行工具、第二次 HTTP 返回正文，建议通过生产认证 relay / ACK 进入主窗。

三次模型轮次共六个 HTTP 请求；声明该工具的三次请求均包含中性 token 和描述、不含四个旧 rest token，后续工具结果均 `ok: true / accepted`。进一步核对主窗 `event-listen → adapter-dispatch → runtime-command → render-snapshot`，安装宠及猫均 accepted；不能仅凭工具回执判播放成功。

这是生产 Rust/Pi 路径与本地受控 provider 的集成验收，没有调用外部付费模型。通用 AI 动作工具当前默认关闭，本轮未改变该产品策略，也不宣称普通聊天默认开放该能力。

### 原生视觉采集与限制

SSH 屏幕采集仍因既有系统授权失败。本轮不改 TCC，改用仅注入隔离验收进程的本机观测库，调用该应用自有 **WKWebView.takeSnapshot** 输出实际 WebKit 内容 PNG；采集器只读页面 DOM 和内容，不改变 runtime、素材、路由或调度。取得 34 张稳定内容快照及 12 条按场景登记的回执；前两张 contact sheet 独立肉眼审阅通过，最后四张回 idle / 恢复原宠快照另行肉眼核对。

其中 `cat-ai` 的场景回执按相同图片 URL 与动作模板匹配到了先前同姿态 `native-023.png`，不把它当新时间点证据；实际原始 `native-030.json/png` 明确标记 `phase=cat-ai`，与当时 runtime trace 一起证明 AI 阶段。内容快照验证 WebView 渲染，不扩大为整个 macOS 桌面合成或 DComp 验收。

## 控制台三档 UI

固定 `de3249a3` 的临时源码副本，避免并行任务 HMR 干扰。入口 `http://127.0.0.1:1463/?view=console-smoke&section=blueprint` 与 `?view=console-smoke&scenario=action-templates`，复用生产 renderer 和内存 fixture，不写用户偏好。三档 **1100×760、820×620、560×420，DPR 1** 的 document/body scrollWidth、scrollHeight 均恰等 viewport，无横向溢出。

- 内置 `rest-phone` 改名“猫咪理毛”并保存描述；蓝图、属性、素材预览标签同步，取消、重开保留正确内容，稳定 ID 不变。
- 新建默认“随机动作组 4”和中性类别描述，基准候选显示“随机动作组 1”；创建后独立 ID 和空素材提示正确，不强制手机/冰棍。
- 名称、描述、保存/取消可见或经内部滚动到达；Tab 从名称进入描述，焦点环清楚；Escape 关闭属性后焦点回动作节点。
- 蓝图工具栏、类别、添加可用，窄窗口画布可平移/缩放；模板场景展示作者长名称和三个独立组，素材加载正常，不把空/无法解析组混入使用场景。
- 模板菜单 Escape 关闭并恢复焦点。560×420 时触发按钮恰位于底边，首次向下展开菜单 top 425.59、高 92，落在当前视口下方；正文向下滚动 330 后菜单完整可见，实际选择 `smoke-feedback` 成功、菜单关闭且焦点返回。此既有共享 select-menu 的位置体验保留为已知限制，不属于自由活动身份/语义故障，不声称弹层自动避让已实现。

## 门禁与清理

- 本轮 `npm test -- --reporter=dot --maxWorkers=4`：405 files、5743 passed、1 skipped。
- 本轮 `npm run build`：通过，包括 Pi/authoring、TypeScript 与 Vite；存在既有大 chunk 提示。
- 文档门禁和空白检查随任务收尾执行，结果见任务最新记录；本轮没有修改 Rust/Python runtime，不把旧 Rust/Python 结果重新标为本轮执行。
- 原生 app、CLI、Vite、provider fixture 和 observer 已退出，验收宿主 checkout 恢复 `dev` 且干净；浏览器 QA TaskSpace 和两个 Vite 服务已退出。正式 canonical / installed-assets 摘要验收前后相同。
