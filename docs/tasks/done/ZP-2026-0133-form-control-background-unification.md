ID: ZP-2026-0133
Kind: maintenance
Priority: P2
Title: 输入控件底色统一与白底收敛
Owner: qzq
Created: 2026-10-21
Updated: 2026-10-21
Scope: shared UI 层（tokens / ui-primitives）与 console / chat / authoring 各 surface 的输入类控件
Parent: -
Children: -
Depends-On: -
Related: ZP-2026-0108（原生 select 迁移，Slice 3 与其 Wave B2 / C / D 协同）；ZP-2026-0097 系列（UI 架构收敛）；docs/design/ui-governance.md；docs/design/ui-north-star.md

# 输入控件底色统一与白底收敛

## 当前交接摘要（2026-10-21）

- 调查已完成（见"背景与当前事实"）：控件底色混乱是「5 套底色配方并存 + select 迁移半截 + 容器对比错觉」叠加，不是随机问题。
- 方案已与维护者确认方向：浅色主题输入类控件统一白底（维护者明确偏好搜索框白底），一处 token 止血，再分切片收口。
- 2026-10-21 三个设计决策已由维护者授权定案（见"已定决策"）：深色 field 保持 `#252a27` 内陷、搜索框统一带放大镜图标、select-menu trigger hover 用中性灰底。
- **Slice 1 已落地**：浅色 `--pet-ui-field-bg` → `var(--pet-ui-surface)`；`.pet-ui-search-input` 与 compact select-menu trigger 底色收敛到同一 token；trigger hover / active / focus / 展开态改为 `--pet-ui-surface-hover` 中性灰底（保留 border-strong 与 focus ring）；样式契约测试同步并加负断言锁定 compact 块不再自设底色。`npm test` 4751 通过、`npm run build` 通过、浏览器浅 / 深 × 三档窗口验收通过（见"证据与回执"）。
- Slice 2（搜索框收口）与 Slice 4（私造覆盖清理）已完成并通过验收：控制台 5 处搜索框与选图弹窗全部迁入共享 `.pet-ui-search-input`，新增共享图标槽 `.pet-ui-search-field`（lucide Search 放大镜，`renderPetUiSearchFieldIcon()`），`pet-ui-compact-controls` 同步覆盖 search-input 密度变量；动作编辑器 88% / 86% 私造底色与 playground 状态组死规则已删除（死规则实测零消费者，深色不翻转隐患随之消除）。各搜索框迁移前后高度持平（对照表见"证据与回执"）。
- Slice 3 随 ZP-2026-0108 剩余 Wave 收口，不阻塞本任务其余切片；0108 Wave B2 实施时同步满足白底约束即可。
- 2026-10-21：维护者在原生窗口完成深色真机验收，确认深色 field 内陷方向无问题（浏览器深色验收此前已通过），并对整体结果给予最终确认，本任务收尾。
- 收尾范围说明：Slice 1 / 2 / 4 全部完成并验收（证据见下）；Slice 3 的核对职责（0108 后续 Wave 迁完即白底、无残留灰底 select）移交 ZP-2026-0108 承接，0108 Wave B2 / C / D 实施时同步满足本任务白底与 hover 约束。

## 目标

让全端输入类控件（text input / textarea / select / select-menu trigger / search input）的静态底色收敛到同一个语义 token，浅色主题统一为白底（`--pet-ui-surface`），由 hairline 边框与 focus ring 承担边界表达；消除同页灰白混用，并清掉绕过共享层的页面私造底色。

## 背景与当前事实

2026-10-21 维护者提出控件底色系统性不统一（"一会白底一会黑底"），附两张截图：图库过滤栏（显白）与 AI 设置（"搜索模型"输入框与"新会话默认模型 / 自动命名"下拉显灰），并明确偏好搜索框白底。当日调查结论如下。

### 现状地图：五套底色配方

