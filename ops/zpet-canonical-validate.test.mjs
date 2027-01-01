import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { execFile as execFileCallback } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  createCanonicalValidator,
  createCanonicalValidatorCli,
  CanonicalValidationError,
  CANONICAL_DIRECTORY_READ_LIMITS,
} from './zpet-canonical-validate-core.mjs';
import { ZPET_PACKAGE_LIMITS } from '../src/suite/pet-suite-package-format';
import { createPetSuiteClipPackageFixture } from '../src/suite/pet-suite-clip-package-fixture';
import revealFixture from '../src/suite/pet-action-reveal-points.fixture.json' with { type: 'json' };
import bubblePlacementFixture from '../src/suite/pet-action-line-bubble-placement.fixture.json' with { type: 'json' };
import {
  serializePetSuitePackageArchive,
  parsePetSuitePackageArchive,
  readPetSuitePackageArchiveManifestJson,
  diagnosePetSuitePackageManifest,
  createPetSuitePackageBundleFromEntries,
  validatePetSuiteClipBundlePixels,
  createPetSuitePackageManifestFixture,
  createSingleMaterial,
  createFixtureActionGroup,
  createFixtureActionRoute,
  createSanitizedFixtureActionRoutes,
} from './load-zpet-import-api.mjs';
import { matchExpectations } from './check-zpet-package.mjs';
import contract from '../contracts/zpet-canonical-validation.v1.json' with { type: 'json' };

const execFile = promisify(execFileCallback);
const here = path.dirname(fileURLToPath(import.meta.url));

async function runNode(args) {
  try {
    const { stdout } = await execFile('node', args, { maxBuffer: 8 * 1024 * 1024 });
    return { code: 0, stdout };
  } catch (error) {
    return { code: typeof error.code === 'number' ? error.code : 1, stdout: error.stdout ?? '' };
  }
}

const api = {
  parsePetSuitePackageArchive,
  readPetSuitePackageArchiveManifestJson,
  diagnosePetSuitePackageManifest,
  createPetSuitePackageBundleFromEntries,
  validatePetSuiteClipBundlePixels,
};

const validator = createCanonicalValidator(api);
const cli = createCanonicalValidatorCli(api);

function makePngBytes(width = 8, height = 8) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8);
  ihdr.writeUInt8(6, 9);
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from([0, 0, 0, 13]),
    Buffer.from('IHDR'),
    ihdr,
    Buffer.from([0, 0, 0, 0]),
    Buffer.from('IEND'),
  ]));
}

function createValidFixture() {
  const idlePng = makePngBytes();
  const restPng = makePngBytes(12, 12);
  const manifest = createPetSuitePackageManifestFixture({
    metadata: { id: 'adapter-fixture', name: 'Adapter Fixture', author: '', version: '0.1.0', description: '' },
    appearanceRefs: {
      idle: { type: 'package', assetId: 'idle' },
      'free-activity': { type: 'package', assetId: 'rest-phone' },
    },
    actionGroups: {
      version: 2,
      groups: [
        createFixtureActionGroup({
          id: 'idle',
          stateGroupId: 'idle',
          slotRef: 'idle',
          materials: [createSingleMaterial({ type: 'package', assetId: 'idle' })],
          source: 'system',
          returnTarget: 'idle',
          durationMs: 5000,
        }),
        createFixtureActionGroup({
          id: 'rest-phone',
          stateGroupId: 'free-activity',
          slotRef: 'free-activity',
          materials: [createSingleMaterial({ type: 'package', assetId: 'rest-phone' })],
          source: 'user',
        }),
      ],
    },
    actionRoutes: createSanitizedFixtureActionRoutes([
      createFixtureActionRoute(
        'scheduler.free-activity',
        { type: 'pool', actionGroupIds: ['rest-phone'], policy: 'shuffle-bag', avoidImmediateRepeat: true },
        'idle',
      ),
      createFixtureActionRoute('pet-click.body', { type: 'single', actionGroupId: 'rest-phone' }, 'previous'),
    ]),
    galleryItems: [
      { id: 'gallery-idle', name: 'Idle', originalImageName: 'idle.png', assetRef: { type: 'package', assetId: 'idle' } },
    ],
    assets: {
      idle: { path: 'assets/idle.png', mime: 'image/png', size: idlePng.byteLength },
      'rest-phone': { path: 'assets/rest-phone.png', mime: 'image/png', size: restPng.byteLength },
    },
  });
  const manifestJson = JSON.stringify(manifest, null, 2);
  return {
    manifest,
    manifestJson,
    assets: {
      idle: { ...manifest.assets.idle, bytes: idlePng },
      'rest-phone': { ...manifest.assets['rest-phone'], bytes: restPng },
    },
  };
}

