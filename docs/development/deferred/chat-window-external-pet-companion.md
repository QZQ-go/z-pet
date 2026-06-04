# Chat Window External Pet Companion Roadmap

> 类型：development task plan
> 创建日期：2026-06-04
> 状态：deferred / post-MVP
> 前置草案：`docs/draft/chat-window-external-pet-companion.md`
> 前置文档：`docs/product/AI桌宠聊天产品说明.md`、`docs/design/chat-window-ui-design.md`、`docs/design/context-menu-ui-design.md`、`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`
> 当前替代路线：`docs/development/2026-06-04-unified-pet-presence-chat-roadmap.md`

> 暂缓说明：2026-06-04 评审后，外置主桌宠编队方向暂缓到 post-MVP。主要原因是多显示器、窗口贴边、焦点层级、用户拖动接管和潜在“卡扣 / 重新吸附”体验会显著扩大首版发布风险。MVP 继续沿用更稳定的聊天内 embedded companion stage，但收窄右侧舞台职责、删除局部菜单，并避免右侧舞台变成第二控制面。
>
> 2026-06-04 追加说明：新的 active 路线不是重启本文的“外置主桌宠窗口编队”，而是把聊天内 companion stage 收束为同一只当前桌宠的 `chatDocked` Presence。也就是说，技术上仍优先使用聊天窗口内 renderer，但产品和控制入口必须表现为同一只桌宠，而不是第二个陪伴体。

## 背景

当前聊天窗口已经落地过一版右侧 embedded companion stage：`pet-chat` 窗口内部包含会话栏、聊天区和右侧桌宠舞台，打开聊天时通过 handoff 隐藏主桌宠窗口，并把 presence / emotion / action feedback 优先路由到聊天内 runtime。

这条路线证明了“聊天时要有桌宠陪伴”的产品方向，但实际 UI 和工程维护上开始暴露成本：

- 右侧栏需要额外维护舞台菜单、舞台布局、舞台背景、地面阴影和 embedded runtime；
- 聊天窗口内部会同时承担聊天产品与桌宠舞台产品，响应式和素材比例适配压力变大；
- embedded stage 和主桌宠窗口形成两套可见表面，需要持续维护隐藏、恢复和事件优先级；
- 右侧局部菜单容易变成第二套控制面，和主桌宠右键菜单、控制台入口发生职责重叠。

曾评估采纳 `docs/draft/chat-window-external-pet-companion.md` 的方向：**聊天窗口不再内嵌右侧桌宠舞台，而是把现有主桌宠窗口移动到聊天窗口旁边，临时组成外置陪伴编队。**

当前结论调整为：该方向有辨识度，但不作为 MVP 默认开发路线。后续仅在明确需要外置窗口编队体验，且有余裕处理多显示器与窗口交互细节时重启。

## 产品决策

新的聊天陪伴体验遵守三条明确决策：

1. **删除聊天右侧舞台菜单**：截图红色标注处的三点菜单不再保留。聊天窗口内部不再提供独立 companion stage 菜单；与桌宠相关的快捷动作复用主桌宠窗口现有右键菜单。
2. **外置桌宠纵向居中**：聊天打开期间，桌宠窗口贴靠聊天窗口外侧时，应以聊天窗口可用高度为参照做纵向居中，而不是贴顶、贴底或跟随 composer 底部。
3. **保留舞台阴影设计**：外置不是把桌宠变成漂浮裁切图。主桌宠仍保留当前桌宠窗口内的舞台感和脚下阴影 / floor 设计，让用户感到桌宠站在聊天窗口旁边陪聊。

换句话说，新的心智不是“桌宠进入聊天窗口右侧栏”，而是“桌宠从桌面走到聊天窗口旁边陪我聊天”。它仍然是一只桌面宠物，只是在聊天打开期间和聊天窗口形成临时编队。

## 目标

- `pet-chat` 默认布局回到会话栏 + 聊天工作区，不再渲染右侧 embedded companion stage；
- 删除或停用聊天内 companion stage 三点菜单、菜单动作和相关事件绑定；
- 打开聊天时保持主桌宠窗口可见，并移动到聊天窗口右侧；右侧空间不足时选择左侧或屏幕内最近安全位置；
- 外置桌宠窗口相对聊天窗口纵向居中，并在聊天窗口 move / resize / focus 时重新定位；
- 外置桌宠继续使用主桌宠 runtime、主桌宠窗口样式、现有 `.pet-context-menu` 右键菜单和脚下阴影；
- 聊天 lifecycle、thinking presence、assistant emoji emotion、AI action suggestion 和错误反馈优先作用到主桌宠 runtime；
- 打开聊天时无论主桌宠此前是否可见，都临时显示 `main` 并进入外置编队；
- 聊天关闭、异常销毁、打开失败或 handoff 恢复时，桌宠回到打开聊天前的位置；显隐状态按聊天期间用户是否显式介入决定；
- 保持浏览器开发 fallback 可用：没有 Tauri 窗口能力时，聊天页面仍可作为普通聊天页面运行。

