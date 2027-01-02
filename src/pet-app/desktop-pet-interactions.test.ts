import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PetRuntimeMaterialSelection, PetRuntimeMaterialSource } from "../runtime/pet-runtime-contract";
import type { PetInteractionHost, PetInteractionResult } from "../shell/pet-interaction";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { createDesktopPetInteractions, type PresentPetLine } from "./desktop-pet-interactions";

const head = "feedback-head-pat";
const body = "feedback-shy";
const ice = "rest-popsicle";
const butterfly = "xiaoz-butterfly";

function mount({ touchAi = false, activityContext = false, actionLinesEnabled = true, draw = 0,
  delayPlacement = false, reducedMotion = false } = {}) {
  const initialPreferences = createDefaultPetPreferences();
  const suiteId = initialPreferences.suiteLibrary.activeSuiteId;
  const preferences = { ...initialPreferences, actionLinesEnabled, petInteractions: { [suiteId]: { touchAi, activityContext } } };
  const host = {
    status: vi.fn<PetInteractionHost["status"]>().mockResolvedValue({ available: true, version: "binding-1" }),
    report: vi.fn<PetInteractionHost["report"]>().mockImplementation(async request => request.kind === "activity"
      ? { status: "recorded" } : { status: "reply", text: "奖励收到了喵。" }),
    confirm: vi.fn<PetInteractionHost["confirm"]>().mockResolvedValue(undefined),
    cancel: vi.fn<PetInteractionHost["cancel"]>().mockResolvedValue(undefined),
  };
  const random = vi.fn(() => draw);
  const hide = vi.fn();
  const ink = vi.fn((_prefix: string) => true);
  const view = { reducedMotion, show: ink };
  const present = vi.fn<PresentPetLine>((_text, onPlaced) => {
    if (!delayPlacement) onPlaced(view);
    return hide;
  });
  function place(index: number) { present.mock.calls[index][1](view); }
  const interactions = createDesktopPetInteractions({ initialPreferences: preferences, host, present, random });
  let id = 0;
  function group(actionGroupId: string) {
    return preferences.actionGroupsV2!.groups.find(group => group.id === actionGroupId)!;
  }
  function start(actionGroupId: string, source: PetRuntimeMaterialSource = "automatic", userTouch = false) {
    const material = group(actionGroupId).visual.materialPool.materials[0];
    const identity = { suiteId, actionGroupId, materialId: material.id, source, ...(userTouch ? { userTouch: true as const } : {}) };
    const selection: PetRuntimeMaterialSelection = material.clipRef
      ? { ...identity, kind: "clip-candidate", clipRef: material.clipRef }
      : { ...identity, kind: "static", reason: "unbound" };
    const event = { playbackId: ++id, selection, revision: "a" };
    interactions.handle({ ...event, type: "started" });
    return {
      repeat() { interactions.handle({ ...event, type: "touch-repeat" }); },
      visible(presentation: "clip" | "static" = material.clipRef ? "clip" : "static", durationMs?: number, atMs?: number) {
        interactions.handle({ ...event, type: "visible", presentation, durationMs, atMs });
      },
      frame(atMs: number) { interactions.handle({ ...event, type: "progress", atMs }); },
      finish(outcome: "completed" | "failed" | "cancelled" = "completed") {
        interactions.handle({ ...event, type: "finished", outcome });
      },
    };
  }
  function touch(part = head) {
    const playing = start(part, part === head ? "pet-click.head" : "pet-click.body", true);
    playing.visible();
    return playing;
  }
  return { host, random, preferences, group, suiteId, start, touch, present, place, ink, hide, interactions };
}

