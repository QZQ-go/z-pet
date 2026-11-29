# Pet Action Chain Development Guide

> 状态：done
>
> 维护人：qzq
>
> 决策日期：2026-09-22
>
> 落地完成：2026-09-23（ZP-2026-0068）
>
> 适用范围：`PetSuite` 动作组、触发路由、runtime projection、`.zpet` 分享包与开发者转换脚本

这份文档是动作链路体系的开发入口。它描述已落地的边界与验收口径；实现、测试与真实 WebView 触发验收已完成（ZP-2026-0068）。

## 先记住的决策

应用采用干净切换：新的分享包使用 `.zpet` `format: 'zpet'`、`version: 2`，应用导入器只接受 v2 canonical manifest。旧的 `z-pet-suite` 包和现有 `.zpet` v1 包不在应用内兼容导入；开发者通过 `ops/convert-legacy-zpet.mjs` 转换后再导入 v2。

转换脚本是开发者运维工具，不是 runtime fallback，不进入 Tauri 用户端 bundle，也不应被 `src/` 的导入 API 调用。它可以读取历史格式、输出转换告警和报告；应用只需要维护一个新的导入契约。

分享包携带的是可重建的行为声明，不携带运行时执行态。以下内容永远不属于 portable contract：当前 `PetMode`、正在执行的 group、计时器、shuffle bag、当前 frame、窗口坐标、编辑器画布的 zoom / pan，以及解析后的本机绝对路径或 `src`。

## 分层边界

动作链路必须沿着下面的单向边界流动，不能让 scheduler 重新解释 manifest，也不能让 editor 同时维护另一套 trigger map：

```text
PetSuite canonical facts
  ├─ action groups (what to play)
  └─ action routes (when/how to choose/where to return)
          │ sanitize + validate
          ▼
.zpet v2 portable manifest
          │ import + package asset resolution
          ▼
Runtime action projection (executable targets and diagnostics)
          ├─ PetScheduler: timing and pool selection
          ├─ PetOrchestrator: transition and completion plan
          └─ PetRuntime / image manager: rendering and hit feedback
```

每一层的职责如下：

| 层 | 拥有的事实 | 不应拥有的事实 |
| --- | --- | --- |
| `PetSuite` canonical model | 稳定 ID、动作组、route、素材 ref、选择和回落策略 | 当前计时器、当前帧、窗口位置 |
| `.zpet` v2 | 可移植的 canonical subset 和 package asset refs | 本机 user asset id、解析后的路径、运行态 |
| runtime projection | 资源解析结果、可执行 target、不可用原因、低敏诊断 | 另一个可写的动作链路模型 |
| scheduler | 触发时机、等待、pool 选择、避免连续重复 | manifest 解析、素材路径、回落语义的重新推导 |
| orchestrator | 进入、播放、完成和回落 transition plan | 决定 route 是否存在、决定素材 ref |
| editor | 修改 canonical group / route | 直接修改 runtime state 或只写 legacy `triggerBindings` |
| converter script | 读取历史包、推断新 route、报告不确定性 | 参与用户运行时导入、改变应用导入协议 |

## Canonical 数据模型

### 动作组：演什么

继续使用 `src/suite/pet-action-group-v2.ts` 中的 `PetSuiteActionGroupsV2` 作为动作组本体。它应成为可序列化的 portable subset，而不是通过 `actionGroups`、`createdActionGroups`、`actionGroupMaterialPools` 等派生字段重建。

portable group 至少要保留：

- 稳定的 group id、source 和 lifecycle；
- display / state group 语义；
- motion、duration、return contract 所需的声明；
- visual slot；
- material 的稳定 id、package / system asset ref、enabled、label、weight、tags；
- 引用的资源缺失或禁用状态。

本机 `user` 素材在导出时必须被复制到 package asset，并在 group 中改写为 package ref；不能把用户机器上的 id 或 `src` 直接写入分享包。

### Action route：何时选什么、结束去哪

route 是独立实体，解决当前 V2 group 只有一个 `triggerRef` 的表达能力不足。第一版只支持受控路线：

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

route 约束：

1. route id、trigger token 和 group id 都是稳定关系，不能用数组位置作为身份。
2. 一个动作组可以被多个 route 引用，因此同一个触摸动作可同时被身体点击和 AI expression 入口触发。
3. 一个 pool route 的候选组由 route 明确列出；非 scheduler trigger 也可以有多个候选，但选择策略不能退回到 token → 一个 id 的 map。
4. `eligibilityRef` 必须有可验证的 capability 定义。若 runtime 尚未支持某个资格条件，导入应报告 unsupported，而不是把它当作无条件触发。
5. `completion.target` 是声明式事实。orchestrator 必须消费它；不能继续依据 state group 名称猜测“反馈回 previous、其他回 idle”。
6. 第一版不支持任意脚本、任意节点图、隐式 cross-route jump 或依赖聊天正文的条件。

`triggerBindings` 可以在实现迁移阶段作为旧本机数据的输入或临时投影，但不能继续作为 editor 的 canonical write path；当 `actionRoutes` 存在时，routes 是唯一事实来源。

