import { describe, expect, it } from 'vitest';
import { renderPetStage } from './pet-stage';
import { createPetState } from './pet-state';

describe('pet-stage', () => {
  it('renders a draggable stage with the pet image and idle class', () => {
    const markup = renderPetStage({
      state: createPetState(),
      idleAssetUrl: '/src/assets/pet-idle.png',
      workingAssetUrl: '/src/assets/pet-working.png',
    });

    expect(markup).toContain('data-tauri-drag-region');
    expect(markup).toContain('class="pet-stage pet--idle"');
    expect(markup).toContain('alt="Desktop pet"');
    expect(markup).toContain('class="pet-card"');
    expect(markup).toContain('class="pet-card__face pet-card__face--front"');
    expect(markup).toContain('class="pet-card__face pet-card__face--back pet-card__face--hidden"');
    expect(markup).toContain('data-tauri-drag-region="false"');
    expect(markup).toContain('src="/src/assets/pet-idle.png"');
    expect(markup).toContain('src="/src/assets/pet-working.png"');
  });

  it('renders the working class when the pet is in working mode', () => {
    const markup = renderPetStage({
      state: { mode: 'working' },
      idleAssetUrl: '/src/assets/pet-idle.png',
      workingAssetUrl: '/src/assets/pet-working.png',
    });

    expect(markup).toContain('class="pet-stage pet--working"');
    expect(markup).toContain('class="pet-card__face pet-card__face--front pet-card__face--hidden"');
  });

  it('renders the resize menu and edit controls when enabled', () => {
    const markup = renderPetStage({
      state: createPetState(),
      idleAssetUrl: '/src/assets/pet-idle.png',
      workingAssetUrl: '/src/assets/pet-working.png',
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
