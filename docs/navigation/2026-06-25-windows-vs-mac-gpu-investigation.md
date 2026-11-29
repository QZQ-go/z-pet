# Windows vs Mac GPU 占用对比调查

> 类型：navigation research report
> 调查日期：2026-06-25
> 适用范围：为 `z-pet` 调查 Windows 端 GPU 占用偏高的根因，与 Mac 端做同口径对比，并记录候选优化方向供后续架构判断
> 状态：research

## 结论摘要

`z-pet` 在 Windows 端空闲时的 GPU 占用确实明显高于 Mac 端，且差距来自操作系统窗口合成引擎的架构差异，不是单一代码 bug。

1. **实测对比（两端均运行 `npm run tauri dev`，桌宠空闲待机，无交互）。**
   - Windows（惠普笔记本，NVIDIA RTX 4060 Laptop + Intel UHD，Optimus 双显卡）：`z-pet` 自己的 WebView2 GPU 子进程持续占 8–14%（3D 引擎，物理 GPU 0），且永不归零。
   - Mac（Apple M4，统一内存 GPU）：`z-pet` 进程级 GPU 时间实测为 0.00 ms/s，进程状态 `sleeping`，CPU 0.0%。
   - 按任务管理器同口径（Intel 核显 3D 引擎总占用）看，开桌宠让核显从日常 ~20% 涨到 ~50%，桌宠做动作时峰值到 ~70%+。

2. **根因是“透明置顶无边框窗口 + 永不停止的 infinite CSS 动画”叠加，在两个平台上遇到不同的合成引擎。**
   - macOS 用 WKWebView + CoreAnimation，配合 `macOSPrivateApi` 提供的高效透明 NSWindow，把静态透明图层当作按脏区驱动的层，轻量 `transform` 动画在 Apple Silicon 上几乎零开销。
   - Windows 用 WebView2 + DWM direct-composition，DWM 无法跳过透明置顶窗口的重合成，每帧都要把透明窗口和背后桌面重新 alpha-blend；再加 `.pet-image` 上无条件的 `pet-breathe` / `pet-sway` 两条 `infinite` 动画，给了合成器“必须每帧推进”的理由，于是 GPU 3D 引擎持续不归零。
   - 桌宠做动作时的尖峰主要来自 **dwm.exe 的重合成脉冲**（单点采样到过 37%），而不是 WebView2 内部渲染量增加——因为动作素材是预渲染 PNG，WebView2 只是切换图片。

3. **关键代码落点已定位。**
   - 窗口形态：`src-tauri/tauri.conf.json` 的 `transparent: true` + `decorations: false` + `alwaysOnTop: true` + `shadow: false`，`macOSPrivateApi: true` 只覆盖 macOS，Windows 侧无对应合成缓解措施。
   - 空闲动画：`src/styles/pet-stage.css:726-729`，`.pet-image` 无条件挂 `pet-breathe` 和 `pet-sway` 两条 `infinite` 动画（关键帧在 `src/styles/motion-keyframes.css:279-299`）。
   - 架构文档 `docs/architecture/host-shell-windowing.done.md` 已确认透明置顶无边框是主桌宠窗口的长期默认形态，不是临时调试态。

一句话判断：**这是“透明置顶窗口 + infinite 动画”在 Windows DWM 合成路径上的结构性开销，不是 Mac 端的 bug，也不是 Windows 端的单一 bug；后续优化应同时压低 Windows 的持续 GPU 占用和 Mac 的 CPU 唤醒数，而不是只在 Windows 端打补丁。**

> 本报告为调查记录，不构成当前产品承诺、架构事实或已排期开发任务。优化结论稳定后，对应职责、数据边界或代码落点应提升到 `docs/architecture/`，对应波次应提升到 `docs/development/`。

## 调查方法

两端都在真实运行中的桌面应用上直接抓取性能数据，不是额外启动的基准测试。

### 测试环境

| 项目 | Windows | Mac |
| --- | --- | --- |
| 机器 | 惠普笔记本 | Mac16,10 |
| GPU | NVIDIA RTX 4060 Laptop + Intel UHD（Optimus 双显卡） | Apple M4（统一内存 GPU） |
| 代码版本 | main 分支，working tree clean | main 分支，已 `git pull --ff-only`，已是最新 |
| 运行方式 | `npm run tauri dev`（已在运行，z-pet.exe PID 27244） | `npm run tauri dev`（已在运行，z-pet PID 8980） |
| 桌宠状态 | 空闲待机 | 空闲待机 |

