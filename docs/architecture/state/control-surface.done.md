# Control Surface

> 状态：done
> 维护人：qzq
> 最后更新：2027-01-02
> 更新触发：ZP-2027-0003 初次见面的悬停入口与菜单接管

## 职责

`Control Surface` 负责接住用户或宿主环境的操作，再把这些操作翻译成桌宠系统能理解的命令、导航或临时编辑入口。

它当前覆盖五类入口：

- 桌宠本体右键菜单：主桌宠窗口上的右键菜单和聊天态 companion stage 的本体右键菜单
- 主桌宠窗口上的缩放编辑
- 独立控制台窗口
- AI 聊天窗口和图库预览窗口这类辅助 surface
- 与窗口打开、关闭和表面切换相关的流程
- 系统菜单栏 / 系统托盘这类用于找回应用控制权的 recovery surface
- Windows native renderer 接管桌宠本体时的轻量入口、显示 / 隐藏恢复语义与实验开关
- 未来与桌宠套组切换、导入、导出和管理相关的入口

它不再被视为偏好设置存储本身的事实来源。偏好设置的长期结构、默认值、sanitize、迁移与跨窗口共享，归 `App State / Preferences` 边界承接。

同理，控制面也不拥有桌宠套组事实。套组的持久化、导入导出、当前激活套组和敏感凭据分层应遵守 `docs/architecture/state/pet-suite-profile-boundary.done.md`。

## 当前代码位置

- `src/pet-app/control-surface.ts`：主桌宠窗口内的控制入口 controller，保留右键菜单、缩放编辑、命令分发、窗口交互和 mount 装配接线
- `src/pet-app/control-surface-menu.ts`：右键菜单与悬停入口的屏幕工作区放置、联合画布及浏览器 viewport fallback helper
- `src/pet-app/pet-hover-quick-actions.ts`：复用 runtime 命中采样的悬停入口等待、保留、退场反转及取消状态
- `src/pet-app/control-surface-resize-actions.ts`：主窗口 resize 编辑的 scale label、百分比解析、可编辑范围、手动角点拖拽 scale 计算和 `ResizeCorner` 类型
- `src/pet-app/preferences-persistence.ts`：主窗口缩放和旧位置兼容写入的失败边界，仅捕获偏好持久化异常并记录本机诊断
- `src/pet-app/control-surface-window-actions.ts`：主桌宠控制入口到快捷输入、聊天和控制台窗口的 shell action adapter
- `src/shell/pet-quick-input-window.ts`：快捷输入窗口的打开 / 聚焦 helper，主窗调用窄范围宿主命令
- `src/pet-app/pet-context-menu-actions.ts`：桌面态与聊天态共用的菜单 action model、label 和 availability 映射
- `src/chat/pet-chat-app.ts`：聊天窗口 companion stage 的桌宠本体右键 host、聊天态菜单动作分派和触摸事件 host
- `src/pet-control-surface.ts`：旧路径兼容 re-export，不再承载主实现
- `src/console/app.ts`：独立控制台界面，当前既是控制表面也是偏好设置编辑面
- `src/console/app-rendering.ts` / `src/console/app-section-interactions.ts`：控制台 section 渲染与交互挂载，承接 renderer 实验开关、toast 和偏好写入
- `src/action-authoring/action-workflow-workspace.ts` 装配控制台与 playground 共用的交互蓝图、画布状态及隔离试演。`blueprint-action-inspector.ts` 管理属性卡渲染、控件和菜单焦点，`action-workflow-canvas-gestures.ts` 管理画布拖动、滚轮与捏合手势及监听释放。
- `src/shell/pet-console-window.ts`：打开或复用控制台窗口
- `src/shell/pet-lab-window.ts`：实验室入口兼容 helper，当前无用户可见入口调用；历史 Lab route 不再作为产品导航目标
- `src/shell/pet-chat-window.ts`：打开或复用 AI 聊天窗口
- `src/shell/pet-gallery-preview-window.ts`：打开或复用图库预览窗口
- `src/pet-app/resize-strategy.ts`：根据宿主窗口模式选择同窗四角编辑或独立编辑器
- `src/pet-app/overlay-resize-layout.ts`：在单屏工作区内放置四角手柄和缩放工具条
- `src/shell/pet-resize-editor-window.ts`：独立 resize editor 的 Tauri 窗口壳层与 handoff helper
- `src/shell/pet-resize-editor-geometry.ts`：独立 resize editor 打开前的安全位置计算，负责在进入独立编辑器前把贴近屏幕边缘的主桌宠临时推回可容纳预览与底部控件的 work area
- `src/resize-editor/app.ts`：独立 resize editor 的装配入口，承接 slider / corner-handle mode 渲染、保存 / 取消事件、点击穿透命中和 handoff 事件接线
- `src/resize-editor/scale.ts`：resize editor 共享的 scale clamp、百分比 label 与输入解析 helper
- `src/resize-editor/slider-layout.ts`：独立 resize editor 默认 slider 模式的底部中心锚点、可见 overlay 尺寸、controls safe area 与 effective max scale 计算
- `src/resize-editor/interactivity.ts`：独立 resize editor 透明 overlay 的控件 / 预览命中判断、DOMRect 合并和点击穿透交互区域计算
- `src/asset-store/pet-visual-scaling.ts`：提供 resize editor 与主桌宠共用的可见主体校准、包络和脚底锚定几何
- `src/resize-editor/corner-handles-experiment.ts`：保留的四角拉伸实验模式 helper，承接角点列表、拖拽 session、对角锚点与 anchored max scale 计算
- （2026-08-28 剔除批次）native-renderer-controller 与 layered native surface 文件已移除；控制面右键由 DComp 原生菜单 + WebView 菜单按钮复用承接
- `src-tauri/src/platform/native_pet_dcomp_surface.rs`（layered spike 已随 2026-08-28 剔除批次移除）：Windows layered native surface 的本体输入入口，首版右键只打开 / 聚焦独立控制台
- `src/pet-app.ts`：把控制面与运行时、窗口控制器接起来