const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("desktop interaction ownership", () => {
  it("counts taps before the visible frame and extends only the pending decision on that playback", async () => {
    const { start, host, present, ink, hide } = mount();
    const pat = start(head, "pet-click.head", true);
    await advance(450);
    pat.repeat();
    await advance(300);
    expect(present).not.toHaveBeenCalled();
    pat.visible("clip", 4_000);
    await advance(150);
    pat.repeat();
    await advance(450);
    expect(present).not.toHaveBeenCalled();
    await advance(1);
    expect(present).toHaveBeenCalledExactlyOnceWith("……怎么停了喵？", expect.any(Function));
    pat.repeat();
    await advance(500);
    pat.repeat();
    await advance(1_000);
    expect(ink).toHaveBeenLastCalledWith("……怎么停了喵？");
    expect(hide).not.toHaveBeenCalled();
    expect(present).toHaveBeenCalledOnce();
    expect(host.status).not.toHaveBeenCalled();
  });

  it("retains one pending model request and a single answer across further bounces", async () => {
    const { start, host, present, hide } = mount({ touchAi: true });
    let reply!: (result: PetInteractionResult) => void;
    host.report.mockImplementation(() => new Promise(resolve => { reply = resolve; }));
    const pat = start(head, "pet-click.head", true);
    for (let i = 0; i < 9; i++) {
      await advance(100);
      pat.repeat();
    }
    await advance(500);
    pat.repeat(); // The first run is closed even though preparation is ongoing.
    expect(host.status).not.toHaveBeenCalled();
    pat.visible("clip", 6_000);
    await advance();
    expect(host.report).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      playbackId: 1, kind: "touch", total: 10, touches: Array(8).fill("head"),
    }));
    pat.repeat();
    await advance(600);
    expect(host.cancel).not.toHaveBeenCalled();
    reply({ status: "reply", text: "收到啦！" });
    await advance(200);
    pat.repeat();
    await advance(500);
    expect(host.status).toHaveBeenCalledOnce();
    expect(host.confirm).toHaveBeenCalledOnce();
    expect(hide).not.toHaveBeenCalled();
    expect(present).toHaveBeenCalledExactlyOnceWith("收到啦！", expect.any(Function));
  });

  it("ignores stale taps and does not renew a silent decision", async () => {
    const { start, host, present } = mount({ touchAi: true });
    host.report.mockResolvedValue({ status: "silent" });
    const old = start(head, "pet-click.head", true);
    const pat = start(body, "pet-click.body", true);
    pat.visible();
    await advance(300);
    old.repeat();
    await advance(151);
    expect(host.report).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      playbackId: 2, total: 2, touches: ["head", "body"],
    }));
    pat.repeat();
    await advance(500);
    expect(host.status).toHaveBeenCalledOnce();
    expect(present).not.toHaveBeenCalled();
  });

  it("waits for the visible face and merges head pats up to and including 450ms, without any host access", async () => {
    const { start, touch, present, hide, host } = mount();
    const first = start(head, "pet-click.head", true);
    await advance(700);
    expect(present).not.toHaveBeenCalled();
    first.visible();
    first.visible();
    expect(present).toHaveBeenCalledExactlyOnceWith("轻一点点喵，发带要歪啦～", expect.any(Function));
    await advance(500);
    touch();
    expect(hide).toHaveBeenCalledOnce();
    await advance(500);
    expect(present).toHaveBeenCalledOnce();
    await advance(3_000);
    touch();
    await advance(450);
    touch();
    await advance(450);
    touch();
    await advance(451);
    expect(present.mock.calls.map(([text]) => text)).toEqual(["轻一点点喵，发带要歪啦～", "……怎么停了喵？"]);
    await advance(3_000);
    expect(hide).toHaveBeenCalledTimes(2);
    expect(host.status).not.toHaveBeenCalled();
  });

  it("excludes synthetic clicks, expression routes, previews, immediate activity and an occupied or hidden pet", async () => {
    const { start, touch, present, host, interactions, group } = mount({ touchAi: true, activityContext: true });
    group(body).lines = [{ trigger: "pet-click.body", text: "有点痒。" }];
    for (const source of ["pet-click.head", "pet-click.body", "pet-hover", "context-menu.feedback", "presence", "command", "preview", "immediate"] as const) {
      start(body, source).visible();
      const clip = start(ice, source);
      clip.visible();
      clip.frame(2_808);
    }
    interactions.setOccupied(true);
    touch();
    interactions.setOccupied(false);
    interactions.setVisible(false);
    touch();
    interactions.setVisible(true);
    await advance(1_000);
    expect(host.status).not.toHaveBeenCalled();
    expect(present).not.toHaveBeenCalled();
    touch(body);
    host.report.mockResolvedValue({ status: "fallback" });
    await advance(451);
    expect(present.mock.calls[0][0]).toBe("有点痒。");
    expect(host.confirm).not.toHaveBeenCalled();
    await advance(150);
    expect(host.confirm.mock.calls[0][0]).toMatchObject({ lineIndex: 0 });
  });

  it("reports just the last eight ordered touches and the total once, even with no authored lines", async () => {
    const { touch, group, host, present } = mount({ touchAi: true });
    delete group(head).lines;
    for (const part of [head, head, body, body, body, head, body, head, head, head]) {
      touch(part);
      await advance(100);
    }
    expect(host.status).not.toHaveBeenCalled();
    await advance(351);
    expect(host.report).toHaveBeenCalledExactlyOnceWith({
      suiteId: "default-suite", playbackId: 10, actionGroupId: head, materialId: expect.any(String),
      kind: "touch", interactionId: expect.any(String), version: "binding-1", total: 10,
      touches: ["body", "body", "body", "head", "body", "head", "head", "head"],
    });
    expect(present.mock.calls[0][0]).toBe("奖励收到了喵。");
    expect(host.confirm).not.toHaveBeenCalled();
    await advance(300);
    expect(host.confirm).toHaveBeenCalledOnce();
    expect(host.confirm.mock.calls[0][0].lineIndex).toBeUndefined();
  });

  it("starts a new run when the same touch is rebound between two short poses", async () => {
    const { touch, start, group, host, ink } = mount({ touchAi: true });
    group(body).lines = [
      { trigger: "pet-click.head", touch: "single", text: "哦！" },
      { trigger: "pet-click.head", touch: "repeat", text: "再来！" },
    ];
    host.report.mockResolvedValue({ status: "fallback" });
    const first = touch();
    await advance(200);
    first.finish();
    start(body, "pet-click.head", true).visible();
    await advance(501);
    expect(host.report).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      actionGroupId: body, touches: ["head"], total: 1,
    }));
    expect(ink).toHaveBeenLastCalledWith("哦！");
    expect(host.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ lineIndex: 0 }));
  });

  it("ignores a sustained gesture past 3s, then accepts another run after stopping", async () => {
    const { touch, host, present } = mount({ touchAi: true, actionLinesEnabled: false });
    for (let i = 0; i < 10; i++) {
      touch();
      await advance(400);
    }
    await advance(500);
    expect(host.report).not.toHaveBeenCalled();
    touch();
    await advance(451);
    expect(host.report.mock.calls[0][0]).toMatchObject({ total: 1 });
    expect(present).toHaveBeenCalledOnce();
  });

  it.each(["silent", "ignored", "fallback", "reply"] as const)("arbitrates %s and never presents both candidates", async status => {
    const { touch, host, present } = mount({ touchAi: true });
    host.report.mockResolvedValue(status === "reply" ? { status, text: "收到啦。" } : { status });
    touch();
    await advance(3_200);
    const expected = status === "reply" ? ["收到啦。"] : status === "fallback" ? ["轻一点点喵，发带要歪啦～"] : [];
    expect(present.mock.calls.map(([text]) => text)).toEqual(expected);
    expect(host.confirm).toHaveBeenCalledTimes(expected.length);
  });

  it.each(["silent", "ignored"] as const)("honors %s when its receipt runs ahead of the overdue timeout task", async status => {
    const { touch, host, present } = mount({ touchAi: true });
    let settle!: (result: PetInteractionResult) => void;
    host.report.mockImplementation(() => new Promise(resolve => { settle = resolve; }));
    touch();
    await advance(451);
    const clock = vi.spyOn(performance, "now").mockReturnValue(2_951);
    try {
      settle({ status });
      await advance();
    } finally {
      clock.mockRestore();
    }
    await advance(2_500);
    expect(present).not.toHaveBeenCalled();
    expect(host.cancel).not.toHaveBeenCalled();
  });

  it("cancels a timed out request, confirms a visible fallback, then seals it against a late result", async () => {
    const { touch, host, present } = mount({ touchAi: true });
    let finish!: (result: PetInteractionResult) => void;
    host.report.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const playing = touch();
    await advance(451 + 2_500);
    expect(host.cancel.mock.calls[0][0]).toMatchObject({ fallback: true });
    finish({ status: "reply", text: "太迟啦。" });
    expect(host.confirm).not.toHaveBeenCalled();
    await advance(750);
    expect(host.confirm.mock.calls[0][0]).toMatchObject({ lineIndex: 0, playbackId: 1 });
    playing.finish();
    await advance();
    expect(host.cancel).toHaveBeenCalledTimes(2);
    expect(host.cancel.mock.calls[1][0]).not.toHaveProperty("fallback");
    expect(present.mock.calls.map(([text]) => text)).toEqual(["轻一点点喵，发带要歪啦～"]);
  });

  it("includes placement in the reply deadline and confirms only the visible fallback", async () => {
    const { touch, host, present, hide, place } = mount({ touchAi: true, delayPlacement: true });
    touch();
    await advance(451);
    await advance(2_500);
    expect(hide).toHaveBeenCalledOnce();
    expect(host.cancel.mock.calls[0][0]).toMatchObject({ fallback: true });
    place(0);
    expect(host.confirm).not.toHaveBeenCalled();
    expect(present.mock.calls[1][0]).toBe("轻一点点喵，发带要歪啦～");
    place(1);
    await advance(750);
    expect(host.confirm).toHaveBeenCalledOnce();
    expect(host.confirm.mock.calls[0][0]).toMatchObject({ lineIndex: 0 });
  });

  it("a late status cannot start paid work after timeout or after a newer action", async () => {
    const { touch, host, present } = mount({ touchAi: true });
    let release!: (status: { available: boolean; version: string }) => void;
    host.status.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    touch();
    await advance(451 + 2_500);
    release({ available: true, version: "late" });
    await advance();
    expect(present).toHaveBeenCalledOnce();
    touch();
    await advance(451);
    touch();
    release({ available: true, version: "replaced" });
    await advance();
    expect(host.report).not.toHaveBeenCalled();
  });

  it.each([1_000, 5_000])("checks the %i ms action and answer deadlines after the host lookup, before paid work", async duration => {
    const { start, host, present } = mount({ touchAi: true });
    let release!: (status: { available: boolean; version: string }) => void;
    host.status.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    start(head, "pet-click.head", true).visible("static", duration);
    await advance(451);
    // The IPC continuation runs before the overdue timer after a blocked event loop.
    const clock = vi.spyOn(performance, "now").mockReturnValue(Math.min(duration, 2_951));
    try {
      release({ available: true, version: "late" });
      await advance();
    } finally {
      clock.mockRestore();
    }
    expect(host.report).not.toHaveBeenCalled();
    await advance(2_500);
    expect(present.mock.calls.map(([text]) => text)).toEqual(duration === 1_000 ? [] : ["轻一点点喵，发带要歪啦～"]);
  });

  it.each(["static", "clip"] as const)("does not start a delayed touch decision after the %s has ended", async presentation => {
    const { start, host, present } = mount({ touchAi: true });
    start(head, "pet-click.head", true).visible(presentation, 400);
    await advance(451);
    expect(host.status).not.toHaveBeenCalled();
    expect(present).not.toHaveBeenCalled();
  });

  it.each(["static", "clip"] as const)("retires an unplaced model bubble at the earlier end of the %s", async presentation => {
    const { start, host, hide, place, ink, present } = mount({ touchAi: true, delayPlacement: true });
    const pose = start(head, "pet-click.head", true);
    pose.visible(presentation, 1_000);
    await advance(999);
    expect(hide).not.toHaveBeenCalled();
    await advance(1);
    expect(hide).toHaveBeenCalledOnce();
    expect(host.cancel).toHaveBeenCalledExactlyOnceWith(expect.not.objectContaining({ fallback: true }));
    place(0);
    pose.finish();
    await advance(2_500);
    expect(present).toHaveBeenCalledOnce();
    expect(ink).not.toHaveBeenCalled();
    expect(host.confirm).not.toHaveBeenCalled();
    expect(host.cancel).toHaveBeenCalledOnce();
  });

  it.each(["first", "second"])("ends a short answer if its %s glyph cannot be shown", async glyph => {
    const { touch, host, ink, hide, present } = mount({ touchAi: true });
    if (glyph === "second") ink.mockReturnValueOnce(true);
    ink.mockReturnValueOnce(false);
    touch();
    await advance(501);
    expect(hide).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    await advance(3_000);
    expect(ink).toHaveBeenCalledTimes(glyph === "first" ? 1 : 2);
    expect(present).toHaveBeenCalledOnce();
    expect(host.cancel).toHaveBeenCalledOnce();
    expect(host.confirm).not.toHaveBeenCalled();
  });

  it("keeps the next playback alive when the displaced surface reports a failed paint", async () => {
    const { start, ink, host } = mount({ touchAi: true, activityContext: true });
    ink.mockImplementationOnce(() => {
      const replacement = start(butterfly);
      replacement.visible("clip", 10_000);
      replacement.frame(7_750);
      replacement.frame(8_625);
      return false;
    });
    start(head, "pet-click.head", true).visible();
    await advance(451);
    expect(ink.mock.calls.flat()).toEqual(["奖", "喵", "喵呜……"]);
    expect(host.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ playbackId: 2, cueIndex: 1 }));
    expect(host.cancel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ playbackId: 1 }));
  });

  it("admits a first glyph at 2499 ms and confirms the model only when punctuation lands after the deadline", async () => {
    const { touch, host, present, place, ink } = mount({ touchAi: true, delayPlacement: true });
    touch();
    await advance(451 + 2_499);
    expect(ink).not.toHaveBeenCalled();
    place(0);
    expect(ink).toHaveBeenCalledExactlyOnceWith("奖");
    await advance(299);
    expect(ink).toHaveBeenLastCalledWith("奖励收到了喵");
    expect(host.confirm).not.toHaveBeenCalled();
    await advance(1);
    expect(ink).toHaveBeenLastCalledWith("奖励收到了喵。");
    expect(host.confirm).toHaveBeenCalledOnce();
    expect(host.confirm.mock.calls[0][0]).toMatchObject({ lineIndex: undefined, cueIndex: undefined });
    expect(present).toHaveBeenCalledOnce();
    expect(host.cancel).not.toHaveBeenCalled();
  });

  it("rejects late placement even when the renderer has not serviced the timeout yet", async () => {
    const { touch, host, place, ink, present } = mount({ touchAi: true, delayPlacement: true });
    touch();
    await advance(451);
    const clock = vi.spyOn(performance, "now").mockReturnValue(2_951);
    place(0);
    clock.mockRestore();
    expect(ink).not.toHaveBeenCalled();
    await advance(2_500);
    expect(host.cancel.mock.calls[0][0]).toMatchObject({ fallback: true });
    expect(present.mock.calls[1][0]).toBe("轻一点点喵，发带要歪啦～");
    place(1);
    expect(ink).toHaveBeenCalledExactlyOnceWith("轻");
  });

  it("starts local cooldown on the first glyph, even when the line is interrupted before its second glyph", async () => {
    const { touch, ink, present } = mount();
    const first = touch();
    await advance(451);
    expect(ink).toHaveBeenCalledExactlyOnceWith("轻");
    first.finish("cancelled");
    touch();
    await advance(2_500);
    expect(ink).toHaveBeenCalledOnce();
    expect(present).toHaveBeenCalledOnce();
    await advance(500);
    touch();
    await advance(451);
    expect(ink).toHaveBeenCalledTimes(2);
  });

  it.each(["short hold", "reduced motion"])("shows and confirms a whole line on placement for %s", async reason => {
    const { start, host, ink, place, hide } = mount({ touchAi: true, delayPlacement: true,
      reducedMotion: reason === "reduced motion" });
    const hold = reason === "short hold" ? 1_200 : 5_000;
    start(head, "pet-click.head", true).visible("static", hold);
    await advance(700);
    expect(host.confirm).not.toHaveBeenCalled();
    place(0);
    place(0);
    await advance();
    expect(ink).toHaveBeenCalledExactlyOnceWith("奖励收到了喵。");
    expect(host.confirm).toHaveBeenCalledOnce();
    await advance(Math.min(hold - 700, 3_000) - 1);
    expect(hide).not.toHaveBeenCalled();
    await advance(1);
    expect(hide).toHaveBeenCalledOnce();
  });

  it.each(["reply", "fallback"] as const)("keeps a %s line speaking when the other source is switched off", async status => {
    const { touch, host, ink, interactions, preferences, hide } = mount({ touchAi: true });
    host.report.mockResolvedValue(status === "reply" ? { status, text: "好，收到了。" } : { status });
    touch();
    await advance(451);
    interactions.update(status === "reply" ? { ...preferences, actionLinesEnabled: false }
      : { ...preferences, petInteractions: {} });
    await advance(800);
    expect(ink).toHaveBeenLastCalledWith(status === "reply" ? "好，收到了。" : "轻一点点喵，发带要歪啦～");
    expect(hide).not.toHaveBeenCalled();
    expect(host.confirm).toHaveBeenCalledTimes(status === "reply" ? 1 : 0);
  });

  it.each(["hide", "reply", "toggle", "switch", "edit", "interrupt", "dispose"] as const)("discards a late model reply after %s", async reason => {
    const { touch, host, interactions, preferences, group, present } = mount({ touchAi: true });
    let finish!: (result: PetInteractionResult) => void;
    host.report.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    touch();
    await advance(451);
    if (reason === "hide") interactions.setVisible(false);
    if (reason === "reply") interactions.setOccupied(true);
    if (reason === "toggle") interactions.update({ ...preferences, petInteractions: {} });
    if (reason === "switch") interactions.update({ ...preferences, suiteLibrary: { ...preferences.suiteLibrary, activeSuiteId: "another" } });
    if (reason === "edit") {
      delete group(head).lines;
      interactions.update(preferences);
    }
    if (reason === "interrupt") interactions.interrupt();
    if (reason === "dispose") interactions.dispose();
    finish({ status: "reply", text: "来晚了。" });
    await advance(3_000);
    expect(host.cancel).toHaveBeenCalledOnce();
    expect(present).not.toHaveBeenCalled();
    expect(host.confirm).not.toHaveBeenCalled();
  });
});

