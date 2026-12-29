# 交互蓝图该帮用户做哪些决定

2026-12-28 调查，供讨论。用 `dev` 的 `ad2718d3` 和同日含悬停回应的工作区（随后提交为 `a385f3b5`）分别检查，以下两个实验结论一致。未改变产品定义或排期。

**建议下一轮先打磨用户每天见到的桌宠，蓝图保留试演和手工微调，先补一处会误导作者的信息。** 整套编排可以用已有创作工程试一次人和 Agent 协作。现在还没有用户对照数据，无法断言手工创作走不通。

## 两只蓝图相同的小 Z，桌面演出不同

默认小 Z 导出为 `.zpet` 再导入，选择「自由活动 → 吃冰棍」。导出前后的自由活动数据和蓝图渲染出的 HTML 完全相同。三组动作仍是玩手机、踮脚张望、吃冰棍。「通用 → 自由活动时播放短片」保持开启。**原版能插播四段，导入版一段也没有。**

| 从默认小 Z 开始，分别做一次操作 | 普通活动组数 | 吃冰棍启用图片数 | 可供桌面插播的短片数 |
| --- | ---: | ---: | ---: |
| 保持默认 | 3 | 2 | 4 |
| 只停用原配第一张冰棍图 | 3 | 1 | 0 |
| 只停用第二张冰棍图 | 3 | 1 | 4 |
| 复制并切到副本 | 3 | 2 | 0 |
| 导出、导入并切到新套组 | 3 | 2 | 0 |

