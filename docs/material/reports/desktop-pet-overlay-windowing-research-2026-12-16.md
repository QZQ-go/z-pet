# 桌宠小窗口与透明覆盖层架构调查

2026-12-16 核对。范围为 Z-Pet 的 macOS 和 Windows WebView 主桌宠，基线为 `6a8d9e5b`。下文是技术调查与验证建议，尚未决定迁移。

**建议优先验证单个显示器工作区大小的透明窗口。** 角色、气泡、右键菜单和缩放预览共享桌面坐标，完整聊天、快捷输入和控制台保留独立窗口。现有小窗口继续作为默认和实验对照。判断依据是同屏操作能否摆脱原生窗口的移动、扩缩与恢复，以及输入可靠性和常驻成本能否达标。

这里的覆盖层是普通的透明无边框窗口，无需调用系统的全屏模式。窗口占多大、哪些位置能点、每帧重画多少像素是三个可以分别设计的问题。

## 两款竞品实际覆盖哪里

| 对象 | 核对结果 | 证据边界 |
| --- | --- | --- |
| Coopanion 0.2.28 | 本机双屏 Mac 上，主屏为 1920 × 1080 逻辑点，工作区 1920 × 956，缩放 2 倍。可见 Coopanion 窗口从屏幕左上角向下 30 点开始，尺寸恰为 1920 × 956。 | 只读查询运行中的应用版本、NSScreen 和 CGWindow 窗口边界的一次快照。没有操纵鼠标或采集窗口内容，未把安装版与源码提交视作同一构建。 |
| Coopanion 源码 | 一个窗口对应当前一块屏幕，以工作区为起点，再根据系统栏和设置修正。拖到另一屏时迁移窗口。 | 固定提交 `7ffac460`，覆盖范围会随设置、平台变化。 |
| N.E.K.O. 实验性 Tauri 宿主 | macOS 在窗口重排后设置为主屏完整 frame。Windows 枚举所有显示器，按最小与最大物理坐标建立一个矩形，可能包含屏幕间空隙。 | 固定提交 `446759f9`。与 Electron 桌面发行宿主分开判断。 |
| N.E.K.O. Electron 桌面端 | 官方文档说明角色、紧凑聊天、完整聊天与字幕分窗。 | 未取得 Electron 主进程源码或本机窗口实测，无法据此确定用户所见版本的覆盖范围。 |

