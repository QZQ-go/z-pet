# Unified Pet Presence Chat Roadmap

> 类型：development task plan
> 创建日期：2026-06-04
> 状态：done
> 前置讨论：聊天窗口出现时，主桌宠与聊天栏旁边桌宠可能同时存在，破坏陪伴系产品的“同一只桌宠”心智
> 前置文档：`docs/product/AI桌宠聊天产品说明.md`、`docs/design/chat-window-ui-design.md`、`docs/design/context-menu-ui-design.md`、`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/state/control-surface.done.md`
> 关联历史：`docs/development/done/ai-chat-companion-stage.md`、`docs/development/done/ai-chat-embedded-companion-stage-simplification.md`、`docs/development/deferred/chat-window-external-pet-companion.md`

## 背景

当前聊天窗口右侧已经有 embedded companion stage，主桌宠窗口也可能在桌面上存在。即使 shell handoff 的目标是隐藏主桌宠，只要 ready / restore / 用户显隐 / 系统入口之间出现时序偏差，用户就可能看到两个完整桌宠同时存在。

对一个主打陪伴感的产品来说，这不是普通 UI 重复，而是角色心智破裂：用户会感觉屏幕上出现了两个“小 Z”，而不是同一只桌宠换到了聊天旁边陪自己。

本路线把聊天陪伴从“聊天窗口里另放一个桌宠舞台”收束为：**同一只当前桌宠只有一个 Presence，聊天打开时进入聊天停靠态，聊天关闭时回到桌面态。**

## 产品决策

### 单一陪伴实体

同一时间只允许一个完整可见的当前桌宠实体。聊天打开后，用户看到的桌宠应被理解为同一只桌宠从桌面态切换到了聊天态，而不是生成了第二只。

产品文案和交互心智应统一为：

```text
她不是复制了一份。
她只是坐到聊天旁边陪你说话。
```

### 聊天态是完整交互入口

聊天栏旁边的桌宠不能只是装饰图、头像或只接收 AI feedback 的舞台。聊天态桌宠应承接当前主桌宠的基础交互能力：

- 右键菜单：复用主桌宠控制入口与 `.pet-context-menu` 视觉规则，但通过聊天态适配过滤不适合当前表面的动作；
- 触摸 / 点击反馈：复用主桌宠 touch feedback 与 runtime action 入口；
- AI thinking / emoji emotion / action suggestion：继续作为聊天反馈优先承载面；
- 当前套组、头像、动作组、运行时状态：来自同一个当前桌宠上下文；
- 关闭聊天后恢复桌面态：回到打开聊天前的桌面位置、尺寸和可见性意图。

这里的右键菜单不是恢复 companion stage 右上角三点菜单。三点菜单属于局部工具栏，会把右侧舞台重新变成第二控制面；本路线需要的是“对这只桌宠右键”，入口语义来自桌宠本体。

聊天态菜单不能整包照搬主桌宠菜单。它应复用主桌宠 action model、视觉规则和能力分派，但必须通过聊天态 availability / label adapter 做语义映射：例如桌面态的“打开聊天”在聊天态不应出现，应替换为“关闭聊天”；“显示桌宠”不应额外放出桌面主窗口，而应展开或聚焦当前聊天态 Presence。

### 聊天态优先

只要聊天窗口处于打开并可承载陪伴的状态，聊天态优先于桌面态：

- `chatDocked` active 时，主桌宠窗口不得同时以完整形象可见；
- feedback target 只能有一个 active renderer；
- 用户通过系统入口显式显示桌宠时，如果聊天仍打开，应优先显示或聚焦聊天态桌宠，而不是额外放出桌面主桌宠；
- 用户显式隐藏桌宠时，应隐藏当前 active presence，聊天继续运行，但不立刻自动重新显示第二个桌宠；在聊天窗口形态下，“隐藏桌宠”指折叠聊天栏旁边的桌宠 Presence，而不是关闭聊天窗口。

## 目标

