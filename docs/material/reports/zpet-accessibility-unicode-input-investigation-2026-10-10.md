# z-pet Accessibility Unicode 输入调查（2026-10-10）

## 结论

“原生 Accessibility 输入对中文测试词丢字”目前应归类为 **桌面自动化输入 driver 的 Unicode 注入缺口**，不能归因于 z-pet 正常中文输入、AI provider 或聊天传输。它与 [ZP-2026-0023](../../tasks/invalid/ZP-2026-0023-agent-driven-desktop-e2e-harness.md) 直接相关；其切片 [ZP-2026-0023.1](../../tasks/done/ZP-2026-0023.1-macos-native-unicode-input-e2e.md) 曾交付仓库内的原生 paste/readback/send driver，负例矩阵原列为 [ZP-2026-0023.2](../../tasks/invalid/ZP-2026-0023.2-macos-native-unicode-input-negative-matrix.md)（2026-12-08 已随父任务关闭并退役旧基建，桌面 E2E 改用跨平台 WebView 门禁），键盘 / IME 路径未覆盖。

## 已有记录与覆盖边界

- 唯一历史记录是 [2026-10-09 真实供应商页面联调](./zpet-live-provider-page-chat-experiment-2026-10-09.md#过程中的额外现象)：只写了中文测试词存在丢字，因此改用 ASCII；没有保存原词、期望 / 实际值、AX API、工具版本或原始事件日志。
- 本轮进一步只读追溯原实验会话：输入动作是 `cua_repl` 的原生 app `typeText`，文本包含中文指令及 `DeepSeek`、`2+2`、`OpenCode Go`。隔离应用历史中的对应用户消息仅剩这些 ASCII 片段，能核对“中文在输入 / 发送前已丢失”的现象；原会话接口没有返回当时完整 AX 快照，因此不能重建事件级证据。
- [ZP-2026-0023.1](../../tasks/done/ZP-2026-0023.1-macos-native-unicode-input-e2e.md) 当时实现仓库内 AX / paste / readback / click driver，2026-10-11 通过 5 轮真实桌面粘贴闭环；[ZP-2026-0023.2](../../tasks/invalid/ZP-2026-0023.2-macos-native-unicode-input-negative-matrix.md) 与父任务已于 2026-12-08 移入 `invalid/` 并退役旧脚本。
- 现有 AI release E2E 明确把操作系统 Accessibility 层输入列为 `notCovered`（[ops/run-ai-release-e2e.mjs](../../../ops/run-ai-release-e2e.mjs)）；其 connection-entry 场景直接写 DOM composer 并派发 `input`，不能验证原生 Unicode 注入。
- 仓库没有已提交的 AX / `osascript` / `CGEvent` 输入实现或复现脚本。

## 2026-10-10 隔离复现

环境：沿用 2026-10-09 的 macOS WebView debug bundle `z-pet Dev` 0.1.0，identifier 为 `com.qzq.zpet.agent.53441d718b`，可执行文件修改时间为 `2026-10-09T13:11:43+0800`，SHA-256 为 `5205448751a03498b2432e3ab526d0e7fb8fad0648b954fe32282f35f0441365`。通过 `cua_repl` 绑定 `z-pet Chat` 原生窗口；只在本地隔离应用测试草稿，不发送消息、不读取或修改凭据。本轮未重新构建当前源码。

| 方法 | 输入 | 输入后 AX 观察 |
| --- | --- | --- |
| `typeText` | `中文输入测试：春风得意` | 文本框仍为空；AX 树只有 `[text entry area]`，没有可见草稿 |
| `typeText` | `ASCII-check-123` | 完整读回 `ASCII-check-123`，发送按钮变为可用 |
| `paste` | `中文输入测试：春风得意` | 完整读回同一 Unicode 串，发送按钮变为可用 |

这次各一次的 `typeText` 对照，加两次完整中文粘贴读回，复现了“ASCII 注入可用、中文直接注入失败、粘贴路径可用”的差异。它还没有证明所有 macOS 版本、所有 CUA 实现都相同，也没有证明 CUA 内部具体调用的是哪一个 Apple API。

## 根因判断

Apple 的 Quartz 键盘事件 API 允许附带 Unicode 字符串，但官方同时说明目标 framework 可能忽略该字符串，改按 virtual keycode 和事件状态自行翻译；`CGCharCode` 也不是通用 UTF-16 字符。若 `typeText` 走键盘事件或类似 `AXUIElementPostKeyboardEvent` 的 keycode 路径，ASCII 可以映射，中文需要输入法 / marked-text 流程，因而可能被忽略或丢失。

这仍是高可信的 driver 层解释，不是已确认的 CUA 内部实现。若 driver 改用 `AXUIElementSetAttributeValue(kAXValueAttribute)`，则应记录 `AXUIElementIsAttributeSettable`、`SetAttributeValue` 返回的 `AXError`，以及随后读回的 `kAXValueAttribute`，以区分调用失败、Unicode 被目标 WebView 覆盖和纯键盘注入失败。

另有一个尚未证实的应用层竞态：composer 草稿在 DOM `input` 事件中同步到 `draftText`，而 readiness / focus 变化可能触发完整 `render()` 并重建 textarea。若某种 AX 直接设值不派发 `input`，或注入期间发生重绘，旧 `draftText` 可能覆盖当前 DOM 值。当前没有证据证明这就是本次现象；发送前同时读取 AX 值与 DOM `value` 才能判定。

## 0023 应补的验收

2026-10-10 用户确认先交付受控粘贴与逐字读回的最小链路，已登记为 [ZP-2026-0023.1](../../tasks/done/ZP-2026-0023.1-macos-native-unicode-input-e2e.md)。仓库实现已落地；负例矩阵原由 [ZP-2026-0023.2](../../tasks/invalid/ZP-2026-0023.2-macos-native-unicode-input-negative-matrix.md) 延期承接（2026-12-08 已随父任务关闭），键盘 / IME 路径与完整 Harness 未继续推进。

正式 driver 应把输入完整性作为结构化事实，而不是依赖截图或模型回复：

1. 每次注入记录方法（AX value / keyboard event / paste）、目标 role / name、expected Unicode scalars、AX readback 和最终 DOM `value`。
2. 至少比较 direct AX value、keyboard `typeText`、clipboard paste；注入后立即读回，报告缺失字符和 `AXError`。
3. 分离“AX 读回就缺字”和“AX 读回完整但发送 / 持久化缺字”两类失败；后者再检查 `input` 事件、focus / readiness 重绘和 textarea 节点是否更换。
4. preflight 记录 Accessibility trust / event-post 权限；driver 等待 role / name 目标稳定并使用有界超时，不用固定长 sleep 掩盖竞态。

官方 API 依据：[CGEvent.keyboardSetUnicodeString](https://developer.apple.com/documentation/coregraphics/cgevent/keyboardsetunicodestring%28stringlength%3Aunicodestring%3A%29)、[CGCharCode](https://developer.apple.com/documentation/coregraphics/cgcharcode)、[AXUIElementSetAttributeValue](https://developer.apple.com/documentation/applicationservices/1460434-axuielementsetattributevalue)、[kAXValueAttribute](https://developer.apple.com/documentation/applicationservices/kaxvalueattribute)、[AXUIElementPostKeyboardEvent](https://developer.apple.com/documentation/applicationservices/1462057-axuielementpostkeyboardevent)。

## 2026-10-11 当前源码验收

`npm run ops:desktop-input-e2e -- --repeat 5 --timeout 30000` 在 macOS 27.0.1 arm64 上通过：ASCII、纯中文、混合文本、中文标点和 emoji / 非 BMP 共 25 个 case 全部原生粘贴读回成功；fixture 收到 25 次请求，SQLite 持久化 user 消息的 Unicode scalar 数和哈希逐项一致。构建成功，Accessibility / event-post 预检为 true，清理无残留。脱敏报告保存在 `local/e2e/desktop-input/2026-10-11T04-56-26-524Z-53738/report.json`；`typeText` / IME / marked-text 和负例矩阵不计入本轮通过。