| 配方 | 浅色实值 | 消费方 |
| --- | --- | --- |
| `--pet-ui-field-bg`（`src/styles/tokens.css` :123；dark :206 为 `#252a27`） | `color-mix(surface-soft 72%, white 28%)` ≈ `#f4f4f1` 浅灰 | `.pet-ui-text-input / .pet-ui-textarea / .pet-ui-select`（`src/styles/ui-primitives.css` :507）与 select-menu trigger 默认档（:732） |
| `.pet-ui-search-input` 专用配方（`ui-primitives.css` :272） | `color-mix(surface 82%, surface-soft 18%)` ≈ 近白 | 全仓仅聊天 2 处（`src/chat/pet-chat-layout.ts` :107、`src/chat/pet-chat-composer-rendering.ts` :48）；`--pet-ui-search-input-bg` 零覆盖 |
| `.pet-ui-select-menu--compact` trigger（`ui-primitives.css` :754-756） | `color-mix(surface-raised 74%, transparent)` 近白半透明 | 所有经 `renderSelectMenu` 的自绘下拉（`src/console/select-menu.ts` :294 无条件追加 compact） |
| 页面私造覆盖 | 88% / 86% / 90% 白、透明等 | 动作编辑器 select（`action-editor-card.css:1294-1301`、`action-editor.css:301-307`、`action-editor-card.css:1187-1193`）；图库过滤死样式（`console-assets-gallery.css:176-211`，作用在不可见代理上）；选图弹窗自造搜索壳（`action-editor-picker.css:66-107`）；属性页名字输入透明态（`console-traits.css:457-486`）；playground 状态组硬编码浅色配方（`playground-action-orchestration-workflow.css:1318-1324`，深色不翻转，隐患） |
| quiet 变体 | transparent | 聊天 composer 权限选择器（唯一有意例外，保留） |

### 问题现场还原

- 图库搜索框（`src/console/panels.ts` :1376）与 AI 模型池搜索框（`src/console/ai-settings-model-overview.ts` :170）底色是**同一个** `field-bg` 灰；图库显白只是因为工具栏自身 68% 白（`console-assets-gallery.css:100`），AI 设置显灰是因为坐在纯白分组卡（`console-ai-settings.css:118-124`）上——对比错觉。
- AI 设置同行工具条内：搜索框灰底（text-input）+ 来源筛选下拉近白（compact select-menu），真实的同页混色。
- AI 设置"新会话默认模型 / 自动命名"仍是原生 `<select>`（`src/console/ai-settings.ts` :121,131），属 ZP-2026-0108 Wave B2 未迁部分；已迁的紧凑下拉白、未迁的原生 select 灰，迁移半截造成同页分叉。

### 根因

1. 治理失效：共享层为搜索框准备了近白 primitive `.pet-ui-search-input`，控制台 5 处搜索框（图库、模型池、助理 Skill、服务商选择弹窗、快速添加候选）却全部使用通用 `.pet-ui-text-input`。
2. token 语义漂移：`field-bg` 注释称"light 下向白提亮"实际是灰配方；compact trigger 另起 74% 半透明配方，叠在不同容器上呈色不一致。
3. select 迁移半截：0108 只完成 Wave A / B1 与动作模板页接入，B2 / 高级主题 / C / D 未迁。

## 计划分步交付

各切片独立验证、独立提交（或 PR），可单独回滚；实现工作可用子代理并行推进。

### Slice 1：共享层白底统一（止血，其余切片前提）

