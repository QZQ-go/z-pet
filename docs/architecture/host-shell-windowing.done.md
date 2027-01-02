# Host Shell / Windowing Architecture

> 状态：done
> 维护人：qzq
> 最后更新：2027-01-03
> 更新触发：ZP-2027-0006 后台更新检查、系统菜单与跨窗口更新详情

## 职责

ZP-2026-0109.6 的 IPC 边界由 `contracts/tauri-command-policy.v1.json` 与 `commands/policy.rs` 共同定义。每个应用 command 有明确 domain、caller labels、读写和路径范围；dispatch 先校验 bundled origin 或精确匹配的开发 origin，再校验 command / caller，未知 command 默认拒绝。保留的 AppHandle-only 实现列入 `dispatchGuardedAppHandleCommands` 白名单并同样经过 dispatch 校验，注册表与白名单都有完整覆盖回归；ZP-2026-0181 起聊天库与偏好命令不再需要 AppHandle，白名单只剩诊断命令。用户数据的路径只经 `src-tauri/src/profile.rs` 解析（`profile::app_support` 是唯一允许调用 Tauri data root 的位置，由静态测试守护），渲染端通过 `user_profile_read_settings` 和 `user_profile_write_settings` 访问固定路径的 AI 设置文件。

宿主写入和退出仅 main / tray；console / chat / quick-input 的 presence 恢复及 handoff 操作按真实消费者显式开放。资产、Skills、聊天附件沿用各自托管 root / staging / session 路径检查。Hatch IPC 的旧 runDir 只能指向 `<hatch-root>/<taskId>/run`，packageOutput 只能留在该任务目录；内部 authoring helper 不承担 IPC 授权。

asset protocol 的静态 scope 为空，壳层启动时只登记当前 profile 的素材与聊天附件目录。suite / backup / Skill import 接受原生 dialog 增加的 asset protocol scope。该 scope 是进程内共享的路径授权集合，不是持久化授权或按窗口独立的 grant；caller policy 与扩展名 / symlink / 大小限制仍须同时满足。chat 读取 assistant inbox 的例外只允许托管 request 的 payload，并重新核对记录的 hash / size；workspace 中其他文件不能借此读取。

chat action / presence / quick-turn、companion handoff 和 resize editor 经 native 定向 relay，调用窗口决定 source，目标由有限事件矩阵决定。事件由仅存于 native 的随机 key 做 HMAC 签名，签名绑定 event name、实际 receiver 和完整 payload；TS 收件端调用 native verifier，并按窗口订阅，原生 tray listener 也核验签名。这样即使 Tauri 的 `Any` listener 观察到 payload，也不能修改字段冒充另一个事件。handoff / transport ID 与 verifier 有重放检查；取消 / 销毁按 owner 清理活动 handoff。TS 按 event 合并底层订阅，一次验证后向活动 consumer 分发，避免并发 ACK listener 互相消耗验证 receipt；单个 consumer 的异常不阻断其他 consumer。授权和 relay 错误采用 `{ code, stage, retryable, message }`；TS `invokeTauriCommand` 同时接收 Rust object 和 JSON-string 形式，保留结构化字段供调用方处理。既有业务错误仍由原 domain 负责，不在本轮重写。

`pet-quick-input` 与 `pet-chat` 都可以向 `main` 定向发送 `presence-feedback` 和 `pet-action-suggested`，传递思考与工作状态以及受控表情建议。主窗口把对应的接收回执定向发回实际发送窗口，并在 `src/pet-app/chat-action-bridge.ts` 中按会话 lease 集合聚合多路活动 Presence（`working > thinking` 优先级，展示中 lease 结束自动晋升其余活动 lease，仅在全部活动 lease 结束后回归静息）。

Host Shell / Windowing 负责“Web 前端如何被桌面宿主承载，以及前端可以通过哪些受控接口使用桌面窗口和原生能力”。

这一边界只面向 Tauri 桌面宿主。当前项目不承诺移动端浏览器或移动端壳层兼容；浏览器 dev server 只是桌面开发预览入口，不能反向定义正式窗口能力、尺寸策略或交互目标。

这一层只拥有宿主能力，不拥有桌宠领域逻辑：

- 窗口创建、显示、聚焦、拖拽、resize、透明、置顶、无边框等桌面窗口行为
- 前端可调用的 Tauri window / webview window 权限
- Rust 侧暴露给前端的原生命令
- 本机 asset protocol 的启用范围与安全边界
- 多窗口 label 与入口 URL 的稳定映射
- 系统菜单栏 / 系统托盘这类随应用进程存在的 recovery surface

它不负责：

- 决定桌宠当前行为、动作、节奏或情绪
- 拥有偏好设置、桌宠套组或 AI provider 配置
- 解释动作组、素材语义或 authoring 产品规则
- 把某个窗口的 UI 状态当成全局应用状态

## 事实来源

当前 Host Shell / Windowing 的事实来源分为五类。

### 1. Tauri 配置

- `src-tauri/tauri.conf.json`

该文件是主桌宠窗口默认桌面形态的最终配置来源：

- `decorations: false`
- `transparent: true`
- `alwaysOnTop: true`
- `resizable: true`
- `shadow: false`
- `visible: false`
- `skipTaskbar: true`（Windows / Linux 隐藏主桌宠窗口的任务栏图标；系统托盘仍提供恢复和退出入口）
- `width: 360`
- `height: 480`

#### 默认覆盖层与小窗回退

[ADR 0017](../KB/decisions/0017-webview-single-display-overlay.md) 与 [ZP-2026-0223](../tasks/done/ZP-2026-0223-default-webview-overlay.md) 确定 macOS Apple Silicon、Windows x64 的主 WebView 默认使用单屏工作区覆盖层。窗口按 `create: false` 延迟创建。`platform/windowing.rs` 创建 `main` 时调用 `platform/windowing/pet_overlay.rs` 决定模式并注入 `__zpetPetWindowMode`。覆盖层模块统一管理原生工作区、页面会话和租约看门狗。窗口铺满角色所在显示器的可用工作区，禁用原生边框缩放。宿主先启用整窗穿透，再显示窗口。浏览器预览和工具窗口没有该模式标记。

- 日常开发用 `npm run dev:pet`，隔离开发用 `npm run dev:pet:agent`。原 `dev:pet:agent:overlay` 仍可显式选择覆盖层。退出当前实例后，分别用 `npm run dev:pet:small`、`npm run dev:pet:agent:small` 启动小窗。直接启动可执行文件时设 `ZPET_PET_WINDOW_MODE=small-window` 回退，去掉变量重启即可恢复默认。DComp 伴随窗保留小窗宿主，NSH 独立试验不创建主 WebView，性能对照包沿用各自试验臂。
- `pet-overlay-placement.json` 记录显示器名称、物理原点和角色舞台在工作区内的逻辑坐标。没有该文件时，若小窗记录包含有效布局，读取其主体框原点换算落点。两个文件独立写入。优先恢复名称、原点匹配的显示器，否则回主屏。无匹配落点时角色在工作区下方居中。启动时无法取得有效工作区则使用小窗。
- `get_pet_overlay_work_area` / `sync_pet_overlay_work_area` 返回工作区逻辑坐标和比例，拖动跨屏按全局指针选屏。仅显示器、工作区或 DPI 变化时重写宿主矩形。同屏拖动、菜单、气泡和四角缩放使用页面内坐标，原生尺寸变化不触发小窗缩放纠正。
- 覆盖层命令限 `main` 当前页面会话。`renew_pet_overlay_input_lease` 在命中或手势期间开启交互。只有最近 500 ms 内有有效指针采样才按 500 ms 续租。宿主每 100 ms 检查，距最后一次续租超过 1.5 s 恢复穿透。重载使旧会话失效，失焦或隐藏取消手势，隐藏及聊天交接先恢复穿透。原生穿透切换失败时隐藏覆盖层，仍可从系统入口退出后用小窗重启。
- `src/pet-app/overlay-controller.ts` 管理页面侧的工作区、角色锚点、指针采样及租约续期。工作区同步串行进行，切屏时按新工作区重新计算拖动握持点。隐藏时暂停采样和续期，卸载时移除覆盖层监听、停止计时并释放租约，迟到的工作区结果不再修改舞台。
- 宿主只为非默认 identifier 的 debug 覆盖层注入开发夹具标记。Vite 开发页面凭此提供固定回复（Alt+Shift+R）、`VITE_ZPET_OVERLAY_IDLE_AB=1` 和 `VITE_ZPET_OVERLAY_LEASE_FREEZE_MS`，日常开发与 release 不启用这些夹具。

