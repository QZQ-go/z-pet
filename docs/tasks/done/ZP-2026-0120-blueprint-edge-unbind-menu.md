ID: ZP-2026-0120
Kind: feature
Priority: P1
Title: 交互蓝图线路解除绑定菜单
Owner: qzq
Created: 2026-10-11
Updated: 2026-10-11
Scope: console-blueprint
Source: user-feedback-edge-unbind
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: ZP-2026-0010
Related: docs/design/action-orchestration-workspace/decisions/0016-edge-binding-context-menu.md

# 目标

用户在交互蓝图中误绑定 AI 情绪、用户操作或其他可编辑触发后，可以直接对已有线路打开上下文菜单并解除该条触发绑定。线路解除后，动作节点、素材、行为参数和其他触发绑定继续保留。

# 当前事实与范围

- 左键点击已绑定线路继续执行单次线路试演。
- 触发线路是现有 `triggerBindings` 的投影，不是独立持久化对象。
- inspector 已能通过“解除此触发”清除绑定，但画布线路没有直接的解除入口。
- 本任务只增加已有线路的解除命令，不开放拖线、自由连线、线路移动或新的持久化结构。
- 静息锚点、外部工作信号和随机活动池等无法安全映射为单条普通 token 的系统线路不在本轮右键解除范围内。

# 计划分步交付

1. 增加线路上下文菜单设计决策，明确“解除触发绑定”语义、左键试演不变、动作节点保留和键盘等价入口。
2. 在蓝图画布为可编辑的已绑定线路和标签接入右键菜单；菜单定位在工作区内并复用共享菜单 primitive。
3. 复用现有 `pet-action-workflow:update-trigger` 事件和 active suite 写入路径，清除当前 token，完成后关闭菜单并刷新投影。
4. 更新解绑反馈文案，区分“无响应”与“触发映射已解除”。
5. 增加单元测试、控制台持久化测试和键盘入口测试。
6. 完成 `npm test`、`npm run build`、`npm run docs:check`，并在 1100x760、820x620、560x420 检查菜单定位、溢出和焦点。

# 验收标准

- 对 AI 情绪·害羞等普通已绑定线路右键，显示线路上下文菜单。
- 菜单含“解除触发绑定”，执行后该线路消失，目标动作节点仍存在并变为未连接（若无其他线路）。
- 一个动作有多个触发时，解除其中一条只影响当前 token，其他线路保持不变。
- 左键线路仍只触发预览；右键不会启动预览，也不会打开浏览器原生菜单。
- 线路标签聚焦后按上下文菜单键或 `Shift+F10` 可以打开同一菜单，Escape 或外部点击关闭菜单。
- 写入失败时保留原绑定并显示失败提示。
- standalone 只读蓝图不提供解除命令。

# 非目标、风险与回滚

- 不删除动作组，不删除素材，不改变运行时调度 contract。
- 不为随机活动池一次右键操作隐式清除全部池线路。
- 若菜单定位或键盘焦点回归失败，可只回退画布菜单入口，保留 inspector 的既有解除能力。

# 验收证据与收尾

- 实现：可编辑蓝图为普通用户 / AI 触发线路与线路标签增加右键菜单；菜单仅提供“解除触发绑定”，复用 `pet-action-workflow:update-trigger` 的 active suite 写入路径。解除只清除当前 token，动作节点、素材和同动作的其他线路继续保留；无可用素材的可编辑线路也能解除，系统静息锚点、外部工作信号和随机活动池线路不提供该操作。
- 测试：蓝图、控制台和动作编辑聚焦回归 `npx vitest run src/playground/pet-playground-action-orchestration-workflow-demo.test.ts src/console/app.test.ts src/console/action-editor-panel.test.ts --reporter=dot`，139 项通过；全量 `npm test -- --reporter=dot`，336 个测试文件、4220 项通过、1 项跳过；`npm run build`、`npm run docs:check`、`git diff --check` 通过。
- 浏览器 QA：Ego Chromium 本地入口 `http://127.0.0.1:1420/?view=console&section=blueprint`，DPR 1。`1100x760`、`820x620`、`560x420` 三档的 `document.scrollWidth/scrollHeight` 分别等于视口尺寸；菜单在右下角触发时分别定位为 `894,690.7,198x61.3`、`614,550.7,198x61.3`、`354,350.7,198x61.3`，均完整落在视口内。右键线路不启动试演；菜单执行后 AI 情绪线路消失、动作节点和其他线路保留；`Shift+F10` 打开同一菜单，Escape 关闭并把焦点还给线路标签；standalone 只读入口没有解除菜单。截图仅本地尝试保存，未提交 Git。
