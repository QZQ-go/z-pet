ID: ZP-2026-0209
Kind: feature
Title: macOS 主桌宠默认性能档启用 WAAPI 待机呼吸
Created: 2026-12-10
Updated: 2026-12-15
Scope: lightweight-pet-runtime
Depends-On: ZP-2026-0208
Related: ZP-2026-0204, ZP-2026-0208

# macOS 主桌宠默认性能档启用 WAAPI 待机呼吸

## 当前交接摘要

macOS 主桌宠默认档已接入 WAAPI。普通 release 在 M6 上实测启动 1 个 WAAPI 实例、右键隐藏后归零，经单实例唤回后恢复 1 个。内置小 Z 的自由活动、摸头和身体反馈已在普通 release 上观察到，Web Inspector 补录了动作接管与落面时的实例状态。维护者于 2026-12-15 在最终构建上从菜单栏状态项完成两轮隐藏与恢复，均正常，验收完成。

## 实现与自动化验收（2026-12-10）

- 主桌宠装配根据生效的 profile 选择驱动。macOS 默认档用 WAAPI，低功耗档用 rAF，开发用的固定帧率实验沿用 rAF。profile 切换会清理旧驱动及 rAF 位姿。翻面中切到 WAAPI 时，动画等到落面后才启动。
- 可见动作层缺失、`animate` 不可用或创建抛错时持续播放单个 rAF 循环。同一目标上的重复同步沿用已经启动的回退，目标变化或重启后再次检查 WAAPI。动作接管、页面或宿主隐藏、卸载会清理当前驱动。
- 从真实主桌宠挂载入口验证 macOS 默认档、低功耗档、默认档切换。测试核对驱动实例数、当前档的呼吸幅度与低功耗帧率，也覆盖三种 WAAPI 创建失败、重复同步、显隐、动作接管和翻面等待。Node v24.21.0 下，默认参数的 `npm test` 于 18:47 复跑通过，448 个文件通过、6475 项通过、1 项跳过。

## 普通 release 实机复验（2026-12-10）

- Apple M6、macOS 27.2.1（26B131），3840 × 2160 物理像素、1920 × 1080 逻辑像素、60 Hz。内置小 Z，主窗 392 × 512 逻辑像素，DPR 2，默认档并启用自由活动。
- 构建来源是 `HEAD 28e53581fcbf8878279e1ccd2cfa18ebb8ff383f` 加工作区改动，`git diff HEAD -- src` 的 SHA-256 为 `f4f2c571e1e9aefe820b4d283e1bd1c91a3440d6057e00374c3774d1108d2c55`。在 Node v24.21.0 下执行 `npm run build` 和 `CARGO_PROFILE_RELEASE_BUILD_OVERRIDE_STRIP=none RUSTUP_TOOLCHAIN=1.97.0 npm run tauri -- build --bundles app --config "$PWD/local/qa/zp0209/tauri.conf.json"`。最终二进制 SHA-256 为 `e5d521143e6eb28b0740c45d131bb912a695781c06eaf1e5276fc6055d8e4304`。
- 隔离配置使用 `com.qzq.zpet.waapi-idle-motion-adoption`、`productName: "z-pet WAAPI Adoption"`、`bundle.createUpdaterArtifacts: false`。直接启动包内二进制，`ZPET_PROFILE_HOME` 和 `ZPET_CREDENTIALS_FILE` 指向本地忽略目录 `local/qa/zp0209/` 下的独立 profile 和凭据路径，进程无 `ZPET_IDLE_BREATHING_*` 变量，构建使用默认 Cargo features。
- 普通 release 自由活动期间观察到小 Z 的自动动作。头部点击出现摸头落面，身体点击出现害羞落面，待机及反馈画面均已检查。18:30 至 18:35 的同一进程记录了启动 `waapi / 1`、鼠标右键隐藏 `null / 0`、再次执行包内二进制唤回 `waapi / 1`。该包 SHA-256 为 `ef9ecdce42a7bd14ad1e172b8bf4dedcdf66c7f0b90f9a5f1bd91bfb17865f3d`，最终构建在其基础上合并同一显隐状态的重复诊断。18:38 启动最终二进制，隔离实例本机诊断记录 `visible: true, renderer: "waapi", animationCount: 1`。
- 计数来自主窗 `.pet-motion-frame` 上 `getAnimations()` 的活动实例总数。在隔离实例本机诊断 SQLite 查询 `category = 'pet-idle-animation-visibility'`，按 `run_id` 核对同一进程中的显示和隐藏。记录只含显隐、驱动与实例数。上一轮同名视图在隐藏后无法被桌面自动化重新绑定，自动化也无法操作 macOS 菜单栏状态项，因此菜单栏入口留待实机操作者复核。
- 隔离 Web Inspector 构建另行确认可见层有 1 个 running Web Animation。自由动作「强力回弹」与摸头「快乐摇摆」接管时计数为 0，摸头结束后可见层重回 1 个。身体点击触发 `feedback-shy`，翻面期间双面动作层计数 `[0, 0]`。该构建用于补录 WebView 交接状态，普通 release 的实例数取自上述本机诊断。

