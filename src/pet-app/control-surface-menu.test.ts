import { describe, expect, it } from 'vitest';
import { resolveContextMenuWindowLayout } from './control-surface-menu';
import { resolvePetLayoutContract } from './layout';

const idle = resolvePetLayoutContract(1, false, 'idle');
const menuSize = { width: 166, height: 220 };

describe('context menu screen placement', () => {
  it('grows below the feet when the screen has room beyond the idle window', () => {
    const result = resolveContextMenuWindowLayout({
      pointer: { x: 220, y: 470 }, menuSize, currentLayout: idle, petScale: 1,
      workArea: { x: -300, y: -100, width: 1920, height: 1080 },
    });
    expect(result.position).toEqual({ x: 226, y: 476 });
    expect(result.layout.windowSize.height).toBe(714);
    expect(result.layout.subjectFrameOffset).toEqual(idle.subjectFrameOffset);
  });

  it('flips above and left at the actual screen edges, with a gap from the pointer', () => {
    const pointer = { x: 370, y: 470 };
    const result = resolveContextMenuWindowLayout({
      pointer, menuSize, currentLayout: idle, petScale: 1,
      workArea: { x: -1500, y: -500, width: 1920, height: 1000 },
    });
    expect(result.position.x + menuSize.width).toBe(pointer.x - 6);
    expect(result.position.y + menuSize.height).toBe(pointer.y - 6);
    expect(result.layout.windowSize).toEqual(idle.windowSize);
  });

  it('preserves the subject screen point when the menu requires space above the window', () => {
    const pointer = { x: 80, y: 40 };
    const result = resolveContextMenuWindowLayout({
      pointer, menuSize, currentLayout: idle, petScale: 1,
      workArea: { x: -100, y: -500, width: 1920, height: 700 },
    });
    const originDeltaY = idle.subjectFrameOffset.y - result.layout.subjectFrameOffset.y;
    expect(originDeltaY).toBeLessThan(0);
    expect(originDeltaY + result.position.y + menuSize.height).toBe(pointer.y - 6);
    expect(originDeltaY + result.layout.subjectFrameOffset.y).toBe(idle.subjectFrameOffset.y);
    // Repeat in the new window coordinates; padding must not accumulate.
    const repeat = resolveContextMenuWindowLayout({
      pointer: { ...pointer, y: pointer.y - originDeltaY }, menuSize,
      currentLayout: result.layout, petScale: 1,
      workArea: { x: -100, y: -500 - originDeltaY, width: 1920, height: 700 },
    });
    expect(repeat).toEqual(result);
  });

	it("retains the calibrated visual envelope while a menu temporarily expands the window", () => {
		const calibrated = resolvePetLayoutContract(1, false, "idle", {
			visibleWidth: 400,
			visibleHeight: 400,
		});
		const result = resolveContextMenuWindowLayout({
			pointer: { x: 220, y: 180 },
			menuSize: { width: 100, height: 100 },
			currentLayout: calibrated,
			petScale: 1,
			workArea: { x: 0, y: 0, width: 1000, height: 800 },
		});

		expect(result.layout.visualCalibration).toEqual(calibrated.visualCalibration);
		expect(result.layout.windowSize.width).toBeGreaterThanOrEqual(472);
	});
});
