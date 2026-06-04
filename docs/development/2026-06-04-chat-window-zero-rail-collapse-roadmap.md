# Chat Window Zero Rail Collapse Roadmap

> 类型：development task plan
> 创建日期：2026-06-04
> 状态：active
> 前置讨论：聊天窗口左侧会话栏收起后仍保留一条约 96px 的白色竖栏，用来同时容纳 macOS 红绿灯安全区、折叠按钮、新建与搜索入口；视觉上显得过宽、过重
> 前置文档：`docs/design/DESIGN.md`、`docs/design/chat-window-ui-design.md`、`docs/design/ui-governance.md`、`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/host-shell-windowing.done.md`
> 关联实现：`src/chat/pet-chat-app.ts`、`src/styles/app-shell.css`、`src/styles/chat.css`、`src/styles/tokens.css`、`src/shell/pet-chat-window.ts`
> 关联测试：`src/chat/pet-chat-app.test.ts`、`src/styles-chat.test.ts`、`src/styles-shared-ui.test.ts`、`src/shell/pet-chat-window.test.ts`

## 背景

当前聊天窗口使用 Tauri overlay titlebar：

- `src/shell/pet-chat-window.ts` 创建 `pet-chat` 窗口时设置 `decorations: true`、`titleBarStyle: 'overlay'`、`hiddenTitle: true`；
- macOS 红绿灯位置由 `trafficLightPosition: new LogicalPosition(16, 18)` 指定；
- Web 内容需要通过 `data-tauri-drag-region` 自己提供可拖拽区域，并让按钮区域显式退出拖拽。

这套壳层方向本身是合理的：系统红绿灯保留原生行为，页面内容可以铺到窗口顶部。但当前聊天 UI 把两个职责揉在了一起：

- 会话历史栏负责显示新建、搜索、历史记录和会话菜单；
- 同一条左侧栏又负责为 macOS 红绿灯留出安全空间；
- 折叠时历史内容虽然隐藏了，侧栏容器仍以 `96px` 宽度保留，并继续显示折叠、新建和搜索图标。

结果是：收起会话栏后，用户看到的不是“历史栏消失”，而是一条比较宽的白色工具竖栏。它在浅色三栏布局里会比中间聊天区更抢眼，也让“收纳”的语义不够彻底。

## 参考结论

从 Codex 桌面截图和 Cherry Studio 类聊天窗口的形态看，更自然的分层是：

- 窗口级按钮放在红绿灯旁边，属于 titlebar / chrome toolbar；
- 侧栏展开时，左侧历史列表从窗口左边进入，并在顶部避开红绿灯区域；
- 侧栏收起时，历史栏彻底离开布局，不保留一条聊天历史 rail；
- 红绿灯旁的按钮仍然可见，用来重新展开历史栏、创建新会话或承接窗口级导航；
- 主工作区在收起态可以真正贴近窗口左侧，从视觉上形成“只剩当前聊天”的状态。

这个思路不要求自绘 macOS 红绿灯，也不要求放弃 Tauri overlay titlebar。关键是把“红绿灯安全区”和“聊天历史栏宽度”解耦：红绿灯旁的按钮是窗口 chrome，历史栏是内容导航。

## 产品决策

聊天历史栏折叠态应从“窄 rail”改为“零宽隐藏”。

目标心智是：

```text
收起历史，就是把历史收起来。
红绿灯旁留下的是窗口工具，不是半条历史栏。
```

具体规则：

- 折叠后不保留 `.pet-chat-history` 的可见背景、边框、宽度或按钮竖栏；
- 红绿灯旁保留一个横向 titlebar toolbar，至少包含历史栏展开按钮；
- 新建会话、搜索等动作可以在 titlebar toolbar 中保留为图标按钮，也可以先只保留展开入口；第一版推荐保留展开入口和新建入口，搜索入口在展开历史栏后继续使用；
- titlebar toolbar 是窗口级 chrome，不展示“聊天记录”标题、不承接会话列表、不做数据库管理面板；
- 展开历史栏后，历史栏恢复当前会话管理能力，包括新建、搜索、最近会话、右键重命名 / 删除；
- 窄窗口 fallback 仍优先保证消息和 composer 可读，不把桌面端收起态误设计成移动端底栏。

