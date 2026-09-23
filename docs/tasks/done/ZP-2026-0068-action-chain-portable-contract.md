ID: ZP-2026-0068
Kind: feature
Priority: P1
Title: Portable Action Chain Contract for Shared Pet Suites
Owner: qzq
Created: 2026-09-22
Updated: 2026-09-23
Scope: runtime / suite-packaging / action-authoring / developer-ops
Source: 用户反馈：分享套组导入后触摸反馈与随机动作链路失效
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: ZP-2026-0005；ZP-2026-0013；ZP-2026-0066
Related: docs/architecture/runtime/pet-action-group-contract.done.md；docs/architecture/runtime/pet-action-chain-development.done.md；docs/architecture/assets/pet-suite-package-and-asset-store.done.md

# Portable Action Chain Contract for Shared Pet Suites

## 决策

2026-09-22 决定采用一次性切换，不在应用导入器里长期保留旧分享包兼容路径：

- 新的 canonical 分享包使用 `.zpet` `format: 'zpet'`、`version: 2`。
- 应用导入链路只接受 v2，并在遇到旧包时明确提示使用开发者运维转换脚本；不把旧包静默投影成新动作链路。
- 旧包转换只由开发者使用的 `ops/` 脚本完成。脚本输出 v2 包、转换诊断和无法无损推断的告警；脚本不是运行时依赖，也不进入用户端导入链路。
- 不保存当前运行态。分享包描述可重建的动作组、触发路由、候选选择和完成回落策略，不描述当前 mode、计时器、shuffle bag、当前帧或编辑器画布状态。

本任务已经从 `proposed` 进入 `ready`，作为实现顺序和验收口径。完整开发边界见 `docs/architecture/runtime/` 下的动作链路开发指南。

## 调查结论

### 1. 当前确实存在动作组数据结构，但只在本机 canonical 层完整

`src/suite/pet-action-group-v2.ts` 的 `PetSuiteActionGroupsV2` 已经描述动作组的 identity、source、lifecycle、display、state group、trigger、motion、duration、return target、visual slot 和 material pool。它是当前本机 `PetSuite` 的 canonical action-group container，不是空白状态。

不过它仍然是“动作组本体”模型，不是独立的动作链路 / transition graph。`trigger` 目前是每个动作组一个 `triggerRef`，没有单独的 route、候选池策略或多步链路实体。新设计保留动作组本体，新增受控的声明式 `actionRoutes`。

### 2. v1 分享包没有携带完整 canonical contract

`createPortableSuite()` 会从 `actionGroupsV2` 派生 `actionGroups`、`createdActionGroups`、`actionGroupMaterialPools` 和 `triggerBindings`。`src/suite/pet-suite-package-export.ts` 随后只打包这些派生字段。`sanitizeManifestSuite()` 没有写入 `actionGroupsV2`，当前测试也明确要求 v1 manifest 不包含它；这不是偶发漏字段，而是 v1 的既定降级策略。

这层降级会丢失或改写以下事实：

| canonical V2 事实 | v1 现状 | 影响 |
| --- | --- | --- |
| `behavior.trigger.eligibilityRef` | 没有对应字段 | 触发资格只能重新按默认规则解释 |
| `behavior.returnTarget` | 导出后按 state group 重新推导 | 自定义回落语义无法分享 |
| 一个 trigger 对应多个动作组 | `triggerBindings` 是 token → 单个 id；只有 scheduler 特判成 pool | 非 scheduler 多目标关系会丢失 |
| 一个动作组对应多个 trigger | V2 `triggerRef` 只有一个值，反向投影用 `find()` 取第一个 token | 同一动作组的第二个入口会变成 `null` |
| material `id`、`weight`、`tags` | v1 pool 只保留 ref、enabled、label | 素材身份与未来选择策略不完整 |
| group 的完整 lifecycle | 只保留内置 removed id | 外部引用和修复信息无法保留 |

### 3. 运行时没有消费完整的动作组链路事实

- `src/pet-app/runtime-projection.ts` 把可用动作组按“有可解析素材”过滤，然后把 `triggerBindings` 投影为一个 runtime target；空素材动作组会从可用列表消失。
- `src/runtime/pet-scheduler.ts` 自己持有自由活动候选、随机选择、避免连续重复、等待时长和回落计时，不读取动作组的 trigger / eligibility / return contract。
- `src/runtime/pet-orchestrator.ts` 只按 intent 和当前 `PetMode` 生成 transition plan；反馈回到 `mainlineMode`，其他动作回到 `idle`，没有读取 V2 的 `returnTarget`。
- `projectPetTriggerBindingsFromActionGroupsV2()` 对普通 trigger 只取第一个 active group，scheduler 才有多组 pool 特判。因此 V2 中存在的多组同 trigger 关系在 runtime projection 层已经被压扁。