## 当前负责的事情

### 主桌宠窗口

- 打开和关闭上下文菜单
- 处理拖拽、缩放编辑、保存和取消
- 保证拖拽只从 `.pet-card` 本体起手，而不是从居中的留白或缩放浮层留白误触发
- 主桌宠右键通过 `src/pet-app/control-surface-menu.ts` 以 sprite 可见边界锚定左右圆形动作控件；按显示器工作区换侧或调整排列，并保持主体屏幕坐标
- `src/runtime/pet-runtime.ts` 在已有像素命中采样上触发悬停入口。连续命中角色 400 ms 后显示快捷输入和聊天两个同侧圆钮；离开入口 800 ms 后退场，焦点保持、退场中返回、Esc 与右键重新入场保护由 `src/pet-app/pet-hover-quick-actions.ts` / `control-surface.ts` 承接
- 完整菜单复用悬停入口中的聊天按钮节点，右键打开时由悬停位置过渡到菜单位置。按钮圆形参与窗口交互命中，按钮间隙继续透传；原生小窗扩展临时画布时沿用主体锚点，不写入保存位置
- 初次见面由主桌宠通过 `setFirstMeetingMode` 驱动[步骤和退出入口](../../../src/pet-app/first-meeting-progress.ts)。开场消耗本次「和我说句话」提示。`head`、`input`、`menu` 暂停悬停按钮，`keyboard` 解除移出限制并请求运行时重采样，第一次显示时强调键盘。仅在此阶段由键盘点击转发体验意图，小窗复位期间阶段已变则丢弃该意图。进入 `input` 后保留第二步进度。`off` 恢复日常入口。拖动通知从越过阈值到结束手势各发一次
- 右键接管等待中或已展开的入口后，姿态切换取消计时并保留重新入场条件。恢复可交互后，指针须从角色和按钮外的有效采样点移动，避免翻牌期间同一位置短暂失去命中导致误弹。主窗卸载时 `src/pet-app.ts` 调用 `runtime.detach()` 释放快捷操作，`src/pet-app/window-listeners.ts` 清除小窗指针轮询
- 按 action model 顺序将可访问图标按钮接入既有动作路由；菜单打开后提供键盘焦点浏览，Escape 关闭后把焦点还给桌宠，并阻止重复点击再次调用动作
- 桌面态菜单仅将圆形控件纳入独立 overlay 命中区域，菜单宿主外框与按钮间隙不扩大该命中范围；最终输入仍由 runtime 的 alpha 判定和 Tauri ignore-cursor 状态共同决定
- 浏览器 fallback 在短 viewport 下仅为显示适配当前桌宠画布，不改写用户保存的缩放值；窗口宽度变化时重排菜单按钮
- 覆盖层缩放以脚底中心为锚点。工具条优先在角色下方，空间不足时翻到上方或移到侧面，四角手柄限制在工作区内
- 为回退小窗选择当前 layout mode：无浮层时使用 `idle` 收缩透明窗口面积；无原生扩窗能力时，右键控件使用 `interactive-overlay` 保留安全画布边距；主窗口 resize chrome 或 resize exit settling 时使用 `resize-editing`，为角点和底部控件预留空间
- 同窗编辑时控制面只把桌宠主体、角点、比例标签和保存 / 取消所在控制面板报告为可交互区域；控制面板命中使用窄列合并区域和少量容错，抵抗 DPI / DOMRect 细小偏移；透明留白应交还给运行时窗口点击穿透逻辑，避免挡住下层应用
- 缩放控件按下后应短暂锁住可交互状态，直到 mouseup 后的 click 可以完成派发，再恢复按命中区域决定是否点击穿透
- 同窗四角拉伸使用 `draftPetScale` 表示用户保存前的临时草稿，进入 resize 时从 `configuredPetScale` 在当前用户可编辑范围内的投影初始化；覆盖层在页面内预览草稿，取消时恢复原落点和比例；只有保存动作才通过 configured scale 写入入口更新 `PetPreferences.petScale`
- 回退小窗默认打开独立 `pet-resize-editor` 窗口；打开前如果当前桌宠位置会让预览或底部控件贴近屏幕可用区域边缘，主窗口会先临时移动到安全位置；该独立编辑器承接 slider 预览、底部中心对齐和最终 scale 提交，主窗口负责发起 handoff，并在取消 / 打开失败时恢复原位置，在保存时按编辑器返回的最终底部中心落位
- 独立编辑器预览使用当前套组 idle 的 alpha bounds 推导校准倍率；窗口宽高包络、slider 可用上限、预览坐标、保存返回的底部中心和主窗口最终定位都消费同一校准几何。基准 geometry pending / failed 时使用旧 contain 布局，不将未校准预览保存为校准坐标
- 分发隐藏桌宠、关闭窗口、打开控制台等动作
- 主窗口角点编辑和独立缩放编辑器完成缩放时，存储失败不撤销已经显示的本次缩放，也不阻断编辑退出、原生窗口显示或位置恢复。偏好 service 仍保留最后一次成功配置；主窗口以 `pet-host-preferences-save-failed` 诊断明确记录本次缩放尚未保存，不发布保存成功。旧窗口位置兼容字段写入失败同样不能阻断 Host Shell 的原生位置保存或恢复；这些边界只捕获 `PetPreferencesPersistenceError`，其他异常保持可见。
- 控制台高级页承接低频 `省电模式` 开关；它只更新全局 `PetPreferences.performancePowerMode`，由应用状态层重新解析 performance profile，运行时只消费整理后的 profile。主桌宠右键菜单不再暴露该入口。
- 未来分发切换套组、打开套组管理表面、导入或导出套组等动作

