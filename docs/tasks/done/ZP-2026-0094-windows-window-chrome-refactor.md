ID: ZP-2026-0094
Kind: feature
Priority: P1
Title: Windows 窗体总体重构
Owner: qzq
Created: 2026-09-27
Updated: 2026-09-28
Scope: windows-window-chrome
Source: 用户截图与 Windows 窗体调研
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/material/reports/windows-window-chrome-refactor-research-2026-09-27.md

# Windows 窗体总体重构

## 当前交接摘要

已完成窗口 chrome、聊天 / 控制台入口和 OpenCode、OpenBitFun、ZCode、Tauri、Microsoft Windows titlebar 指导的调查，并按确认方案完成实现。Windows 保留原生标题栏和系统 caption buttons；聊天把侧栏折叠 / 新建对话放入内容 header，控制台把导航入口放入内容工具行；macOS 继续使用 overlay 交通灯策略。窗口 helper、独立 story / assistant-space 窗口、CSS、测试和设计 / 架构事实已同步。

## 实现结果

- 新增 `src/shell/window-chrome-policy.ts`，由聊天、控制台、异闻簿和助手空间窗口统一选择 macOS overlay 或 Windows 原生 decorated frame。
- Windows 聊天移除网页顶部拖动占位和交通灯偏移，内容 header 提供带文字的“侧栏 / 新对话”入口；窄短窗口的抽屉从 header 下方开始，再次点击能折叠，Escape 关闭并回收隐藏内容中的焦点。
- Windows 控制台移除 44px macOS 顶部假设，导航按钮带文本并位于主内容工具行；蓝图工具栏仍复用稳定 slot，侧栏 overlay / inert / 焦点行为不变。
- story / assistant-space 共享同一平台策略，Windows 不再保留空的 overlay 标题行。
- Rust 原生工具窗口样式继续由 `#[cfg(target_os = "macos")]` 保护，Windows 不会接收 overlay / hidden-title 参数。

## 目标

消除 Windows 下原生标题栏与 macOS 交通灯伴生控件叠加造成的双层 chrome，使聊天窗口和控制台窗口具备清晰的 Windows 窗口语义，同时保持既有聊天、控制台、焦点、缩放和桌宠 handoff 行为。

## 方案摘要

- 建立前端 helper 共用的 `WindowChromePolicy`，与 Rust 现有 target 平台分支保持一致。
- macOS：保留 overlay、hidden title、traffic light safe area。
- Windows：保留 `decorations: true` 原生标题栏和系统 caption buttons；取消网页层的 macOS 安全区假设。
- 聊天：把折叠会话栏、新建对话放入主内容 header。
- 控制台：把折叠导航放入 40px 内容工具行；蓝图工具栏在同一行避让导航按钮，抽屉展开时画布浮层处于遮罩之下。
- 维持 ARIA、inert、焦点回收、窄窗口 overlay 和现有尺寸合同。

## 验收标准

- Windows 聊天、控制台不再在左上原生标题栏下方显示孤立的折叠 / 加号组合。
- 原生标题栏、系统按钮、拖动、Snap Layout、Alt+Space、DPI 与多屏移动可用。
- 窗口级入口仍可发现、可键盘操作，且不覆盖消息、composer、蓝图工具栏。
- `1100x760`、`820x620`、`560x420` 视口和真实 Windows 高 DPI Tauri 运行态通过布局与交互验收。
- macOS overlay 交通灯和既有表面回归通过。

## 验收证据与验证记录

- `npm test -- --maxWorkers=4 --minWorkers=1`：276 个测试文件、3124 项测试通过，10 项跳过。先前默认并发运行曾出现 Pi hook 超时，另一次运行遇到长时间计时跳变；限制并发后的全量测试通过，未放宽测试超时。
- 新增 Windows / macOS 窗口参数回归，以及窄聊天窗口真实 pointerdown → click 顺序的抽屉关闭和 Escape 焦点回收回归。
- `npm run build`：通过（包含 TypeScript 类型检查和 Vite 构建）。
- `git diff --check`：通过。
- `npm run docs:index`、`npm run docs:check`：通过。
- `npm run check:submodules`：被本任务开始前已有的 `tools/z-pet-tool` 未提交指针变更阻断；该变更未纳入本任务。
- Rust 窗口聚焦测试命令无法编译测试 crate：现有 `src-tauri/src/commands/preferences/tests.rs` 第 415 行无条件引用 `std::os::unix::fs::symlink`，在 Windows 不可用。本任务未修改 Rust 代码。

### 浏览器视觉与交互记录（2026-09-28）

使用 Windows 本机 Chrome 154，访问 Vite `http://127.0.0.1:1420/` 的真实页面，设置 `#app[data-os="windows"]` 验证平台 CSS；浏览器不伪造 Tauri 系统标题栏。截图及 DOM 指标仅保留在本机临时目录，不提交 Git。

| 页面入口 | viewport / DPR | 宽度指标与结果 |
| --- | --- | --- |
| `?view=chat&chatLayout=rail-stage` | 1100×760、820×620、560×420 / 1 | document scrollWidth 分别为 1100、820、560；工作区 scrollWidth = clientWidth；侧栏 / 新对话可点击，窄窗口抽屉不遮住顶部入口，再次点击与 Escape 关闭通过 |
| `?view=console-smoke&scenario=ai-list` | 同上 | document 与主滚动容器均无横向溢出；展开、折叠、窄窗口遮罩、Escape 焦点返回通过 |
| `?view=console&section=blueprint` | 同上 | 导航按钮右侧为 90px，蓝图工具起点为 104px（侧栏收起时），无重叠；展开抽屉时画布浮层位于遮罩下；主容器宽度与滚动宽度一致 |
| `?view=story` | 同上 | 正文宽度分别为 1100、820、560，正文高度为 734、594、394；隐藏标题行后正文仍占满剩余空间，图片与主操作正常 |
| `?view=assistant-space&suiteId=qa&companionName=QA&assistantFixture=files` | 同上 | 文件列表、标题与窗口内关闭入口正常，无横向溢出 |

补充回归：Windows 聊天 DPR 1.25、蓝图 DPR 1.5；macOS 的聊天 / 控制台 / 蓝图 CSS 在 1100×760 下仍保留交通灯安全区，聊天 toggle 位于 x=84、y=4；Windows classic 三栏布局的顶部控件可换行，不侵入空间按钮。

验证边界：真实 Tauri 系统标题栏的 Snap Layout、Alt+Space、多屏移动及跨屏 DPI 尚未实机操作验收，macOS 原生壳也未在本机运行。这些系统行为沿用原生 decorated frame；发布前仍需在对应系统做原生窗口回归，不能用浏览器 CSS 截图替代。

## 非目标、风险与回滚

首期不做 Windows 完全自绘标题栏；这会扩大到 Snap Layout、DPI、系统菜单、无障碍和 native hit-test。若实现出现原生行为回归，回滚条件是恢复 Windows 普通 decorated frame，同时保留内容 header 入口迁移，不回退到 macOS 交通灯旁的网页按钮。

## 主要入口

- `src/shell/pet-chat-window.ts`
- `src/shell/pet-console-window.ts`
- `src-tauri/src/platform/windowing.rs`
- `src/chat/pet-chat-layout.ts`
- `src/console/window-shell.ts`
- `src/styles/app-shell.css`
- `src/styles/chat.css`
- `src/styles/console.css`
- `docs/architecture/host-shell-windowing.done.md`
- `docs/design/chat-window-ui-design.md`
- `docs/design/control-console-ui-design.md`