async function makeFixturePackage(mutateManifest = (manifest) => manifest) {
  const fixture = createValidFixture();
  const manifest = mutateManifest(structuredClone(fixture.manifest));
  const bytes = await serializePetSuitePackageArchive({ manifest, assets: fixture.assets });
  return { fixture, manifest, bytes };
}

async function makeTempFile(bytes, suffix = '.zpet') {
  const dir = await mkdtemp(path.join(tmpdir(), 'zpet-canonical-'));
  const file = path.join(dir, `package${suffix}`);
  await writeFile(file, bytes);
  return file;
}

describe('canonical validation adapter core (ZP-2026-0152)', () => {
  it('keeps directory read guards above canonical package limits', () => {
    expect(CANONICAL_DIRECTORY_READ_LIMITS.maxBytes).toBe(ZPET_PACKAGE_LIMITS.archiveMaxBytes);
    expect(CANONICAL_DIRECTORY_READ_LIMITS.maxEntries).toBeGreaterThan(ZPET_PACKAGE_LIMITS.assetMaxCount + 2);
  });

  it('accepts a canonical-valid v3 archive and projects a low-sensitivity summary', async () => {
    const { bytes } = await makeFixturePackage();
    const file = await makeTempFile(bytes);
    const result = await validator.validatePackageSource(file);
    expect(result.ok).toBe(true);
    expect(result.source.kind).toBe('zpet');
    expect(result.result.ok).toBe(true);
    expect(result.result.issue).toBeNull();
    expect(result.result.summary).toMatchObject({
      id: 'adapter-fixture',
      version: '0.1.0',
      assetCount: 2,
      actionGroupCount: 2,
      routeCount: 2,
    });
  });

  it('classifies a dangling route target as route-dangling-group', async () => {
    const { bytes } = await makeFixturePackage((manifest) => {
      manifest.suite.actionRoutes = {
        version: 1,
        routes: [
          { id: 'route:pet-click.body', trigger: { token: 'pet-click.body' }, selection: { type: 'single', actionGroupId: 'missing-group' }, completion: { type: 'return', target: 'previous' } },
        ],
      };
      return manifest;
    });
    const file = await makeTempFile(bytes);
    const result = await validator.validatePackageSource(file);
    expect(result.ok).toBe(false);
    expect(result.result.issue).toEqual({
      code: 'route-dangling-group',
      routeId: 'route:pet-click.body',
      actionGroupId: 'missing-group',
    });
    expect(result.result.summary).toBeNull();
  });

  it('classifies an unknown trigger token and a v1 header', async () => {
    const unknownToken = await makeFixturePackage((manifest) => {
      manifest.suite.actionRoutes = {
        version: 1,
        routes: [
          { id: 'route:not-a-token', trigger: { token: 'not-a-token' }, selection: { type: 'single', actionGroupId: 'rest-phone' }, completion: { type: 'return', target: 'previous' } },
        ],
      };
      return manifest;
    });
    const unknownTokenResult = await validator.validatePackageSource(await makeTempFile(unknownToken.bytes));
    expect(unknownTokenResult.ok).toBe(false);
    expect(unknownTokenResult.result.issue).toEqual({ code: 'route-unknown-token', routeId: 'route:not-a-token' });

    const v1 = await makeFixturePackage((manifest) => {
      manifest.version = 1;
      return manifest;
    });
    const v1Result = await validator.validatePackageSource(await makeTempFile(v1.bytes));
    expect(v1Result.ok).toBe(false);
    expect(v1Result.result.issue).toEqual({ code: 'unsupported-version', version: 1 });
  });

  it('reports missing action routes and generic invalid-manifest for unreferenced assets', async () => {
    const missingRoutes = await makeFixturePackage((manifest) => {
      delete manifest.suite.actionRoutes;
      return manifest;
    });
    const missingRoutesResult = await validator.validatePackageSource(await makeTempFile(missingRoutes.bytes));
    expect(missingRoutesResult.ok).toBe(false);
    expect(missingRoutesResult.result.issue).toEqual({ code: 'missing-action-routes' });

    const unusedAsset = await makeFixturePackage((manifest) => {
      manifest.assets.unused = { path: 'assets/unused.png', mime: 'image/png', size: 8 };
      return manifest;
    });
    const unusedAssetResult = await validator.validatePackageSource(await makeTempFile(unusedAsset.bytes));
    expect(unusedAssetResult.ok).toBe(false);
    expect(unusedAssetResult.result.issue).toEqual({ code: 'invalid-manifest' });
  });

  it('validates package directories through the delivered-entries canonical path', async () => {
    const { fixture, manifest } = await makeFixturePackage();
    const root = await mkdtemp(path.join(tmpdir(), 'zpet-canonical-dir-'));
    await mkdir(path.join(root, 'assets'), { recursive: true });
    await writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 2));
    for (const [assetId, payload] of Object.entries(fixture.assets)) {
      await writeFile(path.join(root, manifest.assets[assetId].path), payload.bytes);
    }
    const result = await validator.validatePackageSource(root);
    expect(result.ok).toBe(true);
    expect(result.source.kind).toBe('directory');

    const nested = await mkdtemp(path.join(tmpdir(), 'zpet-canonical-nested-'));
    await mkdir(path.join(nested, 'wrapper'));
    await writeFile(path.join(nested, 'wrapper', 'manifest.json'), JSON.stringify(manifest, null, 2));
    await mkdir(path.join(nested, 'wrapper', 'assets'), { recursive: true });
    for (const [assetId, payload] of Object.entries(fixture.assets)) {
      await writeFile(path.join(nested, 'wrapper', manifest.assets[assetId].path), payload.bytes);
    }
    const nestedResult = await validator.validatePackageSource(nested);
    expect(nestedResult.ok).toBe(true);
  });

  it('rejects missing or unsupported sources as tool errors', async () => {
    await expect(validator.validatePackageSource(path.join(tmpdir(), 'definitely-missing.zpet'))).rejects.toBeInstanceOf(CanonicalValidationError);
    const textFile = await makeTempFile(new TextEncoder().encode('hello'), '.txt');
    await expect(validator.validatePackageSource(textFile)).rejects.toBeInstanceOf(CanonicalValidationError);
  });

  it('keeps real outputs consistent with the frozen contract examples', async () => {
    const valid = await makeFixturePackage();
    const validResult = await validator.validatePackageSource(await makeTempFile(valid.bytes));
    expect(matchExpectations(validResult, contract.examples.valid)).toEqual([]);

    const invalid = await makeFixturePackage((manifest) => {
      manifest.suite.actionRoutes = {
        version: 1,
        routes: [
          { id: 'route:pet-click.body', trigger: { token: 'pet-click.body' }, selection: { type: 'single', actionGroupId: 'missing-group' }, completion: { type: 'return', target: 'previous' } },
        ],
      };
      return manifest;
    });
    const invalidResult = await validator.validatePackageSource(await makeTempFile(invalid.bytes));
    expect(matchExpectations(invalidResult, contract.examples.invalid)).toEqual([]);
  });
});

