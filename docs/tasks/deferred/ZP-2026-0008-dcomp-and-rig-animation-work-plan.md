ID: ZP-2026-0008
Kind: feature
Priority: P1
Title: DComp 与高自由度动画双会话总工作计划
Owner: qzq
Created: 2026-08-29
Updated: 2026-10-25
Scope: windows-renderer
Source: dual-session-protocol
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/tasks/deferred/ZP-2026-0006-dcomp-revival-roadmap.md、docs/tasks/proposed/ZP-2026-0007-dcomp-rig-animation-roadmap.md

# DComp 与高自由度动画双会话总工作计划

## 当前交接摘要（2026-10-25）

本路线转为 deferred：当前没有正在执行的 DComp 专项批次，保留已有实现、研究与证据，不再用旧会话协议表示正在开发。2026-09-02 的 [DComp Gate 评审与 Windows 验证](../../development/done/2026-09-01-dcomp-gate-pr-review-fixes-and-windows-validation.md) 已记录维护者整体验收达到合并门槛并合入 main；该结论不等于旧稳定性 Gate 的每一细项均有独立证据。

仍保留的边界：托盘 / 快捷键 / 聊天 handoff 显隐、快速拖拽、设备丢失恢复及量化采样在该回执中标为未单独执行；原生菜单和 resize 生命周期改进也没有在本轮验收。不得把它们勾成完成，也不把 DComp 验收重新加入普通 WebView 交付门禁。

重启条件：维护者明确启动 DComp / rig 动画专项，选定 Windows 验证环境、当前代码基线和独立交付范围，先复核既有回执后安排剩余项。现行启动和隔离入口遵守根 `AGENTS.md` 与 [窗口架构](../../architecture/host-shell-windowing.done.md)。以下 2026-08/09 的分支、会话 ID、端口互斥和 Wave 协议仅作历史，不再是当前会话的执行授权或开发命令。


本文是 `feature/dcomp-revival` 与动画系统会话共享的总协议，不是任一会话的私有 roadmap。所有实现必须以当前代码、既有 runtime 契约和本文件的边界为准。

## 历史验证记录（2026-08-30）