### Resize 平台策略

resize 入口必须先经过 `src/pet-app/resize-strategy.ts` 的策略判断。覆盖层固定使用同窗四角编辑。小窗保留独立编辑器和实验 override。

| 运行环境 | 当前策略 | 用户交互 | 关键约束 |
| --- | --- | --- | --- |
| WebView 单屏覆盖层（macOS / Windows 默认） | `overlay-corner-handles` | 原地四角缩放、百分比输入、保存或取消 | 不移动或缩放系统窗口，不打开独立编辑器 |
| 回退小窗 | `isolated-resize-editor` | 打开独立 `pet-resize-editor`，用 slider / 百分比预览并提交最终 scale | 主桌宠窗口不进入角点编辑态，不在拖拽中高频同步主窗口尺寸 |
| 显式实验 override | `main-window-corner-handles-experiment` | 在主桌宠窗口内显示四角拉伸框，拖动角点调整草稿 scale | 仅用于开发验证或未来恢复评估；编辑态窗口跟随草稿 scale，按拖拽角点的对角锚点保持图片向拖拽方向生长 |
| 浏览器开发 fallback | `main-window-corner-handles-experiment` | 复用主窗口角点拉伸链路 | 无 Tauri 独立窗口能力时保持本地浏览器调试可用 |

