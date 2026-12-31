import { vi } from 'vitest';

// Metadata and backup round trips still validate each clip's real WebP pixels.
// The full template round trip lives in pet-suite-package-export.test.ts.
vi.mock('./pet-system-suite-clips', async importOriginal => {
  const { createSystemSuiteClips } = await importOriginal<typeof import('./pet-system-suite-clips')>();
  return {
    createSystemSuiteClips() {
      const clips = createSystemSuiteClips();
      for (const clip of Object.values(clips)) {
        clip.frameCount = clip.columns * clip.rows;
        clip.pages = clip.pages.slice(0, 1);
      }
      return clips;
    },
  };
});

vi.mock('./pet-system-suite-template', async importOriginal => {
  const module = await importOriginal<typeof import('./pet-system-suite-template')>();
  return { ...module, createBuiltinPetSuite() {
    const suite = module.createBuiltinPetSuite();
    for (const group of suite.actionGroupsV2?.groups ?? []) {
      // Fit each sequence, including its intra-sentence points, in six frames.
      for (const entry of [...(group.lines ?? []), ...(group.descriptions ?? [])]) {
        if (!('cues' in entry)) continue;
        const times: { atMs: number }[] = [];
        for (const cue of entry.cues) {
          times.push(cue);
          if ('revealPoints' in cue && cue.revealPoints) times.push(...cue.revealPoints);
        }
        times.forEach((item, index) => { item.atMs = Math.floor(200 * (index + 1) / (times.length + 1)); });
      }
    }
    return suite;
  } };
});
