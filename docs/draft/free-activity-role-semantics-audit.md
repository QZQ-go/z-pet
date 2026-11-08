# 自由活动动作组的语义固化调查与改造建议

> 类型：draft / 调查报告
> 调查日期：2026-11-03
> 范围：主应用当前工作树、公共制作 skill，以及独立 `z-pet-tool` 仓库的当前实现。
> 状态：本报告保留 2026-11-03 调查快照；实施由 [ZP-2026-0167](../tasks/done/ZP-2026-0167-free-activity-semantic-decoupling.md) 承接，已于 2026-11-08 验收完成。
> 2026-11-03 建档复核：初稿的长期 alias/旧包兼容建议未充分考虑 ADR 0009，相关段落已修正为备份后一次性升级在用数据；具体交付和验收以任务为准。

## 结论

用户指出的问题成立：最初代表默认角色具体表演的“玩手机、吃冰棍”，已经同时成为编辑器默认定义、运行时 mode / visual slot、AI 能力词表和生成工具的必需素材语义。新角色被引导套用这些动作，有可定位的工程原因，不能只靠改界面文字或提醒制作 Agent 解决。

但不需要重写随机调度。项目已经具备 `free-activity` 行为类别、任意字符串的动作组 ID、素材池，以及 `scheduler.free-activity` 随机池路由。需要完成的是：让这些通用抽象真正成为各层的事实源，把具体表演移回每只桌宠自己的动作配置。

“随机动作组 1、2、……”适合作为未命名组的缺省名称，不应再次成为必须存在两个或四个的固定系统状态。命名后的猫可以有“理毛、伸懒腰、甩尾”；默认小 Z 的真实素材仍可以描述为“玩手机、吃冰棍”。

## 1. 当前事实与证据

### 1.1 截图的名称来自共享编辑器模型

- [pet-action-editor-model.ts](../../src/suite/pet-action-editor-model.ts) 的 `ACTION_EDITOR_ACTION_GROUP_DEFINITIONS`（调查时约 221–254 行）把三个自由活动定义为“手机动作组 / 踮脚动作组 / 冰棍动作组”，描述同样指定具体表演；它们的行为类别和随机触发摘要却完全相同。
- [pet-action-orchestration-workflow-view-model.ts](../../src/playground/pet-action-orchestration-workflow-view-model.ts) 从 `actionGroup.definition.name` 生成画布节点名与目标列表。因此不能只修改画布渲染层。
- [pet-visual-slots.ts](../../src/asset-store/pet-visual-slots.ts) 提供全局“玩手机休息 / 冰棍休息”等标签；模板使用场景等其他页面也消费这套标签。

### 1.2 作者已有命名字段，但内置动作组会忽略它

[pet-action-group-v2.ts](../../src/suite/pet-action-group-v2.ts) 已定义 `display.name` / `display.description`，`projectPetActionEditorInputsFromActionGroupsV2()` 也把名称带入编辑器输入。

但 `createBuiltInSuiteActionEditorActionGroup()` 直接查全局 definition，未使用输入名称；自定义组的 `createCreatedActionGroupDefinition()` 只覆盖名称，仍继承旧 definition 的描述。

本次以只读 Vite SSR 探针实际调用 `createDesktopPetActionEditorModel()`，结果如下：

| 输入 | 编辑器实际结果 | 含义 |
| --- | --- | --- |
| `id=rest-phone, name=猫咪理毛` | “手机动作组”；描述仍为拿手机 | 包中改名也可能显示不出来 |
| `id=cat-stretch, name=伸懒腰, visualSlot=rest-popsicle` | 名称保留；描述仍为吃冰棍 | 自定义 ID 也会继承错误语义 |
| `id=cat-look, name=看窗外, visualSlot=rest-looking` | 组被编辑器过滤 | 合法 runtime slot 与编辑器支持表不一致 |

第三项由 `isApprovedCreatedActionGroup()` 要求匹配编辑器定义表造成；`rest-looking` 虽在其他层合法，却不在该表中。它应列入迁移回归验证，不应误报为所有自由活动只有三个槽位。

### 1.3 新建入口继续复制这些默认语义

[action-editor-custom-group-form.ts](../../src/console/action-editor-custom-group-form.ts) 的 `getCustomActionGroupSlotOptions()` 忽略传入的当前套组组列表，重新从系统默认模型得到候选；探针实际返回“手机 / 踮脚 / 冰棍”三项。缺省组名为对应名称加“副本”。[action-editor-create-group-panel.ts](../../src/console/action-editor-create-group-panel.ts) 也有默认槽位和名称初始化。