小窗实验 override 可通过 URL `?resizeStrategy=main-window-corner-handles-experiment` 或 localStorage `z-pet:resize-strategy=main-window-corner-handles-experiment` 启用；旧值 `main-window-corner-handles` 仍兼容映射到该实验策略。

### 聊天态桌宠 Presence

- 在聊天窗口 companion stage 中承接同一只当前桌宠的本体右键菜单
- 复用 `pet-context-menu-actions` 的 action model，但按 `chatDocked` surface 过滤和改写动作：聊天已打开时不显示 `打开聊天窗口`，隐藏 / 显示映射为折叠 / 展开当前聊天态 Presence，桌面缩放编辑不进入聊天态菜单
- 在桌宠主体区域承接用户触摸，把命中区域整理成 `pet-click.head` / `pet-click.body` trigger token，再进入 runtime adapter，而不是在聊天 DOM 内直接播放动作
- 在舞台右上角提供一个常驻入口按钮，打开同一份聊天态菜单；它只是共享菜单的第二个触发器，不引入舞台专属动作
- 保持 companion stage 不新增舞台专属动作集、不承接 provider 表单、动作编辑、素材编辑或控制台导航

### 独立控制台

- 作为当前主要的长期 authoring 表面
- 承接可停留、可比较、可回看的桌宠定制
- 承接动作组层级的可编辑投影，当前稳定范围是素材、时长与动作模板
- 在产品已经开放扩展的桌宠情境里，承接新增动作组的创建入口
- 承接 `.zpet` / `.zip` 桌宠包导入和安装结果展示；Hatch 生成结果由 Agent 自动提交安装，不再提供常驻控制台入口。App 内桌宠实验室产品入口已冻结，控制台侧边栏不再显示 `实验室 / 生成桌宠`

#### 动作编辑预览对齐原则

既然 `动作编辑` 是当前默认的长期 authoring 表面，那么动作组卡片中的 preview 不应只被理解成装饰性 demo，而应被理解成用户编辑结果的主要反馈之一。

默认情况下，动作编辑动作组 preview 应满足下面这条长期原则：

- 它应与该动作组当前参数保持对齐
- 它应在绝大多数正常场景下忠实反映桌宠 runtime 的真实表现
- 它不应在控制面内部私自重算另一套动作语义、播放模式或命名投影

如果某个 preview 为了降低理解成本、减少空态或提升 authoring 体验，需要和 runtime 保持有限偏差，这种偏差也只能作为**受控 UX 例外**存在，而不能成为默认行为。该例外必须同时满足：

- 偏差范围可明确命名，例如“authoring helper preview”或“保底模板预览”
- 不改变动作组本体、runtime contract 或持久化绑定的事实来源
- 在长期文档中被显式记录，而不是只留在某次临时实现里
- 对动作组卡片 preview，canonical `once` 模板可以在控制台 UI 层模拟“播放一次 -> 清掉 applied action 回到待机 / 基础态 -> idle hold -> 再次触发”的生命周期，并用约 4s 的总周期服务用户可感知性；动作本身不应被整体放慢，也不应被 CSS infinite loop 取代；动作卡片属性和真实 runtime 仍保持 `once`

### 表面路由

- 决定右键菜单中的 `打开控制台` 应该把用户带去哪里
- 右键菜单中的控制台入口语义是 `open-or-focus`：如果控制台已存在，应显示并聚焦既有窗口，而不是把同一菜单项切换成关闭控制台
- 右键菜单和系统级 recovery surface 中的聊天入口语义同样是 `open-or-focus`：如果聊天窗口已存在，应显示并聚焦既有窗口；关闭聊天属于聊天态菜单或窗口自身关闭行为
- 决定系统菜单中的 `打开 AI 设置` 如何进入独立控制台的 AI 分区
- 决定右键菜单中的 `Chat` 是否打开独立 AI 聊天窗口
- 让控制台中的图库详情进入独立图库预览窗口
- 保持轻量菜单、临时编辑态与独立控制台之间的边界稳定
- 避免多个重设置表面同时争夺“默认设置入口”的角色

### 系统级 recovery surface

