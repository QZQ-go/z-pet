import { strToU8 } from 'fflate';
import {
  createFixtureActionGroup,
  createFixtureActionRoute,
  createPetSuitePackageManifestFixture,
  createSingleMaterial,
} from './pet-suite-package-manifest-fixture';
import type { PetSuitePackageSourceEntries } from './pet-suite-package-source';

// Original 13×15 pixel cat, encoded once with libwebp lossless. Each 39×30 sheet
// is 3×2. The *End sheets contain one frame and five fully transparent cells.
// Non-byte-aligned cells, reusable poses and repeated page content are intentional.
const sprites = {
  idle: 'UklGRmYAAABXRUJQVlA4TFoAAAAvDIADECdAmG2cm8X+kziCI8w2GsFk9j+1UyfSts2NjY2ffv4DUO/nyxRYQ5Ikqz4aYQk2FmEA9ih/qXciRPR/AnicMAGDgQp10QrTK7Mt23rh6Mr0+heX8Ag=',
  sleepy: 'UklGRmYAAABXRUJQVlA4TFoAAAAvDIADECdAmG2cm8X+kziCI8w2GsFk9j+1UyfSts2NjY2ffv4DUO/nyxQUtW0k5VEIg2C1EAbAHuVPak8IEf2fAI4NGmBhQYpc7BTNKy26o9O80lzLl/XEIo4=',
  present: 'UklGRooAAABXRUJQVlA4TH0AAAAvDIADEEegJgASBlIQBEcC+0fx9rIGkQCEBdbI1lhpgFvUQpIEbbbZAhzGD3tCh3MI8x8A7L/lVPMf3BlLky4LbGLbinO7LwUBiMBAooF259Wpgu9NQ0T/J4BjggTIkEE04iJFI2kluSJXLsLzSqTQ8uK995X0z2/qxGIcAQA=',
  yawnPage: 'UklGRqYAAABXRUJQVlA4TJkAAAAvJkAHECdAmG2cm8X+kziCI8w2GsFk9j+1UyfSts2NjY2ffv4DUO/nyxQYtZHkqB9D4AKC1UE4ABuKP6jNF98R/Vfgto2SHcPwF5oTX+1kknX0YWXnkafVp9PKzqe8q/UVoAJSRx9FRBFr9Pk9sAexwGK1vgGdgcNVGxexRp8HLgDzwDSq9Mn39c3Jr9RoMDTM1egeoOFVNRIA',
  yawnEnd: 'UklGRmwAAABXRUJQVlA4TF8AAAAvJkAHECdAmG2cm8X+kziCI8w2GsFk9j+1UyfSts2NjY2ffv4DUO/nyxRYRZLUagkSUEAhAQFp/JuCl+NnRP8nQPsWqWzDC78pe+UdYFth3BQqoZ6CFGHbeCca/KbfFwA=',
  giftPage: 'UklGRgYBAABXRUJQVlA4TPoAAAAvJkAHEEegJgASBlIQBEcC+0fx9rIGkQCEBdbI1lhpgFvUQpIEbbbZAhzGD3tCh3MI8x8A7L/lVPMf3BlLky4LTmPbVp3rbgMhzQWg5wY+lBD7ecdG5df9+HcQ0X9GbttGUk5tZzSLfiFpUzkrUREN+FC7qpAK3ycftatqMCvXZwEHGAI+7Ah21PNVh4ZDI6xhra4vFcoc5EHeo9XD8VVQOyyxOL7qaKaVqzWp56v+429EGFfjV11fImJRqSy+b8LEenimaA9USOihEu3hmaI9AJjY49YFeWe9Xbwzu3hnORhmEPj3764Gt4f/711dWo9pAIQauT6AxEYC',
  giftEnd: 'UklGRogAAABXRUJQVlA4THwAAAAvJkAHED+gppEU6FyckAcc4N8JNRU2FLVtA/V6D80gDeXIVU0AJAwfHYiBK6y9zGGE+Q8Atl9rfPmOyemhuwU2jSQ5mmihHIGlcBgu9pPfW/7y/j+M6P8EwAMemymgbHICtwO5zXO6yURr4ilUVdOmYawjL8PpGTCRTb8v',
};

