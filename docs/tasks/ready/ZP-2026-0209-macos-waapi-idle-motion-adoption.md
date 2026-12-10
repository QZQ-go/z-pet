ID: ZP-2026-0209
Kind: feature
Title: macOS 主桌宠默认性能档启用 WAAPI 待机呼吸
Created: 2026-12-10
Updated: 2026-12-10
Scope: lightweight-pet-runtime
Depends-On: ZP-2026-0208
Related: ZP-2026-0204, ZP-2026-0208

# macOS 主桌宠默认性能档启用 WAAPI 待机呼吸

普通 macOS release 的主桌宠 WebView 在默认性能档下应优先用 Web Animations API（WAAPI）播放基础呼吸，创建动画失败时自动回退到现有的 requestAnimationFrame（rAF）驱动。0208 已完成采用决策所需的实测：M6、60 Hz、内置小 Z 开启自由活动时，宿主及 WebKit 进程的可见期 CPU 时间均值由 195.41 降至 35.21 ms/s，显隐、点击反馈和翻面均通过维护者复核。[0208 验收记录](../done/ZP-2026-0208-macos-waapi-idle-motion-validation.md)

## 实现范围

- 在主桌宠装配层根据平台和生效的性能档选择驱动，同时覆盖启动和运行中切档。采用范围限于 macOS 主桌宠默认档；低功耗档、其他平台、聊天舞台和套组预览沿用各自的策略。[主桌宠装配](../../../src/pet-app/runtime.ts) · [性能档策略](../../../src/runtime/pet-performance-profile.ts)
- 复用实验已验证的呼吸曲线、可见动作层定位和翻面交接。当前实验驱动在找不到可见层或缺少 `animate` 时直接返回，调用抛错也会中断启动。生产路径需在满足呼吸条件时回退到单个 rAF 循环，并在隐藏、动作接管或卸载时清理当前驱动。普通构建的驱动选择与实验采样开关独立。[待机驱动](../../../src/runtime/pet-idle-animation-driver.ts) · [运行时](../../../src/runtime/pet-runtime.ts) · [翻面渲染](../../../src/runtime/pet-runtime-renderer.ts)

## 验收

1. **自动化回归。** 从主桌宠入口验证默认档选择 WAAPI。模拟可见目标缺失、`animate` 缺失或调用抛错，确认基础呼吸通过 rAF 持续更新；重复同步只运行一个驱动。覆盖页面隐藏、宿主隐藏、恢复、动作接管和翻面落定。默认档切到低功耗档再切回时，旧驱动停止，新驱动使用当前档位参数。[驱动测试](../../../src/runtime/pet-idle-animation-driver.test.ts) · [渲染交接测试](../../../src/runtime/pet-runtime-renderer.test.ts)
2. **普通 release 实机复验。** 在 Apple Silicon Mac 上用隔离 identifier 和 profile 构建并启动普通 release，省略 `idle-breathing-experiment` Cargo feature 和 `ZPET_IDLE_BREATHING_*` 环境变量。以默认档启动小 Z，记录能区分 WAAPI 与 rAF 的直接证据，例如可见动作层上的 Web Animation。开启自由活动，点击头部和身体，观察反馈动作及翻面结束后呼吸自然接回。从右键菜单隐藏，再从菜单栏状态项恢复，重复显隐，核对隐藏期基础呼吸为零，恢复待机后只有一个实例。
3. **交付记录。** 运行 `npm test`、`npm run build` 和 `npm run docs:check`。在本任务记录构建提交与命令、macOS 版本、刷新率、实际驱动证据和交互结果。通过后将默认选择、回退条件和复验范围回填至[桌宠运行时](../../architecture/runtime/pet-runtime.done.md)。

若普通 release 可重复出现隐藏后继续播放、恢复后重复启动或翻面跳位，记录复现条件，修复后复验；需要回滚时，将 macOS 主桌宠默认档恢复为 rAF。