## 非目标

- 不把主桌宠原生窗口嵌入 `pet-chat`；
- 不继续维护聊天内 embedded runtime 作为默认陪伴表面；
- 不在聊天窗口右侧新增状态卡、设置入口、动作编辑入口或第二套控制台；
- 不让聊天内部菜单复制主桌宠右键菜单动作；
- 不在第一版实现用户可配置的停靠边、编队动画、卡扣 / 重新吸附、复杂吸附规则或多宠编队；
- 不改变桌宠套组、素材、动作组或 AI provider 的长期数据结构；
- 不让聊天窗口直接持有主桌宠持久化坐标事实，恢复仍以 shell / main window controller 为准。

## 体验规则

### 外置编队

打开聊天后，应用应记录主桌宠打开前的位置、可见性和相关 visibility reason。随后创建或聚焦 `pet-chat`，临时显示 `main`，并把主桌宠窗口移动到聊天窗口外侧。

这条规则不依赖主桌宠打开前是否可见：如果用户主动从任一入口呼出聊天窗口，就视为本次聊天需要桌宠陪伴，controller 应把 `main` 显示出来并固定到聊天窗口旁边。这里的显示是聊天会话态的一部分，不等同于改写日常桌宠可见性偏好。

默认停靠策略：

- 优先停靠在聊天窗口右侧；
- 如果右侧剩余空间不足以完整显示桌宠窗口，则停靠到左侧；
- 如果左右都不足，则把桌宠放到当前显示器可见区域内的最近安全位置；
- 位置计算应给窗口阴影、透明边界和 macOS 屏幕安全区域留出余量；
- 重新定位时不改变用户当前桌宠缩放。

纵向定位：

- 以聊天窗口外框高度为主参照，计算桌宠窗口中心点；
- 桌宠窗口的视觉主体可以因为素材留白略微偏上或偏下，但窗口整体应呈现“在聊天窗口旁边纵向居中”；
- 不跟随消息区滚动、composer 高度或聊天内容高度漂移；
- 如果屏幕高度不足，优先完整保留桌宠窗口在可见区域内，再做最小位移修正。

### 菜单与控制入口

聊天窗口内部不再渲染 companion stage 菜单。需要保留的入口分工如下：

- 聊天设置、provider / model route chip 仍属于 composer 和 AI 设置链路；
- 会话重命名 / 删除仍属于会话列表右键菜单；
- 桌宠相关动作统一通过主桌宠窗口右键菜单进入，包括聊天、桌宠实验室、设置、AI 设置、调整大小、隐藏桌宠和关闭桌宠；
- 外置陪伴期间主桌宠右键菜单继续遵守 `docs/design/context-menu-ui-design.md`，保持轻量快捷入口，而不是变成聊天右栏菜单。

实现上，`src/chat/pet-chat-app.ts` 中与 `renderCompanionStageMenu()`、`data-chat-companion-menu-trigger` 和 `data-chat-companion-action` 相关的默认路径应删除或停用；不应用隐藏 CSS 留下不可达 UI。

### 舞台阴影

外置桌宠使用主桌宠窗口，因此应保留当前桌宠运行时的 stage / subject frame / shadow 视觉。实现时不要为了贴靠聊天窗口而裁掉脚下阴影或压缩透明边界。

验收时需要关注：

- 桌宠脚下阴影在聊天旁边可见；
- 阴影不会被主窗口透明边界或屏幕边缘截断；
- 调整桌宠大小后，阴影和主体仍按既有桌宠窗口规则一起缩放；
- 右键菜单打开时，菜单阴影和桌宠舞台阴影互不遮挡到不可读。

### 用户手动移动桌宠

第一版采用保守规则：聊天打开期间，如果用户手动拖动主桌宠窗口，视为用户临时接管位置，暂停自动跟随当前聊天窗口。

后续恢复规则：

- 聊天窗口继续打开时，不再强行把桌宠吸回编队位置；
- 用户关闭聊天后，仍恢复到打开聊天前的位置，除非后续产品明确要把聊天期间手动位置当作新桌面位置；
- 如果用户再次从右键菜单或聊天入口触发“重新贴靠”，可另行设计显式动作，第一版不做。

