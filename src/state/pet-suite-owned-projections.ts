import type { PetPreferences, PetSuite } from './pet-preferences-types';

/**
 * 套组自有、且同时在顶层 `PetPreferences` 持有可选投影的字段清单。
 *
 * 不变量（ZP-2026-0071 头像泄漏 / ZP-2026-0079 人设污染的共同根因）：
 * 任何改变 `activeSuiteId` 的提交（切换 / 新建 / 复制 / 删除回落 / 整库恢复），
 * 输入与存储基线两侧的这些字段都必须完全按目标套组重派生——目标套组没有
 * 该字段就把它从顶层移除。否则旧 active 套组的投影会在下一次
 * `synchronizeSuiteLibraryInput`（顶层优先合并）时写进新激活的套组。
 *
 * 修改这份清单必须同时过 `src/state/pet-suite-owned-projections.test.ts`
 * 的矩阵回归；新增“顶层 + 套组”双重驻留的可选字段会被下面的编译期断言
 * 拦住，直到在此登记或显式归入 always-materialized 清单。
 */
export const SUITE_OWNED_OPTIONAL_PROJECTION_KEYS = [
  'avatar',
  'aiPersona',
  'actionGroupsV2',
  'actionTemplatePlaybackVersion',
  'actionTemplates',
  'actionRoutes',
] as const satisfies readonly (keyof PetPreferences & keyof PetSuite)[];

export type SuiteOwnedOptionalProjectionKey = (typeof SUITE_OWNED_OPTIONAL_PROJECTION_KEYS)[number];

/**
 * 双重驻留、但由 sanitize 保证每个套组都有具体值的投影字段：
 * `...targetSuite` 展开恒覆盖顶层旧值，不存在“缺失时残留”的泄漏面，
 * 因此不进入 strip/derive 护栏。把它们从编译期断言里显式排除，
 * 断言才能对“未分类的新字段”保持编译失败。
 */
export const ALWAYS_MATERIALIZED_PROJECTION_KEYS = [
  'schedulerConfig',
  'actionGroups',
  'actionGroupMaterialPools',
  'removedActionEditorActionGroupIds',
] as const satisfies readonly (keyof PetPreferences & keyof PetSuite)[];

type AlwaysMaterializedProjectionKey = (typeof ALWAYS_MATERIALIZED_PROJECTION_KEYS)[number];

/** 剥离对象上的全部套组自有可选投影（类型同步移除，防止误读残留）。 */
export function stripSuiteOwnedOptionalProjections<T extends object>(
  value: T,
): Omit<T, SuiteOwnedOptionalProjectionKey> {
  const stripped = { ...value } as Omit<T, SuiteOwnedOptionalProjectionKey>;
  const record = stripped as unknown as Record<string, unknown>;
  for (const key of SUITE_OWNED_OPTIONAL_PROJECTION_KEYS) {
    delete record[key];
  }
  return stripped;
}

/** 按目标套组重派生套组自有可选投影；套组没有的字段不产生键。 */
export function deriveSuiteOwnedOptionalProjections(
  suite: PetSuite,
): Partial<Pick<PetSuite, SuiteOwnedOptionalProjectionKey>> {
  const derived: Partial<Pick<PetSuite, SuiteOwnedOptionalProjectionKey>> = {};
  const record = derived as Partial<Record<SuiteOwnedOptionalProjectionKey, unknown>>;
  for (const key of SUITE_OWNED_OPTIONAL_PROJECTION_KEYS) {
    const value = suite[key];
    if (value !== undefined) {
      record[key] = value;
    }
  }
  return derived;
}

type OptionalKeyOf<T> = { [K in keyof T]-?: undefined extends T[K] ? K : never }[keyof T];

/** 顶层与套组双重驻留的可选字段全集（投影同步会触及的所有键）。 */
type DualResidenceOptionalKey = Extract<OptionalKeyOf<PetPreferences>, keyof PetSuite>;

type UnregisteredDualResidenceKey = Exclude<
  DualResidenceOptionalKey,
  SuiteOwnedOptionalProjectionKey | AlwaysMaterializedProjectionKey
>;

/**
 * 编译期护栏：新增“顶层 + 套组”双重驻留的可选字段而未登记进上述任一
 * 清单时，此常量类型退化为带字段名的错误信息，`tsc` 直接构建失败——
 * 把跨套组投影泄漏拦在提交前，而不是等运行时污染套组数据。
 */
export const SUITE_OWNED_OPTIONAL_PROJECTION_COVERAGE: [UnregisteredDualResidenceKey] extends [never]
  ? true
  : `unregistered dual-residence optional projection key: ${Extract<UnregisteredDualResidenceKey, string>}` = true;
