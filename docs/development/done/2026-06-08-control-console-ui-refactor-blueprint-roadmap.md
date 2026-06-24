# Control Console UI Refactor Blueprint Roadmap

> 类型：development task plan
> 创建日期：2026-06-08
> 状态：done（静态蓝图完成，真实控制台迁移已由 `docs/development/done/2026-06-15-control-console-framework-refactor-roadmap.md` 承接并完成）
> 相关长期文档：`docs/design/ui-north-star.md`、`docs/design/control-console-ui-design.md`、`docs/design/ui-governance.md`、`docs/design/modern-desktop-tool-ui-design.md`
> 相关调研文档：`docs/navigation/2026-06-07-modern-ai-conversation-and-settings-ui-reference.md`、`docs/navigation/2026-06-07-lab-ui-hardening-visual-reference.md`
> 蓝图入口：`?view=playground&demo=console-blueprint&frame=standalone`

## 背景

Lab / Hatch 的 UI hardening 已经把项目推进到一套更清楚的现代桌面工具语言：compact shell、toolbar、status strip、row list、inspector、canvas、advanced disclosure 和三档窗口验收都已经有了可运行样板。

控制台目前也已经接入共享 token、app shell 和不少 `.pet-ui-*` primitive，但真实界面仍存在几个容易继续漂移的问题：

- 默认桌宠属性、AI 设置、图库、动作编辑、套组和高级诊断的视觉重心不完全一致。
- 部分 section 仍更像“设置卡片集合”，而不是统一 settings workspace。
- AI 设置已经有较完整的外部资料和产品边界，但控制台整体还缺一张自己的 visual translation table。
- 后续如果直接改真实控制台，容易同时触碰状态、持久化、图库、动作编辑和 AI 连接，回归成本偏高。

这条路线的目标是先做控制台专用开发文档和静态蓝图，把“外部调查够用”转成可审阅、可验收、可迁移的控制台 UI 目标。

## 核心判断

现在不需要继续泛调研更多外部产品。已有资料足够支撑控制台蓝图：

- `Chatbox`：轻桌面客户端 shell、compact sidebar、toolbar、输入 / 附件状态。
- `Cherry Studio`：provider list / detail、credential section、model list、settings detail。
- `Open WebUI`：connections / models / advanced settings、status row、split workspace。
- `LobeHub`：settings route metadata、component map 和轻量设置容器。
- hardened Lab：已经在本仓库验证 toolbar、status strip、row list、disclosure、standalone frame 和三档 QA 方式。

下一阶段缺的不是新竞品，而是控制台自己的范围收口和样板间。

## 目标

- 新增 `console-blueprint` playground demo，作为控制台 UI 重构前的静态样板间。
- 固定控制台重构的第一版信息架构：sidebar、默认桌宠属性入口、suite workspace、AI settings workspace、gallery / action editor preview、advanced diagnostics。
- 把控制台的视觉语言从 section card stack 推向 summary-first settings workspace。
- 明确哪些应复用 shared primitive，哪些仍属于控制台领域布局。
- 在真实迁移前先通过三档桌面窗口审阅：`1100x760`、`820x620`、`560x420`。
- 为后续真实控制台迁移拆出低风险波次，避免一次性重写所有 section。

## 非目标

- 不在本路线直接改真实控制台业务状态、偏好持久化、AI runner、图库数据或动作编辑语义。
- 不重新设计主桌宠、右键菜单、聊天消息区或 Lab / Hatch 运行时。
- 不引入 React、Vue、MUI、Mantine、Ant Design 或新的 UI 框架。
- 不把控制台扩成服务端 admin console、provider marketplace、RAG / pipeline 后台或完整 AI 工作台。
- 不把诊断日志、HTTP 原始状态、provider payload、prompt 原文或本机敏感路径放进普通用户主层。

## 控制台 Visual Translation Table

