import { describe, expect, it } from 'vitest';
import { createPetStageVisualSnapshot } from './pet-appearance';
import { renderPetStage } from './pet-stage';

describe('pet-stage', () => {
  it('renders a draggable stage with the provided idle snapshot', () => {
    const markup = renderPetStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'idle',
        frontAssetSrc: '/src/assets/pet-idle.webp',
        backAssetSrc: '/src/assets/pet-idle.webp',
      }),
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
  });

  it('renders the working class with the provided working snapshot', () => {
    const markup = renderPetStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'working',
        frontAssetSrc: '/src/assets/pet-working.webp',
        backAssetSrc: '/src/assets/pet-working.webp',
      }),
    });

    expect(markup).toContain('class="pet-stage pet--working"');
    expect(markup).toContain('class="pet-card__flip-layer"');
    expect(markup).toContain('class="pet-card pet-card--working pet-card--front-visible"');
    expect(markup).toContain('class="pet-card__face pet-card__face--front pet-card__face--idle"');
    expect(markup).toContain('class="pet-card__face pet-card__face--back pet-card__face--working"');
    expect(markup).not.toContain('pet-card--flipping');
    expect(markup).not.toContain('pet-card--flipping-to-working');
    expect(markup).not.toContain('pet-card--flipping-to-idle');
    expect(markup).toContain('src="/src/assets/pet-working.webp"');
  });

  it('renders the front and back image URLs exactly as provided by the snapshot', () => {
    const markup = renderPetStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'rest-tiptoe',
        frontAssetSrc: '/src/assets/custom-front.webp',
        backAssetSrc: '/src/assets/custom-back.webp',
      }),
    });

    expect(markup).toContain('class="pet-stage pet--rest-tiptoe"');
    expect(markup).toContain('src="/src/assets/custom-front.webp"');
    expect(markup).toContain('src="/src/assets/custom-back.webp"');
    expect(markup).toContain('class="pet-card__flip-layer"');
    expect(markup).toContain('class="pet-card__face pet-card__face--front pet-card__face--idle"');
    expect(markup).toContain('class="pet-card__face pet-card__face--back pet-card__face--working"');
  });

  it('renders the resize menu and edit controls when enabled', () => {
    const markup = renderPetStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'idle',
        frontAssetSrc: '/src/assets/pet-idle.webp',
        backAssetSrc: '/src/assets/pet-idle.webp',
      }),
      petScale: 1.25,
      resizeUi: {
        isMenuOpen: true,
        menuX: 24,
        menuY: 36,
        isEditing: true,
      },
    });

    expect(markup).toContain('设置');
    expect(markup).toContain('调整大小');
    expect(markup).toContain('关闭桌宠');
    expect(markup).toContain('pet-context-menu__separator');
    expect(markup).toContain('保存');
    expect(markup).toContain('取消');
    expect(markup).toContain('data-resize-corner="top-left"');
    expect(markup).toContain('data-resize-corner="top-right"');
    expect(markup).toContain('data-resize-corner="bottom-left"');
    expect(markup).toContain('data-resize-corner="bottom-right"');
    expect(markup).toContain('--pet-scale: 1.25');
  });
});
