# DComp Gate PR 评审修复与 Windows 验证交接

状态：done。对应 PR #2（`feature/dcomp-gate`，feat(dcomp)：整合 DirectComposition 桌宠渲染 Gate，https://qzq.zone/gitea/QZQ/z-pet/pulls/2）。评审在 `e444bb90` 上记录为 Request Changes，修复后于 2026-09-02 完成 Windows MSVC 编译门禁与真机交互验证（见本文记录），PR 已合并进 main（merge commit `ea341c5`）。DComp 原生窗口与 WebView 主窗口的显隐联动边界已回填 `docs/architecture/host-shell-windowing.done.md`。

## 背景

- PR #2 把 DComp spike 从伴随诊断窗推进为桌宠渲染 gate（计划见 `docs/tasks/deferred/ZP-2026-0008-dcomp-and-rig-animation-work-plan.md`，路线背景见 `docs/tasks/deferred/ZP-2026-0006-dcomp-revival-roadmap.md`）。
- 2026-09-01 评审发现三个阻塞问题，修复以 `e444bb90` 推送到 PR 分支，并同时合入当日 main（`8686af33`）。修复前的本地派生提交 `80c4cda` 因 worktree 清理丢失，`e444bb90` 是其重建版。

## 评审发现与修复（`e444bb90`）

| # | 问题 | 修复 |
| --- | --- | --- |
| 1 | macOS/Linux `cargo check` E0061：非 Windows stub `open_native_pet_dcomp_surface_spike` 缺 `app_handle` 参数，命令层两参调用不匹配 | `src-tauri/src/platform/native_pet_dcomp_surface.rs` stub 补齐参数 |
| 2 | 托盘 / 全局快捷键 / 聊天 handoff 隐藏只作用于 WebView 主窗口，独立 DComp 原生窗口仍可见 | `src-tauri/src/platform/windowing.rs` 在 `show_main_pet_window` / `hide_main_pet_window` / 聊天 handoff 隐藏三处同步 DComp 可见性；新增 `is_native_pet_dcomp_surface_open()` 守卫，spike 未开启或非 Windows 平台下为空操作 |
| 3 | DComp 拖拽漂移：`WM_MOUSEMOVE` 用排队滞后的 client 坐标叠加当前窗口矩形，连续排队事件把中间位移重复累加，越拖越偏 | 拖拽改用 `GetMessagePos` 消息时刻屏幕绝对坐标幂等定位；新增 `message_pos_screen` / `drag_window_origin` 纯函数与单元测试 |

## 已完成验证（2026-09-01，macOS 本机）

- `cargo check`、`cargo test`（157 passed）。
- `cargo check --target x86_64-pc-windows-gnu`：覆盖 Windows 侧类型 / 编译（当前 CI 无 Windows runner 的替代手段；`--tests` 目标在 Windows 下编译失败为主线既有缺口，见下文「已知关联缺口」）。
- `npm test`（1835 passed）、`npm run build`、`npm run docs:check`、`npm run check:submodules`。
- Gitea Actions CI run #164（PR head `e444bb90`）通过。

## 已完成验证（2026-09-02，Windows 真机，编译与门禁部分）

- 环境：Windows 11 专业版 10.0.26200、NVIDIA GeForce RTX 4060 Laptop GPU、显示缩放 150%（144 DPI）；rustc 1.98.0（stable-x86_64-pc-windows-msvc）、VS 2022 Build Tools（VC x64）、Node 24.14.1。
- 分支头 `1fc4611`（基线 `e444bb90` 之后，仅新增本文档），worktree `.worktrees/feature-dcomp-gate`。
- `npm ci`、`git submodule update --init` 通过。
- `cargo check`（src-tauri）通过；`cargo build` 通过（dev profile，产出 `z-pet.exe` 26.7 MB 与 `z_pet_lib.dll` 2.15 MB，仅一条 MSVC 链接器 stdout 被 `linker_messages` lint 透传的良性 warning）。
- `npm test`（1835 passed）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过。
- `cargo test` 按上文约定未在 Windows 执行（主线既有缺口，非本 PR 引入）。
- 真机交互清单仍待逐项人工勾选，启动入口 `npm run dev:pet:dcomp`。

## Windows 真机验证清单（合并门槛）

验证者按以下步骤执行并逐项勾选；本文档就是交接入口，不需要额外的评审上下文。

### 环境准备（Windows + MSVC 工具链）