| 维度 | 主参考 | 证据类型 | 参考观察 | `z-pet` 控制台目标 | 首个落点 | 不可复制内容 | 验收方式 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| settings shell / sidebar | Chatbox / Cherry Studio / hardened Lab | source + local blueprint | sidebar 是工作区 chrome，row 高度紧凑，选中态低饱和 | 控制台 sidebar 继续作为长期设置导航，避免营销式入口 | `console-blueprint` sidebar | 可拖拽会话栏、provider marketplace | 三档 viewport 下 sidebar 不挤压主操作 |
| default traits entry | Notion / Airtable / z-pet north star | source + design doc | 用户打开 settings 后优先看到可编辑对象 | 控制台不保留独立概览页，默认进入桌宠属性；诊断仍由高级承接 | `console-blueprint` pet state | 后台 dashboard 密度、统计图堆叠 | 首屏可直接编辑桌宠身份与属性 |
| AI provider workspace | Cherry Studio / Open WebUI | source | provider list + selected detail + credential section + model manager | AI 设置从大表单收敛为连接列表、当前连接详情、模型摘要和高级折叠 | `console-blueprint` AI state | 多 key、批量健康检查、admin 权限 | 主层不出现 providerId、HTTP status、payload |
| gallery / action editor | hardened Lab / Open WebUI artifact pane | source + local blueprint | 可视对象应成为工作区重心，列表和 inspector 辅助 | 图库和动作编辑使用 preview + row list / inspector，而不是卡片同级堆叠 | `console-blueprint` authoring state | 完整素材批处理后台、动作 IDE | preview 明确，行列表可扫读 |
| suite / traits | control console design | design doc | 控制台是可停留、可比较的长期设置表面 | 套组、属性和外观放进 summary + detail 分层，其中属性作为默认入口 | `console-blueprint` pet state | 把主桌宠卡片嵌进控制台主层 | 当前套组和身份摘要第一眼可识别 |
| advanced diagnostics | Open WebUI / control console design | source + design doc | 低频技术信息折叠或集中到高级区 | 本机诊断、连接兼容、聊天动作 trace 和失败摘要集中到高级 | `console-blueprint` advanced state | 原始响应、token、query、hash、Authorization | 普通 section 没有诊断按钮平铺 |
| shared primitive | UI governance / hardened Lab | local source | button、field、list row、status strip、disclosure、segmented control 可跨 surface 复用 | 控制台蓝图优先消费 `.pet-ui-*`，页面 CSS 只保留布局语义 | `src/styles/playground-console-blueprint.css` | 把业务布局提升成 primitive | DOM 能看到 shared primitive anchor |

## Blueprint 目标结构

```text
Console shell
  sidebar
    product marker
    section rows
    layout contract
  main
    topbar
      current section path
      status chips
    toolbar
      current object
      short summary
      primary / secondary actions
    status strip
      active suite
      AI connection
      asset coverage
    workspace
      traits entry / suite workspace / provider workspace / authoring workspace / advanced diagnostics
```

蓝图必须覆盖这些静态状态：

- `traits`：默认桌宠属性入口，和真实控制台一致，展示并编辑桌宠身份、人设和可持续理解的属性摘要。
- `suite`：桌宠套组、外观覆盖与导入导出摘要，作为属性入口之后的独立 section。
- `ai-settings`：provider list/detail、credential section、model manager、advanced disclosure。
- `authoring`：图库 / 动作编辑的 preview + row list + inspector 组合。
- `advanced`：诊断、兼容详情和脱敏复制入口。

## Shared Primitive 与 Console-specific 边界

优先复用：

- `.pet-ui-button` / `.pet-ui-icon-button`
- `.pet-ui-field` / `.pet-ui-text-input` / `.pet-ui-select`
- `.pet-ui-list-row`
- `.pet-ui-status-strip`
- `.pet-ui-disclosure`
- `.pet-ui-segmented-control`
- `.pet-ui-tag`

保留为控制台领域布局：

- console shell 内的 section metadata 投影。
- traits 默认入口的身份、人设和偏好摘要组合。
- suite workspace 的套组、外观覆盖和导入导出摘要组合。
- AI provider workspace 的连接列表 / 详情组合。
- gallery / action editor 的预览与素材使用关系。
- advanced diagnostics 的诊断卡片组合和脱敏复制动作。

## 波次计划

### Wave 0：开发文档与静态蓝图

状态：done。

目标：

