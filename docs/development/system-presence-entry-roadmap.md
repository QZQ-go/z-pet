# System Presence Entry Roadmap

> 类型：development task plan
> 创建日期：2026-06-02
> 状态：feature complete; packaging polish deferred
> 关联背景：主桌宠窗口右键菜单只在桌宠可见且可交互时可靠；聊天窗口 companion stage、独立设置窗口和用户主动隐藏桌宠都会让用户缺少稳定的恢复入口。

## 背景

`z-pet` 当前已经有两个贴近桌宠语境的控制入口：

- 主桌宠窗口上的右键菜单；
- 聊天窗口右侧 companion stage，未来可以补一个局部菜单或轻量操作按钮。

这两个入口都服务“我正在看见并操作桌宠”的场景。但桌宠应用还有一类更基础的场景：用户短暂隐藏桌宠、聊天窗口被其他窗口遮住、AI 设置 / 控制台浮到前面、或主窗口 handoff 到聊天 companion stage 后，用户仍然需要从操作系统层面找回应用。

因此本路线新增一个系统级常驻入口：

- macOS：菜单栏状态图标；
- Windows：系统托盘图标。

该入口不是第二个控制台，也不是把主桌宠右键菜单原样复制到系统托盘。它的职责是提供跨窗口、跨遮挡、跨隐藏状态的“找回控制权”能力。

## 目标

- 用户可以短暂隐藏桌宠，并通过系统级常驻入口重新显示。
- 用户可以从系统级常驻入口打开聊天、控制台 / 设置、AI 设置。
- 用户可以从系统级常驻入口退出应用。
- 主桌宠右键菜单、聊天 companion stage 局部入口和系统级入口职责清晰，不互相吞并。
- 隐藏 / 显示逻辑不破坏当前聊天 handoff：聊天窗口 companion stage 可用时，主桌宠仍可按现有规则隐藏；用户显式“显示桌宠”时应能恢复主窗口。
- 跨平台行为在 macOS 和 Windows 上都有实机 smoke 验收。

## 非目标

- 不做完整后台服务、自动启动或登录项管理。
- 不做多宠物、多实例或跨设备状态同步。
- 不在托盘菜单里承载复杂设置表单、provider 配置、模型切换或动作编辑。
- 不改变当前控制台作为长期 authoring / 设置表面的定位。
- 不把聊天窗口右侧 companion stage 升级成完整控制台。
- 第一阶段不做托盘图标状态动画；是否表达“隐藏 / 显示 / AI 回复中”等状态后续再评估。

## 产品定位

系统级常驻入口应被定义为 `Recovery Surface`：

- 它解决“我现在看不到桌宠，但我想找回它”的问题；
- 它承接少量全局动作；
- 它不替代桌宠本体附近的右键菜单；
- 它不替代控制台 / AI 设置窗口。

推荐一级菜单动作：

1. `显示桌宠` / `隐藏桌宠`
2. `打开聊天`
3. `打开控制台`
4. `打开 AI 设置`
5. 分隔线
6. `退出 z-pet`

菜单文案后续可根据中文界面统一调整，但动作集合应保持短、小、可立即执行。

## 架构方向

### Host Shell

系统级常驻入口属于 Host Shell / Windowing 边界。实现应优先放在 Rust / Tauri setup 附近，而不是由任意前端组件临时创建。

当前 `src-tauri/Cargo.toml` 中 `tauri` 尚未开启 `tray-icon` feature。Tauri v2 官方文档要求使用 tray API 时开启 `tray-icon` feature，并可通过 Rust `TrayIconBuilder` 或 JavaScript `TrayIcon` 创建菜单栏 / 托盘图标。当前项目更适合先走 Rust 侧：

- 生命周期跟随应用进程，不依赖某个 WebView 是否已经加载；
- 可直接处理 `main`、`pet-chat`、`pet-console` 等窗口的 show / hide / focus；
- `退出应用` 可以复用已有 `exit_app` 语义或 Rust app handle 退出。

参考：

- Tauri System Tray 文档：<https://v2.tauri.app/learn/system-tray/>
- Tauri Window Menu 文档：<https://v2.tauri.app/learn/window-menu/>

### Control Surface

控制面只表达用户意图：

- `hide-main-pet`
- `show-main-pet`
- `open-chat`
- `open-console`
- `open-ai-settings`
- `exit-app`

