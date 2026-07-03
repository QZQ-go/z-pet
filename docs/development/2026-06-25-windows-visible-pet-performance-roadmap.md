# Windows Visible Pet Performance Roadmap

> 状态：active / WebView 路线收口中；已完成首轮工程化落地；Windows 默认可见 idle 已确定为持续 `30fps`；本路线后续不再继续围绕 `24fps` / `15fps` / CSS 微调作为主优化方向；下一阶段转向 `docs/development/2026-06-26-windows-native-pet-surface-spike.md` 验证 Windows 原生桌宠渲染面是否值得升级为可选低功耗后端
> 创建日期：2026-06-25
> 关联调查：`docs/navigation/2026-06-25-windows-vs-mac-gpu-investigation.md`、`docs/navigation/2026-06-25-competitor-windows-gpu-strategy.md`

## 背景

2026-06-25 的两份 navigation 调查确认：当前主桌宠窗口在 Windows 上存在持续 GPU 占用偏高的问题。直接原因不是单个渲染 bug，而是 `transparent: true` + `alwaysOnTop: true` + `decorations: false` 的透明置顶无边框窗口，在 Windows DWM 合成路径下遇到持续运行的桌宠动画后，会持续触发 WebView2 GPU 进程和桌面合成器工作。

同时，桌宠的核心产品气质要求：**当用户能看到桌宠时，桌宠应保持生命感**。本路线首轮选择了“不默认关闭可见 idle 动画”的同体验优化方向，优化目标从“让 GPU 归零”调整为“在持续可见动画存在的前提下，减少透明合成面积、降低不必要的合成提交、减少复杂图层和昂贵 CSS 效果”。

2026-06-26 首轮实现后需要修正判断：工程入口、driver、窗口面积收敛、测量脚本和 Windows 低功耗入口已经落地，但当前 Windows 采样尚未稳定证明默认 `30fps` 持续 idle 能显著降低 WebView2 / DWM 占用。后续推进必须先用同机 A/B 判断“持续可见 idle 动画”是否就是默认路线的性能天花板，不能继续把新增小优化等同于性能问题已经解决。

2026-06-26 进一步决策：本路线不再追踪 Mac 对照数据，只保留 Windows 透明置顶窗口这条实际问题线。Mac 端如果未来出现独立性能问题，应另开任务，不再阻塞本文验收或归档。

2026-06-26 结合竞品 navigation 复盘后，路线判断再次收敛：BongoCat、OpenPets、ai-bubu 等同栈 Tauri / Electron 透明置顶 Web 窗口项目没有找到架构级低功耗解法，基本都在承受透明 WebView / Chromium 合成成本；NekoAI 的 canvas / rAF 低帧切图证明“移除 CSS infinite transform”是合理止血，但仍不能改变透明 WebView 常驻合成的上限；VPet 的 WPF 原生分层窗口与线程步进帧才是公开竞品中最接近结构性解决 Windows 桌宠功耗的路线。因此本文后续定位从“继续寻找 WebView 默认 idle 参数最优点”调整为“记录 WebView 路线已完成的收口工作，并把新的验证入口交给 Windows native pet surface spike”。

## 目标

1. 在不破坏桌宠可见生命感的前提下，降低 Windows 端空闲可见态的 GPU / DWM 合成压力。
2. 保持现有跨平台代码结构不分叉；本路线的测量和验收只覆盖 Windows。
3. 避免演化成两套独立渲染框架。实现上应采用共享调度与共享 CSS/DOM 结构，通过平台 profile 调整参数和启用程度。
4. 建立 Windows 前后对比测量口径，让后续性能优化能复测、能回归。
5. 为后续 Windows 原生桌宠渲染面 spike 提供明确基线、边界和回退依据。

## 非目标

- 不默认关闭可见 idle 动画。间歇式 idle 的 rest 段会让桌宠在可见态完全停止视觉动势，已经判定不符合本项目依赖图片动画生命感的产品气质；低功耗策略也不能以“周期性完全静止”为默认手段。
- 不把主桌宠默认窗口从透明置顶无边框改成不透明窗口。
- 不在本路线内实现 VPet 式原生分层窗口或 chroma-key 低功耗模式；这类方案只能作为后续 Windows 可选低功耗模式单独评估。
- 不为 Windows 和 Mac fork 两套独立 runtime、DOM 或动作系统。
- 不继续把更多 `24fps` / `15fps` 持续 idle、CSS 合成提示、普通 WebView2 flag 试验视为主线优化；这些只可作为后续 spike 或回归排查中的辅助对照。

## 设计原则

### 共享框架，平台参数

优化实现应分成两层：

1. **共享 performance policy**：描述动画目标帧率、是否启用视觉几何裁剪、是否启用复杂合成提示、是否启用交互态特效降级等策略。
2. **平台 profile**：Windows、Mac 和浏览器开发环境只提供参数差异，例如 idle FPS、窗口透明安全边距、`will-change` 启用时机、Windows 是否降低 blur/filter 强度。

这意味着 Windows 可以更激进，但代码结构仍然是一套。不要出现 `windows-pet-runtime` / `mac-pet-runtime` 这类长期分叉。

