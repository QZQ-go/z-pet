# Modern AI Conversation and Settings UI Reference

> 类型：navigation research report
> 调查日期：2026-06-07
> 适用范围：为 `z-pet` 后续 AI 聊天窗口、控制台设置界面、桌宠实验室 / Hatch authoring surface 和共享 UI primitive 现代化提供外部代码参考
> 状态：research

## 结论摘要

这次调研的目标不是收集“好看的截图”，而是找出可以被 `z-pet` 固化到文档、蓝图和组件库里的现代 UI 范式。调研必须伴随真实代码证据：每个外部范式至少要能落到开源项目源码、官方组件代码或可直接打开的代码路径。

当前建议分成两条 UI 研究线：

1. **AI 聊天窗口**：重点研究 conversation shell、message list、composer、附件、artifact / canvas、右侧上下文面板和状态反馈。
2. **设置界面**：重点研究 settings shell、provider list/detail、connection form、model manager、advanced settings 和 diagnostics。

对 `z-pet` 的核心判断：

- 聊天窗口应从“单列气泡 + 输入框”升级为轻量 companion conversation workspace，但不能变成 Open WebUI / Cherry Studio 级通用 AI 工作台。
- 设置界面应继续保持 summary-first，但需要更明确的 provider detail、model manager、advanced / diagnostics 分层，避免把路由、协议和诊断细节平铺在主层。
- 桌宠实验室不应继续用“卡片堆叠”的默认页面语言，而应从现代 AI authoring workspace 中借鉴 canvas / inspector / task summary / toolbar 结构。
- 闭源产品如 ChatGPT、Claude、Perplexity 可以作为产品形态灵感，但不能成为本项目固化组件范式的主要证据；固化规则优先来自可读代码的开源项目。

## 证据要求

后续所有用于改造 `z-pet` 组件库或蓝图的 UI 参考，都应至少满足以下之一：

- 有开源仓库中的源码文件直链。
- 有官方文档中的可复制组件代码或 API 代码。
- 有本机 `local/reference/` 中的只读源码路径，并在文档中写明调查 commit / 路径。

不满足代码证据的产品参考，只能作为“灵感备注”，不能直接写成 `z-pet` 的长期 UI 规则。

外部源码保存策略：

- 不把 Cherry Studio、Open WebUI、LibreChat、Chatbox、NextChat、LobeHub 等外部源码复制进本仓库，也不作为 submodule 引入。
- 长期可复查证据应优先使用 GitHub commit permalink，而不是只指向 `main` 分支；同时记录调查 commit、关键文件路径和当时提炼出的 UI 范式。
- 本机深读可以把外部项目只读 clone 到 `local/reference/<project>/`。该目录已被 `.gitignore` 忽略，只作为可选缓存，不属于 `z-pet` 包、workspace 或运行时依赖。
- 如果本机缓存不存在，后续 Agent 应按文档中的 commit permalink 或仓库路径重新获取源码，而不是假设源码已经存在于项目树内。

## Wave 0 Round A-E 固化结论

本节把入口级调研推进到可执行门禁：先给外部项目分级，再把 primary 对象拆到文件职责、视觉密度、`z-pet` 映射和后续任务清单。它仍然是 navigation research，不直接等同于长期设计规范；稳定规则应继续同步到 `docs/design/`。

### Round A：调研等级

| 对象 | 等级 | 源码证据 | 值得深读 | 不照搬原因 |
| --- | --- | --- | --- | --- |
| Chatbox | primary | `Bin-Huang/chatbox` main，调查 commit `9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1` | 桌面客户端心智最接近 `z-pet`：session sidebar、message list、composer、附件和 artifact 都比较轻 | 混用 Mantine / MUI，不适合作为 `z-pet` primitive 来源 |
| Open WebUI Chat | primary | `open-webui/open-webui` main，设置侧调查 commit `02dc3e689ceac915a870b373318b99c029ddf603`，聊天侧关键路径见下方源码表 | pane group、artifact right pane、message input 和工具状态很完整 | 通用 Web 工作台密度过高，RAG、pipeline、terminal、skills 不进入桌宠聊天主层 |
| Cherry Studio Chat | primary | `CherryHQ/cherry-studio` main，调查 commit `de580c2fb1903071a05b073751d8df03883c09f1` | Electron 桌面工作台，shell / inputbar / artifact 模块边界清楚 | assistant、topic、多 tab 工作台心智偏重 |
| LibreChat Chat | secondary | `danny-avila/LibreChat` main | ChatView / ChatForm / Artifact provider 拆分清楚，可作结构补充 | artifact 与 SaaS 能力过大，不适合 MVP |
| NextChat Chat | anti-pattern | `ChatGPTNextWeb/NextChat` main | 小窗单列模型直接，侧栏折叠可参考 | `chat.tsx` 职责过大，是不要继续堆巨型组件的反例 |
| Cherry Studio Provider Settings | primary | `CherryHQ/cherry-studio` main，调查 commit `de580c2fb1903071a05b073751d8df03883c09f1` | provider detail、authentication、model list 分层清楚 | provider marketplace、多 key、批量健康检查过重 |
| Open WebUI Admin Settings | primary | `open-webui/open-webui` main，调查 commit `02dc3e689ceac915a870b373318b99c029ddf603` | Connections / Models / admin tab 展示大型设置 IA 的分层方式 | 服务端后台密度过高，不适合桌面端默认 IA |
| LobeChat / LobeHub Settings | primary | `lobehub/lobe-chat` canary，调查 commit `20cea3a6bf295784ce3f35799de400734f70c5d4` | settings container、model switch panel、AI infra store metadata 提供轻量设置容器和 provider / model state 分层证据 | 大型 monorepo / SaaS 包边界过重，provider credential form 不是最佳样本 |
| LibreChat Settings | secondary | `danny-avila/LibreChat` main，调查 commit `9a596fd13a55d9f80b3f1bd5fd5f2c9806eefd4b` | endpoint-specific advanced form 可作为 provider 高级参数参考 | account、balance、speech 等通用聊天产品功能不进入 `z-pet` |
| NextChat Settings | anti-pattern | `ChatGPTNextWeb/NextChat` main，调查 commit `89b8f26ff8f03a0c5b98fc3026d980721495227e` | 统一 field row 和 provider optgroup 可参考 | 单个 settings 大组件是明确反例 |

