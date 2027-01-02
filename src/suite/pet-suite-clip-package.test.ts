import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import {
  type PetSuiteClipPackageManifest, type DecodePetClipPage, validatePetSuiteClipPackage,
} from './pet-suite-clip-package';
import { createPetSuiteClipPackageFixture } from './pet-suite-clip-package-fixture';
import { createPetSuitePackageBundleFromEntries } from './pet-suite-package-source';
import { PET_CLIP_PACKAGE_LIMITS } from './pet-suite-clip-manifest';
import { ZPET_PACKAGE_LIMITS } from './pet-suite-package-format';
import { parseManifest } from './pet-suite-clip-manifest';
import { createFixtureActionGroup, createFixtureActionRoute } from './pet-suite-package-manifest-fixture';

function sample(change?: (manifest: PetSuiteClipPackageManifest) => void) {
  const entries = createPetSuiteClipPackageFixture();
  const manifest: PetSuiteClipPackageManifest = JSON.parse(strFromU8(entries['manifest.json']));
  change?.(manifest);
  entries['manifest.json'] = strToU8(JSON.stringify(manifest));
  return entries;
}

function materials(manifest: PetSuiteClipPackageManifest) {
  return manifest.suite.actionGroups.groups[1].visual.materialPool.materials;
}

function addHeadPat(manifest: PetSuiteClipPackageManifest, clipId = 'yawn') {
  const group = createFixtureActionGroup({
    id: 'pat', stateGroupId: 'user-feedback', slotRef: 'feedback-head-pat', returnTarget: 'idle',
    materials: [{ ...materials(manifest)[0], clipRef: { id: clipId, enabled: false } }],
  });
  group.behavior.trigger.triggerRef = 'pet-click.head';
  manifest.suite.actionGroups.groups.push(group);
  manifest.suite.actionRoutes.routes.push(createFixtureActionRoute('pet-click.head', { type: 'single', actionGroupId: 'pat' }, 'idle'));
  return group;
}

// Simulate an RGBA decoder without requiring a platform WebP library in CI.
// The real WebP headers and payload lengths are validated independently.
function decodedPage(validCells = 6) {
  const rgba = new Uint8Array(39 * 30 * 4);
  for (let cell = 0; cell < validCells; cell++) {
    const pixel = (Math.floor(cell / 3) * 15 + 7) * 39 + cell % 3 * 13 + 6;
    rgba[pixel * 4 + 3] = 128;
  }
  return { width: 39, height: 30, rgba };
}