平台识别也必须只有一个事实来源。若新增前端 performance profile，它应复用当前 shell / runtime 已经用于 `data-os="windows"`、Tauri runtime 判断和浏览器 fallback 的平台检测链路，不能让 CSS 侧与 TypeScript 侧各自推断平台。

### 可见态仍然持续动

Windows 优化不应把可见 idle 桌宠变成静态图片。Windows 默认可见 idle 固定为持续 `30fps`：这是当前兼顾生命感、可控调度和工程风险的默认策略。间歇暂停已被拒绝作为产品候选，因为它的 rest 段等价于可见态零动画；静止 idle 只保留为性能下界测量，不作为体验方案。

### 先证明收益，再继续堆优化

首轮提交已经证明代码可以被工程化控制，但没有证明默认性能目标已经达成。后续所有新的性能波次都必须先回答两个问题：

1. 同一台 Windows 机器、同一运行方式、同一桌面干扰条件下，当前默认 idle 与候选策略相比是否有稳定的 WebView2 / DWM 降幅。
2. 候选策略的观感是否仍符合桌宠生命感，而不是只在指标上更低。

如果 A/B 显示默认持续 `30fps` 的收益有限，不再继续围绕 `24fps` / `15fps` 这类持续帧率做默认路线的边际优化；应转向低功耗 profile 的视觉幅度 / 特效降级、WebView2 / DWM 实验或 Windows 专属窗口形态预研。间歇式 idle 不再作为候选。

### 先做同体验优化

优先推进不会明显改变两端观感的优化：

- 缩小透明窗口合成面积；
- 降低 idle 动画提交频率但保留持续运动；
- 合并 transform，减少叠层动画；
- 按状态启用 `perspective`、`will-change` 等合成提示。

Windows 专属 CSS 降级（如关闭 `backdrop-filter`、`filter`、复杂阴影）可能改变质感，应放在后续低功耗 profile 或极轻量自动保护里。

## 分波次

### Wave 0：基线与策略骨架

状态：代码骨架已于 2026-06-26 落地；测量入口可用，但优化前后真机基线仍不完整。

目标：先让后续优化有统一入口和同口径验证。

工作项：

- 增加或整理一个前端 performance profile 入口，复用现有 shell 平台事实并输出共享策略参数；业务代码不应到处分散判断 `isWindows`。
- 明确默认 profile：
  - Mac：保持当前视觉质量，除非共享优化本身无视觉差异。
  - Windows：启用更保守的合成预算，但仍保持可见 idle 持续动画。
  - Browser dev：默认接近 Mac / neutral profile，避免浏览器预览被 Windows 桌面壳层问题污染。
- 记录手动基线命令和观测口径：
  - Windows：`Get-Counter '\GPU Engine(*)\Utilization Percentage'`，至少记录 z-pet 进程树 WebView2 GPU 子进程、`dwm.exe` 和当前承载桌面合成的 GPU 3D 总占用。
  - Mac：`powermetrics --samplers tasks --show-process-gpu`、`powermetrics --samplers gpu_power`，同时记录 CPU ms/s 和 wakeups。
  - 两端都记录 commit、运行方式（dev / production）、采样时长、采样间隔、窗口状态、桌宠 scale、打开的交互表面和主要外部干扰源；Windows 端如果采样终端本身带来 GPU 占用，应单独标注。

验收：

- 已有单一策略入口：`src/runtime/pet-performance-profile.ts` 通过 `createPetPerformanceProfile(resolvePlatformOs())` 复用现有平台事实源；主桌宠装配把同一 profile 同步给 runtime，并把 `data-os` 写到 `.pet-stage`，避免 CSS 与业务代码各自推断平台。
- 默认 profile 已明确：Windows idle driver 目标 `30fps`；Mac / Linux / Browser 保持 neutral / high quality `60fps`。profile 还输出 `powerMode` 与 `visualEffects`，主桌宠装配把它们写到 `.pet-stage`，为低功耗视觉降级提供同一策略入口。
- 已有本机测量入口：`npm run ops:measure-visible-pet-performance -- --scenario idle` 会按当前 commit、被测 runtime commit、窗口尺寸、平台、场景和采样参数生成 Markdown 报告草稿，默认输出到 gitignored 的 `local/performance/visible-pet/`；Windows 采样 `\GPU Engine(*)\Utilization Percentage`，macOS 记录 / 可运行 `powermetrics` 命令。
- Windows 报告已区分 `z-pet` 进程树内的 WebView2 3D rows 与同机其他 WebView2 实例，避免把浏览器、其他 WebView2 应用或历史残留进程误算进桌宠指标；报告还为 z-pet 进程树输出 median / p95 sample 摘要，并保留 all related process 视图用于判断外部干扰。
- Windows 报告已支持 `--repeat-runs` / `--repeat-gap-seconds`，可在同一场景下连续采多轮并输出跨轮 mean / median / p95 / max 摘要，降低单次桌面 GPU counter 波动对结论的影响。
- 待补：Windows 真机优化前后性能基线。当前提交只建立测量和策略入口；已有 Windows idle 当前态样本可作记录，但不能替代完整 A/B 基线。Mac 对照已退出本路线范围。

### Wave 1：低频但持续的 idle 动画

