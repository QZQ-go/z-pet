ID: ZP-2026-0204
Kind: research
Title: 验证基础呼吸动画的低开销驱动
Created: 2026-12-07
Updated: 2026-12-07
Scope: lightweight-pet-runtime
Related: ZP-2026-0201

# 验证基础呼吸动画的低开销驱动

默认 WebView 的基础呼吸每次屏幕刷新都申请一次 `requestAnimationFrame`，达到当前性能档的目标帧间隔后才写入样式。要验证的是，在桌宠看起来同样自然、点击与翻面依然顺畅时，换一种驱动能否减少常驻开销。[现有驱动](../../../src/runtime/pet-idle-animation-driver.ts) · [平台策略](../../../src/runtime/pet-performance-profile.ts) · [架构调查](../../material/reports/pet-lightweight-runtime-architecture-2026-12-07.md) · [竞品调研资料索引](../../material/README.md)

## 实验与验收

1. 在同机、同一隔离 profile 的 release 构建上，用现有 rAF 驱动作对照，以 CSS 或 Web Animations 驱动可见动作层的 `transform` 作候选。两组使用同一立绘、窗口大小、刷新率和性能档，对齐呼吸与摇摆的周期、幅度。另测一组冻结姿态，估算可见静止时的基础开销。
2. 记录纯呼吸区间，剔除自由动作插入的片段。交替重复采样，注明平台、供电、时长、构建版本和进程范围。分别报告每秒 JS 回调与样式写入次数、宿主及 WebView 相关进程的 CPU 时间、系统唤醒与 GPU 活跃情况，列出波动范围和缺测项。
3. 核对一个完整呼吸周期中角色的位置、缩放、旋转与动作流畅度。点击反馈、翻面接管时基础呼吸应让位，动作结束后自然接回。隐藏主窗后检查驱动是否停止，重新显示后检查恢复。
4. 在任务中给出可复现步骤、对照数据与采用建议。若候选收益落在采样波动内、合成开销上升或动作交接退化，记录取舍及适用平台；保留现有驱动也可作为实验结论。
