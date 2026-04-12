import { describe, expect, it } from 'vitest';
import { renderPetStage } from './pet-stage';
import { createPetState } from './pet-state';

describe('pet-stage', () => {
  it('renders a draggable stage with the pet image and idle class', () => {
    const markup = renderPetStage({
      state: createPetState(),
      assetUrl: '/src/assets/pet-idle.png',
    });

    expect(markup).toContain('data-tauri-drag-region');
    expect(markup).toContain('class="pet-stage pet--idle"');
    expect(markup).toContain('alt="Desktop pet"');
  });
});