系统菜单栏 / 系统托盘入口也是控制意图来源，但它的定位和主桌宠右键菜单不同。它服务“用户现在看不到桌宠或工具窗口，但想找回控制权”的场景，长期菜单动作保持短、小、立即执行：

- `显示桌宠` / `隐藏桌宠`，但原生菜单中两者按桌宠可见状态合并为单个互斥项；无法对主桌宠窗口执行该动作时置灰
- `打开聊天窗口`，如果聊天窗口已存在则显示并聚焦既有窗口，而不是把同一菜单项切换成关闭聊天
- `打开控制台`
- `打开 AI 设置`
- `退出 z-pet`

全局快捷键也是这类 recovery surface 的输入来源。当前默认 `CommandOrControl+Alt+P` 只表达“切换当前桌宠 Presence 显示 / 隐藏”的用户意图：桌面态可见时隐藏、桌面态隐藏时显示，聊天态 companion stage 展开时折叠、折叠时展开。快捷键不直接拥有窗口 API，也不进入前端运行时；它在 Host Shell 读取 presence snapshot 后复用系统级显示 / 隐藏 action。

该入口不拥有偏好设置、AI provider 配置、动作编辑、套组事实或运行时状态；它只表达用户意图，并把执行交给 Host Shell 的窗口 helper、控制台和聊天 surface。系统级菜单也不复用主桌宠右键菜单的 Web UI 视觉 primitive：前者是原生菜单栏 / 托盘菜单，后者是桌宠本体附近的自定义轻量浮层。

## 不应承担的职责

控制面不应直接决定：

- 桌宠何时进入哪种模式
- 休息循环如何调度
- 翻转动画和素材切换细节
- 哪些桌宠情境允许新增动作组
- 整体行为主线如何组织
- 动作组 contract 的字段结构应该长什么样
- 动作组持久化 schema、序列化形态或 runtime 写入路径
- 桌宠套组持久化 schema、导入导出资源解析或 active suite 存储结构
- 偏好设置的序列化细节、migration 或保留字段合并策略
- 共享配置如何在多个窗口之间同步
- AI API key、token 或账号凭据如何保存
- Tauri 原生命令如何实现
- 系统菜单栏 / 托盘图标和原生菜单如何注册
- 未来 AI 请求如何与外部服务通信

控制面表达的是“用户想做什么、用户要去哪个表面”，不是“桌宠内部该怎么做”或“配置应该怎么存”。

## 主窗口菜单布局会话