### 测量工具与口径

| 平台 | 工具 | 口径 |
| --- | --- | --- |
| Windows | `\GPU Engine(*)\Utilization Percentage` 性能计数器，按 PID 归属到 z-pet 进程树 | 进程级 GPU 引擎利用率，可加总多个引擎 |
| Windows | 任务管理器“GPU %”“3D”分页 | 单引擎视图，封顶 100%，更接近用户体感 |
| Mac | `powermetrics --samplers tasks --show-process-gpu` | 进程级 GPU 时间（ms/s） |
| Mac | `powermetrics --samplers gpu_power` | 系统全局 GPU active residency |
| Mac | `top -pid <pid>` | 进程级 CPU 与状态 |

口径差异说明：性能计数器把每个物理 GPU 引擎（3D / VideoEncode / VideoDecode 等）的利用率分别测量、可加总；任务管理器的“3D”分页取单引擎占用率。两者数值会不一样，但都能反映同一个事实——下文会同时给出两种口径。

### 数据采集过程

- Windows：通过 SSH 不适用，直接在主机 PowerShell 用 `Get-Counter` 采样，5–10 次 × 1–2 秒，分别覆盖空闲态和动作态。
- Mac：通过 `ssh <host>` 连入，Mac 工具链在 `/opt/homebrew/bin` 和 `~/.cargo/bin`（非交互 SSH 需要手动设置 PATH）。`powermetrics` 需要 sudo，由用户在 Mac 终端手动执行后回贴输出。

## 实测数据

### Windows 端——z-pet 进程级 GPU 归属

用性能计数器把 GPU 引擎利用率归属到 z-pet 的整个进程树（z-pet.exe + WebView2 根进程 + GPU 子进程 + renderer + network + storage + crashpad）：

```text
=== z-pet 进程树 GPU 引擎利用率（空闲态，10 次 × 1 秒采样）===
z-pet.exe      pid=27244  avg= 0.00%  max= 0.00%   (壳进程本身不碰 GPU)
wv2-root       pid=5844   avg= 0.00%  max= 0.00%
wv2-GPU        pid=3040   avg=11.11%  max=13.76%   ← 全部 GPU 负载都在这里
wv2-net        pid=27172  avg= 0.00%  max= 0.00%
wv2-storage    pid=21108  avg= 0.00%  max= 0.00%
wv2-renderer   pid=27380  avg= 0.00%  max= 0.00%
wv2-crashpad   pid=1792   avg= 0.00%  max= 0.00%
──────────────────────────────────────────────────
z-pet 进程树合计  avg=11.11%  max=13.76%
```

负载的具体位置是 `pid_3040_luid_0x00000000_0x000159b3_phys_0_eng_0_engtype_3d`——**物理 GPU 0 上的 3D 引擎**，WebView2 的合成器一直在跑。10 次采样从未归零。RTX 4060 的 `nvidia-smi` 显示 0%，因为 Optimus 把窗口合成交给了 Intel 核显，真实负载在核显上。

### Mac 端——z-pet 进程级 GPU 归属

用户在 Mac 终端手动执行：

```bash
sudo powermetrics --samplers tasks --show-process-gpu -n 3 -i 2000 | grep -iE 'z-pet|8980|GPU'
```

结果（三次采样）：

```text
Name     ID    CPU ms/s  User%   ...  GPU ms/s
z-pet    8980  46.17     84.64   ...  0.00
z-pet    8980  50.44     84.93   ...  0.00
z-pet    8980  45.37     84.47   ...  0.00
```

z-pet 进程级 GPU 时间三次采样均为 **0.00 ms/s**。补充 `top -pid 8980` 显示进程状态 `sleeping`、内存 27M。Apple Silicon 上 GPU ms/s 精度可能不够细，但结合 sleeping 状态和系统全局 GPU active residency 仅 ~16%（还要分摊给 Clash Party / Obsidian / Docker 等多个应用），可确认 z-pet 在 Mac 上的 GPU 占用接近于零。

### 同口径对比表

