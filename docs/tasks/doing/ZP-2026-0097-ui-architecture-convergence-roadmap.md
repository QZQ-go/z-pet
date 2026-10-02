ID: ZP-2026-0097
Kind: decision
Priority: P1
Title: UI 架构收敛与可替换主题路线
Owner: qzq
Created: 2026-09-30
Updated: 2026-10-02
Scope: ui-architecture, design-system, console, chat, theme
Source: docs/material/reports/openbitfun-ui-visual-architecture-research-2026-09-29.md
Parent: -
Children: ZP-2026-0097.1, ZP-2026-0097.2, ZP-2026-0097.3, ZP-2026-0097.4, ZP-2026-0097.5, ZP-2026-0097.6
Depends-On: -
Related: docs/design/ui-governance.md, docs/design/ui-reference-surfaces.md, docs/design/control-console-ui-design.md, docs/tasks/done/ZP-2026-0033-console-shell-refinement.md

# UI 架构收敛与可替换主题路线

## 当前交接摘要（2026-09-30）

- 已完成 OpenBitFun 源码调查，报告确认 z-pet 的主要问题是视觉决策存在多个 owner：token、页面 CSS、adapter 和共享控件仍可分别决定同一控件的颜色、状态与尺度。
- 维护者已授权按本路线推进；`.1`、`.2` 的基础契约与 `.3` AI 设置纵向试点的代码切片已完成，`ui-primitives.css` raw 色归零、shadow / scrim 独立、AI 页面消费者已迁到共享变体。主 Agent 已完成三档窗口浏览器视觉验收与 QA（记录见 `.3`），完整门禁（test / build / docs / submodules）通过。
- 原生 WebView 门禁未完成（open_builtin TIMEOUT、list_sessions=0），`.1/.2/.3/.4` 停留在验证阶段、整体 goal 未完成。维护者本轮明确要求继续整个 goal，`.4` 已完成实现与自动化验证并移至 verifying，现推进 `.5` 逐面迁移；此授权不豁免原生多窗口、弹层与透明宿主的最终验收。
- `.4` 代码与自动化验证完成，移至 verifying：light/dark token、app 偏好、九个生产视图接线与高级页选择器已落地。完整验证为 293 文件 / 3439 通过 / 1 跳过，build / docs / submodules 均通过。主 Agent 已检查首轮深色截图及三档 15 场景 DOM；后续截图接口持续超时，完整三档成图与原生验收待补。`.5` doing：首批 chat chrome / quick-input / toast 已接共享中央；第二批完成 suite/gallery/gallery-preview、action-editor 与 assistant-space 非本体菜单消费者迁移，`ui-primitive-adapters.css` 由 297 行收缩到 27 行；批次 A 完成死样式清理，批次 B 把 range / output 上移共享 field 基线、traits textarea 迁 `pet-ui-textarea--quiet`，adapter 只剩 action tag 真实消费者（当前 15 行）；批次 C 收敛 console family 未迁移页面——assistant-skills 的 `--pet-console-*` alias 逐项清零、divider 与 action-editor 族 raw 色清零、分页 / 预览玻璃按钮 / picker 图片底交还共享 token，`ui-primitive-adapters.css` 保持 15 行、剩余消费者仍只有 action-editor tag-row（批次 E 已迁移 143 处旧 console 引用中的 131 处颜色 / 字体 alias，仅保留 9 处 stage 几何 token，motion 已统一为 `--pet-ui-motion-fast`；filter-select / material-menu-trigger 已交还共享控件状态）；批次 F 完成 console.css raw / visual alias 收敛与 action-editor acknowledged debt 的 28 处 alias 迁移，create-group 仅保留 stage 几何；批次 G 完成四张 clean-page sheet 治理收编、console-traits 视觉 alias 收口、playground console shim 退场，并修复素材池 detail layout 的基础 grid / 窄窗单列 fallback；批次 D 完成 base 桌宠域 token 映射与 pet-stage 菜单 / resize、app-shell companion stage 色彩 token 化，桌宠与 companion 菜单仍是 Chrome-like 领域 owner，未并入 `pet-ui-menu`。`.6` 门禁已同步纳入第二批与批次 C 页面 raw / alias / repaint，批次 D 以契约测试锁定映射、未扩 AST 闭集；桌宠本体 / companion Chrome-like 领域菜单的完整成图、原生 WebView、多窗口 / 透明宿主终验仍未完成，整体目标保持进行中。

