# Windows 窗体总体重构调研

日期：2026-09-27

范围：Windows 下的聊天窗口、控制台窗口、Tauri 窗体 chrome 与侧栏入口

状态：历史调研；2026-09-28 用户选择定制顶栏，原生标题栏建议已被取代（ZP-2026-0085）。

## 2026-09-28 方向修订

用户以 Codex 桌面版和 OpenBitFun 的 Windows 截图明确要求与页面融合的定制窗口。当前决策采用 Windows 无原生标题栏 + 40px 应用顶栏：左侧为导航 / 新建 / 页面工具，右侧为各宽 46px 的最小化、最大化 / 还原、关闭；保留 z-pet 自己的灰白与青绿视觉语言。macOS 继续原有交通灯布局。实现与证据见 [ZP-2026-0085](../../tasks/done/ZP-2026-0085-windows-custom-titlebar.md)，长期事实见 [Host Shell](../../architecture/host-shell-windowing.done.md)。

OpenBitFun 的 caption 尺寸与命中区、OpenCode 的平台策略分层仍可借鉴；不照搬品牌、React 组件或无关产品导航。Tauri 2.10.3 的 [定制窗口文档](https://tauri.app/learn/window-customization/) 与本机 Tao 0.34.8 源码确认无边框工具窗口仍可保留原生 resize、shadow、拖动及最大化路径。最大化悬停菜单需要额外原生命中区；[Microsoft 指导](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/ui/apply-snap-layout-menu) 指出自定义 Win32 caption 必须返回 `HTMAXBUTTON`。本次提供自绘按钮和基础窗口行为，明确保留这项差异，不能把 Win+Z / 拖拽吸附与悬停菜单混为一项。

以下是 2026-09-27 的调查与第一版建议，保留作取舍追溯，不再作为当前实现指令。

## 原结论（已被取代）

Windows 与 macOS 应使用两套窗口 chrome 策略：

- macOS 保留当前原生装饰、overlay titlebar、隐藏标题文字和交通灯安全区。
- Windows 保留原生标题栏、应用标题、最小化 / 最大化 / 关闭、拖动和系统窗口菜单。聊天和控制台的网页内容从原生标题栏下开始，不再把折叠侧栏和新建会话放在“交通灯旁边”的位置。
- Windows 的侧栏折叠、新建会话和控制台导航入口放到各自内容表面的 header / 内容工具行中。它们仍是窗口级操作，但不再伪装成系统标题栏控件。

首期不建议在 Windows 上使用 `decorations: false` 自绘三大窗口按钮。这样会把 Snap Layout、DPI、多屏坐标、Alt+Space 系统菜单、键盘与无障碍命中区域和最小化 / 最大化 / 关闭逻辑重新交给 z-pet 维护；现有架构文档也要求长期工具窗口保留普通工具窗口语义。

## 改造前的实现与根因

聊天窗口和控制台窗口的前端创建 helper 无条件传入 `decorations: true`、`titleBarStyle: "overlay"`、`hiddenTitle: true` 和 `trafficLightPosition`：

- `src/shell/pet-chat-window.ts`
- `src/shell/pet-console-window.ts`

Rust 侧 `src-tauri/src/platform/windowing.rs` 的 `apply_platform_tool_window_style` 只在 `target_os = "macos"` 下应用 overlay、隐藏标题和交通灯位置；Windows 分支是 no-op。因此 Windows 仍显示原生标题栏，但渲染层继续插入为 macOS 交通灯预留的网页工具栏。

聊天布局在 `src/chat/pet-chat-layout.ts` 的两个 variant 中都渲染左侧折叠按钮和加号；控制台由 `src/console/window-shell.ts` 渲染左上折叠导航按钮。对应的定位和安全区主要在 `src/styles/app-shell.css`、`src/styles/chat.css`、`src/styles/console.css`：

- 聊天 toolbar 使用 `left: 84px`、`top` 以 16px 为中心，聊天 shell 继续保留 `54px` 的 titlebar safe top。
- 控制台使用 44px 的首行和 14px 的 toolbar 起点；只有控制台存在 `#app[data-os="mac"]` 的特殊覆盖，聊天没有同等的 Windows / macOS 策略拆分。
- `.pet-shell-titlebar-drag-region` 在 Windows 原生标题栏下仍占据网页内容顶部，形成第二层空白 chrome。

`src/main.ts` 已经把 `resolvePlatformOs()` 的结果写入 `#app[data-os]`，因此不需要在各组件内重复解析 user agent。

## 外部项目与平台资料

### OpenCode

OpenCode 的 Electron 桌面壳把窗口策略放在 desktop host：Windows 使用 hidden titlebar 加原生 titlebar overlay，overlay 高度为 40px，并将右侧三枚原生 caption button 的宽度按 46px 计算；渲染层通过 `env(titlebar-area-width)` 预留安全区。其标题栏组件按 macOS / Windows / Linux 分支组织，Windows 的 sidebar toggle 和新建入口位于内容标题栏，而不是交通灯旁边。

- [desktop window creation](https://raw.githubusercontent.com/anomalyco/opencode/dev/packages/desktop/src/main/windows.ts)
- [platform-aware titlebar component](https://raw.githubusercontent.com/anomalyco/opencode/dev/packages/app/src/components/titlebar.tsx)

这证明了“平台 chrome 统一抽象、表面工具栏分别布局”是可行的；不应把 macOS 的左上安全区直接复制到 Windows。

### OpenBitFun

OpenBitFun 在 2026-09-06 合并的 Windows caption 修复中，为 Windows 单独增加 caption 分支：三枚按钮各占 46px、铺满标题栏高度、无圆角和边框，关闭按钮使用系统危险色 hover，Windows glyph 与 macOS glyph 分开；场景顶栏向右扩展，使关闭按钮触达窗口边缘。

- [PR #2829](https://github.com/GCWing/OpenBitFun/pull/2829/files)
- [WindowControls.tsx](https://raw.githubusercontent.com/GCWing/OpenBitFun/5498536/src/web-ui/src/app/components/WindowControls/WindowControls.tsx)

这里可借鉴的是 Windows caption 的命中区域、glyph 和右边缘处理，不能照搬 OpenBitFun 的 React 组件或品牌样式。

### ZCode 与 DeepSeek Harness Desktop

ZCode 的仓库把桌面 host、web 客户端和 CLI 分开（`packages/desktop`、`packages/web`、`apps/zcode-cli`）。公开 README 没有给出足够的标题栏实现细节，因此只能借鉴“窗口 chrome 属于 desktop host，而不是共享产品页面”的分层，不把 README 当作具体视觉证据。

- [ZCode repository](https://github.com/zai-org/ZCode)

DeepSeek Harness Desktop 的 Windows 说明强调为原生窗口控制区保留可拖拽标题栏安全区，并将菜单、托盘和窗口状态放到桌面壳层。它再次说明 Windows 的系统按钮区域应先被壳层占住，再安排网页内容。

- [DeepSeek Harness Desktop](https://github.com/agent-earth/deepseek-harness-desktop/blob/main/README.md)

### Tauri 与 Windows 官方指导

Tauri 的自绘标题栏示例要求关闭 decorations、自己实现最小化 / 最大化 / 关闭，并维护 drag region；它也提示 Windows 上如果不需要自定义交互，可以使用原生窗口行为与 drag region。Microsoft 的标题栏设计资料要求系统 caption buttons 始终可用，并指出自定义标题栏若没有正确处理最大化命中区域，Windows 11 Snap Layout 可能消失。

- [Tauri Window Customization](https://tauri.app/learn/window-customization/)
- [Microsoft Title bar design](https://learn.microsoft.com/en-us/windows/apps/design/basics/titlebar-design)
- [Microsoft Snap Layout guidance](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/ui/apply-snap-layout-menu)

## 推荐方案

### 1. 先建立 WindowChromePolicy

前端窗口 helper 通过统一策略层选择平台参数；renderer 继续消费 `#app[data-os]`，Rust `ToolWindowKind` 沿用现有 target 平台分支。两端遵守一致的窗口合同：

| 平台 | 原生窗口 | 网页 chrome | 内容首行 |
| --- | --- | --- | --- |
| macOS | `decorations: true` | overlay、hidden title、traffic light safe area | 继续保留现有交通灯旁的窗口级 toolbar |
| Windows | `decorations: true` | 原生标题栏、可见标题、系统 caption buttons；不设置 macOS overlay 参数 | 从原生标题栏下开始，窗口级入口进入内容 header |
| Linux / browser | 维持现有 fallback | 不假设交通灯位置 | 使用普通内容 header |

前端策略不应让组件重复读取 `navigator.platform`；直接消费 `#app[data-os]` 或由 bootstrap 注入的策略快照。Rust 侧继续保留窗口尺寸与标签的单一事实源，平台样式只在对应 target 下应用。

### 2. Windows 聊天窗口

- 原生标题栏显示 `z-pet Chat` 和 Windows 系统按钮。
- 移除网页内容顶部的“折叠侧栏 + 加号”浮动组合，不再使用 84px 的交通灯偏移。
- 在聊天主内容 header 放置带文字的“侧栏 / 新对话”按钮，沿用现有 primitive、事件和 ARIA；窄短窗口抽屉从 header 下方开始，始终保留折叠入口。
- 侧栏折叠后，主工作区从网页内容左边开始；展开入口位于内容 header，不回到原生标题栏左侧。
- `.pet-shell-titlebar-drag-region` 在 Windows 不占网页高度，也不覆盖内容控件；聊天 header 不应在 decorated Windows 窗口里被当作拖动区。
- rail-stage 的桌宠 / 聊天记录 Tab、composer、会话搜索和消息区保持现有产品边界，不借窗口重构扩成新的 Agent 控制台。

### 3. Windows 控制台

- 原生标题栏显示 `z-pet Control Console`，网页内容从标题栏下开始。
- 把 `renderConsoleWindowToolbar()` 的折叠导航入口迁移到主内容工具行；宽窗口按钮从导航列右侧开始，侧栏折叠后贴近内容左缘，窄窗口 overlay drawer 继续复用同一入口。
- 蓝图工具栏继续在网页内容第一行；不再为它额外让出 macOS 标题栏安全区。
- 继续保留当前 sidebar 的 overlay、inert、焦点回收和 `<=959px` 窄窗口行为；改变的是入口位置和首行 chrome，不改变导航语义。

### 4. 共享 CSS 与可访问性边界

- 将 `--pet-ui-shell-titlebar-safe-top`、toolbar left、controls height 拆成平台 token；Windows 内容安全区为 0，macOS 保持现值。
- 保留现有 `data-*` 和 ARIA 合同：sidebar collapsed、tablist、inert、焦点返回和快捷键不能因移动按钮而失效。
- 不在 `ui-primitives.css` 中增加业务窗口布局；可把平台窗口 chrome 放在 app shell / surface-specific CSS，窗口策略放在 shell 层。
- 不用 CSS 单纯 `display:none` 隐藏 Windows 控件后留下不可发现、不可键盘访问的功能；renderer 应按平台把入口放到正确的内容 header。

## 分阶段交付

1. **策略与契约**：定义前端 `WindowChromePolicy`，核对 Rust builder 的平台分支、尺寸和测试；补充 Windows chrome 的 architecture / design 事实。
2. **聊天迁移**：重排 rail header、折叠 / 新建入口和 content 首行；保留 rail-stage 行为、handoff、composer 和消息交互。
3. **控制台迁移**：重排内容导航工具行、窄窗口 drawer、蓝图 toolbar 首行；清理交通灯安全区，并隔离抽屉展开时的画布浮层。
4. **实机验收**：在 Windows 10 / 11 和 100% / 125% / 150% 缩放下验证标题栏、Snap Layout、Alt+Space、双击最大化、多屏移动、键盘焦点和关闭后的状态恢复；同时回归 macOS overlay。

## 验收标准

- Windows 聊天和控制台的左上角不再出现脱离标题栏语义的折叠图标 / 加号组合。
- Windows 原生标题栏标题、最小化、最大化、关闭、拖动、系统菜单和 Snap Layout 可用。
- 聊天窗口的侧栏折叠、新建对话和控制台导航仍可发现、可键盘操作，并且不覆盖消息、composer 或蓝图工具栏。
- `1100x760`、`820x620`、`560x420` 浏览器视口均无意外横向溢出；真实 Windows Tauri 窗口在高 DPI 下无点击偏移或首行重叠。
- macOS 的交通灯、overlay 安全区和既有聊天 / 控制台布局不回归。

## 风险与非目标

- 本提案不要求引入 Electron，也不复制 OpenCode / OpenBitFun 的运行时或 React 组件。
- 本提案不首期引入 Windows 完全自绘 caption buttons；如果未来必须统一跨平台自绘，应另立架构任务，先完成 Snap、DPI、无障碍和系统菜单验证。
- Windows native frame 的标题文字与 macOS hidden title 是有意的系统差异，不应为了跨平台像素一致而重新隐藏 Windows 标题。