- 新增本文。
- 新增 `?view=playground&demo=console-blueprint&frame=standalone`。
- 蓝图覆盖 traits、suite、AI settings、authoring 和 advanced 等状态。
- 更新 playground registry 和最小测试。

验收：

- `npx vitest run src/playground/pet-playground-console-blueprint-demo.test.ts src/playground/pet-playground-registry.test.ts src/styles.test.ts`
- 蓝图 DOM 有稳定锚点：`data-console-blueprint-demo-root`、`data-console-blueprint-state`、`data-console-blueprint-toolbar`、`data-console-blueprint-status-summary`。
- 蓝图使用 shared primitive，而不是重新定义按钮、field、row、status strip 和 disclosure 基础外壳。

### Wave 1：控制台现状审计

状态：由 `docs/development/done/2026-06-15-control-console-framework-refactor-roadmap.md` 承接并完成。

目标：

- 对真实 `?view=console` 做三档截图和 DOM 审计。
- 列出每个 section 的当前卡片、按钮、field、列表和诊断入口。
- 标出可直接迁移到 shared primitive 的部分，以及必须保留业务布局的部分。

验收：

- 在本文或后续审计文档补充现状差距表。
- 记录三档 viewport、DPR、页面级横向 overflow 和人工观察。

### Wave 2：真实控制台 Shell / Default Traits 迁移

状态：由 `docs/development/done/2026-06-15-control-console-framework-refactor-roadmap.md` 承接并完成。

目标：

- 先迁移真实控制台 shell、默认桌宠属性入口和 section header。
- 不同时重写 AI 设置、图库、动作编辑和套组管理内部业务。
- 保持 `src/console/app-rendering.ts` 的 active section 语义和测试锚点稳定。

验收：

- 真实控制台默认进入桌宠属性，不再保留独立概览中转页。
- sidebar、topbar、status strip 和 section summary 与蓝图一致。
- 控制台现有测试通过。

### Wave 3：AI Settings Workspace 迁移

状态：由 `docs/development/done/2026-06-15-control-console-framework-refactor-roadmap.md` 承接并完成。

目标：

- 把 AI 设置收敛为 provider list / selected detail / credential section / model manager / advanced disclosure。
- 普通主层只展示连接名称、服务商、默认模型、API Key 状态、模型数量和可修正字段。
- 诊断、兼容模式、endpoint path、HTTP 状态和复制诊断进入高级区或 disclosure。

验收：

- AI 设置不再是单个大表单。
- 连接测试失败优先回到可修正字段。
- `src/console/ai-settings-panel.test.ts` 和相关 AI settings tests 通过。

### Wave 4：图库、动作编辑、套组与高级区收敛

状态：由 `docs/development/done/2026-06-15-control-console-framework-refactor-roadmap.md` 承接并完成。

目标：

- 图库和动作编辑逐步采用 preview + row list / inspector 的 authoring workspace。
- 套组和属性采用 summary + detail 分层。
- 高级区集中诊断、脱敏复制和兼容详情。

验收：

- 控制台内不同 section 的标题、按钮区、field 密度和状态表达不再明显跳变。
- 低频诊断不出现在默认桌宠属性入口和普通 AI 设置主层。
- `npm test` 与 `npm run build` 通过。

## 视觉 QA 记录模板

| 入口 | 尺寸 | DPR | 横向 overflow | DOM / 结构观察 | 人工观察结论 |
| --- | --- | --- | --- | --- | --- |
| `?view=playground&demo=console-blueprint&frame=standalone` | `1100x760` | 1 | TBD | TBD | TBD |
| `?view=playground&demo=console-blueprint&frame=standalone` | `820x620` | 1 | TBD | TBD | TBD |
| `?view=playground&demo=console-blueprint&frame=standalone` | `560x420` | 1 | TBD | TBD | TBD |
| `?view=console` | `1100x760` | 1 | TBD | TBD | TBD |
| `?view=console` | `820x620` | 1 | TBD | TBD | TBD |
| `?view=console` | `560x420` | 1 | TBD | TBD | TBD |

截图不提交到 Git；长期追溯只记录入口、尺寸、DPR、DOM / overflow 度量和人工观察。
