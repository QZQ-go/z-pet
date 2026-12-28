# 新用户怎么知道可以对桌宠做什么

2026-12-28 调查。动机来自维护者第一次用 Coopanion 时的印象，桌宠自己在气泡里教人使用产品。本文核对这个体验由什么组成，以及在 z-pet 上最早会在哪一步失去用户。设计建议另见[小 Z 第一次见面](../../draft/pet-first-meeting.md)，尚未定案。

## 最值得带回来的发现

Coopanion 有两种节奏。说完就能收起的台词负责表演，需要回答的问题则会等人。**用户的选择会改变眼前这只桌宠**。选一种性格，配色和气泡里的口吻一起变。选一种活动强度，角色立刻演给你看。用户在配置过程中就知道自己的选择有什么用。

z-pet 已经有两种可以立刻观察结果的操作。用户拖动小 Z 能决定她站在哪儿，右键能让她拿起电话并展开菜单。后一个动作还暴露出一个断点，刚听见她在气泡里问好的人，打开聊天后第一眼看到的可能是「请先在 AI 设置中添加模型」。这需要在文案和入口承接上一起解决。

## Coopanion 怎样让角色来带路

官方[首次启动指南](https://coo.palailab.org/guide/first-run/)按用户能理解的七类问题介绍。下表取本机只读的 [Coopanion 0.2.28 源码快照](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/package.json)（`7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2`，2026-12-11）。[引导脚本](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/core/guide.ts#L62-L90)把活动和回应拆成两组，进度共八格，每格可以有多轮问答。

| 时机 | 源码和官方说明能证实的行为 | 对 z-pet 的启发 |
| --- | --- | --- |
| 先看见角色 | [等桌宠页面连接](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/core/guide.ts#L374-L435)后留约 1.8 秒给角色落地。未选语言前先用叫声和各语种问候。见面会跳，听到称呼后用动作和新称呼回应。 | 先等形象稳定。第一个回答最好能在下一句里听出来。1.8 秒是对方的演出时长，不能直接当成本项目的启动延时。 |
| 边选边看 | [人设与活动选择](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/core/guide.ts#L449-L503)驱动形象、台词和站立、走动、奔跑。[气泡实现](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/packages/cortico-world-desktop-pet/web/pet-app.js#L1006-L1056)会固定选择卡，用户要点的选项不随角色跑动。 | 把站位当成用户的第一个回答。拖动时暂时撤掉气泡，松手落稳再换侧接话，按钮不用追着点。 |
| 说话与等人 | 同一段渲染逻辑会在出字后显示选项，没有输入的台词则按字数定时结束。引导通过本地脚本调用桌宠的 dialog，连接模型排在后面。 | 让「等人拖动」与「一句回应」各有结束条件。已有快捷回复的自动换泡不能直接当成教学推进器。 |
| 后段设置 | [服务、语音与按钮](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/core/guide.ts#L505-L595)含模型连接、按需下载语音模型、按键示意、悬停按钮、设置位置等。还会问获知产品的渠道。 | 这些问题服务于 Coo 的配置。z-pet 可以先教操作，等用户表达聊天或创作意图后再介绍对应设置。 |
| 退出与回看 | [返回逻辑](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/core/guide.ts#L213-L226)跳回上个回答过的问题。[完成和关闭](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/core/guide.ts#L596-L634)都会留记录。可从设置重看，未接模型还会再询问。 | 保留主动重看。关闭后安静退出，避免定期索要 Key。 |

这补充了[上次关于聊天气泡和回复节奏的调查](./coopanion-chat-bubble-experience-research-2026-12-18.md)。普通模型回复的分段、工具状态与这次的首启脚本是不同路径。

## 另外两种桌宠做法

- [DesktopCat 更新记录](https://desktopcat.com/download)在 0.2 加入首次摸猫的互动引导。其 macOS 安装说明明确，摸猫、拖动等核心动作在授权辅助功能之前就可用。能证实的是首个互动可以先发生，官网没给出完整教程的操作顺序。
- [Fureverdock 3.3.0 开发日志](https://fureverdock.itch.io/fureverdock/devlog/1844646/fureverdock-330-major-update-daily-pet-journal-instant-hover-chat)记录移除 Ask Bar 强制教学，改成领养后宠物先问好，悬停出现快捷操作。这给「多讲几步」提供了反例，值得让熟练用户随时抢先操作。
- [Apple 的引导建议](https://developer.apple.com/design/human-interface-guidelines/onboarding)强调就近、一次一件事、跳过后可自行找回。[TipKit](https://developer.apple.com/documentation/tipkit)建议仅对还没发现的功能少量提示。这里取其交互原则，不涉及引入平台框架。

以上为 2026-12-28 查阅的一手说明和源码，未重新安装三款竞品。没有这些功能的使用率、流失率或用户对照数据，不能据此推断哪种引导一定更有效。

## z-pet 第一次使用的实际路径

取样从 `dev` 的 `304a4ce7` 到 `ad2718d3`，工作区同时在开发 ZP-2026-0233。按当日工作区观察，未将进行中的悬停效果当成发布行为。

| 路径 | 可以确认的现状 | 容易误判的地方 |
| --- | --- | --- |
| 桌宠出现 | [主视图](../../../src/bootstrap/main-pet-view.ts)挂接桌宠和宿主回复。[默认覆盖层](../../../src/pet-app/overlay-controller.ts#L46-L83)没有匹配的已存位置时，主体框水平居中，底边留 36 个逻辑像素。 | 浏览器普通预览居中，不能从预览截图推断原生落点。未见主桌宠自动开始的产品讲解。 |
| 移动与触碰 | [拖动](../../../src/pet-app/control-surface.ts#L1308-L1335)越过 8 像素阈值会抑制后续点击，覆盖层在[松手](../../../src/pet-app/control-surface.ts#L1138-L1146)请求保存锚点。默认[摸头、身体、右键](../../../src/suite/pet-trigger-bindings.ts#L28-L36)分别对应摸头、害羞和电话。 | 翻面、透明像素、手势进行中不能按裸点击计数。[受理结果](../../../src/runtime/pet-runtime.ts#L1359-L1419)和菜单实际可见状态更可靠。套组可以改绑定。 |
| 右键 | [五个动作](../../../src/pet-app/pet-context-menu-actions.ts)为打开聊天窗口、打开控制台、调整大小、隐藏桌宠、关闭桌宠。[两列会换侧](../../../src/pet-app/control-surface-menu.ts#L55-L110)，展开时[气泡定位会暂停](../../../src/pet-app/control-surface.ts#L1444-L1457)。 | 依靠固定左右位置的提示会失效。电源在桌面会[退出应用](../../../src/shell/pet-window.ts#L352-L363)。[系统菜单](../../../src-tauri/src/platform/tray.rs#L112-L135)能找回隐藏的桌宠，没有直达 AI 设置项。 |
| 齿轮 | [控制台](../../../src/console/section-contract.ts)有三组、九个可见导航项。换宠在「桌宠套组」，改性格在「桌宠属性」，更改触摸反应在「交互蓝图」，接模型在「AI 设置」。 | 用户在右键时只看见图标。第一次要帮他分清去哪里聊天、去哪里调整，之后再按意图解释具体页面。 |
| 未添加模型 | [完整聊天](../../../src/ai/ai-chat-readiness.ts)提供「添加模型」。[快捷输入](../../../src/bootstrap/quick-input-view.ts#L396-L417)在空配置尝试发送后才有「开始配置 / 试试演示模式」。[首配跳转](../../../src/console/app.ts#L409-L428)现在直接进入添加模型表单。 | 不能照旧任务 0086 讲四种配置选项。离线演示需要[显式请求和可用的设置存储](../../../src/chat/pet-chat-bootstrap.ts#L252-L267)，还要[区分新建与复用窗口](../../../src/shell/pet-chat-window.ts#L340-L385)。首启台词本身不需要聊天会话。 |

## 浏览器复核

2026-12-28，macOS，Chrome 无头、新建浏览器上下文、DPR 2，独立 Vite 缓存。未访问日常用户数据或模型。开发服务器入口为 `http://127.0.0.1:1463/`。

- 普通首页三档均出现小 Z，首屏无引导文字。首次自动化在主体元素可见后立即右击，三档均未展开。移入并稍候再右击，三档均展开，初始焦点为聊天，方向下键到控制台，Esc 收起并回到角色。820 × 620 另测页面就绪后多留 550 ms，移入后再等 0、70、160、380 ms 各两次，八次均展开。工作区有同时编辑，未隔离根因。首启应以可操作状态为准，不能据此定一个固定延时。
- 同一首页另用测试替身注入覆盖层工作区、空位置和保存回执，其余沿用页面拖动和菜单逻辑。把角色拖至右边，五个圆钮均由两列改到左侧单列。下表记录主体框左上角逻辑坐标，保存请求与松手落点一致。两组页面均无横向溢出，截图仅本机暂存。未验证系统穿透、重启持久化或 Windows 实机。

| 视口 | 页面滚动宽度 | 覆盖层初始坐标 | 拖动后坐标 |
| --- | --- | --- | --- |
| 1100 × 760 | 1100 | (390, 284) | (780, 229) |
| 820 × 620 | 820 | (262, 178) | (524, 123) |
| 560 × 420 | 560 | (195.5, 152) | (391, 97) |

1100 × 760 下另查 `?view=console-smoke&scenario=ai-empty`、`?view=chat` 和 `?view=quick-input`。核对控制台九个导航项、空聊天的模型提示，以及快捷输入填「你好」后按回车出现的两个操作。没有把浏览器验证当作新用户可用性测试。
