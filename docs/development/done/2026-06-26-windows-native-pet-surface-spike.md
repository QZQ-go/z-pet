# Windows Native Pet Surface Spike

> 状态：done；layered native surface 已完成首轮可见 / 性能 / 输入对照，并补右键打开控制台入口；DirectComposition 已暂停；正式化结论已移交 `docs/development/deferred/2026-06-27-windows-native-pet-renderer-roadmap.md`
> 创建日期：2026-06-26
> 来源路线：`docs/development/done/2026-06-25-windows-visible-pet-performance-roadmap.md`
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
- 当前竞品源码调研没有发现公开桌宠项目使用 DirectComposition 作为已验证低功耗渲染路线；在缺少生态背书时，不应继续把它作为主线投入。

### C. Chroma-key / shape region 低功耗窗口

思路：用不透明窗口背景色或 shape region 模拟透明区域，类似 NekoAI Linux 变体的思想。

优点：

- 可能绕开一部分透明 WebView / DWM alpha blend 成本。
- 实现可能比 DirectComposition 更快。

风险：

- 边缘抗锯齿和视觉质量风险最大。
- 品红 / color-key 泄漏、阴影和半透明像素都可能破坏桌宠质感。

## Layered window 性能预估与生态证据

`UpdateLayeredWindow` 路线不能因为“原生”二字就默认胜出。`z-pet` 不是低分辨率像素风桌宠，当前目标也不是只播放少量关键帧；如果以 30fps 承载较大桌宠，CPU copy、内存带宽和 DWM 合成仍可能成为成本。因此本 spike 对 layered window 的判断必须同时包含启动前估算、生态证据边界和分档实测。

第一版粗略成本按整窗 BGRA 帧提交估算：

```text
width * height * 4 bytes * fps
```

| Window size | 30fps submit volume | 30 cached frames |
| --- | ---: | ---: |
| `320 x 440` | about `16.9 MB/s` | about `16.9 MB` |
| `392 x 512` | about `24.1 MB/s` | about `24.1 MB` |
| `512 x 512` | about `31.5 MB/s` | about `31.5 MB` |
| `640 x 640` | about `49.2 MB/s` | about `49.2 MB` |
| `1024 x 1024` | about `126 MB/s` | about `126 MB` |

这个量级对现代内存带宽不算夸张，但它只覆盖“缓存帧按原尺寸提交”的理想路径。真正风险来自窗口过大、多宠物、每帧实时缩放 / 旋转 / premultiply、每帧跨 JS/Rust 传输、或为了交互浮层保留过多透明空白。因此 layered window 原型必须保持桌宠本体窗口尽量贴合可见像素，预先缓存 premultiplied BGRA 帧，播放时只切换缓存帧，不把每帧 rasterize 或跨进程传输放进热路径。

生态证据需要保守表述：当前没有找到高知名项目明确采用“Rust + `UpdateLayeredWindow` + 30fps 非像素风桌宠”的完整同构路线。已有背书来自同一类 Windows 桌宠低功耗哲学：VPet 避免 WPF `AllowsTransparency=true` 的低性能透明路径，保留原生分层窗口语义，并用工作线程按帧步进动画，不使用框架级 infinite animation。也就是说，VPet 支持的是“原生窗口 + 分层透明 + 按帧步进”方向，不等于证明本仓库的 `UpdateLayeredWindow` 实现已经胜出。

因此本 spike 的 Go / No-go 不能只跑一个 30fps happy path。正式对照应至少覆盖：

- 当前 WebView 默认路线，同机同干扰条件 baseline；
- layered native surface 的 `15fps`、`24fps`、`30fps` 分档；
- `320-400px` 当前目标尺寸，以及至少一个放大尺寸 smoke；
- WebView2 process-tree GPU rows、DWM rows、系统总 3D rows、z-pet CPU 与内存；
- 视觉质量、拖动、点击穿透、右键入口和退出清理。

