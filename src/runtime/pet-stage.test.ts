// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { createPetStageVisualSnapshot, type PetVisualSlot } from '../asset-store/pet-appearance';
import { renderPetMotionLayerStack, renderPetStage, renderPetSubjectStage } from './pet-stage';

function createStageAppearancePreviewSources(
  overrides: Partial<Record<PetVisualSlot, string>> = {},
): Record<PetVisualSlot, string> {
  return {
    idle: '/src/assets/pet-idle.webp',
    working: '/src/assets/pet-working.webp',
    'rest-phone': '/src/assets/pet-rest-phone.webp',
    'rest-tiptoe': '/src/assets/pet-rest-tiptoe.webp',
    'rest-popsicle': '/src/assets/pet-rest-popsicle.webp',
    'rest-looking': '/src/assets/pet-rest-looking.webp',
    'feedback-head-pat': '/src/assets/pet-feedback-head-pat.webp',
    'feedback-shy': '/src/assets/pet-feedback-shy.webp',
    'feedback-phone-call': '/src/assets/pet-feedback-phone-call.webp',
    'feedback-thinking': '/src/assets/pet-feedback-thinking.webp',
    expression: '/src/assets/pet-expression.webp',
    'expression-singing': '/src/assets/pet-expression-singing.webp',
    'expression-crying': '/src/assets/pet-expression-crying.webp',
    'expression-angry': '/src/assets/pet-expression-angry.webp',
    'expression-happy': '/src/assets/pet-expression-happy.webp',
    'expression-sleepy': '/src/assets/pet-expression-sleepy.webp',
    'expression-smug': '/src/assets/pet-expression-smug.webp',
    'expression-confused': '/src/assets/pet-expression-confused.webp',
    ...overrides,
  };
}

function renderStageDocument(markup: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = markup;
  return root;
}

const desktopContextMenuGroups = [
  {
    label: 'Chat',
    actions: [{ id: 'open-chat', label: '打开聊天窗口' }],
  },
  {
    label: 'Pet settings',
    actions: [
      { id: 'open-settings', label: '打开控制台' },
      { id: 'toggle-low-power', label: '省电模式', checked: true },
      { id: 'resize', label: '调整大小' },
    ],
  },
  {
    label: 'Session exit',
    kind: 'danger' as const,
    actions: [
      { id: 'hide-pet', label: '隐藏桌宠' },
      { id: 'close-window', label: '关闭桌宠', destructive: true },
    ],
  },
] as const;

function expectFaceMotionLayerStack(root: HTMLElement, faceSelector: string): void {
  const face = root.querySelector(faceSelector);
  const image = face?.querySelector('.pet-image');
  const frame = face?.querySelector('[data-pet-motion-layer="frame"]');
  const bob = frame?.querySelector('[data-pet-motion-sublayer="translate-y-bob"]');
  const overshoot = bob?.querySelector('[data-pet-motion-sublayer="overshoot-bounce"]');
  const freeze = overshoot?.querySelector('[data-pet-motion-sublayer="freeze-then-release"]');
  const alert = freeze?.querySelector('[data-pet-motion-sublayer="alert-pop"]');

  expect(face, `Expected face ${faceSelector}`).not.toBeNull();
  expect(frame, `Expected frame motion layer in ${faceSelector}`).not.toBeNull();
  expect(bob, `Expected bob frame sublayer in ${faceSelector}`).not.toBeNull();
  expect(overshoot, `Expected overshoot frame sublayer in ${faceSelector}`).not.toBeNull();
  expect(freeze, `Expected freeze frame sublayer in ${faceSelector}`).not.toBeNull();
  expect(alert, `Expected alert frame sublayer in ${faceSelector}`).not.toBeNull();
  expect(
    alert?.querySelector('[data-pet-motion-layer="tilt"] [data-pet-motion-layer="scale"] [data-pet-motion-layer="mask"] .pet-image'),
  ).toBe(image);
}

