ID: ZP-2026-0215
Kind: research
Priority: P1
Title: 补齐 NSH 宿主扩展前的成本与可靠性证据
Created: 2026-12-19
Updated: 2026-12-19
Parent: ZP-2026-0214
Depends-On: ZP-2026-0214.2
Related: ZP-2026-0212, ZP-2026-0213

# 补齐 NSH 宿主扩展前的成本与可靠性证据

## 当前交接摘要

2026-12-19，维护者确认六项补测范围并通过验收，决定跳过人工点击复核。只开桌宠时，NSH 宿主的 CPU 约为 WebView 小窗的一半（18.93 对 36.95 ms/s），足迹少约 53 MB，隐藏后接近零；代价是 interrupt wakeups 约为小窗的 1.5 倍、package-idle 约 1.9 倍，其中命中轮询只占约 5–7 ms/s。从进程启动到首个工具窗请求没有创建任何 WebView，五类原生故障都有确定结局。故障后下层应用能否收到真实点击、拖动中停更的手感均未验证，Windows 只有源码评估。

完整读数、归因和逐项建议见[补测报告](../../material/reports/nsh-pet-host-readiness-and-cost-2026-12-19.md)，脱敏摘要随报告保存在[证据文件](../../material/evidence/nsh-pet-host-readiness-2026-12-19.json)。本任务只补工程证据：实验继续默认关闭，日常版仍是 WebView 小窗，[P2 真实套组与行为](../deferred/ZP-2026-0214.3-nsh-suite-and-runtime.md) 继续暂缓，聊天主线优先。

## 原定验收

1. 修复并测试 `dev:pet:agent:nsh` 的 scope 资源目录缺口，普通入口、release 资源解析与既有资产访问保持可用。
2. 真实观测 WebView 生命周期，记录进程启动到首个工具窗请求之间的创建、销毁和存活数，不以硬编码字段或单一时点的进程快照代替。
3. 为视图初始化失败、可见期间命中更新停止和窗口销毁后的迟到回调建立可重放的故障注入，验证输入捕获有确定恢复结果并记录时延。
4. 以配对 release 采样分离可见 idle、静止、隐藏、恢复和打开工具窗后的成本，并用关闭命中更新的诊断臂归因轮询。
5. 记录 Windows x64 接入 P0 / P1 surface 的原生视图、合成、命中、DPI 与恢复工作，区分已验证事实和源码评估。
6. 短报告逐项给出采样环境、原始结果位置、当前收益、剩余风险、平台工作量和继续 / 缩小 / 暂缓的建议。

边界沿用 [0214.2](../done/ZP-2026-0214.2-nsh-tauri-host-integration.md) 的隔离身份与 profile；开发资源解析只做最小修复；不接入真实套组、自由活动、聊天动作、桌面气泡或新菜单。

## 实现与验证记录

### 实现范围

- [输入闸门](../../../src-tauri/src/platform/nsh_pet_input_gate.rs)是纯 Rust 状态机：只有角色可见且最近一次命中刷新足够新时才捕获输入，隐藏、退出和命中停更都会释放。[原生视图](../../../src-tauri/src/platform/nsh_pet_surface.rs)按闸门结论切换面板穿透；事件驱动的看门狗只在捕获期间每 50 ms 检查一次，停更超过 250 ms 就释放并重启计时器，1 s 内得不到确认则以退出码 86 停机，窗口随进程消失。释放、恢复和停机都输出到宿主事件流。
- [WebView 账本](../../../src-tauri/src/platform/trial_host.rs)在宿主 setup 第一行登记，以 Tauri 每次挂载 WebView 后发出的事件和窗口销毁事件累计创建、销毁与存活数，并和 Tauri 登记数、AppKit 视图树里的 `WKWebView` 数交叉核对。试验构建另接受 stdin 控制显隐和工具窗，只在隔离 identifier 下启用。
- 故障注入入口是 `ZPET_NSH_FAULT`（`view-init`、`assets-missing`、`hit-stall`、`hit-stall-blocked`、`late-callback`），可配故障延迟和主线程阻塞时长。
- 开发回退路径把三张贴图复制到进程级临时目录的 `@nsh-pet-spike/` 下；release 包继续读 `Contents/Resources/nsh/assets`。打包符号链接的平铺布局不再被引擎直接读取，素材格式和制作工具未改。
- [采样器](../../../ops/sample-mac-idle-breathing.py)新增 `--scenario lifecycle`，按可见 idle、隐藏、恢复、控制台开关、聊天开关分阶段，支持 `--lifecycle-arms`、`--resume` 和带 `-nohit` 后缀的诊断臂。[回放脚本](../../../ops/check-nsh-pet-host.py)启动 release 宿主复现七种情形并校验事件流、窗口列表与进程表。两条 macOS 构建命令新增 `--app-only`。

### 进程启动到首个工具窗请求

