ID: ZP-2026-0204
Kind: research
Title: 验证基础呼吸动画的低开销驱动
Created: 2026-12-07
Updated: 2026-12-08
Scope: lightweight-pet-runtime
Related: ZP-2026-0201

# 验证基础呼吸动画的低开销驱动

## 当前交接摘要

已完成 m6 macOS release 下的 rAF、Web Animations（WAAPI）与冻结姿态对照。维护者使用内置猫娘小 Z 和默认动作完成原生视觉验收。WAAPI 在本次环境下显著降低 CPU 时间和中断唤醒，建议作为 macOS 默认性能档的生产候选。[桌宠运行时](../../architecture/runtime/pet-runtime.done.md)

默认 WebView 的基础呼吸每次屏幕刷新都申请一次 `requestAnimationFrame`，达到当前性能档的目标帧间隔后才写入样式。要验证的是，在桌宠看起来同样自然、点击与翻面依然顺畅时，换一种驱动能否减少常驻开销。[现有驱动](../../../src/runtime/pet-idle-animation-driver.ts) · [平台策略](../../../src/runtime/pet-performance-profile.ts) · [架构调查](../../material/reports/pet-lightweight-runtime-architecture-2026-12-07.md) · [竞品调研资料索引](../../material/README.md)

## 实验与验收

1. 在同机、同一隔离 profile 的 release 构建上，用现有 rAF 驱动作对照，以 CSS 或 Web Animations 驱动可见动作层的 `transform` 作候选。两组使用同一立绘、窗口大小、刷新率和性能档，对齐呼吸与摇摆的周期、幅度。另测一组冻结姿态，估算可见静止时的基础开销。
2. 记录纯呼吸区间，剔除自由动作插入的片段。交替重复采样，注明平台、供电、时长、构建版本和进程范围。分别报告每秒 JS 回调与样式写入次数、宿主及 WebView 相关进程的 CPU 时间、系统唤醒与 GPU 活跃情况，列出波动范围和缺测项。
3. 核对一个完整呼吸周期中角色的位置、缩放、旋转与动作流畅度。点击反馈、翻面接管时基础呼吸应让位，动作结束后自然接回。隐藏主窗后检查驱动是否停止，重新显示后检查恢复。
4. 在任务中给出可复现步骤、对照数据与采用建议。若候选收益落在采样波动内、合成开销上升或动作交接退化，记录取舍及适用平台；保留现有驱动也可作为实验结论。

## 复现步骤

使用仓库支持的 Node 版本、macOS 构建工具和 Python 3.11 或更新版本。从仓库根目录执行以下命令，使用独立应用身份和新建的隔离 profile。

```sh
mkdir -p local/qa/zp0204
cat > local/qa/zp0204/tauri.conf.json <<'EOF'
{
  "identifier": "com.qzq.zpet.idle-breathing-experiment",
  "productName": "z-pet Idle Breathing",
  "bundle": { "createUpdaterArtifacts": false }
}
EOF
npm run tauri -- build --bundles app --features idle-breathing-experiment \
  --config "$PWD/local/qa/zp0204/tauri.conf.json"
python3 ops/sample-mac-idle-breathing.py \
  --app "src-tauri/target/release/bundle/macos/z-pet Idle Breathing.app" \
  --output-dir local/qa/zp0204/run --rounds 3 --seconds 25
```

采样采用内置桌宠。每次启动预热 4 秒，在区间两端记录基础驱动启动、rAF 回调和 transform 写入的累计值。采样开关暂停自动自由活动。每轮保持窗口可见且不操作桌宠，使用相同立绘、窗口大小与性能档。视觉复核仅设置 `ZPET_IDLE_BREATHING_MODE=raf` 或 `waapi`，沿用正常的交互和自由活动调度。

WAAPI 在当前可见的 `.pet-motion-frame` 上直接驱动 `transform`，每 100 ms 从现有曲线取一个关键帧，按 33.6 秒的呼吸与摇摆共同周期循环。点击动作和翻面期间释放该动画，结束后按落面从中性姿态重新开始。冻结组显示中性姿态。

### 原生视觉复核

下面两种模式共用同一份独立的视觉复核 profile。一次运行一组，终端按 Ctrl+C 结束后，再将最后一行的 `raf` 换为 `waapi`。

```sh
qa_root="$PWD/local/qa/zp0204/visual-profile"
mkdir -p "$qa_root"
qa_binary="$PWD/src-tauri/target/release/bundle/macos/z-pet Idle Breathing.app/Contents/MacOS/z-pet"
env ZPET_PROFILE_HOME="$qa_root" ZPET_CREDENTIALS_FILE="$qa_root/credentials.json" \
  ZPET_IDLE_BREATHING_MODE=raf "$qa_binary"
```

