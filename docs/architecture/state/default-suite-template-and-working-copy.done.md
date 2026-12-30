# Default Suite Template / Working Copy Boundary

> 状态：done
> 维护人：qzq
> 最后更新：2026-12-30（模板 v10 将六组自由活动收敛为 clip-only）
> 更新触发：默认桌宠可编辑体验、系统内置套组保护、恢复默认、suite provenance / policy 或 System Registry seed 规则变化
> Product-Decision: [ADR 0020](../../KB/decisions/0020-app-owned-default-xiaoz.md) 已将目标改为应用拥有的稳定内置小 Z；本文保留当前代码实现事实，实现跟踪见 [ZP-2026-0238](../../tasks/ready/ZP-2026-0238-app-owned-default-xiaoz.md)

## 职责

这份文档定义 `z-pet` 中**系统默认桌宠模板**与**用户可见默认工作副本**之间的长期边界。

它回答下面这些问题：

1. 为什么系统默认桌宠不应作为用户日常编辑对象直接暴露；
2. 用户首次安装后看到的默认桌宠应如何仍然具备完整编辑自由；
3. 用户把默认桌宠改坏后，系统如何从底层模板恢复；
4. system template、suite library、runtime projection、package export/import 之间如何保持统一消费模型。

它不定义具体 UI 按钮位置、视觉样式、在线模板市场、云同步策略或图片生成工具链。

## 背景

当前长期产品方向要求两件事同时成立：

- 用户下载产品后，应立即体验到高度自由的桌宠编辑能力；
- 官方默认桌宠本身又必须可恢复，不能因为用户随意编辑而永久损坏。

如果把系统默认套组直接放进用户套组列表并允许编辑，系统就失去可靠恢复来源；如果把它放进列表但限制编辑，又会让用户一开始接触到的正是最不自由的桌宠。这两个方向都不理想。

长期边界应改为：

```text
System Suite Template
  -> seed / reset
User-visible Working Suite
  -> normal PetSuite
  -> runtime / editor / package all consume the same shape
```

系统默认留在底层作为模板来源；用户看到和编辑的是基于该模板生成的本地工作副本。

## 核心概念

### System Suite Template

`System Suite Template` 表示随应用安装包一起分发的官方默认桌宠模板。

它属于 system-scoped data，不属于用户可编辑的 suite library。它可以由代码、内置 manifest 或后续构建生成的 registry 提供，至少包含：

- 模板 ID，例如 `default-pet`;
- 模板版本；
- 默认 suite metadata；
- 默认 appearance refs；
- 默认 action groups / action group settings；
- 默认 suite gallery membership；
- 默认非敏感 persona；
- 恢复默认时应写入 working suite 的默认值。

System Suite Template 是恢复来源和 seed 来源，不是运行时直接消费对象。

### User-visible Working Suite

`User-visible Working Suite` 表示用户套组列表里实际看到、切换、编辑、导出和复制的默认桌宠。

它是普通 `PetSuite`，属于 suite library，和用户新建套组、导入套组使用同一个持久化模型。它可以引用 system assets，例如：

```ts
{ type: "system", assetId: "default-pet/idle" }
```

这里的 system asset ref 只表示素材来源，不表示这只 suite 本身是不可编辑的系统对象。

### Template Provenance

可见 suite 应记录它是否来自某个系统模板 seed，但这个来源不应改变 runtime 消费路径。

长期推荐把用户可见 suite 的来源拆成两类信息：

```ts
type PetSuiteProvenance =
  | { type: "template-seeded"; templateId: string; templateVersion: number }
  | { type: "user" }
  | { type: "imported"; packageId?: string };
```

其中：

- `template-seeded` 表示这只 suite 最初由系统模板生成；
- `user` 表示用户新建、复制或长期编辑出的本地套组；
- `imported` 表示从 portable package 导入后属于当前用户的套组。

`template-seeded` 仍然是用户可编辑 suite。它不是 system template 本体，也不应被应用升级静默覆盖。

### Suite Policy

suite 管理能力应由 policy 计算，不应继续用固定 suite id 判断。

长期推荐形成类似下面的投影：

```ts
type PetSuitePolicy = {
  canEdit: boolean;
  canRename: boolean;
  canDelete: boolean;
  canDuplicate: boolean;
  canExport: boolean;
  canResetFromTemplate: boolean;
  resetTemplateId?: string;
};
```

默认 working suite 的推荐能力是：

- `canEdit: true`
- `canRename: true`
- `canDelete`: 取决于是否至少保留一只可用 suite
- `canDuplicate: true`
- `canExport: true`
- `canResetFromTemplate: true`

底层 System Suite Template 不出现在用户 suite list 中，因此不需要通过禁用按钮保护。

## 数据归属

### System-scoped Data

