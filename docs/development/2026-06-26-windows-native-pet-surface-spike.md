# Windows Native Pet Surface Spike

> 状态：active spike，待实现
> 创建日期：2026-06-26
> 来源路线：`docs/development/2026-06-25-windows-visible-pet-performance-roadmap.md`
> 关联调查：`docs/navigation/2026-06-25-competitor-windows-gpu-strategy.md`、`docs/navigation/2026-06-25-windows-vs-mac-gpu-investigation.md`、`docs/navigation/2026-06-19-openpets-deep-dive.md`、`docs/navigation/2026-05-24-codex-pets-research.md`

## 背景

Windows WebView2 透明置顶无边框窗口在持续可见桌宠动画下会稳定触发 DWM 与 WebView2 GPU 合成工作。前序 roadmap 已经完成共享 performance profile、idle animation driver、窗口面积收敛、低功耗 profile 与测量脚本，但同机 A/B 显示：仅继续降低持续 idle FPS 或调整 CSS 合成提示，没有稳定证明能解决 Windows 可见桌宠功耗问题。

竞品 navigation 的结论也指向同一判断：

- BongoCat、OpenPets、ai-bubu 等 Tauri / Electron 透明置顶 Web 窗口项目基本都接受 Chromium / DWM 合成成本，没有公开的 WebView2 flag 或 CSS 技巧能作为结构性解法。
- NekoAI 用 canvas / rAF 低帧切 sprite、避免 CSS infinite transform，是合理的 Web 栈止血路线，但仍不改变透明 WebView 常驻合成的上限。
- VPet 的 WPF 原生分层窗口、线程定时步进帧、避免框架透明窗口低性能路径，是公开竞品里最接近 Windows 桌宠低功耗结构解的路线。
- Codex Pets / OpenPets 的 `pet.json + spritesheet.webp` 和 agent reaction 抽象值得兼容，但它们解决的是素材生态和外部调用边界，不是 Windows 透明 WebView 性能问题。

因此本 spike 不再继续证明 WebView 默认 idle 的最佳 FPS，而是验证：**是否可以让 Windows 桌宠本体使用原生渲染面承载，WebView 继续负责控制台、设置、动作编辑、聊天和导入审阅。**

## 目标

1. 用最小 Windows-only 原型验证原生桌宠渲染面是否能显著降低空闲可见态 DWM / WebView2 常驻成本。
2. 复用现有套组 / 动作语义，不把 spike 做成全新桌宠产品或新格式。
3. 明确 WebView 控制面与原生 pet surface 的职责分界。
4. 验证关键桌面体验：透明视觉、点击穿透 / 命中、拖动、右键入口、DPI / scale、窗口位置、动作切换。
5. 给后续决策提供 go / no-go 门槛：升级为 Windows 可选低功耗渲染后端，还是维持当前 WebView 路线并接受其成本。

## 非目标

- 不重写控制台、设置、动作编辑、聊天窗口或 `.zpet` authoring。
- 不改变 Windows 默认 WebView 主桌宠体验；spike 成功前不承诺切换默认渲染后端。
- 不在第一版支持完整动作编辑 preview、复杂 effect preset、聊天内 embedded stage 或多宠物编队。
- 不引入新的可分享素材格式；必要时只做 `pet.json + spritesheet.webp` / 当前 suite runtime projection 的临时读取。
- 不把 VPet、OpenPets、Codex Pets 或其他竞品代码 / 素材直接复制进仓库。

## 候选技术形态

### A. Windows 原生 layered window + CPU / GDI / Direct2D 帧步进

思路：Rust 侧创建或接管一个 Windows 原生透明 / 分层窗口，按固定帧时序绘制当前 sprite / PNG 帧。动画由定时器或工作线程推进，只在帧变化时提交。

优点：

- 最贴近 VPet 的低功耗哲学：避免 WebView CSS / DOM 合成常驻推进。
- 原型范围较小，适合先验证空闲可见态和动作切换。