创建页可以填写名称；此次检查没有发现蓝图 inspector 提供既有动作组的正式改名入口。持久层已经能承载名称，因此应补齐统一显示和编辑链路，不必另造一套动作组数据。

### 1.4 触发器已中性，执行目标仍依赖旧枚举

已经正确的部分：

- [pet-trigger-semantics.ts](../../src/state/pet-trigger-semantics.ts) 的自由活动触发是 `scheduler.free-activity`，显示为“随机自由活动池”；没有独立的“吃冰棍触发 / 看手机触发”正式 trigger token。
- [pet-action-routes.ts](../../src/suite/pet-action-routes.ts) 的 pool 存储 `actionGroupIds`；[pet-scheduler.ts](../../src/runtime/pet-scheduler.ts) 的 shuffle bag 已按动作组 ID 抽取并避免紧邻重复。
- 没有发现手机和冰棍各自专属的触发时间、概率或打断优先级；它们共用空闲资格、时长与回落机制。

尚未解耦的部分：

- [pet-state.ts](../../src/runtime/pet-state.ts) 把四个 `rest-*` 定义成 `PetMode`；[pet-visual-slots.ts](../../src/asset-store/pet-visual-slots.ts) 直接定义 `PetVisualSlot = PetMode`。
- scheduler、[orchestrator](../../src/runtime/pet-orchestrator.ts)、[runtime contract](../../src/runtime/pet-runtime-contract.ts) 都将自由活动 target 限定为这四个枚举。
- [pet-runtime.ts](../../src/runtime/pet-runtime.ts) 的 `createSchedulerRestTargetCandidates()` 再按 `isRestMode(group.slot)` 过滤；`resolveRuntimeActionGroup()` 缺少 group ID 时取第一个相同 slot 的组。
- [action-preview-session.ts](../../src/runtime/action-preview-session.ts) 也按四个旧 slot 识别自由活动，必须与主运行时一起调整。

因此当前可以有多个自定义组，共用同一个旧 slot，并非最多四个组；限制在于所有这些组仍需借用旧技术槽位。

### 1.5 AI 仍把具体表演当全局能力

[pet-action-capability-registry.ts](../../src/state/pet-action-capability-registry.ts) 明确暴露 `rest-phone=玩手机休息动作`、`rest-popsicle=吃冰棍休息动作`；sleepy 的 fallback 还包含 `rest-phone`。四个 rest token 的 `triggerToken` 均为 `null`，经 [pet-chat-action-runtime-adapter.ts](../../src/chat/pet-chat-action-runtime-adapter.ts) 直接发送 action token，最终落到按 slot 找组的路径。

这会造成“UI 显示理毛，AI 仍认为在请求玩手机”。需要同步梳理 TS capability、[Rust AI allowlist](../../src-tauri/src/commands/ai/types.rs)、[Pi worker allowlist](../../ops/pi/agent.mjs)、描述和 fallback，不能只给中文标题换词。

仓库已有 [AI 可触发动作目录草案](./ai-callable-action-catalog-dynamic-tool-call.md)，可复用它的受控 `actionRef → actionGroupId` 思路；该草案不是已实现能力，其旧目录与实施细节需要重新核对。

### 1.6 生图工具会直接要求手机、冰棍

主应用 [hatch_tasks/constants.rs](../../src-tauri/src/commands/hatch_tasks/constants.rs) 的 `HATCH_SINGLE_IMAGE_SLOTS` 固定包含：

- `rest-phone → 休息态-玩手机`，required；
- `rest-popsicle → 休息态-吃冰棍`，required。

[hatch_tasks/reference.rs](../../src-tauri/src/commands/hatch_tasks/reference.rs) 用同一表写入 slots、jobs、prompt 标题和初始化 prompt 文件。

同时只读核对了独立 `z-pet-tool` 仓库：

- `bgremove/hatch.py`（约 87–105 行）重复固定槽/标题表；约 258–261 行要求 prompt bundle 覆盖固定标题；约 903–921 行按标题取 prompt 正文。
- `prompts/z-pet-default/prompt组/休息态.md` 第 7 行要求角色玩手机、坐在小沙发；第 11 行要求正在吃冰棍，使用“人物动作”表述。这是实际默认素材生产要求，不只是文件名。
- `bgremove/zpet_v2.py` 的 `portable_action_group()`（约 324–338 行）写 `id=slot_id`、`display={}`、`slotRef=slot_id`。通用 assemble 当前没有完整的独立动作组及作者名称输入。

这些外部文件路径以工具仓库为根；本次只读核对，未修改工具仓库，也没有提交生图任务。

### 1.7 必须区分 Hatch preset 与开放包格式

