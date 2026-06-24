# Chat Window Cherry Studio Sizing Roadmap

> 类型：development task plan
> 创建日期：2026-06-10
> 状态：done
> 相关长期文档：`docs/design/ui-north-star.md`、`docs/design/chat-window-ui-design.md`、`docs/design/ui-governance.md`
> 相关调研文档：`docs/navigation/2026-06-10-cherry-studio-chat-window-sizing-reference.md`

## 背景

聊天窗口经过多轮尺寸调整后，当前实现和长期设计文档已经出现漂移：

- `docs/design/chat-window-ui-design.md` 仍写默认窗口约 `840 x 540`、上限约 `980 x 820`；
- `src/shell/pet-chat-window.ts` 当前实际按屏幕比例打开，1440x900 下测试期望 `979 x 632`，最大可到 `1120 x 820`；
- 历史 rail 当前为 `clamp(236px, 24vw, 268px)`；
- 桌宠舞台 rail 当前为 `clamp(320px, 26vw, 360px)`；
- 消息和输入字号已经约 `14px`，与成熟桌面聊天客户端接近。

本路线的目标不是重做聊天功能，而是用 Cherry Studio 的成熟桌面聊天密度重新校准 `z-pet` 聊天窗口的尺寸系统、侧栏比例和视觉密度。

## 核心判断

Cherry Studio 没有内置桌宠舞台，因此它的 `960 x 600`、`275px` 侧栏和 `14px` 正文不能被机械照搬。

`z-pet` 后续采用这条规则：

**基本按照 Cherry Studio 的成熟聊天密度来，但涉及桌宠舞台、舞台 frame、动作表现和窗口默认尺寸时允许约 10% 的尺寸余量。文字不跟着整体放大。**

更具体地说：

- 主消息和 composer 继续保持 `14px`；
- 会话标题保持 `13px` 附近；
- 默认窗口可以比 Cherry Studio 的 `960 x 600` 略大，目标约 `1040 x 640`；
- 历史 rail 接近 Cherry Studio 的 `275px`；
- 桌宠舞台 rail 可以更宽，但默认不应超过约 `350px`；
- 小窗口下优先保证主聊天区可读，必要时让舞台态折叠或降低舞台 rail 上限。

## 目标

- 统一聊天窗口尺寸策略，让默认打开尺寸不再随大屏过度放大。
- 固定历史 rail 和桌宠舞台 rail 的比例边界。
- 保持消息区、会话栏和 composer 的成熟聊天密度，不把 UI 放成大字卡片。
- 更新过时设计文档，使长期规范与当前实现重新一致。
- 通过测试和三档视觉 QA 验证聊天窗口在历史态、舞台态和折叠态下都稳定。

## 非目标

- 不把聊天窗口改成 Cherry Studio 的通用 AI 工作台。
- 不移除 embedded 桌宠舞台。
- 不引入 React、Ant Design、styled-components 或新的 UI 框架。
- 不重构聊天数据库、AI Gateway、provider 设置、附件持久化或动作执行语义。
- 不在本路线实现 MCP、知识库、多模型对比或 agent 工作台。
- 不把消息正文、输入框和会话列表整体放大 10%。

## 推荐目标标尺

| 项目 | 当前实现 | 目标方向 |
| --- | --- | --- |
| 默认窗口 | 按屏幕 `0.68`，1440x900 下 `979 x 632` | 稳定默认约 `1040 x 640`，不要因大屏冲到 `1120` |
| 最小窗口 | `760 x 500` | 保留或小幅提高到 `800 x 520`，由 Wave 0 QA 决定 |
| 最大窗口 | `1120 x 820` | 可降到约 `1080 x 780`，避免默认视觉过散 |
| 目标比例 | `1.55` | 保持 `1.58-1.64` 区间，接近聊天工作台 |
| 历史 rail | `236-268px` | `252-276px` |
| 桌宠舞台 rail | `320-360px` | `328-352px`，且约占窗口 31%-34% |
| 主消息 | `14px / 1.46` | 保持 |
| Composer | `14px / 1.4`，min `52px` | 保持 2 行心智，按需弱化浮卡片感 |
| 会话标题 | `12.5px` | 可微调到 `13px` |
| 弱信息 | `11-12px` | 保持 |

## 代码落点