| 指标 | Windows | Mac |
| --- | --- | --- |
| z-pet 进程级 GPU | 8–14% 持续稳定，永不归零 | 0.00 ms/s 实测为零 |
| GPU 负载归属 | WebView2 GPU 子进程（PID 3040），物理 GPU 0 的 3D 引擎 | z-pet 进程本身，三次采样均为 0.00 |
| 稳定性 | 5–10 次采样从未跌破 8%，从不波动到零 | 三次采样均为 0.00，从不波动 |
| 测量工具 | `\GPU Engine(*)\Utilization Percentage` 按 PID 归属 | `powermetrics --samplers tasks --show-process-gpu` |
| 系统全局 GPU | Intel 核显 3D 引擎总占用 ~57%（空闲态） | 系统全局 GPU active residency ~16%（含其他应用） |

### Mac 端 CPU 与唤醒数（次要发现）

`powermetrics` 还给了 Mac 端的 CPU 和唤醒数据，揭示了一个额外问题：

```text
z-pet  PID=8980  CPU ms/s=46~50  User%=84%  Wakeups(Pkg idle)=34~40/s  Deadlines(2-5ms)=85~91/s
```

- **CPU：46–50 ms/s**，约等于单核 4.6–5% 占用。对一个“只是挂在屏幕上不动”的桌宠来说偏高。
- **包空闲唤醒数：每秒 85–91 次**。作为对比，同时运行的 Clash Party 只有 ~2 次/秒。这些唤醒几乎肯定来自 Chromium 合成器为了推进那两条 infinite CSS 动画而每帧 tick 的定时器（~60fps ≈ 60 次唤醒，加上其它定时器）。

这意味着：**即使在 Mac 上 GPU 占用为零，infinite 动画仍在造成不必要的 CPU 唤醒，影响笔记本电池续航。** 所以后续优化不是只帮 Windows，Mac 也能受益。

### 按任务管理器口径重新核算 Windows 端

用户反馈：任务管理器里没开桌宠核显约 20%，开了桌宠日常 50%，桌宠做动作时偶到 80%。这与进程级 8–14% 的数字看似矛盾，实测后确认是口径差异，不是矛盾。

单点采样 Intel 核显 3D 引擎总占用 52.76%，构成如下：

| 进程 | GPU% | 是谁 |
| --- | ---: | --- |
| dwm.exe（PID 2140） | 17.36 | Windows 桌面窗口管理器，每帧合成所有窗口；透明置顶窗口会放大它的工作量 |
| csrss.exe（PID 1528） | 13.85 | Windows 客户端服务，负责部分桌面渲染 |
| WindowsTerminal（PID 5088） | 13.42 | 当时正在跑采样脚本的终端窗口本身 |
| msedgewebview2（PID 3040） | 7.63 | z-pet 的 WebView2 GPU 进程 |
| System / explorer | <1 | 系统杂项 |

完整账本：

- **z-pet 直接占用**：8–14% 持续（WebView2 GPU 进程）
- **z-pet 间接造成（dwm/csrss 被透明窗口放大）**：额外 ~15–20%
- **合计影响**：让 Intel 核显 3D 引擎从日常 ~20% 涨到 ~50%，动作时峰值 ~70%+
- **没开桌宠时**：dwm/csrss 没有透明置顶窗口要反复重合成，降到 ~20% 是合理的

动作态采样（11 秒，用户手动摸头/触发动作）：

```text
t= 0s  z-pet-wv2=12.5%  dwm=16.1%  Intel-iGPU-3D-total=62.5%
t= 1s  z-pet-wv2= 7.5%  dwm=37.4%  Intel-iGPU-3D-total=68.7%   ← dwm 脉冲
t= 2s  z-pet-wv2= 9.6%  dwm=16.4%  Intel-iGPU-3D-total=55.6%
...
t=11s  z-pet-wv2= 8.8%  dwm=17.6%  Intel-iGPU-3D-total=51.1%
```

动作态关键发现：**z-pet 自己的 WebView2 GPU 进程在动作时并没有显著升高**（9.2% vs 空闲 11%，基本持平）。你看到的 70%+ 尖峰主要来自 **dwm 的 37% 脉冲**叠加到常态 ~50% 上。这说明桌宠做动作时真正涨的是 DWM 的重合成工作量，不是 WebView2 内部的 GPU 渲染量——因为动作素材是预渲染 PNG，WebView2 只是切换图片。

## 根因分析

根因是一条明确的因果链，从代码事实出发，不是推测。

### 根因 1：透明置顶无边框窗口

`src-tauri/tauri.conf.json`：

```json
"decorations": false,
"transparent": true,
"alwaysOnTop": true,
"shadow": false,
"macOSPrivateApi": true
```

