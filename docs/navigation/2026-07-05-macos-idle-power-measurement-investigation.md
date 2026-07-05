# macOS Idle Power Measurement Investigation

> 类型：navigation research report
> 调查日期：2026-07-05
> 适用范围：判断 `z-pet` macOS idle profile matrix 的测量口径是否足以证明省电效果，并记录后续更可信的采样方式
> 状态：research

## 结论摘要

2026-07-05 本机运行 `npm run ops:run-mac-idle-profile-matrix` 得到的 `top` CPU 结果不应直接解释为“低功耗 profile 没有省电”或“24fps 一定省电”。旧矩阵只采 `top` CPU%，而 macOS 能源优化更需要同时观察 CPU time、GPU time、timer / interrupt wakeups、package idle wakeups、deadlines 与系统 GPU active residency。

本轮判断：

- `top` CPU% 可以作为快速 smoke，确认进程没有异常飙升。
- `top` CPU% 不是完整功耗代理，不能单独用于判断 idle profile 省电程度。
- `z-pet` 当前 macOS low-power profile 主要把 idle motion 的写帧目标从 60fps 降到 30fps，并降低 motion 幅度；24fps 是 dev-only 实验。
- `src/runtime/pet-idle-animation-driver.ts` 仍然持续调度 `requestAnimationFrame`，只是按 `targetFps` 节流 CSS 变量写入。因此 30fps / 24fps 不一定能等比例减少 WebKit frame callback、timer wakeups 或 package idle exits。
- macOS 正式比较应使用 `powermetrics`，并保留原始输出，避免不同 macOS 版本输出列变化导致误读。

## 触发背景

本机实测结果：

| Case | Total avg CPU |
| --- | ---: |
| `default-60fps` | 24.58% |
| `low-power-30fps` | 24.89% |
| `low-power-24fps` | 23.26% |

该结果反直觉：如果低功耗 profile 真的减少渲染工作，30fps 至少应该比 60fps 更低。复查后发现这组数据只能说明“短窗口内 `top` CPU% 没有明显下降”，不能证明真实功耗收益。

## 口径问题

Apple `powermetrics` 本机手册把能源优化指标明确拆成 CPU time、deadlines、interrupt wakeups、package idle wakeups、C-state residency 和 SoC subsystem power。它还说明 package idle exits 对轻负载场景尤其重要，因为这些 wakeups 会阻止系统保持更深的低功耗 idle。

`top` 的 CPU% 是进程 CPU 使用率采样。它适合发现明显 CPU 回归，但缺少：

- 每秒 CPU time 的稳定口径；
- GPU ms/s；
- interrupt wakeups；
- package idle wakeups；
- short deadline / timer 指标；
- system GPU active residency；
- rough energy impact。

因此，旧矩阵的 `Total avg CPU` 只能作为 smoke 指标。

## 实现层原因

当前 `src/runtime/pet-idle-animation-driver.ts` 的调度结构是：

1. `tick()` 每次被 `requestAnimationFrame` 调起；
2. 如果距离 `lastFrameAt` 超过 `1000 / targetFps`，才写入 `--pet-idle-transform`；
3. 无论这次是否写入，最后都会再次 `requestAnimationFrame(tick)`。

这意味着 `targetFps=30` 或 `24` 减少的是 style write 频率，不一定减少 rAF callback 频率。浏览器 / WebKit 仍可能按显示刷新节奏唤醒 callback，只是在部分 callback 内不写 DOM。若主要能源成本来自 frame callback / WebKit 内部调度 / package idle wakeups，而不是 CSS 变量写入本身，那么 CPU% 和 wakeup 下降都可能很小。

这不是最终优化结论，只是解释为什么“降目标 fps 但 `top` CPU 没明显降低”并不矛盾。

## 脚本调整

`ops/run-mac-idle-profile-matrix.mjs` 已调整：

- 保留默认非 sudo `top` CPU smoke；
- 新增 `--run-powermetrics`；
- 每个 case 可同时采：
  - `sudo powermetrics --samplers tasks --show-process-gpu --show-process-energy --show-process-samp-norm ...`
  - `sudo powermetrics --samplers gpu_power ...`
- per-case report 写入：
  - `top` CPU summary；
  - powermetrics 命令；
  - 匹配 z-pet / WebKit PID 的原始行；
  - CPU ms/s、GPU ms/s、wakeups、package idle wakeups、energy impact；
  - system GPU active residency / GPU power；
  - 原始 powermetrics 输出。