下面内容属于系统模板层：

- system template registry；
- built-in asset registry；
- system template 的默认 action groups、appearance refs、gallery membership、短片绑定和 persona；
- 模板版本与迁移 seed 规则。

这层数据可以随应用升级变化，但不能直接覆盖用户已经编辑过的 working suite。

### Suite-scoped Data

下面内容属于用户可见 suite：

- suite id、name 和 provenance；
- 用户对默认 working suite 的动作组编辑结果；
- 用户替换或新增的素材引用；
- 动作候选的短片绑定、套组短片声明与分页引用；
- 用户删除的非静息动作组；
- suite gallery space；
- 触发绑定、节奏偏好和后续非敏感 persona 配置；
- 用户主动执行恢复默认后的新 suite fact。

这些内容随 suite 切换、复制、导入、导出和删除。

### App-scoped Data

下面内容不属于系统模板，也不属于可分享 suite：

- 当前 active suite id；
- 窗口位置、缩放、控制台最近打开 section；
- 恢复默认确认弹窗状态；
- import/export/reset 过程中的临时 UI 状态。

## 生命周期

### 首次启动 Seed

当本机没有可用 suite library 时，Preferences / App State 应从 System Suite Template 生成一只 working suite。

推荐生成结果：

- suite id 使用本机唯一 ID，而不是把 template id 当作用户 suite id；
- provenance 为 `template-seeded`;
- appearance refs 指向 system asset ids；
- suite gallery membership 可以包含系统素材条目；
- action groups 使用模板默认值；
- active suite 指向这只 working suite。

用户首次看到的就是这只 working suite，因此从产品上它应表现为可编辑桌宠，而不是只读系统对象。

### 用户编辑

用户对默认 working suite 的编辑应与其他 suite 完全一致：

- 动作编辑写入当前 active suite；
- 素材替换写入 suite-scoped refs 或 action group asset refs；
- 非静息动作组可按 authoring policy 删除、禁用或重写；
- suite gallery space 随该 suite 独立保存；
- runtime 只消费 active suite projection。

运行时、动作编辑、图片管理器和导入导出不应因为 suite provenance 是 `template-seeded` 而走另一条消费路径。

### 恢复默认

恢复默认是用户显式发起的 suite reset 操作。

推荐语义是：

```text
current working suite
  + resetTemplateId
  -> rebuild suite-scoped data from System Suite Template
  -> keep or replace local suite identity according to product choice
```

默认推荐保留当前 suite id 和 active suite 状态，重建 suite-scoped editable data：

- 重置 name，可由产品决定是否保留用户命名；
- 重置 rest config、appearance refs、action groups、短片及绑定、removed action group ids、gallery items 和 persona；
- 清除用户新增动作组和用户绑定的模板外素材；
- 保留 app-scoped window / layout / console state；
- 不删除其他 suite；
- 不影响 installed asset store 中仍被其他 suite 引用的 user assets。

如果恢复过程中发现模板缺失或模板资源无法解析，应失败得安全：保持当前 suite 不变，并给控制面返回可解释错误。

### 添加默认套组

添加默认套组是用户显式发起的 suite seed 操作，用于默认 working suite 已被删除，或用户想再获得一份干净默认桌宠的场景。

推荐语义是：

```text
System Suite Template
  -> create new local working suite
  -> append to suite library
  -> keep the current active suite unchanged
```

它与恢复默认的区别是：

- 恢复默认会重建当前 template-seeded working suite；
- 添加默认套组会创建一只新的 template-seeded working suite；
- 添加默认套组不覆盖当前或其他 suite；
- 添加默认套组不自动切换当前 active suite，用户可以在套组列表中手动切换；
- 新 suite 使用新的本机 suite id，provenance 仍为 `template-seeded`；
- 新 suite 后续仍可编辑、导出、删除和恢复默认。

### 应用升级

应用升级可以更新 System Suite Template 和 built-in assets，但不应静默覆盖用户 working suite。

长期规则：

- 已存在的 working suite 保持用户数据不变；
- 新模板版本只影响新用户首次 seed；
- 用户主动点击恢复默认时，使用当前应用内最新可用模板；
- 如果某个 system asset id 在升级后无法解析，asset resolver 应回退到默认可用素材或缺失占位，不应让 runtime 直接接触无效路径。

这保证用户创作不被升级破坏，同时又允许官方默认体验继续演进。

