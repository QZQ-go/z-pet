// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { createPetStageVisualSnapshot } from '../asset-store/pet-appearance';
import { renderPetMotionLayerStack, renderPetStage, renderPetSubjectStage } from './pet-stage';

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
      contextMenuGroups: desktopContextMenuGroups,
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'idle',
        frontAssetSrc: '/src/assets/pet-idle.webp',
        backAssetSrc: '/src/assets/pet-working.webp',
      }),
    });

    const centralStageIndex = markup.indexOf('class="pet-central-stage"');
    const subjectFrameIndex = markup.indexOf('class="pet-subject-frame" data-pet-subject-frame');
    const petCardIndex = markup.indexOf('class="pet-card pet-card--idle pet-card--front-visible"');
    const resizeOverlayIndex = markup.indexOf('class="pet-resize-overlay"');

    expect(markup).toContain('class="pet-shell"');
    expect(markup).toContain('class="pet-stage pet--idle"');
    expect(markup).toContain('class="pet-hover-actions"');
    expect(markup).toContain('data-action="open-quick-input"');
    expect(markup.match(/data-action="open-chat"/g)?.length).toBe(1);
    expect(markup).toContain('class="pet-central-stage"');
    expect(markup).toContain('class="pet-subject-frame" data-pet-subject-frame');
    expect(markup).not.toContain('pet-settings-panel');
    expect(centralStageIndex).toBeGreaterThan(-1);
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
        mode: 'free-activity',
        frontAssetSrc: '/src/assets/custom-front.webp',
        backAssetSrc: '/src/assets/custom-back.webp',
      }),
    });

    expect(markup).toContain('class="pet-stage pet--free-activity"');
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
    expect(markup).toContain('data-pet-overlay-hit="controls"');
    expect(markup).toContain('class="pet-context-menu__group" role="group" aria-label="Chat"');
    expect(markup).toContain('class="pet-context-menu__group" role="group" aria-label="Pet settings"');
    expect(markup).toContain('class="pet-context-menu__group pet-context-menu__group--danger" role="group" aria-label="Session exit"');
    const menu = renderStageDocument(markup).querySelector<HTMLElement>('[role="menu"][data-pet-overlay-hit="controls"]')!;
    expect(menu.hidden).toBe(false);
    expect(Array.from(menu.querySelectorAll<HTMLElement>('[role="group"]')).map(group => group.getAttribute('aria-label')))
      .toEqual(desktopContextMenuGroups.map(group => group.label));
    expect(menu.querySelectorAll('[role="separator"]')).toHaveLength(2);
    const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'));
    const actions = desktopContextMenuGroups.flatMap(group => [...group.actions]);
    expect(buttons.map(button => button.dataset.action)).toEqual(actions.map(action => action.id));
    buttons.forEach((button, index) => {
      const { label } = actions[index];
      expect(button.textContent).toBe(label);
      expect(button.getAttribute('aria-label')).toBe(label);
      expect(button.title).toBe(label);
      expect(button.tabIndex).toBe(-1);
      expect(button.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    });
    expect(buttons.filter(button => button.dataset.destructive).map(button => button.dataset.action)).toEqual(['close-window']);
  });

  it('preserves checked menu item semantics alongside its icon and accessible label', () => {
    const markup = renderPetStage({
      visualSnapshot: createPetStageVisualSnapshot({
        mode: 'idle',
        frontAssetSrc: '/src/assets/pet-idle.webp',
        backAssetSrc: '/src/assets/pet-working.webp',
      }),
      contextMenuGroups: [{
        label: 'Options',
        actions: [{ id: 'toggle-option', label: '开启选项', checked: true }],
      }],
      resizeUi: {
        isMenuOpen: true,
        menuX: 24,
        menuY: 36,
        isEditing: false,
        scaleLabel: '100%',
      },
    });
    const action = renderStageDocument(markup).querySelector<HTMLButtonElement>('[data-action="toggle-option"]')!;

    expect(action.getAttribute('role')).toBe('menuitemcheckbox');
    expect(action.getAttribute('aria-checked')).toBe('true');
    expect(action.getAttribute('data-checked')).toBe('true');
    expect(action.textContent).toBe('开启选项');
    expect(action.getAttribute('aria-label')).toBe('开启选项');
    expect(action.title).toBe('开启选项');
    expect(action.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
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