结论口径：layered surface 值得继续验证，但不能把 VPet 经验等同于 `UpdateLayeredWindow` 已胜出；是否升级为 Windows 可选低功耗渲染后端，必须由尺寸、FPS 和同机 WebView baseline 的实测共同决定。

## 2026-06-27 性能对照结论

首轮性能对照已经跑完，报告位于 gitignored 的 `local/performance/visible-pet/`，长期文档只记录关键摘要。当前最有决策价值的是同机 Tauri dev `3 runs × 30s / 1s` 对照：WebView 默认 / 24fps / 15fps 均为 `392 × 512` WebView 主窗口，layered native surface 为 `native-surface-320` 或 `native-surface-640` 且 WebView host transient hidden。两者不是最终发布口径的绝对同规格比较，但足以判断 native surface 是否值得继续推进。

| 候选 | 运行方式 / 窗口 | Total avg 3D mean | WebView median sample mean | WebView p95 sample mean | DWM avg row mean | DWM max row mean | 判断 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| WebView default `30fps` | dev / `392 × 512` / `3 × 30s` | `25.441%` | `1.969%` | `10.887%` | `3.33%` | `18.371%` | 当前 WebView dev 基线 |
| WebView continuous `24fps` | dev / `392 × 512` / `3 × 30s` | `26.412%` | `2.102%` | `12.935%` | `4.351%` | `15.824%` | 未稳定优于默认 |
| WebView continuous `15fps` | dev / `392 × 512` / `3 × 30s` | `26.451%` | `1.321%` | `18.707%` | `4.58%` | `19.281%` | 中位数略低，但 p95 / DWM 不成立 |
| Layered native surface default | dev / `native-surface-320` / `3 × 30s` | `9.053%` | `0%` | `5.033%` | `0%` | `0%` | 首轮正向性能信号 |
| Layered native surface `30fps` | dev / `native-surface-320` / `3 × 30s` | `5.603%` | `0%` | `2.565%` | `0.044%` | `3.943%` | 升到 30fps 后仍明显优于 WebView |
| Layered native surface `30fps` large | dev / `native-surface-640` / `3 × 30s` | `5.889%` | `0%` | `2.565%` | `0%` | `0.027%` | 放大到 640px 后仍稳定 |
| Layered native surface `30fps` large release-profile | `tauri dev --release` / `native-surface-640` / `3 × 30s` | `5.897%` | `0%` | `2.943%` | `0%` | `0.03%` | release-like 口径未退化 |

补充 production 短 smoke 也支持 WebView 路线尚未收敛：默认 `30fps` release 包 `2 runs × 15s` 的 Total avg 3D mean 为 `46.97%`，z-pet WebView median sample mean 为 `4.167%`，p95 sample mean 为 `34.784%`，DWM avg row mean 为 `5.02%`；low-power `15fps` release 短 smoke 的 Total avg 3D mean 降到 `33.591%`、WebView median sample mean 降到 `1.945%`、DWM rows 为 `0%`，但 p95 sample mean 仍有 `25.56%`，且样本只有 `2 × 15s`，不能替代正式验收。

当前结论：只调 WebView 持续 FPS 没有形成可靠结构性收益；已可见的 layered native surface 在 `320px`、`640px`、`30fps` 和 release-profile dev 口径下都显著压低 z-pet WebView2 median、p95 和 DWM rows。结合后续人工视觉 / 输入 smoke 与右键打开控制台 smoke，本文已做 Go 决策：升级为 Windows 可选低功耗 native renderer 正式路线，但不直接切换 Windows 默认后端。正式化工作转入 `docs/development/deferred/2026-06-27-windows-native-pet-renderer-roadmap.md`。

## 推荐 spike 顺序

1. 先做 A 的最小原型：Windows-only 原生 surface 播放当前 idle sprites / PNG，支持透明、置顶、拖动、右键入口和 scale 1。
2. 如果 A 的性能明显优于 WebView 且视觉可接受，再补动作切换、DPI、位置持久化、点击穿透和低功耗 profile 接线。
3. 暂停 B / DirectComposition 主线：只有在 layered window 明确失败但仍保留性能希望，或后续找到维护良好的开源桌宠 / overlay 项目已经用 DirectComposition 成功承载低功耗透明动画时，才重启独立子 spike。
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

