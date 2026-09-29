# OpenBitFun UI 视觉架构调查与 z-pet 借鉴方案

日期：2026-09-29。性质：外部源码调查与实施建议，尚非已批准的设计或架构变更。

## 结论

z-pet 已有 token、shell、primitive 和页面规范，基础方向可以保留。当前更突出的问题是：**视觉决策没有收敛到唯一负责的层，页面、适配层和共享控件仍能分别决定相同控件的颜色、状态与尺度。** 因此，逐页修复能改善局部，但不能稳定防止其他页面继续分叉。

OpenBitFun 最值得学习的是“语义设计变量 → 可替换主题 → 具有明确变体的真实组件 → 页面组合 → 实现边界检查”的完整链路。多主题能力也是验证这条链路是否闭合的手段：更换一套主题值，应能覆盖完整的控件状态与内容层级。

建议先收敛 z-pet 的颜色和组件所有权，以 AI 设置、高级页和一个真实二级窗口完成纵向试点；随后引入第二套配色验证覆盖，再推广到其他表面。无需为此迁移 React、引入 monorepo 或建设皮肤市场。

## 来源、版本与覆盖范围

- 官方仓库：[GCWing/OpenBitFun](https://github.com/GCWing/OpenBitFun)。本次查询 main 固定到 [71bc498a29381b7ccf5a96eb8bd026fa65c38a76](https://github.com/GCWing/OpenBitFun/commit/71bc498a29381b7ccf5a96eb8bd026fa65c38a76)，提交时间为 **2026-09-29 08:18:53 UTC**。这只是本次调查时的最新基线，不代表后续 main 不再变化。
- 通过官方 GitHub API 获取提交和完整树，从官方 codeload 获取同一 SHA 的源码。对上游的 design-system、web-ui、scripts 目录及颜色治理文档共 **4,370 个文件**核对 Git blob SHA-1，全部与官方树一致。
- 本机 `/Users/qzq/Project/BitFun` 停留在私人分支的 `024b0838`（2026-08-17），没有用于本报告的 OpenBitFun 架构结论，也没有被更新或覆盖。固定版本参考副本位于被忽略的 `local/reference/openbitfun-71bc498a/`。
- z-pet 的代码证据基于 `dd0715af2b04b34dbb981f620128ece422a5c8cd`，已包含 `970b76e3` 的普通 hover 中性化及此前页头按钮共享化；本文指出的是这些修复之后仍存在的边界问题。
- OpenBitFun 结论来自实现与契约交叉阅读，未启动完整应用，也未把上游检查配置当作实际测试通过的证据。
- z-pet 通过现有开发服务器观察高级页、AI 设置空列表及“添加连接”服务商选择窗口的 DOM 和 computed style；有效记录为 `1100×760`、DPR 2，页面 `scrollWidth=1100`。截图接口持续超时，因此这些观察只支持结构和样式解析事实，**不构成视觉观感验收**；本次没有执行三档窗口完整 QA。

## 1. 最新 OpenBitFun 如何统筹设计

### 1.1 设计系统与产品页面独立

当前源码已经有独立 `design-system/`，不能继续以旧 BitFun 的 `component-library` 作为现行结构。

| 层 | 源码位置 | 负责的视觉决策 |
| --- | --- | --- |
| 系统尺度 | `design-system/packages/design-tokens/` | 字体角色、间距、控件尺寸、圆角、动效、层级和 density |
| 主题值 | `design-system/packages/theme-openbitfun/` | reference 色阶、语义颜色、阴影、材质、透明度，以及浅/深/高对比模式 |
| 公共组件 | `design-system/packages/ui/` | 组件结构、交互、可访问性、稳定变体和尺寸；不依赖产品 store、route、Tauri 或具体主题 |
| 编写与预览工具 | `design-system/apps/design-lab/` | 从真实组件 registry 与 token catalog 生成预览和编辑入口 |
| 产品外观 | [appearance/](https://github.com/GCWing/OpenBitFun/tree/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/src/web-ui/src/infrastructure/appearance) | 选择、组合、校验、应用、保存和同步外观包，适配特殊 renderer |
| 页面与业务组合 | [app/](https://github.com/GCWing/OpenBitFun/tree/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/src/web-ui/src/app)、infrastructure/config 等 | 真实对象、业务状态、页面布局、文案和行为接线 |

证据：[设计系统入口](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/README.md)、[组件包约束](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/AGENTS.md)。注意依赖边界：公共 UI 消费系统/语义 token 名称；应用分别加载主题 CSS 和组件样式，UI 包本身不绑定具体主题包。

### 1.2 颜色按用途命名，组件不直接拿色板

主题 authoring 中有 `ref.color.neutral.*`、`ref.color.blue.*` 等基础色阶，但它们不生成面向组件的运行时 CSS 变量。组件使用的是用途，例如：

- `color.surface.chrome / scene / raised`：窗口与导航外壳、主内容面、浮层。
- `color.content.primary / secondary / disabled`：文本层级。
- `color.action.quiet.hover / pressed`、`color.selection.surface`、`color.focus.ring`：分别表达 hover、按下、选中和焦点。
- `color.status.danger.content / surface / border`：危险文字、背景和边界。
- `component.button.*`：具有稳定组件含义的按钮状态差异。

这让“所有背景一起变深”“所有绿色一起变紫”变成有语义的成套替换。尤其值得借鉴的是 **外壳、内容、浮层之间的明度关系**，以及 **hover、selected、focus 之间的语义分离**。

证据：[light 主题源](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/packages/theme-openbitfun/src/light.tokens.json)、[主题构建与模式选择](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/packages/theme-openbitfun/scripts/build.mjs#L170)、[颜色所有权规则](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/docs/architecture/theme-token-optimization.md)。

### 1.3 字体与密度也进入契约

它没有只把颜色抽成变量。`type.heading.*`、`type.body.*`、`type.label.*` 将字体、字号、字重、行高和字距作为一组角色提供；`PageHeader` 实际消费整组角色。密度使用同名 token 在 compact / comfortable / touch 下覆盖值，颜色模式、对比度、密度是独立轴。

对 z-pet 的启发是建立少量明确的“页标题、分组标题、控件标签、说明、正文”角色，以及紧凑/标准控件尺寸。不同页面可以选择不同角色和密度，但不需要各自重写一套相似的 CSS。这里的尺度是默认设计选项，不是用字号和圆角上限评判审美。

证据：[系统 token](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/packages/design-tokens/src/system.tokens.json)、[ThemeRoot](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/packages/ui/src/primitives/ThemeRoot/ThemeRoot.tsx#L5)、[PageHeader 字体消费](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/packages/ui/src/components/PageHeader/PageHeader.module.css#L36)。这些是设计系统支持能力，不等同于桌面产品已经向用户暴露全部模式开关。

### 1.4 复用的是完整控件，页面只选择变体

`Button` 提供 `variant`、`size`、`tone`、`loading`，由同一组件处理 disabled、busy、图标槽和文字溢出；CSS 在组件内部统一普通、hover、pressed、focus、disabled 状态。生产 `ConfigActionBar` 直接组合 `size="sm"` 的 fill 与 primary 按钮，保存状态只负责传入 loading/disabled。

设置页进一步组合 `PageHeader`、`FormSection`、`FieldGroup`、`ScrollArea`，并保留业务布局。这是一层很有用的中间结构：既不用每个页面从按钮重新拼起，也不用所有页面套相同大卡片。

证据：[Button 接口与结构](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/packages/ui/src/components/Button/Button.tsx#L10)、[Button 状态样式](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/packages/ui/src/components/Button/Button.module.css#L1)、[真实保存操作区](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/src/web-ui/src/infrastructure/config/components/common/ConfigActionBar.tsx#L47)、[真实设置组合](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/src/web-ui/src/infrastructure/config/components/common/ConfigPageLayout.tsx#L91)。

### 1.5 样式作用域、覆盖顺序、浮层都有 owner

公共组件使用 CSS Modules；显式声明 tokens、reset、base、components、overrides 的 cascade layers；对外提供 component/part/variant 数据属性作为稳定接入点。弹窗、菜单和 tooltip 通过共享 Portal 协调绘制顺序、dismiss、focus 和滚动锁，避免每页通过更大的 z-index 补洞。

这些机制降低了隐式耦合，但不应把 `@layer` 当成组件无法被覆盖的保证：普通未分层样式仍可压过分层样式。对 z-pet 引入 layer 时，必须同步迁移相关消费者并限制越界规则，不能只在入口加一行声明。

证据：[层顺序](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/packages/ui/src/styles/layers.css#L1)、[Portal](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/packages/ui/src/overlay/Portal.tsx#L64)。

### 1.6 预览与检查直接关联真实实现

`Button.meta.ts` 声明变体、状态和使用的 token；`ui/registry` 是组件目录事实源，Design Lab 由它派生导航、详情与 token 范围。因此预览修改必须最终回到真实组件，而不是维护另一份看起来正确的展示页。

颜色检查覆盖 raw color、缺失变量、fallback、旧 alias、未登记变量及近似颜色决策；baseline 要随技术债清理下降。`theme:visual-contract` 明确只是验收覆盖契约，不是截图或对比度已经通过的证明。

z-pet 可以借鉴“限制新增绕过共享层”的检查，不必复制上游的全部跨平台审计。现有 UI 参考 playground 可以继续使用，补齐真实控件的状态和主题对照即可。

证据：[Button metadata](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/packages/ui/src/components/Button/Button.meta.ts)、[Lab 消费 registry](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/design-system/apps/design-lab/src/App.tsx#L23)、[颜色检查实现](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/scripts/audit-theme-colors.mjs)、[视觉覆盖契约](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/scripts/theme-visual-governance-contract.json)。

## 2. 换主题是怎样实现的

源码注册了 9 个内置外观：Light、Monochrome、Slate、Dark、Midnight、China Style、China Night、Cyber、Tokyo Night 对应的 palette。具体显示名称由各 preset 与产品文案决定；这不是“9 个强调色”。

```text
主题选择 / 跟随系统
    ↓
内置 palette 或导入外观包
    ↓
与完整 light/dark 基准组合，校验 token 与可定制部件
    ↓
AppearanceRuntime 编译并应用
    ├─ root / chrome scope 的 canonical CSS 变量
    ├─ 受约束的部件与场景样式
    └─ Monaco / xterm / Mermaid / Canvas 等 renderer 配置
    ↓
保存选择、同步；失败时尝试恢复旧快照
```

以 Tokyo Night 为例，外壳是 `#1a1b26`，内容是 `#24283b`，面板是 `#2f334d`，文本、边框、强调色和 scrollbar 都有对应值。构建器将它们映射到同一组语义 token，不为每个主题复制业务页面。

切换时 `ThemeTokenAppearanceAdapter` 先移除旧外观写入的 root/scoped token，再写入下一套；runtime 对 renderer 提交失败有回滚逻辑，service 协调持久化和同步。这样能处理“切换后留下一部分旧颜色”“编辑器没有跟着换”等系统问题。

证据：[内置注册](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/src/web-ui/src/infrastructure/appearance/builtins/palettes.ts#L25)、[Tokyo Night](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/src/web-ui/src/infrastructure/appearance/builtins/tokyoNight.ts#L18)、[token 投影](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/src/web-ui/src/infrastructure/appearance/builtins/buildBuiltinAppearance.ts#L123)、[旧值清理](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/src/web-ui/src/infrastructure/appearance/adapters/ThemeTokenAppearanceAdapter.ts#L63)、[应用事务](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/src/web-ui/src/infrastructure/appearance/runtime/AppearanceRuntime.ts#L126)、[选择持久化](https://github.com/GCWing/OpenBitFun/blob/71bc498a29381b7ccf5a96eb8bd026fa65c38a76/src/web-ui/src/infrastructure/appearance/runtime/AppearanceService.ts#L476)。

边界：OpenBitFun 的 Appearance 已支持材质、部件规则、资源和特殊 renderer，范围远超换配色，部分 preset 也携带 geometry/motion 数据。z-pet 第一阶段只需要完整语义主题和轻量选择同步；密度、字体、配色分别管理。不要为了借鉴而引入外观编译器、动态背景或外观包协议。

源码比文档更新：`appearance-package-system.md` 仍有 schema v1 的旧表述；当前 `types/index.ts:2` 与构建器输出均是 v2。本报告以实现及颜色治理契约为准，未将旧文档直接当作当前事实。

## 3. z-pet 当前哪些边界还没有闭合

以下是实现证据及其含义，不是对整个页面的审美判定。不同任务使用不同尺寸、材质和布局本来就合理；问题在于是否由明确的公共变体或领域 owner 表达。

| 观察 | 当前代码 | 对一致性/主题的影响 |
| --- | --- | --- |
| 只有固定浅色基础，系统尺度和配色写在同一个 root | [tokens.css](../../../src/styles/tokens.css) 第 1 行、[base.css](../../../src/styles/base.css) 第 2 行 | 尚无可替换的完整主题边界；不能认为替换 accent 就完成主题支持 |
| AI 设置自行保存 accent 的透明色、边框和 focus ring | [console-ai-settings.css](../../../src/styles/console-ai-settings.css) 第 6 行 | 修改共享 accent 后，这些值仍会保留旧青绿，颜色 owner 重复 |
| 共享按钮还保留固定 focus 背景/阴影、固定白色主按钮文字 | [ui-primitives.css](../../../src/styles/ui-primitives.css) 第 33 行 | 换主题时无法仅依赖完整语义值；需要 focus 与 on-action 等配对角色。白字本身不一定错误，缺少主题契约才是问题 |
| 控制台 ghost、聊天历史按钮等通过 adapter 读取 context-menu/console 颜色 | [ui-primitive-adapters.css](../../../src/styles/ui-primitive-adapters.css) 第 1、13、34 行 | 普通控件外观受到其他 surface 的颜色定义影响，修改范围不直观 |
| adapter 仍实现一套完整弹窗面板，包含固定白色渐变、22px 圆角和较重阴影 | [ui-primitive-adapters.css](../../../src/styles/ui-primitive-adapters.css) 第 153 行 | 适配层承担了独立组件视觉，不能只靠全局 token 收敛二级窗口风格 |
| 页面直接重新声明按钮尺度、字体属性 | [console.css](../../../src/styles/console.css) 第 509、773 行，[console-ai-settings.css](../../../src/styles/console-ai-settings.css) 第 411 行 | 已认可的页头胶囊与正文紧凑按钮应保留，但可成为具名 size/context；目前相同组合仍靠散落的覆盖维护 |
| CSS 边界主要依赖全局 import 顺序 | [styles.css](../../../src/styles.css) 第 1 行、[styles.test.ts](../../../src/styles.test.ts) 第 9 行 | 先共享、后页面是合理起点，但顺序检查不能证明页面没有重新定义组件状态和配色 |

这些不是未使用的遗留样式：页头文字按钮通过 [workspace-header-actions.ts](../../../src/console/workspace-header-actions.ts) 第 67 行消费 ghost 类组合；聊天重命名在 [pet-chat-app.ts](../../../src/chat/pet-chat-app.ts) 第 403 行直接使用旧 dialog panel，第 411 行使用旧 input。因而只改共享 dialog，并不能保证这些真实消费者同步变化。

例如，当前高级页的紧凑按钮 computed style 为 30px 高、8px 圆角、12px 字体；AI 服务商选择窗口底部取消按钮为 30px 高、8px 圆角、13px 字体。这不能单独证明视觉缺陷，但说明同样的 primitive+业务 class 组合仍受上下文影响。治理应先判断这种区别是否有用途，再把认可的区别变成显式变体，不能机械地将所有按钮改成同一尺寸。

可以继续沿用：现有 `app-shell.css` 的窗口/滚动职责、`pet-ui-*` 命名、[ui-classes.ts](../../../src/console/ui-classes.ts) 的共享类接入点、已认可的 AI 设置与高级页结构、二级窗口基础类、真实 UI 参考入口、原生 TypeScript 和现有事件处理。桌宠舞台、聊天正文、画布和右键菜单仍需要独立的领域布局。

## 4. 建议的最小架构

在现有单包内建立清楚的责任边界即可，不要求立即搬目录。

```mermaid
flowchart TD
  S[系统尺度：字体角色、间距、尺寸、圆角] --> C[共享控件：变体、结构、完整状态]
  T[主题：surface、content、action、status、focus] --> C
  C --> P[组合模式：设置行、操作区、二级窗口]
  P --> V[页面：对象、业务接线、领域布局]
  R[主题选择与跨窗口同步] --> T
  C --> Q[真实组件状态预览]
  T --> Q
```

1. **拆开系统尺度和主题值。** 扩展现有 token 时优先补齐 surface 层级、action 状态、on-action 文本、selection、focus、status、overlay/scrim。保留当前灰白青绿作为默认主题；其他配色使用同一组键，不向页面新增主题分支。
2. **为组件提供有限、显式的变化入口。** 从现有 `ui-classes.ts` 和 renderer 接入点演进，按需要使用原生 TS 渲染 helper 封装 `button`、`icon-button`、`field`、`select-menu`、`dialog` 等，统一 class/data 属性、状态与必要 ARIA；页面传入 variant、size、tone 和业务事件，不再自己定义 hover/focus 配色。无需完整组件框架改造。
3. **把重复的结构提升为少量组合模式。** 优先设置行、分组、页头操作区、二级窗口 header/body/footer；画布、资源卡与陪伴聊天保留自己的内容结构。组合模式只统筹真实重复部分。
4. **收缩 adapter。** 按真实消费者逐个迁移，迁移一个就删除对应旧视觉定义。真正的领域差异应归属于该领域或具名组件变体，避免 adapter 成为长期第二套组件库。
5. **主题选择归应用偏好。** 接入现有 preferences/跨窗口机制，初始化时尽早应用，已打开的控制台、聊天、快捷输入和菜单保持一致。桌宠透明窗口保留透明宿主；不能照抄 OpenBitFun 给 document/body 填背景的实现。主题偏好不自动写入角色 `.zpet` 内容包。

上面的目录边界和 API 是建议，下一轮实施时需按现有实际消费者确认；没有修改长期架构或用户认可的视觉方向。

## 5. 实施顺序与验收

| 阶段 | 可审阅的结果 | 通过条件 |
| --- | --- | --- |
| A：一条完整试点 | AI 设置、高级页、一个真实二级窗口的控件与主题责任收敛 | 同一语义控件使用公共变体；删除对应页面/adapter 重复状态定义；保持认可的任务布局 |
| B：第二套主题压力验证 | 默认主题 + 一套深色主题；彩色变体随后补充 | 页面无需新增配色 CSS；默认/hover/pressed/selected/focus/disabled/loading 都可读；弹层与宿主一致，切回无旧色残留 |
| C：推广与删除兼容层 | 聊天 chrome、套组/图库操作、菜单/快捷输入逐面迁移 | 有迁移清单与实际消费者；每迁移一部分同步减少 adapter；消息内容、图片/画布语义得到单独检查 |
| D：防止回退 | 小范围实现边界检查 + 状态预览 | 新增普通 UI raw color、未定义主题键、跨层旧 alias/控件外观重定义可被发现；不靠提高豁免上限通过 |

每阶段都需检查真实用户流程；共享组件状态台只能补充，不能替代真实页面。浏览器按本仓库 `1100×760`、`820×620`、`560×420` 档位验证，并覆盖中文长文本、空数据、错误、菜单、键盘焦点与滚动。多窗口初始化、主题同步和透明桌宠宿主需要实际 WebView 验证；DComp 仍按仓库约定不作为默认门禁。

检查规则应限制**错误的依赖和重复所有权**，而不是统计圆角/字号/卡片数量来评分。保留有用途的视觉差异，按具体语义登记；OpenBitFun 的审计复杂度不需要整体移植。

## 6. 本轮交付边界

本轮仅新增调查报告与 material 索引，外部源码保存在忽略目录；未改生产 UI、主题设置或持久化逻辑，未提交/推送。实施建议需转化为后续明确任务后推进。