- 已完成 runtime animation projection、DComp static/once/loop 映射、透明像素命中和直接 runtime click handoff。
- 已修复 DComp 线程边界：`SurfaceConfig` 不再携带 `AppHandle`；Tauri 宿主窗口查询、移动、置顶和事件发射通过 `run_on_main_thread` 排队；拖动宿主锚点使用异步 generation 保护，避免 DComp 窗口过程阻塞等待 Tauri 主线程。
- 已修复 once 翻牌完成后的静态收敛，避免完成后继续按 loop 逻辑报告或显示错误面。
- 本轮将 DComp engine 收敛为一个始终挂载的 pet visual 与两张预上传 source/target surface：once 在实际 `90°` 侧边点把 `SetContent(target)`、变换和呼吸偏移合并为一次 Commit，loop 在 `90°`/`270°` 切换内容；once settle 只归一化为静态目标，不再维护第二个 sibling visual，因此结构上无法再合成双角色。projection 更新仍保留旧 surface 直到新内容 Commit 成功，消除透明空窗路径。
- 本轮新增高分辨率 one-shot waitable timer 与可泵 STA 消息循环，以单调 `16_666_667ns` deadline 驱动 static breathing、once flip 和 loop flip；snapshot 新增 `timerTickCount`、`commitCount`、`surfaceSwapCount`、`engineRecoveryCount`、`staleUpdateDropCount`、`commitErrorCount`、`lastCommitIntervalMicros` 与 `attachedVisualCount`，不再把 `frameCount` 当 FPS。
- 本轮新增 latest-wins projection coordinator：异步 raster/宿主几何/invoke 前均检查 generation；同 generation 的 resize 使用 revision 覆盖；dispose 后不会重新打开 DComp。Rust request 追加 renderer session id，同 session 内严格拒绝旧 generation，不同 WebView renderer session 可从零开始；设备恢复失败后下一次 open 可重新建链。
- static breathing、projection content swap、once/loop flip 与 once settle 现在共用一个持续的呼吸时钟；交换和收敛 Commit 均继承当时的 Y 偏移，不再先归零到默认位置后开始或结束翻牌。
- 本轮消除翻牌启动时的几何顿挫：Y 轴旋转不再按二维对角线 `hypot(width, height) * 1.15` 扩张 surface，而是始终使用正反面紧联合绘制框；DComp 物理采样改取不参与动作 transform 的稳定 subject frame，原生透视深度统一提高到最长边的 `4.25` 倍，横向 4px / 纵向 14px padding 可覆盖最大 1024px 采样下的透视外扩与呼吸偏移，并有 Rust 边界测试保护。
- 修复后现场真实 runtime 点击令标题计数 `lc=22 -> 23`，可见 HWND 仅由 `372x278` 变为 `379x283`；此前约 92px 的对角线扩宽已经消失，余下 `7x5px` 与两张动作素材不同的 threshold-12 alpha 轮廓一致。用户现场同时确认无第二个角色、无空白帧；该条只记录本次几何结论，不据此提前勾选完整稳定性 Gate。
- 本轮将 DComp once/loop 翻牌时长与 WebView 共用 `PET_FLIP_TRANSITION_MS = 680`，原生侧改用 `cubic-bezier(0.22, 1, 0.36, 1)` 的 x 反解 evaluator，保留 `240..3000ms` 安全范围；projection 准备阶段并行读取宿主几何，并以有界 Promise cache 复用已完成的 alpha 边界和 surface raster，失败项自动淘汰。
- 本轮为 DComp surface 保留横向 4px padding、纵向 14px padding，为原生 `+/-10px` 呼吸偏移提供上下余量；surface 仍按中心锚定，宿主尺寸缺失时向上补偿 10px，静止可见中心不变；命中测试同步扣除当前呼吸偏移。该几何调整仍待本轮现场目视确认，不据此提前勾选完整稳定性 Gate。
- 自动验证通过：前端完整测试 188 个文件 / 1,780 个测试，DComp focused Vitest 18 个测试，`npm run build`，`cargo check`，DComp Rust focused tests 15 个，`git diff --check`。
- Rust 完整测试此前为 152 通过、10 个 symlink 测试因 OS error 1314（客户端没有所需的特权）失败；该失败与本次 DComp 修改无关。当前 toolchain 未安装 `cargo-fmt.exe`，因此未执行 `cargo fmt --check`。
- 上一轮现场验收在正常观察下确认初始 idle 可见并持续呼吸、Win32 点击可触发 transition 并落到目标静态姿态，且未见明显透明空窗、闪回或黑白边；后续慢放捕获到翻牌首个 Commit 中两个 sibling visual 同时朝向屏幕造成的局部双角色重影，本轮已改为单 visual/90°原子换图，等待新现场复验。此前一次 5 秒资源采样 handles `766 -> 766`、threads `52 -> 52`、working set `139.3 -> 139.4 MB`、CPU 时间约增加 `0.22s`。
- 现场限制：WebView2 进程确实以 `--remote-debugging-port=9223` 启动，但当前 Browser Use 只有 IAB backend、无 CDP backend，无法读取 Tauri/DComp snapshot；因此本轮没有伪称取得现场 `timerTickCount`/`commitCount`，也没有把截图刷新、CPU 或 GPU 利用率当作 DWM Present FPS。真实 DWM Present cadence 仍需独立本机捕获/Present 证据。

## Gitea 审核分支本地整合记录（2026-09-01）

- 本地审核分支以作者 Gitea `main` 的 `ded94566` 为基线，在 `review/dcomp-gate-local` worktree 中按逻辑波次重建 DComp 能力；未直接合并无共同祖先的 ZIP 导入历史，也未恢复 layered renderer 路径。
- 本轮保留当前 DComp 单 visual、latest-wins projection、稳定呼吸/翻牌 cadence、DPI/alpha 命中和主线程 host operations；增量加入 frame-statistics snapshot、受保护的 debug device-loss 注入、DComp hide/show、resize editor 单会话终结保护、WebView context-menu 坐标桥接、`toggle-working` 控制面同步，以及 `tools/z-pet-perf-monitor` 统一入口。
- `frameStatistics` 记录 DirectComposition/DWM compositor 统计，不等同于 FPS；device-loss 注入仅允许 debug build 且要求 `ZPET_DCOMP_DEVICE_LOSS_SMOKE=1`，生产构建不启用该入口。
- 离线 focused tests、TypeScript build、Rust `cargo check` 和文档检查已通过；Windows GUI、真实驱动 TDR、管理员 ETW/PresentMon、完整 Rust test suite 与长时间 soak 仍需在具备对应环境和权限时单独取得证据，不在本记录中提前勾选完整稳定性 Gate。