账本用例在 Apple M6 的隔离 release 包（SHA-256 `92cb330c…36f30`）上通过：角色就绪于启动后 146 ms，首个工具窗请求于 10 326 ms，两个时点的创建、销毁、存活、Tauri 登记数和视图树计数均为零；同一时段归属到宿主的进程只有宿主本身和系统的 `SetStoreUpdateService`。随后控制台创建两次、销毁两次，快捷输入创建并销毁，聊天只隐藏不销毁，最终 4 / 3 / 1，三处计数一致，退出后没有残留 WebKit 进程。

### 原生故障的恢复结果

| 注入 | 确定的结果 | 时延 |
| --- | --- | --- |
| 视图初始化失败 | 构造后拆解，从未捕获，进程以失败状态退出 | 0.28 s 内 |
| 贴图加载失败 | 记录 `view-unready` 并隐藏空覆盖层，宿主仍可退出 | 就绪后 5 058 ms |
| 命中停更，主线程存活 | 看门狗释放捕获并重启计时器 | 注入后 345 ms 释放 |
| 命中停更，主线程阻塞 600 ms | 主线程恢复后立即应用排队的释放 | 715 ms 释放 |
| 命中停更，主线程阻塞 3 s | 释放得不到确认，以退出码 86 结束进程 | 注入后 1 438 ms 停机 |
| 窗口销毁后的迟到回调 | 计时器与 show 请求全部忽略，surface 不复活 | 10 次迟到回调全部忽略 |

时延是宿主报告的释放完成时刻。**真实点击路由没有自动化**：回放所在的 Agent 会话没有辅助功能权限，无法合成点击。宿主在故障后第一次观察到下层收到鼠标移动时输出 `lower-layer-input`，供有权限的人工复核。

### 分场景成本

同机同日三轮，每阶段 25 秒，完整表格、逐轮配对和读法见[报告](../../material/reports/nsh-pet-host-readiness-and-cost-2026-12-19.md)。仅桌宠可见时的三轮中位数：

| 臂 | CPU ms/s | interrupt/s | package-idle/s | 足迹 MB |
| --- | ---: | ---: | ---: | ---: |
| C · NSH 呼吸（正式配置） | 18.93 | 70.58 | 34.43 | 97.30 |
| C · NSH 静止 | 5.39 | 8.70 | 4.59 | 97.22 |
| C · NSH 呼吸，关闭命中轮询（诊断） | 12.64 | 60.17 | 33.24 | 97.20 |
| C · NSH 静止，关闭命中轮询（诊断） | 0.12 | 0.24 | 0.04 | 97.08 |
| B · WebView rAF 覆盖层呼吸 | 228.38 | 176.02 | 57.59 | 419.38 |
| A · WebView WAAPI 小窗呼吸 | 36.95 | 45.79 | 18.28 | 150.74 |

- C 对 B：七个阶段的四项指标逐轮都更低，满足总计划“继续到 P2”的判据。C 对 A：七个阶段的 CPU 和足迹逐轮更低，角色可见且未打开聊天时两类唤醒更高，隐藏和聊天打开时更低。
- 隐藏后 C 为 0.04 ms/s，A、B 各约 20 ms/s，但 C 仍常驻约 97 MB。控制台打开时 C 约 20 ms/s、A 约 32 ms/s；聊天可见时三组中位数 179–191 ms/s；聊天收起后 C 约 54 ms/s、A 约 64 ms/s。
- 命中轮询约 5–7 ms/s CPU 和每秒 6–10 次中断，与姿态无关；可见呼吸的其余约 12.6 ms/s 和每秒约 60 次中断来自 60 Hz 动画本身。
- 0214.2 记录的 NSH 宿主 42.55 ms/s 今天没有复现：保留的 12 月 18 日构建按旧协议为 19.6–25.0 ms/s，修复前构建为 20.0–21.1 ms/s。跨日绝对值不可比，后续判据应使用同场配对。

### Windows x64 工作量

只做了源码评估，没有任何 Windows 运行结果。NSH `nsh-platform-windows 0.9.0` 的透明窗口、退出消息和 `box-none` 命中三处关键行为已在 crate 源码核实。估算纯 Rust 部件复用 0.5–1 人日，P0 独立原型 3–5 人日，P1 宿主接入 4–6 人日，另需 2–4 人日实机缓冲；最大未知项是 `WS_EX_TRANSPARENT` 对无 `WS_EX_LAYERED` 的 `NOREDIRECTIONBITMAP` 窗口是否生效。明细见报告的 Windows 一节。

## 发现并修复的问题