describe('pet-stage', () => {
  it('exports the runtime motion layer stack for non-runtime previews', () => {
    const host = document.createElement('div');

    host.innerHTML = renderPetMotionLayerStack('<img class="pet-image" src="/pet.webp" alt="Pet" />');

    expect(host.querySelector('[data-pet-motion-layer="frame"]')).not.toBeNull();
    expect(host.querySelector('[data-pet-motion-sublayer="translate-y-bob"]')).not.toBeNull();
    expect(host.querySelector('[data-pet-motion-sublayer="overshoot-bounce"]')).not.toBeNull();
    expect(host.querySelector('[data-pet-motion-sublayer="freeze-then-release"]')).not.toBeNull();
    expect(host.querySelector('[data-pet-motion-sublayer="alert-pop"]')).not.toBeNull();
    expect(host.querySelector('[data-pet-motion-layer="tilt"]')).not.toBeNull();
    expect(host.querySelector('[data-pet-motion-layer="scale"]')).not.toBeNull();
    expect(host.querySelector('[data-pet-motion-layer="mask"]')).not.toBeNull();
    expect(host.querySelector('.pet-image')?.getAttribute('src')).toBe('/pet.webp');
  });

  it('renders the pet card inside a centered subject frame within the stage', () => {
    const markup = renderPetStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'idle',
        frontAssetSrc: '/src/assets/pet-idle.webp',
        backAssetSrc: '/src/assets/pet-working.webp',
      }),
    });

    const settingsPanelIndex = markup.indexOf('class="pet-settings-panel" hidden');
    const centralStageIndex = markup.indexOf('class="pet-central-stage"');
    const subjectFrameIndex = markup.indexOf('class="pet-subject-frame" data-pet-subject-frame');
    const petCardIndex = markup.indexOf('class="pet-card pet-card--idle pet-card--front-visible"');
    const resizeOverlayIndex = markup.indexOf('class="pet-resize-overlay"');

    expect(markup).toContain('class="pet-shell"');
    expect(markup).toContain('class="pet-stage pet--idle"');
    expect(markup).toContain('class="pet-central-stage"');
    expect(markup).toContain('class="pet-subject-frame" data-pet-subject-frame');
    expect(settingsPanelIndex).toBeGreaterThan(-1);
    expect(centralStageIndex).toBeGreaterThan(settingsPanelIndex);
    expect(subjectFrameIndex).toBeGreaterThan(centralStageIndex);
    expect(petCardIndex).toBeGreaterThan(subjectFrameIndex);
    expect(resizeOverlayIndex).toBeGreaterThan(centralStageIndex);
  });

  it('renders an embedded subject-only stage without desktop controls', () => {
    const markup = renderPetSubjectStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'idle',
        frontAssetSrc: '/src/assets/pet-idle.webp',
        backAssetSrc: '/src/assets/pet-idle.webp',
      }),
      label: '聊天内桌宠',
    });

    expect(markup).toContain('data-embedded-pet-stage');
    expect(markup).toContain('pet-stage--embedded');
    expect(markup).toContain('aria-label="聊天内桌宠"');
    expect(markup).toContain('class="pet-card__flip-layer"');
    expect(markup).toContain('src="/src/assets/pet-idle.webp"');
    expect(markup).not.toContain('pet-context-menu');
    expect(markup).not.toContain('pet-settings-panel');
    expect(markup).not.toContain('pet-resize-overlay');
    expect(markup).not.toContain('data-tauri-drag-region');
    expect(markup).not.toContain('data-action="open-chat"');
  });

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

  it('renders front and back images through the runtime motion layer stack', () => {
    const markup = renderPetStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'idle',
        frontAssetSrc: '/src/assets/custom-front.webp',
        backAssetSrc: '/src/assets/custom-back.webp',
      }),
    });
    const root = renderStageDocument(markup);

    expectFaceMotionLayerStack(root, '.pet-card__face--front');
    expectFaceMotionLayerStack(root, '.pet-card__face--back');
  });

  it('renders the grouped context menu when the menu is open outside edit mode', () => {
    const markup = renderPetStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'idle',
        frontAssetSrc: '/src/assets/pet-idle.webp',
        backAssetSrc: '/src/assets/pet-idle.webp',
      }),
      petScale: 1.25,
      contextMenuGroups: desktopContextMenuGroups,
      resizeUi: {
        isMenuOpen: true,
        menuX: 24,
        menuY: 36,
        isEditing: false,
        scaleLabel: '100%',
      },
    });

    expect(markup).toContain('class="pet-context-menu" role="menu" aria-label="Pet options" aria-orientation="vertical"');
    expect(markup).toContain('class="pet-context-menu__group" role="group" aria-label="Chat"');
    expect(markup).toContain('class="pet-context-menu__group" role="group" aria-label="Pet settings"');
    expect(markup).toContain('class="pet-context-menu__group pet-context-menu__group--danger" role="group" aria-label="Session exit"');
    expect(markup).toContain('聊天');
    expect(markup).toContain('打开控制台');
    expect(markup).toContain('role="menuitemcheckbox" type="button" data-action="toggle-low-power" aria-checked="true" data-checked="true"');
    expect(markup).toContain('省电模式');
    expect(markup).not.toContain('AI 设置');
    expect(markup).toContain('调整大小');
    expect(markup).toContain('隐藏桌宠');
    expect(markup).toContain('关闭桌宠');
    expect(markup).not.toContain('桌宠实验室');
    expect(markup).not.toContain('data-action="open-lab"');
    expect(markup.match(/pet-context-menu__separator/g)).toHaveLength(2);
    expect(markup.indexOf('data-action="open-chat"')).toBeLessThan(markup.indexOf('data-action="open-settings"'));
    expect(markup).not.toContain('data-action="open-ai-settings"');
    expect(markup.indexOf('data-action="open-settings"')).toBeLessThan(markup.indexOf('data-action="toggle-low-power"'));
    expect(markup.indexOf('data-action="toggle-low-power"')).toBeLessThan(markup.indexOf('data-action="resize"'));
    expect(markup.indexOf('data-action="resize"')).toBeLessThan(markup.indexOf('data-action="hide-pet"'));
    expect(markup.indexOf('data-action="hide-pet"')).toBeLessThan(markup.indexOf('data-action="close-window"'));
    expect(markup).not.toContain('class="pet-context-menu" role="menu" aria-label="Pet options" aria-orientation="vertical" hidden');
  });

  it('renders the updated edit controls without showing the menu during edit mode', () => {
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
        scaleLabel: '125%',
      },
    });

    const visualFrameIndex = markup.indexOf('class="pet-visual-frame"');
    const resizeActionsIndex = markup.indexOf('class="pet-resize-actions"');
    const scaleLabelIndex = markup.indexOf('class="pet-resize-scale-label"');

    expect(markup).toContain('class="pet-context-menu" role="menu" aria-label="Pet options" aria-orientation="vertical" hidden');
    expect(markup).toContain('pet-resize-scale-label');
    expect(markup).toContain('data-resize-scale-label');
    expect(markup).toContain('title="双击输入目标大小"');
    expect(markup).toContain('data-resize-scale-label-value role="textbox" aria-label="目标大小百分比" contenteditable="false">125%</span>');
    expect(markup).not.toContain('class="pet-resize-controls"');
    expect(markup).not.toContain('data-resize-slider');
    expect(markup).toContain('pet-resize-actions');
    expect(markup).toContain('pet-visual-frame');
    expect(scaleLabelIndex).toBeGreaterThan(resizeActionsIndex);
    expect(markup).toContain('保存');
    expect(markup).toContain('取消');
    expect(markup).toContain('data-resize-corner="top-left"');
    expect(markup).toContain('data-resize-corner="top-right"');
    expect(markup).toContain('data-resize-corner="bottom-left"');
    expect(markup).toContain('data-resize-corner="bottom-right"');
    expect(markup).toContain('class="pet-resize-overlay" data-tauri-drag-region="false"');
    expect(markup).toContain('class="pet-visual-frame" data-tauri-drag-region="false"');
    expect(markup).toContain('data-resize-corner="top-left" data-tauri-drag-region="false"');
    expect(markup).toContain('data-action="save-resize" data-tauri-drag-region="false"');
    expect(markup).toContain('data-action="cancel-resize" data-tauri-drag-region="false"');
    expect(markup).toContain('--pet-scale: 1.25');
    expect(visualFrameIndex).toBeGreaterThan(-1);
    expect(resizeActionsIndex).toBeGreaterThan(visualFrameIndex);
    expect(scaleLabelIndex).toBeGreaterThan(resizeActionsIndex);
  });

  it('keeps the embedded settings panel focused on rest controls and assets without divider controls', () => {
    const markup = renderPetStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'idle',
        frontAssetSrc: '/src/assets/pet-idle.webp',
        backAssetSrc: '/src/assets/pet-working.webp',
      }),
      settingsUi: {
        isOpen: true,
        idleRestDelayMs: 20_000,
        restDurationMs: 5_000,
        performancePowerMode: 'low-power',
        appearancePreviewSources: createStageAppearancePreviewSources(),
        customizedSlots: {},
      },
    });

    const restIndex = markup.indexOf('<h3>摸鱼节奏</h3>');
    const dividerIndex = markup.indexOf('<h3>分割线调整</h3>');
    const assetsIndex = markup.indexOf('<h3>角色素材</h3>');

    expect(restIndex).toBeGreaterThan(-1);
    expect(dividerIndex).toBe(-1);
    expect(assetsIndex).toBeGreaterThan(restIndex);
    expect(markup).not.toContain('data-setting="divider-percent"');
    expect(markup).not.toContain('data-setting-output="divider-head"');
    expect(markup).not.toContain('data-setting-output="divider-body"');
    expect(markup).not.toContain('头部区域：35%');
    expect(markup).not.toContain('其他区域：65%');
    expect(markup).not.toContain('当前仅保存本地设置');
    expect(markup).toContain('data-setting="performance-power-mode"');
    expect(markup).toContain('value="low-power" checked');
    expect(markup).toContain('data-settings-preview="expression"');
    expect(markup).toContain('data-settings-input="expression"');
    expect(markup).toContain('data-settings-status="expression"');
    expect(markup).toContain('data-slot="expression"');
    expect(markup).toContain('data-settings-preview="expression-singing"');
    expect(markup).toContain('data-settings-preview="expression-crying"');
    expect(markup).toContain('data-settings-preview="expression-angry"');
    expect(markup).not.toContain('data-settings-preview="expression-angry-2"');
    expect(markup).toContain('表情');
  });

  it('renders blank settings asset previews without an empty image src', () => {
    const markup = renderPetStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'idle',
        frontAssetSrc: '/src/assets/pet-idle.webp',
        backAssetSrc: '/src/assets/pet-working.webp',
      }),
      settingsUi: {
        isOpen: true,
        idleRestDelayMs: 20_000,
        restDurationMs: 5_000,
        performancePowerMode: 'default',
        appearancePreviewSources: createStageAppearancePreviewSources({
          expression: '',
        }),
        customizedSlots: {},
      },
    });
    const root = renderStageDocument(markup);
    const expressionPreview = root.querySelector<HTMLImageElement>(
      'img[data-settings-preview="expression"]',
    );
    const emptyPreview = root.querySelector<HTMLElement>(
      '[data-settings-empty-preview="expression"]',
    );

    expect(expressionPreview).not.toBeNull();
    expect(expressionPreview?.hasAttribute('src')).toBe(false);
    expect(expressionPreview?.hidden).toBe(true);
    expect(emptyPreview).not.toBeNull();
    expect(emptyPreview?.hidden).toBe(false);
    expect(emptyPreview?.textContent).toContain('未配置素材');
  });

  it('keeps the resize overlay hidden when edit mode is off', () => {
    const markup = renderPetStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'idle',
        frontAssetSrc: '/src/assets/pet-idle.webp',
        backAssetSrc: '/src/assets/pet-idle.webp',
      }),
      resizeUi: {
        isMenuOpen: false,
        menuX: 0,
        menuY: 0,
        isEditing: false,
        scaleLabel: '100%',
      },
    });

    expect(markup).toContain('<div class="pet-resize-overlay" data-tauri-drag-region="false" hidden>');
    expect(markup).toContain('pet-resize-scale-label');
    expect(markup).toContain('data-resize-scale-label title="双击输入目标大小" hidden');
  });
});