其中一条可以直接解释触摸入口失效的路径是：默认 `feedback-shy` 同时绑定 `pet-click.body` 与 `ai.expression.shy`，但 `projectActionGroupV2()` 只为一个 group 保存 `PET_TRIGGER_TOKENS.find()` 找到的首个 token；再次从 V2 生成 portable `triggerBindings` 时，其他 token 会被整理成 `null`。另一个路径是 V2 中的 `triggerRef: null` 覆盖旧 map 的默认绑定，runtime projection 随后把点击入口投影为无响应。

### 4. 分享包不应保存运行时瞬时状态

需要分享的是可重建的声明式行为配置，而不是本机执行态：

```text
Portable suite facts
  -> action groups + action routes + selection / completion policy
Runtime projection
  -> resolved assets + available targets + executable triggers
Runtime action state
  -> idle / entering / active / returning + current group + timer (ephemeral)
```

## 目标模型与版本边界

### A. 动作组本体

继续以 `PetSuiteActionGroupsV2` 作为 group entity，补齐其 portable serialization 缺失的字段：可移植 asset refs、完整 material metadata、lifecycle 和 motion / duration contract。内部 V2 是动作组本体版本，不等同于分享包版本。

### B. 独立的声明式 `actionRoutes`

动作组负责“演什么”，route 负责“从什么触发、如何选、演完去哪”。第一版只覆盖当前产品已批准的受控路线，不开放任意节点脚本或插件状态机：

```ts
interface PetActionRoutesV1 {
  version: 1;
  routes: PetActionRouteV1[];
}

interface PetActionRouteV1 {
  id: string;
  trigger: {
    token: PetTriggerToken;
    eligibilityRef?: string;
  };
  selection:
    | { type: 'single'; actionGroupId: string }
    | {
        type: 'pool';
        actionGroupIds: string[];
        policy: 'shuffle-bag';
        avoidImmediateRepeat: boolean;
      };
  completion: {
    type: 'return';
    target: 'idle' | 'previous';
  };
}
```

route 的关系是稳定 ID 关系：一个 trigger 可以有一个 single route 或一个 pool route，一个动作组也可以被多个 route 引用。若未来需要真正的多步动作链，再升级 route schema；不把未实现的任意图能力偷偷塞进 v1。

### C. `.zpet` v2

v2 manifest 应包含 canonical action groups 和 routes，而不是只导出旧的派生 map：

```ts
type PetSuitePackageManifestV2 = {
  format: 'zpet';
  version: 2;
  suite: {
    actionGroups: PetSuiteActionGroupsV2Portable;
    actionRoutes: PetActionRoutesV1;
    // appearance, gallery, AI persona and scheduler facts remain portable too.
  };
  assets: PetSuitePackageAsset[];
};
```

包内资源引用只能使用 `package` / `system` 范围；不得携带本机 `user` id、绝对路径、解析后的 `src`、suite id 或运行态。应用只接受 v2；v1、旧 `z-pet-suite` 包和缺少 routes 的 v2 包都必须失败得可解释，并提示执行转换脚本。

## 实现阶段

## Handoff（2026-09-23）