### Round B：源码深读表

#### AI 聊天窗口 primary

| 项目 | 文件 | 职责 | 可借鉴点 | 不可迁移点 |
| --- | --- | --- | --- | --- |
| Chatbox | [`routes/session/$sessionId.tsx`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/routes/session/%24sessionId.tsx) | 会话 shell：Header、MessageList、InputBox、ThreadHistoryDrawer 组合 | shell 只组合主区域，submit / stop / settings 作为 handler 下传 | 会话线程、copilot、远端 usage 不适合 `z-pet` 聊天 MVP |
| Chatbox | [`routes/index.tsx`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/routes/index.tsx) | 新会话 / 欢迎态入口 | 空态 composer + 创建 session 后跳转的拆法可参考 | Copilot 市场、license、远端推荐不迁移 |
| Chatbox | [`Sidebar.tsx`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/Sidebar.tsx) | 可折叠 / 可拖拽 sidebar，含 session / task 分段 | 200-500px sidebar、顶部品牌行、底部设置入口、row list 可借鉴 | MUI Drawer + Mantine 混用、移动 swipe 行为不迁移 |
| Chatbox | [`MessageList.tsx`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/components/chat/MessageList.tsx) / [`Message.tsx`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/components/chat/Message.tsx) | 虚拟列表、滚动缓存、消息分组、单条消息渲染 | message list 独立滚动域；message block 不必卡片化 | thread fork / group 规则和完整 Markdown tool-call 链过重 |
| Chatbox | [`InputBox.tsx`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/components/InputBox/InputBox.tsx) / [`Attachments.tsx`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/components/InputBox/Attachments.tsx) | composer、工具按钮、附件 mini-card、发送 / 停止 | 底部 surface + 上方 attachment tray + 工具 icon + send / stop | 文件过大、状态来源太多；应拆成 ComposerShell / ComposerTools / AttachmentTray |
| Chatbox | [`chatStore.ts`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/stores/chatStore.ts) / [`useMessageInput.ts`](https://github.com/chatboxai/chatbox/blob/9c1db3178b120b0cf2e8eb3d7f6aa96c2359cab1/src/renderer/hooks/useMessageInput.ts) | session store、查询 hook、draft 输入状态 | session 读写封装、draft hook 隔离 | Zustand / Jotai 存储体系和 key 策略不迁移 |
| Open WebUI | [`Chat.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/chat/Chat.svelte) | chat shell，总控 models / tools / files / history / artifacts / controls | pane split、navbar、controls、messages、input 可作为能力 checklist | 巨型 shell 反模式：业务、API、状态、UI 全塞一处 |
| Open WebUI | [`Navbar.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/chat/Navbar.svelte) / [`Messages.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/chat/Messages.svelte) | 顶部 toolbar、message tree 转线性列表、分页和滚动 | 当前对象 / 模型 / 控制入口集中到 top bar；向上加载旧消息可借鉴 | 过多全局状态依赖和 history tree 同步不迁移 |
| Open WebUI | [`MessageInput.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/chat/MessageInput.svelte) / [`FilesOverlay.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/chat/MessageInput/FilesOverlay.svelte) | composer 全能力入口、拖拽文件 overlay | 工具、文件、语音、队列、变量、web/tool toggles 的功能分类可参考 | 70KB 级 composer 是明确反模式；云盘 / 权限链不迁移 |
| Open WebUI | [`Artifacts.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/chat/Artifacts.svelte) / [`stores/index.ts`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/stores/index.ts) | artifact preview pane、全局 surface state | `showSidebar` / `showArtifacts` 等 surface state 命名清楚；Lab review 可借右侧 preview panel | iframe HTML artifact、安全注入、全屏 IDE 和大量全局 store 暂缓 |
| Cherry Studio | [`Chat.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/home/Chat.tsx) / [`V2ChatContent.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/home/V2ChatContent.tsx) | chat 页面 shell、V2 chat 容器、hooks、provider、Messages、Inputbar | shell 负责布局和命令入口；数据管线 hook + UI provider + Messages + Inputbar 边界清楚 | topic / sidebar / command bus、execution overlay、tool approval 复杂度不迁移 |
| Cherry Studio | [`Messages.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/home/Messages/Messages.tsx) / [`ChatVirtualList.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/home/Messages/ChatVirtualList.tsx) / [`MessageGroup.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/home/Messages/MessageGroup.tsx) | message canvas、虚拟列表、turn / group 渲染 | virtual list + message group + narrow layout 是优质结构 | 多选、导出、branch page、多模型 sibling 暂缓 |
| Cherry Studio | [`Blocks/index.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/home/Messages/Blocks/index.tsx) | message part / block provider | text / thinking / tool / image block 分层可作为后续抽象 | agent tool block 全集不迁移 |
| Cherry Studio | [`Inputbar.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/home/Inputbar/Inputbar.tsx) / [`InputbarCore.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/home/Inputbar/components/InputbarCore.tsx) / [`AttachmentPreview.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/home/Inputbar/AttachmentPreview.tsx) | composer 容器、核心输入、附件预览 | Inputbar provider + registry + tools 拆分；核心输入和工具按钮分离 | provider / model / knowledge base 复杂状态和文件服务不迁移 |
| Cherry Studio | [`useChatContext.ts`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/hooks/useChatContext.ts) / [`newMessage.ts`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/store/newMessage.ts) | chat UI context、旧 message slice | message refs / locateMessage 可用于后续搜索定位；旧 slice 是反例 | 多选批处理和巨型 message slice 不迁移 |

#### 设置界面 primary

| 项目 | 文件 | 职责 | 可借鉴点 | 不可迁移点 |
| --- | --- | --- | --- | --- |
| Cherry Studio | [`SettingsPage.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/SettingsPage.tsx) | 全局 settings 页入口和 route / tab 外壳 | 设置页先有明确一级导航，再进入 provider workspace | 完整桌面 app settings 信息量过大 |
| Cherry Studio | [`ProviderSettingsPage.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/ProviderSettingsPage.tsx) | provider workspace、左右分栏、搜索和选中状态 | provider list + selected detail 是 `z-pet` settings 最强候选范式 | deep link / import / onboarding 逻辑暂不需要 |
| Cherry Studio | [`ProviderList.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/ProviderList/ProviderList.tsx) / [`ProviderListContent.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/ProviderList/ProviderListContent.tsx) | provider 搜索、过滤、分组、上下文菜单和选中态 | 左侧列表行密度、搜索过滤、选中态 | 拖拽重排和 provider grouping 早期过重 |
| Cherry Studio | [`ProviderSetting.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/ProviderSetting.tsx) / [`ProviderHeader.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/components/ProviderHeader.tsx) | provider detail 总壳、header、启用状态和 section stack | provider header 作为当前对象摘要，不用大标题卡片 | 外链、OAuth、API options drawer 延后 |
| Cherry Studio | [`AuthenticationSection.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/ConnectionSettings/AuthenticationSection.tsx) / [`ApiKey.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/ConnectionSettings/ApiKey.tsx) / [`ApiHost.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/ConnectionSettings/ApiHost.tsx) | 认证区、API key、host / base URL | credential 和 host 分成 field rows | 多 key / drawer / custom header 复杂度暂缓 |
| Cherry Studio | [`ModelList.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/ModelList/ModelList.tsx) / [`ProviderModelList.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/ModelList/ProviderModelList.tsx) / [`ModelListItem.tsx`](https://github.com/CherryHQ/cherry-studio/blob/de580c2fb1903071a05b073751d8df03883c09f1/src/renderer/pages/settings/ProviderSettings/ModelList/ModelListItem.tsx) | 模型搜索、能力过滤、启停、编辑和健康检查入口 | model list row + capability chips | 批量同步、健康检查、OVMS 下载暂缓 |
| Open WebUI | [`admin settings route`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/routes/(app)/admin/settings/%5Btab%5D/+page.svelte) / [`Settings.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/admin/Settings.svelte) | admin settings tab、搜索关键词和 route 映射 | settings workspace 可分区和搜索 | admin tabs 太多，不迁移后台 IA |
| Open WebUI | [`Connections.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/admin/Settings/Connections.svelte) / [`OpenAIConnection.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/admin/Settings/Connections/OpenAIConnection.svelte) / [`OllamaConnection.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/admin/Settings/Connections/OllamaConnection.svelte) | OpenAI / Ollama 连接开关、base URL、keys 和连接 modal | connection row 与保存后刷新 models | 多 URL、多 backend config 和 admin 权限过重 |
| Open WebUI | [`Models.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/admin/Settings/Models.svelte) / [`ModelList.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/admin/Settings/Models/ModelList.svelte) / [`ModelSettingsModal.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/admin/Settings/Models/ModelSettingsModal.svelte) | 模型 CRUD、可见 / 启用、排序、分页和管理 modal | toolbar + filter + list + modal | CRUD 管理台不进入桌宠控制台 |
| Open WebUI | [`Database.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/admin/Settings/Database.svelte) / [`CodeExecution.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/admin/Settings/CodeExecution.svelte) / [`Pipelines.svelte`](https://github.com/open-webui/open-webui/blob/02dc3e689ceac915a870b373318b99c029ddf603/src/lib/components/admin/Settings/Pipelines.svelte) | 后台级高级配置 | advanced 独立 tab / panel | 不把 provider 设置扩成平台管理后台 |
| LobeChat | [`SettingContainer.tsx`](https://github.com/lobehub/lobe-chat/blob/20cea3a6bf295784ce3f35799de400734f70c5d4/src/features/Setting/SettingContainer.tsx) / [`Footer.tsx`](https://github.com/lobehub/lobe-chat/blob/20cea3a6bf295784ce3f35799de400734f70c5d4/src/features/Setting/Footer.tsx) | 设置内容容器和底部动作 | 轻量 container + footer action | 缺少完整 provider credential workspace |
| LobeChat | [`aiProvider/action.ts`](https://github.com/lobehub/lobe-chat/blob/20cea3a6bf295784ce3f35799de400734f70c5d4/src/store/aiInfra/slices/aiProvider/action.ts) / [`aiModel/action.ts`](https://github.com/lobehub/lobe-chat/blob/20cea3a6bf295784ce3f35799de400734f70c5d4/src/store/aiInfra/slices/aiModel/action.ts) / [`serverConfig/Provider.tsx`](https://github.com/lobehub/lobe-chat/blob/20cea3a6bf295784ce3f35799de400734f70c5d4/src/store/serverConfig/Provider.tsx) | AI provider / model store 与 server config provider | 设置 UI 与 AI infra state 分层 | Next / App Router + server config 架构不迁移 |
| LobeChat | [`ModelSwitchPanel/index.tsx`](https://github.com/lobehub/lobe-chat/blob/20cea3a6bf295784ce3f35799de400734f70c5d4/src/features/ModelSwitchPanel/index.tsx) / [`PanelContent.tsx`](https://github.com/lobehub/lobe-chat/blob/20cea3a6bf295784ce3f35799de400734f70c5d4/src/features/ModelSwitchPanel/components/PanelContent.tsx) / [`ModelDetailPanel.tsx`](https://github.com/lobehub/lobe-chat/blob/20cea3a6bf295784ce3f35799de400734f70c5d4/src/features/ModelSwitchPanel/components/ModelDetailPanel.tsx) | 模型切换面板、列表、toolbar 和详情 | list + detail panel 的桌面工具密度 | 模型能力详情极复杂，暂缓 |

### Round C：视觉结构与密度审计

可采用范围：

- Sidebar：宽度宜保持 200-260px；row 高度约 34-44px；当前项使用低饱和 surface / hairline，不用大色块。
- Toolbar：窗口级或工作区级工具栏只放当前对象、短摘要、状态 chip 和主操作；不放长说明。
- Composer：最小高度约 64-96px，最大高度应受控；附件、模型、能力和错误状态进入 tray / status strip，不挤在输入首行。
- Panel：优先使用 split pane、canvas、inspector、summary，而不是一组同级 section card。
- Card：用于 task summary、artifact preview、review、重复项；不用于普通 section 外壳。
- Chip / tag：只承接状态、能力、覆盖率或危险提示；文本短，颜色低饱和。
- Row：列表、provider、slot coverage 和 model manager 优先用 row；避免把每一行做成独立大卡。
- Button：主操作集中到 toolbar / action row；危险操作降权；图标按钮只用于明确工具动作。
- Field：设置 / authoring 表单像 inspector field，label 短，helper 低层级；高级参数折叠。

反模式清单：

- 卡片套卡片，或把每个 section 都做成浮动卡片。
- 大 hero 首屏、长说明和一个按钮占满窗口。
- 过密 composer：终端、RAG、pipeline、技能、插件全部常驻。
- 巨型 settings 表单或单个 settings 大文件。
- provider payload、run folder、HTTP response、prompt 原文进入普通用户主层。
- 大型 SaaS / 后台 IA 直接搬到桌面端轻工具。

### Round D：z-pet mapping table

| 缺口 / 范式 | 当前等价物 | 归属 | 首个落点 | 说明 |
| --- | --- | --- | --- | --- |
| sidebar row / action | `.pet-ui-sidebar-row`、`.pet-ui-sidebar-action` | shared primitive | 控制台、聊天、Lab blueprint | 已有，真实 Lab 导航后续应接入 |
| button / icon button | `.pet-ui-button`、`.pet-ui-icon-button` | shared primitive | Wave 4 真实 Lab | 真实 Lab 仍有 `.pet-lab-button`，需迁移 |
| field / text input / textarea / select | `.pet-ui-field`、`.pet-ui-text-input`、`.pet-ui-textarea`、`.pet-ui-select` | shared primitive | Wave 4 真实 Lab | 真实 Lab 仍有 `.pet-lab-field` 与基础 input 样式 |
| surface card / empty / tag | `.pet-ui-surface-card`、`.pet-ui-empty`、`.pet-ui-tag` | shared primitive | Lab task / review / status | 真实 Lab 仍有 `.pet-lab-panel`、badge 和 message 外壳 |
| composer surface | `.pet-ui-composer-surface`、`.pet-ui-borderless-textarea` | shared primitive | Chat showcase | Lab 仅借鉴 composer-like input，不直接复用聊天 composer |
| route chip / status strip | `.pet-ui-route-chip`、`.pet-ui-tag` | shared primitive + surface layout | Chat / Lab toolbar | 需要 surface-specific status strip 结构 |
| conversation context pane | `pet-chat-workspace` 预留 shell，但无固定 pane primitive | surface-specific layout | Wave 5 conversation blueprint | 暂不阻塞 Lab |
| artifact preview | Lab blueprint canvas / review grid；聊天暂无长期 primitive | playground blueprint only | Lab blueprint、conversation blueprint | 先蓝图，真实聊天另开任务 |
| attachment tray | 聊天输入可扩展；Lab 参考图状态是领域布局 | surface-specific layout | Chat / Lab reference input | 文件处理能力不进入 Wave 4 |
| provider list/detail | 控制台 AI 设置已有 summary-first，但无固定 list/detail primitive | surface-specific layout | 控制台设置 showcase | Wave 5 或独立 settings roadmap |
| model manager | AI provider state / settings 存在业务概念 | deferred | 控制台设置后续 | 不阻塞 Lab |
| advanced disclosure | dialog / field 已有基础，disclosure 未固化 | shared primitive candidate | AI 设置、Lab 配置 | 可作为 Wave 2 候选，不在 Wave 4 强做 |
| diagnostics panel | AI diagnostics 业务已有，UI 未固化 | surface-specific layout | 控制台设置 | 不进入 Lab 主层 |
| Lab canvas / inspector / task summary | Lab blueprint 已有；真实 Lab 仍是 grid + panel | surface-specific layout | Wave 4 真实 Lab | 真实迁移核心 |
| stage progress / slot coverage / review summary | 真实 Lab 有步骤和 slot 列表；蓝图更接近目标 | surface-specific layout | Wave 4 真实 Lab | 保留业务语义，替换基础外壳 |

### Round E：候选清单与不做清单

Primitive 候选：

- `pet-ui-disclosure`：高级参数、诊断、低频详情。
- `pet-ui-status-strip`：连接、任务、streaming、error 的低噪音状态行。
- `pet-ui-list-row`：provider、model、slot coverage、attachment mini-row 的统一行密度。
- `pet-ui-split-workspace`：只作为 shell / layout 候选，避免业务 selector 进入 primitive。

Blueprint 候选：

- Lab Blueprint：已落地在 `?view=playground&demo=lab-blueprint`，后续作为真实 Lab 迁移约束。
- Conversation Workspace Blueprint：history sidebar、message list、composer、attachment tray、artifact preview、context pane、status strip。
- Settings Workspace Blueprint：settings sidebar、provider list/detail、credential section、model manager、advanced disclosure、diagnostics panel。

不做清单：

- 不引入 React / Vue / MUI / Mantine / Ant Design 等大型 UI 框架。
- 不做完整 artifact IDE、代码执行 canvas 或多版本 artifact 管理。
- 不做 RAG 管理后台、pipeline 管理、terminal、skills 管理或 provider marketplace。
- 不把 provider payload、run folder、prompt 原文和原始日志放进 Lab 主层。
- 不把聊天窗口扩成通用 AI 工作台，不把设置页扩成服务端 admin console。
- 不为本路线新增外部源码 submodule 或复制外部实现。

## AI 聊天窗口调研

### Cherry Studio

源码证据：

- [`Chat.tsx`](https://github.com/CherryHQ/cherry-studio/blob/main/src/renderer/pages/home/Chat.tsx)
- [`Inputbar.tsx`](https://github.com/CherryHQ/cherry-studio/blob/main/src/renderer/pages/home/Inputbar/Inputbar.tsx)
- [`Sidebar.tsx`](https://github.com/CherryHQ/cherry-studio/blob/main/src/renderer/components/app/Sidebar.tsx)
- [`HtmlArtifactsCard.tsx`](https://github.com/CherryHQ/cherry-studio/blob/main/src/renderer/components/CodeBlockView/HtmlArtifactsCard.tsx)

信息架构：

- 左侧是全局 sidebar 和会话 / assistant 相关入口。
- 聊天主区由 navbar、content、search、topic tabs 等模块组成。
- composer 独立为 `Inputbar`，承接附件、模型提及、知识库、发送 / 停止等状态。
- artifact 主要以消息内 HTML 卡片和弹出预览承接。

可固化范式：

- `chat shell` 只负责窗口布局，composer、artifact、topic / session 列表应模块化。
- artifact 可以先作为消息内 preview card，再升级为弹窗或侧边面板。
- 复杂输入能力应收纳进 composer 子模块，而不是把按钮散落在消息区和顶部。

不要照搬：

- Cherry Studio 的 assistant / topic / 多 tab 工作台心智偏重，不适合直接搬进 `z-pet` 的轻量 companion chat。
- 不应把桌宠聊天窗口做成完整 AI IDE 导航。

### Open WebUI

源码证据：

- [`Chat.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/chat/Chat.svelte)
- [`Messages.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/chat/Messages.svelte)
- [`MessageInput.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/chat/MessageInput.svelte)
- [`Artifacts.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/chat/Artifacts.svelte)
- [`layout/Sidebar.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/layout/Sidebar.svelte)

信息架构：

- 左侧 chats / folders / sidebar。
- 中间是 navbar、messages、message input。
- `Chat.svelte` 通过 pane group 预留横向工作台结构。
- 右侧可挂 controls、file nav、artifacts 等上下文面板。
- composer 集成文件、网页、工具、技能、终端、队列和任务状态。

可固化范式：

- `z-pet` 聊天窗口应预留“右侧上下文面板”插槽，后续可用于附件详情、桌宠记忆、生成过程、小型 canvas 或 action trace。
- conversation shell 可以有 sidebar / main / context pane 三段，但小窗默认只展开必要部分。
- 工具、附件和任务状态应以 composer / context pane 分层，而不是全部常驻在主输入行。

不要照搬：

- Open WebUI 是通用 Web 工作台，composer 功能密度过高。
- `z-pet` 不应默认暴露终端、技能、RAG、pipeline 等重功能入口。

### LibreChat

源码证据：

- [`ChatView.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/components/Chat/ChatView.tsx)
- [`ChatForm.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/components/Chat/Input/ChatForm.tsx)
- [`MessagesView`](https://github.com/danny-avila/LibreChat/tree/main/client/src/components/Chat/Messages)
- [`Artifacts.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/components/Artifacts/Artifacts.tsx)
- [`ArtifactContext.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/Providers/ArtifactContext.tsx)

信息架构：

- `ChatView` 骨架清晰：header、messages / landing、chat form、footer。
- composer 中承接文件、badge、语音、停止 / 发送等输入状态。
- artifact 有独立 provider，支持 code / preview、版本、复制 / 下载和移动端拖拽面板。

可固化范式：

- 主骨架保持极简，复杂状态下沉到独立 controller / provider / helper。
- artifact / canvas 应有独立状态域，不应绑死在 message list。
- 消息区、输入区和 artifact 区的职责边界适合作为 `z-pet` 后续组件拆分参考。

不要照搬：

- LibreChat artifact 体系偏大型 SaaS，Sandpack、分享、版本全套能力不适合 `z-pet` 初版。

### Chatbox

源码证据：

- [`Sidebar.tsx`](https://github.com/Bin-Huang/chatbox/blob/main/src/renderer/Sidebar.tsx)
- [`MessageList.tsx`](https://github.com/Bin-Huang/chatbox/blob/main/src/renderer/components/chat/MessageList.tsx)
- [`InputBox.tsx`](https://github.com/Bin-Huang/chatbox/blob/main/src/renderer/components/InputBox/InputBox.tsx)
- [`Attachments.tsx`](https://github.com/Bin-Huang/chatbox/blob/main/src/renderer/components/InputBox/Attachments.tsx)
- [`Artifact.tsx`](https://github.com/Bin-Huang/chatbox/blob/main/src/renderer/components/Artifact.tsx)

信息架构：

- 桌面 drawer sidebar + session list。
- message list 使用虚拟滚动。
- composer 独立为 `InputBox`，承接模型、MCP、知识库、token count、附件、链接预处理、压缩状态、发送 / 停止。
- artifact 以消息内 preview card 呈现，可展开 iframe 或全屏 modal。

可固化范式：

- 对 `z-pet` 最接近的是“轻桌面客户端”心智：session sidebar、消息主列、composer、附件 mini-card、消息内 artifact。
- 附件 preview 和 artifact preview 可以先用小卡片承接，但页面结构不能因此变成大卡片堆叠。
- 状态小组件化值得借鉴，例如 token / 压缩 / 工具状态都不占用主层大段文案。

不要照搬：

- Chatbox 混用 Mantine / MUI；`z-pet` 当前不应为了 UI 现代感引入多套组件库。

### NextChat

源码证据：

- [`chat.tsx`](https://github.com/ChatGPTNextWeb/NextChat/blob/main/app/components/chat.tsx)
- [`sidebar.tsx`](https://github.com/ChatGPTNextWeb/NextChat/blob/main/app/components/sidebar.tsx)
- [`chat-list.tsx`](https://github.com/ChatGPTNextWeb/NextChat/blob/main/app/components/chat-list.tsx)
- [`artifacts.tsx`](https://github.com/ChatGPTNextWeb/NextChat/blob/main/app/components/artifacts.tsx)

信息架构：

- 左侧可拖拽 sidebar + chat list。
- 主区 header、message body 和 input panel 集中在 `chat.tsx`。
- composer 承载图片上传、插件 / MCP、停止、上下文和设置入口。
- artifact 有独立分享 / iframe 预览页。

可固化范式：

- 小窗 MVP 可以采用“单主列 + 底部输入 + 可折叠左栏”的直接模型。
- 折叠左栏和主输入区固定是适合桌面小窗口的基础结构。

不要照搬：

- `chat.tsx` 职责过大，消息渲染、输入、设置、上传、语音和插件混在一起。
- `z-pet` 后续应坚持拆成 `ChatWindow / MessageList / Composer / AttachmentTray / StatusStrip / ArtifactPreview` 等清晰模块。

## 设置界面调研

### Cherry Studio Provider Settings

源码证据：

- [`ProviderSetting.tsx`](https://github.com/CherryHQ/cherry-studio/blob/main/src/renderer/pages/settings/ProviderSettings/ProviderSetting.tsx)
- [`ConnectionSettings`](https://github.com/CherryHQ/cherry-studio/tree/main/src/renderer/pages/settings/ProviderSettings/ConnectionSettings)
- [`ModelList`](https://github.com/CherryHQ/cherry-studio/tree/main/src/renderer/pages/settings/ProviderSettings/ModelList)

信息架构：

- provider list / detail。
- detail 中稳定分成 provider header、authentication section、model list。
- 模型列表提供搜索、能力筛选、启用 / 禁用分组、编辑抽屉、健康检查和同步。

可固化范式：

- `z-pet` AI 设置可以把“连接认证”和“模型管理”固定为同一个 provider / connection detail 下的两个主区块。
- API key、自定义 header、连接检查等可以用 modal / drawer / advanced section 承接。
- 模型列表应成为独立管理对象，不应在连接表单中零散平铺。

不要照搬：

- Cherry Studio provider 管理复杂度高，初期不复制多 key、批量同步、健康检查和 provider marketplace 全套。

### Open WebUI Admin Settings

源码证据：

- [`admin/Settings.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/admin/Settings.svelte)
- [`Connections.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/admin/Settings/Connections.svelte)
- [`Models.svelte`](https://github.com/open-webui/open-webui/blob/main/src/lib/components/admin/Settings/Models.svelte)
- [`Models 子组件`](https://github.com/open-webui/open-webui/tree/main/src/lib/components/admin/Settings/Models)

信息架构：

- 管理设置顶层按 General、Connections、Models、Documents、Interface、Audio、Images、Pipelines、DB 等 tab 分区。
- Connections 管 Ollama / OpenAI / direct connections。
- Models 管模型开关、隐藏、导入导出、分页和管理弹窗。

可固化范式：

- 设置页可以采用“搜索关键词 + 可路由 tab / sidebar”的结构。
- AI connection 和 model display / capability 管理应分离。
- 模型列表需要 enabled / disabled / visible / hidden 等状态筛选。

不要照搬：

- Open WebUI 是服务端管理后台，不适合作为 `z-pet` 桌面端默认 IA。
- 不应复制 admin 权限、用户角色、数据库、pipeline 等后台功能密度。

### LobeChat / LobeHub Settings

源码证据：

- [`SettingContainer.tsx`](https://github.com/lobehub/lobe-chat/blob/20cea3a6bf295784ce3f35799de400734f70c5d4/src/features/Setting/SettingContainer.tsx)
- [`ModelSwitchPanel`](https://github.com/lobehub/lobe-chat/tree/20cea3a6bf295784ce3f35799de400734f70c5d4/src/features/ModelSwitchPanel)
- [`aiProvider action`](https://github.com/lobehub/lobe-chat/blob/20cea3a6bf295784ce3f35799de400734f70c5d4/src/store/aiInfra/slices/aiProvider/action.ts)
- [`aiModel action`](https://github.com/lobehub/lobe-chat/blob/20cea3a6bf295784ce3f35799de400734f70c5d4/src/store/aiInfra/slices/aiModel/action.ts)
- [`serverConfig Provider`](https://github.com/lobehub/lobe-chat/blob/20cea3a6bf295784ce3f35799de400734f70c5d4/src/store/serverConfig/Provider.tsx)

信息架构：

- settings 使用轻量 container 和 footer action。
- 模型选择使用列表 + detail panel。
- provider / model 状态由 AI infra store 分层承接。

可固化范式：

- `z-pet` 设置 UI 和 AI provider / model state 应保持分层，而不是让表单直接揉进 runtime 逻辑。
- 模型列表 / 模型详情可以像 inspector panel 一样承接，不必铺成整页。
- 轻量 container + footer action 适合后续设置详情或 model manager 弹层。

不要照搬：

- LobeChat 是大型 monorepo / SaaS 级架构，`z-pet` 不应引入过重包边界。
- 它不是最佳 provider credential form 样本，连接凭据仍优先参考 Cherry Studio Provider Settings。

### LibreChat Settings

源码证据：

- [`Settings.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/components/Nav/Settings.tsx)
- [`EndpointSettings.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/components/Endpoints/EndpointSettings.tsx)
- [`Endpoint provider settings`](https://github.com/danny-avila/LibreChat/tree/main/client/src/components/Endpoints/Settings)

信息架构：

- 普通设置使用 vertical tabs。
- endpoint settings 根据当前 endpoint 动态选择 OpenAI、Anthropic、Google、Bedrock、Advanced 等表单。

可固化范式：

- 基础 app settings 和当前 provider / endpoint 高级参数应分开。
- 高级参数只在相关 provider / model 下出现，不进入全局第一页。
- 对 `z-pet` 来说，provider-specific advanced settings 应被收纳到高级兼容设置或诊断详情。

不要照搬：

- 不应把 account、balance、speech 等通用聊天产品功能全部搬进桌宠设置。
- endpoint 动态表单可以借鉴，但不能让普通用户默认面对过多参数。

### NextChat Settings

源码证据：

- [`settings.tsx`](https://github.com/ChatGPTNextWeb/NextChat/blob/main/app/components/settings.tsx)
- [`model-config.tsx`](https://github.com/ChatGPTNextWeb/NextChat/blob/main/app/components/model-config.tsx)

信息架构：

- 单个 settings 组件承载大量 app、provider、model、prompt、sync、danger 项。
- 模型参数使用统一 `ModelConfigList`，provider 选择器按 optgroup 分组。

可固化范式：

- 小型桌面工具可以借鉴统一 list item / field row 表单结构。
- provider 分组选择器清晰，适合 `z-pet` 后续服务商选择。

不要照搬：

- NextChat 是反面提醒：巨型 settings 组件后续难拆。
- `z-pet` 不应把控制台设置重做成一个大文件或一个大表单。

## z-pet 应固化的 UI 范式

### Conversation Workspace

建议后续在设计文档和 primitive 中固化这些概念：

- `conversation-shell`：承接历史栏、消息主区、可选上下文面板。
- `message-list`：只负责消息时间线、消息操作和流式占位。
- `composer`：承接文本、附件 tray、发送 / 停止、模型 / 能力摘要。
- `attachment-tray`：承接图片 / 文件 mini-card、移除、状态和能力提示。
- `artifact-preview`：先支持消息内 preview card，后续再支持右侧 pane 或 modal。
- `context-pane`：可选右侧面板，用于附件详情、桌宠记忆、生成过程或 action trace。
- `status-strip`：低噪音表达连接、route 能力、thinking / streaming / error 等状态。

这些范式应服务 `z-pet` 的 companion chat，不应把通用 AI 工作台的所有工具入口搬进第一层。

### Settings Workspace

建议后续在设计文档和 primitive 中固化这些概念：

- `settings-shell`：稳定 sidebar / main / titlebar safe area。
- `settings-section-meta`：设置导航和 section 由 metadata 驱动。
- `provider-list-detail`：左侧连接 / 服务商列表，右侧 detail。
- `connection-summary`：只展示用户可理解的连接状态。
- `credential-section`：API key / provider 凭据独立承接，不泄露 secret。
- `model-manager`：搜索、启用 / 禁用、默认模型、能力标签和高级编辑。
- `advanced-disclosure`：协议、endpoint path、headers、模型级覆盖等进入高级折叠。
- `diagnostics-panel`：连接测试、最近错误、脱敏导出和兼容详情集中到诊断。

### Lab / Hatch Authoring Workspace

桌宠实验室可以从两条调研线合并借鉴：

- 从 conversation workspace 借鉴：composer-like input、attachment tray、task status、artifact / preview。
- 从 settings workspace 借鉴：inspector form、provider credential section、advanced disclosure、diagnostics。

推荐结构：

- 左侧：阶段 / 页面导航。
- 顶部：当前任务摘要 + 主操作 toolbar。
- 中间：persona / slot asset / contact sheet preview，作为 canvas / artifact 区。
- 右侧或下方：inspector 表单。
- 状态区：阶段进度、slot coverage、needs-review、失败恢复。

反模式：

- 每个 section 都包成卡片。
- 第一屏是大标题、长说明和一个主按钮。
- provider、payload、run folder、task snapshot 等内部词进入主层。

## 后续提升路径

这份 navigation 调研不直接定义长期产品承诺。建议按以下顺序提升：

1. 在 `docs/development/done/2026-06-07-ui-modernization-and-lab-blueprint-roadmap.md` 中保留已完成波次和验收记录。
2. 稳定结论同步到 `docs/design/modern-desktop-tool-ui-design.md`、`docs/design/chat-window-ui-design.md`、`docs/design/control-console-ui-design.md`、`docs/design/hatch-generation-ui-design.md`。
3. 需要工程固化的范式进入 `docs/design/ui-governance.md` 和 `src/styles/ui-primitives.css` / playground showcase。
4. 真实 UI 改造前，先在 playground 里做对应 blueprint，避免 Agent 直接在业务页面中自由发挥。