## 目标

- 消除收起态 96px 白色竖条；
- 将 macOS 红绿灯安全区、窗口拖拽区和聊天历史栏宽度解耦；
- 在窗口顶部建立轻量 titlebar toolbar，承接折叠/展开等窗口级按钮；
- 让 `.pet-chat-history` 在折叠态不占 grid 宽度，且不显示 border / background；
- 保持 Tauri 原生红绿灯、overlay titlebar 和 hidden title；
- 保持当前聊天历史、会话切换、搜索、重命名、删除和 composer 行为；
- 更新 CSS contract 与 DOM 测试，使“零宽折叠”成为新约束；
- 实现稳定后回填 `docs/design/chat-window-ui-design.md`，替换当前“折叠态仍需保留足够 rail 宽度”的长期规范。

## 非目标

- 不自绘 macOS 红绿灯；
- 不改成 frameless custom window；
- 不把聊天窗口做成通用 IDE / agent 工作台；
- 不改变聊天数据库、会话 schema、附件存储或 AI provider 配置；
- 不恢复右侧 companion stage 的局部三点菜单；
- 不把左侧历史栏迁移成悬浮大卡片或抽屉式遮罩；桌面默认仍是稳定三栏布局，只是折叠态真正归零。

## 目标布局

### 展开态

展开态仍保持三栏：

```text
+-------------------------------------------------------------+
| 红绿灯  titlebar toolbar / drag region                      |
|                                                             |
| [history sidebar] [chat workspace] [companion stage]         |
+-------------------------------------------------------------+
```

历史栏宽度仍可沿用 `clamp(236px, 24vw, 268px)`。历史栏顶部需要避开红绿灯和 titlebar toolbar，避免品牌、折叠按钮或搜索入口与系统按钮重叠。

### 收起态

收起态应变成：

```text
+-------------------------------------------------------------+
| 红绿灯  [展开] [新建]     drag region                       |
|                                                             |
| [chat workspace]                         [companion stage]   |
+-------------------------------------------------------------+
```

此时：

- grid 不再给左侧历史栏分配 96px；
- 第一版推荐继续渲染 `.pet-chat-history`，但把它作为 `width: 0` 的 grid 项保留在 DOM 中，避免后续 `.pet-chat-workspace` 和 `.pet-chat-companion-stage` 因 CSS grid 自动排布而错列；
- 折叠态 `.pet-chat-history` 应 `aria-hidden="true"`，并通过 `inert` 或等效方式让内部按钮退出 tab order；不能留下可见背景和右边框；
- 如果未来选择折叠态不渲染 `<aside>` 或使用 `hidden`，必须同时给 workspace / companion stage 增加显式 grid placement，不能只删除第一列 DOM；
- titlebar toolbar 以绝对定位或 shell 内固定区域覆盖在窗口顶部，z-index 高于工作区；
- toolbar 中的按钮必须 `data-tauri-drag-region="false"`；
- toolbar 周围空白继续是可拖拽区域；
- 中间工作区左侧 padding 需要在收起态补偿红绿灯与 toolbar 的顶部占位，避免聊天 header 与 toolbar 重叠。

## 技术方案

### 状态模型

继续保留 `isSidebarCollapsed`，但语义调整为：

- `false`：历史栏展开，占用左侧 grid column；
- `true`：历史栏隐藏，不占主布局宽度；titlebar toolbar 提供恢复入口。

不要新增第二套“compact rail mode”。如果后续需要支持 pin / auto-hide，可以另加 `sidebarMode: "open" | "hidden" | "overlay"`，但第一版只需要把现有 boolean 的视觉语义改正。

### DOM 调整

在 `src/chat/pet-chat-app.ts` 中引入独立 titlebar toolbar：

