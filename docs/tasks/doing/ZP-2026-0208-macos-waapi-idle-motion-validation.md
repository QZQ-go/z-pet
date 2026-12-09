ID: ZP-2026-0208
Kind: research
Title: 验证 macOS 桌宠在日常使用中采用 WAAPI 呼吸
Created: 2026-12-09
Updated: 2026-12-09
Scope: lightweight-pet-runtime
Related: ZP-2026-0204, ZP-2026-0207

# 验证 macOS 桌宠在日常使用中采用 WAAPI 呼吸

## 当前交接摘要

已完成隔离 macOS release 探针与宿主采样器实现。采样器保留 0204 限时对照，另有 natural 场景用宿主单调时钟测量可见自然活动、原生窗口隐藏和恢复区间；运行时事件覆盖自动动作接管 / 返回、WAAPI/rAF 启停及隐藏期间计数。下一步先运行两种驱动各一次 pilot，确认捕获自动动作和完整显隐，再做三轮交替正式采样与视觉复核。当前代码入口是 [运行时探针](../../../src/runtime/pet-idle-breathing-experiment.ts)、[采样器](../../../ops/sample-mac-idle-breathing.py) 与[原生窗口探针](../../../ops/sample-mac-idle-breathing-window.m)。

决定 macOS 主桌宠 WebView 的默认性能档是否应交给浏览器播放基础呼吸动画（WAAPI）。0204 已在 M6 的纯呼吸场景测得，现行逐帧驱动（rAF）与 WAAPI 的四进程 CPU 时间分别为 185.77 和 23.65 ms/s，点击、翻面和重新显示的视觉复核均通过。本轮关注自由活动开启时的收益，以及窗口实际隐藏期间的行为。该决定可与 0207 的 NSH 独立窗口实验分别作出。[0204 实测](../done/ZP-2026-0204-idle-breathing-driver-comparison.md) · [桌宠运行时](../../architecture/runtime/pet-runtime.done.md)

## 开工与取样

1. 在 Apple Silicon Mac 上按 [0204 的构建步骤](../done/ZP-2026-0204-idle-breathing-driver-comparison.md#复现步骤)构建带 `idle-breathing-experiment` 的 release 应用，沿用其专用 identifier。使用 `local/qa/zp0208/` 下单独的 profile、凭据路径和结果目录。同一构建通过 `ZPET_IDLE_BREATHING_MODE=raf` 或 `waapi` 切换驱动，启动时保持 `ZPET_IDLE_BREATHING_SAMPLE_MS` 未设置。
2. 已扩展[采样器](../../../ops/sample-mac-idle-breathing.py)，通过原生窗口清单轮询识别隐藏状态，并在隐藏期间继续按宿主单调时钟采集进程计数。隔离运行时探针记录自动动作接管、返回呼吸、显隐事件、WAAPI 动画实例数及 rAF 回调累计数。先以 `--scenario natural --rounds 1` 运行 pilot，脚本会各启动 rAF / WAAPI 一次并要求成功记录自动动作与完整显隐后才进入正式轮次。
3. 两种驱动各采三轮，配对顺序交替。每次启动预热 10 秒，先记录 120 秒可见自然活动，再通过菜单隐藏 35 秒、恢复显示 35 秒，最后做点击与翻面复核。以实际显隐事件划分区间，手工操作时间单独标记。保存每轮命令、构建版本、各区间原始计数及实际时长，逐对比较同一场景；受其他负载或进程重启干扰时注明原因并补采该对。

## 同机对照

- 同一份隔离的 macOS release 构建分别选择 rAF 和 WAAPI。固定小 Z、默认性能档、窗口大小、显示器、刷新率和供电，记录版本和实际条件。复用[既有采样器](../../../ops/sample-mac-idle-breathing.py)的进程归属与计量方法。0204 的限时采样开关会暂停自由活动，采样器也要求窗口持续可见，本轮从宿主侧独立标记采样区间，保留正常动作和显隐调度。
- **桌面自然活动。** 两种驱动交替至少三轮，指针放在窗口外。记录各轮待机时长、自动动作名称、次数和持续时间，覆盖动作接管与回到呼吸。动作分布相差较大时，追加相同动作序列的配对样本。逐轮报告宿主及其 WebKit 进程合计 CPU 时间（ms/s）、中断唤醒（次/s）及波动范围。
- **隐藏与恢复。** 通过正常桌宠菜单隐藏，再从菜单栏恢复。按可见、已隐藏、已恢复三个区间分别计量；在隐藏期间核对基础动画已取消或帧回调已停止。恢复后点击、翻面，观察呼吸是否自然接回，重复显隐后检查有无多个呼吸动画并行。

正式采样使用 `--scenario natural --rounds 3`。每组按预热 10 秒、可见自然活动 120 秒、操作隐藏后隐藏 35 秒、菜单恢复后可见 35 秒执行，最后按终端提示进行头部 / 身体点击与翻面复核。宿主窗口探针每 250 ms 轮询一次可见状态，显隐边界误差据此记录；各阶段保留约 1 Hz 的 rusage / GPU 样本及原始计数。每轮按 RAF→WAAPI、WAAPI→RAF 交替。该入口不会设置 `ZPET_IDLE_BREATHING_SAMPLE_MS`。

## 采用条件与交付

自然活动下 CPU 时间重复下降、差值超出同场景轮次波动，且唤醒和交互均无可重复回归时，建议将 WAAPI 用作 macOS 主桌宠默认性能档的驱动。若差异落入波动，或发现隐藏后持续播放、动作交接跳帧，记录触发条件并保留现行驱动。系统级 GPU 活跃度仅作背景观测。结论限定在实际测过的平台、性能档和负载。

交付逐轮数据、复跑命令及默认驱动建议，回填[运行时文档](../../architecture/runtime/pet-runtime.done.md)。采纳后以普通 release 构建复验默认路径和 rAF 回退。