DirectComposition 当前降级为暂停项，不再作为 layered window 失败后的默认下一步。只有满足以下任一条件，才考虑重启独立子 spike：

- layered window 已证明方向有性能收益，但视觉 / CPU copy 问题明确来自 blit 模型，且没有更简单的原生分层窗口修复路径；
- 后续调研发现维护良好的开源桌宠 / overlay 项目已经使用 DirectComposition 成功承载低功耗透明动画，并且其实现边界可借鉴。

重启时也必须先通过最小纯色 surface 可见 smoke，再接 bitmap / alpha / transform；不得直接接管主桌宠可见性。

当前状态：2026-06-26 已按人工观察反馈启动 B 子 spike。第一版 DComp 路径已编译通过，并接入 dev-only `dcomp` flag；待人工观察透明边缘、翻牌质感、窗口可见性和退出清理。2026-06-27 人工截图确认之前一次观察看到的是主 WebView 桌宠右键菜单，不是 DComp surface；已把 native spike 启用信号提前到主窗口 layout 阶段，让已通过可见 smoke 的 `idle` / `flip` layered native surface 先抑制 WebView 首次 reveal，只有 native surface attach 失败或不可见时才恢复 WebView fallback。同日复查又发现 dev reload / shell 流程可能把主 `Tauri Window` 重新 show；已加 native spike visibility guard，在 layered native surface attach 成功后持续把 WebView host window transient hide。

2026-06-27 进一步排查结论：DComp HWND 本身可见，窗口标题 alpha 统计显示前后图输入均有约 3 万个非透明像素，但对 DComp HWND 区域截图只看到后方桌面内容，说明当前失败点在 Rust DirectComposition surface / visual 呈现层，而不是前端传图为空、窗口没创建或 WebView 仍覆盖。已尝试改为 D2D device 创建 DComp device、保留 target/root/surface 生命周期、静态 front surface 等排除项，仍输出透明。另一个用户可见问题是托盘“显示桌宠”仍按旧语义 show WebView 主窗口，随后被 native spike guard 隐藏，表现为桌宠闪一下消失；已改为用户 show 意图到达时释放 / close native spike 并允许 WebView 主桌宠恢复。因为 `dcomp` 当前还不是可见内容 smoke，现在它只打开诊断 companion window，不再接管 / 隐藏 WebView host；后续只有在 DComp 能画出最小纯色 surface 后，才应重新允许它参与主窗口可见性接管。

2026-06-27 路线讨论结论：结合既有竞品源码调研与额外检索，BongoCat、OpenPets、NekoAI、ai-bubu 等 Web / Tauri / Electron 桌宠没有采用 DirectComposition，VPet 的成功参考也不是 DComp，而是更接近原生分层窗口与按帧步进。DComp 虽然理论上符合 Windows 高性能 composition 方向，但当前缺少桌宠生态背书，且本仓库实验已卡在 surface / visual 呈现链路。因此 DComp 暂停，不继续作为当前 native surface 主线；当前路线聚焦已可见、可测量且更贴近 VPet 低功耗哲学的 layered native surface。

## 建议波次

### Wave 0：原型设计与边界确认

状态：首个工程切片已于 2026-06-26 落地；原型边界采用显式 dev-only 入口，不改变默认 WebView 主桌宠路线。

- 确认 Tauri 主进程能否安全创建 Windows-only companion window，或是否需要独立 Rust module / sidecar prototype。
- 选定第一版素材输入：固定 WebP spritesheet、当前 suite 导出的 idle frame，或临时测试 PNG strip。
- 定义最小 runtime projection：`idle`、`once action`、`loop action`、`stop`。

当前实现：

