import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createPetStageVisualSnapshot } from './asset-store/pet-appearance';
import { renderPetStage } from './runtime/pet-stage';

const styles = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

describe('pet layout contract', () => {
  it('renders explicit subject-frame dimensions alongside the current scale', () => {
    const markup = renderPetStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'idle',
        frontAssetSrc: '/src/assets/pet-idle.webp',
        backAssetSrc: '/src/assets/pet-idle.webp',
      }),
      petScale: 0.5,
    });

    expect(markup).toContain('--pet-scale: 0.5;');
    expect(markup).toContain('--pet-subject-frame-width: 160px;');
    expect(markup).toContain('--pet-subject-frame-height: 220px;');
  });

  it('anchors the stage and subject frame to explicit frame dimensions when provided', () => {
    expect(styles).toMatch(/\.pet-stage\s*{[^}]*width:\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\);[^}]*height:\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\);/);
    expect(styles).toMatch(/\.pet-subject-frame\s*{[^}]*position:\s*relative;[^}]*width:\s*var\(--pet-subject-frame-width,\s*var\(--pet-stage-width\)\);[^}]*height:\s*var\(--pet-subject-frame-height,\s*var\(--pet-stage-height\)\);/);
  });
});
