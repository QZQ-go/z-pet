ID: ZP-2026-0006
Kind: feature
Priority: P1
Title: DComp Revival Roadmap
Owner: qzq
Created: 2026-08-28
Updated: 2026-10-25
Scope: windows-renderer
Source: docs/learning/2026-08-28-dcomp-spike-transparency-unblock.md
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/tasks/deferred/ZP-2026-0008-dcomp-and-rig-animation-work-plan.md、docs/tasks/proposed/ZP-2026-0007-dcomp-rig-animation-roadmap.md

# DComp Revival Roadmap

## 当前交接摘要（2026-10-25）

本路线转为 deferred：当前没有正在执行的 DComp 专项批次，保留已有实现、研究与证据，不再用旧会话协议表示正在开发。2026-09-02 的 [DComp Gate 评审与 Windows 验证](../../development/done/2026-09-01-dcomp-gate-pr-review-fixes-and-windows-validation.md) 已记录维护者整体验收达到合并门槛并合入 main；该结论不等于旧稳定性 Gate 的每一细项均有独立证据。

仍保留的边界：托盘 / 快捷键 / 聊天 handoff 显隐、快速拖拽、设备丢失恢复及量化采样在该回执中标为未单独执行；原生菜单和 resize 生命周期改进也没有在本轮验收。不得把它们勾成完成，也不把 DComp 验收重新加入普通 WebView 交付门禁。

重启条件：维护者明确启动 DComp / rig 动画专项，选定 Windows 验证环境、当前代码基线和独立交付范围，先复核既有回执后安排剩余项。现行启动和隔离入口遵守根 `AGENTS.md` 与 [窗口架构](../../architecture/host-shell-windowing.done.md)。以下 2026-08/09 的分支、会话 ID、端口互斥和 Wave 协议仅作历史，不再是当前会话的执行授权或开发命令。


`feature/dcomp-revival` 分支，与主线 `feature/native-frame-baking` 并行推进（双渲染路线分工与实例轮替约定见分支约定；共享文件互不修改，公共契约经 develop 汇合）。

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

## 历史阶段约束（2026-08）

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

## 目标修订（2026-08-28 晚，用户决策）

- **首要目标**：基于 DComp 模式追齐全部既有功能——接入原先的动画方式（翻牌、点击触发、AI 触发等），不再等待新套组能力规划。
- **终局目标**：所有波次验证通过后，**完全剔除 WebView 渲染桌宠的代码路径**，渲染器精简为单一原生实现，避免双渲染路径代码膨胀与互相打架。WebView 保留为运行时"脑"（调度/编排/控制台/聊天/设置），不再承担桌宠显示。

## Wave 4：功能追齐（解冻，进行中）

原计划"经 develop 汇合后实现 adapter"调整为直接在既有运行时上追齐：

- [x] 点击触发：DComp 单击以合成事件转发 pet-card（2026-08-28，Wave 4 首增量；坐标经宿主物理原点换算）。
- [x] 双角色修复：静态模式不挂 back visual（恒等变换下裁剪不生效，内置背面素材会从正面透明像素透出，表现为"套组角色+猫娘叠加"）；背面跟随激活套组随动作接入一并处理。
- [x] 点击触发：DComp 单击以合成事件转发 pet-card（2026-08-28，Wave 4 首增量；坐标经宿主物理原点换算）。
- [x] 双角色修复：静态模式不挂 back visual（恒等变换下裁剪不生效，内置背面素材会从正面透明像素透出，表现为"套组角色+内置角色叠加"）；背面跟随激活套组随动作接入一并处理。
- [x] idle 呼吸：16ms 定时器驱动 Y 轴正弦浮动（3.2s 周期、±10px），静态/翻面模式均生效；翻面默认仅动作切换触发（持续翻面仅作 smoke 开关）。
- [x] 模式切换接线：运行时命令结果 → spike 重光栅化该槽位（rest/working/feedback/expression 全槽位）。
- [x] 套组切换接线：偏好订阅 → spike 重光栅化激活套组 idle。
- [ ] 翻牌触发：翻面动画接到动作过渡（flip-handoff），翻面仅在 idle↔working 等过渡时执行。
- [ ] AI 触发：AI 动作意图经运行时动作通道生效（模式切换接线后自动获得）。
- [ ] 背面素材套组跟随（替代写死的 bundled 摸头图）。
- [x] Soak 与泄漏（2026-08-28 深夜，25 分钟 × 60s 采样）：句柄 716±2、线程 49-51、GDI +7/23min（缓存级，此前 +79 确认为一次性分配）、内存 133.4MB 恒定——零泄漏、零卡死。嵌套菜单卡死已修（TrackPopupMenu 再入护栏 + 弹出前追加条目的顺序 bug 修复）。
- [x] 置顶丢失修复：根因是联合拖动每步调用 Tauri `set_position`（Win32 层等效 `HWND_TOP` 且不带 `SWP_NOZORDER`，逐步降级置顶宿主）。三重防护：DComp 窗 `WM_WINDOWPOSCHANGING` 置顶锁（任何 z 序变更强制回 TOPMOST）、按下时重新锚定置顶（点击自愈）、拖动结束重置宿主 always-on-top。
- [x] 透明背景吞点击：挂载采样从固定 320 改为宠物图实际显示尺寸（物理像素），DComp sprite 与 WebView 卡片矩形对齐——运行时光标交互同步按卡片矩形判定，尺寸错位的差集即死区。
- [x] 翻牌延迟修复（2026-09-02）：旧实现每个 projection 都把约 6MB base64 像素重过 IPC 并重建 D3D 纹理，点击到翻牌可见延迟 240-430ms。新增 contentKey 内容缓存：native 按 FNV-1a key 缓存解码后的 premultiplied BGRA（LRU 8 项），相同素材对的重复 projection 只发送空载荷引用；缓存 miss 时返回固定文案、WebView 侧自动携带完整像素重试。实测点击到 generation 应用降至 16-28ms。

