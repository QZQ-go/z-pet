ID: ZP-2026-0223
Kind: feature
Priority: P1
Title: 将单屏工作区覆盖层设为 WebView 桌宠默认窗口
Created: 2026-12-24
Updated: 2026-12-24
Scope: desktop-pet, tauri-webview, windowing, hit-testing
Source: 维护者在 ADR 0017 后要求直接推进默认模式
Related: ZP-2026-0212, ZP-2026-0215, ADR 0017

# 将单屏工作区覆盖层设为 WebView 桌宠默认窗口

## 当前交接摘要

2026-12-24 完成默认模式切换。macOS 隔离开发和 release 可执行文件已验证，Windows 本次通过 x64 Rust 交叉检查，实机依据为同日 0212 原型。当前源码进入覆盖层无需设置变量，已安装的旧版本不受影响。启动、回退及已知边界见[宿主窗口架构](../../architecture/host-shell-windowing.done.md#默认覆盖层与小窗回退)。

## 决策依据

[ADR 0017](../../KB/decisions/0017-webview-single-display-overlay.md) 确认继续用 WebView。[0212](../done/ZP-2026-0212-single-display-pet-overlay-spike.md) 已完成 macOS 和 Windows 单屏原型验收，本次把同一套交互用于日常启动。沿用已验证的动画策略，常驻开销参考 [0215](../../material/reports/nsh-pet-host-readiness-and-cost-2026-12-19.md)。

## 验收范围

- macOS Apple Silicon、Windows x64 日常开发、隔离开发与安装包的主 WebView 无需传参即覆盖所在屏幕可用工作区。浏览器预览、DComp、NSH 及原有性能对照保留各自路径。测试回复、冻结续租、静息 A/B 仅限隔离开发实例。
- 保留小窗回退。两个模式的落点独立，首次进入覆盖层尽量沿用同屏小窗位置。无效落点不阻塞显示，不能把工作区原点写入小窗文件。
- 保留角色、菜单、气泡、缩放的同窗交互。工作区变化不触发小窗的缩放纠正。空白点击穿透，页面停止续租时宿主交还鼠标。复核 macOS 到期恢复，Windows 以 0212 当日单屏实测为基线，注明本轮复测范围。
- 检查启动选择、落点、输入与几何回归，运行 Rust 相关测试和仓库提交门禁，回填启动、回退及已验证范围。

双屏混合 DPI、全屏应用、休眠恢复、性能调优和正式发版不在本次单屏切换范围。遇到空白区持续截获鼠标、失联后不能恢复穿透或桌宠不可找回，退出并以小窗重启，保留诊断后复核。

## 验收记录（2026-12-24）

基于 `dev` 的 `9907c0c0` 加本次改动。macOS 27.2.1（26B131）Apple Silicon，主屏 1920 × 1080，DPR 2，工作区逻辑矩形 (0, 30, 1920, 967)。自动化只向命中测试实例或独立接收器的点发送鼠标事件。两者各自记录交互状态。

### 桌面实测

| 验收项 | 结果 |
| --- | --- |
| 隔离开发 | `ZPET_DEV_PROFILE=agent-223-default npm run dev:pet:agent`，Vite 1421。默认覆盖层以 rAF 启动。拖动 (960, 687) → (1160, 567)，锚点从 (800, 491) 到 (1000, 371)，工作区矩形不变，宿主几何写入与原生几何变更诊断均为 0 条。小窗对照 `dev:pet:agent:small` 得到 392 × 512、WAAPI，未覆盖原落点。 |
| 停止续租 | 以上述隔离 profile 追加 `VITE_ZPET_OVERLAY_LEASE_FREEZE_MS=7000`。指针停留在 (1160, 567)，重启后恢复命中，冻结后距最后续租 1538 ms 到期，宿主报告恢复穿透。下层在同一点收到按下和松开。 |
| 页面阻塞 | 不设冻结变量，临时脚本仅在隔离实例 1421 页面重载后阻塞 JS 主线程 8.5 s。UTC 08:56:29.851 会话 3 取得输入，08:56:34.324 距最后续租 1516 ms 到期。AppKit 命中窗口切回下层，08:56:34.790 和 .885 下层在同一位置收到按下和松开。08:56:42.488 同一页面重新取得输入。到期耗时按宿主时钟，实际下层点击另计。已撤去脚本。 |
| release 默认与边缘缩放 | `npm run tauri -- build --no-bundle --config '{"identifier":"com.qzq.zpet.agent-223-release"}'`，独立 profile 和凭据路径，未设窗口模式。拖动到下边缘，右键进入调整大小。四角全部在工作区，工具条翻到上方。左上角向内拖动，取消后恢复 320 × 440。再拖动并保存，锚点 (1517, 600)，脚底中心保持在屏幕 (1650, 997) 附近。一次右键前命中仍在下层，工具跳过该次，重新命中后再操作，未测快速首击成功率。 |
| release 回退与重启 | 设置 `ZPET_PET_WINDOW_MODE=small-window` 重启，窗口为 339 × 439，使用自己的位置文件。去掉变量重启，恢复 1920 × 967 工作区、267 × 367 角色和已存锚点，脚底横向取整差 0.5 px。菜单隐藏桌宠后系统报告主窗不可见，静息动画停止。 |

### 浏览器与自动回归

Chrome，`http://127.0.0.1:1420/`，DPR 2。普通预览检查五个右键控件和 Esc 关闭，另在浏览器替换工作区与租约 IPC 为内存返回值，复现底部工具条超出视口。修复前 1100 × 760 默认位置工具条范围 y=752–792。修复后位置如下，三档文档与 `#app` 的滚动宽高均与视口相等，立绘和手柄可见，点击取消恢复原位。

| 视口 | 落点 | 工具条 y 范围 |
| --- | --- | --- |
| 1100 × 760 | 默认 / 中间 | 256–296 / 578–618 |
| 820 × 620 | 右下 | 182–222 |
| 560 × 420 | 左下 | 141–181 |

- Node 24.21.0。定向 Vitest 38 文件 395 项通过。全量 `npm test` 455 文件，6573 项通过，1 项跳过。`npm run build`、`npm run docs:check` 与 `git diff --check` 通过。Rust `cargo test --lib window` 72 项和 `commands::policy::tests` 10 项通过。IPC 清单仅更新描述，原有命令、允许窗口及 Tauri capabilities 不变。
- macOS 缺 Windows 私有 Node sidecar。以 `TAURI_CONFIG='{"bundle":{"externalBin":[]}}' cargo check --lib --target x86_64-pc-windows-gnu` 检查 Windows Rust 库通过。未构建 Windows 安装包，未在 Windows 重跑本次改动。0212 的 Windows 单屏实测覆盖下层输入、页面阻塞恢复、快速拖动与边缘菜单，详见[原始记录](./ZP-2026-0212-single-display-pet-overlay-spike.md#windows-单屏复验2026-12-24)。
- 本机截图、输入接收器、探针与日志位于忽略目录 `local/qa/zp0223/` 及隔离实例诊断库。上表保留脱敏证据，原始资料复核后可清理。未用日常凭据，未替换安装版，未发布。

## 收尾记录

默认模式、回退命令、输入保护与缩放方式已回填 [ADR 0017](../../KB/decisions/0017-webview-single-display-overlay.md)、[宿主窗口架构](../../architecture/host-shell-windowing.done.md)、[运行时](../../architecture/runtime/pet-runtime.done.md)和[控制面](../../architecture/state/control-surface.done.md)。保留小窗作为退路。覆盖层沿用 rAF，这次没有重新量化常驻功耗。