这些意图可以来自主桌宠右键菜单、聊天 stage 局部入口或系统级常驻入口，但执行时应复用同一组窗口控制 helper，避免三个入口各自拼窗口逻辑。

### Windowing

需要新增或明确几个窗口操作 helper：

- 显示并聚焦主桌宠窗口；
- 隐藏主桌宠窗口；
- 打开 / 聚焦 `pet-chat`；
- 打开 / 聚焦 `pet-console`；
- 打开 / 聚焦 `pet-console?section=ai`；
- 退出应用。

如果 Rust 侧直接打开前端窗口，应与 `src/shell/pet-console-window.ts`、`src/shell/pet-chat-window.ts` 的 label、URL、尺寸策略保持一致。若最终决定仍由前端创建窗口，则系统级菜单事件需要安全地投递给一个已存在的 WebView，且必须处理主窗口隐藏 / 未加载时的失败恢复。

这里需要在 Wave 1 开始前明确一项实现决策：

- **Rust native window factory**：在 Rust 侧新增稳定 helper 创建 / 聚焦 `pet-chat` 与 `pet-console`，并复制当前前端窗口 label、URL、尺寸、装饰和 AI section 路由策略；
- **WebView command bridge**：Rust tray 只发出高层意图事件，由一个稳定 WebView 执行现有前端 helper。

如果选择 `WebView command bridge`，必须证明主窗口隐藏、尚未完成首屏加载或已经 handoff 到聊天 stage 时，系统级入口仍有可靠承接者。否则本路线应优先选择 Rust native window factory，避免 recovery surface 反过来依赖一个可能正不可见的窗口。

### 应用常驻语义

系统级常驻入口引入后，需要明确“窗口关闭”和“应用退出”的区别：

- 关闭 `pet-chat`、`pet-console`、AI 设置所在控制台窗口或其他工具窗口，不应默认退出应用进程；
- 主桌宠窗口被隐藏时，应用仍应通过菜单栏 / 系统托盘保持可找回；
- 真正退出应来自系统级菜单 `退出 z-pet`、主桌宠右键菜单退出动作或其它显式 quit 入口；
- macOS 与 Windows 的 close / quit 行为可以有平台细节差异，但用户结果应一致：最后一个工具窗口关闭后，系统级入口仍可打开聊天、控制台、显示桌宠或退出。

## Wave 0：入口职责与文档对齐

状态：done。

目标：

- 把系统级入口作为 `Recovery Surface` 写入长期边界。
- 明确主桌宠右键菜单、聊天 companion stage 局部入口、系统级常驻入口三者的职责。
- 确认菜单动作集合和命名。

建议改动：

- 更新 `docs/architecture/host-shell-windowing.done.md`，补充系统托盘 / 菜单栏入口属于 Host Shell。
- 更新 `docs/architecture/state/control-surface.done.md`，补充系统级入口属于控制意图来源之一，但不拥有偏好设置或运行时状态。
- 如聊天 companion stage 新增局部菜单，更新 `docs/design/chat-window-ui-design.md` 或新增对应小节。

验收：

- [x] 长期文档中能回答“为什么需要系统级入口”。
- [x] 长期文档中能回答“系统级入口和桌宠右键菜单有什么区别”。
- [x] 后续实现者不需要从历史对话里恢复产品决策。

完成记录：

- `docs/architecture/host-shell-windowing.done.md` 已把系统菜单栏 / 托盘入口定义为 Host Shell 的 recovery surface，并明确优先采用 Rust native window helper，而不是 WebView command bridge。
- `docs/architecture/state/control-surface.done.md` 已把系统级入口定义为控制意图来源之一，同时明确它不拥有偏好设置、AI provider 配置、动作编辑或套组事实。
- `docs/design/context-menu-ui-design.md` 已明确主桌宠右键菜单和系统级原生菜单不是同一个 UI primitive，前者服务贴身上下文动作，后者服务全局找回控制权。

## Wave 1：最小系统级常驻入口

状态：implemented; macOS dev smoke done; Windows smoke pending。

目标：

- 在 macOS / Windows 上创建常驻图标。
- 提供最小菜单：显示 / 隐藏桌宠、打开聊天、打开控制台、打开 AI 设置、退出。
- 不引入复杂动态状态或前端新 UI。
- 明确并实现最小用户可见性意图，至少能区分用户显式隐藏和普通显示。

建议改动：