## 目标与终局

当前主路线是 DComp。首要目标是先在 DComp 模式追齐既有桌宠功能：套组素材、idle/working 翻牌、点击反馈、scheduler、右键菜单、AI/chat 触发、置顶、透明命中和长期稳定性。

最终目标是：

```text
输入 / scheduler / AI / chat / menu
          -> PetRuntime / PetOrchestrator
          -> Animation Intent
          -> Animation Resolver
             + Legacy Clip
             + Rig Clip
             + Procedural Clip
             + AI-constrained Clip
          -> 唯一 Pose Mixer
          -> DComp Visual Tree
```

WebView 继续承担运行时脑、聊天、控制台、设置和调度；在全部 DComp Gate 与动画 Gate 通过后，才删除 WebView 桌宠视觉渲染路径。Route A `feature/native-frame-baking` 仅保留源码，不合并进 `main`。

## 会话与分支

### 当前会话：`sess_1b78226d-6f2e-44dc-b674-3007da7c2804`

分支：`feature/dcomp-revival`，worktree：`.worktrees/dcomp-revival`。

职责：

- 收尾 DComp Wave 4/5，并保持 WebView runtime 为唯一行为源。
- 将 DComp 点击接到 `runtime.dispatchClickAtPoint()`，禁止通过隐藏 `.pet-card` 合成鼠标事件。
- 将 runtime 的真实动作投影传给 DComp，至少包含 `actionId`、`actionGroupId`、`visualSlot`、正反面素材、`playbackMode`、`durationMs`、`effectPresets`、`transition`、`returnTarget` 和 `generation`。
- 完成 idle/working 翻牌 handoff、一个 loop 动作（`soft-breath` 或等价呼吸）和一个 once 动作（推荐 `notice-pop`）。
- 处理快速切换、异步图片加载竞态、旧套组素材淘汰、背面素材跟随和动作完成后的回落。
- 接通点击、scheduler、context menu、AI、chat action 与套组切换。
- 完成 DComp-owned 生命周期、置顶、DPI、透明命中、设备丢失恢复、菜单和窗口生命周期回归。
- 做功耗、句柄、线程、内存、GDI 资源和长时间 soak 验收。
- RA0 以后负责真实 Windows `IDCompositionAnimation` / `CreateAnimation` / `SetAnimation`、DComp 属性绑定和重装动画验证。
- 新动画系统通过 Gate 后再接入；最终删除 WebView 桌宠视觉代码。

当前会话允许修改：

```text
src/pet-app.ts
src/pet-app/**
src/runtime/**
src/shell/native-pet-surface-spike.ts
src-tauri/**
src/styles/pet-stage.css
src/state/pet-preferences*.ts
docs/development/**
```

### 另一会话：`sess_5daaea0d-7ea2-45a2-867d-c2897035be02`

分支与 worktree 由该会话自行维护，但必须从同一基线派生，并在交付时提供 commit、接口说明和 fixture 路径。

在 DComp Gate 通过前的职责：

- 处理 layered 资产，制作 3-5 节点的最小 fixture。
- 编写 rig manifest：节点层级、父子关系、pivot、anchor、z-order、遮挡修复和素材命名。
- 实现平台无关的 cubic track、Pose、Clip、Pose Evaluator、Pose Mixer、override/additive blend、cross-fade 和参数约束。
- 实现程序化 operator：呼吸、摆动、spring/damped follow 和基础尾链跟随。
- 形成离线 deterministic tests、离线 playback harness 和 Canvas preview。
- 首批 clip：`idle_breathe`、`wave_greeting`、`head_tilt`、`tail_follow`、`notice_pop`。
- 提供可由当前会话审查的 schema、fixture、测试结果和迁移说明。

