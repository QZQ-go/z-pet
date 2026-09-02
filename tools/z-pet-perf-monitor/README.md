# z-pet 性能监控模块

`z-pet-perf-monitor` 是主仓库内的独立性能监控模块，用来统一封装 DComp 帧统计、GPU Engine 利用率采样和后续资源监控入口。它当前**不是 git submodule**，不修改 `.gitmodules`；待远端仓库与现有 `tools/z-pet-tool` 状态整理完成后，可以平滑迁移为真正的 submodule。

## 命令

从仓库根目录运行：

```bash
npm run ops:perf-monitor -- doctor
npm run ops:perf-monitor -- framestats --output local/performance/visible-pet/framestats.json
npm run ops:perf-monitor -- gpu -- --scenario idle --duration-seconds 15 --renderer-backend windows-native-dcomp --output local/performance/visible-pet/gpu.md
npm run ops:perf-monitor -- report --gpu-output local/performance/visible-pet/gpu.md --framestats-output local/performance/visible-pet/framestats.json
```

### `doctor`

列出当前可用采样器与计划中的采样器。

### `gpu`

委托既有 `ops/measure-visible-pet-performance.mjs`，保留当前 Windows `GPU Engine` 计数器、进程树归属和 Markdown 报告格式。`gpu` 之后的参数会原样传给既有脚本；使用 `--` 分隔更清晰。

### `framestats`

通过 CDP 连接 Tauri WebView，并周期性调用 `read_native_pet_dcomp_surface_spike_snapshot`，记录 `frameStatistics`、timer、commit、surface 和错误计数。默认参数：

- `--cdp-port 9223`
- `--target-url http://localhost:1420/`
- `--duration-ms 35000`
- `--interval-ms 100`
- `--snapshot-command read_native_pet_dcomp_surface_spike_snapshot`

### `report`

并发执行 GPU 采样与 frame statistics 采样，并写出合并 JSON/Markdown 摘要。GPU 参数可通过 `--` 后追加；未提供时使用 DComp idle 默认参数。

## 输出约定

原始现场报告仍写入 gitignored 的 `local/performance/visible-pet/`；文档只记录简短结论与限制。

## 后续内存监控

`src/samplers/index.mjs` 中的 registry 已登记 `memory-windows` 为 planned。后续复杂动画需要内存监控时，应新增 `src/samplers/memory-windows.mjs`，并将状态改为 available；CLI 主结构不需要改变。

## 口径限制

- `frameStatistics` 来自 DirectComposition/DWM compositor，是 compositor frame statistics，不是管理员 ETW PresentMon trace。
- GPU Engine 百分比是进程/引擎利用率，不等价于 FPS。
- 当前 GPU 采样复用主仓库既有脚本；后续如果该模块迁移为独立 git submodule，应先把通用 sampler/report 代码迁出，再让主仓库保留 z-pet 场景配置。
