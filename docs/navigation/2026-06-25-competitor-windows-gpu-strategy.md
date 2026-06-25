# 竞品 Windows GPU 策略实证调查

> 类型：navigation research report
> 调查日期：2026-06-25
> 适用范围：为 `z-pet` 的 Windows 端透明置顶窗口 GPU 占用问题，提供竞品源码级实证，判断我们应如何取舍
> 状态：research
> 关联文档：[Windows vs Mac GPU 占用对比调查](./2026-06-25-windows-vs-mac-gpu-investigation.md)、[Desktop Pet Competitor Research](./2026-06-19-desktop-pet-competitor-research.md)、[OpenPets Deep Dive](./2026-06-19-openpets-deep-dive.md)

## 结论摘要

针对 `z-pet` 在 Windows 上"透明置顶无边框窗口 + infinite CSS 动画 = 持续 8–14% GPU"的结构性问题，本报告源码级拆解了 5 个竞品（BongoCat、OpenPets、NekoAI、ai-bubu、VPet），核心结论如下。

1. **没有一个同栈（Tauri / Electron + 透明置顶 + web 动画）竞品解决了这个问题——它们全在硬扛。**
   - BongoCat（Tauri v2 + PixiJS Live2D，21k stars）：和我们配置一模一样（`transparent:true` + `alwaysOnTop:true` + `decorations:false` + `shadow:false`），PixiJS ticker 永不停止，只有 `Ticker.shared.maxFPS=60` 限帧。没有任何 Chromium GPU flag、没有 idle 暂停、没有 `additionalBrowserArgs`。
   - OpenPets（Electron，786 stars）：`transparent:true` + `frame:false` + `alwaysOnTop:true` + `hasShadow:false` + `backgroundColor:"#00000000"`，CSS `steps()` idle/walk 动画 `infinite`。没有任何 `disableHardwareAcceleration`、没有 direct-composition flag、没有 occlusion/idle 节流。唯一的 Windows 专属措施是在 Win 上禁用 CSS `filter`/`backdrop-filter`（降 DWM/GDI 负担）和 `@media (prefers-reduced-motion)` 全关动画。
   - ai-bubu（Tauri v2 + Vue，26 stars）：病征和我们**完全一致**——`transparent:true` + `alwaysOnTop:true` + 挂了 `breathe 2.5s infinite` + `mood-breathe-slow 4s infinite` + `will-change:transform`。只在 `visibilitychange` 时 `cancelAnimationFrame`，对"可见且空闲"无缓解。
   - NekoAI（Tauri v2 + canvas rAF，3 stars）：配置同为 `transparent:true`，但**pet 元素上不挂 CSS infinite transform 动画**，纯 rAF 逐帧切 sprite（≤12fps 帧推进），空闲时切到静态 `sleep` 帧。这是我们见到的同栈里**最接近不烧 GPU**的实现，但它 rAF 常转（只是静态帧时工作很轻）。

2. **只有 VPet（WPF 原生，6373 stars）在架构层面真正解决了这个问题。** 它在源码注释里直接写明 WPF 的 `AllowsTransparency=true` 是"低性能的透明实现"，因此：
   - 刻意不开 `AllowsTransparency=true`，留在硬件合成路径上；
   - 用 `HwndSource` 钩子在 `WM_STYLECHANGING` 里强行保住 `WS_EX_LAYERED`（WPF 在 `AllowsTransparency=false` 时会自动剥掉它），让 DWM 当普通分层窗口处理，只在真正失效时重合成；
   - 动画是工作线程 `Thread.Sleep(每帧ms)` 步进、只改一个 `Image` 的 `Margin`，不用 GPU 合成的 `Storyboard`/`RepeatBehavior=Forever`。

3. **一个关键的负面证据：4 个 web 栈竞品（BongoCat/OpenPets/NekoAI/ai-bubu）全都没用任何 WebView2/Chromium GPU flag**（`--disable-direct-composition`、`--disable-gpu`、`additionalBrowserArgs` 全部 not found）。这强烈暗示这类 flag 对"透明置顶窗口"要么无效，要么有边缘抗锯齿/点击穿透的副作用，不值得押宝。

一句话判断：**同栈竞品都在硬扛，z-pet 短期应先做"拿掉空闲 infinite 动画 + 可见性节流"（方向 1+4），这能让 z-pet 成为 web 栈竞品里唯一不在 Windows 持续烧 GPU 的；长期再把 VPet 的"原生分层窗口 + 工作线程逐帧步进"哲学做成 Windows 可选低功耗模式（方向 3 的 Tauri 化变体）。**