- `src/shell/pet-chat-window.ts`：默认尺寸、最大尺寸、屏幕比例策略和窗口创建参数。
- `src/shell/pet-chat-window.test.ts`：窗口尺寸测试。
- `src/styles/tokens.css`：历史 rail 宽度 token。
- `src/styles/app-shell.css`：rail-stage 舞台 rail、聊天 shell grid 和 workspace padding。
- `src/styles/chat.css`：会话栏、消息区、composer、窄窗口规则。
- `docs/design/chat-window-ui-design.md`：实现稳定后的长期设计规范回填。

## 波次计划

### Wave 0：当前视觉基线与尺寸审计

状态：skipped（后续实现记录已覆盖目标尺寸、rail 状态和折叠态 smoke）。

目标：

- 用当前实现记录三档窗口视觉基线：`1040 x 640`、`900 x 560`、`760 x 500`。
- 分别记录历史 rail、桌宠舞台 rail、sidebar collapsed 三种状态。
- 确认最小窗口是否需要从 `760 x 500` 提高到 `800 x 520`。
- 记录 composer 是否显得过重、舞台 rail 是否挤压主聊天区。

验收：

- 本文补充 QA 记录，包含 viewport、DPR、chat layout state、横向 overflow 和人工观察。
- 不改业务逻辑。

### Wave 1：窗口尺寸策略校准

状态：已完成，2026-06-10。

目标：

- 把聊天窗口默认尺寸调整到 Cherry Studio 基线 + 桌宠余量。
- 降低大屏默认过度放大的可能。
- 保持已有窗口可 resize。

候选实现：

- 默认目标约 `1040 x 640`。
- 最小保持 `760 x 500` 或调整为 `800 x 520`。
- 最大从 `1120 x 820` 收敛到约 `1080 x 780`。
- 如果继续使用屏幕可用尺寸参与计算，宽度比例应只作为小屏保护，不作为大屏默认放大器。

验收：

- `npx vitest run src/shell/pet-chat-window.test.ts`
- 1440x900 下默认窗口符合新期望。
- 小屏下不会低于最小尺寸。
- 已存在窗口复用逻辑不变。

### Wave 2：历史 rail 与桌宠舞台 rail 比例校准

状态：已完成，2026-06-10。

目标：

- 历史 rail 更贴近 Cherry Studio 的成熟聊天侧栏密度。
- 桌宠舞台 rail 保留约 10% 余量，但避免过宽。
- 小窗口下主聊天区优先可读。

候选实现：

- 历史 rail 从 `clamp(236px, 24vw, 268px)` 调整到约 `clamp(252px, 26vw, 276px)`。
- 舞台 rail 从 `clamp(320px, 26vw, 360px)` 调整到约 `clamp(328px, 32vw, 352px)`，或使用更明确的 `min()` / `clamp()` 约束确保不超过窗口 34%。
- 复核 `.pet-chat-workspace` padding，避免 rail 变宽后聊天区显得窄而空。

验收：

- `npx vitest run src/styles.test.ts`
- `1040 x 640` 下历史态、舞台态、折叠态无横向 overflow。
- 舞台态主聊天区仍可读，composer 不被挤压。

### Wave 3：Composer 与会话栏微调

状态：已完成，2026-06-10。

目标：

- 保持 Cherry Studio 式 14px 输入密度。
- 降低 composer 过度浮卡片感。
- 会话栏行密度更接近成熟聊天客户端。

候选实现：

- Composer textarea 继续保持两行起步，不放大字号。
- 检查 composer surface 阴影、圆角和 padding；必要时降低阴影或圆角，让它更像底部输入栏。
- 会话标题可从 `12.5px` 微调到 `13px`。
- 如当前会话行缺少成熟聊天产品的 preview / time 层级，可另开小步增强，但不在本路线扩大数据模型。

验收：

- 消息区、composer 和会话列表在 `900 x 560` 下仍可扫读。
- route chip、附件按钮、发送按钮不重叠。
- 现有聊天 UI 测试通过。

### Wave 4：长期设计文档回填

状态：已完成，2026-06-10。

目标：

- 更新 `docs/design/chat-window-ui-design.md` 中过时的默认窗口描述。
- 记录 Cherry Studio 对标后的长期尺寸规则。
- 把“桌宠相关区域允许约 10% 余量，文字不放大”写入长期设计规范。

验收：

- `docs/design/chat-window-ui-design.md` 与实际代码一致。
- development 文档可在完成后移入 `docs/development/done/`。

## 视觉 QA 记录模板

每次实现波次后记录：

```text
日期：
入口：
viewport：
DPR：
layout state：history / stage / collapsed
窗口尺寸：
history rail 宽度：
stage rail 宽度：
message workspace 宽度：
composer 高度：
DOM overflow：
人工观察：
结论：
```