#### 小窗定位与尺寸

小窗默认隐藏启动。`pet-window-state.json` 同时保存绝对物理坐标 `position` 和可选 `placement` 元数据（v1）：所在显示器名称、屏幕范围、工作区、DPI scale factor、主体框底部中心在工作区内的相对位置，以及前端提供的窗口 / 主体逻辑布局。

恢复由 `src-tauri/src/commands/window/placement.rs` 统一计算：

- 原显示器的屏幕范围、工作区、DPI 与桌宠布局未变时，精确使用原坐标。窗口与工作区两方向至少重叠 `32` 物理像素即可，不要求透明窗口完全落屏内。
- 显示器环境或主体布局变化时，将保存的底部中心比例投影到目标工作区，减去当前布局的主体锚点偏移，再限制主体框在工作区内。主体大于工作区时保证覆盖可用区域，避免反向 clamp 或完全离屏。
- 显示器优先匹配名称与完整几何；名称唯一时允许尺寸 / DPI / 位置变化，同名时以几何消歧。原显示器断开或匹配仍有歧义时回主屏。名称不是硬件序列号，不承诺同名同尺寸显示器互换后的物理身份识别。
- 旧文件的 `{position}` 和旧偏好中的物理坐标仍可使用；完全离屏或首次启动时按原生主屏工作区居中。可选 placement 字段损坏、未知版本或参数无效时丢弃该扩展，保留可用的旧坐标。

Rust `setup` 只提前应用可解析的位置，不写回文件；旧记录在此阶段不依赖隐藏启动尺寸判定完整窗口可见性。前端 `window-layout-sync` 提供实际主体布局重新解析原始记录，完成首轮尺寸同步后应用位置、补全 / 更新元数据，最后显示窗口。启动中间的 move 事件不允许保存；`mountPetApp` 返回首轮布局完成的 Promise。`src/pet-app/resize-editor-handoff.ts` 管理独立缩放编辑窗的打开、预览握手、超时、取消及恢复，应用新大小时更新定位布局缓存。主体锚点使用稳定的 layout contract，不随动作帧或透明像素边界变化。

macOS 中窗口坐标使用窗口当前 DPI，而各显示器范围使用各自 DPI；混合缩放时不能直接比较这些物理矩形。捕获先统一到逻辑桌面空间选屏和计算比例，再把绝对位置规范为目标屏幕的物理坐标。恢复返回目标 scale factor，Rust setup 与前端首次定位均使用目标比例转换为逻辑位置，避免 Tauri 按启动窗口当前比例解释另一个显示器上的位置。Windows 继续使用统一的物理桌面坐标。

移动时即通过 `write_pet_window_state` 原子替换文件，不依赖退出回调。`npm run tauri dev` 重启和同一应用标识的普通启动使用同一个 app local data 文件；macOS 对应 `~/Library/Application Support/com.qzq.zpet/pet-window-state.json`。首次成功恢复旧坐标后补全 placement；回退到新环境后重新保存该环境的信息。实现与验收见 [ZP-2026-0056](../tasks/done/ZP-2026-0056-pet-window-hybrid-restore.md)。

`tauri.conf.json` 里的桌宠主窗口标为 `create: false`：窗口属性仍是事实来源，但由 `platform::windowing::create_deferred_windows` 在 setup 最前面按配置建立，隔离实例借此附加按 identifier 派生的 WebView 数据存储标识（ZP-2026-0181，见[用户 profile 存储](./state/user-profile-storage.done.md)）；新增配置窗口时保持这一约定。`tauri.conf.json` 中的 `360 × 480` 是隐藏启动尺寸，不是运行时主桌宠窗口尺寸事实。小窗运行时尺寸由前端 `src/pet-app/layout.ts` 的 layout contract 决定：scale 1 idle 默认使用 `36px` 四边 safe inset，窗口为 `392 × 512`；无原生扩窗能力的右键菜单 fallback 使用 `interactive-overlay`，保留 `72px` safe inset，窗口为 `464 × 584`；主窗口 resize chrome 使用 `resize-editing`，在 `72px` safe inset 外继续预留底部 resize control allowance。Host Shell 只执行前端传入的尺寸同步、锚点保持和位置保存，不自行推导这些模式。

小窗右键快捷控件的放置合同由 `src/pet-app/control-surface-menu.ts` 提供。它读取当前 sprite 可见边界，在轮廓左右布置动作圆钮；受显示器工作区限制时换侧或收纳控件，并将按钮与阴影范围合并为临时窗口画布。窗口同步保持主体框的屏幕锚点，显示控件前等待原生写入与 WebView viewport 确认。关闭时恢复普通合同，期间的临时 move 事件不保存为启动位置。菜单会话内的 frame 写入按顺序执行，防止较早的打开请求覆盖后来的关闭恢复。其屏幕坐标、DPI 和扩窗基础契约承接 [ZP-2026-0025](../tasks/done/ZP-2026-0025-context-menu-window-placement.md)，新版控件的实现与验收范围见 [ZP-2026-0211](../tasks/done/ZP-2026-0211-desktop-pet-context-controls.md)。

Windows 的 `main` 与 `pet-resize-editor` 是按原生逻辑像素布局的画布，必须满足 `CSS px × Tauri scaleFactor = physical px`。`src-tauri/src/platform/windows_webview.rs` 在页面开始加载时关闭这两个 WebView 的自动 rasterization scale 检测，按窗口 DPI 设置 `RasterizationScale`、把页面 zoom 设为 1；后续由原生 `ScaleFactorChanged` 事件更新。原因是 WebView2 的自动比例还包含 Windows 文本大小，例如 150% 显示缩放与 110% 文本大小会得到 DPR 1.65，导致鼠标命中偏移和菜单扩窗尺寸确认失败。禁用 zoom 快捷键或只重置页面 zoom 不能修复这种偏差。此策略仅适用于上述画布，控制台和聊天等文字表面继续消费系统辅助功能缩放；系统设置、用户 petScale 与 macOS 路径不变。接口依据：[Microsoft ICoreWebView2Controller3](https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2controller3)。

#### 隔离开发与试验入口

`npm run dev:pet:agent` 系列通过临时 Tauri config 覆盖 `identifier`、`devUrl` 和 `beforeDevCommand`。identifier 按 profile 与 checkout 路径生成，单实例锁、WebView 数据、AppLocalData、用户 profile 和凭据默认隔离，Vite 端口从 1421 起选择空闲值。普通与隔离入口都直接调用本地 Tauri CLI，避免 Ctrl+C 或终端关闭时留下脱链的 Cargo 或桌宠进程。隔离规则见[用户 profile 存储](./state/user-profile-storage.done.md)。

macOS 的 NSH 宿主试验同样是显式隔离路径。`npm run dev:pet:agent:nsh` 仅面向 Apple Silicon，传入 `nsh-pet-host` Cargo feature 和隔离 `com.qzq.zpet.nsh.*` identifier，并设置 `ZPET_NSH_PET_HOST=1`。feature 默认关闭，日常运行继续使用 Tauri `main` WebView；release 验证用 `npm run tauri:build:macos:nsh`，WebView 小窗 / 覆盖层对照包用 `npm run tauri:build:macos:nsh-comparison`。`src-tauri/src/lib.rs` 在隔离校验和用户 profile 登记后初始化原生视图，`src-tauri/src/platform/nsh_pet_surface.rs` 把 NSH `AppView` 放进透明 AppKit `NSPanel`，继续由 Tauri 的主事件循环承载且不创建 `main` WebView。原生桌宠的位置、透明命中、拖动、点击穿透、显隐及退出回收由该模块提供；`src-tauri/src/platform/windowing.rs` 把托盘显隐、同实例激活和聊天 handoff 的主宠物显隐路由到此 surface，控制台、聊天与快捷输入仍按原标签在首次请求时创建 WebView。安装与套组管理启动对账仍要求 `main` WebView，因此 NSH-only 模式跳过这些执行器，并拒绝消费二次实例安装唤醒；套组渲染、后台聊天动作和任务气泡仍未迁入原生 surface。

