import { describe, expect, it } from 'vitest';
import { renderPetStage } from './pet-stage';
import { createPetState } from './pet-state';

describe('pet-stage', () => {
  it('renders a draggable stage with the pet image and idle class', () => {
    const markup = renderPetStage({
      state: createPetState(),
      idleAssetUrl: '/src/assets/pet-idle.webp',
      workingAssetUrl: '/src/assets/pet-working.webp',
      restPhoneAssetUrl: '/src/assets/pet-rest-phone.webp',
      restTiptoeAssetUrl: '/src/assets/pet-rest-tiptoe.webp',
    });

    expect(markup).toContain('data-tauri-drag-region');
    expect(markup).toContain('class="pet-stage pet--idle"');
    expect(markup).toContain('alt="Desktop pet"');
    expect(markup).toContain('class="pet-card pet-card--idle pet-card--front-visible"');
    expect(markup).toContain('data-tauri-drag-region="false"');
    expect(markup).toContain('class="pet-card__flip-layer"');
    expect(markup).toContain('class="pet-card__face pet-card__face--front pet-card__face--idle"');
    expect(markup).toContain('class="pet-card__face pet-card__face--back pet-card__face--working"');
    expect(markup).not.toContain('pet-card--flipping');
    expect(markup).not.toContain('pet-card--flipping-to-working');
    expect(markup).not.toContain('pet-card--flipping-to-idle');
    expect(markup).toContain('src="/src/assets/pet-idle.webp"');
    expect(markup).toContain('src="/src/assets/pet-working.webp"');
  });

  it('renders the working class with the same flip layer when the pet is in working mode', () => {
    const markup = renderPetStage({
      state: { mode: 'working' },
      idleAssetUrl: '/src/assets/pet-idle.webp',
      workingAssetUrl: '/src/assets/pet-working.webp',
      restPhoneAssetUrl: '/src/assets/pet-rest-phone.webp',
      restTiptoeAssetUrl: '/src/assets/pet-rest-tiptoe.webp',
    });

    expect(markup).toContain('class="pet-stage pet--working"');
    expect(markup).toContain('class="pet-card__flip-layer"');
    expect(markup).toContain('class="pet-card pet-card--working pet-card--front-visible"');
    expect(markup).toContain('class="pet-card__face pet-card__face--front pet-card__face--idle"');
    expect(markup).toContain('class="pet-card__face pet-card__face--back pet-card__face--working"');
    expect(markup).not.toContain('pet-card--flipping');
    expect(markup).not.toContain('pet-card--flipping-to-working');
    expect(markup).not.toContain('pet-card--flipping-to-idle');
    expect(markup).toContain('src="/src/assets/pet-idle.webp"');
    expect(markup).toContain('src="/src/assets/pet-working.webp"');
  });

  it('renders the rest-phone asset on the shared flip layer when the mode is rest-phone', () => {
    const markup = renderPetStage({
      state: { mode: 'rest-phone' },
      idleAssetUrl: '/src/assets/pet-idle.webp',
      workingAssetUrl: '/src/assets/pet-working.webp',
      restPhoneAssetUrl: '/src/assets/pet-rest-phone.webp',
      restTiptoeAssetUrl: '/src/assets/pet-rest-tiptoe.webp',
    });

    expect(markup).toContain('class="pet-stage pet--rest-phone"');
    expect(markup).toContain('src="/src/assets/pet-rest-phone.webp"');
    expect(markup).toContain('class="pet-card__flip-layer"');
    expect(markup).toContain('class="pet-card__face pet-card__face--front pet-card__face--idle"');
    expect(markup).toContain('class="pet-card__face pet-card__face--back pet-card__face--working"');
  });

  it('renders the rest-tiptoe asset on the shared flip layer when the mode is rest-tiptoe', () => {
    const markup = renderPetStage({
      state: { mode: 'rest-tiptoe' },
      idleAssetUrl: '/src/assets/pet-idle.webp',
      workingAssetUrl: '/src/assets/pet-working.webp',
      restPhoneAssetUrl: '/src/assets/pet-rest-phone.webp',
      restTiptoeAssetUrl: '/src/assets/pet-rest-tiptoe.webp',
    });

    expect(markup).toContain('class="pet-stage pet--rest-tiptoe"');
    expect(markup).toContain('src="/src/assets/pet-rest-tiptoe.webp"');
    expect(markup).toContain('class="pet-card__flip-layer"');
    expect(markup).toContain('class="pet-card__face pet-card__face--front pet-card__face--idle"');
    expect(markup).toContain('class="pet-card__face pet-card__face--back pet-card__face--working"');
  });

  it('renders the resize menu and edit controls when enabled', () => {
    const markup = renderPetStage({
      state: createPetState(),
      idleAssetUrl: '/src/assets/pet-idle.webp',
      workingAssetUrl: '/src/assets/pet-working.webp',
      restPhoneAssetUrl: '/src/assets/pet-rest-phone.webp',
      restTiptoeAssetUrl: '/src/assets/pet-rest-tiptoe.webp',
      petScale: 1.25,
      resizeUi: {
        isMenuOpen: true,
        menuX: 24,
        menuY: 36,
        isEditing: true,
      },
    });

    expect(markup).toContain('调整大小');
    expect(markup).toContain('关闭桌宠');
    expect(markup).toContain('保存');
    expect(markup).toContain('取消');
    expect(markup).toContain('data-resize-corner="top-left"');
    expect(markup).toContain('data-resize-corner="top-right"');
    expect(markup).toContain('data-resize-corner="bottom-left"');
    expect(markup).toContain('data-resize-corner="bottom-right"');
    expect(markup).toContain('--pet-scale: 1.25');
  });
});
