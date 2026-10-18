# AI 设置采用 OpenBitFun 的固定版本证据

核对日期：2026-10-18（UTC+8）。来源类型：client-derived，官方源码与 z-pet 本地运行观察。产品决定与开发范围见 [ZP-2026-0127](../../tasks/verifying/ZP-2026-0127-ai-settings-openbitfun-adoption.md)；本文只记录调查证据。

## 来源和方法

- 官方仓库：[GCWing/OpenBitFun](https://github.com/GCWing/OpenBitFun)。本次 GitHub releases/latest 返回 [v1.0.6](https://github.com/GCWing/OpenBitFun/releases/tag/v1.0.6)，发布时间 2026-10-15 19:22:37（UTC+8）；tag ref 指向 **6025842531d6240afdf97b2a53728be048293968**。
- 另核对本次 main **18a7258dd2a7e3020c207b9c2d7f773cd05f8a2a**，提交时间 2026-10-18 18:25:23（UTC+8）。ModelSettingsPage.tsx、ModelPoolCardActions.tsx、zh-CN/settings/models.json 三个关键文件与 v1.0.6 逐字节一致；以下结论固定引用发行 tag 对应 SHA，不依赖浮动 main。
- 通过官方 API / raw 文件只读获取所需源码；未运行 OpenBitFun 完整安装包，因此本报告不声称已完成上游原生 UI 或视觉验收。
- z-pet 观察当前生产 renderer 的 console-smoke 隔离场景，数据与凭据为内存 fixture，不读取或修改用户实际 DeepSeek 配置。
- 本机 local/reference/openbitfun-71bc498a 是 2026-09-29 的旧快照，提供商分组布局不能作为本次采用基线。[2026-10-10 报告](./model-management-layout-research-2026-10-10.md) 已记录 v1.0.5 转为模型池；本次进一步固定 v1.0.6 的完整产品流程。

## 上游事实

| 观察 | 固定源码 | 含义 / 局限 |
| --- | --- | --- |
| 页面开头提供添加入口 | [ModelSettingsPage 4048](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L4048) | 「添加或导入模型」区中有始终可见的添加按钮，已有服务以次要摘要呈现 |
| 模型池跨供应商平铺 | [筛选与排序 2468](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L2468)、[模型池 4161](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L4161) | 默认展示已配置模型集合；名称为主，来源和用途次级 |
| 提供商选择与编辑连续 | [新建入口 1267](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L1267)、[表单 3350](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L3350) | 用户不用先进入另一连接主页面建立对象 |
| 快速添加与手填 | [ModelDiscoveryPicker 74](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelDiscoveryPicker.tsx#L74) | 独立选择窗口承接搜索、刷新与多选，手填模型为并列路径 |
| 模型就地操作 | [ModelPoolCardActions 35](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelPoolCardActions.tsx#L35) | 编辑 / 测试 / 启停与更多菜单删除，操作归属于模型 |
| 保存后自动测试 | [保存与验证 2025](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L2025) | 配置提交后选择需验证项并顺序调用；不是测试通过才允许保存 |
| 可删除最后模型 | [引用检查与删除 2094](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L2094) | 先检查默认 / 任务 / Agent 引用，确认后过滤目标；没有必须保留一个模型的条件 |
| 连接维护降级 | [管理连接入口 4177](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L4177)、[Dialog 4364](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L4364) | 保留共享来源管理，不把连接当成添加模型的一级前置页 |
| 草稿关闭与冲突 | [确认窗口 4762](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L4762) | 保留并关闭 / 放弃 / 继续编辑，以及切换目标时的草稿冲突处理 |
| 模型池不等于故障转移 | [选用模式 4151](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L4151) | 智能 / 电池模式仍是尚未开放占位，不可当成已实现能力照搬 |
| 内部仍有共享服务身份 | [保存数据 1920](https://github.com/GCWing/OpenBitFun/blob/6025842531d6240afdf97b2a53728be048293968/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L1920) | provider_instance_id 表达共享来源；其逐模型保存 api_key 的格式不作为 z-pet 凭据存储路线 |

## z-pet 观察结果

- 默认进入模型页；已有配置且未筛选某连接时「添加模型」由选择连接的下拉框承接，只列已有连接，单个连接也一样；零连接时按钮改名为「添加连接」。代码见 src/console/ai-settings-model-overview.ts 的 renderAiModelOverview。
- 连接是与模型、高级设置同级的页面，页头新增只在连接页出现；首次用户需要先理解这层实体。
- 每条连接的最后一个启用模型被 canRemove 和 handler 两次检查阻止删除，tooltip 为「至少保留一个模型」。这不是 DeepSeek 特例；隔离场景移除 local-fast 后，local-model 的删除按钮立即 disabled，已在 DOM 核实。
- ai-empty 与 ai-overview 场景在 1100×760 / DPR 1 观察；本次为问题复现，不是改造后的三档视觉验收。截图为临时本机资料，不入 Git。
- 底层支持删除所有连接，已有会话按 configurationId + modelId 引用。零启用模型已有部分支持，但 modelId / modelIds normalization 与表单草稿合并可能重新启用旧模型；这属于改造必须收口的生命周期适配。
- 子代理运行四个相关测试文件，72 项通过，说明反馈中的主要问题被当前规则与测试固化；不把这些基线测试当成新流程验收。

## 采用结论的归属

用户于 2026-10-18 明确要求 AI 设置 UI 与产品流程全面参考 OpenBitFun，以降低个人开源维护成本；已接受默认模型池与常显添加按钮。开发计划、必要适配、明确非目标和验收标准统一进入 [ZP-2026-0127](../../tasks/verifying/ZP-2026-0127-ai-settings-openbitfun-adoption.md)。本报告不修改现行架构已实现状态，也不把上游的全部账号、订阅和推理运行时能力视为 z-pet 承诺。