新建、添加默认套组或显式恢复默认时，[模板 v10](../../../src/suite/pet-system-suite-template.ts)提供六组 clip-only 自由活动。每组素材池只保留一份绑定短片的待机素材，不再生成备用静图、静图单句或静图描述。打瞌睡、伸懒腰与左右张望使用静息衔接，吃冰棍、玩手机和扑蝴蝶使用翻牌演出；吃冰棍和玩手机的首帧与静息图一致，运行时原面起播，片尾仍从最后一帧翻回待机。吃冰棍从待机开始，把手绕到身后抽出冰棍，咬一口后眯眼缩肩、抱臂打寒颤；玩手机从待机掏出手机，向右走到沙发前坐下，刷手机时晃腿。短片不可用时取消本次活动并回到静息，只有未绑定或已停用短片的素材才使用代表图、模板和普通计时。默认模板还为摸头写入单次和连续台词，为吃冰棍、玩手机和扑蝴蝶写入阶段描述及对应台词。模板专属文本只在 template-seeded 小 Z 工作副本中生成，构造其他角色套组时会被清除。

六段共引用 155 页，其中吃冰棍 90 帧、玩手机 240 帧、扑蝴蝶 240 帧。系统另保留 v6 版吃冰棍最后 5 页，以便旧副本继续读取和导出完整 120 帧。分页以系统资产 ID 引用，和用户导入片段一样进入套组短片声明、动作素材绑定与运行时投影。已有工作副本保留自己的活动池。添加一只默认桌宠即可体验全部六段并保留旧副本。

v5 增加可编辑的「悬停回应」动作组 `xiaoz-hover`，由 `pet-hover` 触发。该组复用 `feedback-shy` 槽位和本角色三张素材，身体点击仍走原有绑定。既有工作副本未设置新绑定时沿用原图歪身。

v4 的差异是默认 persona 的猫娘口癖密度提升：`speechStyle.tone` 明确「喵」是常用口癖、活泼时句尾带「～」，示例台词扩为 5 条（问候守候、嘴硬提醒、安慰、被摸头、打气），全部带「喵」且多数带「～」，示范活泼的猫娘语气；其余字段不变。与此前版本一致，版本只声明模板内容代次：已存在的 working suite 不被静默改写，用户可通过恢复默认拿到新内容，`getBackupSuites` / `findBundledDefaultSuites` 的「原样内置桌宠」判定因此只对当前版本且内容一致的套组成立。

v3 的差异是模板携带的默认 persona 按 [ZP-2026-0142](../../tasks/done/ZP-2026-0142-default-pet-persona-alignment.md) 重做：身份简介只写是谁与外貌，关系与称呼归 `soul.relationshipToUser`，`coreTraits` 改为可观察倾向，口癖不再独立成字段（该字段由 [ZP-2026-0143](../../tasks/done/ZP-2026-0143-remove-persona-catchphrases.md) 删除，标志性措辞只在示例台词里出现），示例台词改为 4 条默认桌宠自己的措辞。与 v2 一致，版本只声明模板内容代次：已存在的 working suite 不被静默改写（两台机器的默认套组由该任务的受控提交迁移并把 provenance 提升到 v3）。

v2 的差异是系统默认 `template-seeded` working suite 应默认启用本地聊天思考反馈入口：`ai.presence.thinking -> feedback-thinking`。为了修复 v1 默认套组曾经保存为禁用状态的情况，preferences sanitize 会仅对旧版本 `default-suite` / `default-pet` 的 template-seeded working suite 做一次兼容 backfill：当 `ai.presence.thinking` 为 `null` 且 `feedback-thinking` 动作组存在时，恢复为 `feedback-thinking` 并把 provenance 提升到 v4。该修复的版本边界固定为 v4，不跟随后续模板代次变化。用户自建套组、导入套组和 v4 及以上模板套组仍然保留用户显式禁用或重定向的触发绑定。

## 与其他边界的关系

### Preferences / App State

Preferences / App State 负责：

- 保存 suite library；
- 在缺少 suite 时从 System Suite Template seed working suite；
- 根据 provenance / policy 计算 suite 管理能力；
- 执行用户显式恢复默认；
- 执行用户显式添加默认套组；
- sanitize / migrate 旧的 `default-suite` 数据；
- 生成 runtime-facing projection。

不负责：

- 保存图片二进制内容；
- 让 runtime 读取 template registry；
- 在应用升级时静默覆盖用户 suite。

### System Registry / Asset Registry

System Registry 负责提供 template fact；Asset Registry 负责把 system asset id 解析为 runtime-facing src。

这两层应保持分工：

- template registry 描述“默认桌宠这只 suite 应该长什么样”；
- asset registry 描述“某个 system asset id 对应哪个内置文件”。

Working suite 可以引用 system asset id，但不拥有系统文件本身。

### Runtime / Image Manager

Runtime 和 Image Manager 不理解 System Suite Template。

它们只消费应用状态层整理后的 active suite projection：

```text
active PetSuite
  -> resolved appearance / action groups / trigger bindings
  -> runtime-facing config
```

这保证默认 working suite、用户新建 suite 和 imported suite 在运行时完全统一。

### Action Editor