- 建立统一的 `PetPresence` 状态心智：`desktop`、`chatDocked`、`transitioning`、`hiddenByUser` / 等价 reason；
- 聊天打开时让当前桌宠进入 `chatDocked`，桌面主桌宠窗口隐藏或等价非可见；
- 聊天右侧桌宠复用主桌宠的右键菜单能力和触摸反馈能力；
- 聊天 feedback、用户触摸和右键菜单动作都进入同一个受控入口，不在聊天舞台里复制独立逻辑；
- 消除主桌宠和聊天态桌宠同时完整可见的稳定状态；
- 保持浏览器 fallback 可用：没有 Tauri handoff 能力时，聊天页仍可运行，但应在诊断中标明无法保证单一可见性；
- 实现稳定后回填 product / design / architecture 文档，把“聊天态是同一只桌宠的 Presence”提升为长期事实。

## 非目标

- 不重启外置主桌宠窗口编队路线；
- 不把主桌宠原生窗口嵌入 `pet-chat`；
- 不恢复聊天右侧舞台三点菜单；
- 不在聊天舞台内新增设置卡、provider 表单、动作编辑器、素材编辑入口或第二控制台；
- 不改变桌宠套组、素材、动作组或 AI provider 的数据结构；
- 不让聊天 UI 绕过 trigger binding、runtime adapter、scheduler 或 orchestrator 直接执行动作；
- 不在第一版实现多宠编队、宠物间对话或复杂 Presence 调度。

## 体验规则

### 打开聊天

打开聊天时，shell 先创建或聚焦 `pet-chat`，聊天内 companion stage 初始化为当前桌宠的聊天态 renderer。stage ready 后进入 `chatDocked`：

- 主桌宠窗口隐藏，并记录打开前位置、尺寸和可见性 reason；
- 聊天右侧桌宠成为唯一完整可见形象；
- AI feedback target 指向聊天态 renderer；
- touch feedback 与右键菜单 target 也指向同一只当前桌宠。

ready 前允许短暂过渡，但不得形成稳定的“双桌宠”状态。若 stage ready 超时或失败，应保守恢复桌面态，而不是同时保留两个表面。

### 关闭聊天

关闭聊天、窗口 destroyed、stage failed 或 handoff 恢复时：

- 清理聊天态 renderer 的 active target；
- 恢复主桌宠打开聊天前的位置和尺寸；
- 显隐状态按用户在聊天期间的显式选择收尾；
- 不把聊天态内部坐标或右栏布局写成主桌宠桌面坐标。

### 右键菜单

聊天态桌宠应支持右键菜单，但菜单语义来自桌宠本体，而不是聊天右侧栏。

菜单项分为三类：

- 可直接复用 action model，但需要按聊天态重新判定 availability / label：打开控制台、打开 AI 设置、隐藏桌宠、退出应用等；
- 需要聊天态适配：打开聊天、调整大小、显示桌宠、关闭聊天等，应避免出现自相矛盾的文案；聊天已打开时不显示“打开聊天”，应映射为“关闭聊天”；
- 不应出现：任何只服务 companion stage 局部工具栏的动作，例如右侧栏设置、舞台菜单、在舞台内打开第二套控制面。

实现上应优先复用 `src/pet-app/control-surface.ts` 的 action model 和 `docs/design/context-menu-ui-design.md` 的视觉规则。聊天态只提供 host adapter、action availability 和 label mapping，不复制一份 menu action 常量，也不直接复用桌面态菜单 DOM 与文案。

### 触摸与反馈

用户点击、摸头、戳一下或其他触摸反馈应复用主桌宠 runtime 触发入口：

- 触摸反馈不应只改变聊天 DOM 样式；
- 触摸触发的动作应遵守当前动作组、优先级、duration 和 fallback；
- 如果 AI thinking 正在播放，触摸动作是否打断由 runtime / scheduler 决定；
- 被禁用或缺失的触摸动作应低噪音 fallback，不阻塞聊天。

### 系统入口与显隐

系统菜单栏 / 托盘仍是 recovery surface，但它必须理解当前 active presence：

- 聊天打开且 `chatDocked` active 时，`显示桌宠` 不应额外显示桌面主桌宠；
- `隐藏桌宠` 应隐藏当前 active presence，并记录用户显式隐藏意图；
- `打开聊天` / `关闭聊天` 继续作用于 `pet-chat`；
- 如果聊天态不可用，系统入口可以恢复桌面态作为安全兜底。

