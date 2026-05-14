# Scheduler Config and Action Duration

> 状态：done
> 维护人：qzq
> 最后更新：2026-05-14
> 更新触发：落地 suite-scoped `schedulerConfig`、动作组 `durationMs` 与旧 `restConfig` 兼容迁移边界

## 背景

当前 `PetSuite.restConfig` 仍同时承载三类含义：

- `idleRestDelayMs`：桌宠在静息一段时间后，多久自动进入自由活动
- `idleRestDelayJitterMs` / `restDurationJitterMs`：运行时为了避免机械重复而使用的随机偏移
- `restDurationMs`：自由活动动作返回静息态前的默认停留时长

这在早期“休息循环”模型里是合理的；但动作编辑成为主要 authoring 表面后，用户可见的动作停留时长已经属于动作组本身。控制台也不再暴露单独的“节奏控制” section。

因此，长期上应把“何时触发”和“动作演多久”拆开，而不是继续让 `restConfig` 同时表达 scheduler policy 与 action performance fallback。

## 当前事实

本方案已经落地。当前长期事实是：

- `PetSuite.schedulerConfig` 与 `PetPreferences.schedulerConfig` 是自动自由活动触发时机的 suite-scoped 配置
- 新保存的 preferences 与新导出的 `.zpet` package manifest 不再写入 suite-level `restConfig`
- `sanitizeRestConfig` 继续作为旧数据 / 旧包兼容 helper 存在
- `PetPreferences.restConfig` 仍作为运行中兼容投影保留，方便旧控制面桥接与旧测试入口读取，但不再是新 schema 的事实来源
- runtime command 已收敛为 `update-scheduler-config`
- scheduler 只消费 `freeActivityDelayMs` 与 `freeActivityDelayJitterMs`
- 自由活动和其他动作的停留时长来自动作组 `durationMs`
- `restDurationJitterMs` 不再进入 suite schema，作为 runtime 内部返回时机抖动常量保留

## 目标结构

当前 schema 已把旧 `restConfig` 拆成两个长期边界。

### Scheduler Config

Scheduler config 只回答“什么时候自动触发某类行为”。

当前形态：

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

当前实现采用第一种：作为 runtime 内部常量保留，不进入 suite schema。

## Migration 结果

迁移已经按下面方向落地，避免打断旧数据与旧包：

1. 新增 `schedulerConfig`，读取旧 `restConfig.idleRestDelayMs` 和 `restConfig.idleRestDelayJitterMs` 生成默认值。
2. 确认所有 built-in 与 created action groups 都有显式 `durationMs`。
3. 读取旧 `restConfig.restDurationMs` 时，只把它当作旧数据 fallback；缺失动作组 duration 时才迁移进去。
4. 保存新格式时停止写入 `restConfig`，但 package import 继续接受旧格式。
5. runtime command 从 `update-rest-config` 收敛为更明确的 scheduler config 更新；动作组时长只通过 action group projection 更新。
6. 旧 `restConfig` 相关断言收敛为 migration / compatibility 覆盖。

## 非目标

这份规划不要求重新开放“节奏控制” UI。

如果未来需要让用户调整桌宠活跃程度，应优先设计成更高层、更低复杂度的产品能力，例如“安静 / 均衡 / 活跃”这类 suite-scoped 行为倾向，再投影成 scheduler config。不要直接把 delay、duration、jitter 三个底层字段重新暴露给用户。

## 维护检查点

维护本文档时，至少需要同步检查：

- `src/runtime/pet-runtime-contract.ts` 的 rest config contract
- `src/runtime/pet-scheduler.ts` 的 delay / return scheduling 输入
- `src/pet-app/runtime-projection.ts` 的 action group duration override
- `src/state/pet-preferences-types.ts` 的 `PetSuite` 与 portable suite schema
- `src/state/pet-preferences-sanitizers.ts` 与 migration / storage candidate
- `src/suite/pet-suite-package-manifest.ts` 的 package 兼容
- `docs/architecture/state/preferences-state.done.md`
- `docs/architecture/runtime/pet-scheduler-design.done.md`
- `docs/architecture/runtime/pet-action-group-contract.done.md`