- Rust 侧新增 `src-tauri/src/platform/native_pet_surface.rs` 与 `src-tauri/src/commands/native_pet_surface.rs`，提供 `open_native_pet_surface_spike`、`close_native_pet_surface_spike` 与 `read_native_pet_surface_spike_snapshot` 三个受控命令。
- 第一版采用 Windows-only 原生 `WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW` popup window，并用 `UpdateLayeredWindow` 提交 premultiplied BGRA frame；2026-06-27 已把 layered surface 播放热路径从每 tick 新建 DIB section 调整为 open / update 时预缓存每帧 GDI bitmap + memory DC，timer tick 只选择缓存帧并提交 layered window。非 Windows 平台返回 unsupported snapshot / error，不进入长期跨平台分支。
- 素材输入暂不让 Rust 解析 `.zpet`、asset protocol、PNG 或 WebP。前端 `src/shell/native-pet-surface-spike.ts` 在显式 `?nativePetSurface=1` dev query 下，从当前可见 idle image rasterize 出固定尺寸 RGBA 帧序列，base64 传给 Rust。2026-06-26 已从最初两帧上下抖动升级为 36 帧静息采样，把当前 idle motion 的轻位移、微旋转和轻缩放烘焙进原生 surface 输入。这个选择用于先验证 Windows window / alpha / frame stepping / hit-test 与基础静息质感，不把 spike 阻塞在格式与解码工程上。
- 2026-06-27 已补 dev-only FPS 与尺寸 override：`VITE_ZPET_NATIVE_SURFACE_FPS=24|30` / `?nativePetSurfaceFps=30` 控制 layered surface frame duration，`VITE_ZPET_NATIVE_SURFACE_SIZE=512|640` / `?nativePetSurfaceSize=640` 控制前端 rasterize sample size。默认仍保持 320px、约 15fps 低功耗 smoke；override 只用于同机视觉 / 性能分档验证，不改变默认桌宠路径。
- 2026-06-26 已补 dev-only 翻牌 smoke：`VITE_ZPET_NATIVE_SURFACE_SPIKE=flip` 或 `?nativePetSurface=flip` 会用 bundled idle 与 `feedback-head-pat` 素材生成 36 帧原生 flip 序列，用于人工观察 native surface 能否承载关键翻牌动画质感。该 smoke 仍是预烘焙帧输入，不代表 runtime 动作切换已经完整接入原生 surface。
- 2026-06-26 已开 DirectComposition / D3D 子 spike：`VITE_ZPET_NATIVE_SURFACE_SPIKE=dcomp` 或 `?nativePetSurface=dcomp` 会从同一组 bundled idle / `feedback-head-pat` 图像生成 front/back 两张 alpha-cropped RGBA surface，传给 Rust Windows-only `native_pet_dcomp_surface`。Rust 侧创建 `WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOPMOST | WS_EX_TOOLWINDOW` popup、D3D11 BGRA device、DirectComposition desktop target、DirectComposition surfaces，并用 Direct2D 把两张 premultiplied BGRA bitmap 上传到 GPU surface。当前 flip transform 已保留在 spike 代码里，但因 DComp surface 还没有通过可见内容 smoke，运行时先固定为静态 front surface，避免把 3D 变换问题和 surface 呈现问题混在一起。2026-06-27 已决定暂停该子 spike 的继续投入，保留 dev-only 诊断入口仅用于未来必要时复查。
- 默认桌宠路径不变：只有 `import.meta.env.DEV`、Windows Tauri runtime 且显式设置 `VITE_ZPET_NATIVE_SURFACE_SPIKE=1|idle|flip|dcomp` 或 dev URL `?nativePetSurface=1|idle|flip|dcomp` 时才会尝试打开原生 surface。`idle` / `flip` layered native surface 会在主窗口 layout 阶段先抑制 WebView 首次 reveal，并在 attach 成功后用短周期 visibility guard 防止主 WebView 被 dev reload 或 shell 流程重新 show；只有 Rust attach 失败、返回 unsupported 或不可见时，才恢复 WebView fallback 并记录低敏 renderer diagnostic。`dcomp` 当前只作为诊断 companion window 打开，不接管 WebView host 可见性。这个约束用于避免把主 WebView 误判成 native surface，也避免失败的 DComp smoke 造成“桌宠消失”的误导。
- 当前原型 snapshot 只记录低敏事实：supported、visible、frame count、尺寸、位置、当前 frame、右键计数与 lastError；不记录素材 URL、本机路径或套组内容。