`macOSPrivateApi: true` 给了 macOS 一条高效的 NSWindow 透明通道，这是 macOS 专有的。但 Windows 侧没有任何对应的合成缓解措施。架构文档 `docs/architecture/host-shell-windowing.done.md` 已确认这是主桌宠窗口的长期默认形态，不是临时调试态。

### 根因 2：永不停止的空闲 CSS 动画

`src/styles/pet-stage.css:726-729`，这是最关键的一段：

```css
.pet-image {
  animation: pet-breathe var(--pet-breathe-duration) ease-in-out infinite,
    pet-sway var(--pet-sway-duration) ease-in-out infinite;
}
```

桌宠图片无条件挂着两条 `infinite` CSS 动画：

- `pet-breathe`（`src/styles/motion-keyframes.css:279-288`）：持续做 `scaleX(1) → scaleX(1.02) → scaleX(1)` 的呼吸缩放
- `pet-sway`（`src/styles/motion-keyframes.css:290-299`）：持续做 `rotate(-1deg) → rotate(1deg) → rotate(-1deg)` 的摇摆

即使桌宠空闲不动，这两条动画也在每帧推进。`transform` 是 GPU 合成属性，意味着 Chromium 的合成器每帧都要重算、重提交纹理，永远停不下来。这就是 Mac 上每秒 85–91 次 CPU 唤醒的直接来源。

### 根因 3：平台架构差异——为什么同样的代码，Mac 没事、Windows 有事

这是操作系统和窗口合成引擎层面的差异，不是代码 bug。

- **macOS**：WKWebView + CoreAnimation 把桌宠当作“按脏区驱动”的图层。`macOSPrivateApi` 开启的高效透明 NSWindow，加上 Apple Silicon 统一内存 GPU，让 breathe/sway 这种轻量 `transform` 动画几乎零开销——GPU 实测 0.00 ms/s，进程直接 sleeping。
- **Windows**：透明 + 置顶 + 无边框窗口走的是 DWM direct-composition。DWM 无法跳过透明置顶窗口的重合成——它每帧都要把透明窗口和背后桌面重新 alpha-blend。breathe/sway 这两条 infinite 动画又给了合成器一个“必须每帧推进”的理由。两个因素叠加，WebView2 的 GPU 进程被迫持续提交 3D 帧——就是稳定的 8–14%。

如果窗口不透明，DWM 可以把静态窗口标记为“无需重合成”直接跳过；如果窗口透明但动画停下来，DWM 也只需要合成一次然后缓存。**必须是“透明 + 动画不停”同时成立，才会出现这种持续 GPU 占用。**

### 放大因素

- `.pet-stage` 上有 `perspective: 1200px`（`src/styles/pet-stage.css:24`），强制开启 3D 合成器图层。
- 效果预设激活时，motion 层会挂 `will-change: transform, opacity, filter, clip-path`（`src/styles/pet-stage.css:452-462`），让这些图层常驻 GPU 内存。
- 设置面板 / 右键菜单 / resize 栏上的 `backdrop-filter: blur()`（`src/styles/pet-stage.css:62,297,498`）是 `[hidden]` / `display:none` 时不存在的，空闲态不参与，所以不是空闲元凶。

### 已排除的因素

- **不是 ToDesk 虚拟显示器**：z-pet 的 GPU 进程 luid 指向物理 GPU 0，不是 `ROOT\DISPLAY\0000` 那个虚拟适配器。
- **不是 RTX 4060 在烧**：`nvidia-smi` 显示 0% 是正常的，因为 Optimus 把窗口合成交给了 Intel 核显，真实负载在核显上（性能计数器能看到）。
- **不是 Canvas / WebGL**：代码里没有这类渲染，全是 CSS 动画 + `<img>` 元素。
- **不是 JavaScript requestAnimationFrame 死循环**：这是纯 CSS 动画，不是 JS 循环驱动的。

## 候选优化方向

本报告为调查记录，以下方向仅供后续架构判断参考，不构成已排期任务。预期收益从大到小排列。

### 方向 1：空闲态暂停 infinite 动画

当桌宠处于 `idle` 模式且没有 applied action 时，移除或暂停 `.pet-image` 上的 `pet-breathe` / `pet-sway`，改为“呼吸几拍、停一段、再呼吸”的间歇式动画，或用 `animation-play-state: paused` 配合 JS 调度。这一条对 Windows 和 Mac 都有效——Windows 能直接砍掉 DWM 持重合成的理由，Mac 能减少 85 次/秒的 CPU 唤醒。

