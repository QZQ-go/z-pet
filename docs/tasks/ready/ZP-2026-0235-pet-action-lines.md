ID: ZP-2026-0235
Kind: feature
Title: 动作自带台词
Created: 2026-12-28
Updated: 2026-12-29
Scope: action-authoring, pet-runtime, desktop-pet, suite-package
Related: ZP-2026-0167, ZP-2026-0229, ZP-2026-0236, ZP-2026-0231.4, ZP-2026-0231.5, ZP-2026-0231.6

# 动作自带台词

**一位作者给自己的角色写一句摸头反应，朋友导入作品后，断网也能看到同一幅图、同一个动作和那句话。** 以此验收[角色陪伴与自由定制](../../product/角色陪伴与自由定制.md)中的创作与分享体验。

本任务独立交付蓝图编辑、试演、桌面播放和套组往返。所有选择在本地完成，不读取人格示例、聊天记录或模型设置，不发起请求，不创建消息。互动怎样成为聊天输入单列在 [ZP-2026-0236](./ZP-2026-0236-interaction-chat-input.md)。下文是开发方案，当前版本还没有动作台词。

## 作者怎样做出一段表演

从「交互蓝图」选中动作，在现有[动作属性](../../../src/action-authoring/blueprint-action-inspector.ts)中增加可展开的「动作台词」。空态提供「添加台词」。只有一个适用入口时默认选中，写一句即可试演。多入口时显式选择触发方式。按需再限定某张素材或连续触摸。沿用[蓝图的创作层级](../../design/action-orchestration-workspace/authoring-convergence-principles.md)，不增加一级页面或新线路。

| 作者选的条件 | 一句台词 | 桌面表现 |
| --- | --- | --- |
| 摸头，单次 | 「轻一点，发带要歪啦。」 | 触摸立即做动作，图稳定后出字 |
| 摸头，连续 | 「……怎么停了？」 | 连摸几下只在停手后说一次 |
| 点击身体，任意次数 | 「有点痒喵！」 | 聊天恰好用到同一害羞动作时保持安静 |
| 自由活动，仅冰棍这张图 | 「嘶，冰到牙了。」 | 抽到喝水图或插播短片时不说 |

每行可增删、修改、指定试演。提交有效修改后即时保存，失败保留草稿并可重试。切宠、切组或外部更新时核对原对象和版本，旧草稿不得写入新对象。未绑定的动作可以先写先试，标明哪些条件当前不会在桌面触发。解绑保留原组台词，重新指向其他组时不跟过去。

在「通用」提供本机「显示动作台词」开关，默认开。关闭只抑制自动展示，保留创作、显式试演、动作与正式回复。频率和停留不占用现有「桌面回复气泡时长」设置。

## 套组和开放包

纯图包沿用[开放桌宠包](../../product/开放桌宠包格式.md)的 manifest v3，动作组内层仍为 v2。[含片 v4 包](../verifying/ZP-2026-0231.6-portable-clip-packages.md)沿用同一套台词定义。建议以本机 `PetSuite.actionGroupsV2.groups[].lines` 为唯一可写来源，包内对应 `suite.actionGroups.groups[].lines`。下面是一组同时接收摸头和自由活动的动作组字段示例，`ice-01` 必须在本组素材池中存在。

```json
{
  "lines": [
    { "trigger": "pet-click.head", "touch": "single", "text": "轻一点，发带要歪啦。" },
    { "trigger": "pet-click.head", "touch": "repeat", "text": "……怎么停了？" },
    { "trigger": "scheduler.free-activity", "materialId": "ice-01", "text": "嘶，冰到牙了。" }
  ]
}
```

- 触发只允许上例两种和 `pet-click.body`。省略 `touch` 适用任意次数，自动活动不得带此字段。省略 `materialId` 表示组内通用。台词不创建绑定，不改 `actionRoutes`、说话池或 AI 人格。没有字段或列表为空时安静，删空后不补默认值。
- 初始限制为每组 32 句、每句 48 个 Unicode 码点。去首尾空白，拒绝空句、换行、控制字符、非法条件、越界和悬空引用。只渲染纯文本。编辑时定位到问题行，包校验失败指明组和条目。本机读到损坏条目时隔离该条，不误删整组或放宽条件。
- 引用本组 `visual.materialPool.materials[].id`。与 [0231.4](../done/ZP-2026-0231.4-material-clip-bindings.md) 共用稳定身份和重排回归，选材身份已交付，接入台词无需等待视频播放和 v4。禁用素材保留专属句，删除素材同时移除专属句，替换成另一素材前提示受影响的句子。整组删除后不再参与播放。
- 更新[动作组读写与合并](../../../src/suite/pet-action-group-v2.ts)、[编辑更新](../../../src/suite/pet-action-group-updates.ts)、[套组规范化](../../../src/suite/pet-suite-normalization.ts)、[包校验](../../../src/suite/pet-suite-package-manifest.ts)、[导出](../../../src/suite/pet-suite-package-export.ts)和[导入](../../../src/suite/pet-suite-package-import.ts)。克隆、修改时长、换模板、换封面、重排、重启和[备份恢复](../../../src/backup/backup-suites.ts)都要保留台词。包里只写作者内容和条件，不携带开关、抽取记录、计时器或本地路径。
- 在[默认小 Z 模板](../../../src/suite/pet-system-suite-template.ts)加入摸头和吃冰棍样例，按现有机制升级模板代次，仅新建和明确恢复默认生效。用模板构造其他角色包时剔除小 Z 专属句。旧 v3 包继续可用，旧客户端重导出可能丢掉新字段。用[统一校验入口](../../../ops/zpet-canonical-validate.mjs)核对同一批样包。首版覆盖应用创作与分享，外部制作工具、Hatch 自动写词另行安排。