普通 macOS release 的主桌宠 WebView 在默认性能档下应优先用 Web Animations API（WAAPI）播放基础呼吸，创建动画失败时自动回退到现有的 requestAnimationFrame（rAF）驱动。0208 已完成采用决策所需的实测：M6、60 Hz、内置小 Z 开启自由活动时，宿主及 WebKit 进程的可见期 CPU 时间均值由 195.41 降至 35.21 ms/s，显隐、点击反馈和翻面均通过维护者复核。[0208 验收记录](../done/ZP-2026-0208-macos-waapi-idle-motion-validation.md)

## 实现范围

- 在主桌宠装配层根据平台和生效的性能档选择驱动，同时覆盖启动和运行中切档。采用范围限于 macOS 主桌宠默认档；低功耗档、其他平台、聊天舞台和套组预览沿用各自的策略。[主桌宠装配](../../../src/pet-app/runtime.ts) · [性能档策略](../../../src/runtime/pet-performance-profile.ts)
- 复用已验证的呼吸曲线、可见动作层定位和翻面交接。生产驱动在找不到可见层、缺少 `animate` 或调用抛错时回退到单个 rAF 循环，并在隐藏、动作接管或卸载时清理当前驱动。普通构建的驱动选择与实验采样开关独立。[待机驱动](../../../src/runtime/pet-idle-animation-driver.ts) · [运行时](../../../src/runtime/pet-runtime.ts) · [翻面渲染](../../../src/runtime/pet-runtime-renderer.ts)

## 验收

1. **自动化回归。** 从主桌宠入口验证默认档选择 WAAPI。模拟可见目标缺失、`animate` 缺失或调用抛错，确认基础呼吸通过 rAF 持续更新；重复同步只运行一个驱动。覆盖页面隐藏、宿主隐藏、恢复、动作接管和翻面落定。默认档切到低功耗档再切回时，旧驱动停止，新驱动使用当前档位参数。[驱动测试](../../../src/runtime/pet-idle-animation-driver.test.ts) · [渲染交接测试](../../../src/runtime/pet-runtime-renderer.test.ts)
2. **普通 release 实机复验。** 在 Apple Silicon Mac 上用隔离 identifier 和 profile 构建并启动普通 release，省略 `idle-breathing-experiment` Cargo feature 和 `ZPET_IDLE_BREATHING_*` 环境变量。以默认档启动小 Z，记录能区分 WAAPI 与 rAF 的直接证据，例如可见动作层上的 Web Animation。开启自由活动，点击头部和身体，观察反馈动作及翻面结束后呼吸自然接回。从右键菜单隐藏，再从菜单栏状态项恢复，重复显隐，核对隐藏期基础呼吸为零，恢复待机后只有一个实例。
3. **交付记录。** 运行 `npm test`、`npm run build` 和 `npm run docs:check`。在本任务记录构建提交与命令、macOS 版本、刷新率、实际驱动证据和交互结果。通过后将默认选择、回退条件和复验范围回填至[桌宠运行时](../../architecture/runtime/pet-runtime.done.md)。

若普通 release 可重复出现隐藏后继续播放、恢复后重复启动或翻面跳位，记录复现条件并修复后复验。本任务不增加专门的回档开关或运行时控制项；若需止损，回退启用 WAAPI 默认选择的代码改动，使 macOS 主桌宠默认档恢复为 rAF。WAAPI 创建失败时的运行时 rAF 回退仍按上述实现与验收要求保留。

## 收尾记录（2026-12-15）

- 维护者在最终普通 release 隔离构建上通过 macOS 菜单栏状态项完成两轮“右键隐藏 → 恢复”。两轮恢复后桌宠均正常显示并回到待机呼吸，无卡住或重复动画现象。此前的本机诊断已记录显示时 `waapi / 1`、隐藏时 `null / 0`；本次补齐最终构建的菜单栏恢复入口验收。
- 自动化回归、普通 release 实机交互及菜单栏重复恢复均通过。macOS 主桌宠默认档 WAAPI 选择、回退条件和复验范围已回填至[桌宠运行时](../../architecture/runtime/pet-runtime.done.md)。