技术判定上，第一版不做“卡扣 / 重新吸附 / 拖回自动贴靠”这类高级规则。controller 只需要区分自己触发的 programmatic move 和用户手动移动：

- controller 每次移动 `main` 时记录本次目标位置，并开启一个短暂 suppression window；
- suppression window 内收到的 `main` move 事件，如果位置接近目标位置，视为 controller 自己移动导致，不触发用户接管；
- suppression window 外收到的 `main` move 事件，或位置明显偏离目标位置的 move 事件，视为用户手动移动，当前聊天期间进入 manual override；
- manual override 后，聊天窗口 move / resize 只更新内部目标位置和诊断，不再自动移动 `main`；
- 第一版不提供自动重新吸附；后续如需“拖回聊天旁边重新卡住”，另开 post-MVP 设计。

### 聊天期间显隐状态

外置陪伴复用 `main` 主桌宠窗口，因此聊天期间用户仍可以通过主桌宠右键菜单或系统级入口隐藏 / 显示桌宠。

显隐优先级规则：

- 打开聊天时，controller 总是临时显示 `main` 并进入外置编队，不保留“打开前是隐藏所以聊天也隐藏”的行为；
- 如果聊天期间用户没有显式隐藏或显示主桌宠，关闭聊天后恢复打开聊天前的可见性与 visibility reason；
- 如果聊天期间用户显式隐藏主桌宠，聊天继续运行，但 controller 不应立刻把它重新显示；关闭聊天后保持用户隐藏意图；
- 如果聊天期间用户显式显示主桌宠，controller 应重新把它贴回聊天窗口外侧；关闭聊天后恢复打开聊天前位置，显隐状态保留用户最后一次显式选择；
- 打开失败、窗口销毁或恢复失败时，不得因为旧 handoff 快照覆盖用户在聊天期间做出的显式显隐选择。

## 技术方案

### Handoff 语义调整

现有 `src/shell/pet-chat-handoff.ts` 的核心语义是等待聊天内 companion stage ready 后隐藏主桌宠。新路线需要改成外置编队 controller，旧 embedded stage handoff 从第一波实现开始就退出默认路径：

```text
desktop
  -> externalCompanionPending
  -> externalCompanionActive
  -> recovering
  -> desktop
```

状态含义：

- `desktop`：聊天未接管桌宠位置，主桌宠按日常桌面规则运行；
- `externalCompanionPending`：`pet-chat` 正在创建或聚焦，准备读取聊天窗口与主桌宠窗口 geometry；
- `externalCompanionActive`：主桌宠窗口已显示并移动到聊天窗口外侧，聊天 feedback target 为主桌宠 runtime；
- `recovering`：聊天关闭、异常、窗口事件失败或用户隐藏桌宠后，controller 恢复打开聊天前的位置，并按用户介入后的显隐意图收尾。

可以保留部分已有事件常量作为迁移兼容，但长期命名不应继续表达 `companion-stage-ready` 这种内嵌舞台语义。推荐新增或重命名为 external companion 编队事件，例如 `z-pet://chat/external-companion-attached` / `detached`，具体命名以实现时测试可读性为准。

实现迁移时不应让 `companion-stage-ready -> hide main` 旧链路继续参与默认聊天打开路径。Wave 1 spike 可以保留旧模块文件用于对照或回滚，但默认 controller 不再等待 embedded stage ready，也不再因为 embedded stage ready 隐藏 `main`。

### 窗口定位能力

实现需要集中在 shell 层，不要让聊天 DOM 自己计算主桌宠坐标。

主要代码落点：

- `src/shell/pet-chat-window.ts`：创建 / 聚焦聊天窗口后启动外置编队，而不是启动 embedded stage handoff；
- `src/shell/pet-chat-handoff.ts`：调整或拆分为外置编队 controller，负责状态机、恢复、诊断和 listener 清理；
- `src/shell/pet-window.ts`：复用主桌宠窗口 show / move / size / visibility 封装，必要时补齐读取 chat window geometry 的 wrapper；
- `src-tauri/src/platform/windowing.rs`：同步系统菜单栏 / tray 打开聊天时的 native handoff 策略，避免原生入口仍等待 embedded stage ready 或隐藏主桌宠；
- `src-tauri/capabilities/default.json`：确认 `main` 与 `pet-chat` 拥有读取位置、读取尺寸、移动、显示、监听 move / resize / destroyed 所需权限；
- `src/pet-app/chat-action-bridge.ts`：确认聊天打开期间主桌宠 runtime 不再因为 `chatStageActive` 一类旧状态忽略 feedback；
- `src/chat/pet-chat-app.ts`：移除右侧 stage DOM 和菜单绑定，保留聊天主体与会话列表。