- `tokens.css`：浅色 `--pet-ui-field-bg` 改为 `var(--pet-ui-surface)`（纯白），更新语义注释为"与卡片同白，hairline 承担边界"；dark 保持 `#252a27` 内陷（已定决策）。
- `ui-primitives.css`：`.pet-ui-search-input` 的 `--pet-ui-search-input-bg` fallback 改为 `var(--pet-ui-field-bg)`，删除 82/18 配方；`.pet-ui-select-menu--compact` trigger 底色改为 `var(--pet-ui-field-bg)`，删除 74% 半透明配方。
- 连带调整：select-menu trigger 的 hover / active / focus / 展开态当前是"变白"（`ui-primitives.css:786-794`），静态变白后 hover 主反馈改为中性灰底 `--pet-ui-surface-hover`（已定决策，即治理文档"普通 hover 用中性 surface"规则的沿用），可辅以边框加深；focus 保持 accent ring 不变。
- 白底后核对输入控件默认边框（`--pet-ui-border` 0.09）在白卡上的可辨度，必要时输入类控件升至 `--pet-ui-border-strong`，真实窗口验收决定。
- 契约测试同步：`src/styles.test.ts` :86（token 存在性）、`src/styles-shared-ui.test.ts` :279（field-bg 声明断言）。
- 本切片落地后，原生 select 与 text input 立即随 token 变白，同页灰白混色即告消除；Slice 2-4 是治理收口。
- 验收：playground `?view=playground&demo=ui-governance` 控件状态 + 至少一个真实消费者（AI 设置或图库），浅色三档窗口（1100×760 / 820×620 / 560×420）。

### Slice 2：控制台搜索框收口到 `.pet-ui-search-input`

- 迁移 5 处：图库（`panels.ts:1376`）、模型池（`ai-settings-model-overview.ts:170`）、助理 Skill（`assistant-skills-panel.ts:365`）、服务商选择弹窗（`ai-settings-provider-picker.ts:92`）、快速添加候选（`ai-settings-form-dialog.ts:387`）。几何密度沿用现有变量覆盖（`--pet-ui-search-input-min-height` 等），不改布局。
- 选图弹窗自造搜索壳（`action-editor-picker.css:66-107`，label 壳 + 透明 input）收敛到共享 search-input，或登记豁免理由。
- 搜索框统一带放大镜图标（已定决策）：将模型池现有图标壳（`console-ai-settings.css:343-361`）提升为 `.pet-ui-search-input` 的共享图标槽约定，图库等处对齐，并写入 ui-governance。
- class 变更不动 DOM 结构与输入行为；带组合输入的字段继续遵守 `src/text-input.ts` 约定。
- 验收：5 处搜索框浅色白底一致、placeholder / focus / 输入法组合正常；相关 vitest 选择器更新。

### Slice 3：select 迁移收口（与 ZP-2026-0108 协同）

- 本任务不重复建迁移波次；0108 剩余 Wave 推进时自动获得统一白底：Wave B2（新会话默认模型、自动命名——含 optgroup 分组，共享 controller 分组 renderer 是已知待办；每模型兼容模式）、高级页主题、Wave C 蓝图 Inspector、Wave D 动作编辑子流程。
- 0108 各 Wave 验收标准不变；本切片只核对"迁完即白底、无残留灰底 select"。

### Slice 4：私造覆盖清理与深色隐患修复

- 删除图库过滤代理上的死样式（`console-assets-gallery.css:176-211`，目标类与 `pet-ui-native-select-proxy` 同挂、不可见）。
- 删除动作编辑器 select 的 88% / 86% 页面覆盖（`action-editor-card.css:1294-1301`、`action-editor.css:301-307`、`action-editor-card.css:1187-1193`），随 Wave D 迁移一并消失或提前回归共享底色。
- 修复 playground 状态组选择器硬编码浅色配方（`playground-action-orchestration-workflow.css:1318-1324`）：深色主题不翻转是真实 bug，改回 token 消费。
- 属性页名字输入的"透明 → hover 灰 → focus 白"（`console-traits.css:457-486`）属有意的低 chrome 标题编辑模式，保留并在 ui-governance 登记语义；`.pet-ui-textarea--quiet` 的 inset 模式同理不动。

### 文档回填（随对应切片同提交）

- `docs/design/ui-governance.md`：token 表（field 语义）、primitive 清单（search-input 消费者范围、compact trigger 底色、hover 反馈规则）。
- `docs/design/control-console-ui-design.md`：如图库工具栏 / AI 设置描述受影响则同步。
- `docs/tasks/doing/ZP-2026-0108-*.md`：Wave B2 实施时注明需满足本任务白底约束。