- `src-tauri/Cargo.toml`：为 `tauri` 开启 `tray-icon` feature。
- `src-tauri/src/lib.rs` 或新模块 `src-tauri/src/platform/tray.rs`：在 setup 中注册 tray icon 和 menu。
- Rust 侧抽出 menu item id 常量，避免硬编码散落。
- 菜单 item id 与用户可见文案分离；例如稳定 id 使用 `show-pet` / `hide-pet`，中文 label 后续可统一调整。
- 复用当前 bundle icon；如 macOS 菜单栏观感不佳，再补 template icon 资产。
- 在进入托盘实现前，先确认本路线采用 Rust native window factory 还是 WebView command bridge；若采用 Rust 侧创建窗口，需要把前端现有窗口策略迁移或抽成可对照的 Rust helper。
- 引入最小 shell 可见性 reason：`visible`、`hidden-by-user`、`hidden-by-chat-handoff`。
- 用户通过系统级入口 `隐藏桌宠` 时写入 `hidden-by-user`；用户通过系统级入口 `显示桌宠` 时清除旧 handoff 隐藏意图并写回 `visible`。
- 菜单事件处理：
  - `show-pet`：show + focus `main`，必要时 restore always-on-top；
  - `hide-pet`：hide `main`；
  - `open-chat`：打开 / 聚焦 `pet-chat`；
  - `open-console`：打开 / 聚焦 `pet-console`；
  - `open-ai-settings`：打开 / 聚焦 `pet-console` 并进入 AI section；
  - `quit`：退出应用。

验收：

- [x] `npm run tauri dev` 下 macOS 菜单栏出现 z-pet 入口。
- [ ] Windows 开发 / 打包 smoke 下系统托盘出现 z-pet 入口。
- [x] 隐藏桌宠后可以通过常驻入口显示回来。
- [x] 桌宠隐藏时仍能打开聊天、控制台和 AI 设置。
- [x] 主窗口隐藏 / 尚未完成首屏显示时，系统级入口仍能打开聊天和控制台。
- [x] 用户通过系统级入口隐藏桌宠后，聊天 handoff 关闭恢复不会违背 `hidden-by-user`。
- [x] 关闭最后一个工具窗口后，应用进程仍保持可由系统级入口找回或退出。
- [x] 退出动作能真正结束应用进程。
- [x] `npm run build` 通过。
- [x] `cargo test --manifest-path src-tauri/Cargo.toml` 通过。

完成记录：

- 已选择 Rust native window factory 路线；`src-tauri/src/platform/windowing.rs` 对齐 `pet-chat` / `pet-console` 的 label、入口 view、尺寸、overlay titlebar、hidden title、traffic light position 和 focus 策略。
- `src-tauri/src/platform/tray.rs` 已注册系统菜单栏 / 托盘原生菜单，稳定 id 为 `show-pet`、`hide-pet`、`open-chat`、`open-console`、`open-ai-settings` 和 `quit`。
- `src-tauri/src/commands/presence.rs` 与 `src/shell/pet-visibility-reason.ts` 已提供 shell 可见性 reason 共享通道；`src/shell/pet-chat-handoff.ts` 在 handoff 隐藏与恢复路径尊重 `hidden-by-user`。
- 自动验证：`npm run build`、`cargo test --manifest-path src-tauri/Cargo.toml --lib`、`npx vitest run src/shell/pet-chat-handoff.test.ts src/shell/pet-chat-window.test.ts src/shell/pet-console-window.test.ts src/tauri-capabilities.test.ts` 已通过。macOS / Windows 实机 smoke 仍需后续人工确认。
- macOS dev smoke（2026-06-03）：`npm run tauri dev` 下已确认菜单栏入口存在，显示 / 隐藏主桌宠、打开聊天、打开控制台、打开 AI 设置、关闭最后一个工具窗口后继续恢复、以及 `退出 z-pet` 结束进程均可用；退出后 `z-pet` / Vite dev server 进程结束，`1420` 端口释放。

## Wave 2：隐藏 / 显示状态与 handoff 深化

状态：implemented；macOS dev smoke done；Windows smoke pending。

目标：

- 在 Wave 1 最小 reason 基础上，完善聊天 handoff、诊断和跨窗口共享细节。
- 避免更多边缘竞态：用户显式隐藏后，聊天窗口关闭又自动把桌宠弹回来。
- 避免用户显式显示后，旧 handoff 状态继续把主窗口隐藏。

建议改动：