## 目标

在现有单包、原生 TypeScript 和 Tauri 窗口模型内，建立一条可验证的 UI 责任链：

```text
系统尺度与语义主题 token
  → 共享 primitive 的结构、状态与变体
  → 少量重复组合模式
  → 页面 / 领域布局与业务接线
```

主题选择属于应用偏好并可跨窗口同步；桌宠透明宿主、`.zpet` 内容包和聊天消息 / 画布等领域结构继续保持各自边界。

## 当前事实与边界

- 共享样式入口为 `src/styles.css`；token、shell、primitive、adapter 和页面样式已有分层，但目前主要靠 import 顺序和约定防止越界。
- 共享 token 事实源为 `src/styles/tokens.css`，共享类入口为 `src/console/ui-classes.ts`；`src/styles/ui-primitives.css` 已有按钮、字段、dialog、二级窗口等基线。
- `src/styles/ui-primitive-adapters.css` 的 AI modal / scrim / menu / tag adapter 已随 `.3` 删除；`.5` 已退役 chat、console-toast、suite-delete、suite/gallery 与 action-editor menu / trigger 外壳；批次 B 再退役 console field range / output（上移共享 `pet-ui-field` 基线）与 compact textarea（traits 直接消费 `pet-ui-textarea--quiet`），当前仅保留 action tag 的真实消费者。
- `console-ai-settings.css` 已全部直连语义 token（无 `--pet-console-*` / `--pet-context-menu-*` 消费）；suite/gallery、gallery-preview、resize、traits、action-editor 非本体页面的 context-menu alias 已清零。console.css 与 app-shell 的颜色 / 字体消费均已直连 `--pet-ui-*`（批次 L 已删除 app-shell 视觉 alias 转发层），`--pet-console-*` 前缀仅剩几何 token；桌宠本体 / companion 的 `.pet-context-menu` 与 `base.css` 域 token 保持独立，不并入控制台 menu primitive。
- `.4` 已将主题归入顶层 app-scoped `PetPreferences.themePreference`，复用 repository service 和跨窗口 revision 同步；不写 localAppState、suite、`.zpet` 或凭据。
- 已认可的 AI 设置、高级页、控制台页头、二级窗口和蓝图结构继续作为真实参考；本路线不要求 React、monorepo、第三方 UI 框架或皮肤市场。

## 分阶段改造任务

| 阶段 | 任务 | 交付结果 | 依赖 |
| --- | --- | --- | --- |
| 0 | [语义 token 与主题契约](../verifying/ZP-2026-0097.1-ui-semantic-token-contract.md) | 固定 token 语义、尺度角色、默认主题映射和主题覆盖矩阵 | 本任务决策 |
| 0 | [Primitive 与组合模式 owner](../verifying/ZP-2026-0097.2-ui-primitive-ownership-contract.md) | 固定按钮、字段、菜单、dialog、设置行、页头操作区和二级窗口的变体 / owner | `.1` |
| A | [AI 设置纵向试点](../verifying/ZP-2026-0097.3-ai-settings-ui-architecture-pilot.md) | AI 设置、高级页和一个真实二级窗口完成从页面覆盖到共享变体的迁移 | `.1`, `.2` |
| B | [第二主题与跨窗口运行时](../verifying/ZP-2026-0097.4-theme-runtime-and-cross-window-sync.md) | 默认浅色 + 一套深色主题完整切换、初始化、同步和回滚 | `.1`, `.3` |
| C | [兼容层收缩与逐面迁移](./ZP-2026-0097.5-ui-surface-migration-and-adapter-retirement.md) | 聊天 chrome、套组 / 图库、菜单 / 快捷输入按清单迁移并删除对应 adapter | `.3`, `.4` |
| D | [边界检查与视觉验收门禁](./ZP-2026-0097.6-ui-governance-regression-gates.md) | 检出 raw color、未登记 token、跨层 alias 和重复控件状态，形成真实页面验收矩阵 | `.1`, `.2`；在 `.3` 起持续执行 |