> 本报告为调查记录，不构成当前产品承诺、架构事实或已排期开发任务。优化结论稳定后，对应职责、数据边界或代码落点应提升到 `docs/architecture/`，对应波次应提升到 `docs/development/`。

## 调查方法

本报告所有结论来自直接抓取竞品仓库源码（`raw.githubusercontent.com` + GitHub API tree），不是推测。每个项目的检查清单统一为：

1. 窗口配置（Tauri `app.windows[]` / Electron `BrowserWindow` / WPF XAML）的透明、置顶、边框、阴影字段；
2. WebView2 / Chromium / Electron 的 GPU / direct-composition 相关命令行开关；
3. 动画驱动方式（CSS `infinite` / `requestAnimationFrame` / 工作线程 `Thread.Sleep` / WPF Storyboard）以及空闲时是否暂停；
4. 透明窗口的实现路径（框架内建透明 vs 原生分层窗口）；
5. Rust / 主进程侧的 Windows 专属窗口技巧（`set_effects` / acrylic / mica / `WS_EX_LAYERED` / `SetWindowPos`）；
6. Tauri / Electron 版本；
7. README 与 docs 中关于 GPU / CPU / 电池 / Windows 性能的说明。

仓库数据为 2026-06-25 查询时的 `main`（或 `master`）分支状态。star 数随时间变化。所有"未发现"项均经过对源码的定向检索确认，不是漏看。

## 竞品逐项实证

### BongoCat（ayangweb/BongoCat，Tauri v2 + PixiJS Live2D）

- **窗口配置**：`src-tauri/tauri.conf.json` 的 `main` 窗口为 `transparent:true` + `decorations:false` + `alwaysOnTop:true` + `shadow:false` + `skipTaskbar:true` + `acceptFirstMouse:true`；`app.macOSPrivateApi:true`。与我们配置完全同族。
- **GPU flag**：**not found**。`tauri.conf.json` 无 `additionalBrowserArgs`；`src-tauri/src/lib.rs` 不用 `WebviewWindowBuilder` 建窗，只取配置定义的窗口，没有任何注入 Chromium 开关的机会；全仓没有 `--disable-`/`--enable-`/`disable-gpu` 字样。跑的是 stock WebView2 默认 GPU 合成。
- **动画**：PixiJS v8 + Live2D（`easy-live2d` + `pixi.js`），canvas `backgroundAlpha:0`，`Ticker.shared` 内部是 rAF 循环。**没有 CSS `animation`**。负载控制只有一个：`Ticker.shared.maxFPS = fps`（默认 60，用户可调）。
- **空闲暂停**：**not found**。没有 `animation-play-state`、没有 `cancelAnimationFrame`、没有 `Ticker.stop()`、没有 `document.visibilitychange`、没有 Tauri 窗口可见性监听。`alwaysOnTop` 在右键菜单时临时关掉只为了 z-order，不涉及节流。猫的呼吸/眨眼/idle 动作永远在跑，透明 canvas 一直在被 DWM 重合成。
- **Rust 窗口技巧**：唯一值得注意的是一个 16ms 周期的 `SetWindowPos(HWND_TOPMOST)` 轮询线程（`src-tauri/src/plugins/window/src/commands/windows.rs`），用于在全屏游戏/其他置顶窗口前抢回 topmost——这是 z-order 修复，**不降 GPU**。无 `set_effects`/acrylic/mica。Windows 专属 setup 函数是空的。
- **README**：无 GPU/CPU/电池/Windows 性能相关说明。
- **对我们意味着什么**：BongoCat **不是**解决 DWM 透明置顶 GPU 问题的参考——它和我们承受同样的架构成本，只是用 FPS 上限和 `shadow:false` 把它框住。它证明"透明置顶 + 持续渲染"在 Tauri v2 上是可上线、用户可接受的，但没给我们降空闲 GPU 的招。

### OpenPets（alvinunreal/openpets，Electron + TypeScript）

