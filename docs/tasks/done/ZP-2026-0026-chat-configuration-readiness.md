ID: ZP-2026-0026
Kind: bug
Title: 聊天配置就绪与未配置空态
Created: 2026-09-15
Updated: 2026-09-15

# 目标与验收

用户确认：未配置连接 / 模型时不允许选择虚构模型、不允许聊天。历史和草稿可保留，提供 AI 设置入口。

- 运行时未配置状态与表单默认值分离；候选仅来自当前连接启用模型。
- 缺少模型、地址或必需凭据时在发消息、重试、重新生成和编辑重发前阻断。
- 正式入口不得退回模拟回复；无需 Key 的本地服务不被阻断；临时网络错误可重试。
- 已打开聊天随设置变更 / 返回窗口刷新；异步旧检查不能覆盖新配置状态。
- 凭据预检复用 native 本机解析，只返回 boolean，不暴露 secret、不联网。

## UI shape brief

Surface lane: companion conversation workspace
Current object: 当前桌宠与当前会话
Primary user task: 配置后开始聊天，或阅读历史
First visual anchor: 桌宠与消息区
Main layout: 沿用会话 / 舞台 + 消息区 + composer
Information hierarchy: 未就绪短状态、配置入口、禁用发送
State expression: composer 内轻量状态行，无错误气泡伪装
Action area: 状态行配置 AI / 重试，已有模型按钮
Density budget: 13px 状态、8px gap、复用 shared button
Card / surface budget: 不增加卡片
Anti-pattern to avoid: 推荐目录冒充已配置模型、自动模拟回复、provider 表单进入聊天

## 验证

- Rust：`cargo test --manifest-path src-tauri/Cargo.toml --lib commands::ai::tests --no-fail-fast`，58 项通过。
- 前端：`npm test` 全量 206 文件、2,083 项通过；`npm run build` 通过（含 TypeScript 与 Vite）。
- 2026-09-15 浏览器 QA：`http://localhost:1420/?view=chat`，内置浏览器先验收标准窗口；固定尺寸 DOM 测量通过 ego-browser 完成，DPR 1。
- `1100×760`、`820×620`、`560×420`：页面横向 overflow 均 false；模型候选 0，发送 disabled；最大可见字号 20px，shadow 节点 4，按 class 包含 card / surface 计数 7（含既有舞台节点）。
- 极小窗口的主 workspace rect 为 `(0, 177.4, 560, 242.6)`；修正重复顶部留白和工具栏换行后，发送按钮底边 395px，在 420px 视口内。标准 / 紧凑窗口舞台、历史和 composer 清楚，无新增卡片或视觉重叠。
- 实际填写草稿并按 Enter：草稿保留、无 thinking、发送仍禁用、模型候选仍为 0；“配置 AI”打开 `?view=console&section=ai`。
- 初次浏览器交互发现 focus refresh 无差异重绘会替换 input；改为就绪状态变化才重绘，并补回归测试。
- 截图仅保留本机 `/tmp/zpet-chat-empty-*.png`，不提交。没有修改真实 provider 配置或使用真实 API Key 发起联网聊天。

## 长期结论回填

已同步聊天产品说明、聊天 UI 规范、Provider Configuration 与 Credential Boundary。

## 风险与回滚

新增 native 凭据存在性命令，仅复用当前本机凭据解析并返回 boolean；不修改权限或密钥格式。撤回本任务修改可回滚；不迁移用户配置数据。表单 `getSnapshot` 继续提供默认值，运行时统一使用 `getActiveAiSettings`。

## 收尾记录

2026-09-15：实现与自动化 / 浏览器验收完成。`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。用户确认体验无问题，授权在当前分支提交推送。新增 Rust 命令需桌面实例重建 / 重启后加载；本次未用真实凭据执行联网聊天。