## 决策门与推进纪律

1. 维护者已确认“语义 token → primitive → 组合模式 → 页面”的责任链，并授权默认浅色 / 第二深色主题作为后续试点范围。
2. 先验证 `.1`、`.2` 的契约，再进入 `.3` 真实页面试点；未通过 `.3` 和 `.4`，不启动全站 adapter 批量删除。
3. `.3` 的试点通过后才进入 `.4`；第二主题切换能证明 token 覆盖完整后，才进入 `.5` 批量删除 adapter。
4. 每一步保留可回退提交；不以提高豁免数量或新增页面例外来通过边界检查。

## 总体验收标准

- 共享控件的颜色、focus、hover、pressed、selected、disabled、loading 和 on-action 文本由语义 token / 具名变体负责；页面只传入变体、尺寸、上下文和业务事件。
- AI 设置、高级页和一个二级窗口在三档桌面窗口 `1100×760`、`820×620`、`560×420` 下保持已认可的信息层级、滚动归属和中文长文本可读性。
- 第二主题无需新增页面配色 CSS；宿主、弹层、菜单、聊天 chrome 和快捷输入不残留旧主题值，切回默认主题也无残留。
- 每迁移一个真实消费者，对应的 adapter 视觉定义同步减少；消息内容、图片、画布和桌宠透明窗口不被设置页 shell 强行统一。
- `npm test`、`npm run build`、`npm run docs:check`、`git diff --check` 通过；若分支保留子模块则追加 `npm run check:submodules`，当前 HEAD 已移除该脚本；UI 任务补充真实 WebView 记录，DComp 不作为默认门禁。

## 非目标、风险与回滚

- 非目标：迁移到 React / monorepo；复制 OpenBitFun 的 appearance package、renderer 编译器、动态背景、材质系统或外观市场；把所有 surface 变成同一种卡片或密度；改变桌宠 runtime、`.zpet` schema 或聊天消息信息架构。
- 主要风险是主题 token 不完整导致局部旧色残留、adapter 删除过早导致聊天 / 菜单回归，以及把有用途的页面差异误压成同一尺寸。通过 `.3` 纵向试点、`.4` 第二主题压力验证和 `.6` 真实消费者清单降低风险。
- 回滚按阶段提交回退：`.1/.2` 可保留兼容 alias；`.3` 逐页回退到旧 class；`.4` 主题选择失败恢复默认快照；`.5` 只恢复对应 adapter，不回滚业务数据。

## 长期结论回填

只有 `.3/.4` 通过并完成 `.6` 的边界检查后，才把已验证的 token、primitive / combination owner 和主题偏好事实回填 `docs/design/ui-governance.md`、相关架构文档及偏好文档；本任务本身不把外部调查建议写成已落地事实。

## 本次规划验证（2026-09-30）

- 原路线文档阶段的 `npm run docs:index`、`npm run docs:check`、`git diff --check`、`npm run build`、`npm run check:submodules` 均通过。
- 原路线文档阶段的 `npm test` 记录了 `src/console/app.test.ts` 中缺少 jsdom storage stub 的失败；本阶段保留最小测试夹具修正，避免将 Node 25 的残缺 `localStorage` 当作生产回归。

