ID: ZP-2026-0085
Kind: feature
Priority: P1
Title: Windows 定制顶栏与一体化工具窗口
Owner: qzq
Created: 2026-09-28
Updated: 2026-09-28
Scope: windows-window-chrome
Source: 用户提供 Codex 与 OpenBitFun 截图并明确选择定制窗口
Related: docs/tasks/done/ZP-2026-0084-windows-window-chrome-refactor.md

# Windows 定制顶栏与一体化工具窗口

## 决策与范围

用户明确否定上一版保留 Windows 原生标题栏的视觉方案，要求应用自身绘制、与页面融合的窗口外观。本任务替代 ZP-2026-0084 的视觉方向，沿用已有平台策略、侧栏行为与研究结果；旧完成任务保留作历史。

Windows 工具窗口统一为 40px 应用顶栏，左侧放导航 / 新建 / 页面工具，右侧为宽 46px 的最小化、最大化 / 还原、关闭；保持项目灰白与青绿配色。macOS 保留交通灯布局，其他系统保持已有原生框。桌宠主窗口、快捷输入、缩放编辑器不纳入工具窗口顶栏。

## 实现

- `src/shell/window-chrome-policy.ts` 与 Rust `ToolWindowKind` 同步 Windows `decorations: false`；保留原生阴影、边缘 resize，取消 Windows 可调整工具窗口的最大尺寸约束，初始紧凑尺寸计算不变。
- `src/shell/windows-window-chrome.ts` 独立挂载到页面 root 外，避免聊天 / 控制台重渲染替换系统按钮。真实窗口状态决定最大化 / 还原图标与失焦样式，命令失败记诊断、允许重试，清理包含延迟注册的事件监听。
- 最小化 / 最大化 / 关闭直接调用当前 Tauri window；关闭使用 `close()`，保留 handoff 与关闭请求处理。拖动 / 双击最大化交给 Tauri 的 drag-region 脚本，避免重复执行。
- `src/styles/window-chrome.css` 统一页面剩余高度及右侧 138px 安全区；聊天 / 控制台原 DOM 控件提升到同一行，蓝图工具栏保留原 slot，窄窗口展开抽屉时隐藏蓝图工具。空间的标题与更多菜单融入顶栏，去掉重复关闭按钮；异闻簿 / 图库预览适配剩余高度。
- 浏览器默认仍为开发内容页；DEV 下追加 `windowChrome=windows` 可看定制顶栏，原生按钮禁用，不伪造窗口操作结果。

## 权限范围、风险与回滚

用户是本次定制窗口方向的决策人。新增 `src-tauri/capabilities/windows-tool-chrome.json` 仅对 Windows 六个工具 label（chat、console、story、assistant-space、gallery-preview、lab）授予 minimize、toggle-maximize、is-maximized、is-focused；不扩展网络、文件、远程页面或主桌宠权限，沿用既有关闭 / 拖动权限。作用仅为操作自身工具窗口；权限精确范围由 `src/tauri-capabilities.test.ts` 约束。按仓库治理，PR 须明确这一权限变更，由维护者人工确认后合并；本任务不自行合并或发布。