风险：

- per-pixel alpha、边缘抗锯齿、DPI、点击命中和窗口拖动都需要实测。
- 如果使用 `UpdateLayeredWindow`，可能引入 CPU copy 成本；仍需和当前 WebView 路线实测对比。

### B. Windows composition / DirectComposition visual

思路：使用 DirectComposition / Direct2D / D3D texture 承载桌宠 bitmap，并用 compositor 做 transform / opacity / animation。

优点：

- 更符合 Microsoft 官方高性能 composition 方向。
- 理论上更适合长期承载透明动画与硬件合成。

风险：

- Rust / Tauri 集成复杂度更高。
- 输入、hit-test、DPI、窗口生命周期和资源释放的 spike 成本更大。

### C. Chroma-key / shape region 低功耗窗口

思路：用不透明窗口背景色或 shape region 模拟透明区域，类似 NekoAI Linux 变体的思想。

优点：

- 可能绕开一部分透明 WebView / DWM alpha blend 成本。
- 实现可能比 DirectComposition 更快。

风险：

- 边缘抗锯齿和视觉质量风险最大。
- 品红 / color-key 泄漏、阴影和半透明像素都可能破坏桌宠质感。

## 推荐 spike 顺序

1. 先做 A 的最小原型：Windows-only 原生 surface 播放当前 idle sprites / PNG，支持透明、置顶、拖动、右键入口和 scale 1。
2. 如果 A 的性能明显优于 WebView 且视觉可接受，再补动作切换、DPI、位置持久化、点击穿透和低功耗 profile 接线。
3. 如果 A 的视觉或 CPU copy 成本不可接受，再评估 B；不要在 A 未失败前直接投入 DirectComposition 的完整封装。
4. C 只作为最后备选或极端低功耗模式验证，不作为默认候选。

## 职责边界假设

如果 spike 成功，长期形态应倾向：

```text
WebView / Tauri app
  -> control console
  -> settings / context menu / resize UI
  -> suite import / authoring / chat
  -> action intent / runtime policy

Windows native pet surface
  -> visible desktop pet body
  -> sprite / PNG frame playback
  -> idle / once / loop action projection
  -> basic pointer hit-test and drag affordance
```

WebView 仍然是复杂 UI 和 authoring 的主场；native surface 只承载长期常驻、性能敏感的桌宠本体。

## Spike 验收门槛

### 必须验证

- 空闲可见 `30s x 3 runs` 下，WebView2 process-tree 3D rows 应接近消失或显著低于当前 WebView 主桌宠路线。
- DWM rows 或系统总 3D rows 至少应表现出稳定下降趋势；如果 DWM 仍高波动，需记录是否由桌面外部干扰造成。
- 桌宠边缘透明、缩放、拖动、右键入口和点击命中不能出现明显不可接受问题。
- 原型退出后不残留置顶窗口、GPU 资源、后台线程或输入 hook。
- 失败时能清楚回退到当前 WebView 桌宠路线。

### 可以暂缓

- 完整 settings panel / context menu 内嵌渲染。
- 完整 resize editor。
- 聊天窗口 embedded pet stage。
- 所有 effect preset 与动作编辑 preview 对齐。
- Mac / Linux 支持。

## 决策门槛

### Go：升级为 Windows 可选低功耗渲染后端

满足以下条件时，进入正式 roadmap：

- 空闲可见态 WebView2 / DWM 成本稳定低于当前 WebView 路线；
- 视觉质量和基础交互可接受；
- 可以复用现有 suite / action runtime 语义，不需要新建一套用户可见格式；
- 控制面仍由 WebView 承担，工程边界清楚。

### No-go：维持当前 WebView 路线

出现以下情况时，停止 native surface：

- 原生 surface 没有稳定性能收益；
- `UpdateLayeredWindow` / shape / chroma-key 带来的 CPU copy 或视觉损失抵消收益；
- DPI、多显示器、点击穿透或 z-order 问题需要过大平台专项维护；
- 为了复用动作语义必须重写 runtime / authoring 主线。