## 当前实施记录（2026-09-30）

- `.1`：`tokens.css` 拆分系统尺度与主题值，增加 surface/content/action/on-action/status/focus/field/scrim 语义层；shadow 与 scrim 为独立暗色值、on-action 为独立白（dark 下不随文字翻转）；`styles.test.ts` 固化 key 唯一、登记闭合、定义位置、alias 隔离与独立值检查；UI 参考页读取语义 token 的 computed style。
- `.2`：`ui-primitives.css` 增加 compact/header-pill/ghost-danger、standard-actions、compact controls、secondary-window compact、dialog header/footer、menu item、field feedback、link-action 与 settings 组合（group/block/row + standalone 变体）基线；`ui-classes.ts` 提供兼容入口；`ui-primitives.css` raw 色归零并由静态测试固化（`tokens.css` 为 token 定义源，允许原色）。
- `.3`：AI workspace 密度、连接卡行内操作、更多菜单 / 菜单项、三个 AI 二级窗口、页头胶囊、高级页 / 备份 / 旧设置设置分组与 standalone 行、链接式控件（管理模型 / 更多服务）、first-run pill 与备份标准动作上下文均已迁到共享变体；AI modal / scrim / menu / tag adapter 与页面重复声明已删除；残余 alias 消费者清单与删除条件见 `.3` 任务正文。
- `.4` 已完成实现并移至 verifying：主题字段采用 app-scoped `PetPreferences.themePreference`，沿用 repository / revision / app-field 提交边界；第二主题只替换 canonical 值，不填充 document / body / #app 背景。
- `.6` 首批：CSS AST 门禁覆盖已迁移范围的 raw color、跨面 alias、退役 adapter 回流、页面重绘共享控件、token 登记与根背景污染，并有正负例自测。一名独立审阅发现的菜单 hover 级联问题已按真实浏览器证据修正；其余建议及明确未覆盖的债务记在 `.6`。
- `.5` 批次 C（2026-10-01）：console family 五张 sheet（console-assistant-skills / console-divider / action-editor / action-editor-card / action-editor-picker）完成 raw 色清零；assistant-skills 的 `--pet-console-*` alias 逐项替换为 `--pet-ui-*` canonical / semantic（含修正未定义的 `--pet-console-accent-hover` 引用），select trigger disabled 态交还共享 owner；分页按钮与预览玻璃按钮只保留几何、视觉回归共享基线；`[data-action-editor-manage-materials]` 死 button vars 删除。`.6` 门禁同步扩围（含 ALIAS_SCOPES 与批次 C 负例 fixture），无新增豁免；divider / action-editor 族 143 处旧 console 引用中的 131 处颜色 / 字体 alias 已在批次 E 迁移，仅保留 9 处 stage 几何 token，motion 已统一为 `--pet-ui-motion-fast`。
- `.5` 批次 D（2026-10-01）：桌宠域 token 化——`base.css` 的 context-menu / resize frame / menu-danger 领域变量改为 canonical `--pet-ui-*` / color-mix 语义映射（变量名与几何 token 兼容，`--pet-menu-danger(-hover)` 直接映射 status danger），`pet-stage.css` 仅迁移右键菜单 / resize action / resize frame / scale label 的颜色 / focus / danger / separator / shadow（低功耗菜单 shadow 用 `--pet-ui-shadow-soft`，checkbox 用 accent），`app-shell.css` companion stage wash / floor / rail-stage raw 色清零。桌宠与 companion 菜单结构、定位、密度与透明宿主边界保留，仍是 Chrome-like 领域 owner；括角把手白描边、hit-test 调试面与桌宠卡片 focus 的 raw 值按领域例外保留，resize-editor.css debug surface 与 DComp/native 未触碰。映射由 `styles-pet-surface` / `styles-chat` 契约测试锁定，未将领域例外粗暴纳入 AST 闭集；原生透明宿主、多窗口与截图终验缺口不变。
- `.6` 门禁收口（2026-10-01）：`styles.test.ts` 现在要求每张 stylesheet 明确归入 gated / domain / acknowledged-debt 一类，token registry 扩展到全部 stylesheet，入口 import 顺序改为完整序列精确检查；adapter selector 闭合白名单继续锁定唯一真实消费者。该门禁不把桌宠领域 owner 或调试表面误判为控制台 primitive。
- 2026-10-01 视觉 QA：主 Agent 复用内置浏览器 session `embedded-browser-panel-view-2`，在约 464×650 CSS px / DPR 2 下观察 AI 设置、assistant-skills、action-editor、chat companion 和 quick-input；结果仅补充真实 renderer 观察，未冒充 `1100×760` / `820×620` / `560×420` 正式三档成图。外部 Chrome 需要一次性 CDP 授权，headless 9223 不可用，桌宠本体菜单、透明宿主和原生截图仍未终验。
- 2026-10-01 原生路径调查与最小补强：已有隔离 AppLocalData 的 preferences / AI persistence / AI release E2E，后者已覆盖真实 Tauri 二级窗口生命周期；`e2e-preferences-view` 与 `ops:preferences-e2e` 现已支持 `set-theme=light|dark`、theme 摘要、packaged 冷启动 / dev-origin 读回，以及一个真实 `pet-chat` 二级窗口的 `mountPetTheme` 初始化 / revision 广播传播断言。本轮实际运行 `npm run ops:preferences-e2e` 全部通过（版本 0→1→2→3、默认 light、divider=62、主题 dark→light 翻转、二级窗口与 dev-origin 读回、隔离目录清理）。九个生产窗口同时打开矩阵、透明宿主和三档原生视觉仍未验证。另调查确认内置面板隐藏态下的 textarea 浅色截图是冻结的 `background-color` transition 起始帧，调用 `Animation.finish()` 后 computed background 正确落到暗色，未形成生产 CSS 修复。
- 2026-10-01 最新完整门禁：`npm test` 294 个文件 / 3492 通过 / 1 跳过；`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 均通过。独立只读审阅与复审已完成；主 Agent 进一步把 import 比对改为完整 AST 归一化比较（覆盖单引号 / url / 条件 / 重复 import 负例），CSS 发现递归覆盖整个 src，避免文本过滤忽略额外导入；原生 cross-window E2E 的事件定向、监听器清理、stdout 分块和早退路径已再审并修正。此次门禁与原生主题验证形成新的独立阶段提交。
- 2026-10-01 批次 E：四张 console-family sheet 的 143 处旧 console 引用中，131 处颜色 / 字体 alias 迁到 `--pet-ui-*` canonical，仅保留 9 处 stage 几何 token，motion 已统一为 `--pet-ui-motion-fast`；filter-select 与 material-menu-trigger 的页面级外壳 / focus 重绘删除并纳入重绘门禁。定向样式验证 4 文件 / 90 项通过；正式截图、原生 WebView、透明宿主、九窗口矩阵与原生焦点 / 可见性验收仍未完成。
- 2026-10-01 批次 F：`console.css` raw / visual alias 收敛并保留 stage / titlebar / navigation 几何边界；action-editor-create-group / material-pool 共 28 处颜色 / 字体 alias 迁到 canonical，create-group 仅保留 stage 几何；新增动作预览 menu trigger 的颜色、hover、expanded 与 focus 状态交还共享 primitive，页面只保留定位 / 点击区域几何。门禁同步将两个 sheet 提升为 gated，定向样式验证 5 文件 / 92 项通过；正式截图、原生 WebView、透明宿主、九窗口矩阵与原生焦点 / 可见性验收仍未完成。
- 2026-10-01 批次 G：四张 clean-page sheet 提升为 gated；console-traits 的视觉 alias 与 3 处头像浅色 raw 改为 canonical / color-mix，crop dialog 领域 raw 保留；playground console shim 清除并纳入治理闭集；action-editor-picker-page 补齐 detail layout 双栏基础与 760px 单列 fallback。定向样式验证 4 文件 / 91 项通过；正式截图、原生 WebView、透明宿主、九窗口矩阵与原生焦点 / 可见性验收仍未完成。
- 2026-10-01 截图通道补诊断：继续复用 TaskSpace 23 / p1，对真实页面与同一 Page 的 data URL 尝试小 clip / raw wrapper、CDP `fromSurface=true|false`、`captureBeyondViewport=false` 和显式 1100×760 / DPR 1，全部复现 `Page.captureScreenshot` 超时；Runtime / layout metrics 正常。外部 Chrome 的 ControlHub 连接仍返回需一次性 CDP setup 的 `NOT_AVAILABLE`。正式三档截图、透明宿主、九窗口矩阵与原生焦点 / 可见性验收因此继续保持未完成，整体目标不关闭。
- `.4` 开始前最近一次完整验证：`npm test`（292 文件 / 3397 通过 / 1 跳过）、`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过；三档窗口浏览器视觉验收与 QA 已完成（Ego Chromium、DPR 1、27 张截图，记录见 `.3`），菜单 hover 修复的复验见 `.6`。原生 WebView 门禁 open_builtin TIMEOUT（list_sessions=0）未完成；维护者已明确要求继续实现，但未豁免终验。
- 2026-10-02 批次 H：继续清理生产主题残留，`chat-assistant.css`、`chat-story.css`、`window-chrome.css`、`lab.css` 与 `pet-reply-bubble.css` 的固定色 / raw 阴影改为 canonical theme token；新增对应 canonical 契约并将 chat 扩展、Lab、回复气泡加入 `.6` raw / alias gate。冻结蓝图、调试面、桌宠领域例外与原生 / 三档视觉缺口保持明确边界，整体任务仍待正式视觉与原生验收。
- 2026-10-02 批次 I：退掉最后两个 action-editor tag-row adapter selector，将状态 / trigger tag 变体回收到共享 primitive；诊断 smoke view 的 TS 内联 raw 色改为 canonical token；light accent / hover 调整为可满足 WCAG AA 的青绿色并补契约测试。代码治理缺口继续收缩，正式三档截图、原生 WebView、透明宿主与九窗口矩阵仍待环境验收。
- 2026-10-02 批次 I 验证：`npm test` 295 文件 / 3495 通过 / 1 跳过，`npm run build`、`npm run docs:check`、`npm run ops:preferences-e2e`、`git diff --check` 通过；Codex 内置浏览器完成 light / dark AI 设置、action-editor、Lab 实测，Tauri dev 可启动真实透明桌宠窗口，但生产多窗口矩阵仍待专门入口与原生状态控制。
- 2026-10-02 批次 J：改用 Codex In-app Browser 的精确 viewport override 完成 `1100×760`、`820×620`、`560×420` 正式截图，覆盖 AI 设置列表、高级页与“新建 AI 连接”二级窗口；三档页面无横向溢出，二级窗口均完整落入视口，上述核心设置 surface 的浏览器截图验收缺口关闭。原生 WebView、透明宿主与九窗口主题矩阵仍待环境验收。
- 2026-10-02 批次 K：真实 `pet-chat` WebView 的主题 observe E2E 新增 `html/body/#app` computed 透明背景与 `color-scheme` 检查，且 `npm run ops:preferences-e2e` 在 packaged / dev-origin 全链路通过；`pet-theme.test.ts` 新增九视图入口契约，固定八个显式生产路由加默认桌宠路由都接入主题挂载。DOM 透明边界和入口覆盖已收敛，native compositor alpha、九窗口同时打开矩阵及 focus / visibility 追赶仍待环境验收，整体 goal 继续保持 doing。