原生窗显示前先开启鼠标穿透。可见时由事件监听器和 60 Hz 计时器采样，是否捕获由 `src-tauri/src/platform/nsh_pet_input_gate.rs` 的输入闸门决定：只有 250 ms 内的新鲜命中样本能维持捕获，隐藏、退出或样本过期时释放；按住鼠标期间沿用上一次的捕获状态。`nsh-hit-watchdog` 线程只在面板捕获期间每 50 ms 检查一次，发现“仍在捕获但样本已过期”后向主线程投递释放并重启计时器，主线程 1 s 内未确认就以退出码 86 结束进程；指针不在角色上时该线程挂在条件变量上，不产生唤醒。贴图加载后 5 s 视图仍未就绪时，宿主隐藏原生窗并记录 `view-unready`。隐藏时恢复穿透、隐藏窗口、停用计时器并停止视图，退出时移除监听器并关闭窗口；关闭之后到达的回调由已停用的闸门丢弃。关闭最后一个工具窗不会结束进程：NSH 模式没有常驻 `main` 窗口，宿主拦下紧跟最后一个窗口销毁的那一次退出请求，托盘退出与 Cmd+Q 不变。`ZPET_NSH_HOST ` JSON 行写入 stdout，其中 `webviews` 是账本实数。

WebView 生命周期由 `src-tauri/src/platform/trial_host.rs` 的账本统计，事件源是 Tauri 每次挂载 WebView 后发出的 `tauri://webview-created` 和 `WindowEvent::Destroyed`，从进程启动累计创建、销毁与存活数。每个工具窗请求（`open_or_focus_tool_window` 入口）输出检查点，同时给出 Tauri 管理器登记数与 AppKit 视图树中实际的 WKWebView 数供交叉核对。账本与 stdin 试验控制（`ZPET_TRIAL_HOST_CONTROL=1`）只编译进带 `nsh-pet-host` 或 `idle-breathing-experiment` feature 的 macOS 试验构建，并要求 identifier 属于 `com.qzq.zpet.nsh.*` 或两个 WebView 试验包；NSH 试验构建始终启用账本，WebView 试验包另需 `ZPET_WEBVIEW_LEDGER=1`。日常构建不包含该模块。

未打包时贴图目录是平铺的，引擎却按 `asset:/@nsh-pet-spike/<文件>` 解析，所以开发回退路径把三张贴图复制到进程级临时目录的 `@nsh-pet-spike/` 下；release 包继续使用 `Contents/Resources/nsh/assets`。故障注入入口是 `ZPET_NSH_FAULT`（`view-init`、`assets-missing`、`hit-stall`、`hit-stall-blocked`、`late-callback`），`ZPET_IDLE_BREATHING_MODE` 带 `-nohit` 后缀是关闭命中轮询的诊断臂，只用于成本归因；后缀不改变原型库的静止判断，就绪事件用 `frozen` 和 `hitUpdates` 报告两者，采样器据此核对每个臂的前提。复现命令、恢复时延与验收边界见 [ZP-2026-0215](../tasks/done/ZP-2026-0215-nsh-readiness-and-cost-check.md)，实验设计沿用 [ZP-2026-0214.2](../tasks/done/ZP-2026-0214.2-nsh-tauri-host-integration.md)。

`tauri.conf.json` 也定义构建接缝：开发时运行 `npm run dev` 并指向 `http://127.0.0.1:1420`（显式 IPv4 回环，避免 Node 将 `localhost` 解析为 `::1` 时 Tauri CLI 探测不到 dev server），生产构建从 `../dist` 读取前端产物。`vite.config.ts` 用两层配置防止 Tauri 子窗口（console/chat）因 Vite 依赖优化而停在空白页（2026-09-18 与 2026-09-25 两次复发后定案）：其一，`optimizeDeps.force` 让 dev server 每次启动重建优化依赖，清掉上一次会话的过期缓存；其二，`optimizeDeps.include` 预打包全部子窗口运行时裸依赖——动态 `import("markdown-it")` 形式的依赖不进入初始扫描，后开的视图会在运行中触发 re-optimize 并滚动相关依赖的 `?v=` hash，仍持有旧 URL 的 WebView 收到 504 outdated-dep 后动态 import 失败，视图挂载中断即白屏。这两项必须放在 Vite 根配置，不能嵌套进 `server`（2026-10-02 在 ZP-2026-0097 验收中发现并修正）。`optimizeDeps.entries` 固定 `index.html`，避免默认 HTML 扫描进入 `local/reference` 或临时 QA 页；watch 同时忽略 `local/reference`。配置测试读取 Vite 最终 `resolveConfig` 结果，防止只检查 helper 返回值却未真正生效。新增带裸依赖的动态导入时应同步补进该清单（`src/vite-config.test.ts` 有关键项断言）。HMR WebSocket 不配置独立端口，必须挂在 dev server 自身端口（1420）上：指向无监听者的独立端口会切断所有 WebView 的 HMR 连接，vite 无法送达修复过期依赖所需的 full-reload，白屏因此无法自愈。dev server 被强杀会在 `node_modules/.vite/` 留下无 `_metadata.json` 的 `deps_temp_*` 孤儿目录，vite 不会自动清理，堆积后可手动删除。

上面两层防护覆盖"vite 存活但依赖缓存过期"；第三种白屏形态是 `tauri dev` 进程链意外终结（Ctrl+C 清理不彻底、终端被关闭）后 z-pet 本体作为孤儿进程存活：主窗口页面早已加载完成仍然正常，后开的子窗口重新请求 devUrl 失败即整窗空白，且页面 JS 未执行、诊断无法上报（2026-09-27 取证：孤儿实例 PPID=1、devUrl 端口无监听、renderer 诊断事件断流）。`src-tauri/src/platform/dev_server_watchdog.rs` 的看门狗在 dev 构建（嵌入 config 的 `build.dev_url` 为 http/https 时）按周期探测 devUrl 端口，持续不可达达阈值后写入 `dev-server-watchdog` 诊断事件并自动退出：孤儿进程（Unix PPID==1，仅作辅助信号）用短阈值（默认 10s），其余用宽阈值（默认 30s，默认探测周期 5s）以容纳 vite 配置变更自动重启的短暂不可达窗口。宿主链死亡但 vite 仍存活的实例探测成功、不会退出。阈值可用 `ZPET_DEV_WATCHDOG_{PROBE_INTERVAL,EXIT_AFTER,ORPHAN_EXIT_AFTER}_MS` 覆盖，`ZPET_DEV_WATCHDOG_DISABLED=1` 可整体禁用；生产构建与 packaged origin E2E 的嵌入 config 无 devUrl，看门狗直接跳过，行为不受影响。

