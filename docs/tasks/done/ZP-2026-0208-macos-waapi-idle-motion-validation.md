ID: ZP-2026-0208
Kind: research
Title: 验证 macOS 桌宠在日常使用中采用 WAAPI 呼吸
Created: 2026-12-09
Updated: 2026-12-10
Scope: lightweight-pet-runtime
Related: ZP-2026-0204, ZP-2026-0207

# 验证 macOS 桌宠在日常使用中采用 WAAPI 呼吸

## 当前交接摘要

M6 上的两次试跑与三对正式性能样本已完成。可见自然活动的四进程 CPU 均值由 195.41 降至 35.21 ms/s，隐藏期间两种驱动均停止。正式批次经隔离入口调用托盘共用的原生显隐处理，两种驱动已复核摸头和身体反馈落面，原生右键隐藏已复核。2026-12-10 维护者实机复核通过菜单栏状态项恢复与连续翻面观感，任务验收完成。结论支持将 WAAPI 用作 macOS 主桌宠默认性能档驱动；默认切换、rAF 回退与普通 release 复验由后续采用任务承接。[运行时探针](../../../src/runtime/pet-idle-breathing-experiment.ts) · [采样器](../../../ops/sample-mac-idle-breathing.py) · [原生窗口探针](../../../ops/sample-mac-idle-breathing-window.m)

决定 macOS 主桌宠 WebView 的默认性能档是否应交给浏览器播放基础呼吸动画（WAAPI）。0204 已在 M6 的纯呼吸场景测得，现行逐帧驱动（rAF）与 WAAPI 的四进程 CPU 时间分别为 185.77 和 23.65 ms/s，点击、翻面和重新显示的视觉复核均通过。本轮关注自由活动开启时的收益，以及窗口实际隐藏期间的行为。该决定可与 0207 的 NSH 独立窗口实验分别作出。[0204 实测](../done/ZP-2026-0204-idle-breathing-driver-comparison.md) · [桌宠运行时](../../architecture/runtime/pet-runtime.done.md)

## 开工与取样