已验证：

- `npm run build`
- `cargo check`（`src-tauri/`）
- `npx vitest run src/pet-app/window-layout.integration.test.ts src/pet-app/window-layout-sync.test.ts src/shell/native-pet-surface-spike.test.ts src/shell/pet-window.test.ts`

待补：

- 补完整人工交互 smoke：透明边缘、拖动、alpha hit-test / 点击穿透、右键入口与退出清理。
- 设计正式 renderer roadmap 前，评估当前 suite / action runtime projection 如何接入 native surface；当前 spike 仍只使用前端预烘焙帧输入。

### Wave 1：最小可见 surface

状态：最小可见 layered surface 已落地，真机可见、`30fps` / `640px` 分档和 release-profile dev 性能 smoke 已跑；下一步补完整人工交互 smoke。

- 创建透明置顶无边框 Windows 原生 pet window。
- 播放 idle sprite / PNG 帧，支持 scale 1、基础透明和关闭。
- 跑 idle `3 x 30s` 对比当前 WebView 路线。

当前实现范围：

- 支持透明 layered window、置顶、无边框、tool window、不激活显示。
- 支持固定尺寸 frame loop。当前由前端 rasterize 36 帧当前 idle image 静息序列，Rust 侧预缓存每帧 DIB bitmap，并用 `WM_TIMER` 按 frame duration 推进。
- 支持 dev-only FPS / sample size 分档 smoke，用于同机比较 15fps、24fps、30fps 与 320 / 512 / 640px 放大尺寸下的观感和性能。
- 支持基础拖动：opaque hit-test 区域内左键按下后移动窗口。
- 支持基础 per-pixel alpha hit-test：低于阈值的透明像素返回 `HTTRANSPARENT`，opaque 像素返回 `HTCLIENT`。
- 支持右键入口：原生窗口右键会累计 `rightClickCount` 到 snapshot，并通过 Host Shell 复用系统级控制台 helper 打开 / 聚焦独立控制台；第一版不在隐藏的 WebView 主窗口内复刻本体右键菜单。
- 支持关闭命令销毁原生窗口，窗口销毁时释放 `NativeWindowData` 并停止 timer。

当前明确暂缓：

- 原生 surface 内完整复刻 WebView 本体右键菜单。
- 当前 suite / action runtime 的完整 action projection；当前 `flip` 模式只验证预烘焙翻牌帧在 native surface 下的质感。
- DirectComposition `dcomp` 模式已暂停，不验证连续动作序列、命中区域、拖动或菜单接线，也不再作为当前可人工验收的桌宠 surface。
- DirectComposition `dcomp` 模式当前未通过可见内容 smoke：DComp HWND visible 且输入 alpha 非零，但截图仍为透明空 composition。若未来重启，必须先用最小官方 sample 等价实现画出纯色 D2D rectangle 到 DComp surface，再接 bitmap；在此之前不得接管 / 隐藏 WebView host。
- DPI-aware 多帧尺寸重采样、位置持久化、多显示器恢复。
- WebView 隐藏后由 `idle` / `flip` layered native surface 继续承接系统托盘隐藏 intent；系统托盘“显示桌宠”当前会释放 native spike 并回到 WebView 主桌宠，避免用户 show intent 被 guard 抵消。

下一步 smoke 建议：

```bash
$env:VITE_ZPET_NATIVE_SURFACE_SPIKE='idle'; $env:VITE_ZPET_NATIVE_SURFACE_FPS='30'; npm run tauri dev
```

打开后记录：