## 分支策略（2026-08-28 深夜，用户决策）

- Route A（`feature/native-frame-baking`，layered 路线）**搁置**：效果不及本路线；分支源码保留，**不合并进 main**。
- 本路线（DComp）经 **develop 审计通过后合并进 main**；后续新功能走 feature → develop 流程。
- WebView 宿主渲染代码的剔除**提级**：当前批次先进 develop，剔除工作在 dcomp 分支上继续进行。

## WebView 宿主渲染剔除（进行中 2026-08-28 深夜）

layered 路线搁置后整条链路成为死代码，第一批剔除已完成：

- [x] dcomp 直接挂载：`pet-app.ts` 不再经由 layered adapter/controller（控制器、adapter、frame projection、validation sequence、pet-renderer-backend 五组文件删除）；启动 show-intent 竞态随控制器一并消失。
- [x] Rust 侧删除 layered spike 模块（`platform/native_pet_surface.rs`）、三条 layered 命令与请求类型。
- [x] spike TS 内 layered 帧烘焙全链路（idle/flip 计划、光栅化、fps/size 覆盖、layered 命令包装）删除；模式收敛为 webview | dcomp；启动器移除 native 模式。
- 净效果：`native-pet-surface-spike.ts` 1500+ 行 → 816 行；删除 7 个 layered 专属测试文件（-92 测试）。
- [x] Batch 2（b1bfeb5，-267 行）：PetRendererPreference 收敛为 webview 单值；控制台渲染器 toggle 删除；nativeDesktopRendererVisible presence 字段/写入方法删除。
- [x] Batch 3（82d1c40，-164 行）：Rust 侧 write_native_desktop_renderer_presence 命令、PetVisibilityState 字段与方法、PetPresenceSnapshot 字段全链路删除；托盘/快捷方式分支简化。
- [x] Batch 4：ops/run-native-renderer-validation.mjs（1054 行 layered 验证矩阵）+ package.json 脚本 + ops README 章节删除。
- 四批累计：约 -9258 行 / +175 行。
- 待续：resize 编辑器 WebView 卡片可见问题（功能修复，非纯删除）。

## 待修复与未来规划（2026-08-29 用户决策挂起）

- **Resize 编辑器竞态**：保存/取消路径存在时序竞争（双开窗连闪、偶发访问违规），多轮修补后回滚到稳定基线；待单独轮次系统性重做（方案：编辑状态机集中管理 DComp 窗口生命周期，而非分散的观察器/事件监听）。
- **原生右键菜单样式统一**：当前 TrackPopupMenu 使用系统样式，与应用的 pet-context-menu 视觉语言（毛玻璃、圆角、分组、checkbox 勾选态）不一致；需要自绘原生菜单或返回 WebView 菜单并解决层级问题。

## Wave 4+：正式后端接入（仅 Wave 3 Go 后）

- 经 develop 汇合 native-frame-baking 最终公共契约，实现 `windows-native-dcomp` adapter 消费统一投影；输入、窗口生命周期、soak 与验收沿路线图原文（Wave 5-7）执行。

## 已知障碍登记（不阻塞推进）

- 启动竞态：宿主 reveal 的 `visible` 事件被共享控制器当作用户显示意图释放 spike（`native-renderer-controller.ts` `onVisibilityChanged` 分支，未按 `ownsHostVisibility` 区分 companion 模式）。修复属共享文件，登记到 develop 汇合清单。临时绕过已落地：`VITE_ZPET_DCOMP_PERSIST=1`（启动器 `--persist`）让 dcomp 伴随窗忽略关闭调用，整个会话存活，进程退出自然回收。
- 排障教训（2026-08-28 晚）：dev 运行期间编辑 Rust 源码会触发 tauri 文件监视器自动重建并重启应用，窗口随进程无声消失且不触发 WM_DESTROY——验证期间禁止边跑边改；另本机 PowerShell P/Invoke `FindWindowW`/`EnumWindows` 存在失明问题，窗口存活检查应使用 `Get-Process` 的 MainWindowTitle（.NET 路径）。