最大化悬停 Snap Layout 菜单需要 Win32 `HTMAXBUTTON`，当前没有实现该原生命中区，因此不宣称支持悬停菜单。Tauri 原生拖拽 / 双击最大化、Win+Z、拖拽吸附及多屏 DPI 应分别验收。依据：[Tauri 窗口定制](https://tauri.app/learn/window-customization/)、[Microsoft Snap Layout](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/ui/apply-snap-layout-menu)；本机依赖版本为 Tauri 2.10.3、Tao 0.34.8、Wry 0.54.4。

若出现关键窗口操作回归，整体回滚本次平台策略、共享顶栏、样式和专用 capability，使 Windows 恢复上一版原生装饰；不能只恢复 decorations 而保留自绘 caption，避免双标题栏。

## 自动验证

- `npm test -- --maxWorkers=4 --minWorkers=1`：277 个测试文件、3156 项测试通过，10 项跳过。包含窗口策略、原生命令端口、最大化 / 失焦状态竞争、错误重试、监听释放和窄聊天抽屉交互。
- `npm run build`：通过，含 TypeScript 与 Vite。
- `cargo check --lib`、`cargo build --bin z-pet --no-default-features`：Windows 通过。
- Rust 聚焦测试仍被既有 `commands/preferences/tests.rs:415` 无条件 Unix symlink 导入阻断，另见 ZP-2026-0009；未修改无关测试。
- `npm run check:submodules`：被任务开始前已有的 `tools/z-pet-tool` 指针变更阻断，该指针未纳入本任务。
- 文档检查与最终 diff 检查在收尾时执行，结果见下方收尾记录。

## 浏览器视觉与交互证据

2026-09-28，Windows Chrome 154、Vite `http://127.0.0.1:1420/`，所有 Windows 入口追加 `windowChrome=windows`。截图与 CDP 指标在本机临时目录，不提交 Git；以下入口和度量可复现。

| 入口 | viewport / DPR | 观察结果 |
| --- | --- | --- |
| `?view=chat&chatLayout=rail-stage` | 1100×760、820×620、560×420 / 1 | 顶栏 y=0、高 40，按钮右对齐；折叠 / 新建 x=12，侧栏展开不覆盖顶部按钮；再次点击关闭、Escape 与焦点返回通过 |
| `?view=console-smoke&scenario=ai-list` | 同上 | 导航固定在顶栏，设置内容从 y=40 开始，无额外空白行；窄窗口抽屉、遮罩和 Escape 焦点恢复通过 |
| `?view=console&section=blueprint` | 同上 | 收起侧栏时工具栏从 x=56 到 width−146，避开导航与 caption；展开抽屉时工具栏隐藏、主画布浮层位于遮罩下 |
| `?view=story` | 同上 | 原标题占位取消，内容使用剩余高度，封面 / 正文与主操作正常 |
| `?view=assistant-space&suiteId=qa&companionName=QA&assistantFixture=files` | 同上 | 标题与更多菜单合并到顶栏，文件列表从下方开始，无双关闭入口；列表独立滚动 |
| `?view=gallery-preview&src=%2Fsrc%2Fassets%2Fpet-feedback-greeting.webp&title=QA` | 同上 | 图像成功加载，预览与详情从 y=40 开始，详情可滚动，窗口按钮完整 |

上述入口 document / body scrollWidth 均等于 viewport（1100、820、560），caption 总宽 138、单按钮 46px，无意外横向溢出。聊天 / 设置主容器 scrollWidth = clientWidth。补充检查 Windows classic 三栏 820×620、聊天 DPR 1.25、蓝图 DPR 1.5；macOS 聊天 / 设置 / 蓝图浏览器 CSS 在 1100×760 保留交通灯安全区且无自绘 caption。图片检查只计实际 src；蓝图预览的隐藏空 src 占位不计资源失败。

只读集成复查发现 standalone playground 仍残留 40px 顶部 padding，已修正真实 stage 选择器和旧的 84px 交通灯偏移。`?view=playground&frame=standalone&demo=action-orchestration-workflow&windowChrome=windows` 在三个尺寸下 stage.y=40、paddingTop=0、返回入口 x=12，无第二层空白；最终 CSS 的 Vite 构建通过。空间更多菜单在 560×420 的 rect 为 (244,40,162,66)，真实命中刷新按钮，不被裁切或覆盖。

## 原生验收

2026-09-28，在现有 WebView 开发实例中，经主桌宠正常菜单打开聊天 / 控制台，使用 UIAutomation 调用真实 caption 按钮、Windows 鼠标输入和 Win32 窗口指标确认。环境为 200% 缩放（GetDpiForWindow=192），显示器物理分辨率 3072×1920、工作区 3072×1824。未修改用户偏好，完成后关闭测试工具窗口并恢复桌宠，保留原开发进程。

| 检查 | 结果 |
| --- | --- |
| 单一定制顶栏 | Chat / Console 的 client 顶部距窗口外框仅 2 physical px，截图只有应用顶栏，无额外系统标题栏；UIA 可识别最小化 / 最大化 / 关闭 |
| 聊天最小化 | 点击 caption 后 `IsIconic=true`，恢复后继续操作 |
| 聊天最大化 / 还原 | 最大化后 `IsZoomed=true`，client=3072×1824、原点=(0,0)，填满工作区；按钮名称变“还原”，点击后恢复 client=2080×1280 及原位置 |
| 顶栏拖动 | 实际鼠标拖拽使外框从 (496,272,2602,1567) 移到 (596,332,2702,1627)，尺寸不变 |
| 双击最大化 | 顶栏空白处真实双击后 `IsZoomed=true`，无重复 toggle 导致还原 |
| 边缘 resize | 右边缘 `WM_NCHITTEST=HTRIGHT (11)`，实际拖动宽度增加 80 physical px；之后恢复初始位置 / 尺寸 |
| 聊天关闭 / handoff | 点击 caption 关闭后 chat 窗口数=0，主桌宠重新可见 |
| 控制台 | 正常菜单打开，原生顶栏消失、导航 / caption 可识别；最大化至3072×1824、还原至2360×1440，关闭后 console 窗口数=0，主桌宠仍可见 |

未实测多显示器间 DPI 切换、Alt+Space、Win+Z、屏幕边缘 Snap 和 macOS 原生壳；这些不计为已通过。自绘最大化悬停菜单明确未实现。普通截图与 JSON 仅保留本机临时目录，持久证据为本节操作、窗口指标和代码 / 测试。

## 长期结论

已同步 [Host Shell](../../architecture/host-shell-windowing.done.md)、[聊天规范](../../design/chat-window-ui-design.md)、[控制台规范](../../design/control-console-ui-design.md)；[调研报告](../../material/reports/windows-window-chrome-refactor-research-2026-09-27.md) 明示旧建议已被用户新方向取代。

## 收尾记录

2026-09-28：实现、只读集成复查、浏览器布局和 Windows 基础窗口行为验收完成；`npm run docs:index`、`npm run docs:check`、`git diff --check` 通过。自绘悬停分屏菜单及未覆盖的系统行为明确保留边界。当前 `dev` 分支提交本任务代码与文档，既有子模块指针变更不随本次提交。