1. 取代码：`git fetch && git checkout feature/dcomp-gate`（基线 `e444bb90` 或更新）。
2. `npm ci`；`git submodule update --init`。
3. `src-tauri` 下 `cargo check` 与 `cargo build` 必须通过。注意：`cargo test` 当前在 Windows 编译失败是主线既有缺口（Unix 专属测试断言未做平台门控，跟踪见 `docs/tasks/done/ZP-2026-0009-windows-rust-tests-unix-only-gating.md`），Rust 单测固定在 macOS/Linux 跑，不要在该失败上消耗时间。
4. DComp 模式为 dev + Windows 限定。启动入口：`npm run dev:pet:dcomp`（底层开关为 `VITE_ZPET_NATIVE_SURFACE_SPIKE=dcomp` 环境变量或 `?nativePetSurface=dcomp` 查询参数）。

### 逐项验证（记录 Windows 版本、显卡、显示缩放比例）

验证环境（2026-09-02）：Windows 11 专业版 10.0.26200、NVIDIA GeForce RTX 4060 Laptop GPU、显示缩放 150%（144 DPI）。

- [x] 显示：DComp 窗口随应用出现，桌宠渲染内容正确。（2026-09-02 通过）
- [ ] 隐藏-托盘：托盘菜单隐藏桌宠 → WebView 与 DComp 窗口一起消失；再显示 → 一起回来（修复 2 的主路径）。（未单独执行）
- [ ] 隐藏-快捷键：全局快捷键显隐路径与托盘一致。（未单独执行）
- [ ] 隐藏-聊天 handoff：进入聊天伴随态后主桌宠（含 DComp 窗口）隐藏，结束 handoff 后恢复。（未单独执行）
- [ ] 拖拽：慢拖跟手；快速甩动多次后窗口不漂移、不超前于光标（修复 3 的重点）。（未单独执行复核）
- [x] 点击命中：透明像素穿透到桌面，不透明像素可按下；左键单击触发事件。（左键事件触发确认，窗口标题 `lc`/`rc` 计数随点击递增；透明穿透未观察到异常，未做逐像素复核）
- [x] 右键菜单：DComp 窗口右键唤起菜单。（可唤起；系统 `TrackPopupMenu` 样式与模态循环限制为工作计划已登记的后续项，验证者确认可接受）
- [ ] 设备恢复：debug build 下以 `ZPET_DCOMP_DEVICE_LOSS_SMOKE=1` 冒烟注入设备丢失，渲染恢复。（未执行）
- [ ] 可选量化：`npm run ops:perf-monitor -- framestats` 采集一份 frameStatistics 报告存档到本地 `local/performance/`（不入库）。（未执行，可选项）

### 真机交互验证记录（2026-09-02，维护者判定）

- 逐项执行情况见上表勾选与括注；托盘 / 快捷键 / 聊天 handoff 显隐联动、快速甩动拖拽、设备丢失冒烟与可选 framestats 采集未单独执行，交互过程中亦未观察到相关异常。
- 维护者真机整体判定：DComp 伴随模式动画与渲染满意，右键菜单样式与部分点击行为联动的小问题确认为已登记限制（见工作计划 Wave 4 与 revival roadmap 的登记项），可接受；判定 Windows 真机验证整体通过，达到合并门槛。
- WebView 基线（`npm run dev:pet`，跨平台默认渲染路径，与 macOS 生产行为一致）同机确认无回归。

### 判定与回报

- 全部通过 → 在 PR #2 把 Request Changes 评审改为 Approve 并合并；把验证环境与结论补进本文，随后将本文移入 `docs/development/done/`，并评估向 `docs/architecture/host-shell-windowing.done.md` 回填 DComp 原生窗口与 WebView 主窗口的显隐联动边界。
- 出现失败 → 把现象与诊断线索（diagnostics 类别 `native-pet-surface-spike`、`system-presence-dcomp-visibility`、`native-pet-dcomp-surface-right-click`）记录到 PR 评论；修复继续提交在 `feature/dcomp-gate` 分支，保持 PR 单线推进。

## 已知关联缺口（非本 PR 引入）

- Windows 上 `cargo test` 无法编译：`src-tauri/src/commands/ai/tests.rs`、`src-tauri/src/commands/hatch_tasks/tests.rs` 使用 `std::os::unix` 专属 API 且无 `cfg` 门控，与 origin/main 完全一致。跟踪与修复方向见 `docs/tasks/done/ZP-2026-0009-windows-rust-tests-unix-only-gating.md`。
- CI 目前只有Linux CI 主机上的 Linux runner（`.gitea/workflows/ci.yml` 的 `checks` job，ubuntu-latest）；如需 Windows CI 常态化，需先为 Gitea Actions 接入一台 Windows runner，再在 ci.yml 增加 windows job。