- 原生 surface 是否可见，WebView 主窗口是否 transient hide；
- 透明边缘是否有明显黑边 / 白边 / alpha 泄漏；
- 左键拖动是否稳定，透明区是否点击穿透；
- 右键点击后 `read_native_pet_surface_spike_snapshot` 的 `rightClickCount` 是否递增，并且独立控制台是否被打开 / 聚焦；
- 退出应用后是否残留置顶窗口或后台线程；
- 自动侧已完成，人工侧只需补视觉和输入观察；如需复测性能，可继续使用同机 idle `3 x 30s` 口径。

已补短 smoke：

- 2026-06-26 在 Windows dev、commit / runtime commit `52bd751`，通过 `$env:VITE_ZPET_NATIVE_SURFACE_SPIKE='1'; npm run tauri dev` 启动原型。进程表显示 `z-pet` 主窗口标题为 `z-pet native pet surface spike`，`Responding=True`，说明原生 layered window 创建成功且消息循环可响应。前端成功 transient hide WebView 主窗口后，进程树仍包含 WebView2 子进程，但桌面可见窗口为原生 surface。
- 已跑短性能 smoke：`local/performance/visible-pet/2026-06-26-windows-native-surface-smoke.md`，`3 runs × 10s / 1s`，window size 标记为 `native-surface-320`。该报告在 gitignored `local/` 中，仅把关键摘要回填本文。
- 短 smoke 摘要：Total avg 3D mean / median / p95 / max 为 `7.909%` / `7.717%` / `8.331%` / `8.331%`；z-pet process-tree WebView avg row mean / median / p95 / max 为 `0.59%` / `0.382%` / `1.189%` / `1.189%`；z-pet WebView median sample 三轮均为 `0%`；z-pet WebView p95 sample mean / median / p95 / max 为 `3.462%` / `2.821%` / `6.149%` / `6.149%`；DWM avg row 与 max row 三轮均为 `0%`。
- 清理 smoke：结束后手动停止 dev `z-pet` 与本轮 Tauri/Vite node 进程，复查没有残留 `z-pet` 进程或 `z-pet native pet surface spike` 置顶窗口。
- 已尝试正式长度采样：2026-06-26 在 commit `7ab0fdf` 再次启动 dev 原型，窗口标题仍为 `z-pet native pet surface spike`；第一次 `3 runs × 30s / 1s` 因外层工具 timeout 只给 180s，低于 Windows `Get-Counter` 多轮采样实际耗时而超时，且未写出报告文件。已清理该轮 dev 与采样进程。
- 已补正式长度采样：2026-06-26 在 commit / runtime commit `ebbe596` 启动 dev 原型，通过向原生窗口投递 `WM_RBUTTONUP` 验证右键 smoke hook，窗口标题更新为 `z-pet native pet surface spike rc=1` 且 `Responding=True`。随后跑 `local/performance/visible-pet/2026-06-26-windows-native-surface-3x30.md`，`3 runs × 30s / 1s`，window size 标记为 `native-surface-320`。正式样本摘要：Total avg 3D mean / median / p95 / max 为 `9.053%` / `9.11%` / `9.782%` / `9.782%`；z-pet process-tree WebView avg row mean / median / p95 / max 为 `0.564%` / `0.543%` / `0.634%` / `0.634%`；z-pet WebView median sample 三轮均为 `0%`；z-pet WebView p95 sample mean / median / p95 / max 为 `5.033%` / `5.36%` / `5.439%` / `5.439%`；DWM avg row 与 max row 三轮均为 `0%`。结束后已手动停止 dev `z-pet`、Vite/Tauri node 与 PowerShell 采样进程，复查无 `z-pet` 残留。
- 2026-06-27 本机人工 smoke 追加：使用 VS Build Tools 环境启动 `$env:VITE_ZPET_NATIVE_SURFACE_SPIKE='idle'; npm run tauri dev`，自动侧确认 `z-pet native pet surface spike` layered window visible / responding，WebView host 无主窗口标题。用户观察反馈默认约 15fps 档“有种卡卡的感觉”，随后通过 `VITE_ZPET_NATIVE_SURFACE_FPS=30` 重启，反馈“相当丝滑，看样子不错”。再通过 `VITE_ZPET_NATIVE_SURFACE_SIZE=640` + 30fps 重启放大检查，用户反馈清晰度和观感 OK。这个结果支持把后续正式对照分成 15 / 24 / 30fps 与 320 / 640px 档位；默认低功耗 15fps 不宜直接代表最终用户观感。
- 2026-06-27 自动性能分档补充：在 commit / runtime commit `6f7f7c1` 分别跑 `local/performance/visible-pet/2026-06-27-windows-native-surface-30fps-320-3x30.md`、`local/performance/visible-pet/2026-06-27-windows-native-surface-30fps-640-3x30.md` 和 `local/performance/visible-pet/2026-06-27-windows-native-surface-30fps-640-dev-release-3x30.md`。三份均为 `3 runs × 30s / 1s`，前两份为 Tauri dev，第三份为 `tauri dev --release`；均设置 `VITE_ZPET_NATIVE_SURFACE_SPIKE=idle`、`VITE_ZPET_NATIVE_SURFACE_FPS=30`，640px 样本额外设置 `VITE_ZPET_NATIVE_SURFACE_SIZE=640`。`30fps / 320` 摘要：Total avg 3D mean `5.603%`，z-pet WebView median sample `0%`，p95 sample `2.565%`，DWM avg row `0.044%`，DWM max row `3.943%`。`30fps / 640` 摘要：Total avg 3D mean `5.889%`，z-pet WebView median sample `0%`，p95 sample `2.565%`，DWM avg row `0%`，DWM max row `0.027%`。`30fps / 640` release-profile dev 摘要：Total avg 3D mean `5.897%`，z-pet WebView median sample `0%`，p95 sample `2.943%`，DWM avg row `0%`，DWM max row `0.03%`。这说明尺寸放大和 30fps 没有破坏首轮 native surface 性能信号。
- 2026-06-27 自动右键 hook smoke：启动 `30fps / 640` native surface 后向 native HWND 投递 `WM_RBUTTONUP`，窗口标题从 `z-pet native pet surface spike` 更新为 `z-pet native pet surface spike rc=1`，进程仍 `Responding=True`。该项只证明原生右键事件可达和 `rightClickCount` hook 工作，不代表 WebView 右键菜单转发已经完成。
- 2026-06-27 自动清理复查：上述性能和右键 smoke 结束后均手动停止对应 Tauri dev / Vite / `z-pet.exe` 进程；最终用窄口径枚举确认没有残留 `z-pet`、本仓库 `tauri dev` 或本仓库 Vite dev server 进程。
- 2026-06-27 人工视觉 / 输入 smoke：在 commit `fa9ebe9`、`idle / 30fps / 640px` 档启动 `$env:VITE_ZPET_NATIVE_SURFACE_SPIKE='idle'; $env:VITE_ZPET_NATIVE_SURFACE_FPS='30'; $env:VITE_ZPET_NATIVE_SURFACE_SIZE='640'; npm run tauri dev`。用户观察反馈透明边缘、idle 顺滑度、左键拖动、透明区点击穿透均无问题；用户右键后自动侧读到窗口标题 `z-pet native pet surface spike rc=6` 且进程 `Responding=True`，确认右键 hook 可达。用户从状态栏点击退出后，自动侧复查无 `z-pet` 残留进程、无 `1420` 端口占用，窄口径命令行枚举未发现本仓库 `tauri dev` / Vite 残留链路。
- 2026-06-27 右键入口接线补充：layered native surface 的 `WM_RBUTTONUP` 现在不只更新 `rightClickCount` 和窗口标题，还会复用 Host Shell 的 `open_or_focus_tool_window(Console)` 打开 / 聚焦独立控制台；失败时只记录低敏 native diagnostic 并写入 snapshot `lastError`。这个选择把第一版 native 右键语义收敛为“进入控制面”，暂不在隐藏的 WebView 主窗口里复刻本体右键菜单。
- 2026-06-27 自动右键打开控制台 smoke：使用 `VITE_ZPET_NATIVE_SURFACE_SPIKE=idle`、`VITE_ZPET_NATIVE_SURFACE_FPS=30`、`VITE_ZPET_NATIVE_SURFACE_SIZE=640` 启动 dev native surface，自动侧确认 `z-pet native pet surface spike` visible / responding；向 HWND 投递 `WM_RBUTTONUP` 后，窗口标题更新为 `z-pet native pet surface spike rc=1`，并枚举到同一应用进程下出现 `z-pet Control Console` 窗口。结束后已手动停止本轮 Tauri dev / Vite / `z-pet.exe` 进程，窄口径复查无本仓库 dev 链路残留。
- 限制：性能样本支持“隐藏 WebView 主窗口后，原生 surface 可见 idle 下 WebView2 median 和 DWM 3D rows 明显收敛”的判断，人工视觉 / 输入 smoke 也已补齐透明边缘、拖动、透明区点击穿透、右键 hook 与退出清理；结合前序 WebView 默认 `30fps` dev 对照，layered native surface 方向性已经清楚，右键入口也已具备进入控制台的最小可用路径，但正式 Go 仍需补 suite / action runtime projection 评估，并决定是否需要后续恢复完整 WebView 本体右键菜单体验。