### 运行态单独建模

runtime 可以拥有类似下面的瞬时结构，但它不进入 suite 或 package：

```ts
interface PetRuntimeActionState {
  phase: 'idle' | 'entering' | 'active' | 'returning';
  activeRouteId: string | null;
  activeActionGroupId: string | null;
  startedAt: number | null;
  previousMode: PetMode;
  poolCursor: unknown;
}
```

`poolCursor`、`startedAt` 和 `previousMode` 在重启或导入后重新初始化。分享包只保存产生它们所需的声明式输入。

## `.zpet` v2 约定

v2 manifest 的 suite 节点应明确携带 canonical groups 和 routes：

```ts
type PetSuitePackageManifestV2 = {
  format: 'zpet';
  version: 2;
  suite: {
    actionGroups: PetSuiteActionGroupsV2Portable;
    actionRoutes: PetActionRoutesV1;
    // Other portable suite facts remain here.
  };
  assets: PetSuitePackageAsset[];
};
```

版本边界：

- `format: 'zpet', version: 2` 是应用导入器唯一接受的分享包格式。
- route schema 在 package v2 内独立标记 `version: 1`，以后升级 route 能力时不必把内部 action group 版本和 package 版本混为一谈。
- v1 manifest、旧 `z-pet-suite` manifest、缺少 `actionRoutes` 的 v2 manifest 都应在校验阶段失败，并给出“请使用开发者转换脚本”的明确信息。
- 不输出 v1 降级包。若未来确实需要对外提供旧格式，应另建显式 export tool，不改变 canonical app import。
- package asset ref 只允许 `package` / `system` 范围；`user` 资产必须先打包，绝对路径和解析后的 `src` 一律禁止。

导入流程要先完整校验 manifest 和 route 引用，再安装 / 提交资源，避免一个坏 route 留下半安装资产。校验至少覆盖未知 token、悬空 group、重复 route id、空 pool、非法 completion、缺失 material ref 和不支持的 eligibility。

## Runtime projection 编译规则

新增或收敛一个纯编译边界，把 canonical suite facts 编译成 runtime-facing projection。推荐顺序：

1. 校验每个 route 的 group 引用，过滤 inactive / tombstoned group。
2. 解析 package / system asset ref，计算每个 group 的可用素材和不可用原因。
3. 将 single route 编译为一个 executable trigger target，将 pool route 编译为 scheduler candidate set。
4. 保留 route 的 completion policy，生成 orchestrator 可执行的 return plan。
5. 对没有可用目标的 route 输出 `unavailable` 诊断；不要静默借用默认小 Z 或把 route 改写成 null。
6. 输出低敏诊断摘要，例如 trigger 的 route 数、可用目标数、不可用原因和 fallback；不输出本机路径、prompt、凭据或聊天正文。

runtime 只消费 projection，不读取 `.zpet` 文件，也不直接解释 preferences JSON。projection 必须是纯函数或可测试的明确转换，便于做跨机器 roundtrip。

## 开发者转换脚本

脚本入口是 `ops/convert-legacy-zpet.mjs`。它把旧 `z-pet-suite` v1 包和 `.zpet` v1 包转换为 v2 canonical package：

```text
node ops/convert-legacy-zpet.mjs <input> --output <v2-output> --report <report.json>
```

已落地行为：

- 输入支持旧 `z-pet-suite` 和 `.zpet` v1；输入已经是 v2 时明确拒绝（幂等边界），相同输入重复转换产出字节级一致的 v2 包与报告。
- 从 legacy action groups、`triggerBindings`、scheduler pool、state group 和 material pools 派生 groups 与 routes；legacy `feedback` state group 映射为 canonical `user-feedback`；内置组没有包素材时显式引用 `default-pet/<slot>` system 素材，而不是输出空素材池。
- 多入口 group、悬空绑定、空素材组、未引用素材、未知 token 全部写入 warnings，同时进入 `--report` 的机器可读转换报告（含 `inputFormat`、`summary`、`warnings` 与派生说明）。
- 输出可被应用 v2 importer 直接接受；不声称恢复了历史包中不存在的 canonical graph。
- 脚本不加载浏览器运行时、不访问 Tauri 命令、不修改用户 preferences；失败时不留下半成品输出。
- `ops/zpet-to-directory.mjs` 同步接受 v2 包，并把 v1 / `z-pet-suite` 输入先升级为 v2 再输出 authoring 目录。

脚本测试属于运维工具测试，不替代 runtime route 测试。应用代码不得为了调用脚本而引入 Node-only 依赖。

## 实现顺序与代码落点

实现按以下顺序落地，每一阶段先补 fixture / 单元测试，再接 UI；全部阶段已完成（ZP-2026-0068）：