- **窗口配置**：`apps/desktop/src/pet-window.ts:451` 的 `createBasePetWindow`：`transparent:true` + `frame:false` + `alwaysOnTop:true`（level `"floating"`）+ `hasShadow:false` + `resizable:false` + `backgroundColor:"#00000000"` + `skipTaskbar:true`。**无** `backgroundMaterial`（acrylic/mica/auto）、无 `vibrancy`、无 `titleBarStyle`、无 `type`——不靠 Win11 材质假透明，就是纯 `transparent:true` 合成。
- **GPU flag**：`apps/desktop/src/main.ts:28` 只有 `use-mock-keychain`、`password-store=basic`，以及 Linux 下强制 `ozone-platform=x11`。**not found**：`disable-direct-composition`、`disable-gpu`、`enable-features=...`、`app.disableHardwareAcceleration`。
- **动画**：100% CSS spritesheet 动画（`pet-window.ts:864/941`）：`animation: pet-frames var(--sprite-duration) steps(var(--sprite-frames)) var(--sprite-iterations)`，`--play-state` 由 `paused`/`running` 控制。`--sprite-iterations` 对 idle/walk 是 `"infinite"`，对 success/error 等反应是有限次数。**无** JS rAF/setInterval 驱动帧。
- **空闲暂停**：`--play-state:paused` 只来自用户手动"Pause pet"动作，**不是 idle 驱动**。窗口移动由 `pet-motion-engine.ts` 的单一共享 `setInterval(16ms)` 驱动，`.unref()` 且在所有 pet 都不需要 follow/physics 时自停——但这只停窗口位移，**CSS idle/walk 动画照常 infinite 跑**。
- **occlusion/visibility 节流**：**not found**。`setBackgroundThrottling`、`powerSaveBlocker`、`window.on('occluded')`、`document.hidden` 全部没有。`window.on('show')`/`on('restore')` 只用来重新 `setAlwaysOnTop`。
- **Windows 专属**：`pet-window.ts:997-998` 在 Win 上把 pet shell 的 `filter: drop-shadow(...)` 和 bubble 的 `backdrop-filter: blur(10px)` 都设为 `none`（其他平台保留）——这是唯一一处 Windows 专属的渲染降负，针对的是 DWM/GDI 在透明层上做滤镜的代价。另有 Win 上透明窗口鼠标转发失效的重探机制（750ms 周期），属交互修复非节流。无原生 addon。
- **README/docs**：无 GPU/CPU/电池/性能说明。
- **对我们意味着什么**：OpenPets 的配置就是会触发我们病征的配置，且它没有任何架构级缓解。它的两点可借鉴：(a) 用 CSS `steps()` 背景位移做 sprite（比 JS rAF 轻，但仍 infinite）；(b) Windows 下禁用 `filter`/`backdrop-filter` 这类在透明层上特别贵的 CSS。这两条是"止血"，不是"治本"。

### NekoAI（nucket/NekoAI，Tauri v2 + React + canvas rAF）

- **窗口配置**：`src-tauri/tauri.conf.json` 两个窗口（`main` + `house`）都是 `transparent:true` + `decorations:false` + `alwaysOnTop:true` + `shadow:false` + `skipTaskbar:true` + `resizable:false`；`app.macOSPrivateApi:true`。与我们同族。
- **GPU flag**：**not found**（Windows侧）。Rust 里的环境变量技巧只针对 Linux WebKitGTK（`WEBKIT_DISABLE_DMABUF_RENDERER`、`WEBKIT_DISABLE_COMPOSITING_MODE`、`GDK_BACKEND=x11`，`#[cfg(target_os="linux")]` 守卫）。
- **动画**：`src/pets/PetRenderer.tsx` 是 **rAF 逐帧切 sprite**：帧推进受动画 FPS 节流（典型 ≤12fps），canvas 每 rAF tick 重画但位图只在 FPS 边界变化，`globalCompositeOperation='copy'` 让每次 draw 替换而非叠加。**pet 元素上没有 CSS infinite transform 动画**——这是它和 ai-bubu/我们的关键差异。
- **空闲处理**：rAF 常转不暂停，但 `src/hooks/useIdleSequencer.ts` 用 setTimeout 状态机（stop→wash→scratch→yawn→rest→sleep，沿用 x11 Neko 时序 125ms tick）切到静态 `sleep` sprite（1–2 帧），此时 rAF 仍在画但工作很轻。`src/hooks/usePetMovement.ts` 的移动 rAF 有 `document.hidden` 守卫，`visibilitychange` 重新同步窗口位置。**无** `animation-play-state`（因为不是 CSS 动画）。
- **透明窗口**：Win/macOS 用原生 `transparent:true`。**Linux 有变体**：不透明窗口 + 品红 chroma-key 填充（`body.chroma-key { background:#ff00ff }`）+ GTK `gtk_widget_shape_combine_region` 形状蒙版，绕过 WebKitGTK 合成 bug（ARGB 透明窗口会加性叠加而非替换帧）。形状蒙版按 canvas alpha 逐帧通过 IPC 推给 Rust。Windows 上这是 no-op。
- **Rust 窗口技巧**：`set_ignore_cursor_events`、`set_always_on_top`、`resize_window`（绕开 `resizable:false` 导致的 `WS_THICKFRAME` 被移除）为 Tauri command。**无** `set_effects`/acrylic/mica。**无** `#[cfg(target_os="windows")]` 窗口代码（Windows deps 只用于 `desktop_monitor.rs` 的活动窗口/空闲检测）。
- **Tauri 版本**：v2（`tauri={version="2",features=["tray-icon","macos-private-api"]}`）。
- **README**：无 GPU/CPU/电池/Windows 性能说明；只有 Win 下 `WS_THICKFRAME`/resize 的架构说明和 Linux Wayland 光标跟踪说明。
- **对我们意味着什么**：NekoAI 是同栈里**最接近"不烧 GPU"**的——它的关键选择是"pet 容器上不挂 CSS infinite transform"。我们病在 `.pet-image` 上无条件挂 `pet-breathe`/`pet-sway` 两条 infinite transform 动画，NekoAI 这种"canvas rAF + 静态帧空闲"是我们在不重构窗口的前提下可以借鉴的中间形态。但它的 rAF 仍常转，不是真正零负载，只是把工作压到很轻。