### Maybe：转 DirectComposition

如果 layered window 原型有性能希望但视觉 / CPU copy 不足，且边界问题主要来自 blit 模型，可以再开 DirectComposition 子 spike。该子 spike 必须有独立验收，不应默认吞并本任务。

## 建议波次

### Wave 0：原型设计与边界确认

状态：首个工程切片已于 2026-06-26 落地；原型边界采用显式 dev-only 入口，不改变默认 WebView 主桌宠路线。

- 确认 Tauri 主进程能否安全创建 Windows-only companion window，或是否需要独立 Rust module / sidecar prototype。
- 选定第一版素材输入：固定 WebP spritesheet、当前 suite 导出的 idle frame，或临时测试 PNG strip。
- 定义最小 runtime projection：`idle`、`once action`、`loop action`、`stop`。

当前实现：

- Rust 侧新增 `src-tauri/src/platform/native_pet_surface.rs` 与 `src-tauri/src/commands/native_pet_surface.rs`，提供 `open_native_pet_surface_spike`、`close_native_pet_surface_spike` 与 `read_native_pet_surface_spike_snapshot` 三个受控命令。
- 第一版采用 Windows-only 原生 `WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW` popup window，并用 `UpdateLayeredWindow` 提交 premultiplied BGRA frame；非 Windows 平台返回 unsupported snapshot / error，不进入长期跨平台分支。
- 素材输入暂不让 Rust 解析 `.zpet`、asset protocol、PNG 或 WebP。前端 `src/shell/native-pet-surface-spike.ts` 在显式 `?nativePetSurface=1` dev query 下，从当前可见 idle image rasterize 出固定尺寸 RGBA 帧序列，base64 传给 Rust。2026-06-26 已从最初两帧上下抖动升级为 36 帧静息采样，把当前 idle motion 的轻位移、微旋转和轻缩放烘焙进原生 surface 输入。这个选择用于先验证 Windows window / alpha / frame stepping / hit-test 与基础静息质感，不把 spike 阻塞在格式与解码工程上。
- 默认桌宠路径不变：只有 `import.meta.env.DEV`、Windows Tauri runtime 且 URL 显式带 `nativePetSurface=1` 时才会尝试打开原生 surface；只有 Rust 成功返回 supported + visible 后，前端才 transient hide 当前 WebView 主窗口。失败时仅记录低敏 renderer diagnostic，保留 WebView 路线。
- 当前原型 snapshot 只记录低敏事实：supported、visible、frame count、尺寸、位置、当前 frame、右键计数与 lastError；不记录素材 URL、本机路径或套组内容。

已验证：

- `npm run build`
- `cargo check`（`src-tauri/`）
- `npx vitest run src/pet-app/app.integration.test.ts src/shell/pet-window.test.ts`

待补：

- Windows 真机用 `$env:VITE_ZPET_NATIVE_SURFACE_SPIKE='1'; npm run tauri dev`，或等价 dev URL `?nativePetSurface=1`，打开原生 surface，人工确认透明边缘、静息帧序列动势、拖动、alpha hit-test / 点击穿透、右键计数与退出清理。
- 结合性能脚本跑 `3 x 30s` 对比；当前代码只证明原生命令和显式入口可编译，不提供性能结论。

### Wave 1：最小可见 surface

状态：最小可见 surface 的代码骨架已落地，真机可见 / 性能 smoke 待跑。

- 创建透明置顶无边框 Windows 原生 pet window。
- 播放 idle sprite / PNG 帧，支持 scale 1、基础透明和关闭。
- 跑 idle `3 x 30s` 对比当前 WebView 路线。

当前实现范围：

