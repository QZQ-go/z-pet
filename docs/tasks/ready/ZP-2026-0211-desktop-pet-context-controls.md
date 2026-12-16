ID: ZP-2026-0211
Kind: feature
Title: 桌宠快捷菜单双侧布局与本体避让
Created: 2026-12-16
Updated: 2026-12-16
Scope: desktop-pet-context-menu, hit-testing, pet-window-placement
Source: user-request
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/tasks/done/ZP-2026-0025-context-menu-window-placement.md, docs/tasks/done/ZP-2026-0077-pet-click-through-hit-test-hardening.md, docs/design/context-menu-ui-design.md

# 桌宠快捷菜单双侧布局与本体避让

## 目标

把桌宠的快捷操作放到角色两侧，让主体始终清楚可见。每个圆形入口有可辨认的 hover、keyboard focus、pressed 和 activated 状态。动作沿用当前桌宠菜单的语义和业务处理。

## 当前事实与入口

- 主桌宠右键打开自定义菜单。菜单以指针为锚点，靠近工作区边缘时翻转并扩展原生窗口，因此仍可能落在角色轮廓上方。[菜单放置](../../../src/pet-app/control-surface-menu.ts) · [菜单窗口扩展](../../../src/pet-app/control-surface.ts)
- 当前入口动作与桌面态、聊天态文案由同一个 action model 提供。[动作模型](../../../src/pet-app/pet-context-menu-actions.ts) · [舞台渲染](../../../src/runtime/pet-stage.ts)
- 主桌宠透明窗口按 alpha 命中结果控制鼠标穿透。浮层需进入现有交互覆盖层命中体系，否则浏览器元素和系统窗口会表现不一致。[交互覆盖层](../../../src/pet-app/runtime.ts) · [运行时命中处理](../../../src/runtime/pet-runtime.ts) · [窗口指针状态](../../../src/shell/pet-window.ts)
- 桌宠菜单的长期边界见[右键菜单设计](../../design/context-menu-ui-design.md)。这一任务更新获确认的菜单行为，不扩大菜单承载的能力。

## 范围

- 在主桌宠表面将快捷操作排列到可见角色轮廓左右。使用现有动作与权限可用性，维持动作名称和点击后的业务处理。
- 每个图标采用圆形入口，提供适当的 hover / focus-visible / pressed 状态。图标具有可访问名称；必要时以短提示说明动作。
- 菜单以当前桌宠视觉轮廓为布局锚点，先保持角色与屏幕上的位置不变，再按当前显示器工作区布置浮层。侧面空间不足时翻到另一侧；双侧均受限时按安全布局容纳菜单，不裁切角色和主操作。
- 从右键入口打开完整快捷菜单。点击某个动作只执行一次；需要接管交互的动作先关闭菜单，再进入对应编辑或窗口。
- 保留桌宠 alpha 命中、拖动、点击反馈、聊天态 companion stage 菜单适配，以及点击菜单外部和 Escape 关闭等既有行为。
- 更新本文件对应的长期设计说明和导航入口，记录确认后的规则。

## 验收标准

1. 桌面态右键桌宠可见区域打开双侧圆形快捷入口。角色的可见轮廓仍完整可见；菜单和阴影均在显示器工作区内，不会被桌宠原生窗口裁切。
2. 桌宠靠近显示器左侧、右侧、顶部或任务栏时，菜单按可用空间换侧或调整排列；窗口扩展与还原前后角色的桌面坐标不变，不出现跳位。
3. 每个动作在 hover、keyboard focus、pressed 和 activated 时有清楚且稳定的反馈；长按或双击不会重复触发动作。
4. 操作菜单按钮时透明区域正确接收点击；菜单外的透明区域仍向底层窗口穿透。桌宠主体原有右键判定、左键动作、拖动与触摸行为不受影响。
5. 菜单可用键盘浏览与执行，Escape 和点击外部能关闭。进入大小编辑或打开独立窗口后，不残留可点击菜单；关闭后桌宠恢复原有焦点与交互规则。
6. 聊天态 companion stage 中的同一 action model 继续使用适配后的现有动作与文案，不出现重复、缺失或错误路由的动作。
7. 在任务指定的桌面三档窗口下检查正常位置和显示器边缘位置；无主体遮挡、裁切、重叠、透明点击失效或滚动条。

## 计划分步交付

1. 补齐布局输入与计算，复用当前视觉框、窗口坐标、显示器工作区和扩窗保位契约。明确两侧锚点、按钮尺寸、间距与翻侧规则。
2. 渲染双侧圆形菜单入口，保持现有 action model，并定义 hover / focus-visible / pressed / activated 状态及可访问名称。
3. 把两个浮层区域加入前端与 Tauri 交互命中处理，处理不同屏幕位置和 DPI 下的窗口扩展、还原与坐标换算。
4. 按 [z-pet-ui-workflow](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 验证真实 WebView 桌宠表面，检查角色边缘、屏幕边缘、菜单关闭和已有触摸/拖动交互。
5. 验收通过后更新[右键菜单设计](../../design/context-menu-ui-design.md)和必要的 UI 导航，保留本任务中的视口和观察记录。

## 非目标、风险与回滚

- 不新增菜单业务动作，不模拟当前运行时没有的暂停等能力，不改菜单 action model 的桌面态 / 聊天态含义。
- 不迁移窗口框架、不更换 Tauri 或 WebView、不重构桌宠渲染器，也不改系统托盘原生菜单。
- 不把详细外部产品分析或截图写入公开仓库；任务只描述 z-pet 自身目标和验收。
- 主要风险为多显示器坐标、DPI 换算、窄工作区与窗口边界的联动，以及透明窗口对新增控件的命中。可回滚为现有指针定位菜单，保持 action model 与运行时命令不变。

## 验收记录

实现前任务已建立，尚未开始代码修改或运行 UI 验收。