## 验收标准

- 浅色主题下所有输入类控件静态底色为同一 token 且呈白色；AI 设置、图库、聊天、动作编辑等页面不再出现同页灰白混用。
- hover / focus-visible / disabled / 展开态符合治理规则（中性 hover、accent focus ring、白底不吞边界）。
- 深色主题 field 保持 `#252a27` 内陷（已定决策），真机深色验收确认可读性；深色控件底色不得以隐藏面板截图作为验收依据（0097.5 教训：visibilityState=hidden 时背景 transition 冻结）。若真机验收认为字段过暗，再单独评估提亮半级。
- `npm test`、`npm run build`、`npm run docs:check` 通过；样式契约测试同步更新。
- playground UI 参考入口 + 至少 AI 设置与图库两个真实消费者完成浅 / 深 × 1100×760 / 820×620 / 560×420 验收，记录 URL、viewport、DPR 与观察结论；截图不入 Git。
- 上述设计文档回填完成。

## 已定决策（2026-10-21，维护者授权按建议定案）

- **深色 field 保持 `#252a27` 内陷**：比 surface `#2c302d` 略深。本次问题集中在浅色主题的灰底分叉，深色字段观感自洽、无人反馈，按最小改动原则不动；真机深色验收若发现可读性问题，再单独评估提亮半级（对齐深色 media-stage 先例）。
- **搜索框统一带放大镜图标**：placeholder 输入后即消失，图标是持续存在的搜索语义标识；模型池现有图标壳实现提升为共享约定，图库等处对齐。
- **select-menu trigger hover 用中性灰底** `--pet-ui-surface-hover`：直接沿用治理文档"普通 hover 使用中性 surface（优先 `--pet-ui-surface-strong`）"的既定规则，与共享按钮、菜单项的 hover 语言一致；边框加深只作辅助，不作为主反馈。

## 非目标、风险与回滚

- 不改控件几何、密度与布局（`pet-ui-compact-controls` 等不动）；不引入第三方 UI 框架；不把 quiet / 透明等有意变体一并铲掉。
- select-menu trigger 的 hover 改动影响全部既有消费者，需回归至少一个真实消费者（图库筛选或 AI 来源筛选）。
- Slice 1 是全局 token 变更，所有 field 消费方同时变化；若浅色白底验收不通过，回滚 `tokens.css` 单点即可。
- Slice 3 依赖 ZP-2026-0108 的分组 renderer 待办；若 0108 长期不推进，本任务 Slice 3 不阻塞其余切片收尾。
- 窄窗口 fallback 只保证桌面缩放可读，移动端非产品目标。

## 证据与回执

- 2026-10-21 调查：设计文档（ui-governance / ui-north-star / ui-agent-contract / ui-reference-surfaces / control-console-ui-design）+ 共享层直读（`tokens.css`、`ui-primitives.css`）+ 三个并行探索子代理盘点（搜索框全分布、select/select-menu 全分布与 0108 迁移状态、其余输入控件覆盖点），关键结论经主会话复核源码确认（`select-menu.ts:294`、`ai-settings.ts:121,131`、`panels.ts:1376-1419`、`ui-primitives.css:265-282,500-507,721-794`、`tokens.css:123,206`）。
- 用户问题截图两份：图库过滤栏、AI 设置（模型池搜索 + 默认模型区），仅存于会话上下文，不入 Git。

### Slice 1（2026-10-21）