1. **Contract fixtures**：在 `src/suite/` 固定 portable group、route、manifest fixture 和错误诊断。
2. **Canonical storage**：在 `src/state/` 为 suite 增加 routes storage、sanitizer、默认值和持久化；editor 只写 canonical route。
3. **Projection compiler**：在 `src/pet-app/runtime-projection.ts` 或独立 `src/suite/` 模块编译 route → executable target，清楚区分 unavailable 与 fallback。
4. **Scheduler / orchestrator**：让 `src/runtime/pet-scheduler.ts` 读取 pool projection，让 `src/runtime/pet-orchestrator.ts` 执行 completion return；删除重复推导。
5. **Package v2**：更新 `src/suite/pet-suite-package-manifest.ts`、export、import 和 archive/install 流程；parser 只接受 v2。
6. **Converter**：扩展 `ops/convert-legacy-zpet.mjs`，提供旧包到 v2 的报告化转换。
7. **Cleanup**：canonical roundtrip 和 WebView 触发验收通过后，移除应用内 v1 parser、v1 projection 和只服务旧格式的写入逻辑。应用内已无 v1 manifest 解析路径；`createPortableSuite` 的 legacy 派生字段只作为本机编辑器视图，不再进入分享包。

关键现有落点：

- 动作组：`src/suite/pet-action-group-v2.ts`
- routes contract：`src/suite/pet-action-routes.ts`
- manifest fixture：`src/suite/pet-suite-package-manifest-fixture.ts`
- portable DTO 与编解码见 `src/suite/pet-suite-package-dto.ts`、`src/suite/pet-suite-portable.ts`，preferences 接线见 `src/state/pet-preferences-package-io.ts`
- manifest / archive：`src/suite/pet-suite-package-manifest.ts`、`src/suite/pet-suite-package-export.ts`、`src/suite/pet-suite-package-import.ts`
- runtime projection：`src/pet-app/runtime-projection.ts`
- timing / transition：`src/runtime/pet-scheduler.ts`、`src/runtime/pet-orchestrator.ts`
- legacy converter：`ops/convert-legacy-zpet.mjs`

## 验收矩阵

以下矩阵已全部验证（2026-09-23）：单元 / roundtrip 层由 `npm test` 覆盖（manifest、import、export、roundtrip、scheduler、orchestrator、converter 共 2700+ 用例），真实 WebView 层由 dev server + 浏览器实机驱动覆盖（详见 ZP-2026-0068 收尾记录）。

| 场景 | 需要证明的事实 | 验证位置 |
| --- | --- | --- |
| 头部 / 身体触摸 | 每个入口都有 route，且同一 group 的多入口关系不丢失 | 实机：身体点击 → `pet--feedback-shy`、头部点击 → `pet--feedback-head-pat`；单测：roundtrip 双入口断言 |
| 右键反馈、AI expression | 非 scheduler trigger 不再被 token → 单 id 压扁 | 单测：runtime projection route 编译、chat-action-bridge；实机：身体点击消费 route 编译产物 |
| free-activity | pool route 只选择声明的 group，shuffle-bag 避免立即重复 | 实机：观察到 `rest-phone` → 回落 → `rest-popsicle` 两个不同 pool 成员；单测：scheduler shuffle-bag |
| AI thinking / working | route 的 duration、eligibility 和 completion 被 runtime 消费 | 单测：runtime trigger binding target completion / duration 编译 |
| previous / idle 回落 | orchestrator 执行 route 声明的 completion target | 实机：反馈动作结束后回到 `pet--idle`；单测：orchestrator completion |
| disabled / 空素材组 | route 明确 unavailable / skipped，诊断有原因 | 单测：projection `missing-action-group` / `inactive-action-group` / `empty-pool` 诊断 |
| pool-only asset | 包内 asset 安装后可解析，不依赖导出机 user id | 单测：import pool-only + reload 往返 |
| archive → install → import → save → reload | 跨机器稳定 ID 和 route 关系保持不变 | 单测：export/import roundtrip 测试（groups、materials、routes 逐项断言） |
| 旧 v1 包 | 应用拒绝并提示脚本；脚本输出可导入的 v2 | 单测：`legacy-package-version` 拒绝 + converter 输出经 `parsePetSuitePackageArchive` 验证 |
| v2 重复转换 | 报告无需转换或拒绝，不产生第二套关系 | 单测：converter v2 输入拒绝 + 字节级幂等 |

提交前按仓库要求运行 `npm test`、`npm run build` 和 `npm run docs:check`；UI / WebView 改动还要执行 z-pet UI workflow 的浏览器验证。仅文档阶段至少运行 `npm run docs:index` 和 `npm run docs:check`。

## 相关文档

- [Portable Action Chain Contract 任务](../../tasks/done/ZP-2026-0068-action-chain-portable-contract.md)
- [动作组 contract](./pet-action-group-contract.done.md)
- [动作编排器](./pet-orchestrator-design.done.md)
- [动作调度器](./pet-scheduler-design.done.md)
- [套组包与素材仓](../assets/pet-suite-package-and-asset-store.done.md)
- [开放 zpet v1 迁移路线](../../tasks/done/ZP-2026-0005-open-zpet-format-v1-migration-roadmap.md)