describe('v4 clip preflight', () => {
  it('shares the package and per-clip ceilings across authoring and installation', () => {
    expect(ZPET_PACKAGE_LIMITS).toMatchObject({
      manifestMaxBytes: 2 * 1024 * 1024,
      assetMaxCount: 2048,
      totalAssetMaxBytes: 512 * 1024 * 1024,
      archiveMaxBytes: 520 * 1024 * 1024,
      assetMaxBytes: 8 * 1024 * 1024,
    });
    expect(PET_CLIP_PACKAGE_LIMITS).toMatchObject({
      frameCount: 1440,
      peakDecodedPageBytes: 64 * 1024 * 1024,
      clipMaskBytes: 64 * 1024 * 1024,
      maskCacheBytes: 64 * 1024 * 1024,
    });
  });

  it('accepts a manifest at 2 MiB and rejects one byte over', () => {
    const limit = ZPET_PACKAGE_LIMITS.manifestMaxBytes;
    const prefix = '{"format":"zpet","version":3,"padding":"';
    const suffix = '"}';
    const paddingLength = limit - new TextEncoder().encode(prefix + suffix).length;
    const atLimit = new TextEncoder().encode(prefix + 'x'.repeat(paddingLength) + suffix);
    expect(atLimit.byteLength).toBe(limit);
    expect(parseManifest(atLimit).format).toBe('zpet');
    expect(() => parseManifest(new Uint8Array(limit + 1))).toThrowError(
      expect.objectContaining({ code: 'manifest-size' }),
    );
  });

  it('retains both kinds, roles and public content, using the production parser', async () => {
    const entries = unzipSync(zipSync(sample()));
    expect(createPetSuitePackageBundleFromEntries(entries)?.manifest.version).toBe(4);
    const result = await validatePetSuiteClipPackage(entries);
    expect(result.ok).toBe(true);
    if (!result.ok || result.manifest.version !== 4) throw new Error('missing v4');
    expect(result.report).toMatchObject({
      version: 4, assetCount: 14, portraitCount: 3, pageCount: 11,
      frameCount: 56, maskBytes: 56 * 25, peakDecodedPageBytes: 39 * 30 * 8, pixelValidation: 'not-run',
      clips: [
        { id: 'yawn', kind: 'idle', pageCount: 9, frameCount: 49, idleMatch: true },
        { id: 'gift', kind: 'flip', pageCount: 2, frameCount: 7, idleMatch: null },
      ],
    });
    expect(result.report.assetBytes).toBe(result.report.pageBytes + result.report.portraitBytes);
    expect(result.manifest).toMatchObject(JSON.parse(strFromU8(entries['manifest.json'])));
    const items = materials(result.manifest);
    expect(items[1].assetRef).toEqual(items[2].assetRef);
    expect(items.map(item => item.clipRef?.id)).toEqual(['yawn', 'gift', undefined]);
  });

  it('retains a disabled head-pat idle clip and touch lines beside ordinary free-activity clips', async () => {
    const entry = { trigger: 'pet-click.head' as const, touch: 'repeat' as const, materialId: 'yawn', text: '轻一点～' };
    const entries = sample(manifest => { addHeadPat(manifest).lines = [entry]; });
    const result = await validatePetSuiteClipPackage(entries);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const pat = result.manifest.suite.actionGroups.groups.find(group => group.id === 'pat')!;
      expect(pat.lines).toEqual([entry]);
      expect(pat.visual.slotRef).toBe('feedback-head-pat');
      expect(pat.visual.materialPool.materials[0].clipRef).toEqual({ id: 'yawn', enabled: false });
    }
  });

  it('rejects flip clips, other feedback slots and timed lines or descriptions on head-pat', async () => {
    expect(await validatePetSuiteClipPackage(sample(manifest => { addHeadPat(manifest, 'gift'); })))
      .toMatchObject({ ok: false, issue: { code: 'invalid-clip-slot' } });
    expect(await validatePetSuiteClipPackage(sample(manifest => { addHeadPat(manifest).visual.slotRef = 'feedback-shy'; })))
      .toMatchObject({ ok: false, issue: { code: 'invalid-clip-slot' } });
    expect(await validatePetSuiteClipPackage(sample(manifest => {
      addHeadPat(manifest).lines = [{ materialId: 'yawn', clipId: 'yawn', trigger: 'scheduler.free-activity', cues: [{ atMs: 0, text: '喵' }] }];
    }))).toMatchObject({ ok: false, issue: { code: 'invalid-action-text' } });
    expect(await validatePetSuiteClipPackage(sample(manifest => {
      addHeadPat(manifest).descriptions = [{ materialId: 'yawn', clipId: 'yawn', cues: [{ atMs: 0, description: '闭眼' }] }];
    }))).toMatchObject({ ok: false, issue: { code: 'invalid-action-text' } });
  });

  it('keeps v3 stills in the canonical parser and rejects either v4 field, including null', async () => {
    const v3 = createPetSuiteClipPackageFixture(3);
    expect(createPetSuitePackageBundleFromEntries(v3)).not.toBeNull();
    expect(await validatePetSuiteClipPackage(v3)).toMatchObject({ ok: true, report: { version: 3, pageCount: 0 } });
    for (const field of ['clips', 'clipRef']) {
      const raw = JSON.parse(strFromU8(v3['manifest.json']));
      if (field === 'clips') raw.suite.clips = null;
      else raw.suite.actionGroups.groups[1].visual.materialPool.materials[0].clipRef = null;
      const mixed = { ...v3, 'manifest.json': strToU8(JSON.stringify(raw)) };
      expect(createPetSuitePackageBundleFromEntries(mixed)).toBeNull();
      const result = await validatePetSuiteClipPackage(mixed);
      expect(result).toMatchObject({ ok: false, issue: { code: 'clips-in-v3', path: expect.stringContaining(field) } });
    }
  });

  it.each([
    ['Assets/yawn-0.webp', false],
    ['assets/yawn-0.WEBP', true],
  ] as const)('uses the same asset root and extension rules for preflight and install (%s)', async (path, accepted) => {
    const entries = sample(m => { m.assets['yawn-0'].path = path; });
    entries[path] = entries['assets/yawn-0.webp'];
    delete entries['assets/yawn-0.webp'];
    expect((await validatePetSuiteClipPackage(entries)).ok).toBe(accepted);
    expect(createPetSuitePackageBundleFromEntries(entries) !== null).toBe(accepted);
  });

  it('preserves mismatched idle and inactive bindings instead of silently dropping clips', async () => {
    const entries = sample(manifest => {
      manifest.suite.clips.yawn.idleSha256 = 'a'.repeat(64);
      for (const item of materials(manifest)) if (item.clipRef) item.clipRef.enabled = false;
    });
    const result = await validatePetSuiteClipPackage(entries);
    if (!result.ok || result.manifest.version !== 4) throw new Error('missing v4');
    expect(result.report.clips.map(clip => clip.idleMatch)).toEqual([false, null]);
    expect(materials(result.manifest).map(item => item.clipRef?.enabled)).toEqual([false, false, undefined]);
  });

  it('identifies the precise dangling binding even when the same picture occurs twice', async () => {
    const entries = sample(m => { materials(m)[1].clipRef!.id = 'unknown'; });
    expect(await validatePetSuiteClipPackage(entries)).toEqual({
      ok: false, issue: { code: 'missing-clip', path: 'suite.actionGroups.groups[1].visual.materialPool.materials[1].clipRef.id' },
    });
  });

  it.each([
    ['invalid-kind', { kind: 'loop' }],
    ['invalid-frame-size', { width: 1366 }],
    ['invalid-frame-size', { height: 1.5 }],
    ['invalid-playback', { fps: 30 }],
    ['invalid-playback', { columns: 2, rows: 3 }],
    ['invalid-frame-count', { frameCount: 0 }],
    ['invalid-frame-count', { frameCount: 1441 }],
    ['invalid-page-count', { frameCount: 48 }],
    ['invalid-alignment', { alignment: { centerX: -1, baselineY: 14, scale: 1 } }],
    ['invalid-alignment', { alignment: { centerX: 7, baselineY: 16, scale: 1 } }],
    ['invalid-alignment', { alignment: { centerX: 7, baselineY: 14, scale: 4.1 } }],
    ['invalid-idle-digest', { idleSha256: undefined }],
    ['invalid-idle-digest', { idleSha256: 'x'.repeat(64) }],
    ['invalid-idle-digest', { entryIdleSha256: 'a'.repeat(64) }],
    ['lossy-manifest', { hitUrl: 'hit.bin' }],
    ['clip-budget', { width: 1365, height: 2048 }],
  ] as const)('rejects %s before decoding (%o)', async (code, invalid) => {
    const decode = vi.fn();
    const entries = sample(m => { Object.assign(m.suite.clips.yawn, invalid); });
    expect(await validatePetSuiteClipPackage(entries, decode)).toMatchObject({ ok: false, issue: { code } });
    expect(decode).not.toHaveBeenCalled();
  });

  it.each<[string, (manifest: PetSuiteClipPackageManifest) => void]>([
    ['invalid-idle-digest', m => { m.suite.clips.gift.idleSha256 = 'a'.repeat(64); }],
    ['invalid-idle-digest', m => { m.suite.clips.gift.entryIdleSha256 = 'a'.repeat(63); }],
    ['private-memory', m => { m.suite.aiPersona!.memorySummary = 'local'; }],
    ['lossy-manifest', m => { Object.assign(m.suite, { credentials: {} }); }],
    ['unbound-clip', m => { delete materials(m)[0].clipRef; }],
    ['invalid-clip-ref', m => { Object.assign(materials(m)[0].clipRef!, { enabled: 1 }); }],
    ['invalid-clip-slot', m => { m.suite.actionGroups.groups[1].visual.slotRef = 'idle'; }],
    ['invalid-material', m => { materials(m)[1].id = materials(m)[0].id; }],
    ['invalid-manifest', m => { delete m.assets.present; }],
    ['invalid-manifest', m => { m.assets.idle.path = 'assets/../idle.webp'; }],
    ['duplicate-asset-path', m => { m.assets['yawn-1'].path = m.assets['yawn-0'].path; }],
    ['missing-page', m => { m.suite.clips.yawn.pages[0] = 'not-on-disk'; }],
    ['page-ownership', m => { m.suite.clips.yawn.pages[0] = 'gift-0'; }],
    ['page-ownership', m => { m.suite.clips.yawn.pages[0] = 'yawn-1'; }],
    ['page-ownership', m => { materials(m)[1].assetRef = { type: 'package', assetId: 'gift-0' }; }],
    ['page-ownership', m => { m.suite.galleryItems[0].assetRef = { type: 'package', assetId: 'gift-0' }; }],
    ['page-ownership', m => { m.suite.avatar = { schemaVersion: 1, assetRef: { type: 'package', assetId: 'gift-0' } }; }],
  ])('prevents invalid references and repeated page ownership (%s)', async (code, change) => {
    expect(await validatePetSuiteClipPackage(sample(change))).toMatchObject({ ok: false, issue: { code } });
  });

  it('rejects duplicate JSON clip IDs before the last declaration can replace the first', async () => {
    const entries = sample();
    const json = strFromU8(entries['manifest.json']).replace('"clips":{', '"clips":{"yawn":{},');
    entries['manifest.json'] = strToU8(json);
    expect(await validatePetSuiteClipPackage(entries)).toEqual({ ok: false, issue: { code: 'duplicate-key', path: 'yawn' } });
  });

  it('allows package masks to exceed the cache budget while enforcing each clip limit', async () => {
    const entries = sample();
    const manifest: PetSuiteClipPackageManifest = JSON.parse(strFromU8(entries['manifest.json']));
    const clip = manifest.suite.clips.yawn;
    clip.width = 1152;
    clip.height = 1160;
    // Each clip separately fits the 64 MiB mask and 64 MiB double-page ceilings.
    // Nine clips exceed the 64 MiB runtime cache budget together.
    for (let i = 1; i <= 8; i++) {
      const id = 'other-' + i;
      materials(manifest).push({ ...materials(manifest)[0], id, clipRef: { id, enabled: false } });
      const pages = clip.pages.map(page => {
        const name = id + '-' + page;
        const path = 'assets/' + name + '.webp';
        manifest.assets[name] = { ...manifest.assets[page], path };
        entries[path] = entries[manifest.assets[page].path];
        return name;
      });
      manifest.suite.clips[id] = { ...clip, pages };
    }
    entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    const decode = vi.fn(async () => decodedPage());
    expect(await validatePetSuiteClipPackage(entries, decode)).toMatchObject({
      ok: false, issue: { code: 'invalid-webp-page' },
    });
    expect(decode).not.toHaveBeenCalled();
  });

  it('allows exactly 1440 frames and rejects that many frames at excessive mask dimensions', async () => {
    const entries = sample();
    const manifest: PetSuiteClipPackageManifest = JSON.parse(strFromU8(entries['manifest.json']));
    const clip = manifest.suite.clips.yawn;
    clip.frameCount = 1440;
    clip.pages = Array.from({ length: 240 }, (_, index) => {
      const name = 'yawn-' + index;
      const path = 'assets/' + name + '.webp';
      manifest.assets[name] = { ...manifest.assets['yawn-0'], path };
      entries[path] = entries['assets/yawn-0.webp'];
      return name;
    });
    entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    expect(await validatePetSuiteClipPackage(entries)).toMatchObject({ ok: true, report: { frameCount: 1447 } });
    clip.width = clip.height = 800;
    entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    expect(await validatePetSuiteClipPackage(entries)).toMatchObject({ ok: false, issue: { code: 'clip-budget' } });
  });

  it('accepts lossy alpha WebP, checking both canvas and image dimensions', async () => {
    // 39×30, six transparent cells with one colored pixel each, libwebp VP8X + ALPH + VP8.
    const encoded = 'UklGRiABAABXRUJQVlA4WAoAAAAQAAAAJgAAHQAAQUxQSB0AAAABDzD/ERFCUds2UPorjPEHeg9ARP+TxCj4YhTcAgBWUDgg3AAAABAHAJ0BKicAHgAuEQyGQxCQkICACCWkGKAD6wMECA+ADzAP0A3wDgAP1V6wD9XP1H+AD+Af0P/uhIolJxum4PsAAP7+xb///y1x//5aN///yyrvus78JHPg+qJ0lD+vs1+/Po000H///9m2CyFx7q1KbGMhyZaL+yUqNpQVmMNTIyM/pTfd6xN6vKO3eV2v7L6Cf/zB8//+390JHHOZurY2kTZR5liwwTxF87V+qOf///s2tx/2U2yt55kdrjdt0HXmJjLAAb/Y2nuYcGlubsvRTahY/33H7gAAAAA=';
    const page = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const entries = sample(m => { m.assets['yawn-0'].size = page.length; });
    entries['assets/yawn-0.webp'] = page;
    expect(await validatePetSuiteClipPackage(entries)).toMatchObject({ ok: true });
    page[82]++; // VP8 payload width, leaving the VP8X canvas unchanged.
    expect(await validatePetSuiteClipPackage(entries)).toMatchObject({ ok: false, issue: { code: 'invalid-webp-page' } });
  });

  it('rejects absence, corrupt payloads and animation chunks before the decoder is called', async () => {
    const path = 'assets/yawn-0.webp';
    const entries = sample();
    const decode = vi.fn();
    const bytes = entries[path];
    delete entries[path];
    expect(await validatePetSuiteClipPackage(entries, decode)).toMatchObject({ ok: false, issue: { path } });
    for (const offset of [4, 21, 24]) {
      const corrupt = bytes.slice();
      corrupt[offset] ^= 1 << (offset === 24 ? 4 : 0);
      expect(await validatePetSuiteClipPackage({ ...entries, [path]: corrupt }, decode))
        .toMatchObject({ ok: false, issue: { code: 'invalid-webp-page', path } });
    }
    const animated = new Uint8Array(bytes.length + 14);
    animated.set(bytes);
    new DataView(animated.buffer).setUint32(4, animated.length - 8, true);
    animated.set([65, 78, 73, 77, 6], bytes.length);
    const withChunk = sample(m => { m.assets['yawn-0'].size = animated.length; });
    withChunk[path] = animated;
    expect(await validatePetSuiteClipPackage(withChunk, decode)).toMatchObject({ ok: false, issue: { code: 'invalid-webp-page' } });
    expect(decode).not.toHaveBeenCalled();
  });

  it('checks every decoded frame with the 128 threshold, including partial final pages', async () => {
    let index = 0;
    const decode: DecodePetClipPage = async () => decodedPage([8, 10].includes(index++) ? 1 : 6);
    expect(await validatePetSuiteClipPackage(sample(), decode)).toMatchObject({ ok: true, report: { pixelValidation: 'passed' } });
    expect(index).toBe(11);
  });

  it.each<[string, DecodePetClipPage]>([
    ['page-decode', async () => { throw new Error('corrupt bitstream'); }],
    ['page-dimensions', async () => ({ ...decodedPage(), width: 38 })],
    ['nonempty-padding', async () => decodedPage()],
    ['empty-frame', async () => decodedPage(5)],
    ['opaque-frame', async () => ({ ...decodedPage(), rgba: decodedPage().rgba.fill(255) })],
  ])('reports pixel inspection failure %s', async (code, decode) => {
    expect(await validatePetSuiteClipPackage(sample(), decode)).toMatchObject({ ok: false, issue: { code } });
  });
});
