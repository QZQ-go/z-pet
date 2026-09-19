ID: ZP-2026-0048
Kind: feature
Title: 桌宠空间独立小窗
Created: 2026-09-18
Updated: 2026-09-18
Scope: chat / assistant-space / tauri-window

# 桌宠空间独立小窗

用户于 2026-09-18 确认「聊天右上角轻入口 + 独立可移动小窗」方案。原聊天内的整块空间卡挤占消息阅读区；现已改为独立文件浏览窗。

## 验收

- 入口为文件夹图标 + 空间，位于聊天标题行右侧；开关窗口不重建消息、草稿或改变聊天宽度与滚动位置。
- 独立单例原生窗口，可移动、关闭、重复聚焦；屏幕允许时摆在聊天旁边。
- 最近文件优先，支持打开与定位；空间路径收进更多菜单，底部提供系统文件管理器入口。
- 最近真实工作可找回；普通聊天不成为工作记录；关闭空间不取消聊天任务。
- 加载、空、失败、长文件名、窄窗口与键盘操作可用。

## 权限与回滚

本任务新增专用 Tauri capability：空间窗仅取得自身窗口基本操作；聊天额外允许恢复已最小化的空间窗。Rust 入口只向 `pet-assistant-space` 放行快照、打开空间、打开/定位已验证成果，审批、权限修改、选择资料、停止工作继续仅允许 `pet-chat`。

不改变文件路径验证、外部授权范围、持久数据格式或模型工具。合并涉及 Tauri 权限，须由维护者人工 Review 后集成。回滚本次窗口、路由、UI 与白名单变更即可；保留所有空间文件与任务记录。

## 验证记录

2026-09-18 完成实现与自动检查：

- `npm test -- --maxWorkers=4`：229 个文件、2391 个测试通过。首次默认并发运行有一项 Pi worker 启动等待失败；该文件单独复跑 12 项通过，降低并发后全量通过，未修改无关测试。
- `npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。
- `cargo test --manifest-path src-tauri/Cargo.toml commands::assistant::tests --lib -- --test-threads=1`：18 项通过，包含空间窗只读入口与聊天专属控制边界。
- 空间 / 聊天 / launcher 聚焦测试 49 项通过：身份切换与迟到响应、错误重试、关闭不停止工作、焦点恢复、单例复用、Retina / 负坐标屏幕初始定位。

浏览器使用隔离开发缓存的 `http://127.0.0.1:1421/`：既有 1420 服务的两项 Vite 预打包依赖返回 504，未重启用户服务。参考页面为 `?view=console-smoke&scenario=ai-list` 的真实连接行与菜单。

正式 renderer 的验收入口：

- 聊天 `?view=chat&assistantFixture=space`。
- 从空间入口实际打开的独立浏览器窗口 `?view=assistant-space&suiteId=assistant-ui-fixture&companionName=小%20Z&assistantFixture=space`；`empty` / `long` 可复现空状态和 30 文件长列表。开发 fixture 不操作本机文件或模型。

聊天与空间均覆盖 `1100×760`、`820×620`、`560×420`，DPR 1。页面 `scrollWidth - innerWidth` 与主要滚动区横向差值均为 0；入口中心 hit-test 命中自身，窄窗口可折叠既有侧栏抽屉。空间另验 `400×360` 最小尺寸，长名称换行、30 文件纵向滚动正常，底部操作保持在窗口内。

开窗前后（固定 viewport 并等待布局过渡稳定）输入框矩形一致：`x=332, y=640, width=723, height=52`；输入框及消息 DOM 节点保持同一对象，草稿与消息滚动值不变。重复打开复用已有窗口；路径菜单 End / Enter / Escape、关闭、文件打开失败及重试均已操作验证。截图只临时保存在本机，不入 Git。

本轮原生窗口定位和权限边界通过 mock / Rust 测试及编译验证，未重启或操作当前用户的桌面实例；原生实际开窗和系统文件管理器跳转仍可由维护者在重新加载新 capability 后复核。

## 收尾

长期设计、产品与助理架构已同步。改动已提交到当前任务分支 `codex/interaction-blueprint-polish-v3`，未推送或合并。权限改动的人工 Review 要求见上文。