聊天态下的 `隐藏桌宠` 不应关闭聊天窗口，也不应调用主窗口 hide 作为唯一效果。它应折叠 companion stage / 聊天态 Presence，并把用户显式隐藏意图记录到 Presence controller；之后 `显示桌宠` 应优先展开或聚焦该聊天态 Presence。只有聊天态不可用、窗口已关闭或恢复失败时，系统入口才应回退到桌面态主窗口。

## 技术方案

### Presence Controller

新增或重构一个统一 Presence controller，替代把 handoff 只理解为 `main` 与 `pet-chat stage` 的可见性交接。

Presence controller 需要有明确事实源。第一版推荐把 `src/shell/pet-chat-handoff.ts` 升级为前端统一 controller，并让 Rust tray / menu 侧只作为系统入口与窗口能力 host：Rust 负责创建 / 聚焦 / 关闭窗口、hide / show 原生窗口、注册必要兜底 listener，并把用户动作转成 presence command；前端 controller 负责 `desktop`、`chatDocking`、`chatDocked`、`chatUndocking`、`hiddenByUser` / folded reason、active target 和恢复策略。若实现时选择 Rust 作为事实源，必须同步更新本文和长期架构文档，避免 TS 与 Rust 各自持有一套 handoff 状态机。

推荐状态：

```text
desktop
  -> chatDocking
  -> chatDocked
  -> chatUndocking
  -> desktop

hiddenByUser 可作为 reason / overlay state，而不是完整替代形态。
```

状态职责：

- `desktop`：主桌宠窗口是 active presence；
- `chatDocking`：聊天窗口创建 / 聚焦中，等待 stage ready；
- `chatDocked`：聊天态 renderer 是 active presence，主桌宠窗口不可见；
- `chatUndocking`：聊天关闭或失败恢复中，清理 active target 并恢复桌面窗口；
- `hiddenByUser` reason：用户显式隐藏当前 active presence，controller 不自动生成第二个可见表面；当 active presence 是 `chatDocked` 时，该 reason 的 UI 表现是折叠聊天态桌宠。

controller 在进入 `chatDocking` 前必须记录桌面态 main window frame snapshot，至少包含位置、尺寸和当时的可见性 reason。恢复到 `desktop` 时只恢复这份桌面态 snapshot，不读取或写入聊天态 stage 布局；如果 snapshot 读取失败，应记录低敏诊断并走现有保守恢复路径。

### Active Presence Target

当前代码已经有 active feedback target 的概念，但它主要服务 AI feedback。新路线需要把 target 扩展为更完整的 presence target：

- `feedbackTarget`：AI thinking / emotion / action suggestion；
- `interactionTarget`：触摸、右键菜单、拖拽 / resize 这类本体交互；
- `visibilityTarget`：系统入口的显示 / 隐藏语义；
- `diagnosticTarget`：低敏 trace 中记录当前事件到底作用到 `main` 还是 `pet-chat`。

第一版 interaction target 至少要定义一个用户触摸事件契约，例如 `user.touch.pet` / 等价 trigger token。该事件应进入 runtime adapter，由 trigger binding、scheduler、duration、fallback 和 runtime command result 决定最终动作；聊天 DOM 只能承接输入 host 和渲染结果，不能在本地私自播放一套触摸动画。事件 trace 应保留低敏字段，例如 source window、target presence、trigger token、action token、runtime result 和 dedupe / ignored reason。

第一版可以不一次抽出全局 store，但必须避免以下反模式：

- AI feedback target 在聊天 stage，右键菜单却打开主桌宠旧 action；
- 用户 touch 触发聊天 DOM 动画，AI feedback 触发另一套 runtime；
- 系统入口显示主桌宠，同时聊天 stage 继续 active；
- main bridge 只靠 `chatStageActive` 忽略 AI feedback，但仍响应其它本体交互。

### 代码落点

优先评估和修改：