### ai-bubu（funAgent/ai-bubu，Tauri v2 + Vue）

- **窗口配置**：`packages/app/src-tauri/tauri.conf.json` 的 `pet` 窗口为 `transparent:true` + `decorations:false` + `alwaysOnTop:true` + `shadow:false` + `skipTaskbar:true` + `resizable:false`；`app.macOSPrivateApi:true`。与我们同族。`social` 窗口是不透明带边框的设置窗，不参与。
- **GPU flag**：**not found**。无 `additional_browser_args`、无 `--disable-direct-composition`、无 `--disable-gpu`。Cargo.toml 无 WebView2 feature flag。**无** `#[cfg(target_os="windows")]` 代码。
- **动画**：**混合**——`SpriteRenderer.vue` 是 rAF + FPS 节流的 sprite 步进（同 NekoAI 套路），**但在 renderer 容器上叠了 CSS infinite transform 动画**：
  - `PetRenderer.vue`：`.pet-renderer.breathing { animation: breathe 2.5s ease-in-out infinite; will-change: transform; }`，`breathing` class 在 `movementState==='idle'` 时应用——**空闲时反而挂着 infinite**；
  - `mood-animations.css`：`.mood-sleepy { animation: mood-breathe-slow 4s ease-in-out infinite; will-change: transform, filter; }`，空闲 10 分钟后触发（`usePetMood.ts` `SLEEPY_THRESHOLD_MS=10*60*1000`）。
  - 还支持 Lottie（`LottieRenderer.vue`）和 GIF/APNG（`ImageRenderer.vue`）作为备选 renderer。
- **空闲暂停**：SpriteRenderer 有真实的 `visibilitychange` 暂停/恢复（`document.visibilityState!=='visible'` 时 `cancelAnimationFrame`，可见时恢复）——这是 5 个项目里唯一对 rAF 做 visibility 暂停的。**但 CSS infinite 动画不暂停**——`breathe`/`mood-sleepy` 在"可见且空闲"时永远跑，加上 `will-change:transform` 把动画层常驻 GPU 内存，强制 DWM 每帧重合成透明置顶窗口。这正是我们的病征。
- **Rust 窗口技巧**：**无** `set_ignore_cursor_events`（点击穿透前端处理）、**无** `set_effects`/acrylic/mica、**无** Windows cfg 代码。macOS 用 `tauri-nspanel` 做全屏 overlay，Windows 无对应。
- **Tauri 版本**：v2。
- **README**：无 GPU/CPU/电池/DWM/direct-composition 说明。唯一性能相关是"45 秒冷却桥接保持 pet 在 agent tool call 间隙仍在动"（UX 平滑，非渲染性能）。
- **对我们意味着什么**：ai-bubu 是**病征和我们完全一致的反面教材**——它证明"在 Tauri v2 透明置顶窗口里给 pet 容器挂 `transform` 类 CSS infinite 动画 + `will-change:transform`"就是会触发 DWM 持续重合成的结构性问题，且它没有任何缓解。它唯一的招是 `visibilitychange` 暂停 rAF，对"可见且空闲"无效。这进一步坐实了我们 GPU 调查报告里根因 2 的判断。

### VPet（LorisYounger/VPet，WPF 原生 C#）