describe("free activity follows the presented material", () => {
  it("pins repeated words by cue index through scale-only saves and discards late placements", async () => {
    const { start, group, interactions, preferences, present, ink, hide, host, place } = mount({
      activityContext: true, delayPlacement: true,
    });
    const action = group(ice);
    const first = { center: { x: -0.2, y: 0.4 }, tip: { x: 0.2, y: 0.5 } };
    const second = { center: { x: 0.6, y: 0.2 }, tip: { x: 0.7, y: 0.5 } };
    const materialId = action.visual.materialPool.materials[0].id;
    action.lines = [{ trigger: "scheduler.free-activity", materialId, clipId: "ice", cues: [
      { atMs: 0, text: "再来", bubblePlacement: first },
      { atMs: 800, text: "再来", bubblePlacement: second, revealPoints: [{ graphemeIndex: 1, atMs: 1100 }] },
      { atMs: 2000, text: "再来" },
    ] }];
    const clip = start(ice);
    clip.visible("clip", 4000);
    clip.frame(834);
    place(0);
    expect(ink).not.toHaveBeenCalled();
    place(1);
    expect(ink).toHaveBeenLastCalledWith("再");
    const reloaded = structuredClone(preferences);
    const line = reloaded.actionGroupsV2!.groups.find(item => item.id === ice)!.lines![0];
    if (!("cues" in line)) throw new Error("expected a clip sequence");
    line.cues[1].bubblePlacement = { tip: second.tip, center: second.center };
    interactions.update({ ...reloaded, petScale: 0.65 });
    clip.frame(1125);
    clip.frame(1125);
    clip.frame(2020);
    expect(present.mock.calls.map(call => call[2])).toEqual([first, second, undefined]);
    expect(ink.mock.calls).toEqual([["再"], ["再来"]]);
    clip.finish();
    place(2);
    await advance();
    expect(hide).toHaveBeenCalledTimes(3);
    expect(host.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cueIndex: 1 }));
  });

  it("skips an exhausted still before drawing a line or starting an observation", async () => {
    const { start, group, host, present, random } = mount({ activityContext: true });
    group(ice).lines!.push({ trigger: "scheduler.free-activity", text: "尝尝？" });
    const still = start(ice);
    still.visible("static", 0);
    still.finish();
    await advance();
    expect(random).not.toHaveBeenCalled();
    expect(present).not.toHaveBeenCalled();
    expect(host.status).not.toHaveBeenCalled();
  });

  it("uses the first painted clip time and never replays the earlier chase", async () => {
    const { start, host, ink } = mount({ activityContext: true });
    const clip = start(butterfly);
    clip.visible("clip", 10_000, 7_834);
    clip.frame(1_000);
    clip.frame(8_625);
    clip.finish();
    await advance();
    expect(ink.mock.calls.flat()).toEqual(["喵呜", "喵呜……"]);
    expect(host.report.mock.calls.map(([event]) => event.kind === "activity" && event.atMs)).toEqual([7_834, 8_625, 8_625]);
    expect(host.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cueIndex: 1 }));
  });

  it("adds a quote's progress only on its first complete visible paint, even after delayed placement", async () => {
    const { start, group, host, ink, place } = mount({ activityContext: true, delayPlacement: true });
    delete group(butterfly).descriptions;
    const clip = start(butterfly);
    clip.visible("clip", 10_000);
    clip.frame(1_000);
    clip.frame(4_000);
    place(0);
    clip.frame(8_625);
    await advance();
    expect(host.report).toHaveBeenCalledOnce();
    expect(ink).not.toHaveBeenCalled();
    clip.frame(9_000);
    place(1);
    clip.finish();
    await advance();
    expect(host.report.mock.calls.map(([event]) => event.kind === "activity" && event.atMs)).toEqual([0, 9_000, 9_000]);
    expect(host.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cueIndex: 1 }));
    expect(host.report.mock.invocationCallOrder[1]).toBeLessThan(host.confirm.mock.invocationCallOrder[0]);
    expect(host.confirm.mock.invocationCallOrder[0]).toBeLessThan(host.report.mock.invocationCallOrder[2]);
  });

  it("discards later cues when a placed bubble loses its surface mid-line", async () => {
    const { start, host, ink, hide, present } = mount({ activityContext: true });
    const clip = start(butterfly);
    clip.visible("clip", 10_000);
    clip.frame(1_000);
    await advance();
    ink.mockReturnValueOnce(false);
    clip.frame(1_050);
    clip.frame(1_900);
    clip.frame(8_625);
    clip.finish();
    await advance();
    expect(present).toHaveBeenCalledOnce();
    expect(hide).toHaveBeenCalledOnce();
    expect(host.confirm).not.toHaveBeenCalled();
    expect(host.cancel).toHaveBeenCalledOnce();
    expect(host.report.mock.lastCall?.[0]).toMatchObject({ atMs: 1_000, completed: false });
  });

  it("reports only stages and completed lines, including a pin on the last playable millisecond", async () => {
    const { start, group, ink, host } = mount({ activityContext: true });
    const action = group(ice);
    delete action.descriptions;
    action.lines = [{
      trigger: "scheduler.free-activity", materialId: action.visual.materialPool.materials[0].id, clipId: "ice",
      cues: [{ atMs: 100, text: "好冷……喵。", revealPoints: [{ graphemeIndex: 4, atMs: 291 }] }],
    }];
    const clip = start(ice);
    clip.visible("clip", 7_000 / 24);
    for (const atMs of [125, 167, 209, 250]) clip.frame(atMs);
    await advance();
    expect(ink).toHaveBeenLastCalledWith("好冷……");
    expect(host.report).toHaveBeenCalledOnce();
    expect(host.confirm).not.toHaveBeenCalled();
    clip.frame(291);
    clip.frame(291);
    clip.finish();
    await advance();
    expect(ink).toHaveBeenLastCalledWith("好冷……喵。");
    expect(host.report.mock.calls.map(([report]) => report.kind === "activity" && report.atMs)).toEqual([0, 291, 291]);
    expect(host.confirm).toHaveBeenCalledOnce();
    expect(host.report.mock.invocationCallOrder[1]).toBeLessThan(host.confirm.mock.invocationCallOrder[0]);
    expect(host.confirm.mock.invocationCallOrder[0]).toBeLessThan(host.report.mock.invocationCallOrder[2]);
  });

  it("leaves only the earlier completed quote when interrupted on the bowed 喵", async () => {
    const { start, host, ink, hide, interactions } = mount({ activityContext: true });
    const clip = start(butterfly);
    clip.visible("clip", 10_000);
    clip.frame(1_850);
    clip.frame(4_000);
    clip.frame(7_334);
    clip.frame(7_750);
    await advance(5_000);
    expect(ink.mock.calls.flat()).toEqual(["喵！蝴蝶，等等我～", "喵"]);
    expect(host.confirm.mock.calls.map(([request]) => request.cueIndex)).toEqual([0]);
    interactions.setOccupied(true);
    clip.frame(8_625);
    clip.finish();
    await advance();
    expect(host.confirm).toHaveBeenCalledOnce();
    expect(hide).toHaveBeenCalledTimes(2);
    expect(host.report.mock.lastCall?.[0]).toMatchObject({ atMs: 7_334, completed: false });
    expect(host.cancel).toHaveBeenCalledOnce();
  });

  it("skips expired cues and places only the latest prefix on delayed native layout", async () => {
    const { start, host, ink, place, present } = mount({ activityContext: true, delayPlacement: true });
    const clip = start(butterfly);
    clip.visible("clip", 10_000);
    clip.frame(1_000);
    clip.frame(7_334);
    clip.frame(7_834);
    place(0);
    expect(ink).not.toHaveBeenCalled();
    place(1);
    clip.frame(7_350);
    clip.frame(7_834);
    expect(ink).toHaveBeenCalledExactlyOnceWith("喵呜");
    clip.frame(8_625);
    clip.frame(9_999);
    clip.finish();
    await advance();
    expect(ink.mock.calls.flat()).toEqual(["喵呜", "喵呜……"]);
    expect(present).toHaveBeenCalledTimes(2);
    expect(host.confirm.mock.calls.map(([request]) => request.cueIndex)).toEqual([1]);
    const order = host.report.mock.invocationCallOrder;
    expect(order[order.length - 2]).toBeLessThan(host.confirm.mock.invocationCallOrder[0]);
    expect(host.confirm.mock.invocationCallOrder[0]).toBeLessThan(order[order.length - 1]);
  });

  it("preserves original line indices and acknowledges the still only after its trailing mark", async () => {
    const { start, group, host, ink } = mount({ activityContext: true });
    group(ice).lines!.push({ trigger: "scheduler.free-activity", text: "尝尝？" });
    start(ice).visible("static", 1_000);
    await advance(99);
    expect(ink.mock.calls.flat()).toEqual(["尝", "尝尝"]);
    expect(host.confirm).not.toHaveBeenCalled();
    await advance(1);
    expect(host.confirm).toHaveBeenCalledOnce();
    expect(host.confirm.mock.calls[0][0]).toMatchObject({ lineIndex: 1, cueIndex: undefined });
  });

  it.each(["new activity", "input", "disabled"])("drops an unsigned completion after %s, even if the old status arrives last", async reason => {
    const { start, host, interactions, preferences } = mount({ activityContext: true });
    let release!: () => void;
    host.status.mockImplementationOnce(() => new Promise(resolve => {
      release = () => resolve({ available: true, version: "old" });
    }));
    const first = start(butterfly);
    first.visible();
    await advance();
    first.frame(8_000);
    first.finish();
    if (reason === "new activity") start(ice).visible();
    if (reason === "input") interactions.setOccupied(true);
    if (reason === "disabled") interactions.update({ ...preferences, petInteractions: {} });
    await advance();
    expect(host.status).toHaveBeenCalledOnce();
    release();
    await advance();
    expect(host.report.mock.calls.map(([request]) => request.playbackId)).toEqual(reason === "new activity" ? [2] : []);
    expect(host.confirm).not.toHaveBeenCalled();
  });

  it("draws once per activity, leaves the chase quiet and speaks again in the next activity", async () => {
    const { start, present, hide, random, host, preferences, interactions } = mount();
    const clip = start(butterfly);
    clip.frame(1_000);
    expect(random).not.toHaveBeenCalled();
    clip.visible();
    clip.visible();
    clip.frame(999);
    expect(present).not.toHaveBeenCalled();
    clip.frame(1_000);
    clip.frame(1_001);
    await advance(3_000);
    expect(hide).not.toHaveBeenCalled();
    clip.frame(5_500);
    expect(hide).toHaveBeenCalledOnce();
    interactions.update({ ...preferences, replyBubbleDurationSeconds: 10 });
    clip.frame(8_040);
    clip.frame(1_000);
    clip.frame(8_041);
    clip.finish();
    expect(hide).toHaveBeenCalledTimes(2);
    expect(random).toHaveBeenCalledOnce();
    const iceClip = start(ice);
    iceClip.visible();
    expect(random).toHaveBeenCalledTimes(2);
    iceClip.frame(2_808);
    expect(present.mock.calls.map(([text]) => text)).toEqual(["喵！蝴蝶，等等我～", "喵呜……", "好冷……喵"]);
    expect(host.status).not.toHaveBeenCalled();
  });

  it("applies a new chance to subsequent activities and always allows matching lines at 100%", () => {
    const { start, present, preferences, interactions } = mount({ draw: 0.999 });
    interactions.update({ ...preferences, freeActivityLineChancePercent: 75 });
    const chase = start(butterfly);
    chase.visible();
    chase.frame(1_000);
    interactions.update({ ...preferences, freeActivityLineChancePercent: 100 });
    chase.frame(8_000);
    chase.finish();
    expect(present).not.toHaveBeenCalled();

    const iceClip = start(ice);
    iceClip.visible();
    iceClip.frame(2_808);
    iceClip.finish();
    const nextChase = start(butterfly);
    nextChase.visible();
    nextChase.frame(1_000);
    nextChase.frame(8_000);
    expect(present.mock.calls.map(([text]) => text)).toEqual(["好冷……喵", "喵！蝴蝶，等等我～", "喵呜……"]);
  });

  it("uses only the clip cues and drops expired or interrupted clip cues", () => {
    const { start, present, hide } = mount();
    const clip = start(butterfly);
    clip.visible();
    clip.frame(5_700);
    clip.frame(8_500);
    clip.finish("failed");
    expect(hide).toHaveBeenCalledOnce();
    const serving = start(ice);
    serving.visible();
    serving.frame(2_790);
    expect(present).toHaveBeenCalledOnce();
    serving.frame(2_808);
    expect(present.mock.calls.map(([text]) => text)).toEqual(["喵呜……", "好冷……喵"]);
  });

  it.each(["lines off", "missed draw", "no lines"])("shares only reached stages when silent (%s)", async reason => {
    const { group, start, touch, present, host, random } = mount({
      actionLinesEnabled: reason !== "lines off", activityContext: true, draw: 0.25,
    });
    if (reason === "no lines") delete group(butterfly).lines;
    const clip = start(butterfly);
    clip.visible();
    clip.frame(1_000);
    clip.frame(1_041);
    clip.frame(3_100);
    clip.frame(5_200);
    await advance();
    touch();
    clip.frame(8_000);
    await advance();
    expect(host.report.mock.calls.map(([request]) => request.kind === "activity" && request.atMs)).toEqual([0, 1000, 3100]);
    expect(host.cancel).toHaveBeenCalledOnce();
    expect(host.confirm).not.toHaveBeenCalled();
    expect(random).toHaveBeenCalledTimes(reason === "missed draw" ? 1 : 0);
    expect(present).not.toHaveBeenCalled();
  });

  it("confirms indices only after placement, rejects a displaced ending, and never sends authored content", async () => {
    const { host, start, interactions, place } = mount({ activityContext: true, delayPlacement: true });
    const clip = start(butterfly);
    clip.visible();
    clip.frame(1_000);
    await advance();
    expect(host.confirm).not.toHaveBeenCalled();
    place(0);
    place(0);
    clip.frame(3_000);
    clip.frame(8_000);
    await advance();
    interactions.setOccupied(true);
    place(1);
    clip.finish();
    await advance();
    expect(host.confirm).toHaveBeenCalledExactlyOnceWith({
      suiteId: "default-suite", playbackId: 1, interactionId: expect.any(String), lineIndex: 0, cueIndex: 0,
    });
    expect(host.report.mock.calls).toHaveLength(4);
    expect(JSON.stringify(host.report.mock.calls)).not.toMatch(/蝴蝶|喵呜|text|description|cues/);
    expect(host.cancel).toHaveBeenCalledOnce();
  });

  it("sends both line confirmations in paint order before marking the clip complete", async () => {
    const { host, start } = mount({ activityContext: true });
    const clip = start(butterfly);
    clip.visible();
    clip.frame(1_900);
    clip.frame(8_625);
    clip.finish();
    await advance();
    expect(host.confirm.mock.calls.map(([request]) => request.cueIndex)).toEqual([0, 1]);
    expect(host.confirm.mock.invocationCallOrder[1]).toBeLessThan(host.report.mock.invocationCallOrder[3]);
    expect(host.report.mock.calls[3][0]).toMatchObject({ atMs: 8_625, completed: true });
    expect(host.status).toHaveBeenCalledOnce();
    expect(host.cancel).not.toHaveBeenCalled();
  });

  it.each(["fallback", "rejected"])("omits an unrecorded quote after a %s progress report and keeps later paints in order", async reason => {
    const { host, start } = mount({ activityContext: true });
    const clip = start(butterfly);
    clip.visible("clip", 10_000);
    await advance();
    if (reason === "fallback") host.report.mockResolvedValueOnce({ status: "fallback" });
    else host.report.mockRejectedValueOnce(new Error("progress unavailable"));
    clip.frame(1_900);
    clip.frame(8_625);
    clip.finish();
    await advance();
    expect(host.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cueIndex: 1 }));
    expect(host.report.mock.lastCall?.[0]).toMatchObject({ atMs: 8_625, completed: true });
  });

  it("clears local speech immediately when disabled and does not resume old candidates when re-enabled", async () => {
    const { host, start, present, hide, preferences, interactions } = mount({ activityContext: true });
    const clip = start(butterfly);
    clip.visible();
    clip.frame(1_000);
    await advance();
    interactions.update({ ...preferences, actionLinesEnabled: false });
    expect(hide).toHaveBeenCalledOnce();
    interactions.update(preferences);
    clip.frame(8_000);
    await advance();
    expect(present).toHaveBeenCalledOnce();
    expect(host.report.mock.calls[2][0]).toMatchObject({ atMs: 8_000 });
    interactions.update({ ...preferences, petInteractions: {} });
    clip.finish();
    await advance();
    expect(host.cancel).toHaveBeenCalledOnce();
    expect(host.report).toHaveBeenCalledTimes(3);
  });
});