状态：shared driver 与 shell-level rendering-active 信号已于 2026-06-26 落地；生命周期收益已落地。Windows 默认可见 idle 已确定为持续 `30fps`。2026-06-26 Windows A/B 显示，仅把持续 idle 从 `30fps` 降到 `24fps` 或 `15fps` 没有稳定优于默认；间歇式 idle 虽然指标较低，但因 rest 段完全停止图片动势，已被产品侧拒绝。

目标：保留可见生命感，同时减少每秒合成提交次数。

工作项：

- 引入可控的 idle animation driver，接管可见 idle 的动画节奏，并移除默认 idle 路径中 `.pet-image` 无条件双 `infinite` CSS 动画。
- 默认目标：
  - Windows idle：默认固定持续 `30fps`，不继续把 `24fps` / `15fps` 作为默认路线候选。
  - Mac idle：可保持原效果或跟随共享 driver 的高质量参数。
  - 触摸反馈、短动作和用户正在拖拽 / resize 时，不强行套用 idle 降频。
- 观感要求：idle 呼吸和微摆必须持续存在，不能出现明显停顿、抽动或与动作切换冲突。

实现提示：

- Wave 1 重点是建立 driver、节流入口、生命周期和测量闭环；动作 preset 与 idle transform 的完整 ownership 清理放到 Wave 2。
- 优先考虑单个共享 animation driver 写入 CSS 变量或单一 transform 输出；如果为了降低首波风险暂时保留局部 CSS 表达，也不能继续让默认 idle 永久挂两条独立 `infinite` animation。
- 如果使用 JS 调度，必须保证隐藏 / 销毁窗口时正确停掉 timer 或 animation frame。

验收：

- 代码侧已引入 `src/runtime/pet-idle-animation-driver.ts`：由 runtime renderer 在没有 applied action 时同步基础 idle motion，driver 通过 `requestAnimationFrame` 按 profile 目标帧率写入 `--pet-idle-translate-y`、`--pet-idle-rotate`、`--pet-idle-scale`。
- 默认 `.pet-image` 上无条件 `pet-breathe` + `pet-sway` 双 `infinite` CSS 动画已移除；基础生命感改由 `.pet-stage[data-pet-idle-motion="active"]:not([data-pet-effect-presets])` 下的 motion layer CSS 变量承接。
- applied action / effect preset 存在时，idle driver 停止并清理 CSS 变量，避免和动作 preset 的 motion layer ownership 竞争。
- driver 在 runtime `detach()`、`document.visibilitychange` hidden 与 shell-level rendering-active false 时清理 animation frame；Rust presence / tray / shortcut 路径更新 `PetVisibilityReason` 时会广播 `z-pet://presence/visibility-changed`，前端 `PetWindowController.onVisibilityChanged()` 把可见性同步给 runtime，覆盖不一定触发页面 visibility 的原生 hide/show 路径。
- 已跑自动验证：`npx vitest run src/runtime/pet-performance-profile.test.ts src/runtime/pet-idle-animation-driver.test.ts src/runtime/pet-runtime-renderer.test.ts src/runtime/pet-runtime.test.ts src/pet-app/runtime-environment.test.ts src/styles-pet-surface.test.ts src/styles-runtime-motion.test.ts`；补充 shell 信号验证已跑 `npx vitest run src/runtime/pet-idle-animation-driver.test.ts src/pet-app/window-listeners.test.ts src/shell/pet-window.test.ts`。
- 待补：使用 `npm run ops:measure-visible-pet-performance -- --scenario idle` 继续采集 Windows WebView2 GPU 子进程 / `dwm.exe` 的重复样本；`--dry-run` 仅用于脚本 smoke，不作为性能证据。Mac CPU wakeups 对比已退出本路线范围。
- 已补：同机 A/B 对比默认持续 `30fps`、持续 `24fps`、持续 `15fps`、间歇式 idle 和静止 idle，报告位于 gitignored 的 `local/performance/visible-pet/ab2-2026-06-26-*.md`。本轮均为 Windows、Tauri dev、idle visible、scale 1、窗口 `392 × 512`、`3 runs × 30s / 1s`，无效 counter sample 为 0；当时运行代码包含本轮 dev-only idle experiment override。
- A/B 结论：持续 `24fps` 与 `15fps` 没有稳定优于默认 `30fps`。默认 `30fps` 的 z-pet WebView median sample mean / DWM avg row mean 为 `1.969%` / `3.33%`；`24fps` 为 `2.102%` / `4.351%`；`15fps` 为 `1.321%` / `4.58%`，且 `15fps` 的 WebView p95 sample mean 升到 `18.707%`。这说明“只降持续帧率”不是当前样本里的可靠解。
- A/B 结论：间歇式 idle（约 `8s` active / `12s` neutral rest）在指标上较低：z-pet WebView median sample mean / median 为 `0.592%` / `0%`，DWM avg row mean / max-row mean 为 `0.791%` / `8.651%`，总 3D 平均 mean 为 `20.996%`。但它的 rest 段等价于可见态完全不做图片动势，对依赖图片动画保持生命感的桌宠是产品灾难；该方向已拒绝，不再作为默认、低功耗或 dev experiment 候选。
- A/B 结论：静止 idle 是 WebView2 下界，z-pet WebView median sample 为 `0%`，但 DWM 波动明显，DWM max-row mean 为 `19.164%`、p95 为 `56.959%`；因此它证明停止持续提交能压低 WebView2 中位数，但不能单独作为 DWM 稳定收益证据，也不作为默认体验承诺。
- 待补：Windows 托盘 / 快捷键隐藏与恢复路径真机 smoke，确认 native visibility event 到达后 idle frame 在隐藏态稳定停止、恢复后可见生命感正常继续。
- 已补：Windows production idle smoke。2026-06-26 在 commit / runtime commit `9125ddd` 运行 `src-tauri/target/release/z-pet.exe`，scale 1、窗口 `392 × 512`、默认持续 `30fps`、`2 runs × 15s / 1s`，报告 `local/performance/visible-pet/2026-06-26-windows-production-idle-default-30fps.md`。本轮因本机 `Get-Counter` 在 `3 × 20s` 下超过工具超时，降为短 smoke，不替代正式 `3 × 30s` 验收。结果：Total avg 3D mean / median / p95 为 `46.97%` / `43.18%` / `50.76%`；z-pet WebView avg row mean `8.149%`，median sample mean `4.167%`，p95 sample mean `34.784%`；DWM avg row mean `5.02%`，DWM max row mean `27.782%`。这说明 production 包可测且 WebView p95 尖峰仍明显，不能视为性能收敛。
- 已补：Windows production low-power idle 短 smoke。2026-06-26 在 runtime `HEAD+low-power-override` 运行 `src-tauri/target/release/z-pet.exe`，通过 `Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE=low-power` 进入 transient 低功耗 profile，scale 1、窗口 `392 × 512`、持续 `15fps`、`2 runs × 15s / 1s`，报告 `local/performance/visible-pet/2026-06-26-windows-production-idle-low-power-15fps.md`。启动后人工 / Win32 枚举确认主窗口 `z-pet` 可见且尺寸为 `392 × 512`，不是隐藏窗口异常。结果：Total avg 3D mean / median / p95 为 `33.591%` / `31.673%` / `35.509%`；z-pet WebView avg row mean `5.543%`，median sample mean `1.945%`，p95 sample mean `25.56%`；DWM avg row mean `0%`，DWM max row mean `0%`。该短 smoke 显示 WebView median 低于默认 production 短 smoke，但样本仍太短且 p95 尖峰仍在，不能替代正式 `3 × 30s` A/B 验收。
- 待补：动作 handoff smoke、Windows 托盘 / 快捷键隐藏恢复 smoke、production 正式 `3 × 30s` 复测；后续低功耗策略只能在持续动势前提下调整幅度、特效或窗口形态，不能使用周期性完全静止。Mac CPU wakeups 对比已退出本路线范围。

