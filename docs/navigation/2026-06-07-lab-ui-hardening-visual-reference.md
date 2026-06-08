# Lab UI Hardening Visual Reference

> 类型：navigation research report
> 调查日期：2026-06-08
> 适用范围：`?view=playground&demo=lab-blueprint` 与真实 `?view=lab` 的视觉硬化
> 状态：research
> 上游任务：`docs/development/2026-06-07-lab-ui-hardening-visual-direction-roadmap.md`
> 证据来源：继承并收敛 `docs/navigation/2026-06-07-modern-ai-conversation-and-settings-ui-reference.md` 的开源源码证据链

## 结论摘要

Lab / Hatch 的下一轮 UI 不能继续泛泛参考“现代工具感”。本轮固定三类开源主参考：

| 主参考 | 调查 commit | 只承担的 Lab 视觉职责 | 不进入 `z-pet` 的内容 |
| --- | --- | --- | --- |
| Chatbox | `9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1` | compact sidebar、workspace shell、toolbar / composer-like input、reference attachment status | MUI / Mantine 实现、copilot、远端 usage、会话线程重能力 |
| Cherry Studio | `de580c2fb1903071a05b073751d8df03883c09f1` | provider object header、credential section、settings detail、inputbar / attachment preview、row density | assistant / topic / 多 tab 工作台、provider marketplace、多 key 管理 |
| Open WebUI | `02dc3e689ceac915a870b373318b99c029ddf603` | split pane、artifact / canvas、status strip、connection / model row、advanced disclosure | RAG、pipeline、terminal、skills、服务端 admin console 密度 |

Raycast / Linear 只作为 `inspiration-only`：它们可以帮助判断 6-10px 圆角、hairline、surface ladder 和低噪音状态层级，但不能单独决定 Lab 的结构、尺寸、控件或真实实现。

## 证据索引

以下链接使用 commit permalink，避免后续 `main` 变化影响判断：

- Chatbox sidebar / shell：[`Sidebar.tsx`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/Sidebar.tsx)、[`routes/session/$sessionId.tsx`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/routes/session/%24sessionId.tsx)、[`InputBox.tsx`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/components/InputBox/InputBox.tsx)、[`Attachments.tsx`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/components/InputBox/Attachments.tsx)
- Cherry Studio chat / settings detail：[`Chat.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/home/Chat.tsx)、[`Inputbar.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/home/Inputbar/Inputbar.tsx)、[`ProviderSettingsPage.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/ProviderSettingsPage.tsx)、[`ProviderHeader.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/components/ProviderHeader.tsx)、[`AuthenticationSection.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/ConnectionSettings/AuthenticationSection.tsx)
- Open WebUI workspace / artifact / settings：[`Chat.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/chat/Chat.svelte)、[`Navbar.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/chat/Navbar.svelte)、[`Artifacts.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/chat/Artifacts.svelte)、[`Connections.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/admin/Settings/Connections.svelte)、[`Models.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/admin/Settings/Models.svelte)

截图证据策略：不提交 PNG。人工 QA 时只记录入口 URL、视口、DPR、日期、DOM / overflow 度量和观察结论。

## Visual Translation Table