在 DComp Gate 通过前，禁止修改：

```text
src/pet-app.ts
src/runtime/pet-runtime.ts
src/runtime/pet-orchestrator.ts
src/runtime/pet-runtime-renderer.ts
src/runtime/pet-motion-lifecycle.ts
src/shell/native-pet-surface-spike.ts
src-tauri/**
src/styles/pet-stage.css
src/state/pet-preferences*.ts
```

优先使用：

```text
src/animation/**
artifacts/rig/**
docs/draft/**
docs/development/**
```

素材生产工具链 `z-pet-tool` 自 2026-10-02 起迁出主仓库（独立仓库维护），不再是本仓库子模块；其改动在该仓库内独立提交，与主仓库交付解耦。

## DComp Wave 收尾顺序

### Wave 4A：统一动作投影

- runtime 在每次 `PetTransitionPlan` 应用时产生单一动画投影。
- 投影中的素材必须来自 `PetImageManager` / suite resolver 链路，不得读取 zip、suite 文件或绝对本地路径。
- `from` 是当前可见面，`visualSlot` 是目标面；DComp 只依据投影，不猜 `result.mode as PetVisualSlot`。
- projection 使用 generation；异步 rasterize 完成后若 generation 已过期，丢弃结果。

### Wave 4B：最小可见闭环

- 初始 idle 使用当前激活套组的 idle 素材；DComp 始终只挂一个 pet visual，source/target 作为预上传 surface 保留。
- DComp 点击直接换算到 runtime viewport 坐标并调用 `dispatchClickAtPoint()`。
- `idle -> working` 与 `working -> idle` 触发一次 DComp 翻牌；单 visual 在实际 `90°` 侧边点原子换成目标 surface，完成时仅归一化为稳定静态目标面。
- DComp 原生定时器保留一个平滑呼吸动作；不得与 WebView CSS 同时写同一可见变换。
- 证据必须同时包含 runtime snapshot、DComp snapshot、用户目视结果和无双角色/无闪回/无黑白边结论。

### Wave 4C：既有功能追齐

- loop 与 once 动作各至少一个真实样例。
- once 完成与回落由 runtime lifecycle 驱动，DComp 不得复制另一套完成计时器语义。
- 快速动作切换、套组切换和图片加载竞态必须有 stale generation 测试。
- context menu、AI、chat、scheduler 触发必须与 WebView runtime 结果一致。

### Wave 4D：DComp-owned 生命周期

- DComp 窗口成为唯一可见桌宠层，WebView 宿主只保留运行时与控制表面。
- 隐藏/显示、关闭、托盘、always-on-top、拖动、跨屏 DPI 和设备丢失恢复必须不产生第二只桌宠。
- resize editor 竞态暂不在本波次重做，继续保留 `isolated-resize-editor` 基线并登记为后续路线。
- 原生右键菜单样式统一暂不阻塞本波次，登记为后续自绘菜单或稳定 WebView 菜单层级方案。当前 `TrackPopupMenu` 在 DComp STA 上进入模态循环，菜单保持打开时会暂停外层 waitable timer 与 command drain；普通选单后可恢复，但长时间悬停可能使 snapshot/open 请求超时，菜单生命周期重做前不得据此勾选完整稳定性 Gate。

### Wave 4E：性能与稳定性 Gate

- 静态 idle 的桌宠进程 GPU 保持接近零测量，持续翻牌的 DWM 增量继续以 `<3%` 为判断线。
- 至少完成一次长 soak，记录句柄、线程、内存、GDI、surface 重建次数和错误计数。
- 不允许遗留 `tauri dev`、Vite、Rust watcher 或 z-pet 进程。

## RA0-RA5 与新动画系统分工