### Wave 2：合并 transform 与减少合成层

状态：idle 基础态 transform ownership 已于 2026-06-26 初步收敛；这是减少竞争的代码正确性改进，不应单独解释为已产生性能收益。

目标：减少合成器同时处理的动画层和属性竞争。

工作项：

- 在 Wave 1 的 driver 基础上，把 idle 呼吸和摇摆收敛为单一 transform ownership，而不是由 `.pet-image`、motion wrapper 和动作 preset 分别竞争 `transform` / `rotate`。
- 梳理动作 preset 与 idle transform 的覆盖关系，确保：
  - 动作执行时动作语义优先；
  - idle driver 不覆盖 once 动作；
  - loop 动作如果需要持续生命感，应由 action group 自己声明，而不是叠加默认 idle。
- 避免在空闲态常驻多个 transform wrapper 同时变化。

验收：

- idle 基础态已由 `--pet-idle-transform` 单一 CSS 变量承接 `translateY(...) rotate(...) scale(...)`，只写到可见 face 的 `.pet-motion-frame`；不再同时驱动 image layer 或 idle-only scale wrapper。
- action preset 存在时，`data-pet-effect-presets` 会让 idle selector 退出，由 runtime motion contract 的 frame / tilt / scale / mask layer 接管。
- 待补：Windows 真机观察 idle 到 once / loop action handoff 是否有可见跳变；动作编辑 preview 与 runtime 的逐项视觉对齐仍按既有 motion contract 测试守护。

### Wave 3：透明窗口面积与安全边距收敛

状态：idle / interactive / resize 三档 layout contract 已于 2026-06-26 落地；透明面积已减少，但 Windows 真机 DWM / GPU 收益未稳定复现。

目标：减少 Windows DWM 需要持续 alpha-blend 的透明窗口面积。

工作项：

- 基于当前桌宠视觉几何，重新评估主窗口默认尺寸、安全边距、菜单弹出空间、resize overlay 空间。
- 把现有布局合同作为显式输入：`PET_STAGE_BASE_WIDTH_PX = 320`、`PET_STAGE_BASE_HEIGHT_PX = 440`、`PET_LAYOUT_SAFE_INSET_PX = 72`、`resolvePetWindowLayout()` 的 effective window size，以及 `src-tauri/tauri.conf.json` 的隐藏启动默认窗口尺寸都需要一起核对。
- 优先缩小长期空闲态窗口面积；菜单、resize editor 或特殊交互态可以临时扩大或使用独立窗口承载。
- 确认多 DPI、窗口位置持久化、拖拽、点击穿透、右键菜单、resize editor 不被破坏。
- 保持主窗口 resize / scale factor 回调的边界：观察到的窗口尺寸可以触发布局纠偏和草稿预览，但不能直接持久化为 `PetPreferences.petScale`。
- 保持 asset geometry / resize overlay 的可用性边界：几何 pending、failed 或 fallback 不能隐藏 resize 操作，也不能让窗口面积收敛依赖某个素材一定能产出精确 transparent bounds。

