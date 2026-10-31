import { describe, expect, it } from 'vitest';
import { sanitizePetPreferences } from './pet-preferences-migration';
import {
  ALWAYS_MATERIALIZED_PROJECTION_KEYS,
  SUITE_OWNED_OPTIONAL_PROJECTION_KEYS,
  deriveSuiteOwnedOptionalProjections,
  stripSuiteOwnedOptionalProjections,
} from './pet-suite-owned-projections';
import type { PetSuite } from './pet-preferences-types';

describe('suite-owned optional projection helpers', () => {
  it('strips exactly the registered projection keys and keeps everything else', () => {
    const value = {
      petScale: 1,
      schedulerConfig: { freeActivityDelayMs: 1000 },
      avatar: { schemaVersion: 1 as const, assetRef: { type: 'system' as const, assetId: 'a' } },
      aiPersona: { schemaVersion: 1 as const, identity: { name: 'x' }, soul: { personality: "" }, speechStyle: { tone: '' } },
      actionGroupsV2: { version: 2 as const, groups: [] },
      actionRoutes: { version: 1 as const, routes: [] },
      galleryItems: [],
    };

    const stripped = stripSuiteOwnedOptionalProjections(value);

    for (const key of SUITE_OWNED_OPTIONAL_PROJECTION_KEYS) {
      expect(stripped).not.toHaveProperty(key);
    }
    expect(stripped).toHaveProperty('petScale', 1);
    expect(stripped).toHaveProperty('schedulerConfig');
    expect(stripped).toHaveProperty('galleryItems');
  });

  it('derives only the projections the target suite actually carries', () => {
    const suite = {
      aiPersona: { schemaVersion: 1, identity: { name: 'y' }, soul: { personality: "" }, speechStyle: { tone: '' } },
    } as unknown as PetSuite;

    expect(deriveSuiteOwnedOptionalProjections(suite)).toEqual({ aiPersona: suite.aiPersona });
    expect(deriveSuiteOwnedOptionalProjections({} as PetSuite)).toEqual({});
  });

  it('sanitize materializes the always-materialized projection keys on every suite', () => {
    // 这些字段依赖“每个套组经 sanitize 后必有具体值”来保证 `...targetSuite`
    // 展开恒覆盖顶层旧值；一旦某字段不再被物化，它就必须搬进
    // SUITE_OWNED_OPTIONAL_PROJECTION_KEYS 走 strip/derive 护栏。
    const sanitized = sanitizePetPreferences({
      suiteLibrary: {
        activeSuiteId: 'suite-min',
        suites: [
          {
            id: 'suite-min',
            name: '最小套组',
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            galleryItems: [],
          },
        ],
      },
    });

    expect(sanitized.suiteLibrary.suites).toHaveLength(1);
    for (const suite of sanitized.suiteLibrary.suites) {
      for (const key of ALWAYS_MATERIALIZED_PROJECTION_KEYS) {
        expect(suite[key], `suite key "${key}" must be materialized by sanitize`).toBeDefined();
      }
    }
  });

  it('keeps the two projection key lists disjoint', () => {
    const registered = new Set<string>(SUITE_OWNED_OPTIONAL_PROJECTION_KEYS);
    for (const key of ALWAYS_MATERIALIZED_PROJECTION_KEYS) {
      expect(registered.has(key)).toBe(false);
    }
  });
});
