import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PetRuntimeMaterialSelection, PetRuntimeMaterialSource } from "../runtime/pet-runtime-contract";
import type { PetInteractionHost, PetInteractionResult } from "../shell/pet-interaction";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { createDesktopPetInteractions } from "./desktop-pet-interactions";

const head = "feedback-head-pat";
const body = "feedback-shy";
const ice = "rest-popsicle";
const butterfly = "xiaoz-butterfly";

function mount({ touchAi = false, activityContext = false, actionLinesEnabled = true, draw = 0, delayPlacement = false } = {}) {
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
  const present = vi.fn((_text: string, onDisplayed: () => void) => {
    if (!delayPlacement) onDisplayed();
    return hide;
  });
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
      visible(presentation: "clip" | "static" = material.clipRef ? "clip" : "static") {
        interactions.handle({ ...event, type: "visible", presentation });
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
  return { host, random, preferences, group, suiteId, start, touch, present, hide, interactions };
}

const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("desktop interaction ownership", () => {
  it("waits for the visible face and merges head pats up to and including 450ms, without any host access", async () => {
    const { start, touch, present, hide, host } = mount();
    const first = start(head, "pet-click.head", true);
    await advance(700);
    expect(present).not.toHaveBeenCalled();
    first.visible();
    first.visible();
    expect(present).toHaveBeenCalledExactlyOnceWith("轻一点，发带要歪啦。", expect.any(Function));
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
    expect(present.mock.calls.map(([text]) => text)).toEqual(["轻一点，发带要歪啦。", "……怎么停了？"]);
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
      clip.frame(2_200);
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
    expect(host.confirm).toHaveBeenCalledOnce();
    expect(host.confirm.mock.calls[0][0].lineIndex).toBeUndefined();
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
    const expected = status === "reply" ? ["收到啦。"] : status === "fallback" ? ["轻一点，发带要歪啦。"] : [];
    expect(present.mock.calls.map(([text]) => text)).toEqual(expected);
    expect(host.confirm).toHaveBeenCalledTimes(expected.length);
  });

  it("cancels a timed out request, confirms a visible fallback, then seals it against a late result", async () => {
    const { touch, host, present } = mount({ touchAi: true });
    let finish!: (result: PetInteractionResult) => void;
    host.report.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const playing = touch();
    await advance(451 + 2_500);
    expect(host.cancel.mock.calls[0][0]).toMatchObject({ fallback: true });
    expect(host.confirm.mock.calls[0][0]).toMatchObject({ lineIndex: 0, playbackId: 1 });
    finish({ status: "reply", text: "太迟啦。" });
    playing.finish();
    await advance();
    expect(host.cancel).toHaveBeenCalledTimes(2);
    expect(host.cancel.mock.calls[1][0]).not.toHaveProperty("fallback");
    expect(present.mock.calls.map(([text]) => text)).toEqual(["轻一点，发带要歪啦。"]);
  });

  it("includes placement in the reply deadline and confirms only the visible fallback", async () => {
    const { touch, host, present, hide } = mount({ touchAi: true, delayPlacement: true });
    touch();
    await advance(451);
    const latePlacement = present.mock.calls[0][1];
    await advance(2_500);
    expect(hide).toHaveBeenCalledOnce();
    expect(host.cancel.mock.calls[0][0]).toMatchObject({ fallback: true });
    latePlacement();
    expect(host.confirm).not.toHaveBeenCalled();
    expect(present.mock.calls[1][0]).toBe("轻一点，发带要歪啦。");
    present.mock.calls[1][1]();
    await advance();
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
    expect(hide).toHaveBeenCalledOnce();
    clip.frame(5_500);
    interactions.update({ ...preferences, replyBubbleDurationSeconds: 10 });
    clip.frame(8_040);
    clip.frame(1_000);
    clip.frame(8_041);
    clip.finish();
    expect(hide).toHaveBeenCalledTimes(2);
    expect(random).toHaveBeenCalledOnce();
    start(ice).visible("static");
    expect(random).toHaveBeenCalledTimes(2);
    expect(present.mock.calls.map(([text]) => text)).toEqual(["哇，有一只蝴蝶～", "呜呜...", "要来一口吗？"]);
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
    iceClip.frame(2_200);
    iceClip.finish();
    const nextChase = start(butterfly);
    nextChase.visible();
    nextChase.frame(1_000);
    nextChase.frame(8_000);
    expect(present.mock.calls.map(([text]) => text)).toEqual(["嘶，冰到牙了。", "哇，有一只蝴蝶～", "呜呜..."]);
  });

  it("uses only the still on first-frame fallback and drops expired or interrupted clip cues", () => {
    const { start, present, hide } = mount();
    const clip = start(butterfly);
    clip.visible();
    clip.frame(5_700);
    clip.frame(8_500);
    clip.finish("failed");
    expect(hide).toHaveBeenCalledOnce();
    const fallback = start(ice);
    fallback.visible("static");
    fallback.frame(2_200);
    const serving = start(ice);
    serving.visible();
    serving.frame(2_190);
    expect(present).toHaveBeenCalledTimes(2);
    serving.frame(2_208);
    expect(present.mock.calls.map(([text]) => text)).toEqual(["呜呜...", "要来一口吗？", "嘶，冰到牙了。"]);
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
    const { host, start, interactions, present } = mount({ activityContext: true, delayPlacement: true });
    const clip = start(butterfly);
    clip.visible();
    clip.frame(1_000);
    await advance();
    expect(host.confirm).not.toHaveBeenCalled();
    present.mock.calls[0][1]();
    present.mock.calls[0][1]();
    clip.frame(3_000);
    clip.frame(8_000);
    await advance();
    interactions.setOccupied(true);
    present.mock.calls[1][1]();
    clip.finish();
    await advance();
    expect(host.confirm).toHaveBeenCalledExactlyOnceWith({
      suiteId: "default-suite", playbackId: 1, interactionId: expect.any(String), lineIndex: 0, cueIndex: 0,
    });
    expect(host.report.mock.calls).toHaveLength(4);
    expect(JSON.stringify(host.report.mock.calls)).not.toMatch(/蝴蝶|呜呜|text|description|cues/);
    expect(host.cancel).toHaveBeenCalledOnce();
  });

  it("sends both line confirmations in paint order before marking the clip complete", async () => {
    const { host, start } = mount({ activityContext: true });
    const clip = start(butterfly);
    clip.visible();
    clip.frame(1_100);
    clip.frame(8_000);
    clip.finish();
    await advance();
    expect(host.confirm.mock.calls.map(([request]) => request.cueIndex)).toEqual([0, 1]);
    expect(host.confirm.mock.invocationCallOrder[1]).toBeLessThan(host.report.mock.invocationCallOrder[3]);
    expect(host.report.mock.calls[3][0]).toMatchObject({ atMs: 8_000, completed: true });
    expect(host.status).toHaveBeenCalledOnce();
    expect(host.cancel).not.toHaveBeenCalled();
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