1. 在 Apple Silicon Mac 上按 [0204 的构建步骤](../done/ZP-2026-0204-idle-breathing-driver-comparison.md#复现步骤)构建带 `idle-breathing-experiment` 的 release 应用，沿用其专用 identifier。使用 `local/qa/zp0208/` 下单独的 profile、凭据路径和结果目录。同一构建通过 `ZPET_IDLE_BREATHING_MODE=raf` 或 `waapi` 切换驱动，启动时保持 `ZPET_IDLE_BREATHING_SAMPLE_MS` 未设置。
2. 已扩展[采样器](../../../ops/sample-mac-idle-breathing.py)，通过原生窗口清单轮询识别隐藏状态，并在隐藏期间继续按宿主单调时钟采集进程计数。隔离运行时探针记录自动动作接管、返回呼吸、显隐事件、WAAPI 动画实例数及 rAF 回调累计数。`--scenario natural` 会先各启动 rAF / WAAPI 一次，验证自动动作与完整显隐后再进入正式轮次。
3. 两种驱动各采三轮，配对顺序交替。每次启动预热 10 秒，先记录 120 秒可见自然活动，再通过菜单隐藏 35 秒、恢复显示 35 秒，最后做点击与翻面复核。以实际显隐事件划分区间，手工操作时间单独标记。保存每轮命令、构建版本、各区间原始计数及实际时长，逐对比较同一场景；受其他负载或进程重启干扰时注明原因并补采该对。

## 同机对照

- 同一份隔离的 macOS release 构建分别选择 rAF 和 WAAPI。固定小 Z、默认性能档、窗口大小、显示器、刷新率和供电，记录版本和实际条件。复用[既有采样器](../../../ops/sample-mac-idle-breathing.py)的进程归属与计量方法。采样前用 `caffeinate -u` 唤醒屏幕并用 `-d` 保持：屏幕关闭时进程不再出帧，CPU 时间只剩两到三成。窗口探针会检测屏幕休眠并让该轮重测；[ZP-2026-0207 实测](../done/ZP-2026-0207-nsh-native-pet-window-spike.md#m6-同机采样)使用的限时 legacy 协议还记录整机负载与 WindowServer CPU，并在用户输入到达时重测该轮。0204 的限时采样开关会暂停自由活动，采样器也要求窗口持续可见，本轮从宿主侧独立标记采样区间，保留正常动作和显隐调度。
- **桌面自然活动。** 两种驱动交替至少三轮，指针放在窗口外。记录各轮待机时长、自动动作名称、次数和持续时间，覆盖动作接管与回到呼吸。动作分布相差较大时，追加相同动作序列的配对样本。逐轮报告宿主及其 WebKit 进程合计 CPU 时间（ms/s）、中断唤醒（次/s）及波动范围。
- **隐藏与恢复。** 通过正常桌宠菜单隐藏，再从菜单栏恢复。按可见、已隐藏、已恢复三个区间分别计量；在隐藏期间核对基础动画已取消或帧回调已停止。恢复后点击、翻面，观察呼吸是否自然接回，重复显隐后检查有无多个呼吸动画并行。

## 复跑命令

在 [0204 的隔离 Tauri 配置](../done/ZP-2026-0204-idle-breathing-driver-comparison.md#复现步骤)保存到 `local/qa/zp0208/tauri.conf.json` 后，从仓库根目录执行：

```sh
npm run tauri -- build --bundles app --features idle-breathing-experiment \
  --config "$PWD/local/qa/zp0208/tauri.conf.json"
python3 ops/sample-mac-idle-breathing.py \
  --app 'src-tauri/target/release/bundle/macos/z-pet Idle Breathing.app' \
  --output-dir local/qa/zp0208/natural \
  --scenario natural --rounds 3
```

默认跟随提示操作桌宠右键菜单和菜单栏状态项，再复核头部、身体点击与翻面。若原生状态项无法由当前自动化访问，可用 `--host-visibility --metrics-only` 从标准输入触发托盘共用的显隐处理，随后单独复核菜单栏入口及动作观感。续跑时保留原参数和输出目录，追加 `--resume`。脚本核对构建哈希、主机与采样配置，归档失败样本并重采该对。采样器使用隔离 profile 和凭据路径，清除限时采样变量 `ZPET_IDLE_BREATHING_SAMPLE_MS`。

正式批次在 M6 上使用 Xcode 27.2、Rust 1.97.0 和 Node 24.22.3。该机的旧 Rust release build dependency strip 会生成 dyld 拒绝加载的产物，使用 `CARGO_PROFILE_RELEASE_BUILD_OVERRIDE_STRIP=none` 构建实验包。[Rust 问题记录](https://github.com/rust-lang/rust/issues/157750)

宿主以原生窗口的实际离屏与恢复状态划分区间，通常每 250 ms 检查一次，进程 rusage 和整机 GPU 指标约每秒存一份。操作间隔独立存入回执。正式顺序为 rAF→WAAPI、WAAPI→rAF、rAF→WAAPI。


## M6 正式结果（2026-12-10）

Apple M6，macOS 27.2.1（26B131），接电，显示器 3840 × 2160 物理像素、1920 × 1080 逻辑像素、60 Hz。内置小 Z，默认性能档，392 × 512 逻辑像素，DPR 2，窗口原点固定在 (1557, 30)。同一隔离 release 0.3.0，二进制 SHA-256 为 `b7faf60acbb84debea2a4b47c52cd4c4e8d58bf12f280d23b98c781720403d76`。宿主和其 WebKit WebContent、GPU、Networking 共四个进程均有计数。各区间的 CPU 和唤醒率已用原始累计值和单调时钟时长重算，进程启动时间在所有快照中一致。正式命令追加 `--host-visibility --metrics-only`，重采时追加 `--resume`。

下表每个计量格依次为实际秒数 / CPU ms/s / 中断唤醒次/s / package idle 唤醒次/s。自动动作列仅统计可见自然活动区间，六次样本均为「强力回弹」；呼吸活跃时长由运行时启停事件积分。WAAPI 在自动动作相关的翻面期间也停播基础呼吸。

| 轮次 | 驱动 | 可见自然活动 | 隐藏 | 恢复 | 可见呼吸活跃 | 自动动作次数 / 应用时长 |
| --- | --- | --- | --- | --- | ---: | ---: |
| 1 | rAF | 120.004 / 189.43 / 164.38 / 54.30 | 35.041 / 15.66 / 32.39 / 7.56 | 35.000 / 166.08 / 164.83 / 61.08 | 111.09 s | 8 / 8.92 s |
| 1 | WAAPI | 120.009 / 35.30 / 46.20 / 11.37 | 35.002 / 16.55 / 28.86 / 7.57 | 35.025 / 29.37 / 49.14 / 14.36 | 105.85 s | 8 / 8.67 s |
| 2 | WAAPI | 120.009 / 35.17 / 46.53 / 12.57 | 35.039 / 14.99 / 26.57 / 6.28 | 35.010 / 27.34 / 49.76 / 13.71 | 105.23 s | 8 / 9.29 s |
| 2 | rAF | 120.035 / 198.71 / 161.61 / 50.70 | 35.001 / 16.41 / 28.03 / 7.34 | 35.047 / 173.36 / 159.42 / 59.29 | 110.28 s | 9 / 9.76 s |
| 3 | rAF | 120.039 / 198.08 / 160.61 / 46.42 | 35.005 / 18.02 / 26.82 / 5.34 | 35.010 / 173.78 / 157.44 / 53.84 | 110.42 s | 8 / 9.62 s |
| 3 | WAAPI | 120.008 / 35.18 / 47.09 / 12.67 | 35.008 / 18.52 / 27.74 / 6.03 | 35.010 / 28.20 / 49.81 / 15.88 | 104.91 s | 8 / 9.60 s |

可见 CPU 均值下降 82.0%，rAF 范围 189.43–198.71 ms/s，WAAPI 范围 35.17–35.30 ms/s。中断唤醒均值由 162.20 降至 46.61 次/s，范围分别为 160.61–164.38 和 46.20–47.09。第二对相差一次同类动作，占区间的应用时长仅差 0.47 秒。第一、三对动作次数和种类一致，CPU 差仍超过 154 ms/s。整机 GPU device 使用率均值在各可见臂约 42.94%–46.20%，该读数涵盖其他进程与系统合成。

隐藏期 CPU 均值为 16.70 和 16.69 ms/s，各轮顺序互有高低。rAF 回调计数在三轮分别停在 7,229、7,220 和 7,257。WAAPI 探针在隐藏时记录 0 个活动动画，恢复呼吸时记录 1 个，全部正式事件的最大值为 1。隐藏期间自动动作仍有调度事件，基础呼吸活动时长为 0。第三对原生恢复时两种驱动均先让当前动作完成，再接回呼吸。WAAPI 在运行时可见事件后 151 ms 重启，rAF 为 199 ms，两次启动均早于原生轮询确认后的 35 秒计量起点。恢复后 CPU 均值从 171.07 降至 28.30 ms/s。各次显隐的操作间隔约为 0.07–0.44 秒，单独记录。

第一次正式第 2 对因恢复时自动动作占有动作层触发旧采样器的过早断言。该对在修正断言和恢复区间起点后重采。第 3 对的首份 WAAPI 样本在启动时产生 16 逻辑像素的窗口位置偏差，恢复隔离实例坐标后重采整对。接受的样本、试跑、未完成回执及分段原始计数留在本机忽略目录 `local/qa/zp0208/host-control-formal/`，直至任务验收后清理。正式数据不依赖早期通过桌宠右键隐藏、应用单实例唤回的试跑。

同一 release 的 rAF 与 WAAPI 均截到了摸头、身体反馈落面及接回待机后的画面。WAAPI 手动摸头与身体点击各两次，进入反馈与回到待机的翻面标记持续 679–681 ms。每次在进入翻面时取消呼吸，在回到待机的翻面结束后 3–5 ms 内启动一个 WAAPI 实例。截图覆盖离散时刻，日志确认翻面与动画交接的事件顺序。0204 已在同一台 M6、同一角色和窗口尺寸下由维护者观察菜单栏恢复与连续翻面。本分支同一实测 release 补验了真实桌宠右键「隐藏桌宠」，原生窗口离屏，WAAPI 活动实例从 1 降至 0。宿主采样的显隐通过托盘共用的原生处理触发，状态项点击入口由 2026-12-10 复核轮单独验证（见下）。WAAPI 交互事件留在本机 `local/qa/zp0208/visual-waapi/events.log`，验收后已随证据目录按约定清理。


## 独立复核菜单栏与翻面

已启动的隔离实例可直接操作。若需重启，从仓库根目录执行以下命令（采样证据与实验 app 已收敛到主仓库的 `local/qa/zp0208/`），每次复核使用独立目录并保留本轮日志。

```sh
qa_review="$PWD/local/qa/zp0208/visual-$(date +%Y%m%d-%H%M%S)"
qa_binary="$PWD/local/qa/zp0208/z-pet Idle Breathing.app/Contents/MacOS/z-pet"
mkdir -p "$qa_review"
env -u ZPET_IDLE_BREATHING_SAMPLE_MS -u ZPET_IDLE_BREATHING_HOST_CONTROL \
  -u Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE \
  ZPET_PROFILE_HOME="$qa_review/profile" \
  ZPET_CREDENTIALS_FILE="$qa_review/credentials.json" \
  ZPET_CHAT_DIAGNOSTICS=off ZPET_IDLE_BREATHING_MODE=waapi \
  "$qa_binary" > "$qa_review/events.log" 2> "$qa_review/stderr.log"
```

1. 从小 Z 右键菜单选择「隐藏桌宠」，再从 macOS 菜单栏的 z-pet 状态项选择「显示桌宠」。确认同一窗口重新出现并恢复呼吸。
2. 分别点击头和身体，每次等角色回到待机，连续观察翻面和呼吸接回有无明显跳位、停顿或突变。
3. 记录菜单栏点击结果和观感。日志里的 `visibility`、`driver-start` 和 `targetAnimationCount` 用于核对实际显隐和动画实例数。翻面标记的时长来自渲染器计时器，观感以连续观察为准。

2026-12-10，前一隔离进程退出后，用同一 SHA-256 的 release 重启。再次通过右键菜单隐藏后，原生窗口离屏，日志记录 WAAPI 活动实例为 0。本机复核日志为 `local/qa/zp0208/visual-waapi/review-relaunch.log`。

2026-12-10 复核轮（验收轮）：维护者用同一 SHA-256 的 release 在新隔离 profile 下启动（`ZPET_IDLE_BREATHING_MODE=waapi`，独立复核目录），从右键菜单「隐藏桌宠」后经 macOS 菜单栏 z-pet 状态项「显示桌宠」，确认同一窗口恢复并接回呼吸；随后连续观察摸头、身体反馈翻面与呼吸接回，均无明显跳位、停顿或突变。日志按序记录 shell 隐藏（`targetAnimationCount` 归零）与状态项恢复（document 层确认可见并恢复单个动画实例），全程 `starts` / `stops` 计数平衡（82/82），无任何 `targetAnimationCount` 大于 1 的事件。复核目录随本机证据目录在验收后按约定清理。

## 采用条件与交付

自然活动下 CPU 时间重复下降、差值超出同场景轮次波动，且唤醒和交互均无可重复回归时，建议将 WAAPI 用作 macOS 主桌宠默认性能档的驱动。若差异落入波动，或发现隐藏后持续播放、动作交接跳帧，记录触发条件并保留现行驱动。系统级 GPU 活跃度仅作背景观测。结论限定在实际测过的平台、性能档和负载。

三对性能结果与全部观感复核支持将 WAAPI 用作 macOS 主桌宠默认性能档的驱动。结论适用于 M6 的 60 Hz 默认档；默认切换、WAAPI 不可用时的 rAF 回退，以及普通 release 复验由后续采用任务承接。[运行时文档](../../architecture/runtime/pet-runtime.done.md)

## 收尾记录（2026-12-10）

维护者完成菜单栏状态项恢复与连续翻面的实机观感复核，任务验收通过。长期结论已回填 [pet-runtime](../../architecture/runtime/pet-runtime.done.md)，0207 对照任务的交叉链接同步指向本任务 done 路径。本机证据目录 `local/qa/zp0208/`（采样回执、试跑、视觉复核日志与实验 app）按验收后清理约定删除，关键数值已记录在本任务正文。后续采用任务需覆盖：macOS 默认性能档切换 WAAPI、WAAPI 不可用时的 rAF 回退，以及普通 release 的默认选择复验。