- runner 结束后更主动清理本次启动的 Tauri dev / Vite / z-pet / WebKit helper，降低跨 case 污染。

正式 macOS idle profile 对比建议：

```bash
npm run ops:run-mac-idle-profile-matrix -- --run-powermetrics --duration-seconds 30 --sample-interval-seconds 2
```

短 smoke 可以继续用：

```bash
npm run ops:run-mac-idle-profile-matrix -- --duration-seconds 12
```

## 2026-07-05 Powermetrics 实测

在提交 `e861c36` 后，本机执行：

```bash
npm run ops:run-mac-idle-profile-matrix -- --run-powermetrics --duration-seconds 30 --sample-interval-seconds 2 --output-dir local/performance/visible-pet/mac-idle-profile-matrix/2026-07-05-powermetrics
```

原始报告保存在 `local/performance/visible-pet/mac-idle-profile-matrix/2026-07-05-powermetrics/`。该目录仍属于本机 gitignored 性能样本，不提交入库。

注意：本轮首次生成的 `SUMMARY.md` 中 `WebKit GPU ms/s` 列存在脚本解析错列问题，出现 `33857` 这类不合理值；可信结论应以每个 case 的原始 `powermetrics` 表头重新对齐后计算。表头为：

```text
Name ID CPU ms/s samp ms/s User% Deadlines (<2 ms, 2-5 ms) Wakeups (Intr, Pkg idle) GPU ms/s Energy Impact
```

按原始表头重算后，`z-pet + WebContent + WebKit GPU` 三个主要进程结果如下：

| Case | `top` total CPU | CPU ms/s 合计 | Energy Impact 合计 | System GPU active | GPU Power |
| --- | ---: | ---: | ---: | ---: | ---: |
| `default-60fps` | 28.56% | 291.94 | 70.27 | 30.81% | 55.53 mW |
| `low-power-30fps` | 23.72% | 246.37 | 47.15 | 24.63% | 40.93 mW |
| `low-power-24fps` | 24.09% | 246.45 | 49.02 | 21.04% | 40.87 mW |

相对默认 60fps：

- `low-power-30fps`：CPU ms/s 约下降 15.6%，Energy Impact 约下降 32.9%，System GPU active residency 约下降 20.1%，GPU Power 约下降 26.3%。
- `low-power-24fps`：CPU ms/s 约下降 15.6%，Energy Impact 约下降 30.3%，System GPU active residency 约下降 31.7%，GPU Power 约下降 26.4%。

本轮判断：

- macOS low-power profile 确实带来可测的省电收益，旧 `top` smoke 低估了判断依据。
- `low-power-24fps` 对系统 GPU active residency 更好，但 CPU ms/s 与 Energy Impact 并不明显优于 `low-power-30fps`；24fps 不应直接视为全面胜出。
- 当前机器背景负载较高，`WindowServer`、`ToDesk`、`BaiduNetdisk` 等进程也在采样期间活跃。结论可作为同机连续 A/B 趋势，但更正式的 release evidence 应关闭高负载后台后重复采样。
- 脚本已修正 `powermetrics` 表格解析：按固定列读取 CPU ms/s、deadlines、wakeups、package idle wakeups、GPU ms/s 和 Energy Impact，并只从 `GPU HW active residency` / `GPU Power` 行汇总系统 GPU 数据。

## 后续判断

如果 `--run-powermetrics` 显示 30fps / 24fps 的 CPU ms/s、wakeups 或 package idle wakeups 没有明显下降，优先怀疑当前 idle driver 的 rAF 节流方式不足以降低唤醒，而不是先怀疑 `top` 采样。

可能的后续优化方向：

- 低功耗 idle 改为真正低频调度，避免每帧 rAF callback；
- 静息一段时间后切到 `static` 或间歇 motion；
- 把低功耗 profile 的目标从“少写 CSS 变量”升级为“少唤醒 WebKit / 少 package idle exit”；
- 增加开发期 diagnostics，直接在页面内记录实际 write frame count 与 rAF callback count，辅助解释 powermetrics 结果。

本报告是调查记录，不构成已排期开发任务。若后续确定新的 idle scheduling contract，应同步到 `docs/architecture/runtime/pet-runtime.done.md` 或新建 development roadmap。