开发版白屏若伴随模块加载异常，可以按时间将窗口异常与 Vite 的模块失败响应对照。日志位置和字段见[开发环境模块加载日志](./local-diagnostics.done.md#开发环境模块加载日志)。

从仓库根启动、只通过 `ssrLoadModule` 执行代码的测试实例可设置 `optimizeDeps: { noDiscovery: true }`，避免并行运行时使开发实例的 `node_modules/.vite/deps` 缓存失效。ZIP64 回归用例采用此配置。[Windows 实机验收](../tasks/done/ZP-2026-0234-pet-hover-quick-actions.md#2027-01-01-windows-实机验收)

应用在 `src-tauri/src/lib.rs` 把 `tauri-plugin-single-instance` 注册为第一个插件，重复启动通过既有 `ShowPet` 恢复当前 Presence：桌面态显示主窗口，聊天停靠态展开并聚焦聊天窗口，第二进程退出。插件按应用 identifier 区分实例；开发版与安装版使用相同 identifier 时也互斥。Windows 的 `platform/single_instance.rs` 额外用启动 mutex 串行化 `Builder::build()`，关闭插件 2.4.5 在 mutex 已存在、IPC 窗口尚未创建时放行第二实例的竞争窗口；持锁进程退出后允许恢复，超时或 API 失败时拒绝继续启动。Ready 前收到的激活请求先合并排队，状态初始化完成后再分派，后续请求回到主线程执行。

`--check-pi-runtime` 在 `main.rs` 中先于 Tauri 启动处理，可在主应用运行时独立执行。`--export-profile` / `--restore-profile`（ZP-2026-0181）同样先于 Tauri 启动处理、不走单实例握手：导出可在运行时读取，恢复必须在应用退出后进行。Windows CI 用 `ops/pi/tauri.windows-ci.conf.json` 只覆盖产品名、主程序名与 identifier，继承生产资源、sidecar 和 NSIS 设置；安装检查使用独立的 `com.qzq.zpet.ci` Known Folders、注册表与进程范围，不能用 APPDATA 环境变量冒充 Windows 数据隔离。自动 Windows CI 已于 2026-09-22 随自托管 runner 下线停用，Gitea 工作流于 2026-12-07 移除；受控环境的手工构建与验收按[发行清单](../ops/release-checklist.md)执行。

Windows x64 安装包使用 `src-tauri/windows/installer.nsi`。手动重装同版本或升级时，安装器跳过维护页并复用已登记的安装目录。降级仍由维护页和 `allowDowngrades` 控制，旧 WiX MSI 则继续走 Windows Installer 卸载路径。应用内更新使用 Tauri updater 的 `passive` 模式执行 NSIS 并重新启动应用。[发行验收清单](../ops/release-checklist.md#客户端和真实包验收)

### 2. Capability 权限

`src-tauri/capabilities/` 按正式窗口分配 local-only 权限，不使用 `core:default`、`opener:default`、窗口 wildcard 或 remote origins。`default.json` 只匹配 `main`；其他表面各有一个单窗口 profile，Windows caption 权限作为按平台附加的公共层。

| 窗口 | Capability | 当前权限消费者 |
| --- | --- | --- |
| `main` | `default.json` | 桌宠 click-through、置顶、移动 / 尺寸、拖拽 / resize、窗口查询与工具窗口创建；不授予 store、dialog 或 opener |
| `pet-console` | `pet-console.json` | suite / backup open/save dialogs；许可证文件 reveal、AI 服务文档的 https open-url（scope 限 `https://*`）与资源路径解析；聊天 / 图库窗口创建及既有窗口 title/min-size 调整 |
| `pet-chat` | `pet-chat.json` | 附件 / app-tool open dialog、聊天 handoff、空间 / 控制台 launcher 与空间 unminimize；不授予 save dialog 或 opener |
| `pet-quick-input` | `pet-quick-input.json` | 快速输入 show/hide/focus、聊天 / 控制台 launcher 与 handoff；不授予 dialog/opener |
| `pet-resize-editor` | `pet-resize-editor.json` | resize handoff 的 event 生命周期、overlay outer-position / click-through / drag / close；不授予创建窗口、store、dialog/opener |
| `pet-gallery-preview` | `pet-gallery-preview.json` | preferences 订阅与窗口 chrome；不授予创建窗口、store、dialog/opener |
| `pet-story` | `pet-story.json` | 故事窗口 show/focus 与控制台 launcher；产品入口仍受 Story feature policy 控制 |
| `pet-lab` | `pet-lab.json` | standalone lab 参考素材 open dialog 与窗口 chrome；日常 Lab launcher 仍复用 `pet-console` |
| `pet-assistant-space` | `assistant-space.json` | preferences 订阅、空间窗口 title / drag / close；不授予创建窗口、store、dialog/opener |

AI 设置的固定路径读写命令由应用 IPC 策略授权，使用方为 `main`、`pet-console`、`pet-chat`、`pet-quick-input` 和 `pet-story`。现有 store 插件权限保留供窗口权限探针验证。

事件订阅同时保留 `core:event:allow-listen` 和 `allow-unlisten`。跨窗口 `.emit()` 使用 `allow-emit-to`。`WebviewWindow.getByLabel()` 经 `window|get_all_windows`，因此 launcher 保留 `allow-get-all-windows`。旧 `pet-assets` event-only capability 已合并到各自 profile，空间 launcher 的 unminimize 已归并到 chat profile。

`opener:allow-open-url` 与 `reveal-item-in-dir` 的授权方式不同：插件对 `open_url` 命令校验 URL scope，只声明命令而不给匹配 scope 会在运行期返回 `ForbiddenUrl`。控制台因此用 `{ "identifier": "opener:allow-open-url", "allow": [{ "url": "https://*" }] }` 限定，只允许 https 文档链接经系统浏览器打开，不放开 `http:`、`mailto:` 或 `tel:`。

`withGlobalTauri` 已关闭。前端 API 均经 `@tauri-apps/*` package imports 使用；运行环境检测依赖始终注入的 `__TAURI_INTERNALS__`，遗留 `__TAURI__` presence fallback 不调用该 namespace 的方法。`src/tauri-capabilities.test.ts` 校验正式窗口覆盖、未知窗口拒绝、live store 消费者、dialog / reveal 隔离、open-url 的 https scope、event 清理和 Windows chrome 组合权限。

`ops:ai-persistence-e2e` / `ops:ai-release-e2e` 把 AI fixture 挂在 `main`，通过临时 `--config` overlay 为该标签添加仅测试的 store load/reload/get/set/save；正式 profile 不添加这些权限，也不修改 `tauri.conf.json`。`ops:ipc-policy-e2e` 使用独立 identifier / HOME 和 `ZPET_IPC_POLICY_E2E` 导航，真实创建全部正式工具标签与未授权标签，验证 presence show/menu、chat 定向认证交接、未选中 suite 路径及未知窗口 exit/window/store 拒绝。fixture overlay 仅为明确列出的探针标签添加 `event:emit-to` 报告通道，没有 wildcard 或应用 command 授权。

新增窗口 label 或窗口 API 时，必须同步检查对应 profile 和消费者矩阵；不能只改前端窗口创建代码。能力范围变更应在 PR 中明示并由维护者确认后合并。

### 3. 前端窗口控制器与多窗口入口

- `src/shell/pet-window.ts`
- `src/shell/pet-console-window.ts`
- `src/shell/pet-chat-window.ts`
- `src/shell/pet-lab-window.ts`
- `src/shell/pet-gallery-preview-window.ts`

`src/shell/pet-window.ts` 是主桌宠窗口的前端控制器，负责把 Tauri window API 收口成应用可消费的接口，包括：

- 切换 click-through / interactive 状态
- 聚焦主窗口
- 启动窗口拖拽与 resize 拖拽
- 同步窗口尺寸，并按底部中心、中心、自定义点或命名锚点保持视觉位置
- 设置与读取窗口位置、读取窗口尺寸、光标位置与 scale factor
- 监听 focus、move、resize 与 scale factor 变化
- 监听 shell 可见性变化，并把 `z-pet://presence/visibility-changed` 归一为 `onVisibilityChanged(visible)`，供装配层暂停或恢复 runtime rendering activity
- 通过 `exit_app` 退出应用
- 显示隐藏启动的主窗口
- 通过 `read_pet_window_state` / `write_pet_window_state` 读取和写入 shell 层主窗口坐标状态

WebView 主桌宠仍通过整窗 `setIgnoreCursorEvents` 切换交互性，不是原生逐像素窗口。2026-09-26 起 runtime 以当前可见素材 alpha 和实时几何决定命中：读取失败保守穿透、pointermove 即时刷新、全局光标轮询在穿透后重新捕获主体（覆盖层 25 ms，小窗 100 ms），所有异步原生写入按请求代次防止旧状态覆盖。同步 DOM click guard 只阻止透明点触发反馈，不能把已截获的系统点击重放给后层窗口；详细契约见 [Pet Runtime](./runtime/pet-runtime.done.md#webview-透明像素命中与输入同步)。此轮不改变 DComp 原生表面或 `.zpet` 资产格式。

主窗口 resize / scale factor change 回调只表达宿主窗口观察到的运行时事实。它们可以触发当前 effective scale 重新应用、resize 草稿预览更新、视觉几何刷新或窗口尺寸纠偏，但不能把观察到的窗口尺寸或屏幕约束值直接持久化为 `PetPreferences.petScale`。桌宠大小配置的保存资格属于 App State / Preferences 的 configured scale 写入入口，只有用户明确保存 resize 或控制台明确保存大小设置时才写入。

小窗尺寸同步须保留前端传入的 layout mode 语义。普通 idle 尺寸收缩是长期透明合成面积优化；打开右键菜单、本地 settings panel 或 resize chrome 时可以临时扩窗，避免 Web 浮层被透明窗口边界裁切。scale factor change、native resize echo 和离屏 fallback 都应使用对应模式的 layout contract 计算锚点，而不是假设单一全局 safe inset。

`src/shell/pet-console-window.ts`、`src/shell/pet-chat-window.ts` 和 `src/shell/pet-gallery-preview-window.ts` 负责创建或聚焦独立窗口。它们应只处理窗口 label、URL、尺寸、装饰、聚焦与浏览器 fallback，不应承接对应窗口内部的业务状态。聊天窗口存在前端 helper 与 Rust 系统级入口两条创建链路；`src/shell/pet-chat-window.ts` 与 `src-tauri/src/platform/windowing.rs` 中 `ToolWindowKind::Chat` 的 label、入口 URL、默认尺寸、最小 / 最大尺寸、overlay titlebar 与交通灯位置必须保持等价。

`src/shell/pet-lab-window.ts` 是实验室入口的兼容 helper。当前没有用户可见入口调用它；如果历史代码仍调用该 helper，也只会打开默认控制台。历史 `section=lab` 不再是控制台有效产品 section，会回落到默认控制台 section。独立 `?view=lab` 可继续作为浏览器 / 开发 fallback 使用，但默认产品入口不应再新增或恢复独立 Lab 窗口 label，也不应重新把 Lab 接入右键菜单、聊天态菜单或控制台侧边栏。

`src/shell/pet-chat-handoff.ts` 持有 `main` 与 `pet-chat` 的可见性交接，状态为 `desktop`、`chatDocking`、`chatDocked` 或 `chatUndocking`。首次打开后等待聊天舞台返回匹配的 `companion-stage-ready`，随后隐藏主桌宠。重开已收起的聊天时先等待舞台就绪，再隐藏主桌宠并显示聊天窗口，失败或超时仍可打开聊天。菜单栏或托盘入口由原生宿主执行同样的就绪交接。进入 `chatDocking` 前记录主桌宠桌面态 frame snapshot，回到桌面时按该快照恢复主窗的位置与尺寸。收起聊天、舞台失败、ready 超时、真实窗口销毁或交接失败都走主窗恢复规则。该 controller 管理窗口可见性与低敏诊断。[聊天轮次与表现交接](./ai/companion-chat-framework.done.md)

完整聊天的关闭请求收起并保留 `pet-chat` WebView。收起、重开、窗口销毁与重建期间，已受理轮次继续由应用进程执行。聊天收起后，`main` 聚合活动会话的 Presence。窗口重新显示后，聊天舞台呈现当前查看会话的状态。宿主发送带递增版本号的认证可见性事件，聊天只采用最新状态。支持后台调度配置的 WebView 使用禁用节流设置。系统入口按 `pet-chat` 是否可见判断用户当前处于哪个表面。宿主轮次的停止、删除及进程退出恢复见[会话执行生命周期](./ai/conversation-execution-lifecycle.done.md)。

聊天内 companion stage 的 shell 职责只到 ready / failed / closing handoff、presence command 和恢复为止。它不是窗口级 recovery surface，也不拥有舞台专属动作集、控制台导航或桌宠配置入口；但作为同一只当前桌宠的 `chatDocked` Presence，它可以承接桌宠本体右键菜单、打开同一菜单的舞台常驻入口按钮和触摸反馈。主桌宠找回和全局恢复仍由系统级常驻入口、桌宠本体右键菜单与独立控制台承接。

控制台和聊天这类长期工具窗口按平台选择 chrome。macOS 保留原生装饰和交通灯按钮，使用 `titleBarStyle: "overlay"`、`hiddenTitle: true` 和固定 `trafficLightPosition`；图库预览继续使用既有 macOS 原生标题栏。Windows 使用 `decorations: false`、原生 shadow / resize 和与应用表面同色的定制顶栏。前端 `src/shell/window-chrome-policy.ts` 是聊天、控制台、异闻簿、助手空间和图库预览 helper 的统一策略入口；Rust `ToolWindowKind::Chat / Console` 使用同一平台决策，`apply_platform_tool_window_style` 仅在 macOS 应用 overlay 参数。Windows 可调整工具窗口不设原生最大尺寸约束，紧凑初始尺寸上限不限制最大化。

所有 WebView 都关闭 Tauri 原生 drag-drop handler，页内 HTML5 拖放（如 AI 设置模型池排序）才能收到 `dragover` / `drop`：该 handler 默认启用并接管整段拖放会话（回调无条件返回 true，wry 不回退到 WKWebView / WebView2 原生处理）。同一事实落在三处——主窗口 `tauri.conf.json` 的 `dragDropEnabled: false`、`platform/windowing.rs` `build_tool_window` 的 `disable_drag_drop_handler()`、页面自建窗口展开 `window-chrome-policy.ts` 的 `HTML5_DRAG_DROP_WEBVIEW_OPTIONS`；同一个控制台 / 聊天窗口可能由托盘菜单（Rust）或页面创建，三处必须同时保持，由 `src/tauri-config.test.ts` 守护。前端不消费 `tauri://drag-*` 事件；关闭 handler 后外部文件拖入回落 WebView 默认行为，由 `src/main.ts` 挂载的 `src/shell/external-file-drop-guard.ts` 拦截，防止 Chromium 系把 WebView 导航到被拖入的 `file://`（原生 `<input type="file">` 的拖入赋值不拦）。

`src/main.ts` 在页面挂载前调用 `src/shell/windows-window-chrome.ts`，顶栏作为 `#app` 的兄弟节点存活，页面重渲染不替换它。`src/styles/window-chrome.css` 统一保留 40px 顶栏高度及右侧 138px caption 安全区；现有侧栏 / 新建 / 蓝图工具保留原事件归属，仅通过 CSS 对齐到顶栏。最小化、最大化 / 还原、关闭调用当前 Tauri window，关闭使用 `close()` 保留既有 close-request、聊天 handoff 和未保存工作处理；异步 resize / focus 状态回写图标和失焦样式，卸载清理监听。主桌宠、缩放编辑器、快捷输入不挂此顶栏。浏览器默认不模拟桌面外壳，开发预览可追加 `windowChrome=windows`，窗口按钮禁用。

`src-tauri/capabilities/windows-tool-chrome.json` 仅对 Windows 的 `pet-chat`、`pet-console`、`pet-story`、`pet-assistant-space`、`pet-gallery-preview`、`pet-lab` 增加 minimize、toggle-maximize、is-maximized、is-focused；沿用既有 close、start-dragging、core/event 权限，不授予远程页面或主桌宠新权限。此能力范围变更随 PR 明示并由维护者确认后合并。

Tauri 2.10.3 / Tao 0.34.8 的无装饰窗口仍走原生边缘 resize、标题区拖动和最大化工作区路径；HTML 的 `data-tauri-drag-region` 触发拖动与双击最大化，交互按钮必须退出该区域。自绘最大化按钮没有 `HTMAXBUTTON` 原生命中区，因此当前不支持悬停弹出 Snap Layout 菜单。Win+Z、拖拽吸附和跨显示器 DPI 属于单独的系统行为验收项，不能因浏览器预览通过就宣称全部支持。依据与实测范围见 [ZP-2026-0095](../tasks/done/ZP-2026-0095-windows-custom-titlebar.md)。

### 4. 系统级常驻入口

系统级常驻入口是 Host Shell 的 recovery surface：macOS 对应菜单栏状态图标，Windows 对应系统托盘图标。它解决的是“用户现在看不到主桌宠窗口，但仍要找回或退出应用”的场景，而不是补一个更小的控制台。

2026-10-22 起托盘图标按平台分叉。macOS 以 `icon_as_template(true)` 注册，模板图只取 alpha 通道，而应用图标是一块白色 squircle 底板（1024 画布内 824），直接复用会在菜单栏画出实心圆角方块；因此 macOS 改用 `src-tauri/icons/tray-icon.png` 这份单色字形（去掉内层电视框，保留双层猫耳、眼睛与猫嘴）。Windows / Linux 不做模板化，继续沿用应用图标。`platform/tray.rs` 的 `tray_template_icon()` 只在 macOS 返回该字形，解码失败时回落到 `default_window_icon()`；为此 `tauri` 依赖新增 `image-png` 特性。字形取舍与重建方式见 [design/app-icon.md](../design/app-icon.md)。

该入口的长期职责只包含少量全局窗口动作：

- 显示 / 隐藏主桌宠窗口；原生菜单按主窗口当前状态合并为单个 `显示桌宠` 或 `隐藏桌宠` 项，主窗口不可用时该项置灰
- 打开 / 聚焦 AI 聊天窗口；原生菜单固定显示 `打开聊天窗口`，如果 `pet-chat` 已存在则显示并聚焦既有窗口
- 打开 / 聚焦控制台。新窗口进入「通用」，已有窗口保留当前页
- 检查更新或打开更新详情。可用新版和待重启时菜单项带版本号，发现未查看的新版时图标右上角带点
- 显式退出应用

**应用更新。** macOS Apple Silicon 和 Windows x64 发行版由 `commands/app_update.rs` 统一调度。默认开启，启动或重新开启后约 30 秒首检，每轮结束后等待 12 小时。控制台关闭时照常检查。关闭开关会取消后台检查，手动检查可以单独进行。并发检查共用一次请求，已发现的版本在后台复查失败时保留，成功确认无更新时撤回。下载优先于复查，待安装的包保留到用户选择重启。开发模式和浏览器预览与真实更新源隔离。

`commands/app_update/notices.rs` 将每个版本的已展示、已查看记录原子写入 AppLocalData 下的 `app-update-notices.json`。主窗先订阅 `app-update-notice-state` 再发 `app-update-notice` 同步，实际展示后回报 `shown`。详情在可见控制台展示后回报 `viewed`，开始下载也视为已查看。宿主核对当前版本后清除图标标记。控制台先订阅 `app-update-snapshot` 再读取完整快照，较晚返回的初始读取让位于实时状态。检查、下载、安装和偏好命令只允许 `pet-console` 调用。

桌宠「查看」通过 `pet-console:open-app-update` 与原生菜单共用 `ToolWindowKind::AppUpdate`。新窗用 `?view=console&section=app-update`，已有窗先恢复最小化、显示并聚焦，再投递 `pet-console:navigate-section`。控制台注册监听后发 `pet-console:navigation-ready`，宿主在此之前保留最后一次更新导航，窗口销毁时清除。详情叠加在当前工作区上。[桌宠提醒](../design/desktop-pet-ui-design.md#应用更新提醒) · [控制台交互](../design/control-console-ui-design.md#应用更新入口)

系统级常驻入口不承载 provider 表单、模型切换、动作编辑、套组管理或其它需要停留比较的设置内容；这些仍归独立控制台和对应产品表面承接。它也不复用主桌宠窗口的自定义右键菜单 DOM / CSS primitive：菜单栏 / 托盘菜单是原生菜单，主桌宠右键菜单是桌宠附近的 Web UI 浮层。

全局快捷键同属系统级 recovery surface 的轻量输入来源。「通用」页提供快捷输入和桌宠显隐的改键入口，宿主负责注册、记录注册状态并分发动作。桌宠显隐默认组合在 macOS 为 `Cmd+Option+P`，在 Windows / Linux 为 `Ctrl+Alt+P`。它读取 Rust 侧 `PetPresenceSnapshot`，并通过 `ShellPresenceAction::ShowPet` / `ShellPresenceAction::HidePet` 分派。[快捷键偏好](./state/preferences-state.done.md#当前包含什么)

2026-09-25 起另注册快捷输入快捷键（ZP-2026-0076 Wave 2，`platform/shortcuts.rs` `QUICK_INPUT_SHORTCUT`；不复用 Presence 切换组合，也不占用 `Command+Space`）：macOS / Linux 为 `CommandOrControl+Shift+Space`（macOS 即 `Cmd+Shift+Space`），2026-12-04 起 Windows 为 `Ctrl+Alt+Space`。Windows 改键原因：中文等输入法环境默认以 `Ctrl+Shift` 切换输入法，系统在该修饰键组合按下的瞬间完成切换，`RegisterHotKey` 拦不住，`Ctrl+Shift+Space` 每次唤起都会切走输入法；`Alt+Space` 会与部分软件自身的快捷键冲突，不用作全局触发器。macOS 组合 2026-09-26 已由用户在真实 Tauri 运行态验收；Windows 新组合 2026-12-04 在隔离 dev 实例（WebView 模式）验证了注册成功、向快捷键窗口投递 `WM_HOTKEY` 后打开 `pet-quick-input`，物理按键下的输入法表现留待日常使用确认。完整聊天窗口 `pet-chat` 可见时，快捷键聚焦该窗口并发送 `z-pet://chat/focus-composer` 让 composer 接管输入焦点。完整聊天尚未创建或已收起时，打开或聚焦 `pet-quick-input` 轻量输入窗口（`ToolWindowKind::QuickInput`：480×200 固定尺寸、无边框、置顶、跳过任务栏，不执行聊天 companion handoff，主桌宠保持桌面可见）。快捷输入卡片使用 Tauri `data-tauri-drag-region` 提供窗口拖动区域，关闭按钮独立响应点击；对应窗口能力授予 `core:window:allow-start-dragging`。2026-09-26 起该窗口改为透明且关闭原生阴影（`transparent: true`、`shadow: false`，`ToolWindowConfig` 新增 `shadow` 字段；原生阴影会描出整个透明矩形，圆角卡片与柔和投影改由前端 `.quick-input-surface` 承接，透明呈现已随 ZP-2026-0076 验收确认）。两个快捷键注册失败都写入低敏 native diagnostics（`system-presence-shortcut-register` / `quick-input-shortcut-register`），宿主继续启动，控制台相应设置行可读取失败状态。

常驻入口必须能够在主窗口隐藏、被聊天 companion stage handoff 隐藏、或尚未完成首屏显示时工作。因此托盘 / 菜单栏动作优先在 Rust setup 附近注册，并走 Rust native window helper 创建或聚焦 `main`、`pet-chat` 与 `pet-console`。不要让 recovery surface 依赖一个可能正不可见、未加载或已销毁的 WebView 来转发事件。

Windows DComp 原生桌宠表面当前是 dev 限定的伴随诊断窗（spike）：仅 Windows 小窗 dev 构建经 `VITE_ZPET_NATIVE_SURFACE_SPIKE=dcomp` 或 `?nativePetSurface=dcomp` 开启，生产构建不启用；WebView 主窗口保持可见，继续承载运行时、菜单、聊天与控制台语义，DComp 表面只负责原生可见像素与直接输入。`src-tauri/src/platform/windowing.rs` 的 `show_main_pet_window` / `hide_main_pet_window` 与聊天 handoff 隐藏路径都会同步该原生窗口可见性（`sync_native_pet_dcomp_surface_with_pet_visibility`）；`is_native_pet_dcomp_surface_open()` 守卫保证 spike 未开启或非 Windows 平台下为空操作，托盘、全局快捷键与聊天 handoff 因此不会只隐藏 WebView 主窗口而留下原生窗口。右键固定打开 / 聚焦 `pet-console`；resize 继续走独立 resize editor，不在 native surface 内嵌完整编辑 UI。相关命令收口在 `src-tauri/src/commands/native_pet_surface.rs`（open / close / show / hide / zorder / snapshot，以及仅 debug build 且 `ZPET_DCOMP_DEVICE_LOSS_SMOKE=1` 时可用的设备丢失注入），表面实现位于 `src-tauri/src/platform/native_pet_dcomp_surface.rs`（DirectComposition visual、source / target surface 翻牌、基于物理像素 alpha 的命中测试、DPI 感知坐标换算与 `GetMessagePos` 幂等拖拽定位）。

隐藏 / 显示当前桌宠 Presence 时，Host Shell 需要保存最小可见性意图：`visible`、`hidden-by-user`、`hidden-by-chat-handoff`。用户通过系统级入口显式隐藏时写入 `hidden-by-user`；用户显式显示时按当前 active presence 处理。聊天 handoff 只能写入和恢复 `hidden-by-chat-handoff`，不得覆盖用户显式隐藏。

Rust 侧的低敏 `PetPresenceSnapshot` 是系统入口当前可见性判断的事实摘要，包含 `activePresence`、`visibilityReason`、`mainWindowVisible`、`chatWindowOpen` 与 `chatPresenceFolded`。当 `pet-chat` 打开且 reason 表达聊天 handoff 或用户折叠聊天态时，active presence 为 `chatDocked`，系统入口的 `显示桌宠` / `隐藏桌宠` 不直接 show / hide `main`，而是向 `pet-chat` 发出 `z-pet://presence/command`，由聊天窗口展开或折叠 companion stage。只有聊天态不可用、窗口已关闭或恢复失败时，系统入口才回退到桌面主窗口。

每次 Rust 侧 `PetVisibilityReason` 更新都会广播 `z-pet://presence/visibility-changed`，payload 包含 reason 与归一化 `visible` 布尔值。这个事件是主桌宠渲染活动的 shell-level 事实来源，用于覆盖原生 `window.hide()`、系统托盘和全局快捷键这类不一定触发页面 `visibilitychange` 的路径。前端 `src/shell/pet-window.ts` 同时在本窗口直接 show / hide 时发出同名 fallback DOM 事件，保证前端发起的 transient hide / show 也能立即同步到 runtime；runtime 只据此暂停或恢复基础 idle frame，不把它解释成新的桌宠行为状态。

### 5. Rust 原生命令与本机资源边界

- `src-tauri/src/commands/window.rs`
- `src-tauri/src/commands/presence.rs`
- `src-tauri/src/commands/native_pet_surface.rs`
- `src-tauri/src/platform/tray.rs`
- `src-tauri/src/platform/windowing.rs`
- `src-tauri/src/platform/native_pet_dcomp_surface.rs`
- `src-tauri/src/lib.rs`

Rust 层注册前端可调用命令。与 Host Shell / Windowing 直接相关的命令包括：

- `cursor_position`：读取宿主光标位置，供前端窗口控制与交互几何使用
- `activate_native_app`：在 macOS 上激活原生应用
- `exit_app`：由前端窗口控制器触发应用退出
- `read_pet_window_state` / `write_pet_window_state`：读写 app local data 中的主桌宠窗口坐标状态
- `read_performance_power_mode_override`：读取进程环境变量中的本次启动诊断性能模式 override，供 Windows production 测量临时进入低功耗 profile；该命令不写入用户偏好，也不改变主窗口入口 URL 或窗口恢复流程
- `read_pet_visibility_reason` / `write_pet_visibility_reason` / `mark_pet_hidden_by_chat_handoff` / `clear_pet_chat_handoff_visibility_reason`：读写 shell 层主桌宠可见性意图，供系统级入口与聊天 handoff 共享
- `read_pet_presence_snapshot`：读取 shell 层低敏 presence fact，供前端诊断、未来 unified presence controller 和系统入口语义对齐使用
- [主窗初始化](../../src-tauri/src/platform/windowing/pet_overlay.rs) 只向主 WebView 注入布尔值 `__zpetOrdinaryLaunch`。除 Finder 进程序号外的启动参数、开发入口直接打开聊天、存在完整或部分 profile 的恢复回执、无法确认恢复状态时均跳过自动见面。参数和路径留在宿主。主窗还要取得[偏好的单次资格](./state/preferences-state.done.md#初次见面资格)。
- [主动重看](../../src/shell/pet-first-meeting.ts)由 `pet-console` 向 `main` 定向发送 `z-pet://first-meeting/replay`。主窗检查立绘、可见性和输入占用等条件。macOS 上控制台完全遮挡小窗时，宿主窗口仍可见，WKWebView 却可能报告 `document.hidden`。此时主动重看会聚焦主窗，最多等 2 秒让页面恢复可见，再复核占用和请求时限。主窗按请求 ID 回传 `replay-result`。控制台仅在收到本次开始回执后调用当前窗口的 `close()`。拒绝或 5 秒内未收到回执会在原页提示，切走页面取消等待。
- `open_pet_quick_input_surface` 仅允许 `main` 调用。使用异步 Tauri 命令，让 Windows 首次创建 WebView2 时能继续处理窗口事件，避免同步 IPC 卡住。悬停入口和全局快捷键经 [quick_input.rs](../../src-tauri/src/platform/windowing/quick_input.rs) 打开或聚焦快捷窗，完整聊天可见时聚焦聊天输入框。[Windows 首次建窗实测](../material/reports/pet-action-lines-and-interaction-2026-12-30.md#windows-yoga-实机验收)
- 初次见面仅由 `main` 携请求 ID、套组 ID 和摸头台词解锁标记打开，也由它调用 `cancel_first_meeting_input` 按原请求取消。宿主在 `PetVisibilityState` 内存中按版本串行处理打开与收窗。全局快捷键和其他普通打开立即接管，打开完整聊天、隐藏角色或主窗取消时清除原体验请求。迟到的关闭只能作用于对应版本。
- 只有 `pet-quick-input` 能调用 `read_quick_input_intent` 和 `close_quick_input_intent`。[快捷窗](../../src/bootstrap/quick-input-view.ts) 先订阅变更通知再读宿主快照，复用时重新核对，确认前锁住发送。预设对白使用独立控件，真实输入节点与各套组草稿留在内存中。宿主按版本和可选项核对收起请求，成功后向 `main` 定向发送签名的 `z-pet://quick-input/first-meeting-result`，携带请求 ID、套组 ID 及选项 ID，取消时选项为 `null`。用户收窗失败保留选择可重试。主窗还会复查快捷窗及完整聊天的可见性，再决定是否接话。

小窗模式下，Rust `setup` 会在应用启动时读取主窗口坐标状态，并在主窗口显示前设置窗口位置。前端仍会把旧 `localAppState.petWindowPosition` 坐标交给 native resolver 兼容并补全 placement，但启动恢复优先以 shell 状态为准；旧坐标没有原屏幕与 DPI 元数据，跨混合缩放屏幕的首次升级只能尽力恢复。

Rust `setup` 也是系统级常驻入口的注册位置。tray / menu item id 应使用稳定英文 id，例如 `show-pet`、`hide-pet`、`open-chat`、`open-console`、`open-ai-settings` 和 `quit`；这些 id 与用户可见中文菜单文案分离，避免后续 copy 调整影响动作分派。用户可见菜单中 `show-pet` 与 `hide-pet` 互斥显示：当前 active presence 可见时显示 `隐藏桌宠`，当前 active presence 被用户隐藏 / 折叠时显示 `显示桌宠`，主窗口对象不可用且聊天态也不可用时保留对应找回 / 隐藏语义但置灰。`open-chat` 固定显示为 `打开聊天窗口`，如果 `pet-chat` 已存在则显示并聚焦既有窗口，不切换成关闭聊天。macOS 通过 Carbon 独占注册全局快捷键，Windows 通过 Tauri v2 `global-shortcut` Rust 插件注册。两个平台均在 visibility state 与 tray setup 建立后注册；注册失败时保留宿主状态并照常启动。

当前系统级入口实现落点是 `src-tauri/src/platform/tray.rs`、`src-tauri/src/platform/shortcuts.rs` 与 `src-tauri/src/platform/windowing.rs`：`tray.rs` 负责原生菜单注册、稳定 item id 解析、从 `PetPresenceSnapshot` 选择显示 / 隐藏动作和事件分派；`shortcuts.rs` 负责注册用户偏好或平台默认组合，在宿主收到按下事件时分发快捷输入或桌宠显隐动作；`windowing.rs` 负责主窗口显示 / 隐藏、`pet-chat` / `pet-console` / `pet-quick-input` 创建或聚焦、`pet-console:navigate-section` 事件、可见性 reason、presence snapshot 与聊天态 presence command。主桌宠悬停快捷输入由 `src-tauri/src/commands/window.rs` 的 `open_pet_quick_input_surface` 进入既有窗口 helper，并由 `contracts/tauri-command-policy.v1.json` 限定为 main caller。系统级入口打开或聚焦聊天窗口时，`src-tauri/src/platform/windowing/chat_handoff.rs` 管理显隐版本、超时及交接监听。它生成 `handoffId`、注册 companion stage ready / failed / closing 监听，并复用 `hidden-by-chat-handoff` 与 `hidden-by-user` 的恢复规则；如果聊天窗口创建或事件投递失败，必须清理已注册监听，避免 recovery surface 留下失效全局 listener。聊天窗口默认尺寸同样在这里落地，当前应与前端 helper 保持 `1040 × 640` 默认、`760 × 560` 最小、`1080 × 780` 最大。控制台窗口尺寸也必须保持前端 helper 与 Rust recovery surface 等价，当前为 `1180 × 720` 默认、`960 × 600` 最小、`1280 × 860` 最大；前端 helper 只把屏幕尺寸用于小屏保护，不再按大屏比例放大初始控制台。`src-tauri/src/commands/presence.rs` 承接 presence 相关 IPC 及控制台的快捷键状态和改键命令。命令策略限定快捷键调用方为 `pet-console`。

同一文件还承接本机素材读写、套组包读写和 AI credential / connection test 等命令。它们属于 Rust 原生命令层，但其领域归属分别由 assets、state/profile 和 AI Gateway 文档约束；不要因为它们同在 `lib.rs` 就把业务职责并入 Host Shell。

## Asset Protocol 边界

`src-tauri/tauri.conf.json` 启用了 Tauri asset protocol：

- CSP 允许图片来源：`'self' asset: http://asset.localhost blob: data:`
- asset protocol scope 仅允许：`$APPLOCALDATA/pet-images/**` 与 `$APPLOCALDATA/chat/attachments/**`

聊天图片附件由 `src-tauri/src/commands/chat_database/attachments.rs` 写入 app local data 下的 `chat/attachments/<session-id>/`。`src/chat/chat-attachment-storage.ts` 在写入后和恢复历史附件时，通过原生命令取得附件路径，再用 `convertFileSrc()` 生成图片 URL；因此附件目录必须包含在 asset protocol scope 内。这个授权只覆盖附件子目录，不能扩展到整个 `$APPLOCALDATA/chat/**`、`$APPLOCALDATA/**` 或 `$HOME/**`；聊天 SQLite 数据库及其 WAL / SHM 文件、偏好文件和 `~/.zpet/credentials.json` 均不通过 asset protocol 暴露。附件命令本身继续负责相对路径校验与 symlink 防护。

这表示 Host Shell 只提供“本机 app data 素材可以被前端安全读取”的宿主通道。素材路径是否合法、素材属于 built-in / user asset / gallery / suite package 的哪一层，应继续由素材和套组文档约束：

- `docs/architecture/assets/pet-image-manager-design.done.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`

前端偏好设置层对 asset URL 也有输入校验；该校验是应用状态 / 素材边界的防线，不应被 Host Shell 文档解释为素材业务规则来源。

## 多窗口约定

当前前端入口链路仍然是：

`index.html` -> `src/main.ts` -> 根据 `view` 参数选择不同 app 入口。

窗口 label 与入口语义如下：

| Window label | 入口语义 | 主要创建 / 装配文件 |
| --- | --- | --- |
| `main` | 主桌宠窗口 | `src/pet-app.ts`、`src/shell/pet-window.ts`、`src-tauri/tauri.conf.json` |
| `pet-console` | 独立控制台 / 长期 authoring 表面；不再包含 Lab 产品入口 | `src/shell/pet-console-window.ts`、`src/console/app.ts` |
| `pet-chat` | AI 聊天窗口与聊天内 companion stage | `src/shell/pet-chat-window.ts`、`src/shell/pet-chat-handoff.ts`、`src/chat/pet-chat-app.ts` |
| `pet-gallery-preview` | 图库素材预览窗口 | `src/shell/pet-gallery-preview-window.ts`、`src/gallery/pet-gallery-preview-app.ts` |
| `pet-quick-input` | 快捷输入轻量浮层（Rust 全局快捷键或 main 请求创建，不做聊天 handoff） | `src-tauri/src/platform/windowing.rs`（`ToolWindowKind::QuickInput`）、`src/shell/pet-quick-input-window.ts`、`src/bootstrap/quick-input-view.ts` |

长期约束：

- 新增独立窗口时，必须同时定义稳定 label、入口 URL、窗口尺寸策略和 capability 权限。
- 独立窗口可以创建、显示和聚焦自己，但共享配置必须通过应用状态 / 偏好设置边界流转。
- 系统级常驻入口打开聊天、控制台或 AI 设置时，应复用与前端 helper 等价的 label、入口 URL 和关键窗口配置；Rust native window helper 只拥有窗口创建 / 聚焦，不拥有窗口内部业务状态。
- 主桌宠窗口的透明、无边框、置顶形态应由 `tauri.conf.json` 约束；临时调试形态不能悄悄变成长期默认。
- 控制台、聊天与图库预览这类工具窗口默认应保持普通工具窗口语义，除非有明确产品和架构理由。当前控制台和聊天的例外只是在 macOS 上隐藏原生标题文字并使用 overlay titlebar；它们仍保留原生装饰和交通灯按钮，不应升级成完全自绘的无边框窗口。
- Windows 定制顶栏独占最顶部一行，窗口级入口与右侧 caption buttons 保持安全间距，并保留明确的非拖拽命中区。平台差异通过 `#app[data-os]`、`WindowChromePolicy` 与共享顶栏表达，不能在业务组件中复制系统判断。

## 依赖规则

- `Pet Runtime` 可以消费窗口控制器提供的接口，但不能直接拥有 Tauri window API 细节。
- `Control Surface` 可以打开控制台、聊天或图库预览窗口，但不能把窗口创建逻辑扩散到任意 UI 组件。
- `Control Surface` 可以把系统级常驻入口视为控制意图来源之一，但系统级入口的原生菜单、图标、item id 和窗口恢复能力属于 Host Shell。
- `App State / Preferences` 负责跨窗口共享的数据与持久化，不依赖某个窗口是否存在。
- `AI Gateway` 不直接操作窗口；聊天窗口只消费 AI Gateway 输出的聊天状态或事件。
- Rust 原生命令如果属于某个业务边界，应在对应架构文档中解释领域规则，在本文件只记录它作为宿主命令的暴露方式。

## 维护检查清单

当改动 Host Shell / Windowing 相关代码时，至少检查：

- 是否改动了 `src-tauri/tauri.conf.json` 的窗口默认形态或 asset protocol scope
- 是否新增、删除或重命名了窗口 label
- 是否需要同步 `src-tauri/capabilities/default.json` 的 `windows` 或 `permissions`
- 是否新增或调整了系统菜单栏 / 托盘菜单动作、全局快捷键、item id、图标或窗口 helper
- 是否新增了 `src-tauri/src/commands/window.rs` 中的原生命令，或者需要同步 `src-tauri/src/lib.rs` 的 handler 注册
- 是否把窗口 API 细节泄漏进 runtime、AI、偏好设置或素材业务层
- 是否需要更新 `docs/architecture/overview.md` 和本文件的代码地图