- **窗口配置**：`VPet-Simulator.Windows/MainWindow.xaml` 是 `pu:WindowX`，`WindowStyle="None"` + `ResizeMode="NoResize"` + `ShowInTaskbar="False"` + `Background="{x:Null}"` + `WindowChrome GlassFrameThickness="-1"`。**关键**：`AllowsTransparency` **刻意不设为 true**。
- **透明窗口实现**：`MainWindow.xaml.cs` 的 `Window_SourceInitialized` 用 `HwndSource` 钩 `WM_STYLECHANGING/GWL_EXSTYLE`，强行把 `WS_EX_LAYERED` 加回去（WPF 在 `AllowsTransparency=false` 时会自动剥掉它），可选加 `WS_EX_TOOLWINDOW` 隐藏 Alt+Tab。源码注释原文：*"如果设置了 AllowsTransparency = true 将使用WPF内置的低性能的透明实现，所以这里通过 Hook 的方式，在不使用WPF内置的透明实现的情况下，强行保证这个样式存在。"* 点击穿透用 `WS_EX_TRANSPARENT` 在同一 ex-style 上切换。`_dwmEnabled = Dwmapi.DwmIsCompositionEnabled()` 启动时查询。**Linux 才** fallback 到 `AllowsTransparency=true; WindowStyle=None`。
- **未发现**：`DwmExtendFrameIntoClientArea`、`DwmSetWindowAttribute`、`SetLayeredWindowAttributes`、`UpdateLayeredWindow`、`SetWindowPos` 的 P/Invoke——它不自己滚 UpdateLayeredWindow blit，而是保留 WPF 正常硬件合成的可视树（一个子 `Image`），只在窗口层级强制 `WS_EX_LAYERED`，让 DWM 当标准分层窗口，只在真正失效时重合成。
- **动画**：`VPet-Simulator.Core/Graph/PNGAnimation.cs` 把一文件夹的 PNG 用 **SkiaSharp** 拼成一张宽图（spritesheet）缓存到磁盘，`img.Source = new BitmapImage(...)` 设一次，然后 `Animation.Run` 是**工作线程 `Thread.Sleep(每帧ms)` 步进**，每帧只在 dispatcher 上改 `Image.Margin`（`MarginWIX = -500*i`）。**没有** WPF `Storyboard`/`DoubleAnimation`/`RepeatBehavior=Forever`。循环用 `Task.Run` 重启避免栈溢出。静态单帧用 `Picture.cs` 的 `Thread.Sleep(Length)`（默认 1000ms）。
- **空闲处理**：`MainLogic.cs` 的 `EventTimer` 是 15s 周期状态机，空闲时随机触发一个短动画（move/idle/sleep/随机互动），**不降帧率、不暂停 storyboard**（因为没有 storyboard）。`IsIdel` 是逻辑标志，不是渲染暂停开关。结构性节流来自"线程 sleep 步进 + 15s 事件定时器"，而不是暂停某个连续渲染时钟。
- **帧率控制**：**未发现** `Timeline.DesiredFrameRate`、`RenderOptions.ProcessRenderMode`、`RenderCapability.Tier`——因为它根本不用 WPF 动画系统，没有全局 FPS 概念，只有每帧 `Thread.Sleep` 决定节奏。
- **README**：无 GPU/电池/省电/低功耗说明。唯一性能相关是 `PNGAnimation.MaxLoadMemory = MemoryAvailable/2`（≤3000MB）的 sprite 缓存内存上限。
- **Tauri/Cargo 版本**：不适用（WPF/C#）。
- **对我们意味着什么**：VPet 是 5 个项目里**唯一架构级解决**的。它同时干掉了我们 GPU 调查报告里的根因 2（infinite 动画）和根因 3 的 Windows 侧（框架透明窗口强制 DWM 每帧重合成）。它的两个核心选择都值得 z-pet 借鉴：(1) 不用框架的"透明窗口"抽象，改用原生分层窗口 + 强制 `WS_EX_LAYERED`；(2) 不用 GPU 合成的 infinite 动画，改用工作线程定时步进 + 只在帧真变时让合成器失效。

## 同栈竞品对比表