### Wave 2：基础交互 smoke

状态：右键计数 hook 与右键打开 / 聚焦独立控制台的工程接线已落地，并已通过自动 HWND smoke。

- 支持拖动、右键入口、点击穿透 / 命中区域。
- 支持窗口位置恢复、DPI / scale smoke。
- 验证托盘隐藏 / 恢复不会残留动画线程。

当前已落地：

- 原生 surface 在 opaque alpha hit-test 区域支持左键拖动窗口。
- 原生 surface 在透明像素返回 `HTTRANSPARENT`，用于验证透明区点击穿透。
- 右键入口会递增 `rightClickCount`，窗口标题会更新为 `z-pet native pet surface spike rc=<count>`，并复用 Host Shell 控制台窗口 helper 打开 / 聚焦独立控制台；2026-06-27 已通过自动投递 `WM_RBUTTONUP` 验证事件可达且控制台窗口出现。

### Wave 3：动作语义接线

- 接入当前 runtime 的少量动作 projection：idle、touch feedback、一次性动作、loop action。
- 明确哪些 effect preset 首版不支持，以及 fallback 到 WebView surface 的策略。

### Wave 4：决策记录

- 根据性能、视觉和工程复杂度写 go / no-go 结论。
- 如果 go，另起正式 Windows native pet renderer roadmap。
- 如果 no-go，回填当前 WebView roadmap：接受成本、保留低功耗 profile 和用户说明。

