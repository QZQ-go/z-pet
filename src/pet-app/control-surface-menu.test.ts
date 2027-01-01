// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  fitPetOverlayInWindow,
  layoutFirstMeetingMenu,
  readMenuVisualBounds,
  resolvePetContextControlsLayout,
} from './control-surface-menu';
import { resolvePetLayoutContract } from './layout';

describe('desktop pet context controls layout', () => {
  it('reserves the first meeting labels without moving the buttons and collapses them near an edge', () => {
    const pet = { x: 160, y: 80, width: 240, height: 360 };
    const work = { x: 0, y: 0, width: 560, height: 420 };
    const normal = resolvePetContextControlsLayout(pet, work, 5);
    const { controls, side, compact } = layoutFirstMeetingMenu(normal, work);
    expect(side).toBe('left');
    expect(compact).toBe(false);
    expect(controls.position.x).toBeLessThan(normal.position.x);
    expect(controls.offsets.map(({ x }) => x + controls.position.x))
      .toEqual(normal.offsets.map(({ x }) => x + normal.position.x));
    const nearEdge = resolvePetContextControlsLayout({ ...pet, x: 92 }, work, 5);
    expect(layoutFirstMeetingMenu(nearEdge, work)).toEqual({ controls: nearEdge, side: 'right', compact: true });
  });

  it('places a balanced pair of control rails outside the calibrated silhouette', () => {
    const layout = resolvePetContextControlsLayout(
      { x: 80, y: 100, width: 242, height: 400 },
      { x: -300, y: -100, width: 1920, height: 1080 },
      5,
    );

    expect(layout.buttonSize).toBe(40);
    expect(layout.offsets).toHaveLength(5);
    const positions = layout.offsets.map(({ x, y }) => ({
      x: layout.position.x + x,
      y: layout.position.y + y,
    }));
    expect(positions.slice(0, 3).every(({ x }) => x + layout.buttonSize <= 80)).toBe(true);
    expect(positions.slice(3).every(({ x }) => x >= 322)).toBe(true);
    expect(new Set(positions.map(({ x }) => x)).size).toBe(2);
    expect(positions.every(({ y }) => y >= -82 && y + layout.buttonSize <= 962)).toBe(true);
    expect(layout.offsets.map(point => point.order)).toEqual([0, 1, 2, 0, 1]);
    expect(layout.offsets.map(point => Math.sign(point.from.x))).toEqual([1, 1, 1, -1, -1]);
  });

  it('folds towards the pet after switching to a single column or a horizontal row', () => {
    const pet = { x: 10, y: 20, width: 300, height: 340 };
    const column = resolvePetContextControlsLayout(pet, { x: 0, y: 0, width: 500, height: 500 }, 5);
    expect(column.offsets.every(({ from }) => from.x < 0 && from.y === 0)).toBe(true);
    expect(column.offsets.map(point => point.order)).toEqual([0, 1, 2, 3, 4]);

    const row = resolvePetContextControlsLayout(pet, { x: 0, y: 0, width: 320, height: 500 }, 5);
    expect(row.offsets.every(({ from }) => from.y < 0 && from.x === 0)).toBe(true);
    expect(row.offsets.map(point => point.order)).toEqual([0, 1, 2, 3, 4]);
  });

  it('anchors from the measured sprite silhouette inside the subject frame', () => {
    const stage = document.createElement('div');
    stage.className = 'pet-stage';
    stage.style.cssText = '--pet-visual-left-px: 48px; --pet-visual-top-px: 22px; --pet-visual-right-px: 272px; --pet-visual-bottom-px: 420px;';
    const card = document.createElement('button');
    card.className = 'pet-card';
    stage.append(card);
    card.getBoundingClientRect = () => ({
      x: 200, y: 100, left: 200, top: 100, right: 520, bottom: 540,
      width: 320, height: 440, toJSON: () => ({}),
    } as DOMRect);

    expect(readMenuVisualBounds(card, resolvePetLayoutContract(1, false), 1)).toEqual({
      x: 248, y: 122, width: 224, height: 398,
    });
  });

  it.each([
    ['left', { x: -250, y: 100, width: 242, height: 400 }, { x: -300, y: 0, width: 900, height: 900 }, 'right'],
    ['right', { x: 650, y: 100, width: 242, height: 400 }, { x: 0, y: 0, width: 900, height: 900 }, 'left'],
    ['top', { x: 250, y: -270, width: 242, height: 400 }, { x: 0, y: -300, width: 900, height: 900 }, 'bottom'],
    ['bottom', { x: 250, y: 480, width: 242, height: 400 }, { x: 0, y: 0, width: 900, height: 900 }, 'top'],
  ])('moves controls away from the constrained %s edge', (_edge, pet, work, expected) => {
    const layout = resolvePetContextControlsLayout(pet, work, 5);
    const points = layout.offsets.map(({ x, y }) => ({
      x: layout.position.x + x,
      y: layout.position.y + y,
    }));
    if (expected === 'right') expect(points.every(({ x }) => x >= pet.x + pet.width)).toBe(true);
    if (expected === 'left') expect(points.every(({ x }) => x + layout.buttonSize <= pet.x)).toBe(true);
    expect(points.every(({ x, y }) =>
      x >= work.x + 18 && x + layout.buttonSize <= work.x + work.width - 18
      && y >= work.y + 18 && y + layout.buttonSize <= work.y + work.height - 18)).toBe(true);
  });

  it('reduces button size for a compact work area and retains every action', () => {
    const work = { x: -40, y: 0, width: 360, height: 160 };
    const layout = resolvePetContextControlsLayout({ x: 60, y: 30, width: 240, height: 100 }, work, 5);
    const points = layout.offsets.map(({ x, y }) => ({
      x: layout.position.x + x,
      y: layout.position.y + y,
    }));

    expect(layout.buttonSize).toBeLessThan(40);
    expect(layout.offsets).toHaveLength(5);
    expect(points.every(({ x, y }) =>
      x >= work.x + 18 && x + layout.buttonSize <= work.x + work.width - 18
      && y >= work.y + 18 && y + layout.buttonSize <= work.y + work.height - 18)).toBe(true);
  });

  it('keeps the two hover actions in one column and switches to the other side when constrained', () => {
    const centeredPet = { x: 180, y: 100, width: 240, height: 360 };
    const centeredWork = { x: 0, y: 0, width: 800, height: 620 };
    const right = resolvePetContextControlsLayout(centeredPet, centeredWork, 2, {
      arrangement: 'single-column', preferSide: 'right',
    });
    expect(new Set(right.offsets.map(({ x }) => x)).size).toBe(1);
    expect(right.position.x).toBeGreaterThanOrEqual(centeredPet.x + centeredPet.width);
    expect(right.offsets.map(({ order }) => order)).toEqual([0, 1]);

    const edgePet = { ...centeredPet, x: 540 };
    const switched = resolvePetContextControlsLayout(edgePet, centeredWork, 2, {
      arrangement: 'single-column', preferSide: 'right',
    });
    expect(switched.position.x + switched.size.width).toBeLessThanOrEqual(edgePet.x);
    expect(new Set(switched.offsets.map(({ x }) => x)).size).toBe(1);
  });

  it.each([
    [1100, 760],
    [820, 620],
    [560, 420],
  ])('fits the hover action pair inside a %i × %i browser viewport', (width, height) => {
    const petWidth = Math.min(242, width - 64);
    const petHeight = Math.min(360, height - 72);
    const pet = {
      x: (width - petWidth) / 2,
      y: (height - petHeight) / 2,
      width: petWidth,
      height: petHeight,
    };
    const work = { x: 0, y: 0, width, height };
    const placement = resolvePetContextControlsLayout(pet, work, 2, {
      arrangement: 'single-column', preferSide: 'right',
    });
    expect(new Set(placement.offsets.map(({ x }) => x)).size).toBe(1);
    for (const offset of placement.offsets) {
      const left = placement.position.x + offset.x;
      const top = placement.position.y + offset.y;
      expect(left).toBeGreaterThanOrEqual(18);
      expect(left + placement.buttonSize).toBeLessThanOrEqual(width - 18);
      expect(top).toBeGreaterThanOrEqual(18);
      expect(top + placement.buttonSize).toBeLessThanOrEqual(height - 18);
    }
  });

  it('keeps an edge-pinned bubble from expanding its window into the macOS menu bar', () => {
    const idle = resolvePetLayoutContract(1, false);
    const work = { x: 0, y: 0, width: 1920, height: 967 };
    const bounds = { x: 0, y: 0, width: 348, height: 124 };
    const first = fitPetOverlayInWindow(bounds, bounds, idle, 1, undefined, work);
    expect(first.layout).toEqual(idle);
    expect(fitPetOverlayInWindow(bounds, bounds, first.layout, 1, undefined, work)).toEqual(first);
  });

  it('keeps the pet screen point fixed while the button union expands the native window', () => {
    const current = resolvePetLayoutContract(1, false, 'idle', {
      visibleWidth: 242,
      visibleHeight: 400,
    });
    const plan = fitPetOverlayInWindow(
      { x: -70, y: 80 },
      { width: 120, height: 160 },
      current,
      1,
      current.visualCalibration,
    );

    expect(current.subjectFrameOffset.x - plan.layout.subjectFrameOffset.x + plan.position.x).toBe(-70);
    expect(current.subjectFrameOffset.y - plan.layout.subjectFrameOffset.y + plan.position.y).toBe(80);
    expect(current.subjectFrameOffset.x - plan.layout.subjectFrameOffset.x + plan.layout.subjectFrameOffset.x)
      .toBe(current.subjectFrameOffset.x);
    expect(current.subjectFrameOffset.y - plan.layout.subjectFrameOffset.y + plan.layout.subjectFrameOffset.y)
      .toBe(current.subjectFrameOffset.y);
    expect(plan.layout.visualCalibration).toEqual(current.visualCalibration);
  });
});