| 维度 | 主参考 | 证据类型 | 源码 / 截图来源 | 参考观察 | `z-pet` 目标 | 首个落点 | 不可复制内容 | 是否进入真实 Lab | 长期文档回填 | 验收方式 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| sidebar 宽度 / row 高度 | Chatbox / Cherry Studio | source + screenshot observation | Chatbox `Sidebar.tsx`；Cherry Studio `ProviderSettingsPage.tsx` / `ProviderListContent.tsx`；本机浏览器三档截图记录 | sidebar 是工作区 chrome，row 可扫读，选中态低饱和；宽度约 200-260px，row 约 34-44px | Lab sidebar / stage nav 固定为紧凑工具导航，不再像页面目录或营销栏目 | `playground-lab-blueprint.css`，后续 `lab.css` | 可拖拽 sidebar、会话线程、provider 分组重能力 | 是 | `hatch-generation-ui-design.md`、`modern-desktop-tool-ui-design.md` | 三档 viewport 下 nav 不挤压主操作，无页面级横向溢出 |
| task summary toolbar | Chatbox / Open WebUI | source + screenshot observation | Chatbox session route / input shell；Open WebUI `Navbar.svelte` / `Chat.svelte` | 顶部集中当前对象、短摘要、状态和主操作；不放长说明 | Lab 首屏由 toolbar 声明当前阶段、任务状态、slot 覆盖和主操作 | `src/playground/pet-playground-lab-blueprint-demo.ts`，后续 `src/lab/app.ts` | 全局模型选择、多人会话、admin controls | 是 | `hatch-generation-ui-design.md` | DOM 有 toolbar anchor；主操作集中；首屏不再 hero-first |
| preview canvas / artifact pane | Open WebUI / Cherry Studio | source + screenshot observation | Open WebUI `Artifacts.svelte`；Cherry Studio chat content / artifact card；本机三档截图记录 | 可视对象是工作区重心，辅助信息在侧边或下方；canvas 有 inset stage，不靠大文案撑场 | Persona preview、slot contact sheet、package review preview 成为第一视觉重心 | blueprint canvas / review grid；真实 Lab canvas | HTML artifact IDE、iframe、安全注入、代码执行 | 是 | `hatch-generation-ui-design.md` | 人工 QA 能第一眼识别当前对象；canvas 面积和层级高于 inspector |
| inspector field | Cherry Studio | source | Cherry Studio `ProviderSetting.tsx`、`ProviderHeader.tsx`、`AuthenticationSection.tsx`、`ApiKey.tsx` | 当前对象 header + credential / field section；label 短，helper 低层级 | 人设输入和 provider 配置进入 inspector，不再是普通表单卡片堆叠 | `.pet-ui-field` + Lab inspector layout | 多 key、OAuth、provider marketplace、drawer options | 是 | `ui-governance.md`、`hatch-generation-ui-design.md` | 表单区使用 shared field；长说明不进入主层 |
| status strip / chip | Open WebUI / Chatbox | source + screenshot observation | Open WebUI chat / settings status；Chatbox input / attachment status；本机截图观察 | 状态短、低饱和、语义色只表达任务或连接状态 | 任务、凭据、review、coverage 状态统一为短 strip / chip，避免说明卡 | `pet-ui-status-strip` candidate；Lab toolbar / action row | 后台级健康检查详情、HTTP 原始状态、provider payload | 是 | `ui-governance.md` | DOM 有 status strip anchor；状态文本短且可扫读 |
| row list | Cherry Studio / Open WebUI | source | Cherry Studio provider / model list；Open WebUI connection / model list | 列表项线性、可扫读，信息密度高于卡片但不拥挤 | slot coverage / stage progress / provider row 使用 list row，不再 tag pile | `pet-ui-list-row` candidate；Lab slot coverage | 拖拽重排、批量同步、admin model CRUD | 是 | `ui-governance.md` | slot coverage 是 row list；不是多个同级 tag 或大卡 |
| disclosure | Open WebUI / Cherry Studio | source | Open WebUI admin settings advanced 分区；Cherry Studio provider options | 低频技术信息折叠，默认不污染主路径 | 本机环境、diagnostics、兼容说明进入 disclosure | `pet-ui-disclosure` candidate；Lab configuration | server admin 后台、pipeline / database 配置 | 是，配置页使用 | `ui-governance.md` | 默认折叠或降级显示；主层无 run folder / payload |
| radius / shadow / hairline | Chatbox / Cherry Studio + inspiration-only Raycast / Linear | source + screenshot observation + inspiration-only | Chatbox / Cherry Studio UI 文件和本机截图；Raycast / Linear 仅作低权重旁证 | 6-10px 或 8-12px 圆角，hairline 优先，极轻阴影，少大卡 | 去除过软大卡片感；Lab 用 surface ladder / hairline 建层级 | tokens / `playground-lab-blueprint.css` / `lab.css` | 深色默认、饱和渐变、大品牌背景 | 是 | `modern-desktop-tool-ui-design.md` | 无 section card stack；卡片只用于 task / review / repeated item |
| typography / first screen | Chatbox / Cherry Studio | source + screenshot observation | Chatbox shell；Cherry Studio settings detail；本机三档截图记录 | 小标题、短摘要、工具栏文本紧凑；避免 hero scale | Lab 第一屏是工作区，不是标题 + 长说明 + 两张卡片 | blueprint toolbar；真实 Lab app markup | marketing headline、欢迎页长说明 | 是 | `hatch-generation-ui-design.md` | `.pet-lab-hero` 不再主导；h1 不使用 hero-scale |
| action row / icon button | Chatbox / Open WebUI | source + screenshot observation | Chatbox input toolbar；Open WebUI navbar / message input controls | 工具动作集中，图标按钮只用于明确工具命令，危险动作降权 | 创建、继续、取消、重试、安装集中到 toolbar / action row | shared button / icon button + Lab action row | 过密 composer 工具、终端 / RAG / skill 常驻 | 是 | `modern-desktop-tool-ui-design.md` | pending 状态禁用重复提交；主操作在极小窗口仍可达 |

