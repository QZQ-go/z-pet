import { describe, expect, it } from "vitest";
import { layoutPetActionBubble } from "./pet-action-line-bubble";

describe("directed clip bubble geometry", () => {
  const frame = { left: -15.25, top: 26.75, width: 300, height: 400 };
  const size = { width: 140, height: 80 };
  const center = { x: 0.5, y: 0.5 };

  it.each([
    [0, 0.5, 0, 40], [1, 0.5, 140, 40], [0.5, 0, 70, 0], [0.5, 1, 70, 80],
  ])("anchors on the full outline toward (%s, %s)", (x, y, rootX, rootY) => {
    const layout = layoutPetActionBubble(frame, { center, tip: { x, y } }, size);
    expect(layout.body).toEqual({ left: 64.75, top: 186.75, ...size });
    expect(layout.tip).toEqual({ x: frame.left + x * 300, y: frame.top + y * 400 });
    expect(layout.tailVisible).toBe(true);
    expect(layout.root.x).toBeCloseTo(rootX, 4);
    expect(layout.root.y).toBeCloseTo(rootY, 4);
  });

  it("intersects a rounded corner and hides the tail only when covered", () => {
    const placement = { center, tip: { x: 0.95, y: 0.7 } };
    const { root, radius, tailVisible } = layoutPetActionBubble(frame, placement, size);
    expect(tailVisible).toBe(true);
    expect(Math.hypot(root.x - (140 - radius), root.y - (80 - radius))).toBeCloseTo(radius, 4);
    expect((root.x - 70) / (root.y - 40)).toBeCloseTo(135 / 80);
    const covered = layoutPetActionBubble(frame, placement, { width: 300, height: 200 });
    expect(covered.tailVisible).toBe(false);
    expect(covered.body.left).toBe(frame.left);
  });

  it("moves the body only at work-area edges, preserving the authored position and clamping a lost tip", () => {
    const placement = { center: { x: -0.5, y: 1.05 }, tip: { x: 0, y: 0.25 } };
    const original = layoutPetActionBubble(frame, placement, size);
    const work = { left: -50, top: 0, width: 600, height: 420 };
    const corrected = layoutPetActionBubble(frame, placement, size, work);
    expect(corrected.body).toEqual({ left: -50, top: 340, ...size });
    expect(corrected.tip).toEqual(original.tip);
    const shifted = layoutPetActionBubble({ ...frame, left: 680, top: -215 }, placement, size, work);
    expect(shifted.body).toEqual({ left: 410, top: 165, ...size });
    expect(shifted.tip).toEqual({ x: 550, y: 0 });
    expect(layoutPetActionBubble(frame, placement, size)).toEqual(original);
    expect(original.body).toEqual({ left: -235.25, top: 406.75, ...size });
  });
});