- 放在 `.pet-chat-shell` 的直接子节点，和 `.pet-shell-titlebar-drag-region` 同级；
- 使用类似 `data-chat-titlebar-toolbar` 的稳定测试选择器；
- 折叠 / 展开按钮迁移到 toolbar，或至少在 toolbar 中保留第二个同源按钮；如果页面同时存在两个 toggle，事件绑定和 aria 同步必须使用 `querySelectorAll` 或拆分 selector 后复用同一个 handler，不能继续只绑定第一个 `[data-chat-sidebar-toggle]`；
- 按钮使用现有 `.pet-ui-icon-button` primitive，保持低噪音图标按钮；
- toolbar 按钮都设置 `data-tauri-drag-region="false"`；
- `.pet-chat-sidebar__top` 不再承担唯一折叠入口；展开态可以保留一个内部折叠按钮，但它应与 toolbar 共享状态和 aria label。

第一版推荐结构：

```html
<main class="pet-chat-shell" data-chat-sidebar-collapsed="true">
  <div class="pet-shell-titlebar-drag-region" data-tauri-drag-region></div>
  <div class="pet-chat-titlebar-toolbar" data-chat-titlebar-toolbar data-tauri-drag-region="false">
    <button data-chat-sidebar-toggle>...</button>
    <button data-chat-titlebar-new-session>...</button>
  </div>
  <aside class="pet-chat-history" data-chat-history-panel aria-hidden="true" inert>...</aside>
  <section class="pet-chat-workspace">...</section>
  <aside class="pet-chat-companion-stage">...</aside>
</main>
```

如果同一个 `data-chat-new-session` 同时出现在历史栏和 toolbar，会让事件绑定和测试变复杂。更稳妥的做法是抽象一个 `data-chat-titlebar-new-session`，click handler 复用同一个 `startNewSession` 逻辑。

### CSS 调整

优先修改 `src/styles/tokens.css` 与 `src/styles/app-shell.css`：

- 将 `--pet-ui-shell-chat-sidebar-collapsed-width` 从 `96px` 改为 `0px`，或新增 `--pet-ui-shell-chat-sidebar-hidden-width: 0px` 并让聊天收起态使用它；
- `.pet-chat-shell[data-chat-sidebar-collapsed="true"]` 设置 `--pet-chat-sidebar-width: 0px`；
- `.pet-chat-history` 在折叠态应取消可见边界：`border-right-color: transparent`、`background: transparent`、`pointer-events: none`，并确保 width 为 0；
- 折叠态建议保留 `<aside>` 作为 0 宽 grid 项；如果选择不渲染 `<aside>`，CSS contract 必须显式锁定 workspace / companion stage 的 grid placement，防止自动排布回归；
- `.pet-chat-shell > .pet-shell-titlebar-drag-region` 不再用 `left: var(--pet-chat-sidebar-width)` 作为红绿灯避让逻辑，应改为固定避开 toolbar 的 left，或直接覆盖全宽并由 toolbar/button 用 `data-tauri-drag-region="false"` 排除；
- 新增 `.pet-chat-titlebar-toolbar`，位置建议：
  - `position: absolute`;
  - `top: 12px`;
  - `left: var(--pet-chat-titlebar-toolbar-left, 132px)` 左右，避开 `trafficLightPosition(16,18)` 下约 112px 的红绿灯区域；最终数值应通过 macOS 实测校准，browser preview / 非 macOS 可使用 token fallback；
  - `height: 32px`;
  - `display: flex`;
  - `gap: 6px`;
  - `z-index` 高于 drag region；
- 收起态 `.pet-chat-workspace` 顶部 padding 至少保留 `var(--pet-chat-titlebar-safe-top)` 附近的安全空间；展开态可以继续由左侧栏顶部承担视觉避让。

不要通过扩大左侧 padding 来伪造一条透明 rail。用户关心的是视觉和空间都收起来。

### Tauri 窗口配置

`src/shell/pet-chat-window.ts` 第一版应继续保留：

- `decorations: true`;
- `titleBarStyle: 'overlay'`;
- `hiddenTitle: true`;
- `trafficLightPosition: new LogicalPosition(16, 18)`;

只有当 titlebar toolbar 与红绿灯发生不可接受的碰撞时，才微调 `trafficLightPosition` 或 toolbar left。不要为了这个改造切换到自绘窗口，因为那会扩大 macOS、Windows 和 Linux 的壳层验证成本。

### 可访问性与交互