- `src/shell/pet-chat-handoff.ts`：从 stage handoff 升级为 unified presence handoff / controller，至少明确 `chatDocked` active target；
- `src/shell/pet-chat-window.ts`：打开聊天时启动 unified presence flow；
- `src/chat/pet-chat-app.ts`：给 companion stage 增加本体右键与触摸事件 host，不恢复三点菜单；
- `src/chat/pet-chat-companion-stage-runtime-bridge.ts`：确认 runtime bridge 可承接用户触摸 feedback，而不仅是 AI action feedback；
- `src/chat/pet-chat-action-runtime-adapter.ts`：复用 runtime adapter，避免聊天态另写动作执行逻辑；
- `src/pet-app/control-surface.ts`：抽出或暴露可被聊天态 adapter 复用的 menu action model；
- `src/pet-app/chat-action-bridge.ts`：确认 main runtime 在 `chatDocked` 时不会消费同一类 interaction / feedback；
- `src-tauri/src/platform/windowing.rs` 与 `src-tauri/src/platform/tray.rs`：系统入口需要按 active presence 处理显示 / 隐藏 / 打开聊天；
- `src-tauri/src/commands/presence.rs`：如 reason 仍只表达 chat handoff，可考虑补充 unified presence reason；
- `src-tauri/src/commands/window.rs`：如当前 frame 读写能力不足以恢复打开聊天前的位置和尺寸，需要补充 main window frame snapshot / restore 能力；
- `src-tauri/capabilities/default.json`：若聊天态右键或事件 host 需要新增窗口能力，必须同步权限。

### 数据与持久化

不新增桌宠套组数据结构。Presence 是运行时 / shell 状态，不属于 `.zpet` 可分享内容。

需要持久化或恢复的只有：

- 主桌宠桌面态打开聊天前的位置；
- 主桌宠尺寸；
- 用户显式可见性意图；
- 低敏诊断 trace。

这些数据属于运行时恢复状态，不属于 `.zpet` 套组内容。打开聊天前的桌面 frame snapshot 可以先保存在内存 controller 中；只有现有主窗口状态持久化机制本来就会记录桌面位置时，才写入对应本机 app state。

聊天态的 stage 布局、右栏尺寸、折叠状态和触摸事件不应写入主桌宠桌面坐标状态。聊天态折叠状态可以作为 presence overlay / UI state 保存到当前窗口会话；若后续需要跨会话记忆，应另开产品与状态边界讨论。

## 分波次实现

### Wave 0：文档与事实收束

目标：

- 确认产品路线从“聊天内另一个表现舞台”收束为“同一桌宠 Presence 的聊天态”；
- 将本文列入 `docs/development/README.md` Active；
- 标注旧外置编队路线仍为 deferred，不应被误读为当前替代方案。

验收：

- 本文存在并列为 active；
- `docs/development/README.md` 指向本文；
- 后续实现时以本文的单一 Presence 原则为准。

### Wave 1：现状审计与失败路径复现

目标：

- 审计当前 `main` / `pet-chat` 可见性、ready / failed / closing、系统入口显隐、用户显式隐藏的状态流；
- 复现或写测试覆盖“双桌宠同时可见”的路径；
- 梳理主桌宠菜单、触摸反馈和 runtime adapter 哪些逻辑可复用，哪些绑定在 `main` DOM。
- 梳理 TS handoff controller 与 Rust native tray / menu handoff listener 的职责边界，确认统一 Presence 的事实源。

验收：

- 至少有定向测试或 smoke 能证明当前问题路径；
- 形成需要改动的 action model、runtime adapter、shell handoff 清单；
- 明确 main window frame snapshot / restore 的现有能力缺口；
- 明确聊天态触摸事件契约、trigger token 和 trace 字段；
- 不开始大规模 UI 改动前先锁定 active target 不一致的原因。

### Wave 2：Unified Presence Controller

目标：

- 把聊天 handoff 升级为 `desktop` / `chatDocking` / `chatDocked` / `chatUndocking` 状态机；
- 聊天打开期间确保只有一个 active presence target；
- 系统入口显示 / 隐藏理解 `chatDocked`，不额外放出桌面主桌宠；
- ready timeout、stage failed、窗口销毁和恢复失败都能安全收尾。
- 进入 `chatDocking` 前记录桌面态 main window frame snapshot，恢复时只恢复这份桌面态快照。

验收：

