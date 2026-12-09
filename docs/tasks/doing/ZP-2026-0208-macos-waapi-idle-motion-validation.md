ID: ZP-2026-0208
Kind: research
Title: 验证 macOS 桌宠在日常使用中采用 WAAPI 呼吸
Created: 2026-12-09
Updated: 2026-12-10
Scope: lightweight-pet-runtime
Related: ZP-2026-0204, ZP-2026-0207

# 验证 macOS 桌宠在日常使用中采用 WAAPI 呼吸

## 当前交接摘要

隔离 release 与宿主采样器已在 M6 完成两种驱动的试跑，均捕获自动动作接管、返回呼吸、隐藏与恢复。正式对照按原计划采集三对。当前可从同一输出目录续跑，复用完整配对和试跑回执。[运行时探针](../../../src/runtime/pet-idle-breathing-experiment.ts) · [采样器](../../../ops/sample-mac-idle-breathing.py) · [原生窗口探针](../../../ops/sample-mac-idle-breathing-window.m)

决定 macOS 主桌宠 WebView 的默认性能档是否应交给浏览器播放基础呼吸动画（WAAPI）。0204 已在 M6 的纯呼吸场景测得，现行逐帧驱动（rAF）与 WAAPI 的四进程 CPU 时间分别为 185.77 和 23.65 ms/s，点击、翻面和重新显示的视觉复核均通过。本轮关注自由活动开启时的收益，以及窗口实际隐藏期间的行为。该决定可与 0207 的 NSH 独立窗口实验分别作出。[0204 实测](../done/ZP-2026-0204-idle-breathing-driver-comparison.md) · [桌宠运行时](../../architecture/runtime/pet-runtime.done.md)

## 开工与取样

1. 在 Apple Silicon Mac 上按 [0204 的构建步骤](../done/ZP-2026-0204-idle-breathing-driver-comparison.md#复现步骤)构建带 `idle-breathing-experiment` 的 release 应用，沿用其专用 identifier。使用 `local/qa/zp0208/` 下单独的 profile、凭据路径和结果目录。同一构建通过 `ZPET_IDLE_BREATHING_MODE=raf` 或 `waapi` 切换驱动，启动时保持 `ZPET_IDLE_BREATHING_SAMPLE_MS` 未设置。
2. 已扩展[采样器](../../../ops/sample-mac-idle-breathing.py)，通过原生窗口清单轮询识别隐藏状态，并在隐藏期间继续按宿主单调时钟采集进程计数。隔离运行时探针记录自动动作接管、返回呼吸、显隐事件、WAAPI 动画实例数及 rAF 回调累计数。`--scenario natural` 会先各启动 rAF / WAAPI 一次，验证自动动作与完整显隐后再进入正式轮次。
3. 两种驱动各采三轮，配对顺序交替。每次启动预热 10 秒，先记录 120 秒可见自然活动，再通过菜单隐藏 35 秒、恢复显示 35 秒，最后做点击与翻面复核。以实际显隐事件划分区间，手工操作时间单独标记。保存每轮命令、构建版本、各区间原始计数及实际时长，逐对比较同一场景；受其他负载或进程重启干扰时注明原因并补采该对。

## 同机对照

- 同一份隔离的 macOS release 构建分别选择 rAF 和 WAAPI。固定小 Z、默认性能档、窗口大小、显示器、刷新率和供电，记录版本和实际条件。复用[既有采样器](../../../ops/sample-mac-idle-breathing.py)的进程归属与计量方法。0204 的限时采样开关会暂停自由活动，采样器也要求窗口持续可见，本轮从宿主侧独立标记采样区间，保留正常动作和显隐调度。
- **桌面自然活动。** 两种驱动交替至少三轮，指针放在窗口外。记录各轮待机时长、自动动作名称、次数和持续时间，覆盖动作接管与回到呼吸。动作分布相差较大时，追加相同动作序列的配对样本。逐轮报告宿主及其 WebKit 进程合计 CPU 时间（ms/s）、中断唤醒（次/s）及波动范围。
- **隐藏与恢复。** 通过正常桌宠菜单隐藏，再从菜单栏恢复。按可见、已隐藏、已恢复三个区间分别计量；在隐藏期间核对基础动画已取消或帧回调已停止。恢复后点击、翻面，观察呼吸是否自然接回，重复显隐后检查有无多个呼吸动画并行。

## 复跑命令

在 [0204 的隔离 Tauri 配置](../done/ZP-2026-0204-idle-breathing-driver-comparison.md#复现步骤)保存到 `local/qa/zp0208/tauri.conf.json` 后，从仓库根目录执行：

```sh
npm run tauri -- build --bundles app --features idle-breathing-experiment \
  --config local/qa/zp0208/tauri.conf.json
python3 ops/sample-mac-idle-breathing.py \
  --app 'src-tauri/target/release/bundle/macos/z-pet Idle Breathing.app' \
  --output-dir local/qa/zp0208/natural \
  --scenario natural --rounds 3
```

默认跟随提示操作桌宠右键菜单和菜单栏状态项，再复核头部、身体点击与翻面。若原生状态项无法由当前自动化访问，可用 `--host-visibility --metrics-only` 从标准输入触发托盘共用的显隐处理，随后单独复核菜单栏入口及动作观感。续跑时保留原参数和输出目录，追加 `--resume`。脚本核对构建哈希、主机与采样配置，归档失败样本并重采该对。采样器使用隔离 profile 和凭据路径，清除限时采样变量 `ZPET_IDLE_BREATHING_SAMPLE_MS`。

正式批次在 M6 上使用 Xcode 27.2、Rust 1.97.0 和 Node 24.22.3。该机的旧 Rust release build dependency strip 会生成 dyld 拒绝加载的产物，使用 `CARGO_PROFILE_RELEASE_BUILD_OVERRIDE_STRIP=none` 构建实验包。[Rust 问题记录](https://github.com/rust-lang/rust/issues/157750)

宿主以原生窗口的实际离屏与恢复状态划分区间，通常每 250 ms 检查一次，进程 rusage 和整机 GPU 指标约每秒存一份。操作间隔独立存入回执。正式顺序为 rAF→WAAPI、WAAPI→rAF、rAF→WAAPI。


## 采用条件与交付

自然活动下 CPU 时间重复下降、差值超出同场景轮次波动，且唤醒和交互均无可重复回归时，建议将 WAAPI 用作 macOS 主桌宠默认性能档的驱动。若差异落入波动，或发现隐藏后持续播放、动作交接跳帧，记录触发条件并保留现行驱动。系统级 GPU 活跃度仅作背景观测。结论限定在实际测过的平台、性能档和负载。

交付逐轮数据、复跑命令及默认驱动建议，回填[运行时文档](../../architecture/runtime/pet-runtime.done.md)。采纳后以普通 release 构建复验默认路径和 rAF 回退。