export function createPetSuiteClipPackageFixture(version: 3 | 4 = 4): PetSuitePackageSourceEntries {
  const entries: PetSuitePackageSourceEntries = {};
  const assets: Record<string, { path: string; mime: 'image/webp'; size: number }> = {};
  function addImage(id: string, sprite: keyof typeof sprites) {
    const path = `assets/${id}.webp`;
    const bytes = Uint8Array.from(atob(sprites[sprite]), (char) => char.charCodeAt(0));
    entries[path] = bytes;
    assets[id] = { path, mime: 'image/webp', size: bytes.byteLength };
    return id;
  }
  const portraits = ['idle', 'sleepy', 'present'] as const;
  for (const id of portraits) addImage(id, id);
  const ref = (assetId: string) => ({ type: 'package' as const, assetId });
  const material = (id: string, assetId: string, clip?: string) => ({
    ...createSingleMaterial(ref(assetId), { id }),
    ...(version === 4 && clip ? { clipRef: { id: clip, enabled: true } } : {}),
  });
  const activity = createFixtureActionGroup({
    id: 'break', stateGroupId: 'free-activity', slotRef: 'free-activity', returnTarget: 'idle',
    materials: [
      material('yawn', 'sleepy', 'yawn'),
      material('open-gift', 'present', 'gift'),
      material('hold-gift', 'present'),
    ],
  });
  activity.behavior.trigger.triggerRef = 'scheduler.free-activity';
  const base = createPetSuitePackageManifestFixture({
    metadata: { id: 'pixel-cat', name: '小橘', version: '1.0.0' }, assets,
    appearanceRefs: { idle: ref('idle') },
    actionGroups: { version: 2, groups: [
      createFixtureActionGroup({
        id: 'idle', stateGroupId: 'idle', slotRef: 'idle', returnTarget: 'idle',
        materials: [material('idle', 'idle')],
      }), activity,
    ] },
    actionRoutes: { version: 1, routes: [
      createFixtureActionRoute('scheduler.free-activity',
        { type: 'pool', actionGroupIds: ['break'], policy: 'shuffle-bag', avoidImmediateRepeat: true }, 'idle'),
      createFixtureActionRoute('pet-click.body', { type: 'single', actionGroupId: 'break' }, 'previous'),
    ] },
    galleryItems: portraits.map(id => ({ id, name: id, assetRef: ref(id), originalImageName: id + '.webp' })),
    knowledgeSkill: { schemaVersion: 1, kind: 'lore', text: '小橘把礼物盒收藏在窗台下。' },
  });
  base.suite.aiPersona = {
    schemaVersion: 1, identity: { name: '小橘' }, soul: { personality: '喜欢拆礼物。' }, speechStyle: { tone: '轻快' },
  };
  // The idle alpha bounds span rows [1, 14). Match the calibrated 400 px
  // visible height on a 440 px stage, including the two transparent rows.
  const frame = { width: 13, height: 15, fps: 24, columns: 3, rows: 2, alignment: { centerX: 6.5, baselineY: 14, scale: 400 * 15 / (440 * 13) } };
  const clips = version === 4 ? {
    yawn: {
      ...frame, kind: 'idle', frameCount: 49,
      idleSha256: '41f92669fcce4650fd7dc1d7822b6338a6c4236481f2b5a713175380d448c12d',
      pages: Array.from({ length: 9 }, (_, i) => addImage('yawn-' + i, i === 8 ? 'yawnEnd' : 'yawnPage')),
    },
    gift: {
      ...frame, kind: 'flip', frameCount: 7, pages: [addImage('gift-0', 'giftPage'), addImage('gift-1', 'giftEnd')],
    },
  } : undefined;
  entries['manifest.json'] = strToU8(JSON.stringify({ ...base, version, suite: { ...base.suite, clips } }));
  return entries;
}