## 当前 Lab 差距表

| 区域 | 当前事实 | 与目标的差距 | 处理方式 |
| --- | --- | --- | --- |
| 真实 Lab 首屏 | `src/lab/app.ts` 仍渲染 `.pet-lab-hero`、`.pet-lab-grid`、`.pet-lab-panel` | hero-first 和 section card stack 仍是主结构 | Wave 4 删除 hero 主导布局，改为 toolbar + canvas / inspector / summary |
| 真实 Lab 表单 | 人设输入在 `pet-ui-surface-card pet-lab-panel` 内 | shared field 已接入，但信息层级仍像表单卡片 | Wave 4 收敛为 inspector；保留业务输入和测试语义 |
| 真实 Lab slot coverage | 以面板和标签 / 状态块组织 | 覆盖率可扫读性弱，不符合 row list 目标 | Wave 4 使用 list row / coverage row；状态短文本 |
| 真实 Lab 配置 | 配置页是 settings panel | provider 当前对象不够明确，凭据与环境说明层级接近 | Wave 4 provider object header + credential section + disclosure |
| Lab Blueprint | 已有 toolbar、canvas、inspector、task strip 和四状态 | 被 playground shell 压缩；部分 summary / config 仍有 card 感 | Wave 1 standalone frame；Wave 3 继续减卡片、强化 canvas |
| shared primitive | 已有 button、field、surface card、tag 等；`list-row` / `status-strip` / `disclosure` 尚是候选 | Lab 硬 UI 还缺 row / strip / disclosure 的基础外壳 | Wave 2 提升最小跨 surface primitive，业务布局留在 Lab |

## Shared Primitive 与 Lab-specific 边界

进入 shared primitive：

- `pet-ui-list-row`：provider、model、slot coverage、attachment mini-row 都需要的线性可扫读行。
- `pet-ui-status-strip`：连接、任务、streaming、error、route 能力等低噪音状态行。
- `pet-ui-disclosure`：高级参数、诊断详情、本机环境和兼容设置。
- `pet-ui-segmented-control`：视图模式、审阅状态、配置分组等少量选项切换。
- compact object header / toolbar group / icon button state：只提升基础外壳和状态，不提升 Lab 业务。

保留 Lab-specific layout：

- Lab shell、task summary toolbar 的字段组合。
- Persona canvas、slot contact sheet、package review preview。
- Stage progress、slot coverage 的业务字段和文案。
- Credential section 中和 Hatch provider 绑定的状态。
- Action row 中创建、继续、取消、审阅安装的业务编排。

## Wave 0 门禁结论

- 主参考固定为 `Chatbox + Cherry Studio + Open WebUI`。
- 每个进入真实实现的视觉条目均绑定至少一个开源源码证据。
- Raycast / Linear 降级为 `inspiration-only`，只参与 hairline、radius、surface ladder 的低权重校准。
- 真实 Lab 必须删除或显著降级 `.pet-lab-hero`、section card grid、tag pile 和没有当前对象的抽象状态卡片。
- Blueprint 必须先具备 standalone 审阅入口，再作为真实 Lab 迁移门禁。
- 稳定后的规则回填到 `docs/design/hatch-generation-ui-design.md`、`docs/design/modern-desktop-tool-ui-design.md` 和 `docs/design/ui-governance.md`。