- 完善主桌宠可见性的 shell 层 reason：`visible`、`hidden-by-user`、`hidden-by-chat-handoff`。
- 检查 `src/shell/pet-chat-handoff.ts` 与 Rust tray action 的交互边界。
- 如果 reason 需要跨 WebView 共享，优先放在 shell / Tauri app state，而不是某个窗口 local state。
- 将用户显式动作写入低敏 local diagnostics，方便排查“桌宠不见了”的反馈。
- 检查 ready timeout、stage failed、stage closing、chat window destroyed / error 等恢复路径是否都尊重 `hidden-by-user`。

验收：

- [x] 用户通过托盘隐藏桌宠后，关闭聊天窗口不会违背用户意图自动显示主桌宠。
- [x] 用户通过托盘显示桌宠后，主窗口恢复到最近安全坐标。
- [x] 聊天 companion stage ready / failed / timeout 的原有恢复策略不回退。
- [x] 相关 handoff 单元测试覆盖 `hidden-by-user` 与 `hidden-by-chat-handoff` 的差异。

阶段记录（2026-06-03）：

- `PetVisibilityState` 常驻在 Tauri app state 中，供 tray action、native command 与聊天 handoff 跨 WebView 共享。
- `show-pet` / `hide-pet` 会分别写入 `visible` / `hidden-by-user`，并记录 `system-presence-visibility` 低敏 local diagnostics。
- 聊天 handoff 在隐藏主桌宠前写入 `hidden-by-chat-handoff`，恢复时若检测到 `hidden-by-user` 就不自动显示主窗口；ready、failed、timeout、stage closing、chat destroyed 与 listener error 路径均沿用同一恢复判断。
- 系统级入口打开或聚焦聊天窗口时，Rust native window helper 会带 `handoffId` 进入 / 请求 companion stage，并监听 ready / failed / closing / destroyed 事件；窗口创建或请求投递失败时会清理已注册 listener。
- macOS dev smoke 已确认用户通过系统入口隐藏桌宠后，关闭聊天窗口不会让主桌宠违背 `hidden-by-user` 自动弹回；再次通过系统入口显示桌宠可恢复。
- `src/shell/pet-chat-handoff.test.ts` 覆盖 `hidden-by-user` 与 `hidden-by-chat-handoff` 恢复差异；`src-tauri/src/platform/windowing.rs` 覆盖用户显隐诊断 payload。

## Wave 3：聊天 companion stage 局部入口

状态：implemented；macOS dev smoke done；Windows smoke pending。

目标：

- 在聊天窗口右侧桌宠 stage 提供就近控制入口。
- 该入口只提供少量与当前聊天场景相关的动作，不替代系统级入口。

建议改动：

- 在 `src/chat/pet-chat-app.ts` 的 companion stage 区域增加克制的局部菜单触发器，或支持 stage contextmenu。
- 菜单动作建议：
  - `打开 AI 设置`
  - `打开控制台`
  - `显示桌宠`
- 复用现有 `.pet-context-menu` 视觉 primitive，避免新增一套菜单风格。
- 该视觉复用只适用于聊天窗口内的 Web UI 菜单；系统级菜单栏 / 托盘菜单是原生菜单，不受 `.pet-context-menu` CSS primitive 约束。
- 确认小窗口 / 窄布局下菜单不会遮挡 composer 或消息区。

验收：

- [x] 在聊天窗口右侧 stage 可以打开 AI 设置。
- [x] AI 设置窗口遮挡聊天窗口后，仍可通过系统级常驻入口恢复控制。
- [x] 窄窗口下菜单定位完整可见。
- [x] 视觉符合 `docs/design/chat-window-ui-design.md` 的低噪音 companion surface。

阶段记录（2026-06-03）：

- `src/chat/pet-chat-app.ts` 在 companion stage 内增加局部菜单触发器，菜单动作限定为打开 AI 设置、打开控制台、显示桌宠。
- 菜单复用 `.pet-context-menu` primitive，并纳入聊天窗口现有 transient menu 关闭逻辑；打开 route / session 菜单时会收起 companion 菜单，点击外部、滚轮和 Escape 均可关闭。
- `show_main_pet_from_presence` 原生命令复用 Rust shell presence windowing helper，让聊天局部入口与 tray 的显示桌宠行为保持同一路径。
- `src/chat/pet-chat-app.test.ts` 覆盖 companion stage 局部菜单渲染、三个动作路由与 Escape 关闭。

## Wave 4：图标、打包与平台 polish

状态：deferred。