- 支持透明 layered window、置顶、无边框、tool window、不激活显示。
- 支持固定尺寸 frame loop。当前由前端 rasterize 36 帧当前 idle image 静息序列，并用 `WM_TIMER` 按 frame duration 推进。
- 支持基础拖动：opaque hit-test 区域内左键按下后移动窗口。
- 支持基础 per-pixel alpha hit-test：低于阈值的透明像素返回 `HTTRANSPARENT`，opaque 像素返回 `HTCLIENT`。
- 支持右键 smoke：原生窗口暂不打开 WebView 菜单，只累计 `rightClickCount` 到 snapshot，用于验证右键入口事件可达。
- 支持关闭命令销毁原生窗口，窗口销毁时释放 `NativeWindowData` 并停止 timer。

当前明确暂缓：

- 原生右键菜单转发打开控制台 / WebView context menu。
- 当前 suite / action runtime 的完整 action projection。
- DPI-aware 多帧尺寸重采样、位置持久化、多显示器恢复。
- WebView 隐藏后由原生 surface 继续承接系统托盘显示 / 隐藏 intent。

下一步 smoke 建议：

```bash
$env:VITE_ZPET_NATIVE_SURFACE_SPIKE='1'; npm run tauri dev
```

打开后记录：

- 原生 surface 是否可见，WebView 主窗口是否 transient hide；
- 透明边缘是否有明显黑边 / 白边 / alpha 泄漏；
- 左键拖动是否稳定，透明区是否点击穿透；
- 右键点击后 `read_native_pet_surface_spike_snapshot` 的 `rightClickCount` 是否递增；
- 退出应用后是否残留置顶窗口或后台线程；
- 同机 idle `3 x 30s` 下 WebView2 process-tree 3D rows 是否接近消失，DWM rows 是否有稳定下降趋势。

已补短 smoke：

- 2026-06-26 在 Windows dev、commit / runtime commit `52bd751`，通过 `$env:VITE_ZPET_NATIVE_SURFACE_SPIKE='1'; npm run tauri dev` 启动原型。进程表显示 `z-pet` 主窗口标题为 `z-pet native pet surface spike`，`Responding=True`，说明原生 layered window 创建成功且消息循环可响应。前端成功 transient hide WebView 主窗口后，进程树仍包含 WebView2 子进程，但桌面可见窗口为原生 surface。
- 已跑短性能 smoke：`local/performance/visible-pet/2026-06-26-windows-native-surface-smoke.md`，`3 runs × 10s / 1s`，window size 标记为 `native-surface-320`。该报告在 gitignored `local/` 中，仅把关键摘要回填本文。
- 短 smoke 摘要：Total avg 3D mean / median / p95 / max 为 `7.909%` / `7.717%` / `8.331%` / `8.331%`；z-pet process-tree WebView avg row mean / median / p95 / max 为 `0.59%` / `0.382%` / `1.189%` / `1.189%`；z-pet WebView median sample 三轮均为 `0%`；z-pet WebView p95 sample mean / median / p95 / max 为 `3.462%` / `2.821%` / `6.149%` / `6.149%`；DWM avg row 与 max row 三轮均为 `0%`。
- 清理 smoke：结束后手动停止 dev `z-pet` 与本轮 Tauri/Vite node 进程，复查没有残留 `z-pet` 进程或 `z-pet native pet surface spike` 置顶窗口。
- 已尝试正式长度采样：2026-06-26 在 commit `7ab0fdf` 再次启动 dev 原型，窗口标题仍为 `z-pet native pet surface spike`；第一次 `3 runs × 30s / 1s` 因外层工具 timeout 只给 180s，低于 Windows `Get-Counter` 多轮采样实际耗时而超时，且未写出报告文件。已清理该轮 dev 与采样进程。
- 已补正式长度采样：2026-06-26 在 commit / runtime commit `ebbe596` 启动 dev 原型，通过向原生窗口投递 `WM_RBUTTONUP` 验证右键 smoke hook，窗口标题更新为 `z-pet native pet surface spike rc=1` 且 `Responding=True`。随后跑 `local/performance/visible-pet/2026-06-26-windows-native-surface-3x30.md`，`3 runs × 30s / 1s`，window size 标记为 `native-surface-320`。正式样本摘要：Total avg 3D mean / median / p95 / max 为 `9.053%` / `9.11%` / `9.782%` / `9.782%`；z-pet process-tree WebView avg row mean / median / p95 / max 为 `0.564%` / `0.543%` / `0.634%` / `0.634%`；z-pet WebView median sample 三轮均为 `0%`；z-pet WebView p95 sample mean / median / p95 / max 为 `5.033%` / `5.36%` / `5.439%` / `5.439%`；DWM avg row 与 max row 三轮均为 `0%`。结束后已手动停止 dev `z-pet`、Vite/Tauri node 与 PowerShell 采样进程，复查无 `z-pet` 残留。
- 限制：当前仍没有人工记录透明边缘质量、拖动手感或透明区点击穿透。性能样本支持“隐藏 WebView 主窗口后，原生 surface 可见 idle 下 WebView2 median 和 DWM 3D rows 明显收敛”的判断，但是否 Go 仍需补视觉 / 输入 smoke，并和当前 WebView 默认 `30fps` 基线做同机同干扰条件下的正式对照表。