位置计算建议抽成纯函数，便于测试：

```text
resolveExternalCompanionPlacement({
  chatBounds,
  petBounds,
  monitorBounds,
  preferredSide: "right",
  gap,
  safePadding,
})
```

输出至少包含：

- 选中的 side；
- 修正后的 x / y；
- 是否因为屏幕边界发生 clamp；
- 是否从右侧 fallback 到左侧或最近安全位置。

### Feedback 路由

新路线下，主桌宠 runtime 是聊天反馈的默认承载面。需要撤销“聊天内 stage active 时主窗口不消费反馈”的旧策略。

期望行为：

- 聊天 lifecycle thinking presence 直接进入主桌宠 runtime；
- assistant emoji emotion 和结构化 action suggestion 继续走现有受控 runtime bridge；
- 如果主桌宠被用户显式隐藏，聊天文字仍可继续，桌宠反馈可记录低噪音诊断，不弹出新的右侧 stage；
- 如果聊天窗口是浏览器 fallback，仍保持普通聊天页面，不强制模拟外置窗口编队。

### 聊天 UI 收口

`src/chat/pet-chat-app.ts` 和 `src/styles/chat.css` 应删除或重构以下默认表面：

- `.pet-chat-companion-stage` 默认右侧栏；
- `.pet-chat-companion-stage__menu-wrap`；
- `.pet-chat-companion-stage__menu-trigger`；
- `.pet-chat-companion-stage__menu`；
- `PetChatCompanionMenuAction` 默认动作；
- 右侧 stage 的 responsive 底部布局规则。

是否保留 `pet-chat-companion-stage` 相关模块作为过渡 fallback，由实现波次决定；但默认产品路径必须不再渲染右侧栏，也不保留截图红标处的三点菜单。

聊天窗口尺寸可以随之收窄。`src/shell/pet-chat-window.ts` 的默认宽度、最大宽度和最小宽度应重新校准，避免为不存在的右侧栏保留空白。

## 分波次实现

### Wave 0：文档与路线暂缓

状态：deferred。

目标：

- 保留外置桌宠陪伴作为 post-MVP development roadmap；
- 明确删除聊天内 stage 菜单、外置桌宠纵向居中、保留舞台阴影三条新决策；
- 标记原 draft 与本文都已暂缓，避免继续把外置主桌宠编队作为 MVP 默认方向。

验收：

- 本文列入 `docs/development/README.md` Deferred / Post-MVP；
- `docs/draft/chat-window-external-pet-companion.md` 标注外置方向已暂缓并指向本文；
- 重启外置编队时以本文为历史基础，但需重新评估多显示器、焦点层级和用户拖动接管风险。

### Wave 1：外置编队 controller spike

目标：

- 在 Tauri 环境中验证能读取 `pet-chat` 与 `main` 窗口 geometry；
- 创建纯函数完成右侧 / 左侧 / 安全位置 fallback 和纵向居中计算；
- 打开聊天时禁用旧 embedded stage handoff 默认路径，不等待 `companion-stage-ready`，不隐藏 `main`；
- 第一波可以暂不物理删除 embedded stage 文件，但默认产品路径必须只验证主桌宠能移动到聊天窗口外侧并关闭后恢复；
- 增加 programmatic move suppression 与 manual override 判定，避免 controller 自己移动 `main` 时被误判为用户手动拖离；
- 记录多显示器、贴边、不同缩放和不同桌宠尺寸下的诊断摘要。

验收：

- 打开聊天后主桌宠窗口可移动到聊天窗口右侧并纵向居中；
- 右侧空间不足时 fallback 不会让桌宠超出屏幕；
- 关闭聊天后主桌宠回到打开前位置；
- 打开聊天前主桌宠无论可见或隐藏，打开聊天后都会临时显示并进入外置编队；
- 聊天期间用户显式隐藏主桌宠后，controller 不会再次自动显示它；
- controller 自己触发的贴靠移动不会误判为用户手动接管；
- 用户手动移动主桌宠后，本次聊天期间聊天窗口 move / resize 不再强行拉回桌宠；
- 打开失败或权限失败时不丢失主桌宠窗口；
- 位置计算有单元测试覆盖。

建议测试：

```bash
npx vitest run src/shell/pet-chat-window.test.ts src/shell/pet-chat-handoff.test.ts
npm run build
```

### Wave 2：切换默认 handoff 与 feedback 路由

目标：