说明：当前路线先收口系统级入口的功能开发、自动验证和 macOS dev smoke；生产包 smoke、Windows 实机 smoke 与图标 polish 暂不纳入本轮完成范围，后续需要发布桌面包前再单独恢复。

目标：

- 让常驻图标在 macOS 菜单栏和 Windows tray 中都清晰可识别。
- 验证生产包行为，而不仅是 dev server。

建议改动：

- 评估是否需要新增小尺寸 tray 专用图标。
- macOS 可评估 template icon；Windows 优先使用清晰 ico。
- 检查 `src/package-scripts.test.ts` 覆盖的打包命令是否需要补充 tray smoke 说明。
- 在 README 或后续产品文档中补充“隐藏后从系统状态栏恢复”的用户说明。

验收：

- [ ] macOS 打包 app 中菜单栏入口存在，隐藏 / 显示 / 退出可用。
- [ ] Windows NSIS 包安装后托盘入口存在，隐藏 / 显示 / 退出可用。
- [ ] 图标在浅色 / 深色系统栏中可辨认。
- [ ] 生产包关闭最后一个工具窗口后，应用仍能通过常驻入口继续管理或退出。

## 测试与验证策略

自动化测试：

- Rust 单元测试覆盖 menu item id 到 shell presence action 的解析、action 到窗口 helper 的分派、`pet-console` AI section 路由和未知 menu id 的安全忽略。
- 如果 Rust 侧创建窗口，测试覆盖 `pet-chat` / `pet-console` 的 label、URL 和关键窗口配置；如果走 WebView command bridge，测试覆盖无可用承接窗口时的失败诊断或 fallback。
- 前端单元测试覆盖聊天 companion stage 局部菜单行为。
- handoff 单元测试覆盖 `hidden-by-user` 与 `hidden-by-chat-handoff` 的恢复差异。
- 现有 `src/tauri-capabilities.test.ts` 如涉及新增权限或窗口 label，需要同步更新。

人工 smoke：

- macOS：`npm run tauri dev`，验证菜单栏入口、隐藏 / 显示、打开聊天、打开控制台、打开 AI 设置、退出。
- Windows：至少在打包或 Windows dev 环境验证系统托盘入口。
- 聊天 handoff：打开聊天、等待 companion stage ready、隐藏主桌宠、关闭聊天、再用常驻入口显示。
- 最后窗口关闭：关闭聊天和控制台后，确认应用未退出，仍可从系统级入口恢复。
- 遮挡恢复：打开 AI 设置让它遮挡聊天，再从常驻入口打开控制台或显示桌宠。

## 长期文档回填

本路线落地后，需要同步：

- `docs/architecture/host-shell-windowing.done.md`：新增系统级常驻入口、tray feature、Rust setup / platform 模块、菜单事件与窗口 helper。
- `docs/architecture/state/control-surface.done.md`：新增系统级入口作为控制意图来源，并明确它不拥有偏好设置或运行时状态。
- `docs/design/context-menu-ui-design.md`：保留主桌宠右键菜单范围，不把系统托盘菜单混同为同一个组件。
- `docs/design/chat-window-ui-design.md`：如果新增 companion stage 局部入口，记录其布局与边界。
- `docs/architecture/overview.md`：如 Host Shell 代码地图新增 tray 模块，需要同步。

Wave 1-3 功能开发与长期文档回填完成后，本文可保留在 `docs/development/` 作为带 deferred 后续项的任务文档；待 Wave 4 恢复并完成生产包 / 跨平台验收后，再移入 `docs/development/done/`。

## 风险与注意事项

- **入口重复导致困惑。** 托盘菜单只做恢复和全局动作；桌宠右键菜单继续做贴身上下文动作。
- **隐藏原因混淆。** 必须区分用户主动隐藏和聊天 handoff 自动隐藏，否则很容易出现“我刚隐藏它，它又弹回来”的体验。
- **主窗口不可见时事件投递失败。** 若菜单动作依赖前端 WebView，必须处理主窗口隐藏、未加载或已销毁的情况；优先让 Rust 侧拥有最小窗口动作。
- **跨平台图标质量。** macOS 菜单栏和 Windows tray 对图标尺寸、透明度和深浅色适配要求不同，不能只看 dev 下 bundle icon 是否勉强能显示。
- **退出语义。** 关闭主窗口、隐藏主窗口和退出应用必须清楚区分；系统级入口里应提供明确退出动作。