初次见面的右键接管分两步。控制面收到右键立即通知主桌宠撤泡、作废体验请求。第三步的「打开菜单」也走同一入口，以主体中心选择显示器。定位完成且按钮展开后，控制面按 `open-chat` 与 `open-settings` 挂载[两枚短标签](../../design/context-menu-ui-design.md#71-open-behavior)，显示完成提示并通知主桌宠结束引导。展开中已经接受的动作也会完成引导并正常分派。完成提示与短标签由本次菜单负责收起。定位失败会通知主桌宠显示重试邀请，关闭后的过期定位和动画回调按菜单请求 ID 丢弃。

小窗同时显示悬停入口和气泡时，以主体框为基准取两者各边所需空间的最大值。`reply-bubble-placement.ts` 按实际应用的窗口偏移放置气泡，入口收起后恢复气泡独占的布局。

主窗口菜单测量、扩窗、坐标重基准和显示由 control surface 编排，窗口几何能力仍由 Host Shell 执行。右键落点用于选择显示器。菜单按当前立绘的可见边界分列，靠边时优先移至另一侧。反馈姿态变宽并与按钮相交时，重新安排控件并保留当前焦点。动态画布允许不对称扩展，主体框保持屏幕坐标。浏览器预览的主体始终使用普通画布边距，短窗口只调整本次显示比例。

关闭会使未完成的打开请求失效。退场开始即释放 DOM 和原生按钮命中，保留当前画布至[圆钮动效](../../design/context-menu-ui-design.md#72-close-behavior)结束。退场期间重新打开会使旧的画布恢复请求失效。聊天、控制台、resize 等后续表面在菜单画布恢复后接管。隐藏窗口和 DPI 变化直接清理菜单，临时 frame 移动不进入启动位置持久化。既有运行时反馈动作仍通过 command 分发，菜单位置算法不决定反馈素材。双侧布局验收见 [ZP-2026-0211](../../tasks/done/ZP-2026-0211-desktop-pet-context-controls.md)。早期窗口定位验证见 [ZP-2026-0025](../../tasks/done/ZP-2026-0025-context-menu-window-placement.md)。

## 当前边界判断

当前控制面已经形成三个稳定入口层级：桌宠本体轻量控制、独立控制台和系统级 recovery surface。

- 桌宠本体控制负责菜单和编辑态切换。桌面拖拽从 `.pet-card` 起手，覆盖层在页面内移动角色，缩放时保持脚底中心稳定；聊天态只复用本体菜单和触摸入口，不获得桌面拖拽 / resize 能力。
- 桌面 resize 的 label 和 slider 起点必须来自用户保存的 configured scale 在当前用户可编辑范围内的投影；主窗口用户可调范围当前收敛在 `50%` 到 `100%`。屏幕可用高度、最大编辑画布、历史大于 `100%` 的配置值和 native resize echo 只能影响当前 effective 显示、草稿预览或窗口纠偏，不能在保存前写回 preferences。
- 桌面 resize 即使扩展出透明编辑画布，也不应把整块画布都视为交互区；运行时通过全局 cursor polling 得到窗口内坐标后，应向控制面询问该点是否命中主体、resize 角点或底部 resize 控制面板窄列，再决定 `setIgnoreCursorEvents` 的交互状态。底部控制面板窄列可以保留有限的横向和纵向容错，避免保存 / 取消按钮因坐标或 DOMRect 偏移变成系统级点击穿透。
- 独立控制台继续承担更重、更持久的 authoring 职责，应被视为默认的长期 authoring 表面。
- 独立控制台中的 `交互蓝图` 是唯一的动作创作一级入口，直接承接 active suite 的线路理解、状态组切换、常驻试演和动作节点检查；`动作素材`、`动作编辑`、`新增动作` 保留为蓝图内部子 route，继续复用各自的编辑与保存能力，但不进入全局导航。
- 桌宠本体右键菜单中的控制台入口表达“找回 / 进入控制台”的用户意图；控制台窗口已打开时应复用并聚焦既有窗口，不应要求用户先关闭再打开。
- 控制台高级页中的 `省电模式` 是低频全局体验偏好；它只能改 `performancePowerMode`，不在右键菜单内承载，也不展开复杂性能配置。
- 桌宠实验室不再作为默认产品入口。右键菜单和聊天态菜单不显示实验室动作，控制台侧边栏不显示 Lab section；历史 `?view=lab` 可以作为开发 fallback / 局部验证入口保留，但不应重新成为产品导航默认。后续桌宠生成优先通过外部 Agent skill / toolchain 产出 `.zpet`，再由控制台套组导入链路安装。
- 系统级 recovery surface 继续只承接隐藏 / 显示、打开或聚焦聊天、打开或聚焦控制台、打开 AI 设置和退出这类全局恢复动作；全局快捷键只承接显示 / 隐藏这一个即时动作，不能演化为第二个控制台或复制主桌宠右键菜单的完整上下文动作。
- 独立控制台当前负责的是动作组层级的可编辑投影，而不是重新定义桌宠的整体行为主线。
- 动作编辑中的动作组 preview 默认应遵守“所见即所得优先”的原则：先对齐当前动作组参数，再尽量对齐 runtime；如果存在偏差，只能是被文档显式承认的受控 UX 例外。
- 用户如果可以新增动作组，也只能发生在产品已经开放扩展的桌宠情境里；这属于受控扩展，而不是自由编排整只桌宠的行为结构。
- 主窗口不再渲染或挂载内嵌设置面板；Settings 唯一路由是打开或聚焦独立控制台，浏览器开发环境则由控制台窗口 helper 退化为新标签页。
- Windows native renderer active 时，桌宠本体的轻量控制入口收敛为 native surface 右键打开 / 聚焦独立控制台。它不在隐藏的 WebView 主桌宠窗口内复刻完整本体右键菜单，也不直接承接 resize、聊天、AI 设置或套组编辑。托盘 / 全局快捷键读取 Host Shell presence：native desktop renderer 可见时显示为 `隐藏桌宠`，隐藏 intent 经 presence command 回到前端 controller 关闭 native surface，避免先 show WebView 再被 guard 隐藏的闪烁路径。
- 控制台高级页承接实验性 `Windows 原生低功耗渲染` 开关。这个开关只写入 app-scoped `PetPreferences.rendererPreference`，让用户在默认 WebView 与 `windows-native-layered-experimental` 之间显式选择；它不把 `performancePowerMode=low-power` 隐式解释为 renderer 切换，也不在运行中即时迁移当前可见 renderer。控制台必须提示重新打开主桌宠后生效，直到补齐完整 runtime switch lifecycle。

后续如果新增快捷键或管理面板，应继续沿用“入口层发命令，应用状态层承接共享配置，运行时解释命令”的模式，而不是让新入口直接改运行时内部状态或直接拼整份偏好设置对象。

如果新增桌宠套组相关入口，也应沿用同一模式：控制面表达用户意图，应用状态层更新套组事实，运行时只接收整理后的当前套组投影。

## 维护检查点

更新本文档时，至少要核对以下事实是否仍然成立：

- 控制台是否仍通过 `view=console` 进入
- 桌宠实验室产品入口是否仍保持隐藏，而不是重新出现在右键菜单、聊天态菜单或控制台 `section=lab`
- AI 聊天窗口是否仍通过 `view=chat` 进入，并且只消费 AI Gateway 的规范化聊天事件
- 图库预览窗口是否仍通过 `view=gallery-preview` 进入，并且只承接图库图片详情 surface
- `src/pet-app/control-surface.ts` 是否仍是主窗口控制入口
- `src/pet-app/pet-context-menu-actions.ts` 是否仍是桌面态 / 聊天态菜单 action model 的共享事实来源
- 右键菜单中的 `打开控制台` 是否仍路由到独立控制台，而不是默认打开主窗口重设置面板
- 系统菜单中的 `打开 AI 设置` 是否仍路由到独立控制台的 `section=ai`，而没有在菜单内直接处理 AI 凭据
- 右键菜单中的 `隐藏桌宠` 是否仍只调用 Host Shell 窗口隐藏能力，而没有在控制面内持久化额外可见性状态
- 系统级 recovery surface 是否仍只承接显示 / 隐藏、打开或聚焦聊天、打开或聚焦控制台、打开 AI 设置和退出应用，且全局快捷键是否仍只负责显示 / 隐藏当前桌宠 Presence
- native renderer active 时，系统级 recovery surface 是否仍按 native desktop renderer presence 判断显示 / 隐藏，而不是误把隐藏的 WebView host 当成桌宠不可见
- 系统级 recovery surface 是否仍不拥有偏好设置、AI 凭据、动作编辑或套组事实
- native surface 右键是否仍只打开 / 聚焦独立控制台，且没有在隐藏 WebView 主窗口里复刻完整菜单
- 控制台 renderer 实验开关是否仍只写入 `rendererPreference`，并明确重开主桌宠后生效
- 聊天态 companion stage 是否仍只承接本体菜单、触摸反馈和 runtime feedback，且舞台常驻入口是否仍只打开共享菜单，而没有长出舞台专属动作集或 provider / 控制台表单
- 独立控制台是否仍被视为默认的长期 authoring 表面，而不是退回为普通 settings 面板
- 控制面是否仍只投影当前稳定开放的动作组编辑范围：素材、时长、动作模板
- 动作编辑动作组 preview 是否仍默认对齐当前参数与 runtime 表现，而不是退化成未标注的装饰性 demo
- 新增动作组是否仍只允许发生在产品已经开放扩展的桌宠情境里
- 控制面是否仍不拥有整体行为主线、contract 定义和持久化写入路径
- 桌宠套组相关入口是否仍只表达用户意图，而没有在控制面内部拥有套组事实
- 控制面是否仍不处理 AI 密钥、token 或账号凭据
- 主窗口拖拽是否仍只允许从 `.pet-card` 起手
- 覆盖层缩放是否保持脚底中心稳定，边缘保存和取消操作是否可达
- 缩放编辑透明画布的空白区域是否仍能点击穿透，且 slider、比例标签、角点和保存 / 取消所在控制面板窄列是否仍能恢复交互
- 缩放按钮或输入在 mousedown 到 click 派发完成之间是否仍保持短暂交互锁，避免过早点击穿透吞掉 click
- 新增控制入口时，是否仍保持“控制入口 / 偏好设置边界 / 运行时”三者分离