风险：

- 这是 1-4 中风险最高的一项，会触碰 Host Shell / Windowing、visual geometry 和 control surface 的边界。
- 若改变主窗口默认尺寸或长期窗口形态，需要同步 `docs/architecture/host-shell-windowing.done.md` 和 `src/tauri-config.test.ts`。

当前尺寸事实：

- `src-tauri/tauri.conf.json` 仍使用隐藏启动默认尺寸 `360 × 480`，用于启动阶段的透明隐藏窗口。
- `resolvePetWindowLayout(1, false)` 的 scale 1 idle runtime window size 已收敛为 `392 × 512`，来自 `320 × 440` subject frame 加四边 `36px` idle safe inset。
- `interactive-overlay` layout 仍保留四边 `72px` safe inset，scale 1 尺寸为 `464 × 584`，用于右键菜单、本地 settings panel 等主窗口内 Web 浮层。
- `resize-editing` layout 仍保留四边 `72px` safe inset，并额外预留 `114px` resize control allowance；独立 resize editor 的 slider window 也继续按交互态 safe inset 预算底部控件空间。
- `src/tauri-config.test.ts` 已显式记录隐藏启动尺寸和 idle runtime layout 不同；后续若继续收缩透明面积，必须同时核对 Tauri 隐藏启动尺寸、runtime layout contract、CSS `--pet-safe-inset`、resize editor handoff 和窗口位置持久化。

已落地边界：

- `resolvePetLayoutContract()`、CSS `--pet-safe-inset`、`resolveSubjectFrameAnchorPoint()`、initial reveal / saved window position / resize correction 已改为显式接收 window layout mode，避免单独改小常量破坏窗口锚点与 native resize echo 判断。
- Control Surface 是主窗口 layout mode 的事实来源：无交互浮层时使用 `idle`，右键菜单 / 本地 settings panel 打开时使用 `interactive-overlay`，主窗口 resize chrome 或 resize exit settling 时使用 `resize-editing`。
- idle 默认窗口位置、离屏 fallback、独立 resize editor handoff 和最终 bottom-center 回位均已随 `36px` idle safe inset 更新测试护栏。
- 已跑自动验证：`npx vitest run src/pet-app/layout.test.ts src/pet-app/scale-style.test.ts src/pet-app/window-layout.integration.test.ts src/pet-app/app.integration.test.ts src/tauri-config.test.ts`。
- 已补 Windows idle 同机前后对比采样，均为 Tauri dev、idle visible、scale 1、20s / 1s。早期宽口径报告：Wave 3 前运行态为 `.worktrees/perf-wave3-before` 的 commit `3d77a1b`，scale 1 runtime window `464 × 584`，报告 `local/performance/visible-pet/2026-06-26T01-35-10-windows-idle-wave3-before.md`；Wave 3 后运行态为 commit `8249d71`，scale 1 idle runtime window `392 × 512`，报告 `local/performance/visible-pet/2026-06-26T01-30-03-395Z-windows-idle.md`。
- 早期宽口径采样捕获到旧版 `z-pet.exe` PID `30776`、新版 `z-pet.exe` PID `34364` 和对应 WebView2 子进程。相关进程 3D rows：`dwm` 平均从 `5.945%` / 最大 `20.818%` 变为 `0%` / `0%`；`msedgewebview2` 平均从 `1.717%` / 最大 `14.354%` 变为 `1.813%` / 最大 `14.247%`。summed total 3D 平均从 `43.109%` 变为 `24.487%`，但该口径尚未区分 z-pet 进程树内 WebView2 与同机其他 WebView2，且同机存在非 z-pet 3D counter 实例，不能当作桌宠独占收益。
- 已用改进后的 z-pet process-tree 口径复测一轮：Wave 3 前运行态为 `.worktrees/perf-wave3-before-process-tree` 的 commit `3d77a1b`，窗口 `464 × 584`，报告 `local/performance/visible-pet/2026-06-26T01-49-00-windows-idle-wave3-before-process-tree.md`；Wave 3 后运行态为 commit `bacd250`，窗口 `392 × 512`，报告 `local/performance/visible-pet/2026-06-26T01-46-00-windows-idle-wave3-after-process-tree.md`。z-pet process-tree WebView2 3D rows 从平均 `2.794%` / 最大 `14.733%` 变为平均 `2.999%` / 最大 `11.26%`；all related `dwm` rows 从平均 `0.983%` / 最大 `10.72%` 变为平均 `4.53%` / 最大 `15.196%`。该复测没有稳定复现 DWM 下降，说明当前 Windows GPU counter 对外部桌面状态和采样时机很敏感；Wave 3 的确定收益应表述为“减少透明合成面积并降低 DWM 工作的理论与局部观测风险”，不能只凭单次 counter 断言稳定 GPU 降幅。
- 已用 `--repeat-runs` 跑通一轮当前 runtime 短实测 smoke：commit `42344c4`，窗口 `392 × 512`，3 runs × 5s，报告 `local/performance/visible-pet/2026-06-26T01-57-00-windows-idle-repeat-current.md`。z-pet WebView avg row 的跨轮 mean / median / p95 / max 为 `2.601%` / `1.664%` / `4.608%` / `4.608%`；第三轮出现 `10.04%` p95 / max spike，证明后续正式验收应使用重复采样和分位数，而不是只看单轮平均值。该 smoke 采样时长短于正式建议的 30s，只用于验证重复采样链路。
- 已补一轮更接近正式口径的当前默认 idle 实测：commit / runtime commit `2b6ff9d`，Tauri dev、idle visible、scale 1、窗口 `392 × 512`，3 runs × 20s / 1s，报告 `local/performance/visible-pet/2026-06-26T02-44-53-644Z-windows-idle.md`。z-pet process-tree WebView2 avg row 的跨轮 mean / median / p95 / max 为 `3.421%` / `2.856%` / `4.888%` / `4.888%`；z-pet WebView median sample mean / median / p95 / max 为 `2.373%` / `2.367%` / `2.387%` / `2.387%`；z-pet WebView p95 sample mean / median / p95 / max 为 `7.137%` / `2.839%` / `16.059%` / `16.059%`。该报告采样时同机仍存在非 z-pet WebView2 实例和其他非 z-pet 3D counter，适合记录当前默认 idle 进程树口径，不应单独解释为低功耗收益。
- 待补：Windows context-menu / resize / settings 交互态采样、production 正式 `3 × 30s` 复测、多轮重复采样与中位数 / 分位数摘要；当前对比支持窗口面积已收敛，但 WebView2 进程树 3D rows 未明显下降，DWM rows 需要更多样本才可判断趋势。Mac 真机测量已退出本路线范围。
- 决策约束：Wave 3 不能作为“性能问题已解决”的证据。它只能证明窗口面积合同已收敛，并降低了理论合成面积；是否带来可感知 GPU / DWM 降幅必须由后续重复采样证明。