- 聊天 stage ready 后主桌宠不可见；
- 聊天关闭后主桌宠恢复到打开聊天前桌面位置；
- 用户在聊天期间显式隐藏时，聊天态桌宠折叠，聊天窗口继续运行，controller 不会立即重新显示桌面主桌宠；
- 用户在聊天态折叠后显式显示桌宠时，优先展开或聚焦聊天态桌宠；
- 系统入口在聊天打开时不会制造第二个完整桌宠；
- 低敏诊断能看到 active presence target 与状态转换。

### Wave 3：聊天态右键菜单与触摸反馈

目标：

- 在 companion stage 的桌宠主体区域支持右键菜单；
- 菜单复用主桌宠 action model，并按聊天态过滤 / 改写 action availability；
- companion stage 支持基础触摸反馈，并通过 runtime adapter 触发受控动作；
- 不恢复三点菜单，不新增舞台工具栏。

验收：

- 右键聊天态桌宠能打开与主桌宠一致风格的菜单；
- 菜单项不会出现“打开聊天”或“显示桌宠后又产生第二只”的矛盾行为；聊天态下应提供“关闭聊天”与“折叠 / 展开桌宠”一类符合当前表面的动作；
- 触摸聊天态桌宠能触发当前套组配置的反馈或合理 fallback；
- AI thinking / emoji emotion / 用户触摸不会在两个 runtime 中双执行。

## 阶段进展

### 2026-06-04：统一 Presence 收束与归档

- Wave 1 审计确认当前最高风险路径是：聊天 handoff 已隐藏 `main` 后，系统入口的“显示桌宠”仍直接 show / focus 主桌宠窗口，导致 `pet-chat` 与主桌宠可能同时完整可见；
- Wave 2 已先完成一个最小竖切：前端 handoff 状态名收束为 `desktop` / `chatDocking` / `chatDocked` / `chatUndocking`，主窗口 AI feedback gate 改为识别 `chatDocked`；
- Rust 系统入口在 `chatDocked` 期间不再把“显示 / 隐藏桌宠”直接等价为 show / hide `main`，而是向 `pet-chat` 发出 `z-pet://presence/command`；
- 聊天窗口已能响应该 presence command，折叠或展开聊天态 companion stage，让“隐藏桌宠”作用于当前 active Presence，聊天窗口本身继续运行；
- 前端 handoff 主路径已在进入 `chatDocking` 前记录 main window frame snapshot，并在恢复桌面态时先恢复打开聊天前的位置和尺寸，再 show 主桌宠；
- Wave 3 已先抽出 `pet-context-menu-actions` action model，并让桌面态菜单与聊天态菜单共用同一份 action / label / availability 定义；聊天态右键菜单已能在 companion stage 上打开，不再显示“打开聊天”或“调整大小”，并把“隐藏 / 显示桌宠”映射为“折叠 / 展开桌宠”；
- Wave 3 触摸反馈竖切已接入：聊天态 companion stage 点击会按同一 `pet-click.head` / `pet-click.body` 分区解析，进入 `user-touch` runtime adapter / bridge，再由 trigger binding、runtime command result、scheduler / duration 共同决定动作；聊天内 runtime 已关闭内置卡片点击，避免 DOM 本地反馈与 adapter 反馈双执行；
- 低敏 trace 已覆盖聊天态用户触摸的 source window、target presence、trigger token、action token 与 runtime result；
- Wave 4 桌面浏览器 QA 已验证聊天内桌宠左键触摸、右键菜单和折叠路径；QA 发现 `.pet-card` 在 embedded stage 中为 `pointer-events: none`，真实点击不会稳定以 card 为 event target，已改为由 companion stage host 依据 card rect 命中后统一派发 touch；
- Native shell 已新增 `PetPresenceSnapshot` / `read_pet_presence_snapshot`，把 `activePresence`、`visibilityReason`、`mainWindowVisible`、`chatWindowOpen` 与 `chatPresenceFolded` 收束为系统入口和前端诊断可共同消费的低敏事实；tray 菜单已改为从该 snapshot 选择显示 / 隐藏动作；
- Native snapshot 已补强“聊天窗口打开且主窗口已不可见，但 visibility reason 仍短暂为 `visible`”的时序边界，并让 native show / hide action 优先按 `PetPresenceSnapshot.activePresence` 分派，避免 Rust 系统入口与 TS handoff controller 各看一套事实；
- Wave 4 窄窗口能力已补 CSS contract：`720px` 以下聊天 shell 切到单列、companion stage 底部布局保持最小高度，聊天态菜单用 viewport clamp 避免越界；当前工具未提供可调 viewport 的 in-app Browser，因此窄窗口实机截图 smoke 保留为发布包 QA 风险项；
- Wave 5 长期文档回填已完成：产品文档、聊天窗口设计、右键菜单设计、host shell windowing、AI chat runtime events 与 control surface 已同步“聊天态是同一只桌宠 Presence、本体右键 / 触摸进入受控入口、系统入口按 active presence 显隐”的当前事实；
- 最终验收以 `npm test` 与 `npm run build` 为准；通过后本文移入 `docs/development/done/`，`docs/development/README.md` 从 Active 改到 Done。

