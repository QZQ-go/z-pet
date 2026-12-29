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