验收：

- Windows idle 合成面积减少；GPU / DWM 指标必须通过同机重复采样证明下降，否则本波次只能算布局收敛完成，不能算性能验收完成。
- Mac 与 Windows 桌宠位置、拖拽和菜单心智保持一致。
- 右键菜单、设置面板、resize 入口不会被裁切。
- 现有窗口布局、resize handoff、visual geometry fallback 和 resize echo 相关测试继续通过。

### Wave 4：按状态启用合成提示

状态：`perspective` 状态化已于 2026-06-26 落地；`will-change` 仍保持当前 action-state 范围，后续按真机卡顿继续收窄。

目标：让 `perspective`、`will-change`、复杂视觉提示只在确实需要时出现。

工作项：

- `perspective` 只在翻转、3D 动作或对应 preview 需要时启用。
- `will-change: transform, opacity, filter, clip-path` 当前主要跟随 `data-pet-effect-presets` 这类动作状态出现；优化目标是继续缩小启用窗口，让它只在动作即将发生、正在发生或 preview 明确需要时存在，不扩散成普通 idle 长期常驻提示。
- 检查 resize、context menu、settings panel、action preview 是否依赖这些常驻提示。

验收：

- idle 状态 `.pet-stage` 默认 `perspective: none`，不再长期打开 3D perspective。
- 翻牌期间通过 `.pet-stage:has(.pet-card--flipping)` 恢复 `perspective: 1200px`，保留桌宠卡片翻牌身份。
- `will-change` 目前仍跟随 `data-pet-effect-presets` 的动作状态；本阶段未把它扩散到普通 idle，也未改动 resize / context menu / settings panel。
- 待补：真机观察首次翻牌是否因为 perspective 状态化出现卡顿；如果有，需要评估动作开始前一帧预启用策略。

### Wave 5：Windows 低功耗 profile 预留

状态：内部 profile、用户可选入口与高成本 loop effect 限制已于 2026-06-26 落地；真实视觉验收与低功耗真机性能数据仍待补，不能视为已验证的省电方案。

目标：给对电池或温度敏感的 Windows 用户保留更激进选项，但不作为默认体验。

可选项：

- 降低 idle FPS 到 20fps 或 15fps。
- 降低或关闭 Windows 上的 `backdrop-filter`、`filter` 和复杂阴影。
- 限制部分高成本 loop effect。
- 后续另开路线评估不透明 / chroma-key / 原生分层窗口模式。

验收：