- 折叠按钮 aria label 在展开态为 `折叠对话栏`，收起态为 `展开对话栏`；
- 如果折叠后历史栏仍保留在 DOM 中，应设置 `aria-hidden="true"`，并确保内部按钮不在 tab order 中；
- 鼠标点击折叠按钮后继续移除 pointer focus，保留现有“鼠标点击不留下焦点圈，键盘操作保留焦点可见”的测试意图；
- 搜索按钮如果不进入收起态 toolbar，用户点击搜索入口时应先展开历史栏再聚焦搜索框；
- toolbar 不能覆盖 composer、消息 hover 操作栏或 companion stage 交互区域。
- 720px 以下窄窗口 fallback 仍使用桌面窗口内的受限布局，不切换成移动端导航；折叠态必须同样隐藏 history 区域，不能把 96px 左 rail 变成顶部横向 history 条。

## 代码落点

- `src/chat/pet-chat-app.ts`：拆出 titlebar toolbar DOM、调整折叠按钮位置、复用新建 / 搜索 handler、折叠态 history aria / hidden 状态；
- `src/styles/tokens.css`：新增或调整 chat sidebar hidden width token；
- `src/styles/app-shell.css`：调整 grid、drag region、history hidden state、titlebar toolbar 基础布局；
- `src/styles/chat.css`：删除 compact rail 的隐藏文案 / action rail 规则，补充 toolbar 内按钮和展开态 history top 区规则；
- `src/shell/pet-chat-window.ts`：原则上不改；如实测碰撞再调整 `trafficLightPosition`；
- `docs/design/chat-window-ui-design.md`：落地后更新长期视觉规范；
- `docs/design/ui-governance.md`：如果 titlebar toolbar 成为可复用 shell primitive，再补充 shared chrome toolbar 约束。

## 测试落点

- `src/chat/pet-chat-app.test.ts`：
  - 把 “collapses the conversation sidebar into a compact action rail” 改成 “collapsed state hides history sidebar and leaves titlebar toolbar toggle visible”；
  - 断言 `data-chat-titlebar-toolbar` 存在；
  - 断言 toolbar 按钮 `data-tauri-drag-region="false"`；
  - 断言折叠后 history panel `aria-hidden="true"`，并通过 `inert` 或等效方式退出 tab order；
  - 如果 toolbar 与 history 内都存在折叠按钮，断言两个按钮都能触发同一个折叠 / 展开行为；
  - 保留 pointer focus / keyboard focus 行为测试；
  - 避免同一个动作因为 toolbar 与 history 内重复按钮被绑定两次。
- `src/styles-chat.test.ts`：
  - 不再断言 `--pet-ui-shell-chat-sidebar-collapsed-width: 96px`；
  - 断言收起态 sidebar width 为 0 或 history 不可见；
  - 断言收起态无可见 `border-right` / `background` rail；
  - 断言 `.pet-chat-titlebar-toolbar` 位于 titlebar 安全区，并且按钮不会落入 drag region；
  - 更新 `.pet-shell-titlebar-drag-region` 的 left 规则，不再跟随 sidebar width。
  - 断言 `@media (max-width: 720px)` 下收起态 history 不占顶部 row、不显示横向 history 条，workspace 与 companion stage 仍保持可读布局。
- `src/styles-shared-ui.test.ts`：
  - 如果 shared token 里仍有 collapsed width，确认它不再表达聊天历史 rail；
  - 如果新增 toolbar primitive，补充对应 contract。
- `src/shell/pet-chat-window.test.ts`：
  - 保留 overlay / hiddenTitle / trafficLightPosition 断言；
  - 只有实际调整红绿灯位置时才更新坐标。

## 分波次实现

### Wave 0：文档与设计决策

目标：

- 把“零宽收起历史栏”列为 active 开发路线；
- 明确当前 96px rail 是旧设计约束，不是 bug；
- 明确新路线不自绘红绿灯、不改聊天数据层。

验收：

- 本文存在并列入 `docs/development/README.md` Active；
- 文档包含代码落点、测试落点和长期文档回填要求。

### Wave 1：DOM 与状态拆分

目标：

