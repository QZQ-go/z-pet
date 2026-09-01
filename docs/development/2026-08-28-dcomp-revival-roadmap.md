# DComp Revival Roadmap

状态：active。`feature/dcomp-revival` 分支，与主线 `feature/native-frame-baking` 并行推进（双渲染路线分工与实例轮替约定见分支约定；共享文件互不修改，公共契约经 develop 汇合）。

## 背景与重启依据

2026-06-27 DComp 子 spike 因「surface / visual 呈现层全透明」暂停。2026-08-28 复盘（`docs/learning/2026-08-28-dcomp-spike-transparency-unblock.md`）证明该结论是 DPI 虚拟化测量伪影，真实阻塞是 spike 前端 canvas 跨域污染（已修，`b345b32`）。管线已在运行应用上端到端验证：纯色方块可见、bundled sprite 以透明背景正确叠加。DComp 路线的核心卖点——无需预烘焙帧的 GPU 合成 3D 翻面——重新进入可验证状态。

与 layered 路线的关系：layered（`UpdateLayeredWindow` + 帧烘焙）是已被 native-frame-baking 主线验证的低功耗路线；DComp 不替代它，而是验证「合成变换替代帧烘焙」是否值得作为独立后端存在。Wave 3 的 Go/No-Go 门槛即为此设。

## 开发启动方式（三模式互斥）

经 `ops/launch-dev-pet.mjs`（npm 脚本 `dev:pet*`）显式选择，启动器检查 1420 端口并拒绝重复实例：

| 命令 | 模式 | 屏幕上看到什么 | WebView 宿主 |
| --- | --- | --- | --- |
| `npm run dev:pet` | webview（默认） | WebView 桌宠 | 可见（即生产行为） |
| `npm run dev:pet:native` | native layered spike | 原生分层窗口桌宠 | 被接管隐藏（attach 失败自动回退） |
| `npm run dev:pet:dcomp` | dcomp 伴随诊断窗 | WebView 桌宠 + 附近 DComp 伴随窗 | 保持可见，不接管 |
| `npm run dev:pet:dcomp:solid` | 同上 + 整面纯色 | 纯色方块（可见性门槛） | 同上 |
| `npm run dev:pet:dcomp:flip` | 同上 + 3D 翻面 | 伴随窗持续双面旋转 | 同上 |

不设任何标志直接 `npm run tauri dev` 等价于 webview 模式；`VITE_ZPET_NATIVE_SURFACE_SPIKE=idle|flip|dcomp` 与 `?nativePetSurface=` 查询参数仍是底层开关，日常开发一律走上面的显式入口。

## 硬性约束（全程有效）

- `dcomp` 模式仍是 dev-only 诊断 companion window，不接管 / 隐藏 WebView 宿主。
- 不修改共享渲染文件：`native-renderer-controller.ts`、`windows-native-layered-renderer-adapter.ts`、`native-renderer-frame-projection.ts`、`pet-renderer-backend.ts`。DComp 工作限定在 `src-tauri/src/platform/native_pet_dcomp_surface.rs`、`src/shell/native-pet-surface-spike.ts` 的 dcomp 分支、增量命令与 ops 标签。
- 可见性验收以「应用本体 + 用户目视」为准；cargo test 二进制窗口在本机不上屏（见 learning 文档），探针只用于内容合成取证（PrintWindow）。
- 实例轮替：单实例约定 + 用后即还。

## Wave 0：路线固化（已完成 2026-08-28）

- 本文档 + learning 复盘 + `ZPET_DCOMP_SOLID_SMOKE` 纯色门槛工具（`b345b32`）。

## Wave 1：最小可见内容（已完成 2026-08-28）

- 纯色 smoke 用户目视可见；D2D 批次约束（不可对 DComp 返回的 context 再套 BeginDraw/EndDraw，0x88990001）已验证并写入代码注释。

## Wave 2：真实素材与层序（完成 2026-08-28）

目标：companion window 展示「跟随激活套组」的静态内容，边缘 alpha 无黑边白边。

- [x] 位图上传 + 逐像素 alpha 上屏验证（bundled sprite，用户目视）。
- [x] 修正 visual 层序：`AddVisual(back, insertAbove=true, front)` 使 back 叠在 front 上，静态显示的是 back（bundled 素材）；已改为 front 置顶（front 跟随激活套组的当前可见图）。
- [x] 应用内目视验收：静态显示激活套组 idle 图（甘雨），边缘无黑边 / 白边（用户确认，导入套组 asset.localhost 素材）。
- [x] 尺寸 / DPI 对齐检查：压扁根因为 `rasterizeDcompFlipSurface` 把每面拉伸到联合外接框；已改为按各自宽高比 contain 居中（`resolveDcompSurfaceContainDraw`，含单测）。companion 为 sample 尺寸诊断窗，不追求与宿主像素级一致。

## Wave 3：原生翻面与价值判定（完成 2026-08-28，有条件 Go）

目标：验证 DComp 的差异化能力——合成 3D 变换替代帧烘焙——并给出 Go/No-Go。