1. 让猫娘小 Z 待机至少 7 秒，看上下位移、缩放和轻摆是否自然。留意呼吸峰值、中性姿态以及摇摆回转处有无顿挫。
2. 点击头部和身体，观察小 Z 的默认反馈动作。留意翻面和回到待机的交界处有无抖动、跳位或缩放突变。
3. 从桌宠右键菜单隐藏，等待 3 秒，再从该实例的菜单栏菜单显示，观察呼吸是否自然恢复。

## m6 原生采样

2026-12-08，Apple M6、macOS 27.2.1（26B131）、接电，虚拟 3840 × 2160 像素显示器按逻辑 1920 × 1080 和 60 Hz 运行。每轮按 rAF→WAAPI→冻结、WAAPI→冻结→rAF、冻结→rAF→WAAPI 顺序交替，每组纯呼吸 25 秒，共三轮。release 可执行文件 SHA-256 为 `738c776de6a6370ac5d8b37835ec01c9dc7d1423de8e76fc1c9c6dd145a5b18a`。九次冷启动共用该次采样新建的隔离 profile，应用 identifier 为 `com.qzq.zpet.idle-breathing-experiment`。

所有有效采样都保持内置小 Z 立绘（1529 × 2048 像素）、窗口 392 × 512 CSS 像素、DPR 2、默认性能档（60 FPS，位移 4 CSS px，旋转 1.6°，缩放幅度 0.018）、窗口位置和四个归属进程不变。采样期间窗口可见、鼠标在窗口外、驱动无重启，时长偏差不超过 0.06 秒。自动自由活动仅在有边界的性能采样期间暂停。未发生缺测或 stderr 输出。

每秒累计值为三轮均值（括号内为单轮范围）：

| 驱动 | JS 回调 | JS transform 写入 | 宿主及 WebKit 进程 CPU ms | interrupt wakeups | package-idle wakeups | 系统级 GPU device 使用率 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| rAF | 60.03 | 40.40 | 185.77（149.10–209.52） | 111.19（110.66–112.20） | 37.13（17.24–52.49） | 15.81%（15.12–16.75%） |
| WAAPI | 0 | 0 | 23.65（21.65–24.98） | 30.90（30.63–31.13） | 10.74（6.85–13.49） | 15.28%（14.17–16.04%） |
| 冻结 | 0 | 0 | 22.37（21.42–23.44） | 30.60（30.39–30.75） | 12.54（11.91–13.51） | 0.31%（0–0.79%） |

WAAPI 与 rAF 的 CPU 时间差主要来自三个 rAF 样本中 WebContent（均值 72.79 ms/s）和 WebKit GPU 进程（均值 67.88 ms/s）的额外负荷；WAAPI 两者分别为 14.11 与 0.06 ms/s。主机进程均值为 44.94 对 9.31 ms/s。Networking 进程两组相当，均值分别为 0.16 和 0.17 ms/s。观察到的系统级 GPU device 使用率，WAAPI 与 rAF 接近，冻结组明显较低；该值为 1 秒间隔的机器范围采样，只能说明系统活跃趋势，不能归因给应用。package-idle wakeups 受系统波动影响较大。

九份逐轮 JSON、四进程原始 rusage 快照、GPU 观测序列和应用 stderr 保存在本机忽略目录 `local/performance/zp0204/release-71e39134/`。采样 JSON 的画面记录来自内置小 Z。

## 视觉验收与收尾

2026-12-08，维护者在 m6 的隔离 release 窗口使用默认猫娘小 Z 确认三项视觉验收通过。待机呼吸和轻摆自然，点击反馈、翻面及回到待机衔接正常，隐藏后重新显示能恢复呼吸。窗口为 392 × 512 CSS 像素、DPR 2。

自动化测试覆盖宿主可见性事件转发，以及驱动在收到隐藏信号时取消动画、显示时在可见动作层重新创建动画。本机视觉复核覆盖重新显示后的可见动作。此前原生探针仅在区间两端取样，启动累计数相同，隐藏期间的 CPU、GPU 和动画实例状态均无直接测量。[窗口监听测试](../../../src/pet-app/window-listeners.test.ts) · [驱动与渲染交接测试](../../../src/runtime/pet-runtime-renderer.test.ts)

建议将 WAAPI 作为 macOS 默认性能档的生产候选。m6 在 60 Hz 下，宿主与 WebKit 四进程 CPU 时间均值下降约 87%，基础呼吸的 JS 回调和样式写入归零，系统 GPU 利用率与 rAF 组范围重叠。当前 WAAPI 入口用于隔离实验，正式切换默认驱动属于后续实施。
