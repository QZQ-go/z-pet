ID: ZP-2026-0014
Kind: feature
Title: 蓝图独立动作节点与素材总览退场
Created: 2026-09-08
Updated: 2026-09-08
Related: ZP-2026-0010, ZP-2026-0013

# 蓝图独立动作节点与素材总览退场

## 目标

用户确认节点表示已有动作，连线表示触发关系。动作创建后始终可见；解除连接不删除动作。迁移总览的剩余操作后，移除正式蓝图的素材总览入口。

## UI Shape Brief

```text
Surface lane: console action authoring workspace
Current object: 当前套组、状态组与动作组
Primary user task: 创建、编辑、试演和连接动作
Main layout: 状态选择、触发画布、固定预览与 inspector
Information hierarchy: 独立动作节点与真实触发关系
State expression: 未连接为普通状态，选中与执行分离
Action area: inspector 管理素材、试演、动作菜单
Density budget: 延续现有工具条与 280px 动作节点
Scroll owner: 画布与 inspector 各自滚动
Narrow fallback: 桌面窄窗口顺序堆叠
Anti-pattern to avoid: 同一动作重复节点、假连线、总览中转页
QA URL: http://localhost:1420/?view=console&section=blueprint
```

## 验收

- [x] 全量动作独立投影，多入口共享同一个动作节点。
- [x] 未连接动作可选择、编辑素材与参数、试演、绑定和删除。
- [x] 创建成功回蓝图选中新动作；取消和素材管理返回原上下文。
- [x] 恢复默认素材迁入素材池；删除动作迁入蓝图；素材总览退出正式路径。
- [x] 定向与完整测试、构建、文档和子模块检查通过。
- [x] 三档桌面窗口视觉与交互验证，并同步长期设计文档。

## 验收证据

- 设计结论见 [0006](../../design/action-orchestration-workspace/decisions/0006-independent-action-nodes.md)，产品定义、素材流程与交互模型同步更新。
- 自动化覆盖独立节点、共享触发、解除单条绑定保留其他入口、显式试演、创建返回、素材恢复与持久化删除。内置动作删除保存 `lifecycle.state = removed`，重载不重新生成节点。
- 本轮完整测试基线 `npm test`：197 文件 / 1911 项通过；`npm run build`、`npm run docs:check`、`npm run check:submodules` 与 `git diff --check` 通过。
- 收尾时同一工作区的 ZP-2026-0015 曾使 `window-layout.integration.test.ts` 暴露一处未捕获 `PetPreferencesPersistenceError`；该任务随后补齐宿主持久化失败边界。最终共享工作区全量复跑为 201 文件 / 1947 项通过，无未处理异常。
- 最终对蓝图、控制台往返、素材池和创建流程的 6 文件 / 111 项定向测试全部通过。

### 浏览器验收（2026-09-08）

入口：`http://localhost:1420/?view=console&section=blueprint`；独立帧：`http://localhost:1420/?view=playground&demo=action-orchestration-workflow&frame=standalone`。内置浏览器，DPR 2，截图仅用于本地检查，不提交 Git。

| 视口 | 页面 scrollWidth / clientWidth | 正式画布宽 | inspector 宽 | 主区矩形 |
| --- | --- | --- | --- | --- |
| 1100x760 | 1100 / 1100 | 764px | 299px | 0,53,1100,707 |
| 820x620 | 820 / 820 | 484px | 299px | 0,53,820,567 |
| 560x420 | 560 / 560 | 538px | 540px | 0,53,560,367 |

- 正式页与独立帧三档截图均非空，破图 0，最大字号 18px；默认用户反馈为 4 个动作节点，临时新建后 5 个，没有重复害羞节点。正式页有 6 个带阴影元素，新建后 7 个；独立帧默认 5 个。
- 桌面画布与 inspector 局部滚动；窄窗口预览、画布、inspector 顺序排列，`.pet-console-main[data-console-main-scroll]` 成为纵向主滚动域。画布保留局部横向滚动，页面本身没有横向溢出。
- compact nav 与主区不重叠；蓝图保持 immersive 例外。workspace/header/body/status anchor 均存在。动作名称、素材摘要与更多菜单未出现互相遮挡。
- 实际创建“QA 未连接动作”后返回蓝图并选中、显露节点；显式试演进入翻牌，执行边数量保持 0。素材管理往返保留选择，素材池菜单可见恢复默认；窄窗口动作菜单可达。删除临时动作后重载，节点恢复为 4 个，无测试记录残留。
- 独立帧重设窗口尺寸后会重现画布内状态选择器，同时标题栏也保留一份；此为原有 `renderCanvas` 重建工具栏行为，不影响本轮独立节点功能，后续布局收敛时处理。