- [x] `ZPET_DCOMP_FLIP_SMOKE=1` 门控启用现有 flip transform（Matrix4x4 rotY + perspective，WM_TIMER 驱动，900ms 循环）。
- [x] 目视验收：正反面依 backface visibility 正确交接、无闪空。首验发现周期回绕「闪回」bug（角度每周期只算 0..180，back 完全显示瞬间硬切回 front），已改为整圈 0..360 无缝旋转并复验通过。ease 曲线在正面呈现点的减速停留为观感取舍，暂保留。
- [x] 稳定时间源复查：动画进度基于 `started_at` elapsed，每帧独立计算，无累计漂移。
- [x] 静止态不空转：静态模式不再启动 16ms timer（KillTimer 清残留），内容只需初始 Commit——实测 z-pet 进程 GPU 30/30 采样 0%。
- [x] 同机 A/B（2026-08-28，2×30s/组，`--mode manual`，本机有后台负载，webview 中位在 0.94%-2.3% 间波动属环境噪声）：

| 模式 | z-pet 进程 GPU | msedgewebview2 中位 | dwm 均值 |
| --- | --- | --- | --- |
| webview 基线 | 0 | 0.94% | 0.37% |
| native layered（本分支 spike，15fps 帧步进，宿主隐藏） | 0 行 | 0% | 0.10% |
| dcomp 静态伴随（WebView 桌宠保持可见） | 0%（30/30） | 2.2% | 0.18% |
| dcomp 连续翻面（900ms 循环，16ms Commit） | 0%（30/30） | 2.3% | 0.82% |

结论：DComp 全部成本落在 DWM 合成（静态 ≈ 0，连续 3D 翻面 +≈0.6%），应用进程零可测开销，远低于 3% 判断线；「GPU 合成变换替代帧烘焙」的差异化能力成立。**Wave 3 判定：有条件 Go**——生产化前仍需输入/生命周期（Wave 5）与启动竞态修复（develop 汇合清单）。

Go：无需预烘焙即可高质量 3D 翻面，或相同视觉下持续成本显著低于 layered。No-Go：仅做到与 layered 等价且无成本优势 / 兼容性问题 / 复杂度超收益。

## Wave 5 输入切片（spike 范围内先行完成 2026-08-28）

不依赖 develop 汇合、完全落在 spike 领地的输入能力，用户已目视验收：

- [x] 逐像素 alpha 命中（WM_NCHITTEST，透明像素返回 HTTRANSPARENT，阈值 12）。
- [x] 左键拖动 + 4px 阈值区分单击/拖动（镜像 layered spike 的实现并纳入 Route A 教训）。
- [x] 左/右键计数写入窗口标题（`lc`/`rc`，不动共享快照结构）。
- [x] 静态模式窗口贴紧正面 sprite（专用表面计划 `createNativePetDcompSurfacePlan`，仅 4px 容差），把 HTTRANSPARENT 跨线程死区缩到发丝级——根因：HTTRANSPARENT 的穿透只对同线程下层窗口生效，DComp 窗口独立 STA 线程，落在旧 padding 环内的点击被系统丢弃。
- [x] 翻面模式宽度按对角线 ×1.15 扩展（留透视余量），旋转中段不再切角（用户确认）；翻面时横向死区相应变宽，属动画必需取舍。

Wave 5 第二切片（2026-08-28 晚，用户验收通过）：

- [x] 右键打开/聚焦控制台（AppHandle 经命令层注入 spike，镜像 layered 行为，含失败诊断事件）。
- [x] WM_DPICHANGED 采用系统建议矩形，跨显示器拖动视觉尺寸连续（用户确认跨屏拖动正常）。
- [x] 设备丢失防御：SurfaceConfig 留存于窗口数据，Commit 失败（驱动重置/睡眠恢复典型症状）自动重建整条 D3D/D2D/DComp 链，失败记录 last_error 等待下次 open（无法按需触发，代码路径已审）。
- 注：点击计数只在窗口标题里（无边框窗口不渲染标题），供 Get-Process / 诊断读取。

仍留待后续：单击坐标转发 WebView 运行时（依赖共享事件管道，随 Wave 4/develop 汇合做，Wave 4 本身因新套组能力尚在规划而挂起）；托盘集成属 companion 模式非必需项。

## Wave 4+：正式后端接入（仅 Wave 3 Go 后）

- 经 develop 汇合 native-frame-baking 最终公共契约，实现 `windows-native-dcomp` adapter 消费统一投影；输入、窗口生命周期、soak 与验收沿路线图原文（Wave 5-7）执行。

## 已知障碍登记（不阻塞推进）

- 启动竞态：宿主 reveal 的 `visible` 事件被共享控制器当作用户显示意图释放 spike（`native-renderer-controller.ts` `onVisibilityChanged` 分支，未按 `ownsHostVisibility` 区分 companion 模式）。修复属共享文件，登记到 develop 汇合清单。临时绕过已落地：`VITE_ZPET_DCOMP_PERSIST=1`（启动器 `--persist`）让 dcomp 伴随窗忽略关闭调用，整个会话存活，进程退出自然回收。
- 排障教训（2026-08-28 晚）：dev 运行期间编辑 Rust 源码会触发 tauri 文件监视器自动重建并重启应用，窗口随进程无声消失且不触发 WM_DESTROY——验证期间禁止边跑边改；另本机 PowerShell P/Invoke `FindWindowW`/`EnumWindows` 存在失明问题，窗口存活检查应使用 `Get-Process` 的 MainWindowTitle（.NET 路径）。
