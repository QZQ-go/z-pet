# 开源 AI 设置的流程与界面模式调查

> 类型：外部 UI 调查；本报告是设计输入，不是运行时或凭据架构决策。
> 获取日期：2026-09-15。通过 GitHub API 获取默认分支最新 commit，再读取固定 commit 的官方源码。
> 范围：服务商列表、添加与编辑、默认模型、高级设置。未运行外部应用，视觉判断来自组件结构和样式源码。

## 调查快照

| 项目 | 固定版本 | 主要源码 |
| --- | --- | --- |
| OpenBitFun | [`a0d6a6fe53e0d86fa81d61390cf6f661e8a55307`](https://github.com&#47;GCWing&#47;OpenBitFun&#47;tree&#47;a0d6a6fe53e0d86fa81d61390cf6f661e8a55307)，commit 时间 2026-09-15 09:01 UTC | `ModelSettingsPage.tsx`、同名 SCSS、`DefaultModelConfig.tsx` |
| OpenCode | [`e03db9bc6908f75c9334d8aa997deeaac81c0298`](https://github.com&#47;anomalyco&#47;opencode&#47;tree&#47;e03db9bc6908f75c9334d8aa997deeaac81c0298)，commit 时间 2026-09-14 21:41 UTC | `settings-v2/providers.tsx`、`parts/row.tsx`、`settings-v2.css`、`dialog-connect-provider.tsx` |

OpenCode 本次读取的是 `anomalyco/opencode` 的官方仓库及其正在开发的 `settings-v2`，不把这套界面描述成已覆盖所有稳定发行版。OpenBitFun 也是源码快照，不声称对其发行安装包做过视觉验收。

## 可核对的外部事实

### OpenBitFun：先选择服务商，再进入集中编辑

- 服务商选择器默认只呈现 6 项，搜索会显示全部匹配结果；搜索范围包含 ID、英文名、本地化名称、描述和模型名称。中文界面优先排列中国大陆服务商，仍保留完整目录。参见 [列表排序与搜索](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a0d6a6fe53e0d86fa81d61390cf6f661e8a55307&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;components&#47;ModelSettingsPage.tsx#L653)。
- 选择服务商后，模板预填名称、地址和 API 格式，切换到表单；模型候选不会被静默选中。参见 [模板选择处理](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a0d6a6fe53e0d86fa81d61390cf6f661e8a55307&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;components&#47;ModelSettingsPage.tsx#L1453)。
- 选择器使用纵向行列表、细分隔线、整行选择目标与末尾箭头。获取 key 的链接与选择按钮并列，避免交互元素嵌套。SCSS 明确采用纵向结构，行最小高度 68px。参见 [选择器组件](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a0d6a6fe53e0d86fa81d61390cf6f661e8a55307&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;components&#47;ModelSettingsPage.tsx#L2277) 和 [行样式](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a0d6a6fe53e0d86fa81d61390cf6f661e8a55307&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;components&#47;ModelSettingsPage.scss#L1652)。
- 已有配置按服务商组织为可折叠组；组头显示名称、模型数量和协议标签，编辑、删除放在右侧。模型详细信息再按需展开。参见 [服务商分组](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a0d6a6fe53e0d86fa81d61390cf6f661e8a55307&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;components&#47;ModelSettingsPage.tsx#L3810)。
- 编辑发生在 Dialog，取消与保存集中在底部；保存中禁用编辑区。高级选项初始关闭，额外请求头等较长说明放入 tooltip。这里的高级显示开关只是界面状态，不是运行时能力开关。参见 [初始状态](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a0d6a6fe53e0d86fa81d61390cf6f661e8a55307&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;components&#47;ModelSettingsPage.tsx#L414)、[高级表单](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a0d6a6fe53e0d86fa81d61390cf6f661e8a55307&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;components&#47;ModelSettingsPage.tsx#L3107) 和 [编辑 Dialog](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a0d6a6fe53e0d86fa81d61390cf6f661e8a55307&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;components&#47;ModelSettingsPage.tsx#L4155)。
- 默认模型独立于服务商编辑：主模型、快速模型、图像理解和语音识别分别使用普通设置行与 Combobox；模型候选按能力筛选。参见 [默认模型行与能力过滤](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a0d6a6fe53e0d86fa81d61390cf6f661e8a55307&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;components&#47;DefaultModelConfig.tsx#L173)。

### OpenCode：短状态列表与最少步骤的连接表单

- 已连接服务商与热门待连接服务商分区。已连接行仅保留 16px 图标、名称、来源标签和一个断开操作；热门行用一个连接按钮，完整目录另有入口。参见 [服务商页面](https://github.com&#47;anomalyco&#47;opencode&#47;blob&#47;e03db9bc6908f75c9334d8aa997deeaac81c0298&#47;packages&#47;app&#47;src&#47;components&#47;settings-v2&#47;providers.tsx#L145)。
- 连接表单有明确返回层级；仅有一种认证方式时自动跳过方式选择。API key 表单聚焦输入，错误在字段附近显示，只有一个继续按钮；成功后刷新列表、关闭 Dialog 并给出短反馈。参见 [跳过唯一选项与返回逻辑](https://github.com&#47;anomalyco&#47;opencode&#47;blob&#47;e03db9bc6908f75c9334d8aa997deeaac81c0298&#47;packages&#47;app&#47;src&#47;components&#47;dialog-connect-provider.tsx#L708) 和 [API key 表单](https://github.com&#47;anomalyco&#47;opencode&#47;blob&#47;e03db9bc6908f75c9334d8aa997deeaac81c0298&#47;packages&#47;app&#47;src&#47;components&#47;dialog-connect-provider.tsx#L806)。
- 设置行使用固定语义结构：左侧标题及必要描述，右侧控件。样式统一为 13px 正文、细边界和一致间距；宽度低于 640px 时允许换行，控件占满可用宽度。参见 [通用设置行](https://github.com&#47;anomalyco&#47;opencode&#47;blob&#47;e03db9bc6908f75c9334d8aa997deeaac81c0298&#47;packages&#47;app&#47;src&#47;components&#47;settings-v2&#47;parts&#47;row.tsx#L10) 和 [设置行响应式样式](https://github.com&#47;anomalyco&#47;opencode&#47;blob&#47;e03db9bc6908f75c9334d8aa997deeaac81c0298&#47;packages&#47;app&#47;src&#47;components&#47;settings-v2&#47;settings-v2.css#L98)。
- 模型管理独立成页，支持按名称、ID 和服务商搜索；模型按服务商分组，搜索时自动展开匹配分组。模型是否可见用逐行开关表达，不重复展示整套连接配置。参见 [模型管理](https://github.com&#47;anomalyco&#47;opencode&#47;blob&#47;e03db9bc6908f75c9334d8aa997deeaac81c0298&#47;packages&#47;app&#47;src&#47;components&#47;settings-v2&#47;models.tsx#L37)。

## 对 z-pet 的适配建议

以下是基于外部事实与 [z-pet UI North Star](../../design/ui-north-star.md) 的设计推论，不是原项目对 z-pet 的要求。

1. **已配置连接改为紧凑列表。** 行内优先显示连接名、服务商名、当前可用状态和一个“配置”操作；选中态、短状态与分隔线代替多种边框、彩色标签和长段文字。endpoint、协议、凭据说明进入编辑表面。OpenBitFun 的分组行和 OpenCode 的已连接列表均可支撑这种拆分；z-pet 无须照搬 OpenBitFun 的协议标签。
2. **添加流程按任务收敛。** “添加连接 → 选择服务商 → 填入必要信息 → 保存”形成连续路径；常用服务商短列表与搜索承接完整目录，自定义连接是一个明确选项。复用现有模板预填，已有单一认证方式无需额外选择；常规表单只留下当下需要的字段，连接高级项按需展开。
3. **当前聊天模型先于连接维护。** 页面顶部以一行可操作摘要回答“桌宠正在使用什么模型”；连接列表负责维护入口，二者不混成每张卡片里的大表单。借鉴 OpenBitFun 的默认模型独立行，只保留 z-pet 现有模型职责，不顺带增加主模型、快速模型等新产品能力。
4. **AI 高级设置按真实行为分组为设置行。** 用简短分组标题、左侧标签与右侧控件组织现有功能；数值、单位、当前值贴近控件。只影响某个选项的说明跟随该项出现，长诊断、路径和运行时细节进入 disclosure。不要把每个分组做成独立浮层卡片，也不要把“高级设置”本身做成会被误认为功能开关的 Switch。
5. **每个编辑区域只保留清楚的提交与反馈位置。** 编辑器底部集中保存、取消；测试与获取模型属于次操作，状态在动作附近短暂或就地显示。错误出现时提供具体恢复动作，平时不占用连接列表的多行说明。保存中、失败和成功需可辨别，保留现有草稿与保存语义。
6. **复用行结构，同时保留 z-pet 的密度与颜色。** 借鉴整行目标、细分隔线、稳定控件对齐、窄宽度换行；字号、青绿强调、灰色底盘仍取 z-pet token。不要直接复制 OpenCode 的 20px 行上下留白或 OpenBitFun 的完整工具工作台；最终以 `1100×760`、`820×620`、`560×420` 的真实 z-pet 页面验证。

## 适用边界

本轮不研究或改变 credential store、OAuth payload、provider 协议、Pi 集成或 runtime 选择；这些继续遵循现有架构决策。未复制外部品牌、图标资产或整套组件。上游有可借鉴的交互，也仍有大量说明和多区块结构，因此不能把任何一个项目作为整体套用的模板。