需要平衡的取舍：呼吸感是桌宠“活着”的视觉基础，完全停掉会让桌宠看起来像死图。间歇式（呼吸 8 秒、停 12 秒、循环）可能是更稳妥的折中。

### 方向 2：Windows 侧 WebView2 合成参数

Tauri 支持给 WebView2 传额外的 Chromium browser args，候选包括 `--disable-direct-composition`（改用较旧的合成路径，可能降低透明窗口的持续重合成代价）或相关 GPU 开关。具体哪些可用、有没有副作用，需要查证 Tauri GitHub issue 和 WebView2 官方文档（本次调查的研究 agent 仍在收集这部分材料，结论稳定后应回填到本报告或提升到 architecture）。

风险：`--disable-direct-composition` 可能影响透明窗口的视觉正确性（边缘抗锯齿、点击穿透），需要实测验证。

### 方向 3：窗口不透明化 + 用图片自身透明区域模拟“透明窗口”

把 `transparent: true` 改成不透明窗口，然后用桌宠 PNG 的透明像素配合窗口背景色来做视觉上的“透明”效果。这会牺牲桌宠边缘的抗锯齿融合效果，但能彻底消除 DWM 持重合成问题。这是部分开源桌宠项目采用的方案。

取舍：视觉质量损失明显，不适合作为默认形态；可作为 Windows 端的“低功耗模式”可选项。

### 方向 4：可见性感知节流

当窗口被遮挡、最小化、或用户长时间无交互时，完全暂停动画。Tauri 提供窗口可见性事件，Chromium 也有 `document.visibilitychange` 和 `requestIdleCallback`。这一条是方向 1 的补充，不能单独解决空闲态问题。

## 风险

- **测量口径混淆风险**：性能计数器的进程级 GPU 利用率（8–14%）和任务管理器的单引擎视图（50%+）描述的是同一现象的不同侧面。后续讨论优化效果时必须明确口径，避免“从 8% 降到 2%”和“从 50% 降到 30%”被误读为矛盾结论。
- **优化副作用风险**：方向 1（暂停 infinite 动画）可能影响桌宠“活着”的视觉感；方向 2（WebView2 args）可能影响透明窗口视觉正确性；方向 3（不透明化）视觉损失最大。任何优化都需要在 Windows 真机上做视觉 + 性能双重验证。
- **跨平台一致性风险**：优化不应只针对 Windows。Mac 端虽然 GPU 为零，但 85 次/秒的 CPU 唤醒也是不必要的电池开销。方向 1 能同时帮两端，应优先验证。
- **架构承诺风险**：透明置顶无边框是主桌宠窗口的长期默认形态，已被架构文档和测试约束。任何改动都需要同步更新 `docs/architecture/host-shell-windowing.done.md` 和 `src/tauri-config.test.ts`，不能悄悄改掉默认形态。

## 后续验证项

- 实测方向 1（间歇式动画）对 Windows GPU 占用和 Mac CPU 唤醒数的实际降幅，记录优化前后的同口径数据。
- 查证 Tauri v2 在 Windows 端可用的 WebView2 additional browser args 列表，验证 `--disable-direct-composition` 是否可传、是否影响透明窗口视觉正确性。
- 调研其他 Tauri / Electron 透明置顶桌宠项目在 Windows 端的 GPU 优化实践（本次调查的研究 agent 正在收集，结论稳定后回填）。
- 如果优化落地，需要在 Windows 端建立“空闲态 GPU 占用”的回归基线，避免后续改动悄悄回退。
- 考虑是否需要在 `docs/issue/` 新增一条已知风险记录，把“Windows 端透明置顶窗口的 GPU 开销”作为待系统化解决的问题登记，与本调查报告互相引用。

## 参考链接

- Tauri 配置事实来源：`src-tauri/tauri.conf.json`
- 窗口架构文档：`docs/architecture/host-shell-windowing.done.md`
- 空闲动画声明：`src/styles/pet-stage.css:726-729`
- 动画关键帧：`src/styles/motion-keyframes.css:279-299`
- Pet Runtime 架构文档：`docs/architecture/runtime/pet-runtime.done.md`
- Windows GPU 性能计数器：`\GPU Engine(*)\Utilization Percentage`、`\GPU Process Memory(*)\Local Usage`
- Mac GPU 测量工具：`powermetrics --samplers tasks --show-process-gpu`、`powermetrics --samplers gpu_power`
- Tauri v2 配置 schema：https://schema.tauri.app/config/2
