import type { PetSuiteClip } from './pet-suite-model';

// Hash of the original idle file. A different drawing must not silently inherit
// its transitions. The 20px top/bottom margins leave 572px of visible height.
const IDLE_SHA256 = '76bfb22d019290f15e06b489625e405339555c09464a7eac5b4b9a851a627365';

function bundledClip(id: string, kind: PetSuiteClip['kind'], frameCount = 120): PetSuiteClip {
  return {
    kind, width: 458, height: 612, fps: 24, frameCount, columns: 3, rows: 2,
    alignment: { centerX: 229.5, baselineY: 592, scale: (400 / 440) * (612 / 572) },
    ...(kind === 'idle' ? { idleSha256: IDLE_SHA256 } : {}),
    pages: Array.from({ length: Math.ceil(frameCount / 6) }, (_, page) => ({
      type: 'system', assetId: `motion/${id}/pet-${String(page).padStart(2, '0')}.webp`,
    })),
  };
}

/** The app supplies these bindings for the reserved Xiao Z identity. */
export function createSystemSuiteClips(): Record<string, PetSuiteClip> {
  return {
    'head-pat': bundledClip('head-pat', 'idle', 60),
    sleep: bundledClip('sleep', 'idle'),
    stretch: bundledClip('stretch', 'idle'),
    // The full five seconds end on the small shiver.
    ice: { ...bundledClip('ice', 'flip', 120), entryIdleSha256: IDLE_SHA256 },
    look: bundledClip('look', 'idle'),
    phone: { ...bundledClip('phone', 'flip', 240), entryIdleSha256: IDLE_SHA256 },
    butterfly: { ...bundledClip('butterfly', 'flip', 240), entryIdleSha256: IDLE_SHA256 },
  };
}