- Hatch 当前是 **17 个 required active 槽 + 1 个 optional gallery 候选**。
- `interactionProfile.freeActivity` 只接受四个旧槽的子集，且只改变 routes，不改变 prompt、固定槽或 required 策略。禁用路由并不会停止生成对应图片。见 [interaction contract](../../contracts/hatch-interaction-profile.v1.json) 与 [pipeline 文档](../architecture/assets/zpet-hatch-authoring-pipeline.done.md)。
- 开放 `.zpet` v2 的组 ID、名称、描述与组数量已经比 Hatch 自由，不能说整个格式要求上述 18 槽。仍被固定的是 `visual.slotRef`；[manifest parser](../../src/suite/pet-suite-package-manifest.ts) 的 `sanitizeManifestActionGroupVisual()` 拒绝旧枚举以外的值。
- 外部 assemble 已支持只提供 idle 和所需支持槽位的子集，但其组名/ID 仍按 slot 生成。仅替换为猫的图片，不足以完成角色化动作语义。

### 1.8 制作 skill 已有正确原则，执行路径尚未兑现

[公共制作 skill](../../.agents/skills/zpet-character-production/SKILL.md) 已明确“不要把某个工具的固定槽位当作角色创作要求”；[互动设计](../../.agents/skills/zpet-character-production/references/interaction-design.md) 也要求分开语义、图片与路由。

问题不是缺一句规范，而是实际工具默认仍提供固定人形套餐。后续要更新可执行路径和工具契约，再同步公共 skill 的应用、个人与工具副本；不能各自手改生成副本。

## 2. 建议的目标模型

| 层次 | 应表达什么 | 猫的例子 |
| --- | --- | --- |
| 触发 | 何时进入 | 空闲后的 `scheduler.free-activity` |
| 选择 | 从哪些组中抽取 | 当前套组的自由活动池 |
| 行为类别 | 生命周期与调度规则 | `free-activity`，播放完回静息 |
| 动作组身份 | 稳定引用，与名称分离 | 独立且稳定的 group ID |
| 作者语义 | 这只角色演什么 | 名称“理毛”，描述具体表演 |
| 视觉表现 | 图像、素材池、动效、时长 | 猫理毛素材及作者选定模板 |

“随机动作组 N”只是缺省名；不是新的 `PetMode`，也不是强制存在的 N 个槽位。系统应允许没有自由活动组，继续安全静息。

## 3. 分阶段改造建议

### A. 先纠正显示与新创作入口

1. 统一使用套组 `display.name/description`，内置兼容 ID 也不例外；缺少名称时用中性缺省名，缺少描述时用中性类别说明。补齐 description 在投影中的传递。
2. 支持已有非静息组改名；名称变化不修改稳定 ID、routes 或素材引用。新增自由活动组不再要求用户先选“手机 / 冰棍基准”。
3. 将通用定义和槽位标签改成中性含义。默认小 Z 的具体演出名称放在它自己的 seed 配置，或按用户选择使用编号；真实素材文件与素材标题无须批量改名。
4. 为外部 assemble 增加作者组 ID、display、素材与池映射输入，利用已有 v2 字段输出；通过主应用 canonical 校验。名称修正本身不要求发布 `.zpet` v3。
5. 新制作默认先设计符合角色形态的自由动作，再生图构包。固定手机/冰棍 prompt 套餐降为明确适用某类角色的可选 preset。主应用 Hatch 与外部 Hatch 两个入口都要覆盖。

这是直接减少今后套用的最小闭环；若本阶段仍使用旧 slot，它只是内部兼容编码，不能再向作者或模型宣称该角色必有手机/冰棍能力。

### B. 完成执行和 AI 语义解耦

1. 自由活动资格基于已验证的行为类别和生命周期，执行目标基于 `actionGroupId`；保留已有 shuffle bag、时长、打断和回落机制。
2. 拆开 `PetMode`、视觉槽位和角色动作身份；素材从选定动作组读取。同步 runtime projection、主运行时、预览和模板默认适配。
3. AI 至少改为中性自由活动请求，由当前套组池解析；如果需要 AI 有意识地区分“理毛 / 伸懒腰”，采用受控的套组动作目录。移除对未知角色动作的固定 sleepy 语义推断。按任务基线移除旧 rest token 的运行时能力，不增加长期 alias；完整动态目录不阻塞本次最小闭环。
4. AI 请求到达时核对当前套组和动作是否仍有效，多个动作共用兼容 slot 时不能靠“第一个匹配 slot”猜测目标。动态目录不是完成 A 的前置条件。

### C. 整理外部契约与历史数据