四段是打瞌睡、吃冰棍、伸懒腰和挥手。[桌面选片](https://github.com/QZQ-go/z-pet/blob/299fdaeb82e79cb4ddc5e5ee09aa9d657bbb4b95/src/pet-app/xiaoz-clips.ts#L22)同时要求内置模板来源、默认待机图、三组默认候选和启用指定冰棍图。第一张图重新启用后，四段一起恢复。[复制](../../../src/state/pet-preferences-service-state.ts#L243)会改变来源。这里测的是能取到几段，实际播放还受[可见性、低功耗和减少动态效果](../../../src/runtime/pet-runtime.ts#L806)影响。

蓝图按动作组[发起试演](../../../src/action-authoring/pet-action-workflow-preview.ts#L110)，[试演会话](../../../src/runtime/action-preview-session.ts#L242)关闭自动调度。试演「吃冰棍」看到的是普通图片与模板。菜单里的[小小挥手](../../../src/runtime/pet-action-template-builtin.ts#L23)也是模板。桌面短片另用[分页 WebP 和逐帧点击轮廓](https://github.com/QZQ-go/z-pet/blob/299fdaeb82e79cb4ddc5e5ee09aa9d657bbb4b95/docs/architecture/runtime/pet-runtime.done.md#桌面小-z-的自由活动短片)。当前 [v3 包](./free-activity-motion-architecture-2026-12-26.md#现有-v3-导入器实测)没有这份绑定，Agent 直接往清单里加字段也带不走它。

**复现方法。** Node 24 下用 Vite 加载源码，从默认偏好创建各分支。按[素材开关规则](../../../src/console/action-editor-panel.ts#L309)更新素材池并规范化，复制用 `cloneSuite`，往返用[实际导出和导入函数](../../../src/state/pet-preferences-package-io.ts)及内存存储。分别比较 `createActionWorkflowPreviewData` 的自由活动组、`renderActionWorkflowWorkspace` 的输出和 `getXiaozClips` 的结果。浏览器连接不可用，未重测实机画面、窗口命中或跨设备安装。

## 同样八张图，角色可以安静很多

取[佩丽卡的编排案例](../../../.agents/skills/zpet-character-production/references/interaction-design.md#按触发频率安排动作)的结构，用八个素材标识模拟三张轻表情、五张大幅度外勤姿态。每次都从静息发起普通活动，调用项目的[调度器](../../../src/runtime/pet-scheduler.ts#L105)与[组内选图](../../../src/runtime/pet-runtime-material-selector.ts#L48)，不插播短片。用 10 个不同随机种子，各抽 40 次。

| 分组 | 40 次里有几次大动作 | 角色能展示几种姿态 |
| --- | ---: | ---: |
| 每张图各占一组 | 25 | 8 |
| 三张轻表情各一组，五张外勤共一组 | 10 | 8 |

两种结果在十轮中都相同。调度器把组打乱，每组轮到一次再重排。前者每八次里有五次外勤，后者每四次只有一次，轮到后再换外勤图。这里算的是次数，没有测屏幕停留时长或用户偏好。

用户说「我工作时希望她安静点，偶尔才做大动作」，Agent 可以提出后一种分组，先让用户比较两段连续表现。若某一张必须单独响应点击或停留更久，就要另留一组。过去[十九张表情的案例](../../tasks/done/ZP-2026-0205-blueprint-free-activity-pools-and-hatch-materials.md)已验证合组与画布折叠都可行。折叠只影响画布，合组可能改变出场频率。

## 哪些事仍值得直接动手

默认的身体点击和聊天害羞[共用一组动作](../../../src/action-authoring/action-workflow-workspace.test.ts#L260)。用户只想改点击回应时，换掉共用图片会连聊天一起改。看清两条线、只改其中一条、分别试演，这些操作应该能在没配模型时完成。Agent 做完后，用户也能在同一个地方检查。

外部项目提供了三种可借鉴的分工。以下为当日查阅的项目文档，未比较使用率。

- [CrossPet](https://github.com/lokicorvus/crosspet#自定义)用角色目录和配置表达作品，另有开发者控制台逐个检查姿态与场景。可以把制作和验收分开。
- [OpenAI 的 hatch-pet](https://github.com/openai/skills/blob/main/skills/.curated/hatch-pet/SKILL.md)从概念或参考图开始，用脚本组装、校验并生成预览。它有预定的九种状态，不能由此推断 Agent 会替任意角色安排好节奏。
- [dsh-pet 自制指南](https://github.com/PC2005-cloud/dsh-pet/blob/main/MAKE-YOUR-OWN-PET.md)把源视频、抠像、归一化和转码放在制作阶段。单是睡觉就有入睡、循环和醒来三段。能播放短片以后，作者仍需要决定何时打断、怎样收尾。

## 下一轮怎么判断

1. **让用户知道哪些短片会播。** 在自由活动旁说明这只桌宠能否插播、为何停播，复制或导出时说明内置演出不会带到副本。复用桌面选片条件，避免另写一份规则。现有画布、素材编辑、绑定和试演保留，暂缓视频时间线、拖线和批量参数面板。
2. **先看一次真实互动。** [动作自带台词](../../tasks/ready/ZP-2026-0235-pet-action-lines.md)可以从蓝图里写一句、立即试演开始。没配模型也能看到小 Z 被摸头时眯眼接话，连摸不刷屏。[互动成为聊天输入](../../tasks/ready/ZP-2026-0236-interaction-chat-input.md)可独立验证。哪怕没写台词，用户摸头后从[悬停入口](../../tasks/verifying/ZP-2026-0234-pet-hover-quick-actions.md)追问「刚才那下舒服吗」，有模型的桌宠能否接上？这三项是调查时的计划。
3. **用同一批现成图比较两种制作方式。** 请作者分别手调和让 Agent 在[工程副本](../../product/桌宠创作工程规范.md)里做「偶尔才做大动作」与「只改点身体的反应」。交换任务顺序，记录做到满意的时间、求助次数、误改和能否自己改回来。现有[升级会整包替换](../../product/桌宠套组产品说明.md#6-显式升级与上一版本恢复)，试验另装新套组。若整套编排受益、单项手改更快，就保留这种分工。若多人反复卡在同一个局部操作，就优先补那个控件。
4. **收到第二只角色的短片需求时**，按[已有提案的第 4 至 6 项](../../tasks/verifying/ZP-2026-0231-free-activity-clips-roadmap.md)试一组两份素材，其中一份带短片。先看能否稳定选对、试演与桌面一致、分享后仍能播，再决定是否需要更多编辑能力。