Action Editor 编辑当前 active suite。

它可以展示“可恢复默认”入口，但不应把 template registry 当作编辑事实来源。编辑能力由 action authoring policy 和 suite policy 共同投影：

- suite policy 决定 suite 级操作，例如恢复、导出、删除；
- action authoring policy 决定动作组级操作，例如 idle 不可删除、非 idle 高自由编辑。

### Package Export / Import

导出默认 working suite 应与导出其他 suite 一致。

长期规则：

- 系统立绘引用保持稳定 system asset id，系统短片分页随 v4 包携带原始成品字节；
- user/imported asset ref 按 suite package 规则打包；
- provenance 可以作为非敏感 metadata 保存，但导入后应创建新的本地 suite；
- 导入后不应恢复成 system template，也不应获得覆盖当前系统模板的能力。

换句话说，`.zpet` 导出的永远是用户可见 suite 的事实，不是底层 System Suite Template。

## 迁移路径

建议按下面顺序落地：

1. 引入 System Suite Template Registry，先承接当前默认桌宠模板数据。
2. 为 `PetSuite` 增加 provenance / source template metadata，并引入 suite policy projection。
3. 把新用户首次启动从“创建 `default-suite` 系统套组”改为“从模板 seed working suite”。
4. 把删除、导出、重命名、恢复等 UI 能力从 `DEFAULT_PET_SUITE_ID` 判断迁到 suite policy。
5. 增加恢复默认服务入口：从 template registry 重建当前 working suite 的 suite-scoped data。
6. 迁移旧数据：已有 `default-suite` 应转为 template-seeded working suite，而不是继续作为 system template 本体。
7. 更新导入导出 manifest：保留必要 provenance metadata，但导入仍创建普通本地 suite。

## 当前代码落点

本方案已经在当前代码中落地，主要位置如下：

- `src/suite/pet-system-suite-template.ts`：System Suite Template Registry 与默认模板 seed/reset 来源；
- `src/suite/pet-system-suite-clips.ts`：模板 v10 的短片声明与系统分页引用；
- `src/suite/pet-suite-policy.ts`：suite provenance sanitize、template-seeded 判断与 suite policy projection；
- `src/suite/pet-suite-normalization.ts` 承接默认套组 seed 与单套组兼容规范化，`src/state/pet-preferences-suite-library.ts` 将规则应用到整库；
- `src/state/pet-preferences-service-state.ts`：suite CRUD helper、policy-driven delete guard、duplicate provenance 转换、template seed helper 与 template reset helper；
- `src/state/pet-preferences-service.ts`：suite 创建、从默认模板添加套组、复制、删除、重命名、active suite 更新与 `resetActiveSuiteFromTemplate` 服务入口；
- `src/state/pet-preferences-types.ts`：`PetSuiteProvenance`、`PetSuitePolicy` 与 suite/package 类型位置；
- `src/asset-store/pet-asset-registry.ts`：当前 built-in asset id 与 system asset resolver 位置；
- `src/console/panels.ts` 与 `src/console/suite-panel.ts`：suite card、删除入口、导入导出入口、添加默认套组入口、恢复默认入口与 suite policy 消费位置；
- `src/state/pet-appearance-preferences.ts`：基于 template-seeded provenance 保留默认表情 fallback 的投影位置；
- `src/suite/pet-suite-package-export.ts`、`src/suite/pet-suite-package-import.ts` 与 `src/suite/pet-suite-package-manifest.ts`：portable package export/import 边界与 provenance metadata 保留/导入降权策略。

## Invariants

长期维护时必须守住以下规则：

- System Suite Template 是 seed / reset 来源，不是用户日常编辑对象。
- 用户首次看到的默认桌宠必须是普通可编辑 working suite。
- Working suite 与 user/imported suite 使用同一个 `PetSuite` 模型和 runtime projection。
- system asset ref 只表示素材来源，不表示 suite 本体只读。
- 用户编辑 working suite 不应破坏底层 System Suite Template。
- 恢复默认必须是用户显式动作，不能由应用升级静默触发。
- 添加默认套组必须创建新的 working suite，不能覆盖现有 suite。
- 应用升级可以更新模板，但不能覆盖用户已有 suite。
- suite 管理能力由 policy 投影决定，不应由固定 suite id 散落判断。
- `.zpet` 导出的是用户可见 suite，不是 system template。
- Runtime、Image Manager 和 Action Editor 不应直接读取 System Suite Template。

## Related Docs

- `docs/product/桌宠套组产品说明.md`
- `docs/product/桌宠编辑模型.md`
- `docs/architecture/state/pet-suite-profile-boundary.done.md`
- `docs/architecture/state/pet-suite-gallery-space.done.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
- `docs/architecture/runtime/pet-action-authoring-freedom.done.md`
