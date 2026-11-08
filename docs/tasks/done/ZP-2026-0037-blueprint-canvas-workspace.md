ID: ZP-2026-0037
Kind: feature
Priority: P1
Title: 交互蓝图全幅画布与按需属性卡
Owner: qzq
Created: 2026-09-16
Updated: 2026-10-10
Scope: console-blueprint-ui
Source: 维护者于 2026-09-16 确认交互蓝图布局评估并要求直接改造
Related: docs/tasks/doing/ZP-2026-0010-blueprint-workspace-roadmap.md

# 交互蓝图全幅画布与按需属性卡

## 当前交接摘要

- 已完成：窗口顶部工具接线、全幅画布、固定预览卡、按需属性卡及选择 / 关闭 / 遮挡显露逻辑。
- 已验证：正式控制台与 standalone 的三档浏览器布局，播放、菜单、素材往返、导航焦点，以及 217 个测试文件 / 2186 项测试、构建、文档与子模块检查。
- 长期规则已回填 [0009](../../design/action-orchestration-workspace/decisions/0009-canvas-first-workspace.md)、[交互模型](../../design/action-orchestration-workspace/interaction-model.md)及控制台 / UI 治理文档。
- 实体触控板手感已于 2026-09-16 由维护者实际操作验收通过，证据见 [统一画布输入验收记录](../../material/reports/blueprint-workspace-acceptance-history-2026-09-to-2026-10.md#统一画布输入2026-09-16)。
- 验证范围：本次没有改动原生窗口配置，红绿灯安全区通过浏览器 macOS 样式分支和 DOM 命中范围核对；未执行原生系统窗口拖动验收。

## 目标与范围

当前对象是当前套组中一个状态组的动作节点与触发关系。主任务仍是理解关系、选择动作、试演及编辑属性；参考当前交互蓝图的对象与状态表达，按维护者确认的草图收回常驻侧栏占位。

- 状态组与新增动作融入窗口控件所在行；保留系统红绿灯、侧栏开关与可拖动空白。
- 缩放与重置固定在画布角落，触控板 / 鼠标输入方式进入视图菜单。
- 画布铺满标题栏以下的工作区；预览和属性作为固定视口卡片，不随画布坐标变换，不占工作区布局列。
- 右上角保留一个可折叠的实时预览卡，复用同一个隔离 runtime。
- 默认没有所选动作；点击节点或未绑定触发后显示一张属性卡，切换对象复用该卡。
- 关闭属性卡、画布空白轻点或 Escape 清除选择；拖动画布不触发取消选择。子弹层优先处理自己的 Escape。
- 切换状态组清除选择；素材 / 创建子流程往返保留既有上下文，新建成功选中并显露新节点。
- 属性出现时不重排画布或重新适配缩放；选中对象受到遮挡时只做必要平移，使其可见。
- 窄窗口预览默认折叠，属性在卡片内部滚动，工具入口保持可用。

## 验收标准

- [x] 正式控制台与 standalone 共用画布、预览和选择行为；顶部操作避开红绿灯与侧栏按钮，控件命中层与拖动背景分离（原生拖动实机范围见摘要）。
- [x] 默认及切换状态组后没有伪造首项选择，也没有空属性面板占位。
- [x] 节点选择只打开属性；线路点击、节点线路播放、独立动作试演、停止与重播保持原语义。
- [x] 属性关闭、空白轻点、Escape 可取消选择；平移、缩放和试演更新不误关闭属性。
- [x] 预览折叠 / 展开不重建 runtime；预览与属性保持视口位置，画布平移缩放时不跟随变化。
- [x] 属性打开 / 关闭不改变画布尺寸与缩放；必要的对象显露不重置用户视图。
- [x] 未绑定触发可打开属性并就地修复；素材管理、行为保存、内部子页往返和新建流程仍可达。
- [x] 在 `1100x760`、`820x620`、`560x420` 检查正式入口和相关 standalone 状态，无页面横向溢出、主操作遮挡或缺图；记录 DPR、尺寸、滚动指标和观察结果。
- [x] 针对性测试、`npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 与 `git diff --check` 通过。

## 非目标与风险

不新增任意连线编辑、多个 inspector、自由拖拽停靠面板或第二个 runtime，不改动作组与绑定保存协议。

主要风险是固定卡片遮住被检查节点、缩小窗口时卡片挤占操作区，以及原有默认选择逻辑重新打开属性。验证需要覆盖隐藏属性时的数据更新、子流程返回、拖动阈值与菜单焦点。撤回本任务的布局与选择改动即可恢复旧页面；不涉及持久化迁移。

## 证据与回执

2026-09-16，当前分支 `codex/interaction-blueprint-polish-v3`：

- `npm test`：217 文件、2186 项全部通过；新增默认 / 无效选择、关闭与拖动区别、折叠保留 runtime、菜单 Escape 优先、遮挡显露、顶栏挂载清理与导航 inert 回归。
- `npm run build`：通过类型检查与 Vite 构建。
- `npm run docs:check`、`npm run check:submodules`、`git diff --check`：通过。
- 未增加运行时依赖，也未改动 Tauri 权限、窗口配置或子模块。

浏览器为 ego-browser Chromium，DPR 1，另有 DPR 2 截图复查。入口：

- 正式生产 renderer 的隔离数据入口：`http://localhost:1420/?view=console-smoke&scenario=suite-list&section=blueprint`；刷新恢复示例数据，不访问真实配置保存。
- 也检查了正式 `?view=console&section=blueprint` 的当前结构；浏览器不能解析本机原生用户素材时，使用上述隔离套组进行完整图片 / 试演验收。
- Standalone：`http://localhost:1420/?view=playground&demo=action-orchestration-workflow&frame=standalone`。

| 表面 | viewport | 画布视口 | 页面横向溢出 | 观察 |
| --- | --- | --- | --- | --- |
| 控制台 macOS 样式分支 | 1100×760 | 1100×728 | 0 | 顶栏在 y=0–32；导航 x=84，状态组 x=188；预览与属性位于视口内 |
| 控制台普通浏览器 | 820×620 | 820×576 | 0 | 预览默认折叠，选择后节点显露，属性独立滚动 |
| 控制台普通浏览器 | 560×420 | 560×376 | 0 | 主操作完整，属性卡不推动画布；补验 macOS 样式安全区和覆盖导航 |
| Standalone | 1100×760 | 1100×720 | 0 | 复用同一选择、预览、工具栏行为 |
| Standalone | 820×620 | 820×580 | 0 | 属性与画布滚动边界独立 |
| Standalone | 560×420 | 560×380 | 0 | 修复工具栏宽度溢出；新增动作右边界 x=548，小于窗口宽度 |

上述隔离场景没有可见破图。画布自身的内容高度可以超过视口，这是自由平移的预期，不作为页面滚动。人工检查默认、选中、关闭、折叠、菜单和窄窗口截图；普通截图只临时保留本机，不提交 Git。

真实浏览器操作验证：播放到 action 阶段时关闭属性，播放继续；停止可用；输入模式菜单选择鼠标后 Escape 关闭菜单并归还焦点；素材管理二级窗口关闭后保留 `feedback-head-pat` 选择与属性；窄窗打开导航使顶部蓝图控件 inert，Escape 仅关闭导航并将焦点返回开关，属性仍打开。AI 设置作为共享 shell 消费者复查，导航宽度 220、main 起点 x=220，无蓝图工具残留或页面横向溢出。

## 收尾记录

2026-09-16 实现与自动 / 浏览器验收完成，交付分支为 `codex/interaction-blueprint-polish-v3`。任务完成不代表已经合并或发布。

## 长期结论回填

- [0009：画布为主的工作区与按需属性卡](../../design/action-orchestration-workspace/decisions/0009-canvas-first-workspace.md)
- [工作区交互模型](../../design/action-orchestration-workspace/interaction-model.md)
- [控制台 UI 设计](../../design/control-console-ui-design.md)与[当前 UI 参考页面](../../design/ui-reference-surfaces.md)
