import { afterEach, describe, expect, it, vi } from "vitest";
import { petActionLineAt, planPetActionClipLines, planPetActionLine, playPetActionLine } from "./pet-action-line-timing";
import { createBuiltinPetSuite } from "./pet-system-suite-template";
import { petActionClipDurationMs, type PetActionClipLines } from "./pet-action-lines";

function performanceFor(id: string) {
  const suite = createBuiltinPetSuite();
  const line = suite.actionGroupsV2!.groups.flatMap(group => group.lines ?? [])
    .find((item): item is PetActionClipLines => "cues" in item && item.clipId === id)!;
  const plan = planPetActionClipLines(line.cues, petActionClipDurationMs(suite.clips![id]));
  return (ms: number) => petActionLineAt(plan, ms)?.prefix;
}

afterEach(() => vi.useRealTimers());

describe("speech rhythm", () => {
  it("keeps accents, skin tones, joined emoji and a single glyph intact", () => {
    const line = planPetActionLine("e\u0301👩🏽‍🚀好");
    expect([0, 49, 50, 100].map(ms => petActionLineAt(line, ms)?.prefix))
      .toEqual(["e\u0301", "e\u0301", "e\u0301👩🏽‍🚀", "e\u0301👩🏽‍🚀好"]);
    expect(petActionLineAt(planPetActionLine("喵"), 0)).toMatchObject({ prefix: "喵", complete: true, nextAtMs: 3000 });
  });

  it("lets both ellipses breathe and clears the phone line on the walk to the sofa", () => {
    const at = performanceFor("phone");
    expect([799, 800, 3799, 3800, 4799, 4800, 6999, 7000].map(at))
      .toEqual([undefined, "就", "就看一眼喵。", undefined, undefined, "喵", "喵～这沙发好软。", "嘿"]);
    expect([7100, 7349, 7350, 7599, 7600, 7850, 9999, 10000].map(at))
      .toEqual(["嘿嘿…", "嘿嘿…", "嘿嘿……", "嘿嘿……", "嘿嘿……再", "嘿嘿……再看一眼喵～", "嘿嘿……再看一眼喵～", undefined]);
  });

  it("fits long, very short and adjacent cues without borrowing time from the next sentence", () => {
    const long = "嗯！".repeat(24);
    const plan = planPetActionClipLines([
      { atMs: 5, text: long }, { atMs: 3005, text: "来不及了！" }, { atMs: 3006, text: "再见。" },
    ], 3006.5);
    expect(petActionLineAt(plan, 2404)?.complete).toBe(false);
    expect(petActionLineAt(plan, 2405)?.prefix).toBe(long);
    expect(petActionLineAt(plan, 3005)?.prefix).toBe("来不及了！");
    expect(petActionLineAt(plan, 3006)?.prefix).toBe("再见。");
    expect(petActionLineAt(plan, 3006.5)).toBeUndefined();
    expect(petActionLineAt(planPetActionLine("过期", 0), 0)).toBeUndefined();
  });

  it("uses relative beat weights between pins, then compresses only the unpinned tail", () => {
    const pinned = { atMs: 100, text: "嗯，冷呀。", revealPoints: [{ graphemeIndex: 2, atMs: 700 }] };
    const plan = planPetActionClipLines([pinned], 1350);
    expect(plan[0].steps.map(step => step.atMs)).toEqual([100, 200, 700, 725, 750]);
    const short = planPetActionClipLines([pinned], 701);
    expect(petActionLineAt(short, 699)?.prefix).toBe("嗯，");
    expect(petActionLineAt(short, 700)?.prefix).toBe("嗯，冷呀。");
  });

  it("waits through the bite and pins the squint and shiver to painted frames 72 and 92", () => {
    const at = performanceFor("ice");
    expect([900, 2792, 2800, 2834, 2999, 3000, 3833, 3834, 3884, 4999, 5000].map(at))
      .toEqual([undefined, undefined, "好", "好", "好", "好冷", "好冷……", "好冷……喵", "好冷……喵。", "好冷……喵。", undefined]);
  });

  it("holds the bow through frame 186 and can replay the lift without a previous sample", () => {
    const at = performanceFor("butterfly");
    expect([5500, 7333, 7334, 7750, 7833, 7834, 8250, 8625, 9999, 7750, 1000, 10000].map(at))
      .toEqual([undefined, undefined, "喵", "喵", "喵", "喵呜", "喵呜…", "喵呜……", "喵呜……", "喵", "喵", undefined]);
  });

  it("starts a still immediately, survives a wall-clock jump and cancels a pending beat", () => {
    vi.useFakeTimers();
    const show = vi.fn();
    const onEnd = vi.fn();
    const cancel = playPetActionLine("轻一点点喵，发带要歪啦～", { show, onEnd });
    expect(show).toHaveBeenCalledExactlyOnceWith("轻");
    vi.setSystemTime(new Date(0));
    vi.advanceTimersByTime(499);
    expect(show).toHaveBeenLastCalledWith("轻一点点喵，");
    vi.advanceTimersByTime(1);
    expect(show).toHaveBeenLastCalledWith("轻一点点喵，发");
    cancel();
    vi.advanceTimersByTime(3000);
    expect(show).toHaveBeenCalledTimes(7);
    expect(onEnd).not.toHaveBeenCalled();
  });
});