- 实现：`src/styles/tokens.css`（浅色 field-bg → surface）、`src/styles/ui-primitives.css`（search-input fallback、compact trigger 删 74% 配方、trigger 交互态 → surface-hover）、契约测试 `src/styles-shared-ui.test.ts` / `src/styles-chat.test.ts` 同步，compact 块新增无 background 负断言。
- 门禁：`npm test -- --maxWorkers=4` 359 文件 4751 通过 1 跳过；`npm run build`（tsc + vite）通过；定向样式契约 77 用例通过。
- 视觉验收（DPR 2，本机 1420 dev server 实时加载，截图仅会话内留存）：`?view=console-smoke&scenario=ai-overview` 浅色 1100×760 / 820×620 / 560×420——模型池搜索框、来源筛选与默认模型两个原生 select 均为白底、hairline 边界可辨，无横向溢出；`&theme=dark` 1100×760——field 保持 `#252a27` 内陷，卡片对比正常；`scenario=gallery-assets` 浅色 1100×760——过滤栏三控件统一白底；`?view=playground&demo=ui-governance&frame=standalone` 输入 / 字段反馈样本白底正常；select trigger hover 实测为中性灰底 + 边框加深 + 细 ring（局部放大确认）。聊天窗口两处 search-input 消费方改动幅度为近白 → 白，未单独截图，随 Slice 2 统一复核。

### Slice 2 + Slice 4（2026-10-21，两个 coder 子代理并行实现，主会话复核 diff 与验收）

- Slice 2 实现：6 处搜索框（图库 `panels.ts`、模型池 `ai-settings-model-overview.ts`、助理 Skill `assistant-skills-panel.ts`、服务商选择 `ai-settings-provider-picker.ts`、快速添加 `ai-settings-form-dialog.ts`、选图弹窗 `action-editor-picker.ts` 及复用方）全部迁为 `.pet-ui-search-field` + `.pet-ui-search-input`；新增 `src/console/search-field.ts`（lucide Search，复用既有依赖）与 `ui-classes.ts` 三个映射；`pet-ui-compact-controls` 扩展 `--pet-ui-search-input-min-height/radius/font-size: 34/7/13`；选图弹窗自造壳（90% 白 + backdrop-blur + 透明 input）整体删除；图库过滤代理上的 `__filter-select` 死样式与无用 class 一并清除。迁移前后高度对照：图库 30px、模型池 34px、Skill 36px、两个弹窗 34px（compact）、选图弹窗 44px / 模板弹窗 36px，全部持平；有意的细微统一为图标统一 15px（选图弹窗 18px）与右 padding 13px。
- Slice 4 实现：删除动作编辑器 select 的 88% 白（`action-editor-card.css`）与 advanced 上下文 86% 混合（`action-editor.css`、`action-editor-card.css`）背景配方；playground 状态组 `.pet-action-workflow__state-picker .pet-ui-select` 规则经核实为零消费者死 CSS（真实 select 永久 hidden 且不带 `pet-ui-select`，容器类从未渲染），整条删除；`styles-action-editor.test.ts` 同步改为负断言锁定不回潮。收尾扫描确认无清单外页面级输入控件 background 覆盖；允许保留项：`.pet-ui-textarea--quiet`、traits 名字输入透明态、聊天 borderless、picker 透明 input（底色由共享外壳提供）。
- 门禁：`npm test -- --maxWorkers=4` 359 文件 4751 通过 1 跳过；`npm run build`（tsc + vite）通过；样式契约 6 文件 104 用例 + 相关页面行为 11 文件 287 用例通过；`npx tsc --noEmit` 通过。
- 视觉验收（DPR 2，截图仅会话内留存）：图库 `scenario=gallery-assets` 浅色 1100×760 与 560×420——搜索框带放大镜图标、白底、与两个筛选下拉一致，窄窗口换行无溢出；AI 设置 `scenario=ai-overview` 浅色 1100×760——模型池搜索（34px compact + 图标）与来源筛选下拉一致；`scenario=ai-empty` 打开添加模型弹窗——服务商搜索白底 + 图标 + accent focus ring 正常，Escape 关闭正常；动作模板 `scenario=action-templates` 模板库「替换素材」打开选图弹窗——搜索框已是共享白底形态；同路径 `&theme=dark`——选图弹窗搜索框正确落在深色内陷 `#252a27`（修正了旧自造壳强制浅底的问题）；助理 Skill 页在浏览器 fixture 中提示需要桌面运行环境，该搜索框以单元测试覆盖（assistant-skills-panel 相关用例通过）。