- Phase 0 已完成：`src/suite/pet-action-routes.ts` 固定 `PetActionRoutesV1` schema（token / single|pool selection / return completion）、sanitizer、默认 routes、legacy 派生与 bindings 反投影；`src/suite/pet-action-chain-fixtures.ts` 提供默认套组 / 多入口触摸反馈 / 多组 free-activity pool / 禁用入口 / pool-only 素材五类 canonical fixtures。
- Phase 1 已完成：suite/preferences 层落 `actionRoutes` canonical storage（`sanitizeSuite` 首次派生、`updatePetActionGroupState` canonical route 写入、保存/重载往返）；runtime projection 改为消费 routes（每 route 可用目标、不可用原因 `missing-action-group` / `inactive-action-group` / `empty-pool`、pool 降级诊断）；scheduler 升级为不放回 shuffle-bag 并支持 route pool 候选；orchestrator 编译 route completion（`previous` / `idle`）；`PetRuntimeTriggerBindingTarget` 增加 `completion` 与 `poolActionGroupIds`。
- Phase 2 已完成：`.zpet` v2 canonical manifest 落地（`PetSuitePackageManifestSuite` 携带 `actionGroups: PetSuiteActionGroupsV2Portable` + `actionRoutes`，material 含 id/weight/tags，包内引用仅 `package`/`system`）；导出链路序列化 canonical groups/routes 并保留稳定 ID；导入链路只接受 v2，`diagnosePetSuitePackageManifest` 对旧版本、缺 routes、悬空 group、未知 token 给出可解释失败（`legacy-package-version` / `missing-action-routes` / `invalid-action-routes`），控制台对旧包提示使用转换脚本；`importPetSuitePackage` 保留 canonical `actionGroupsV2`/`actionRoutes`，不再用 legacy 字段二次投影覆盖。
- Phase 3 已完成（脚本侧）：`ops/convert-legacy-zpet.mjs` 把 `z-pet-suite` v1 和 `.zpet` v1 包转换为 v2 canonical package；从 triggerBindings / material pools / state group 派生 groups + routes，legacy `feedback` state group 映射到 `user-feedback`，内置组无包素材时显式引用 `default-pet/<slot>` system 素材；悬空绑定、多入口 group、空素材组、未引用素材输出 warning；`--report` 输出机器可读转换报告；v2 输入拒绝（幂等边界）、重复转换字节级一致。`ops/zpet-to-directory.mjs` 同步接受 v2 并升级 v1/z-pet-suite 输入。
- 已知语义说明：当前 `PetMainlineMode` 只有 `idle`，route completion 的 `previous` 与 `idle` 在现有 mode 模型下结果一致；completion 合同先行落位，未来 mainline 扩展时无需再改导入链。
- Phase 4 已完成（2026-09-23）：canonical roundtrip 单测落地（export/import 往返保留 group / material / route 稳定 ID、双入口 group、pool 候选与 completion）；应用内旧 v1 manifest 解析路径已全部移除（`sanitizePetSuitePackageManifest` 只接受 v2，`createPetSuitePackageManifest` 等 v1 专用构造已删除）；真实 WebView 触发验收通过（见下方收尾记录）。

## 收尾记录（2026-09-23）

### 真实 WebView 触发验收

环境：`npm run dev`（vite dev server, http://localhost:1420，WebView 渲染模式）+ ego-browser 驱动真实 DOM 点击。可复现步骤：启动 dev server 后打开首页，等待 `.pet-stage` 挂载，对 `.pet-card` 区域分别在分隔线上下点击并观察 stage class 变化。

观察结论（stage class 为观察面）：

1. 身体点击（分隔线以下）→ `pet--feedback-shy`（applied action `smug-tilt`），持续后回落 `pet--idle`——`pet-click.body` route → projection → runtime → completion return 全链路生效。
2. 头部点击（分隔线以上）→ `pet--feedback-head-pat`，持续后回落 `pet--idle`——`pet-click.head` 入口独立可用。
3. free-activity 调度自动触发两次不同成员：`idle → rest-phone → idle`，随后 `idle → rest-popsicle → idle`——pool route 只调度声明的自由活动组，shuffle-bag 未立即重复。
4. 浏览器 sandbox 持久化（`z-pet:preferences:sandbox`）中默认套组携带 `actionGroupsV2`（17 组）；`actionRoutes` 未落盘时由 sanitize 幂等派生，符合 Phase 1 的 canonical-once-stored 语义。
5. 纯浏览器环境下 Tauri 事件 transport 不可用，AI expression / 右键反馈入口的 runtime 消费由单元测试覆盖（chat-action-bridge、runtime-adapter、projection 编译）。

### 单元 / roundtrip 验收

- roundtrip：`src/suite/pet-suite-package-import.test.ts` 端到端测试覆盖验收不变量 1/2/4/5（稳定 ID、多入口、pool 声明候选、共享 route→projection 链、无静默 unavailable）。
- 拒绝口径：旧 v1 包 / 缺 routes / 悬空 group 三类导入失败原因单测覆盖（不变量 7）；转换脚本输出经应用 parser 验证可导入。
- 门禁：`npm test`（2746 通过）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 全绿。

### 长期结论回填

- [pet-action-chain-development.done.md](../../architecture/runtime/pet-action-chain-development.done.md) 状态 planned → done，转换脚本章节更新为已落地行为，验收矩阵附验证位置。

### Phase 0：契约与 fixtures

- 固定 portable action group subset、route schema、包版本和错误码。
- 为默认套组、一个多入口触摸反馈组、一个多组 free-activity pool、disabled group 和 pool-only asset 建立 canonical fixtures。
- 先写 archive → install → import → save → reload 的 roundtrip fixture，不让 UI 反过来决定 schema。

### Phase 1：本机 canonical 收敛

