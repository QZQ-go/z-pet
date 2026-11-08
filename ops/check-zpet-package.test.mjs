import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { matchExpectations, parseArgs, projectPackageSummary } from './check-zpet-package.mjs';

const summary = {
  format: 'zpet-suite-package',
  manifestVersion: 2,
  id: 'qzq.q-kanami-2026',
  name: 'Q版香奈美 2026',
  author: 'qzq',
  version: '0.2.3',
  descriptionPresent: true,
  assetCount: 7,
  appearanceRefCount: 7,
  actionGroupCount: 17,
  routeCount: 3,
  galleryCount: 0,
  personaPresent: false,
  knowledgeSkillPresent: false,
  assetBytes: 1234,
};

describe('package expectation checker (ZP-2026-0158 E)', () => {
  it('projects only assertable identity, version and structural facts', () => {
    const bundle = {
      manifest: {
        format: 'zpet-suite-package',
        version: 2,
        metadata: { id: 'id-1', name: '小宠', author: 'a', version: '1.0.0', description: 'd' },
        assets: { idle: { size: 10 }, working: { size: 5 } },
        suite: {
          appearanceRefs: { idle: 'idle' },
          actionGroups: { version: 1, groups: [{}, {}] },
          actionRoutes: { version: 1, routes: [{}] },
          galleryItems: [],
        },
      },
    };
    expect(projectPackageSummary(bundle)).toMatchObject({
      id: 'id-1',
      version: '1.0.0',
      assetCount: 2,
      appearanceRefCount: 1,
      actionGroupCount: 2,
      routeCount: 1,
      galleryCount: 0,
      personaPresent: false,
      knowledgeSkillPresent: false,
      assetBytes: 15,
    });
  });

  it('matches explicit expectations as a strict subset', () => {
    expect(matchExpectations(summary, { version: '0.2.3', assetCount: 7 })).toEqual([]);
    expect(matchExpectations(summary, {
      id: 'qzq.q-kanami-2026',
      routeCount: 3,
      personaPresent: false,
    })).toEqual([]);
    expect(matchExpectations(summary, {
      version: '0.2.4',
    })).toEqual([expect.stringContaining('expected "0.2.4"')]);
    expect(matchExpectations(summary, { routeCount: 4 })).toEqual([expect.stringContaining('expected 4, got 3')]);
    expect(matchExpectations(summary, { missingField: 1 })).toEqual([expect.stringContaining('no such field')]);
    expect(matchExpectations(summary, { name: ['x'] })).toEqual([expect.stringContaining('expected an array')]);
  });

  it('parses a single package and one expectation file', () => {
    expect(parseArgs(['pkg.zpet', '--expect', 'expect.json'])).toEqual({
      packagePath: 'pkg.zpet',
      expectPath: 'expect.json',
    });
    expect(() => parseArgs([])).toThrow('a .zpet package path is required');
    expect(() => parseArgs(['a.zpet', 'b.zpet'])).toThrow('only one package path');
    expect(() => parseArgs(['a.zpet', '--expect'])).toThrow('--expect requires');
    expect(() => parseArgs(['a.zpet', '--bogus'])).toThrow('unknown option');
  });

  // Optional real-package smoke: local authoring artifacts are gitignored, so
  // the test documents the invocation instead of requiring the file in CI.
  // A local package may also predate the current contract; those must be
  // refused by the normal entry point and upgraded offline (ZP-2026-0167 E).
  it('smoke-checks a local package when one exists', async () => {
    const candidate = path.resolve('local/kanami/redo-idle/Q版香奈美-2026-v0.2.3.zpet');
    if (!existsSync(candidate)) return;
    const manifestVersion = JSON.parse(
      strFromU8(unzipSync(new Uint8Array(readFileSync(candidate)))['manifest.json']),
    ).version;
    const { checkPackage } = await import('./check-zpet-package.mjs');
    const result = await checkPackage(candidate, { assetCount: 7, version: '0.2.3', routeCount: 8 });
    if (manifestVersion !== 3) {
      expect(result.ok).toBe(false);
      expect(result.failures.join(' ')).toContain('canonical parser');
      return;
    }
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.summary.actionGroupCount).toBeGreaterThan(0);
  });
});
