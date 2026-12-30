import { describe, expect, it, vi } from "vitest";
import { currentPetActionCueIndex, findPetActionClipLines, selectPetActionLine } from "./pet-action-line-selection";
import type { PetActionLine } from "./pet-action-lines";

const trigger = "pet-click.head";
const lines: PetActionLine[] = [
  { trigger, text: "通用" },
  { trigger, text: "连摸", touch: "repeat" },
  { trigger, text: "戴帽子", materialId: "hat" },
  { trigger, text: "帽子要掉了。", materialId: "hat", touch: "repeat" },
  { trigger, text: "帮我扶扶帽子。", materialId: "hat", touch: "repeat" },
  { trigger: "pet-click.body", text: "有点痒。" },
  { trigger: "scheduler.free-activity", materialId: "hat", clipId: "chase", cues: [
    { atMs: 1_000, text: "开头" }, { atMs: 8_000, text: "结尾" },
  ] },
];

describe("action line eligibility", () => {
  it("ranks a material reaction above a group-wide count match, keeping identity for confirmation", () => {
    const input = { trigger, materialId: "hat", touch: "repeat", random: () => 0.99 } as const;
    expect(selectPetActionLine(lines, input)).toBe(lines[4]);
    expect(selectPetActionLine(lines, { ...input, previousText: "帮我扶扶帽子。" })).toBe(lines[3]);
    expect(selectPetActionLine(lines.slice(0, 3), input)).toBe(lines[2]);
    expect(selectPetActionLine(lines, { ...input, materialId: "cap" })).toBe(lines[1]);
    expect(selectPetActionLine(lines, { ...input, materialId: "cap", touch: "single" })).toBe(lines[0]);
    expect(selectPetActionLine(lines, { ...input, trigger: "pet-click.body" })).toBe(lines[5]);
  });

  it("keeps stills and other bindings silent and never draws the scheduler's random source", () => {
    const random = vi.fn();
    expect(selectPetActionLine(lines, { trigger: "scheduler.free-activity", materialId: "hat", random })).toBeUndefined();
    expect(findPetActionClipLines(lines, "hat", "chase")).toBe(lines[6]);
    expect(findPetActionClipLines(lines, "hat", "run")).toBeUndefined();
    expect(findPetActionClipLines(lines, "cap", "chase")).toBeUndefined();
    expect(random).not.toHaveBeenCalled();
  });

  it("finds only the latest unexpired cue after a jump, seek, or replay", () => {
    const cues = [{ atMs: 0 }, { atMs: 1_000 }, { atMs: 8_000 }];
    expect([0, 999, 1_000, 3_999, 4_000, 7_999, 8_800, 0].map(time => currentPetActionCueIndex(cues, time)))
      .toEqual([0, 0, 1, 1, -1, -1, 2, 0]);
  });
});