- 在 suite 层新增 routes storage 与 sanitizer。
- 从现有 V2 + `triggerBindings` 一次性生成 routes；之后 editor 写入只走 canonical route 更新。
- runtime projection 改为消费 routes，提供每个 route 的可用目标、不可用原因和 fallback 诊断。
- 把 `returnTarget`、eligibility 和多目标 route 编译成 orchestrator / scheduler 可执行的 plan；删除“V2 有字段但 runtime 不读”的假完整性。

### Phase 2：v2 manifest 与应用导入

- 导出 v2 时序列化 canonical action groups、routes、portable material metadata 和 package asset refs。
- parser / importer 只接受 v2 canonical manifest；不再保留 v1 → v2 的应用内兼容 projection，也不输出 v1 降级包。
- 对未知 token、悬空 group、空 pool、非法回落目标和缺失 material ref 给出可解释的导入错误或 review warning；不能半导入后静默丢绑定。

### Phase 3：开发者运维转换脚本

- 扩展 `ops/convert-legacy-zpet.mjs`，把旧 `z-pet-suite` 包和现有 `.zpet` v1 包转换成 v2 canonical package。
- 脚本可依据 `triggerBindings`、legacy action groups、scheduler pool 和 state group 生成 routes；无法证明原始关系时必须输出 warning / diagnostics，不得伪装成无损恢复。
- 脚本输出 v2 包和机器可读转换报告；不被 `src/` runtime、Tauri bundle 或用户导入 API 引用。
- 转换脚本单独测试：旧包输入、v2 输出 schema、悬空引用、重复 token、多入口 group、空素材组和幂等转换。

### Phase 4：清理与验收

- canonical roundtrip 和真实 WebView 触发验收通过后，移除应用内旧 v1 parser / projection 和只为 v1 服务的字段写入。
- 保留转换脚本对历史包的读取能力，直到开发者明确停止维护旧包；它不改变应用导入契约。

## 验收不变量

1. 触发 token、route、action group 和 material ref 在导出 / 转换 / 导入后仍能按稳定 ID 对齐；本机 asset id 重写不改变关系。
2. 一个动作组引用多个 route 时，每个入口都能独立触发；一个 pool route 的每个目标都能被调度器看到。
3. 任意目标素材不可用时，相关 route 明确 unavailable / skipped，并保留可诊断原因；不能静默借用默认小 Z 素材。
4. free-activity 只随机选择 route 声明的动作组，遵守 shuffle-bag 与 avoid-immediate-repeat；素材池只在动作组内部轮换。
5. 触摸反馈、菜单反馈、AI feedback 与 scheduler 使用同一套 route → projection → runtime 链路。
6. package 不保存当前运行中的 mode、计时器、shuffle bag、绝对路径、URL、凭据或聊天私密数据。
7. 应用导入旧 v1 包必定给出迁移提示并拒绝导入；转换脚本生成的 v2 包可以被同一导入器接受。

## 非目标、风险与回滚

- 非目标：本任务不开放任意状态机、不把编辑器画布坐标打包、不重新生产角色素材。
- 风险：直接把内部 V2 原样公开会把未生效字段当成稳定格式，因此 v2 必须有 portable subset 和 runtime capability validator。
- 风险：保留两套可写事实会继续漂移；Phase 1 必须先固定 canonical write path。
- 回滚：若 v2 runtime 尚未准备好，仍可保留本机旧数据结构，但不得让新导入器偷偷兼容旧包；转换脚本应继续产出可审查的 v2 fixture，直到实现完成。

## 证据入口

- [动作链路开发指南（已落地）](../../architecture/runtime/pet-action-chain-development.done.md)
- [动作组 canonical contract](../../architecture/runtime/pet-action-group-contract.done.md)
- [开放 zpet v1 路线](../doing/ZP-2026-0005-open-zpet-format-v1-migration-roadmap.md)
- [素材身份与导入修复回执](../../material/reports/whale-suite-material-binding-fix-handoff-2026-09-21.md)
- `src/suite/pet-action-group-v2.ts`
- `src/suite/pet-action-routes.ts`
- `src/suite/pet-suite-package-manifest-fixture.ts`
- `src/state/pet-preferences-suite-package.ts`
- `src/suite/pet-suite-package-manifest.ts`
- `src/suite/pet-suite-package-export.ts`
- `src/suite/pet-suite-package-import.ts`
- `src/pet-app/runtime-projection.ts`
- `src/runtime/pet-scheduler.ts`
- `src/runtime/pet-orchestrator.ts`
- `ops/convert-legacy-zpet.mjs`