1. 改变 `slotRef` 时明确新包版本和消费者/生产者顺序；旧解析器会拒绝新值，不能无提示改变契约并宣称兼容。遵守 [ADR 0009](../KB/decisions/0009-no-legacy-data-compatibility.md)，不承诺旧客户端读写新结构，不增加双写、镜像、兼容导出或长期 alias。
2. 只盘点在用安装数据及打包源，备份并验证可读回后一次性升级；action groups、routes、模板 baseSlot、时长和素材引用一起校验。保留稳定组 ID 与作者内容；转换先在隔离副本执行，升级后重启/重开读回，已退役数据不动。
3. 不根据 ID 字面值强制覆盖作者名称；已持久化的默认名与作者恰好使用的同名可能无法可靠区分，需按来源/模板版本识别，无法确认则保留并提供手动改名。
4. 同步 `convert-legacy-zpet.mjs`、canonical validator、TS / Node / Rust / Python 的 profile 合同与 parity fixtures，防止旧转换器再次注入固定表演语义。
5. 更新产品定义、动作 contract、制作工具说明和同源 skill。历史调查、旧包资产 ID 和真实小 Z 图片名称不做全仓机械替换。

`feedback-phone-call`、摸头/害羞等也有类似的“系统功能与角色表演混合”问题，可以后续沿用同一原则。尤其菜单反馈有菜单打开/关闭的生命周期，不能直接合并进随机活动。

## 4. 建议验收

以普通四足猫作为反例，从制作计划到应用播放走完整链路：

- 只有静息、理毛、伸懒腰等实际需要的组；数量可变，不为了凑槽生成手机/冰棍或人形动作。
- 新建、改名、蓝图、触发目标、模板场景和 AI 可见目录均不泄漏不相关角色语义。
- 作者给旧兼容 ID 提供名称/描述时正确显示；未命名旧包有中性 fallback；多个组共用旧 slot 仍按组 ID 正确选取。
- 随机池、避免立即重复、时长、打断、结束回落、手动播放、预览、删除/禁用/空池均正常；覆盖 `rest-looking` 的层间差异。
- 升级后的新格式导出再导入保留 ID、作者名称、routes、material IDs、素材引用、模板和播放方式；在用小 Z 的安装态与源包一起升级，原图像和动作配置保真。
- profile 校验与工具/应用一致，普通入口明确拒绝旧格式/旧 token，不维护运行时兼容层。

实施时执行相关定向测试、`npm test`、`npm run build`、`npm run docs:check` 和 `npm run skills:check`；UI 按仓库 UI 工作流验收，桌面 E2E 默认验证 WebView，DComp 不作为本问题的必需门禁。

## 5. 本次调查的验证范围与后续归属

本次进行了代码/文档/外部默认 prompt 静态核对，并以本地 Vite SSR 实测编辑器投影和创建候选；探针退出码为 0，没有生图、改包、修改用户配置或实施重构。主工作树有其他并行 UI 改动，引用以函数名为定位依据，行号仅为调查时快照。

本报告保留调查证据；实施已由 [ZP-2026-0167](../tasks/done/ZP-2026-0167-free-activity-semantic-decoupling.md) 承接，后续进度与验收只在任务中维护，再将实现事实回填产品/架构。尚未执行的建议不作为已完成架构。

文档验证：2026-11-03 执行 `npm run docs:check`，结果通过。本次未改应用代码，未运行全量测试或构建，也未提交或推送。

最小复现（仓库根目录，安装现有依赖后运行，不修改源码）：

```bash
node --input-type=module <<'NODE'
import { createServer } from 'vite';
const server = await createServer({
  configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, watch: null }, appType: 'custom',
});
try {
  const { createDesktopPetActionEditorModel } =
    await server.ssrLoadModule('/src/suite/pet-action-editor-model.ts');
  const { getCustomActionGroupSlotOptions } =
    await server.ssrLoadModule('/src/console/action-editor-custom-group-form.ts');
  const make = (id, name, visualSlot) => ({
    id, name, visualSlot, stateGroupId: 'free-activity',
    durationMs: 5000, selectedAppliedActionId: null,
  });
  const model = createDesktopPetActionEditorModel({
    appearanceSources: {}, actionGroupSettings: {}, actionGroups: [
      make('rest-phone', '猫咪理毛', 'rest-phone'),
      make('cat-stretch', '伸懒腰', 'rest-popsicle'),
      make('cat-look', '看窗外', 'rest-looking'),
    ],
  });
  console.log(JSON.stringify({
    groups: model.actionGroups.map(g => ({
      id: g.id, name: g.definition.name,
      description: g.definition.description, slot: g.slot,
    })),
    creationChoices: getCustomActionGroupSlotOptions(model.actionGroups, {}, 'free-activity')
      .map(g => ({ slot: g.slot, name: g.definition.name })),
  }, null, 2));
} finally { await server.close(); }
NODE
```
