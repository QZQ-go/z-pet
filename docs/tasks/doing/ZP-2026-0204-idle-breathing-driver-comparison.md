ID: ZP-2026-0204
Kind: research
Title: 验证基础呼吸动画的低开销驱动
Created: 2026-12-07
Updated: 2026-12-08
Scope: lightweight-pet-runtime
Related: ZP-2026-0201

# 验证基础呼吸动画的低开销驱动

## 当前交接摘要

已实现同一 macOS release 包的 rAF、Web Animations（WAAPI）和冻结三组实验入口。入口由 Cargo feature 和独立应用身份共同启用。下一步在 m6 交替采样，再由维护者复核动作交接与流畅度。

默认 WebView 的基础呼吸每次屏幕刷新都申请一次 `requestAnimationFrame`，达到当前性能档的目标帧间隔后才写入样式。要验证的是，在桌宠看起来同样自然、点击与翻面依然顺畅时，换一种驱动能否减少常驻开销。[现有驱动](../../../src/runtime/pet-idle-animation-driver.ts) · [平台策略](../../../src/runtime/pet-performance-profile.ts) · [架构调查](../../material/reports/pet-lightweight-runtime-architecture-2026-12-07.md) · [竞品调研资料索引](../../material/README.md)

## 实验与验收

1. 在同机、同一隔离 profile 的 release 构建上，用现有 rAF 驱动作对照，以 CSS 或 Web Animations 驱动可见动作层的 `transform` 作候选。两组使用同一立绘、窗口大小、刷新率和性能档，对齐呼吸与摇摆的周期、幅度。另测一组冻结姿态，估算可见静止时的基础开销。
2. 记录纯呼吸区间，剔除自由动作插入的片段。交替重复采样，注明平台、供电、时长、构建版本和进程范围。分别报告每秒 JS 回调与样式写入次数、宿主及 WebView 相关进程的 CPU 时间、系统唤醒与 GPU 活跃情况，列出波动范围和缺测项。
3. 核对一个完整呼吸周期中角色的位置、缩放、旋转与动作流畅度。点击反馈、翻面接管时基础呼吸应让位，动作结束后自然接回。隐藏主窗后检查驱动是否停止，重新显示后检查恢复。
4. 在任务中给出可复现步骤、对照数据与采用建议。若候选收益落在采样波动内、合成开销上升或动作交接退化，记录取舍及适用平台；保留现有驱动也可作为实验结论。

## 复现步骤

使用仓库支持的 Node 版本及 macOS 构建工具。从仓库根目录执行以下命令，使用独立应用身份和新建的隔离 profile。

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