### Wave 4：视觉与交互 QA

目标：

- 检查桌面宽窗口、窄窗口、stage 底部布局下菜单定位、触摸反馈和桌宠主体可见性；
- 检查右键菜单不会被聊天窗口边界裁切到不可用；
- 检查折叠 / 展开桌宠、隐藏 / 显示、关闭聊天、退出应用这些 recovery action 的路径。

验收：

- 默认桌面尺寸下不会同时看到两个完整桌宠；
- 窄窗口下聊天态桌宠仍可被触摸和右键；
- 聊天态桌宠折叠后不占用不合理交互空间，展开后菜单与触摸仍可用；
- 菜单不遮挡 composer 到不可输入；
- 关闭聊天后桌面态恢复稳定；
- 浏览器 fallback 下没有 Tauri 能力时不报致命错误。

### Wave 5：长期文档回填与归档

目标：

- 更新 `docs/product/AI桌宠聊天产品说明.md`：聊天态是同一只当前桌宠的 Presence；
- 更新 `docs/design/chat-window-ui-design.md`：companion stage 是聊天态桌宠本体，不是局部工具栏，支持本体右键与触摸；
- 更新 `docs/architecture/host-shell-windowing.done.md`：shell handoff 升级为 unified presence handoff；
- 更新 `docs/architecture/ai/ai-chat-runtime-events.done.md`：active feedback target 扩展为 active presence target 或明确受其约束；
- 必要时更新 `docs/architecture/state/control-surface.done.md`：右键菜单 action model 可被桌面态与聊天态复用；
- 完成后把本文移入 `docs/development/done/`。

验收：

- 长期产品、设计、架构文档不再把聊天舞台解释为第二个桌宠；
- development README 中本文从 Active 移到 Done；
- `npm test` 与 `npm run build` 通过。

## 验收清单

- 聊天打开后，主桌宠和聊天态桌宠不会作为两个完整实体同时稳定可见；
- 用户能把聊天右侧桌宠理解为同一只当前桌宠；
- 聊天态桌宠支持右键菜单，且不是右上角三点菜单；
- 聊天态桌宠支持触摸 / 点击反馈；
- 聊天态桌宠支持折叠 / 展开；聊天态下隐藏桌宠等价于折叠当前 Presence，而不是额外隐藏或显示主窗口；
- AI feedback、触摸反馈和菜单动作都走受控 runtime / control surface 入口；
- 系统入口不会在 `chatDocked` 时额外生成桌面主桌宠；
- 聊天关闭、失败、异常销毁和用户显式隐藏都能安全恢复；
- 浏览器 fallback 不因缺少 Tauri presence 能力崩溃。

## 风险与注意事项

- 不要把“右键菜单”实现成聊天右侧栏三点菜单的回归；
- 不要在聊天态右键菜单中显示“打开聊天”；聊天已打开时应映射为“关闭聊天”或其他当前表面语义；
- 不要为了避免双桌宠而永久隐藏主桌宠，恢复路径必须可测；
- 不要让聊天态触摸反馈绕过动作组和 runtime 优先级；
- 不要让系统入口的显示 / 隐藏语义只看 `main.isVisible()`，它还需要理解 active presence；
- 不要把聊天态折叠状态写进主桌宠桌面坐标或尺寸状态；
- 如果某些主桌宠菜单动作当前强依赖 `main` DOM，应先抽 action model，再做聊天态 adapter；
- 如果 ready 前必须短暂保留主桌宠可见，应把这段定义为 transition，并在失败时安全恢复。