状态：已 Go。2026-06-27 已新增 `docs/development/deferred/2026-06-27-windows-native-pet-renderer-roadmap.md`，把后续工作定义为 Windows 可选 native renderer 后端正式化；默认 WebView 主桌宠仍保持不变，直到正式 roadmap 完成 renderer contract、runtime projection、DPI / position、性能和用户启用策略验证。

2026-06-28 handoff：正式 roadmap 已承接 renderer backend contract、runtime-facing frame projection、native controller / adapter、DPI / 位置同步、native 右键打开控制台、系统 presence 显示 / 隐藏语义与 app-scoped `rendererPreference` 实验开关。本文后续只作为 Go 证据、首轮性能摘要和 spike 决策背景保留；剩余 release-profile 性能矩阵、GDI / USER 资源 soak、真实 DPI / 多屏 smoke、用户启用路径和是否默认化的判断，统一在 `docs/development/deferred/2026-06-27-windows-native-pet-renderer-roadmap.md` Wave 5 / Wave 6 回填。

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
- 原生右键第一版已选择转发为打开 / 聚焦独立控制台；后续是否需要恢复完整 WebView 本体右键菜单体验？
- 如果 native surface 成功，Windows 默认体验是否仍保持 WebView，还是只在用户开启省电模式时切换？
