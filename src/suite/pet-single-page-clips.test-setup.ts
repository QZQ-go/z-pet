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
  const template = module.DEFAULT_SYSTEM_SUITE_TEMPLATE;
  const createWorkingSuite = template.createWorkingSuite.bind(template);
  vi.spyOn(template, 'createWorkingSuite').mockImplementation((overrides) => {
    const suite = createWorkingSuite(overrides);
    for (const group of suite.actionGroupsV2?.groups ?? []) {
      // These fixtures use only the first six frames of each clip. Assign
      // separate, in-bounds cue times for testing their metadata round trips.
      for (const entry of [...(group.lines ?? []), ...(group.descriptions ?? [])]) {
        if ('cues' in entry) {
          const cues = entry.cues;
          cues.forEach((cue, index) => { cue.atMs = Math.floor(200 * (index + 1) / (cues.length + 1)); });
        }
      }
    }
    return suite;
  });
  return module;
});