Coopanion 的 [窗口创建和跨屏处理](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/packages/cortico-world-desktop-pet/host/electron-main.cjs#L354-L440) 将系统窗口设为不可拖动、不可缩放，页面负责[角色缩放](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/packages/cortico-world-desktop-pet/web/pet-app.js#L2473-L2506)和[拖动、跨屏交接](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/packages/cortico-world-desktop-pet/web/pet-app.js#L2712-L2830)。[系统栏处理](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/packages/cortico-world-desktop-pet/host/screen-bars.cjs#L1-L53)单独计算自动隐藏任务栏与 Dock 露出时的避让。覆盖层仍需应对混合 DPI、Stage Manager、全屏应用和拔屏。

N.E.K.O. 的[实验宿主说明](https://github.com/Project-N-E-K-O/N.E.K.O.-Tauri/blob/446759f920623d9a41fd6a1e509cd80806030733/README.md)区分了两个桌面壳。实际运行时尺寸取决于 [macOS 原生设置](https://github.com/Project-N-E-K-O/N.E.K.O.-Tauri/blob/446759f920623d9a41fd6a1e509cd80806030733/src-tauri/src/platform/macos.rs#L35-L110) 和 [Windows 虚拟桌面设置](https://github.com/Project-N-E-K-O/N.E.K.O.-Tauri/blob/446759f920623d9a41fd6a1e509cd80806030733/src-tauri/src/platform/windows.rs#L9-L53)，仅看配置里的 1920 × 1080 会误判。Electron 的分窗范围见[官方前端说明](https://project-neko.online/frontend/)与[页面和模板](https://project-neko.online/frontend/pages)。

## 哪些问题会消失

| 场景 | Z-Pet 当前路径 | 固定工作区窗口能省掉什么 | 仍须处理什么 |
| --- | --- | --- | --- |
| 拖动 | [超过拖动阈值后启动原生拖窗](../../../src/pet-app/control-surface.ts)，窗口移动事件更新几何、持久化落点 | 同屏只改角色坐标，可省掉同屏移动和浮层复位之间的协调 | 快速移入后的第一次按下、抓住的相对位置、指针捕获和取消、跨屏交接。系统拖窗本身可能很流畅，页面卡顿也会拖慢场景内拖动 |
| 调整大小 | [默认打开独立编辑器](../../../src/pet-app/resize-strategy.ts)，靠边时[预先挪到可编辑位置](../../../src/shell/pet-resize-editor-geometry.ts)，保存或取消再交接 | 若改成原地预览，缩放围绕脚底中心进行，可省掉临时挪位和双窗交接。现有滑杆已经避免了逐帧调整主窗 | 可见立绘校准、大小上限、控件避边和取消恢复。仅放大宿主并保留独立编辑器，收益很小 |
| 桌面短回复、右键菜单 | [气泡](../../../src/pet-app/reply-bubble-placement.ts)先按脸的位置择边、测宽，再由[浮层适配](../../../src/pet-app/control-surface-menu.ts)计算扩窗和角色偏移，关闭后还原。[移动监听](../../../src/pet-app/window-listeners.ts)要排除临时位置和过期事件 | 可以直接在同一工作区排版，移除临时扩窗、恢复和旧窗口回调对落点的干扰。这是最确定的收益 | 贴边翻转、文字换行、关闭按钮、角色翻面时的脸部锚点、菜单与气泡碰撞 |
| 完整聊天或快捷输入 | [完整聊天](../../../src/shell/pet-chat-window.ts)有自己的窗口和嵌入舞台，快捷输入也独立，见[窗口约定](../../architecture/host-shell-windowing.done.md#多窗口约定) | 桌宠主窗的尺寸对这些窗口的内部排版没有直接帮助 | 另查聊天面板挤压、窗口交接、焦点和输入法 |

例如角色贴右侧收到回复，气泡往左展开，用户随即拖走角色，此时气泡超时。现有代码要区分扩窗、用户移动、恢复三种来源，避免把旧位置写回。固定工作区后，超时只移除气泡。这个例子是建议复现的时序，尚未定位用户看到的偶发问题。

## 穿透是决定能否默认启用的首要条件

透明只决定画面。系统会先决定把一次点击交给哪个窗口。一旦覆盖层截走点击，页面再忽略它也不能把原点击交回下方应用。反过来，光标快速进入角色并立刻按下，窗口尚在穿透状态，第一次抓取就可能落到背后的应用。前一类错误随窗口扩大而波及更广，后一类在小窗口上也存在。

- **Z-Pet** 按当前可见素材透明度和变换判断主体，叠加控件与手势状态，最终由[窗口控制器](../../../src/shell/pet-window.ts)切换整窗。页面收到移动时立即刷新，另由页面每 100 ms 发起一次原生光标采样。这个定时器依赖页面正常运行，无法独立救回卡死的页面。[命中机制](../../architecture/runtime/pet-runtime.done.md#webview-透明像素命中与输入同步)与 [Tauri 接口](https://v2.tauri.app/reference/javascript/api/namespacewindow/#setignorecursorevents)
- **Coopanion** 默认穿透，页面请求接收输入并持续续期。宿主正常运行时，约 1.5 秒未续期会在后续检查恢复穿透，托盘也能强制穿透。Windows 关闭穿透时的鼠标移动转发，使用约 15 ms 光标报告，其他平台设为 100 ms 并允许转发。这是对高回报率鼠标问题的具体处理。[宿主控制](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/packages/cortico-world-desktop-pet/host/mouse-lease.cjs#L24-L74)、[采样间隔](https://github.com/Pal-AI-Lab/Coopanion/blob/7ffac460d810bcf30c6af899dfcd9fa4cc6ca5d2/packages/cortico-world-desktop-pet/host/electron-main.cjs#L49-L54)、[问题记录](https://github.com/Pal-AI-Lab/Coopanion/issues/414)和 [Electron 接口](https://www.electronjs.org/docs/latest/api/browser-window#winsetignoremouseeventsignore-options)
- **N.E.K.O. 实验性 Tauri 宿主** 在活动时约每 16 ms 采样，空闲时约 33 ms，静止时约 100 ms 上报一次。macOS 和 Windows 的注入脚本查询模型外接矩形和 DOM，离开模型有 10 像素余量，按住期间保持接收，释放或失焦解除锁定。矩形里的透明空隙可能被算作命中，Z-Pet 应保留自己的透明像素判定。[采样线程](https://github.com/Project-N-E-K-O/N.E.K.O.-Tauri/blob/446759f920623d9a41fd6a1e509cd80806030733/src-tauri/src/radar.rs#L7-L73)和[命中桥接](https://github.com/Project-N-E-K-O/N.E.K.O.-Tauri/blob/446759f920623d9a41fd6a1e509cd80806030733/src-tauri/src/click_through.js#L121-L205)

这些时间是代码参数，不能直接视为点击延迟。建议借鉴宿主超时释放，优先保证空白点击和滚轮交给下层。让 Rust 在页面失联时直接恢复穿透，现有托盘和快捷键可作为人工恢复入口。拖动、松键、失焦和页面重载都要有明确结束条件。鼠标穿透与键盘焦点独立，普通气泡出现时不应夺走打字焦点。

## 资源代价有多大

按一张未压缩 RGBA8 表面估算，每个物理像素 4 字节，以下数字都按同一台 Mac 的 2 倍缩放计算。Z-Pet 取角色 100% 且素材可见包络没有超出基准框的示例，[基准框](../../../src/runtime/pet-runtime-contract.ts) 320 × 440 加上[待机四周各 36 点](../../../src/pet-app/layout.ts)，得到 392 × 512。不同套组与缩放值可能改变结果。

| 场景 | 逻辑点 | 假设的像素尺寸 | 单张缓冲 |
| --- | --- | --- | --- |
| Z-Pet 待机示例 | 392 × 512 | 784 × 1024 | 3.06 MiB |
| 本机主屏工作区 | 1920 × 956 | 3840 × 1912 | 28.01 MiB |
| 本机整个主屏 | 1920 × 1080 | 3840 × 2160 | 31.64 MiB |

工作区面积约为示例小窗的 9.15 倍。实际分块、缓冲数量、脏区更新和合成路径都可能不同，不能推算 GPU、内存或功耗也涨同样倍数。应让角色图层保持局部大小，避免每帧清空整屏画布。Windows 还需测试透明合成兼容性，Coopanion 的[官方 FAQ](https://coo.palailab.org/guide/faq/)已有部分设备透明区域发黑的记录。该记录只说明故障类型，不能推断 Z-Pet 的发生概率。

## 建议怎样决定是否迁移

1. 先统一角色在显示器工作区内的锚点和比例。保存显示器与角色落点，窗口左上角仅用于投影。小窗和覆盖层共用布局规则，沿用当前透明像素命中。现有落点兼容与混合缩放见[宿主窗口架构](../../architecture/host-shell-windowing.done.md)。
2. 用隔离 WebView 实例对比现有路径与单屏工作区覆盖层，先实现宿主失联恢复，再接同屏拖动、原地缩放、气泡和菜单。跨屏临界点重新映射抓取位置，初版避免横跨全部显示器。保持角色、动作、帧率、屏幕和省电设置相同。
3. 在下层窗口记录真实点击与滚轮。反复快速移入按下、甩出立即点击、拖出角色松手、失焦、故意暂停页面，测丢失首击、误拦截和恢复时间。检查四角长气泡、拖动中气泡消失、缩放保存或取消、重启落点，记录锚点偏移和帧时间。覆盖 macOS 与 Windows、混合 DPI 双屏、拔屏、自动隐藏系统栏和全屏应用。
4. 分别采集静置、动画、拖动与隐藏时的 CPU、GPU、进程内存、系统合成负载、唤醒和耗电，检查 macOS WindowServer 和 Windows DWM。可参考[既有原生桌宠实验的测量范围](../../tasks/done/ZP-2026-0207-nsh-native-pet-window-spike.md)，不能拿不同渲染器的测量替代本次对照。

若仍可复现空白区域拦截、页面失联锁住桌面、跨屏拖动退化，或待机开销超出产品预算，就保留小窗并优先把气泡从主窗扩缩中拆出。仅在这些问题通过实测且拖动、缩放、气泡有可复现改善后，才建议切换默认。没有建立本次双平台性能基准，未测试 N.E.K.O. 发行包，未修改运行时代码。
