import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPetSuiteClipPackageFixture } from '../src/suite/pet-suite-clip-package-fixture';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const assembler = path.join(repoRoot, '.agents/skills/zpet-character-production/scripts/assemble.py');
const checkoutValidator = path.join(repoRoot, 'ops/zpet-canonical-validate.mjs');
const node = realpathSync(process.execPath);
const python = ['python3', 'python'].find((command) => spawnSync(command, [
  '-c', 'import sys; sys.exit(sys.version_info < (3, 9))',
], { stdio: 'ignore', windowsHide: true, timeout: 5000 }).status === 0);

function run(command, args, cwd, status, env = process.env) {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 20_000 });
  if (result.error) throw result.error;
  expect(result.status, result.stderr || result.stdout).toBe(status);
  return result.stdout;
}

function prepareInputs(root) {
  const entries = createPetSuiteClipPackageFixture();
  const manifest = JSON.parse(strFromU8(entries['manifest.json']));
  const clip = manifest.suite.clips.gift;
  const names = ['idle', 'present', ...clip.pages];
  const inputs = Object.fromEntries(names.map((id) => {
    const asset = manifest.assets[id];
    return [path.basename(asset.path), entries[asset.path]];
  }));
  mkdirSync(path.join(root, 'inputs'), { recursive: true });
  for (const [name, bytes] of Object.entries(inputs)) writeFileSync(path.join(root, 'inputs', name), bytes);
  const config = {
    format: 'zpet-authoring-config',
    version: 1,
    metadata: { id: 'pixel-cat', name: 'Pixel Cat', version: '1.0.0' },
    assets: { idle: 'inputs/idle.webp', present: 'inputs/present.webp' },
    actionGroups: [
      {
        id: 'idle', behavior: { stateGroupId: 'idle' },
        visual: { slotRef: 'idle', materials: [{ id: 'idle', assetId: 'idle' }] },
      },
      {
        id: 'break', behavior: { stateGroupId: 'free-activity' },
        visual: {
          slotRef: 'free-activity',
          materials: [{ id: 'open-gift', assetId: 'present', clipRef: { id: 'gift', enabled: true } }],
        },
      },
    ],
    clips: { gift: { ...clip, pages: clip.pages.map((id) => `inputs/${path.basename(manifest.assets[id].path)}`) } },
  };
  return { config, inputs };
}

describe('portable clip packages in authoring tools', () => {
  let root;
  let components;
  let standaloneValidator;

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'zpet-authoring-clips-'));
    run(node, ['ops/build-authoring-components.mjs', '--output-root', root], repoRoot, 0);
    components = path.join(root, 'dist-authoring');
    standaloneValidator = path.join(components, 'zpet-canonical-validate.mjs');
  }, 25_000);

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  function assemble(cwd, config, status) {
    const env = {
      ...process.env,
      ZPET_AUTHORING_COMPONENT_ROOT: components,
      ZPET_CANONICAL_VALIDATOR: standaloneValidator,
      ZPET_NODE: node,
    };
    delete env.ZPET_AUTHORING_PROJECT_ROOT;
    return JSON.parse(run(python, ['-E', '-s', '-B', '-X', 'utf8', assembler, '--config-chunk', JSON.stringify(config)], cwd, status, env));
  }

  it.skipIf(!python)('assembles v4 and preserves each clip page in the editable project', () => {
    const cwd = path.join(root, 'run');
    const { config, inputs } = prepareInputs(cwd);
    const receipt = assemble(cwd, config, 0);
    expect(receipt).toMatchObject({
      ok: true, canonicalValidation: 'passed', assetCount: 4,
      artifactPath: 'package.zpet', projectPath: 'project', exportPath: 'project/exports/Pixel Cat-v1.0.0.zpet',
    });
    const report = JSON.parse(readFileSync(path.join(cwd, 'package.report.json'), 'utf8'));
    expect(report).toMatchObject({
      packageVersion: 4, clipBudget: { portraitCount: 2, pageCount: 2, frameCount: 7, maskBytes: 175 },
    });
    const project = path.join(cwd, receipt.projectPath);
    const savedConfig = JSON.parse(readFileSync(path.join(project, 'authoring.json'), 'utf8'));
    expect(savedConfig.clips.gift).toEqual({ ...config.clips.gift, pages: ['picture/gift-0.webp', 'picture/gift-1.webp'] });
    for (const [name, bytes] of Object.entries(inputs)) {
      expect(readFileSync(path.join(project, 'picture', name))).toEqual(Buffer.from(bytes));
      expect(readFileSync(path.join(project, 'assets/source', name))).toEqual(Buffer.from(bytes));
    }
    const artifact = path.join(cwd, receipt.artifactPath);
    expect(readFileSync(path.join(cwd, receipt.exportPath))).toEqual(readFileSync(artifact));
    for (const validator of [checkoutValidator, standaloneValidator]) {
      expect(JSON.parse(run(node, [validator, artifact], cwd, 0))).toMatchObject({
        ok: true, result: { summary: { manifestVersion: 4, assetCount: 4 } },
      });
    }
  }, 45_000);

  it.skipIf(!python)('rejects clip descriptor files and pages outside the input snapshot', () => {
    const cwd = path.join(root, 'out-of-scope');
    const { config, inputs } = prepareInputs(cwd);
    const clip = config.clips.gift;
    writeFileSync(path.join(cwd, 'inputs/gift.json'), JSON.stringify({ ...clip, pages: clip.pages.map((page) => path.basename(page)) }));
    expect(assemble(cwd, { ...config, clips: { gift: 'inputs/gift.json' } }, 1)).toMatchObject({
      ok: false, code: 'invalid-config',
    });
    writeFileSync(path.join(root, 'gift-1.webp'), inputs['gift-1.webp']);
    expect(assemble(cwd, { ...config, clips: { gift: { ...clip, pages: [clip.pages[0], '../gift-1.webp'] } } }, 1)).toMatchObject({
      ok: false, code: 'image-path-out-of-scope',
    });
    expect(existsSync(path.join(cwd, 'package.zpet'))).toBe(false);
    expect(existsSync(path.join(cwd, 'project'))).toBe(false);
  });

  it('rejects painted padding in both checkout and standalone validators', () => {
    const entries = createPetSuiteClipPackageFixture();
    const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    const [first, last] = manifest.suite.clips.gift.pages.map((id) => manifest.assets[id]);
    entries[last.path] = entries[first.path];
    last.size = first.size;
    entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    const artifact = path.join(root, 'painted-padding.zpet');
    writeFileSync(artifact, zipSync(entries));

    for (const validator of [checkoutValidator, standaloneValidator]) {
      expect(JSON.parse(run(node, [validator, artifact], root, 1))).toMatchObject({
        ok: false, result: { issue: { code: 'nonempty-padding', path: last.path } },
      });
    }
  }, 45_000);
});
