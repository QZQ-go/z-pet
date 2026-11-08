import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  APP_ICON_PNG,
  CANVAS,
  CORNER_REFERENCE,
  INK,
  PLATE,
  boundsOf,
  checkAppIconGeometry,
  composeAppIcon,
  decodePng,
  encodePng,
  measureAppIcon,
  parsePathData,
  plateOutline,
  readSource,
} from './build-app-icon.mjs';

const committedIcon = () => decodePng(readFileSync(APP_ICON_PNG));

describe('app icon generator', () => {
  // 2026-10 首次应用图标时按满幅画布合成底板，Dock 里比邻居大出约 24%。
  // 这几条断言就是那次回归的护栏：底板必须落在 macOS 图标网格里。
  it('keeps the committed packaging input inside the macOS icon grid', () => {
    const measured = measureAppIcon(committedIcon());
    expect(checkAppIconGeometry(measured)).toEqual([]);
    expect(measured.plateSide).toBe(PLATE.side);
    expect(measured.plate).toMatchObject({
      left: PLATE.inset,
      top: PLATE.inset,
      right: PLATE.inset,
      bottom: PLATE.inset,
    });
  });

  it('keeps the plate corners as full as the system icons they sit next to', () => {
    const measured = measureAppIcon(committedIcon());
    expect(measured.edgeReachOfPlate).toBeCloseTo(CORNER_REFERENCE.edgeReachOfPlate, 1);
    expect(measured.diagonalCutOfPlate).toBeCloseTo(CORNER_REFERENCE.diagonalCutOfPlate, 2);
    expect(measured.missingCornerArea).toBeCloseTo(CORNER_REFERENCE.missingCornerArea, 2);
  });

  // IDAT 的 deflate 流取决于运行时 zlib 实现：Node 22 / 24 内嵌 Chromium fork 版
  // （1.3.x-motley），与上游 zlib 1.2.12 对同一份扫描线会给出不同字节。逐字节比较
  // 因此只在这两个实现相同时成立，会把验收绑到开发机运行时上。这里改锁真正的产出：
  // 画布、通道与每个像素，跨环境稳定，仍能拦住产物被别的编码器或手工步骤改写。
  it('rebuilds the committed packaging input pixel for pixel', () => {
    const rebuilt = decodePng(encodePng(composeAppIcon(readSource()), CANVAS, CANVAS));
    const committed = committedIcon();
    expect(rebuilt).toMatchObject({ width: CANVAS, height: CANVAS, channels: 4 });
    expect(committed).toMatchObject({ width: CANVAS, height: CANVAS, channels: 4 });
    expect(rebuilt.data.equals(committed.data)).toBe(true);
  });

  it('places the line art at the documented long-edge ratio, centred', () => {
    const measured = measureAppIcon(committedIcon());
    expect(measured.inkLongEdge).toBeCloseTo(INK.longEdgeRatio * CANVAS, 0);
    expect(Math.abs(measured.ink.left - measured.ink.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(measured.ink.top - measured.ink.bottom)).toBeLessThanOrEqual(1);
  });

  it('reads the eleven traced subpaths and the ink colour out of the source svg', () => {
    const { path, color } = readSource();
    expect(parsePathData(path)).toHaveLength(11);
    expect(color).toEqual([0x29, 0x2a, 0x32]);
    const bounds = boundsOf(parsePathData(path));
    expect(bounds.width).toBeCloseTo(782.4, 0);
    expect(bounds.height).toBeCloseTo(696.4, 0);
  });

  it('builds the plate outline at the grid size', () => {
    const bounds = boundsOf([plateOutline()]);
    expect(bounds.width).toBeCloseTo(PLATE.side, 3);
    expect(bounds.height).toBeCloseTo(PLATE.side, 3);
    expect(bounds.minX).toBeCloseTo(PLATE.inset, 3);
  });
});
