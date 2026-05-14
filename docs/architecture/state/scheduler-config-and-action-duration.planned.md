# Scheduler Config and Action Duration

> 状态：planned
> 维护人：qzq
> 最后更新：2026-05-14
> 更新触发：控制台移除节奏控制 section 后，沉淀未来彻底清理 `restConfig` schema 的目标形态

## 背景

当前 `PetSuite.restConfig` 仍同时承载三类含义：

- `idleRestDelayMs`：桌宠在静息一段时间后，多久自动进入自由活动
- `idleRestDelayJitterMs` / `restDurationJitterMs`：运行时为了避免机械重复而使用的随机偏移
- `restDurationMs`：自由活动动作返回静息态前的默认停留时长

这在早期“休息循环”模型里是合理的；但动作编辑成为主要 authoring 表面后，用户可见的动作停留时长已经属于动作组本身。控制台也不再暴露单独的“节奏控制” section。

因此，长期上应把“何时触发”和“动作演多久”拆开，而不是继续让 `restConfig` 同时表达 scheduler policy 与 action performance fallback。

## 当前事实

本规划尚未落地。当前代码仍应保持以下兼容：

- `PetPreferences.restConfig` 与 `PetSuite.restConfig` 继续存在
- `.zpet` package manifest 继续读写 `restConfig`
- `sanitizeRestConfig` 继续兼容旧字段与旧包
- runtime 继续接受 `update-rest-config`
- scheduler 继续消费 `idleRestDelayMs`、`idleRestDelayJitterMs`、`restDurationMs` 和 `restDurationJitterMs`
- 动作编辑中的动作组 `durationMs` 继续通过 runtime projection 覆盖对应动作组的真实停留时长

也就是说，当前阶段只是移除了用户可见的控制台节奏入口，并没有做 schema migration。

## 目标结构

未来彻底清理 schema 时，应把当前 `restConfig` 拆成两个长期边界。

### Scheduler Config

Scheduler config 只回答“什么时候自动触发某类行为”。

建议目标形态：

```ts
interface PetSchedulerConfig {
	freeActivityDelayMs: number;
	freeActivityDelayJitterMs: number;
}
```

它可以属于当前 active suite，因为不同桌宠可以有不同活跃程度。但它不是动作编辑里当前稳定开放的动作组表现字段，也不应该重新变成控制台的一等 authoring section。

### Action Group Duration

动作持续时间应属于动作组：

```ts
interface PetActionEditorSuiteActionGroupInput {
	id: string;
	stateGroupId: string;
	visualSlot: PetVisualSlot;
	durationMs: number;
	selectedAppliedActionId: string | null;
}
```

所有用户可见的“停留时长”应从动作编辑进入，并随动作组一起保存、导入、导出和运行时投影。

### Runtime Jitter

`restDurationJitterMs` 这类针对返回时机的随机偏移不应作为用户编辑模型出现。

未来可以有两种选择：

- 作为 runtime 内部常量保留，不进入 suite schema
- 如果确实需要随套组表达“活泼程度”，则纳入明确命名的 scheduler policy，而不是继续叫 `restDurationJitterMs`

默认建议是第一种：先把 jitter 留在 runtime 内部。

## Migration 方向

未来迁移应按下面顺序做，避免打断旧数据与旧包：

1. 新增 `schedulerConfig`，读取旧 `restConfig.idleRestDelayMs` 和 `restConfig.idleRestDelayJitterMs` 生成默认值。
2. 确认所有 built-in 与 created action groups 都有显式 `durationMs`。
3. 读取旧 `restConfig.restDurationMs` 时，只把它当作旧数据 fallback；缺失动作组 duration 时才迁移进去。
4. 保存新格式时停止写入 `restConfig`，但 package import 继续接受旧格式。
5. runtime command 从 `update-rest-config` 收敛为更明确的 scheduler config 更新；动作组时长只通过 action group projection 更新。
6. 删除或归档旧 `restConfig` 相关测试，只保留 migration 兼容测试。

## 非目标

这份规划不要求重新开放“节奏控制” UI。

如果未来需要让用户调整桌宠活跃程度，应优先设计成更高层、更低复杂度的产品能力，例如“安静 / 均衡 / 活跃”这类 suite-scoped 行为倾向，再投影成 scheduler config。不要直接把 delay、duration、jitter 三个底层字段重新暴露给用户。

## 维护检查点

真正落地本规划时，至少需要同步检查：

- `src/runtime/pet-runtime-contract.ts` 的 rest config contract
- `src/runtime/pet-scheduler.ts` 的 delay / return scheduling 输入
- `src/pet-app/runtime-projection.ts` 的 action group duration override
- `src/state/pet-preferences-types.ts` 的 `PetSuite` 与 portable suite schema
- `src/state/pet-preferences-sanitizers.ts` 与 migration / storage candidate
- `src/suite/pet-suite-package-manifest.ts` 的 package 兼容
- `docs/architecture/state/preferences-state.done.md`
- `docs/architecture/runtime/pet-scheduler-design.done.md`
- `docs/architecture/runtime/pet-action-group-contract.done.md`