- 将默认聊天打开路径从 embedded stage handoff 改为 external companion handoff；
- 主桌宠聊天期间保持可见，不再等待 `companion-stage-ready` 后隐藏；
- 聊天 feedback target 回到主桌宠 runtime；
- 系统菜单栏 / tray 的 native chat handoff 与 renderer 打开路径保持一致。

验收：

- 从桌宠右键菜单、控制台入口和系统级入口打开聊天，主桌宠都进入外置编队；
- thinking / emoji emotion / action suggestion 能在外置主桌宠上表现；
- 主桌宠右键菜单在聊天期间可打开，并显示完整现有菜单；
- 用户显式隐藏桌宠后，聊天窗口不崩溃、不重新生成右侧 stage；
- 关闭聊天后位置恢复到打开前位置，visibility reason 按聊天期间用户是否显式隐藏 / 显示收尾。

建议测试：

```bash
npx vitest run src/pet-app/chat-action-bridge.test.ts src/shell/pet-chat-window.test.ts src/tauri-config.test.ts
npm run build
```

### Wave 3：删除聊天内右侧 stage UI 与菜单

目标：

- 从聊天 DOM 中移除右侧 companion stage 和局部三点菜单；
- 调整聊天窗口 grid、默认宽度、最小宽度和 responsive 规则；
- 清理不再需要的 `PetChatCompanionMenuAction`、menu actions、menu tests 和 CSS；
- 保留 composer route menu、会话行菜单等聊天本体菜单。

验收：

- 截图红标处的聊天右侧三点菜单不再存在；
- 聊天窗口默认没有右侧空栏；
- 会话栏、消息区和 composer 在新宽度下不溢出、不重叠；
- provider / model menu 和会话 row context menu 仍正常；
- 样式测试不再约束 `.pet-chat-companion-stage__menu*` 默认存在。

建议测试：

```bash
npx vitest run src/chat/pet-chat-app.test.ts src/styles.test.ts src/styles-shared-ui.test.ts
npm run build
```

### Wave 4：视觉 QA 与长期文档回填

目标：

- 对桌面宽窗口、窄窗口、右侧空间不足、左侧 fallback、多显示器和不同桌宠缩放做手工或截图 QA；
- 确认外置桌宠纵向居中、脚下阴影可见、右键菜单可用；
- 把稳定结论同步到长期 product / design / architecture 文档；
- 将本文完成后移入 `docs/development/done/`。

验收：

- `docs/product/AI桌宠聊天产品说明.md` 不再把右侧内嵌舞台描述为默认产品形态；
- `docs/design/chat-window-ui-design.md` 删除默认三栏 companion stage 规范，补充外置编队视觉规则；
- `docs/architecture/host-shell-windowing.done.md` 记录 external companion handoff、窗口定位和恢复职责；
- `docs/architecture/ai/ai-chat-runtime-events.done.md` 记录聊天 feedback 优先承载面回到主桌宠 runtime；
- `npm test` 与 `npm run build` 通过。

## 验收清单

- 聊天窗口内部没有右侧 companion stage 三点菜单；
- 桌宠相关菜单动作只通过主桌宠右键菜单出现；
- 打开聊天后，主桌宠停靠在聊天窗口外侧并纵向居中；
- 桌宠脚下阴影 / stage floor 仍可见，未被裁切；
- 聊天窗口移动或缩放后，未被用户手动接管的位置能重新跟随；
- 用户手动拖动桌宠后，当前聊天期间自动跟随暂停；
- 聊天关闭后，桌宠恢复打开前位置；可见状态在无用户介入时恢复打开前状态，有用户显隐介入时保留用户最后一次选择；
- 右侧空间不足、左侧空间不足、多显示器和屏幕边缘场景都有安全 fallback；
- thinking、emoji emotion、AI action suggestion 和错误反馈仍能驱动桌宠；
- 浏览器 fallback 不依赖 Tauri 窗口编队能力。

## 风险与注意事项

- macOS Spaces / 全屏应用旁边的窗口定位可能受系统限制，第一版应记录诊断并安全失败；
- 桌宠透明窗口的视觉边界可能大于主体边界，位置计算不能只看图片主体；
- 频繁 move / resize 事件需要节流，避免窗口拖动时抖动；
- 用户手动拖动桌宠和自动编队之间必须有清晰优先级，否则会产生“抢位置”的感觉；
- native tray 打开聊天和 renderer 右键菜单打开聊天必须走同一策略，否则会出现入口差异；
- 删除 embedded stage 前应先确认 fallback 和恢复链路稳定，避免聊天打开失败时用户看不到桌宠反馈。