| 维度 | BongoCat | OpenPets | NekoAI | ai-bubu | VPet | **z-pet（当前）** |
|---|---|---|---|---|---|---|
| 栈 | Tauri v2 + PixiJS Live2D | Electron | Tauri v2 + canvas rAF | Tauri v2 + Vue | WPF 原生 C# | Tauri v2 + CSS `<img>` |
| 透明置顶无边框 | 是 | 是 | 是 | 是 | **否（原生分层窗口）** | 是 |
| `shadow:false` | 是 | 是（`hasShadow:false`） | 是 | 是 | n/a | 是 |
| pet 上挂 CSS infinite transform 动画 | 否（无 CSS 动画） | 是（`steps()` idle/walk infinite） | **否** | **是**（`breathe`/`mood-sleepy` infinite） | 否（线程步进） | **是**（`pet-breathe`/`pet-sway` infinite） |
| 空闲暂停动画 | 否 | 否（仅用户手动 Pause） | 否（切静态帧，rAF 仍转） | 仅 `visibilitychange` | 否（但无 infinite 可停） | 否 |
| GPU/合成 flag | 无 | 无 | 无（Win侧） | 无 | n/a | 无 |
| Win 专属渲染降负 | `shadow:false` | 禁用 `filter`/`backdrop-filter` | 无 | 无 | 原生分层窗口 | 无 |
| 是否解决持续 GPU | **否** | **否** | 部分（无 infinite 元凶） | **否**（病征同我们） | **是** | 否 |

## 对 z-pet 的建议（按性价比排序）

本报告为调查记录，以下方向供后续架构判断参考，不构成已排期任务。预期性价比从高到低排列。与 GPU 调查报告的"候选优化方向"编号对齐，并补上竞品证据。

### 建议 1：方向 1（拿掉空闲 infinite 动画）—— 最高性价比，竞品证据充分

- **竞品证据**：NekoAI 证明 Tauri 透明置顶窗口**可以不挂** CSS infinite transform 动画；ai-bubu 挂了 `breathe infinite` 就和我们一样病；VPet 架构级不用 infinite GPU 动画；OpenPets/BongoCat 挂了 infinite 但都硬扛。
- **做法**：把 `src/styles/pet-stage.css:726-729` 的 `pet-breathe`/`pet-sway` 改成 JS 调度的间歇式（呼吸 8s、停 12s 循环），或真正空闲 N 秒后完全停掉。直接拿掉 DWM"必须每帧推进"的理由。
- **收益**：Windows 砍掉 DWM 持重合成的理由，Mac 砍掉 85 次/秒 CPU 唤醒的主要来源。**双端都受益**。
- **取舍**：完全停掉会让桌宠像死图，间歇式是更稳妥的折中。呼吸感是"活着"的视觉基础。
- **差异化卖点**：这条做完，z-pet 将成为 web 栈竞品里**唯一**不在 Windows 持续烧 GPU 的——BongoCat/OpenPets/ai-bubu 全在硬扛。

### 建议 2：方向 4（可见性/空闲节流）—— 便宜补充，叠加在建议 1 上

- **竞品证据**：ai-bubu 是唯一在 `visibilitychange` 时 `cancelAnimationFrame` 的 Tauri 项目；NekoAI 给移动 rAF 加了 `document.hidden` 守卫；OpenPets 的 motion ticker 自停。
- **做法**：Tauri 窗口可见性事件 + `document.visibilitychange` + 长时间无交互计时器，在隐藏/被遮挡/长时间空闲时暂停动画。
- **收益**：建议 1 的补充，不能单独解决"可见且空闲"问题，但能覆盖"隐藏/后台"场景。

### 建议 3：方向 2（WebView2 `--disable-direct-composition` 等 args）—— 低置信，但便宜试

- **竞品证据（负面）**：**4 个 web 栈竞品全都没用**任何 GPU flag（BongoCat/OpenPets/NekoAI/ai-bubu 全 not found）。强烈暗示这类 flag 对透明置顶窗口要么无效，要么有边缘抗锯齿/点击穿透的副作用。
- **做法**：仍值得在 Windows 真机上做一次对照实验（通过 Tauri `additionalBrowserArgs` 传入 `--disable-direct-composition` 等），实测 GPU 降幅和视觉副作用。但不要押宝。
- **风险**：可能影响透明窗口边缘抗锯齿和点击穿透正确性，需视觉 + 性能双验证。

### 建议 4：OpenPets 的 Windows 专属 CSS 降负 —— 便宜止血

- **竞品证据**：OpenPets `pet-window.ts:997-998` 在 Win 上把 `filter: drop-shadow(...)` 和 `backdrop-filter: blur(10px)` 设为 `none`。
- **做法**：检查 z-pet 的 `.pet-stage`/设置面板/右键菜单/resize 栏上是否有 `backdrop-filter` 或 `filter` 在 Win 上常驻，若有则在 Win 平台下禁用或降级。GPU 调查报告已确认空闲态 backdrop-filter 不参与（`[hidden]`/`display:none` 时不存在），所以这条对空闲态收益有限，主要帮交互态尖峰。
- **收益**：小，但几乎零成本。