- 默认体验不进入低功耗 profile：`createPetPerformanceProfile("windows")` 仍返回 `powerMode: "default"`、Windows idle `30fps` 和默认视觉效果。
- 已有显式低功耗预留：`createPetPerformanceProfile("windows", { powerMode: "low-power" })` 返回 `15fps`、更低 idle 位移 / 旋转 / 缩放幅度，并把 `visualEffects.mode` 设为 `reduced`；该 profile 还会在 loop playback 下禁用 `overshoot-bounce`、`freeze-then-release`、`peek-hide-reveal`、`alert-pop` 和 `soft-opacity-breath`，once 动作仍保留原 motion 语义。
- 主桌宠 `.pet-stage` 已写入 `data-pet-performance-power-mode` 与 `data-pet-visual-effects`；用户可通过主桌宠右键菜单的 `省电模式` checkbox 或内嵌 settings panel 的 `性能模式` radio 持久化 `PetPreferences.performancePowerMode`，偏好变化会立即重新解析 performance profile 并更新 runtime idle policy / stage metadata。当前低功耗视觉降级只在 Windows 显式 `low-power + reduced` 时降低主桌宠 settings panel、context menu、resize actions 的 blur / shadow，不影响默认路径；Mac / Linux / Browser 即使保留已保存的 `low-power` 偏好，也会按平台 profile 回落为默认运行效果。
- 已补：Windows production 低功耗测量可通过进程级环境变量 `Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE=low-power` 进入 transient override。Rust 只通过 `read_performance_power_mode_override` command 暴露该诊断值；前端 bootstrap 读取后传入 `mountPetApp()`，不重写主窗口 URL、不触发 `navigate`、不写入 `PetPreferences`，因此不会污染用户本机设置或打断主窗口恢复 / reveal 流程。控制面仍显示用户真实保存的性能模式，stage / runtime 使用本次启动的有效 profile。
- 已补：一轮 production 低功耗 profile 短 smoke，见 Wave 1 production low-power idle 记录。该 smoke 证明低功耗 profile 可以在生产包中通过 transient override 正常测量，且不会复现 URL `navigate` 方案导致的隐藏 / 异常窗口；但它仍不是正式性能验收。
- 待补：真实视觉验收和 Windows 低功耗 profile 正式真机性能数据。当前已验证低功耗 profile、偏好入口、loop effect 限制、transient override 自动测试和一轮 production 短 smoke；后续仍需默认 `30fps` 与低功耗 `15fps` 的同机正式 `3 × 30s` A/B，避免把短采样波动当作省电结论。
- 待补：把低功耗 profile 纳入 A/B，单独比较 `default 30fps` 与 `low-power 15fps` 的 z-pet WebView2 median / p95、DWM rows、主观流畅度和动作语义损失。

## 下一步决策门槛

2026-06-26 已完成第一轮 Windows idle A/B 决策采样，并补了一轮 production idle 短 smoke。后续如果重跑，应保持同一台机器、同一显示器 / DPI、同一桌面干扰条件、同一运行方式，并分别采：

1. 当前默认：持续 idle `30fps`，窗口 `392 × 512`。
2. 候选一：持续 idle `24fps`。
3. 候选二：低功耗持续 idle `15fps`。
4. 静止 idle 30 秒，用作性能下界，不作为默认体验承诺。

每个候选至少 `3 runs × 30s / 1s`，记录 z-pet process-tree WebView2 median / p95 / max、all related `dwm` rows、系统总 3D rows、主观生命感、是否出现抽动 / 跳变 / 动作交接问题。间歇式 idle 已完成一次测量但被产品侧拒绝，后续不再重跑。

第一轮结果：

| 候选 | Total avg 3D mean | WebView median sample mean | WebView p95 sample mean | DWM avg row mean | DWM max row mean | 判断 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| default `30fps` | `25.441%` | `1.969%` | `10.887%` | `3.33%` | `18.371%` | 当前默认基线 |
| continuous `24fps` | `26.412%` | `2.102%` | `12.935%` | `4.351%` | `15.824%` | 未稳定优于默认 |
| continuous `15fps` | `26.451%` | `1.321%` | `18.707%` | `4.58%` | `19.281%` | 中位数略低但 p95 / DWM 更差 |
| intermittent `8s/12s` | `20.996%` | `0.592%` | `14.324%` | `0.791%` | `8.651%` | 指标较低，但产品语义不成立，已拒绝 |
| static lower bound | `24.231%` | `0%` | `7.04%` | `3.042%` | `19.164%` | WebView 下界，但 DWM 尖峰不稳 |

当前决策：

- Windows 默认可见 idle 固定为持续 `30fps`。它是当前默认体验的工程基线，不再用 `24fps` / `15fps` 作为默认路线替代候选。
- `24fps` 与 `15fps` 没有稳定压过默认，不应继续围绕“持续动但更低 fps”做主要优化；`15fps` 仅保留为显式低功耗 profile 或 dev experiment 的验证参数。
- 间歇式 idle 已拒绝：它在 rest 段让可见桌宠完全没有图片动势，违背项目对持续生命感的要求；对应 dev experiment 已移除，避免后续误用。
- static 只保留为性能下界，不作为默认体验；如果持续 `30fps` 与低功耗持续策略无法达到目标，再重启 Windows 专属低功耗窗口形态或 WebView2 合成实验。
- Mac 对照已退出本路线范围；后续只用 Windows 数据判断本文是否归档或转向 Windows 专属窗口形态实验。
- WebView 透明窗口路线进入收口：当前默认体验保持 `30fps`，低功耗 profile 保留为用户可选但不包装成已验证根治；不再继续围绕 FPS / CSS 微调投入主要工程时间。
- 下一步主线曾从 `docs/development/2026-06-26-windows-native-pet-surface-spike.md` 得出 Go 决策，并转入 `docs/development/2026-06-27-windows-native-pet-renderer-roadmap.md`：把 layered native surface 正式化为 Windows 可选低功耗 renderer 后端。2026-07-03 经过 flip parity 与动作 handoff 人工观察后，MVP 决策调整为：默认 WebView 主桌宠保持不变并作为发布主线继续打磨；native renderer 作为已验证但暂不默认化的 post-MVP 性能实验资产保留，后续若重启应优先评估 WebView 动作自动采样 / native frame 烘焙，而不是逐个动作手调。

