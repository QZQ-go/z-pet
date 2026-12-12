# Scheduler Config and Action Duration

> 状态：done
> 维护人：qzq
> 最后更新：2026-12-11（ZP-2026-0210：全局活动间隔归属）
> 更新触发：核对 canonical V2 动作时长、scheduler-only 配置、旧本机数据迁移与包版本边界
> Verified: 2026-10-07
> Code-Anchor: `src/runtime/pet-runtime-contract.ts#PetSchedulerConfig`
> Code-Anchor: `src/suite/pet-suite-sanitizers.ts#sanitizeSchedulerConfig`
> Code-Anchor: `src/state/pet-preferences-storage.ts#createStoredPetPreferencesValue`
> Code-Anchor: `src/suite/pet-suite-portable.ts#createPortableSuite`
> Code-Anchor: `src/pet-app/runtime-projection.ts#createPetRuntimeProjectionFromPreferences`
> Code-Anchor: `src/runtime/pet-scheduler.ts#createPetScheduler`

## 历史背景（拆分前）

早期 `PetSuite.restConfig` 同时承载三类含义：

- `idleRestDelayMs`：桌宠在静息一段时间后，多久自动进入自由活动
- `idleRestDelayJitterMs` / `restDurationJitterMs`：运行时为了避免机械重复而使用的随机偏移
- `restDurationMs`：自由活动动作返回静息态前的默认停留时长

这在早期“休息循环”模型里是合理的；但动作编辑成为主要 authoring 表面后，用户可见的动作停留时长已经属于动作组本身。控制台也不再暴露单独的“节奏控制” section。

当前已完成“何时触发”和“动作演多久”的拆分；本段只解释旧字段为何存在，不是尚待落地的规划。

## 当前事实

本方案已经落地。当前长期事实是：

- `PetSuite.schedulerConfig` 保留套组级随机浮动和旧包兼容字段。当前用户 profile 的 `freeActivityIntervalSeconds` 是自动自由活动的基础间隔，`PetPreferences.schedulerConfig` 仍是 active suite 的兼容投影
- 新保存的 preferences 与新导出的 `.zpet` package manifest 不再写入 suite-level `restConfig`
- `sanitizeRestConfig` 继续作为旧本机数据及开发期转换的兼容 helper 存在；主应用 `.zpet` 导入只接受 canonical v2，旧包通过 `ops/convert-legacy-zpet.mjs` 转换
- `PetPreferences.restConfig` 仍作为运行中兼容投影保留，方便旧控制面桥接与旧测试入口读取，但不再是新 schema 的事实来源
- runtime command 已收敛为 `update-scheduler-config`
- scheduler 只消费 `freeActivityDelayMs` 与 `freeActivityDelayJitterMs`
- 自由活动和其他普通动作的停留时长来自 canonical V2 动作组 `behavior.duration.durationMs`，通过 action editor projection 编译为 runtime DTO 的 `editable.durationMs`；聊天 presence 使用 owner lease 与 watchdog，不套用普通动作组时长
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

套组保留 `freeActivityDelayJitterMs` 和包内兼容的 `freeActivityDelayMs`。控制台蓝图在「自由活动」状态组提供「调整活动间隔」入口。「通用」页的滑块将 5–60 秒的全局基础间隔保存到 `freeActivityIntervalSeconds`。桌面和聊天窗口里的桌宠共用该基础间隔，并各自使用套组的随机浮动。设置更新重新安排下一次静息等待。正在播放的动作按原定停留时长结束。

### Action Group Duration

动作持续时间属于 canonical 动作组。控制台的兼容编辑投影仍使用下面的输入形态：

```ts
interface PetActionEditorSuiteActionGroupInput {
	id: string;
	stateGroupId: string;
	visualSlot: PetVisualSlot;
	durationMs: number;
	selectedAppliedActionId: string | null;
}
```

所有用户可见的“停留时长”从动作编辑进入，经结构化 mutation 写回 V2 动作组，并随动作组一起保存、导入、导出和运行时投影。兼容 DTO 不是第二份长期事实源。

### Runtime Jitter

`restDurationJitterMs` 这类针对返回时机的随机偏移不应作为用户编辑模型出现。

当前实现采用第一种：作为 runtime 内部常量保留，不进入 suite schema。

## Migration 结果

迁移已经按下面方向落地，避免打断旧数据与旧包：

1. 新增 `schedulerConfig`，读取旧 `restConfig.idleRestDelayMs` 和 `restConfig.idleRestDelayJitterMs` 生成默认值。
2. 确认所有 built-in 与 created action groups 都有显式 `durationMs`。
3. 读取旧 `restConfig.restDurationMs` 时，只把它当作旧数据 fallback；缺失动作组 duration 时才迁移进去。
4. 保存新 preferences / 导出 portable suite 时停止写入 `restConfig`。历史阶段曾允许旧 package import；当前主应用的 v2 manifest parser 不接受旧包 schema，旧包仅由开发转换脚本处理。
5. runtime command 从 `update-rest-config` 收敛为更明确的 scheduler config 更新；动作组时长只通过 action group projection 更新。
6. 旧 `restConfig` 相关断言收敛为 migration / compatibility 覆盖。

## 非目标

控制台「通用」提供一个活动间隔滑块。用户在蓝图中按动作组编辑播放时长，随机浮动由调度器处理。

## 维护检查点

维护本文档时，至少需要同步检查：

- `src/runtime/pet-runtime-contract.ts` 的 scheduler contract、legacy rest config 与内部 jitter 常量
- `src/runtime/pet-scheduler.ts` 的 delay / return scheduling 输入
- `src/pet-app/runtime-projection.ts` 的 action group duration override
- `src/state/pet-preferences-types.ts` 的 `PetSuite` 与 portable suite schema
- `src/suite/pet-suite-sanitizers.ts` 的 suite 字段校验与 preferences migration / storage candidate
- `src/state/pet-preferences-storage.ts` 的保存格式与 `src/suite/pet-suite-portable.ts` 的 portable suite 导出
- `src/suite/pet-suite-package-manifest.ts` 的 package 兼容
- `docs/architecture/state/preferences-state.done.md`
- `docs/architecture/runtime/pet-scheduler-design.done.md`
- `docs/architecture/runtime/pet-action-group-contract.done.md`