### 建议 5：方向 3 的 Tauri 化变体（Windows 可选低功耗模式）—— 战略级，VPet 验证过

- **竞品证据**：VPet 是唯一架构级解决的，靠"不用框架透明窗口 + 原生分层窗口"。NekoAI 在 Linux 上已做类似思路的变体（不透明窗口 + 品红 chroma-key + GTK 形状蒙版）——这个模式可移植到 Windows。
- **对 Tauri 的落法**：Tauri 的 `transparent:true` 就是 WebView2 内建透明面，等价于 WPF 的 `AllowsTransparency=true`。要做 VPet 那套，需要 Windows 专属"低功耗模式"：关掉 `transparent:true`，用不透明窗口 + Rust 侧 `WS_EX_LAYERED` + `SetLayeredWindowAttributes`/`UpdateLayeredWindow` 逐像素 alpha，或品红 chroma-key + 形状区域（仿 NekoAI Linux 变体）。这是大改，有边缘视觉损失，应作为**可选项**，不是默认形态。
- **取舍**：视觉质量损失明显（边缘抗锯齿融合变差），不适合作为默认；适合作为 Windows 端用户可切换的"省电模式"。
- **架构承诺风险**：透明置顶无边框是主桌宠窗口的长期默认形态（`docs/architecture/host-shell-windowing.done.md` + `src/tauri-config.test.ts` 约束）。若做此模式，需要把它定义为平台专属可选形态，而非改默认，并同步更新架构文档和测试。

## 与 GPU 调查报告的对齐

本报告是对 `2026-06-25-windows-vs-mac-gpu-investigation.md` 的竞品实证补充：

- 该报告的"方向 1（空闲态暂停 infinite 动画）" → 本报告**建议 1**，新增 NekoAI/ai-bubu/VPet 三方证据。
- 该报告的"方向 2（WebView2 合成参数）" → 本报告**建议 3**，新增 4 个 web 栈竞品全部 not found 的负面证据。
- 该报告的"方向 3（窗口不透明化 + 图片透明区域模拟）" → 本报告**建议 5**，新增 VPet 原生分层窗口 + NekoAI Linux chroma-key 变体的实现路径。
- 该报告的"方向 4（可见性感知节流）" → 本报告**建议 2**，新增 ai-bubu/NekoAI/OpenPets 的可见性/自停 ticker 证据。
- 该报告未列的 OpenPets Win 专属 CSS 降负 → 本报告**建议 4**，作为便宜补充。

优先级判断（综合两份报告）：**建议 1 > 建议 2 > 建议 4 > 建议 3（实验性）> 建议 5（战略级可选）**。建议 1 同时帮 Win + Mac，证据最硬，应最先验证。

## 风险

- **竞品样本偏差风险**：BongoCat/OpenPets/ai-bubu 都是"硬扛"派，可能意味着在 web 栈里这个问题确实没有廉价解，而非它们没想过。VPet 的原生分层窗口方案是 WPF 专属，不能直接照搬到 WebView2，Tauri 化变体（建议 5）需要实测验证可行性和视觉副作用。
- **测量口径风险**：本报告引用的竞品行为均来自源码静态分析，没有在竞品真机上实测 GPU 占用。竞品"硬扛"的实际 GPU 数值可能因动画复杂度、帧率、素材大小而与我们不同。建议 1 落地后应在 z-pet 真机上做同口径前后对比，并可选在竞品真机上取样佐证。
- **架构承诺风险**：建议 5 若推进，涉及改变 `docs/architecture/host-shell-windowing.done.md` 定义的默认窗口形态，必须同步更新架构文档和 `src/tauri-config.test.ts`，不能悄悄改掉默认形态。
- **跨平台一致性风险**：建议 1/2 双端都受益，应优先；建议 3/5 是 Windows 专属，需确保不影响 Mac/Linux 的现有低开销表现。

## 后续验证项

- 实测建议 1（间歇式动画）在 Windows GPU 占用和 Mac CPU 唤醒数上的实际降幅，记录优化前后同口径数据，回填到 GPU 调查报告或提升到 architecture。
- 在 Windows 真机上做建议 3 的对照实验：通过 Tauri `additionalBrowserArgs` 传 `--disable-direct-composition`，测 GPU 降幅 + 透明窗口边缘抗锯齿/点击穿透副作用。
- 调研 Tauri v2 在 Windows 端是否能用 Rust 侧 `windows` crate 实现 VPet 式 `WS_EX_LAYERED` 钩子（建议 5 的可行性预研），判断是否能做成"低功耗模式"可选项。
- 可选：在 BongoCat/OpenPets/ai-bubu 真机上各取一次空闲态 GPU 样本，验证"硬扛"派的实际数值，与本报告源码推断互相印证。
- 如果建议 1 落地，在 Windows 端建立"空闲态 GPU 占用"回归基线，避免后续改动悄悄回退。