## 测量与验收口径

### Windows

至少记录三种状态：

1. 空闲可见 idle。
2. 触摸反馈或短动作。
3. 打开右键菜单 / resize 控件等交互态。

推荐采样入口：

```bash
npm run ops:measure-visible-pet-performance -- --scenario idle --duration-seconds 30 --sample-interval-seconds 1 --repeat-runs 3 --repeat-gap-seconds 5 --pet-scale 1 --window-size 392x512 --runtime-commit <commit> --mode dev
npm run ops:measure-visible-pet-performance -- --scenario action --duration-seconds 30 --sample-interval-seconds 1 --pet-scale 1 --window-size 392x512 --runtime-commit <commit> --mode dev
npm run ops:measure-visible-pet-performance -- --scenario context-menu --duration-seconds 30 --sample-interval-seconds 1 --pet-scale 1 --window-size 464x584 --runtime-commit <commit> --mode dev
```

如果验证 resize 或本地 settings panel，也可用 `--scenario resize` 或 `--scenario settings`。原始报告默认写入 `local/performance/visible-pet/`，不要提交原始本机采样；只把 commit、场景、关键指标和人工观察摘要回填到本文或后续验收记录。

每种状态记录：

- z-pet 进程树内 WebView2 GPU 子进程的 3D engine 利用率；
- `dwm.exe` GPU 利用率；
- 当前承载桌面合成的 GPU 3D 总占用（例如 Optimus 机器上的 Intel iGPU）；
- 采样命令、采样间隔、样本数、是否包含采样终端自身占用；
- 运行方式、脚本 commit、被测 runtime commit、显示器/DPI、桌宠 scale、主窗口尺寸、是否打开控制台/终端/远程桌面等外部干扰项；
- 主观观感：是否仍有持续生命感，是否卡顿、抖动或边缘异常。

### Mac

本路线已在 2026-06-26 决定不再要求 Mac 对照数据。以下命令只作为历史测量口径保留，不再阻塞本文验收、归档或 Windows 后续决策。

历史推荐采样入口：

```bash
npm run ops:measure-visible-pet-performance -- --scenario idle --duration-seconds 30 --sample-interval-seconds 1 --pet-scale 1 --mode dev
```

默认报告会写入需要人工运行的 `powermetrics` 命令；如果当前终端允许交互式 sudo，可加 `--run-powermetrics` 直接采样。

至少记录：

- z-pet 进程级 GPU ms/s；
- CPU ms/s；
- wakeups / deadlines；
- 采样命令、采样间隔、样本数、运行方式、commit、桌宠 scale 和主要外部干扰项；
- 主观观感是否和 Windows 默认体验一致。

## 长期文档回填

实现稳定后需要同步：

- `docs/architecture/host-shell-windowing.done.md`：如果窗口尺寸、安全边距、平台 profile 或 Windows 低功耗模式成为长期事实。
- `docs/architecture/runtime/pet-runtime.done.md`：如果 idle animation driver 成为 runtime 行为边界的一部分。
- `docs/architecture/assets/pet-asset-geometry-boundary.done.md`：如果透明安全边距、visual geometry 或 resize overlay 对窗口面积收敛产生新的长期约束。
- `docs/architecture/state/control-surface.done.md`：如果右键菜单、resize 入口或临时交互表面的承载方式发生变化。
- `docs/design/desktop-pet-ui-design.md` 或相关 UI 文档：如果 Windows 低功耗 profile 引入可见视觉差异。
- `docs/architecture/host-shell-windowing.done.md` 与 `docs/architecture/runtime/pet-runtime.done.md`：如果 Windows native pet surface spike 证明可行并升级为长期可选渲染后端，需要同步记录 WebView 控制面与原生桌宠渲染面的职责分界。
- 两份 navigation 调查：只保留为证据来源，不继续作为当前实现事实源。

## 当前开放问题

- Windows idle 默认目标帧率已确定保持持续 `30fps`。间歇式 idle 因 rest 段零动画已拒绝；MVP 低功耗能力继续由 WebView profile 和现有默认体验承载，不再把 native pet surface 作为发布前默认化任务。本轮 A/B 不支持继续押注持续 `24fps` / `15fps` 作为默认路线。
- 主窗口透明安全边距能缩到多小，取决于右键菜单、resize overlay、动作溢出和多显示器 DPI 的实际表现。
- `perspective` 和 `will-change` 的状态化是否会引入首次动作卡顿，需要在动作开始前一帧或短提前量内启用来验证。
- Windows 低功耗 profile 已有用户入口，但它是否真的省电仍需真机数据证明；若收益不明显，应避免把它包装成已验证能力。native pet surface 已证明方向可行，但因动作 authoring / flip handoff parity 成本过高，暂缓到 post-MVP 性能优化资产整理。