describe('canonical validation adapter CLI (dev entry)', () => {
  it.each(bubblePlacementFixture.cases)('reports the shared bubble placement result for case %#', async ({ placement, issue }) => {
    const entries = createPetSuiteClipPackageFixture();
    const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    manifest.suite.actionGroups.groups[1].lines = [{
      trigger: 'scheduler.free-activity', materialId: 'open-gift', clipId: 'gift',
      cues: [{ atMs: 0, text: '开场' }, { ...bubblePlacementFixture.cue, bubblePlacement: placement }],
    }];
    entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    const source = await makeTempFile(zipSync(entries));
    const { code, stdout } = await runNode([path.join(here, 'zpet-canonical-validate.mjs'), source]);
    const report = JSON.parse(stdout);
    expect(code).toBe(issue ? 1 : 0);
    expect(report.ok).toBe(!issue);
    expect(report.result.issue).toEqual(issue ? {
      code: 'invalid-action-text', actionGroupId: 'break', materialId: 'open-gift',
      path: 'suite.actionGroups.groups[1].lines[0].cues[1].' + issue,
    } : null);
  });

  it.each(revealFixture.cases)('reports the shared reveal point result for case %#', async ({ points, issue }) => {
    const entries = createPetSuiteClipPackageFixture();
    const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    manifest.suite.actionGroups.groups[1].lines = [{
      trigger: 'scheduler.free-activity', materialId: 'open-gift', clipId: 'gift',
      cues: [{ atMs: 0, text: '开场' }, { ...revealFixture.cue, revealPoints: points }],
    }];
    entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    const source = await makeTempFile(zipSync(entries));
    const { code, stdout } = await runNode([path.join(here, 'zpet-canonical-validate.mjs'), source]);
    const report = JSON.parse(stdout);
    expect(code).toBe(issue ? 1 : 0);
    expect(report.ok).toBe(!issue);
    expect(report.result.issue).toEqual(issue ? {
      code: 'invalid-action-text', actionGroupId: 'break', materialId: 'open-gift',
      path: `suite.actionGroups.groups[1].lines[0].cues[1].${issue}`,
    } : null);
  });

  it.each(['zpet', 'directory'])('keeps the v1 protocol and locates invalid v4 text in a %s', async (kind) => {
    const entries = createPetSuiteClipPackageFixture();
    const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    manifest.suite.actionGroups.groups[1].descriptions = [{
      materialId: 'open-gift', clipId: 'gift', cues: [{ atMs: 292, description: 'Example description.' }],
    }];
    entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    let source;
    if (kind === 'directory') {
      source = await mkdtemp(path.join(tmpdir(), 'zpet-canonical-text-'));
      await mkdir(path.join(source, 'assets'));
      await Promise.all(Object.entries(entries).map(([name, contents]) => writeFile(path.join(source, name), contents)));
    } else {
      source = await makeTempFile(zipSync(entries));
    }
    const run = await runNode([path.join(here, 'zpet-canonical-validate.mjs'), source]);
    expect(run.code).toBe(contract.exitCodes.invalid);
    expect(contract.issueCodes).toContain('invalid-action-text');
    expect(JSON.parse(run.stdout)).toMatchObject({
      format: contract.format, version: 1, ok: false, source: { kind },
      result: { ok: false, summary: null, issue: {
        code: 'invalid-action-text', actionGroupId: 'break', materialId: 'open-gift',
        path: 'suite.actionGroups.groups[1].descriptions[0].cues[0].atMs',
      } },
    });
  });

  it('exits 0 for a valid package, 1 for an invalid one and 2 for bad input', async () => {
    const valid = await makeFixturePackage();
    const validFile = await makeTempFile(valid.bytes);
    const validRun = await runNode([path.join(here, 'zpet-canonical-validate.mjs'), validFile]);
    expect(validRun.code).toBe(0);
    const parsed = JSON.parse(validRun.stdout);
    expect(parsed.format).toBe('zpet-canonical-validation');
    expect(parsed.ok).toBe(true);

    const invalid = await makeFixturePackage((manifest) => {
      manifest.version = 1;
      return manifest;
    });
    const invalidFile = await makeTempFile(invalid.bytes);
    const invalidRun = await runNode([path.join(here, 'zpet-canonical-validate.mjs'), invalidFile]);
    expect(invalidRun.code).toBe(1);
    expect(JSON.parse(invalidRun.stdout).ok).toBe(false);

    const badRun = await runNode([path.join(here, 'zpet-canonical-validate.mjs'), '/nonexistent/package.zpet']);
    expect(badRun.code).toBe(2);
  });

  it('prints component version information for --version', async () => {
    const run = await runNode([path.join(here, 'zpet-canonical-validate.mjs'), '--version']);
    expect(run.code).toBe(0);
    const parsed = JSON.parse(run.stdout);
    expect(parsed.component).toBe('zpet-canonical-validate');
    expect(parsed.version).toBe(1);
    expect(typeof parsed.appVersion).toBe('string');
  });

  it('supports the injected-cli main with explicit argv', async () => {
    const valid = await makeFixturePackage();
    const file = await makeTempFile(valid.bytes);
    await expect(cli.main([file])).resolves.toBe(0);
    await expect(cli.main(['--version'])).resolves.toBe(0);
    await expect(cli.main([])).resolves.toBe(2);
  });
});