## 一句话何时出现

运行时只报告这次播放的开始、可见和结束。[主窗投影](../../../src/pet-app/runtime-projection.ts)提供只读的台词候选，展示层决定是否占用气泡。播放序号贯穿三个阶段，后续能力可以各自观察同一次互动。运行时无需知道谁会说话，也不等待外部结果。

1. **记录来由。** 在[运行时](../../../src/runtime/pet-runtime.ts)保留实际受理的头部、身体点击以及[调度器](../../../src/runtime/pet-scheduler.ts)自然抽中的活动。区分 `requestFreeActivity(true)` 和共用抽取逻辑的即时请求。排除拖动收尾、悬停、菜单、AI 表情、快捷说话、工作姿态、调试命令、独立短片和聊天舞台。[动作素材绑定短片](../verifying/ZP-2026-0231.5-clip-playback-and-preview.md)后，以本次实际表现为准。播片时不说，首帧前退回对应静图时按普通静图规则处理，片中被打断不补说。
2. **动作先响应。** 每次真实进入分配播放序号，关联套组、触发、实际组和[选中素材](../../../src/runtime/pet-runtime-material-selector.ts)。先登记再渲染，兼容无翻面时同步完成。仅当图片加载成功、翻面结束、桌宠可见且仍是本次播放才展示。不能从模式名、动画循环、重绘或设置刷新推断一次新触发。
3. **只选一句。** 初始试调按同一宠、入口和组连续间隔不超过 450 ms 合并，以最后实际画面为准。需区分次数时等停手再选，否则可随画面直接展示，已说过不再补一句。先过滤来源和条件，再按专属素材、精确次数、通用句排序，同级随机避开上一句。自由活动初始按 25% 抽取，展示后 90 秒内不再主动说话。触摸单独冷却 3 秒。用可控时钟和独立随机源验证，不改变原动作抽取顺序。
4. **保留动作。** 在[主窗装配](../../../src/bootstrap/main-pet-view.ts)复用[脸侧定位](../../../src/pet-app/reply-bubble-placement.ts)和气泡外观。给[正式回复与工作提示](../../../src/pet-app/desktop-reply-bubble-surface.ts)及正在进行的首次引导让位，错过就丢弃。不要调用 `begin-speech-playback`，它会中断自由活动。短句整句出现，初始停留最多 3 秒，不换姿态、不延长动作、不跳转消息、不抢焦点，原生穿透区也不增加命中。动作结束、隐藏、换宠、关闭开关、聊天接管或卸载立即清理，旧回调不能清掉新气泡。
5. **试演隔离。** [蓝图预览](../../../src/action-authoring/pet-action-workflow-preview.ts)使用[独立试演会话](../../../src/runtime/action-preview-session.ts)。线路试演取真实入口，自由活动池线单独映射 `SCHEDULER_POOL_TRIGGER_ID`。手动节点无来源时由作者选句模拟条件，可固定素材并跳过冷却与概率。重播、停止、折叠及销毁按请求代次清理，不影响桌面计数和抽取。

## 开发顺序与验收

先用有两张图、两种入口的同一动作组打通数据往返，再从[蓝图事件](../../../src/action-authoring/pet-action-workflow-events.ts)经[控制台提交](../../../src/console/app-section-interactions.ts)接入编辑与试演，最后打开桌面播放并加入默认样例。每一步补相邻回归测试。

| 验收 | 通过条件 |
| --- | --- |
| 断网与分享 | 不配置模型，编辑、预览、重启，再用另一隔离 profile 导入导出的包。触发条件、文字与素材一致，无模型请求或聊天记录。只改一句也能备份。 |
| 绑定与生命周期 | 同一害羞组分别被触摸和 AI 调起，只有前者说话。重排、禁用、删图、改绑、缺图、旧包、空句与坏引用逐项核对。连续触摸、循环、短片、刷新、切宠均无重复或残留。 |
| 视觉和抢占 | 用 `?view=console-smoke&scenario=blueprint-pool-materials`、真实蓝图和桌面检查长短句、窄窗、贴边、减少动态效果、键盘编辑、点击穿透和工作提示抢占。快捷回复照常分泡、点击定位。 |

按 [UI 工作流](../../../.agents/skills/z-pet-ui-workflow/SKILL.md)记录三档窗口、DPR、溢出和观察，分列 macOS 与 Windows 隔离 WebView 覆盖层和小窗实测范围。回归时先关闭桌面台词，保留已写配置和包读写。交付时回填[动作编辑](../../product/动作编辑产品说明.md)、开放包、[运行时](../../architecture/runtime/pet-runtime.done.md)和[桌面气泡](../../design/desktop-pet-ui-design.md)。