## 2026-06-10 实现记录

- 窗口尺寸：`src/shell/pet-chat-window.ts` 改为默认目标 `1040 x 640`，最小保持 `760 x 500`，最大收敛到 `1080 x 780`；屏幕宽度只用于小屏保护，高分屏初始不再继续放大。
- 历史 rail：`--pet-ui-shell-chat-sidebar-open-width` 调整为 `clamp(252px, 26vw, 276px)`。
- 桌宠舞台 rail：`--pet-chat-rail-stage-width` 调整为 `clamp(328px, 32vw, 352px)`。
- 聊天工作区：默认 padding 从 `30px 36px 22px` 收紧到 `28px 32px 20px`，抵消 rail 变宽后对主聊天区的挤压。
- 会话标题：会话行标题从 `12.5px` 微调到 `13px`。
- Composer：保持 `14px / 1.4` 和 52px 起步高度，surface 圆角从 `18px` 降到 `16px`，阴影从 `0 12px 32px rgba(0, 0, 0, 0.08)` 降到 `0 8px 22px rgba(0, 0, 0, 0.06)`。
- 长期文档：`docs/design/chat-window-ui-design.md` 已回填 Cherry Studio 对标后的尺寸规则和 rail 边界。

验证：

- `npx vitest run src/shell/pet-chat-window.test.ts`
- `npx vitest run src/styles-chat.test.ts src/styles.test.ts`
- `npm run build`

后续复查：

- 截图复核发现系统级常驻入口打开聊天时仍走 `src-tauri/src/platform/windowing.rs` 的 Rust native helper，而该链路保留旧尺寸 `840 x 540`、最大 `980 x 820`；前端 `src/shell/pet-chat-window.ts` 与长期设计文档已经更新到 `1040 x 640`，但 native recovery surface 没有同步。
- 已将 `ToolWindowKind::Chat` 的默认 / 最大尺寸同步为 `1040 x 640`、`1080 x 780`，并更新 Rust 单元测试与 Host Shell 文档，避免后续只改前端 helper 时再次遗漏系统入口链路。

视觉 smoke：

```text
日期：2026-06-10
入口：http://localhost:1420/?view=chat&chatLayout=rail-stage
viewport：1040 x 640
DPR：2
layout state：stage
窗口尺寸：1040 x 640
history rail 宽度：334px
stage rail 宽度：334px
message workspace 宽度：706px
composer 高度：111px
DOM overflow：横向 overflow false，root/body scrollWidth 1040px
人工观察：舞台 rail 约占窗口三分之一，主聊天区仍保留 642px composer surface；桌宠 frame 未撑破 rail。
结论：通过本轮目标尺寸 smoke。

日期：2026-06-10
入口：http://localhost:1420/?view=chat&chatLayout=rail-stage
viewport：1040 x 640
DPR：2
layout state：history
窗口尺寸：1040 x 640
history rail 宽度：272px
stage rail 宽度：不显示
message workspace 宽度：768px
composer 高度：111px
DOM overflow：横向 overflow false，root/body scrollWidth 1040px
人工观察：历史 rail 落在 252-276px 目标区间，主聊天区比舞台态更宽。
结论：通过本轮目标尺寸 smoke。

日期：2026-06-10
入口：http://localhost:1420/?view=chat&chatLayout=rail-stage
viewport：1040 x 640
DPR：2
layout state：collapsed
窗口尺寸：1040 x 640
history rail 宽度：约 1px（border/rounding 残留，视觉零宽）
stage rail 宽度：不显示
message workspace 宽度：1039px
composer 高度：111px
DOM overflow：横向 overflow false，root/body scrollWidth 1040px
人工观察：折叠后主聊天区贴近左侧，未保留白色 rail。
结论：通过本轮目标尺寸 smoke。
```

## 风险与注意事项

- 侧栏变宽会和默认窗口收敛互相拉扯；必须同时验证主聊天区可读宽度。
- 桌宠舞台按容器自适应，rail 宽度变化可能影响 pet frame fit，需要观察桌宠主体、floor 和阴影是否裁切。
- 文档里旧默认尺寸已经过时；实现前后都要避免读旧文档误判。
- Cherry Studio 的消息默认是 plain block，`z-pet` 当前是左右气泡；只借密度和比例，不照搬消息形态。
- 如果后续引入窗口尺寸记忆，应与 Tauri window lifecycle 和现有 handoff 逻辑单独评估。