## 参考链接

### 竞品仓库
- BongoCat: https://github.com/ayangweb/BongoCat
  - tauri.conf.json: https://raw.githubusercontent.com/ayangweb/BongoCat/master/src-tauri/tauri.conf.json
  - lib.rs: https://raw.githubusercontent.com/ayangweb/BongoCat/master/src-tauri/src/lib.rs
  - Topmost 轮询线程: https://raw.githubusercontent.com/ayangweb/BongoCat/master/src-tauri/src/plugins/window/src/commands/windows.rs
  - Live2D 渲染: https://raw.githubusercontent.com/ayangweb/BongoCat/master/src/utils/live2d.ts
- OpenPets: https://github.com/alvinunreal/openpets
  - pet-window.ts: https://raw.githubusercontent.com/alvinunreal/openpets/main/apps/desktop/src/pet-window.ts
  - main.ts: https://raw.githubusercontent.com/alvinunreal/openpets/main/apps/desktop/src/main.ts
  - pet-motion-engine.ts: https://raw.githubusercontent.com/alvinunreal/openpets/main/apps/desktop/src/pet-motion-engine.ts
- NekoAI: https://github.com/nucket/NekoAI
  - tauri.conf.json: https://raw.githubusercontent.com/nucket/NekoAI/main/src-tauri/tauri.conf.json
  - lib.rs: https://raw.githubusercontent.com/nucket/NekoAI/main/src-tauri/src/lib.rs
  - PetRenderer: https://raw.githubusercontent.com/nucket/NekoAI/main/src/pets/PetRenderer.tsx
  - useIdleSequencer: https://raw.githubusercontent.com/nucket/NekoAI/main/src/hooks/useIdleSequencer.ts
- ai-bubu: https://github.com/funAgent/ai-bubu
  - tauri.conf.json: https://raw.githubusercontent.com/funAgent/ai-bubu/main/packages/app/src-tauri/tauri.conf.json
  - lib.rs: https://raw.githubusercontent.com/funAgent/ai-bubu/main/packages/app/src-tauri/src/lib.rs
  - SpriteRenderer: https://raw.githubusercontent.com/funAgent/ai-bubu/main/packages/app/src/pet/renderers/SpriteRenderer.vue
  - PetRenderer: https://raw.githubusercontent.com/funAgent/ai-bubu/main/packages/app/src/pet/PetRenderer.vue
  - mood-animations.css: https://raw.githubusercontent.com/funAgent/ai-bubu/main/packages/app/src/pet/mood-animations.css
- VPet: https://github.com/LorisYounger/VPet
  - MainWindow.xaml: https://raw.githubusercontent.com/LorisYounger/VPet/main/VPet-Simulator.Windows/MainWindow.xaml
  - MainWindow.xaml.cs: https://raw.githubusercontent.com/LorisYounger/VPet/main/VPet-Simulator.Windows/MainWindow.xaml.cs
  - Win32.cs: https://raw.githubusercontent.com/LorisYounger/VPet/main/VPet-Simulator.Windows/Function/Win32.cs
  - PNGAnimation.cs: https://raw.githubusercontent.com/LorisYounger/VPet/main/VPet-Simulator.Core/Graph/PNGAnimation.cs
  - Picture.cs: https://raw.githubusercontent.com/LorisYounger/VPet/main/VPet-Simulator.Core/Graph/Picture.cs
  - MainLogic.cs: https://raw.githubusercontent.com/LorisYounger/VPet/main/VPet-Simulator.Core/Display/MainLogic.cs

### z-pet 内部关联
- GPU 调查报告：`docs/navigation/2026-06-25-windows-vs-mac-gpu-investigation.md`
- 竞品总览：`docs/navigation/2026-06-19-desktop-pet-competitor-research.md`
- OpenPets 深拆：`docs/navigation/2026-06-19-openpets-deep-dive.md`
- 窗口架构事实：`docs/architecture/host-shell-windowing.done.md`
- 空闲动画声明：`src/styles/pet-stage.css:726-729`
- 动画关键帧：`src/styles/motion-keyframes.css:279-299`
- Tauri 配置事实：`src-tauri/tauri.conf.json`