- 在 `.pet-chat-shell` 下新增 titlebar toolbar；
- 折叠入口从 history rail 迁移到 toolbar；
- 收起态 history panel 不参与可访问树和 tab order；
- 新建会话入口可以从 toolbar 触发，并复用原有逻辑。
- 若 toolbar 与 history 内同时保留折叠按钮，事件绑定和 aria label 同步必须覆盖全部按钮。

验收：

- `src/chat/pet-chat-app.test.ts` 覆盖 toolbar、drag-region 排除和 history hidden；
- 折叠 / 展开状态 aria label 正确；
- 搜索、新建、会话切换不回归。

### Wave 2：CSS 零宽收起

目标：

- 收起态移除 96px 可见 rail；
- 调整 grid、drag region 和 toolbar 定位；
- 保证 workspace、header、composer 与 toolbar 不重叠；
- 保持右侧 companion stage 尺寸稳定。
- 窄窗口 fallback 下，收起态也必须隐藏 history 区域，不能退化成顶部横向历史栏。

验收：

- `src/styles-chat.test.ts` 明确约束收起态无可见 rail；
- 展开态仍为约 236-268px 历史栏；
- 收起态 workspace 左侧没有历史栏背景或边框残留；
- `prefers-reduced-motion` 下折叠动画仍低风险。

### Wave 3：桌面窗口视觉 QA

目标：

- 在 Tauri chat window 中实测 macOS 红绿灯、toolbar、drag region 和按钮点击；
- 分别检查展开态、收起态、窄窗口 fallback；
- 检查输入框、route chip、附件缩略图、消息操作栏和右侧桌宠舞台没有被 toolbar 遮挡。

验收：

- `npm test` 通过；
- `npm run build` 通过；
- `npm run tauri dev` 下手动确认：
  - 红绿灯可用；
  - 顶部空白可拖拽窗口；
  - toolbar 按钮可点击；
  - 收起态无 96px 竖条；
  - 展开态历史栏不撞红绿灯；
  - companion stage 不被裁切。

### Wave 4：长期文档回填

目标：

- 更新 `docs/design/chat-window-ui-design.md`，把“折叠态仍需保留足够 rail 宽度”替换为“折叠态隐藏历史栏，titlebar toolbar 保留窗口级入口”；
- 如抽出 shared toolbar primitive，同步 `docs/design/ui-governance.md`；
- 若实现调整 Tauri window 配置，同步 `docs/architecture/host-shell-windowing.done.md`。

验收：

- development 文档中的路线与长期设计文档不矛盾；
- 如果路线已完成并完成长期回填，把本文移动到 `docs/development/done/` 并更新 README。

## 风险与注意事项

- overlay titlebar 下的拖拽区域很容易吞掉按钮点击，toolbar 和按钮必须显式排除 drag region；
- macOS 红绿灯位置是物理窗口 chrome，不会参与 DOM layout，toolbar left/top 需要通过实测校准；
- 如果折叠态不渲染 history panel，现有测试和事件绑定需要避免查询空节点时报错；
- 如果折叠态删除或 `hidden` history panel，需要显式指定 workspace / companion stage 的 grid placement，否则 CSS grid 自动排布可能导致列错位；第一版推荐保留 0 宽 aside；
- 如果 toolbar 与 history 内同时出现折叠按钮，要避免 `querySelector('[data-chat-sidebar-toggle]')` 只绑定第一个按钮；
- 如果 toolbar 与 history 内同时出现新建按钮，要避免同一 selector 导致重复绑定或测试误点；
- CSS contract 当前明确锁定 `96px` rail，必须同步更新测试，避免实现和旧约束互相打架；
- 窄窗口 fallback 不能直接照搬桌面 titlebar toolbar 位置，否则可能和横向历史区重叠。

## 当前结论

这次改造的本质不是“把侧栏做窄一点”，而是重新划清职责：

- macOS 红绿灯避让属于 window chrome；
- 折叠、展开、新建这类全局按钮属于 titlebar toolbar；
- 聊天历史栏只在展开时负责历史记录；
- 收起态应让历史栏从视觉和布局上都真正消失。

这样聊天窗口收起历史后，会更接近 Codex / Cherry Studio 一类桌面聊天产品的成熟形态，也更符合 `z-pet` 当前低噪音、Apple-like 的聊天窗口方向。
