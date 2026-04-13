// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { mountPetApp } from './pet-app';

describe('pet-app', () => {
  it('toggles the mounted stage class in place when the pet card is clicked', () => {
    const root = document.createElement('div');

    mountPetApp(root, {
      idleAssetUrl: '/src/assets/pet-idle.png',
      workingAssetUrl: '/src/assets/pet-working.png',
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    const card = root.querySelector<HTMLElement>('.pet-card');
    const frontFace = root.querySelector<HTMLElement>('.pet-card__face--front');
    const backFace = root.querySelector<HTMLElement>('.pet-card__face--back');

    expect(stage?.className).toBe('pet-stage pet--idle');
    expect(frontFace?.classList.contains('pet-card__face--hidden')).toBe(false);
    expect(backFace?.classList.contains('pet-card__face--hidden')).toBe(true);

    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(root.querySelector('.pet-stage')).toBe(stage);
    expect(stage?.className).toBe('pet-stage pet--working');
    expect(frontFace?.classList.contains('pet-card__face--hidden')).toBe(true);
    expect(backFace?.classList.contains('pet-card__face--hidden')).toBe(false);

    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(stage?.className).toBe('pet-stage pet--idle');
    expect(frontFace?.classList.contains('pet-card__face--hidden')).toBe(false);
    expect(backFace?.classList.contains('pet-card__face--hidden')).toBe(true);
  });
});