### Wave 2：基础交互 smoke

状态：部分 smoke hook 已落地，完整人工交互验证待补。

- 支持拖动、右键入口、点击穿透 / 命中区域。
- 支持窗口位置恢复、DPI / scale smoke。
- 验证托盘隐藏 / 恢复不会残留动画线程。

当前已落地：

- 原生 surface 在 opaque alpha hit-test 区域支持左键拖动窗口。
- 原生 surface 在透明像素返回 `HTTRANSPARENT`，用于验证透明区点击穿透。
- 右键入口暂不打开 WebView 控制面，但会递增 `rightClickCount`；同时窗口标题会更新为 `z-pet native pet surface spike rc=<count>`，方便用普通进程 / 窗口枚举做 smoke 验证。

### Wave 3：动作语义接线

- 接入当前 runtime 的少量动作 projection：idle、touch feedback、一次性动作、loop action。
- 明确哪些 effect preset 首版不支持，以及 fallback 到 WebView surface 的策略。

### Wave 4：决策记录

- 根据性能、视觉和工程复杂度写 go / no-go 结论。
- 如果 go，另起正式 Windows native pet renderer roadmap。
- 如果 no-go，回填当前 WebView roadmap：接受成本、保留低功耗 profile 和用户说明。

## 长期文档回填

如果 spike 成功并进入正式实现，需要同步：

- `docs/architecture/host-shell-windowing.done.md`：记录 Windows 原生 pet surface、窗口层级、透明 / hit-test / z-order 边界。
- `docs/architecture/runtime/pet-runtime.done.md`：记录 runtime 如何投影动作语义到 WebView 或 native surface。
- `docs/architecture/state/control-surface.done.md`：记录右键菜单、settings、resize 在 WebView 控制面与 native surface 之间的职责。
- `docs/design/desktop-pet-ui-design.md`：如果 native surface 造成可见视觉差异，记录可接受范围。
- 本文与 `2026-06-25-windows-visible-pet-performance-roadmap.md`：记录最终 go / no-go 与测量摘要。

## 开放问题

- 原生 surface 第一版应该直接嵌入 Tauri 主进程，还是用独立 prototype 降低风险？
- 当前 `.zpet` suite 的 runtime projection 是否足够支持原生 surface，还是需要先导出中间 frame manifest？
- 点击命中应依赖 per-pixel alpha、bounding box，还是当前 visual geometry？
- 右键菜单第一版是继续 WebView 主窗口承载，还是 native surface 只转发打开控制面的命令？
- 如果 native surface 成功，Windows 默认体验是否仍保持 WebView，还是只在用户开启省电模式时切换？