| 阶段 | 另一会话 | 当前会话 |
| --- | --- | --- |
| RA0 | cubic track、编译器、evaluator、测试和离线 harness | Windows `IDCompositionAnimation`、`CreateAnimation`、`SetAnimation`、属性绑定、re-arm、DWM 与功耗验证 |
| RA1 | 第一套 cut asset、pivot、rig、手臂层、`wave_greeting` | DComp visual tree、第一条原生 joint animation、窗口层验证 |
| RA2 | 15-20 层素材、完整 rig、idle breathing、tail/hair/skirt 数据 | DComp rig visual tree、native idle animation、性能验证 |
| RA3 | pose/clip schema、blend、transition、参数范围、离线动作库 | PetRuntime、click、scheduler、chat、AI intent 接入 |
| RA4 | video -> keyframe -> cubic、人工修正和一致性流程 | 导入、运行时验证和回退策略 |
| RA5 | Verlet/spring 数学、soft-body 离线测试 | DComp soft-body 更新、device-loss/low-power/frame fallback、最终性能 Gate |

另一会话在 DComp Gate 之前只做到离线、预览和 fixture；RA8 汇合必须以当前会话书面确认 Gate 通过为前提。

## DComp 稳定性 Gate

以下项目全部通过后，才允许另一会话修改 runtime 主链路或 DComp 接线：

- [ ] 初始激活套组的 idle 素材正确显示，静态无背面泄露、无双角色。
- [ ] `idle -> working -> idle` 的 runtime snapshot、动作投影、DComp surface 内容和翻牌方向一致。
- [ ] 一次 `soft-breath` 或等价呼吸在 DComp 上连续、平滑、无 WebView transform 争用。
- [ ] 一次 `notice-pop` 或等价 once 动作能完成并按 runtime 语义回落。
- [ ] DComp 点击直接进入 runtime，head/body 分区行为与 WebView 一致。
- [ ] scheduler、context menu、AI、chat、套组切换均无 stale 素材或旧 generation 回写。
- [ ] 置顶、拖动、跨屏 DPI、透明像素命中和隐藏/显示回归通过。
- [ ] 设备丢失恢复、长 soak、资源采样和实例清理通过。
- [ ] 当前分支静态检查、单测、`npm run build` 和 Rust 检查通过。

## 机时与实例轮替协议

两会话共享同一台机器、端口 `1420` 和可能共享的应用数据，因此必须互斥：

1. 启动前查询端口 `1420`、`tauri dev`、Vite、Rust watcher、z-pet/Tauri 进程及现有实例窗口；必要时确认应用数据没有被另一会话占用。
2. 只有确认无人使用时，当前会话才能启动实例并占用机时；离线分析、TypeScript 单测和素材预处理不需要占用机时。
3. 运行期间只保留一个 Tauri 开发实例，不同时启动另一个 worktree 的实例，也不在验证实例运行时修改 Rust 以避免 watcher 重启造成假证据。
4. 截图、人工目视、CDP/UI 操作、性能采样或 soak 完成后，立即关闭 Tauri、Vite、Rust watcher 和 z-pet 进程，释放端口与应用数据。
5. 另一会话必须重新查询确认已释放后才能启动；不得以旧消息或旧截图推断机时空闲。
6. 任何异常退出都要再次查询并清理孤儿进程，记录清理结果后才交给另一会话。

## Git 与交付约束

- 每次只提交当前分支，不自动推进 `develop`，不自动合并 `main`。
- 不使用 `gh` 推送；本协议不授权远端推送。
- commit 应按 Wave 或独立修复拆分，提交信息说明验证范围。
- 不回滚另一会话或用户已有改动；共享契约若必须修改，先在各自分支说明影响，待 Gate 后再汇合。
- Route A 源码保留但不合并进 `main`；DComp 只有经过 `develop` 审计后才考虑进入 `main`。
- resize editor 生命周期重做与原生右键菜单视觉统一继续作为未来路线，不得为赶当前 Gate 引入高风险竞态修补。

## 历史验收入口（重新启动时需复核）

最小验收只要求两个动作：

1. 初始静态 idle 持续呼吸。
2. 通过运行时命令或 DComp 点击触发 `idle -> working` 翻牌，再触发 `working -> idle` 翻牌。

验收记录必须写清：使用的模式、占用查询结果、实例启动与关闭时间、runtime projection 内容、DComp snapshot、肉眼观察结果以及是否释放机时。未完成这些证据，不得宣称 Wave 4 已完成。