1. **关闭最后一个工具窗会结束整个应用（0214.2 遗留）。** NSH 模式没有常驻 `main` 窗口，Tauri 在最后一个窗口销毁后默认请求退出，关闭控制台即退出进程。现已在[宿主](../../../src-tauri/src/lib.rs)拦下紧跟“最后一个窗口销毁”的那一次退出请求；托盘退出与 Cmd+Q 不变。
2. **开发入口资源缺口（本任务原定第一项）。** 引擎按 `@nsh-pet-spike/` scope 解析贴图，而开发回退目录是平铺的，0214.2 维护者验收时首启角色不可见。现改为启动时把贴图暂存到 scope 布局，修复后实测 `npm run dev:pet:agent:nsh` 通过。
3. **实现过程中引入又被回放拦下的回归。** 重写资源解析时一度丢掉 release 包的 `nsh/assets` 前缀，贴图加载失败。故障回放立即暴露了它；现已恢复，并补了用真实资源目录的单元测试。
4. **诊断臂接线错误。** 首轮 `nsh-static-nohit` 实际仍在呼吸：原型库要求模式名与 `nsh-static` 完全相等，带后缀就不冻结。由“关闭轮询的静止臂反而更贵”这一反常读数发现。已让原型库忽略 `-nohit` 后缀，宿主在就绪事件里报告 `frozen`，采样器启动每个臂时核对宿主报告的冻结与轮询状态；重建 release 包并重测 NSH 的全部四个臂。
5. **采样器把外来进程算进宿主。** 归属规则原为“同一责任进程的全部进程”，从 Agent 会话启动采样器时，同一 Agent 应用拉起的辅助进程也会落入其中，两个用例的三个阶段因此读数偏大。现只归属宿主自身、宿主派生的进程和系统替它启动的服务，其余进程记入用例的 `foreignProcessesIgnored`；受影响用例已重测。

## 验收范围与缺测

| 验收点 | 现有证据及边界 |
| --- | --- |
| 开发资源缺口 | 隔离入口在最终代码上实测：`assets:"staged"`，没有贴图加载失败，Ctrl+C 后端口释放。普通入口和 release 解析有单元测试，未重跑普通 `npm run dev:pet`。 |
| WebView 全程计数 | 事件源累计加两处交叉核对，排除“先建后销毁”。计数依赖 Tauri 事件，覆盖面是该宿主创建的全部窗口。 |
| 故障与恢复 | 七种情形各有确定结果。回放只确认宿主释放输入或退出。真实点击路由和拖动手感未做人工复核，维护者接受此边界。 |
| 分场景成本 | 三轮配对、每阶段 25 秒，单机单屏单日。未测冷启到首帧、峰值、WindowServer 汇总和交互尾延迟，GPU 只有整数百分比的参考值，也不能把 CPU 代理换算成整机耗电。NSH 宿主显隐约 0.5 s（WebView 约 0.05 s），原因未定位。 |
| Windows | 仅源码评估，没有任何实机结果。 |

## 自动化门禁

2026-12-19，最终代码上：

- `npm test` 通过，452 个测试文件，6527 passed、2 skipped。
- `npm run build` 通过。
- `npm run docs:check` 通过。
- `RUSTUP_TOOLCHAIN=1.97.0 cargo test --manifest-path src-tauri/Cargo.toml --locked --features nsh-pet-host --lib -- --test-threads=4` 通过，907 passed、20 ignored；不带 feature 的 `cargo check` 与 `tools/nsh-pet-spike` 的 `cargo check` 通过。
- `python3 -m unittest ops.test_sample_mac_idle_breathing ops.test_check_nsh_pet_host` 通过，45 项。
- 故障回放 7 个用例在最终 release 包上通过；`npm run dev:pet:agent:nsh` 隔离入口实测通过。

## 复现

```sh
npm run tauri:build:macos:nsh -- --app-only
npm run tauri:build:macos:nsh-comparison -- --app-only
bundles="src-tauri/target/release/bundle/macos"
python3 ops/check-nsh-pet-host.py --nsh-host-app "$bundles/z-pet NSH Trial.app" --output-dir local/qa/zp0215/host-faults
python3 ops/sample-mac-idle-breathing.py --scenario lifecycle --viewport 1920 967 --rounds 3 --seconds 25 \
  --nsh-host-app "$bundles/z-pet NSH Trial.app" --zp0213-app "$bundles/Z-Pet WebView Overlay Trial.app" \
  --app "$bundles/Z-Pet WebView Small Trial.app" --output-dir local/qa/zp0215/lifecycle
python3 -m unittest ops.test_sample_mac_idle_breathing ops.test_check_nsh_pet_host
RUSTUP_TOOLCHAIN=1.97.0 cargo test --manifest-path src-tauri/Cargo.toml --locked --features nsh-pet-host --lib -- platform::nsh_pet_surface::tests platform::nsh_pet_input_gate::tests platform::trial_host::tests --test-threads=4
```

采样时把指针移到角色和窗口之外，不要在同一会话启动其他长驻进程；中断后可用相同命令加 `--resume` 续跑。`local/qa/zp0215/` 是本机临时产物，不入 Git。
