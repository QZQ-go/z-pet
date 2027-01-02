// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTION_WORKFLOW_NAVIGATE_EVENT } from "../action-authoring/pet-action-workflow-events";
import { BUNDLED_SYSTEM_GALLERY_ITEMS } from "../asset-store/pet-bundled-assets";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import { flushMicrotasks, readSandboxPreferences, seedSandboxPreferences } from "../pet-app/test-helpers";
import { createEditablePetPreferences } from "../state/editable-pet-test-fixture";
import { getActiveSuite, updateActiveSuite } from "../state/pet-preferences-service-state";
import { mockPetClip } from "../runtime/pet-clip-test-helpers";
import { PET_FLIP_TRANSITION_MS } from "../runtime/pet-runtime-contract";
import { findPetActionClipLines } from "../suite/pet-action-line-selection";
import { projectPetActionEditorInputsFromActionGroupsV2, type PetActionGroupMaterialV2 } from "../suite/pet-action-group-v2";
import { clipMaterials, installedClipChoices } from "./action-editor-clip-draft";
import { createClipTimelineDraft, mountClipTimeline } from "./action-editor-clip-timeline";
import { mountPetConsoleApp } from "./app";
import { createStorageStub, createTestAppearance } from "./test-helpers";

function withPopsicleAlternate(preferences: ReturnType<typeof createEditablePetPreferences>) {
  const base = getActiveSuite(preferences);
  const groups = structuredClone(base.actionGroupsV2!);
  const group = groups.groups.find(group => group.id === "rest-popsicle")!;
  const [first] = group.visual.materialPool.materials;
  const second: PetActionGroupMaterialV2 = {
    id: "popsicle-alternate",
    assetRef: { type: "system", assetId: "bundled/xiaoz-rest-popsicle-2" },
    enabled: true,
  };
  group.visual.materialPool = { coverMaterialId: first.id, materials: [first, second] };
  const pools = projectPetActionEditorInputsFromActionGroupsV2(groups)!.actionGroupMaterialPools;
  return updateActiveSuite(preferences, { actionGroupsV2: groups, actionGroupMaterialPools: pools });
}

let dispose: (() => void) | undefined;

function mockBubbleLayout() {
  const bounds = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    if (this.matches("[data-clip-stage]")) return new DOMRect(0, 0, 360, 440);
    if (this.matches(".pet-stage")) return new DOMRect(80, 50, 160, 220);
    if (this.matches("canvas.pet-clip")) return new DOMRect(60, 60, 200, 200);
    if (this.matches(".pet-reply-bubble-host")) return new DOMRect(0, 0, 120, 48);
    return bounds.call(this);
  });
}

afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function openMaterials(
  preferences = createEditablePetPreferences(),
  appDataAssetStoreDriver?: AppDataAssetStoreDriver,
  actionGroupId = "rest-popsicle",
) {
  const root = document.createElement("div");
  document.body.append(root);
  const storage = createStorageStub();
  vi.stubGlobal("localStorage", storage);
  await seedSandboxPreferences(storage, preferences);
  dispose = await mountPetConsoleApp(root, {
    appearance: createTestAppearance(), storage, bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
    ...(appDataAssetStoreDriver ? { appDataAssetStoreDriver } : {}),
  });
  root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
  root.querySelector<HTMLElement>("[data-action-workflow-blueprint-root]")!.dispatchEvent(
    new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
      bubbles: true, detail: { section: "assets", actionGroupId },
    }),
  );
  const button = (key: string, index = 0) =>
    root.querySelectorAll<HTMLButtonElement>(`[data-clip-${key}]`)[index];
  const bindings = () => clipMaterials(getActiveSuite(readSandboxPreferences(storage)))
    .filter(item => item.actionGroupId === actionGroupId).map(item => item.material.clipRef);
  const choice = (id: string, suiteName = getActiveSuite(preferences).name) => {
    const choices = installedClipChoices(readSandboxPreferences(storage).suiteLibrary.suites);
    const index = choices.findIndex(item => item.id === id && item.suiteName === suiteName);
    const control = root.querySelector<HTMLButtonElement>(`[data-clip-choice="${index}"]`);
    if (!control) throw new Error(`Missing clip choice ${suiteName}/${id}`);
    return control;
  };
  const field = (key: string) => root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-clip-${key}]`)!;
  const input = (key: string, value: string) => {
    const target = field(key);
    target.value = value;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    return target;
  };
  const savedGroup = () => getActiveSuite(readSandboxPreferences(storage)).actionGroupsV2!.groups.find(group => group.id === actionGroupId)!;
  return { root, storage, button, bindings, choice, input, field, savedGroup };
}

describe("head-pat material clips", () => {
  it("shows disabled idle bindings with a material trial and without a clip timeline or flip choices", async () => {
    const prefs = createEditablePetPreferences();
    const groups = structuredClone(getActiveSuite(prefs).actionGroupsV2!);
    const head = groups.groups.find(group => group.id === "feedback-head-pat")!;
    head.visual.materialPool.materials[0].clipRef = { id: "sleep", enabled: false };
    const edited = updateActiveSuite(prefs, { actionGroupsV2: groups });
    const { root, button } = await openMaterials(edited, undefined, head.id);
    expect(root.querySelector("[data-clip-summary]")?.textContent).toContain("短片停用");
    mockPetClip(120, "idle");
    button("open").click();
    await flushMicrotasks(20);
    expect(button("play=clip").disabled).toBe(false);
    expect(button("toggle").textContent).toBe("启用短片");
    expect(button("unbind")).toBeDefined();
    expect(button("kind=flip")).toBeUndefined();
    expect(root.querySelector("[data-clip-timeline]")).toBeNull();
    expect(button("review")).toBeUndefined();
  });
});

describe("free activity material clips", () => {
  it("prioritizes this pet's library and preserves the source index across search and transition changes", async () => {
    const prefs = withPopsicleAlternate(createEditablePetPreferences({ name: "当前副本" }));
    const { root, input, button, field, bindings, choice } = await openMaterials(prefs);
    const visible = () => [...root.querySelectorAll<HTMLButtonElement>("[data-clip-choice]:not([hidden])")];
    button("open", 1).click();
    button("library").click();
    const search = field("search");
    expect(document.activeElement).toBe(search);
    expect(visible()[0].textContent).toContain("当前桌宠");
    search.dispatchEvent(new CompositionEvent("compositionstart"));
    input("search", "蝴蝶");
    expect(visible().length).toBeGreaterThan(0);
    search.dispatchEvent(new CompositionEvent("compositionend"));
    expect(visible()).toHaveLength(0);
    expect(root.querySelector<HTMLElement>("[data-clip-empty]")?.hidden).toBe(false);
    button("kind=flip").click();
    expect(field("search").value).toBe("蝴蝶");
    expect(visible()[0]).toBe(choice("butterfly"));
    expect(visible()[0].querySelector("canvas")).not.toBeNull();
    expect(visible().length).toBeGreaterThan(1);
    input("search", "猫娘");
    expect(choice("butterfly").hidden).toBe(true);
    const external = choice("butterfly", "猫娘小Z");
    expect(visible()).toContain(external);
    external.click();
    expect(document.activeElement).toBe(choice("butterfly", "猫娘小Z"));
    expect(bindings()[1]).toBeUndefined();
    button("save").click();
    await flushMicrotasks(48);
    expect(bindings()[1]).toEqual({ id: "butterfly", enabled: true });
  });

  it.each([
    [0.5, 900, 220], [1, 900, 440], [1.5, 900, 440], [1.5, 440, 252],
  ])("uses the desktop scale for a saved %s on a %s px screen", async (configured, height, desktopHeight) => {
    const preferences = createEditablePetPreferences();
    preferences.petScale = preferences.localAppState.petScale = configured;
    const group = getActiveSuite(preferences).actionGroupsV2!.groups.find(group => group.id === "rest-popsicle")!;
    const cue = findPetActionClipLines(group.lines!, group.visual.materialPool.materials[0].id, "ice")!.cues[0];
    cue.bubblePlacement = { center: { x: 0.5, y: 0.5 }, tip: { x: 0.3, y: 0.2 } };
    vi.spyOn(window.screen, "availHeight", "get").mockReturnValue(height);
    vi.spyOn(window.screen, "availWidth", "get").mockReturnValue(1200);
    const { button } = await openMaterials(preferences);
    vi.useFakeTimers();
    mockPetClip(120);
    mockBubbleLayout();
    button("open").click();
    await flushMicrotasks(20);
    button("bubble-position").click();
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS + 100);
    // 320 preview pixels fit the full 200 px canvas in a 220 px subject.
    const desktopCanvas = 200 * desktopHeight / 220;
    expect(parseFloat(button("bubble-handle=center").style.width)).toBeCloseTo(120 * 320 / desktopCanvas);
    expect(button("save").disabled).toBe(true);
  });

  it("focuses an invalid position, permits repair and restores automatic placement for only that row", () => {
    const suite = getActiveSuite(createEditablePetPreferences());
    const target = clipMaterials(suite).find(item => item.material.clipRef?.id === "butterfly")!;
    const draft = createClipTimelineDraft(suite, target)!;
    const host = document.createElement("section");
    const notice = document.createElement("span");
    document.body.append(host, notice);
    const editor = mountClipTimeline(host, draft, { notice, seek() {}, onEdit() {} });
    editor.setPlayable(true);
    const [first, second] = host.querySelectorAll<HTMLButtonElement>("[data-clip-bubble-position]");
    const valid = { center: { x: -0.2, y: 0.1 }, tip: { x: 0.2, y: 0.3 } };
    first.click();
    editor.bubbleEdit(0)!.commit(valid);
    second.click();
    editor.bubbleEdit(1)!.commit({ center: { ...valid.tip }, tip: { ...valid.tip } });
    expect(editor.validate()).toBe(false);
    expect(document.activeElement).toBe(second);
    expect(notice.textContent).toContain("第 2 句");
    editor.bubbleEdit(1)!.commit({ center: { x: 1.2, y: 0.2 }, tip: { ...valid.tip } });
    expect(editor.validate()).toBe(true);
    host.querySelector<HTMLButtonElement>('[data-clip-bubble-reset="1"]')!.click();
    expect(draft.cues[0].bubblePlacement).toEqual(valid);
    expect(draft.cues[1]).not.toHaveProperty("bubblePlacement");
  });

  it("keeps a manual draft on a decode failure, blocks editing against the portrait and permits replay after recovery", async () => {
    const { root, button, input } = await openMaterials();
    vi.useFakeTimers();
    const decode = mockPetClip(120);
    mockBubbleLayout();
    button("open").click();
    await flushMicrotasks(20);
    button("bubble-position").click();
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS + 100);
    button("bubble-handle=tip").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    decode.mockRejectedValueOnce(new Error("decode failed"));
    input("timeline-range", "4400");
    await vi.advanceTimersByTimeAsync(2 * PET_FLIP_TRANSITION_MS + 100);
    expect(button("bubble-handle=tip")).toBeUndefined();
    expect(button("bubble-position").disabled).toBe(true);
    expect(button("bubble-reset").hidden).toBe(false);
    expect(button("save").disabled).toBe(false);
    expect(root.querySelector("[data-clip-status]")?.textContent).toContain("无法摆放气泡");
    button("play=clip").click();
    await vi.advanceTimersByTimeAsync(2 * PET_FLIP_TRANSITION_MS + 100);
    expect(button("bubble-position").disabled).toBe(false);
  });

  it("positions a paused line without writing until drop, cancels dragging, retries a save and resets just this cue", async () => {
    const { root, button, input, field, storage, savedGroup } = await openMaterials();
    const materialId = savedGroup().visual.materialPool.materials[0].id;
    const saved = () => findPetActionClipLines(savedGroup().lines!, materialId, "ice")!.cues[0];
    const center = () => button("bubble-handle=center");
    const tip = () => button("bubble-handle=tip");
    const content = () => root.querySelector("[data-clip-stage] [data-pet-action-line]")?.textContent;
    const pointer = (handle: HTMLElement, type: string, x: number, y: number) => {
      handle.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
    };
    vi.useFakeTimers();
    mockPetClip(120);
    mockBubbleLayout();
    button("open").click();
    await flushMicrotasks(20);
    button("bubble-position").click();
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS + 100);
    expect(field("timeline-range").value).toBe("2800");
    expect(button("pause").textContent).toBe("继续");
    expect(content()).toBe("好冷……喵");
    expect(document.activeElement).toBe(center());
    expect(root.querySelector("[data-action-preview-line]")).toBeNull();
    expect(button("save").disabled).toBe(true);
    const left = center().style.left;
    const tipLeft = tip().style.left;
    pointer(center(), "pointerdown", 300, 150);
    pointer(center(), "pointermove", 180, 100);
    expect(center().style.left).not.toBe(left);
    expect(tip().style.left).toBe(tipLeft);
    expect(button("save").disabled).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.activeElement).toBe(center());
    expect(center().style.left).toBe(left);
    expect(button("save").disabled).toBe(true);
    pointer(center(), "pointerdown", 300, 150);
    pointer(center(), "pointerup", 180, 100);
    expect(button("save").disabled).toBe(false);
    expect(saved().bubblePlacement).toBeUndefined();
    tip().focus();
    const previousTip = Number.parseFloat(tip().style.left);
    tip().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(Number.parseFloat(tip().style.left)).toBeCloseTo(previousTip - 1);
    expect(document.activeElement).toBe(tip());
    input("timeline-range", "3300");
    await vi.advanceTimersByTimeAsync(100);
    expect(content()).toBe("好冷……喵");
    expect(center()).toBeDefined();
    button("cue-trial").click();
    await vi.advanceTimersByTimeAsync(80);
    expect(center()).toBeUndefined();
    expect(content()).toBe("好");
    expect(root.querySelector("[data-action-preview-line]")).toBeNull();
    button("pause").click();
    input("cue-text", "好冷……喵！");
    expect(content()).toBe("好");
    expect(root.querySelector("[data-pet-action-line]")?.getAttribute("aria-label")).toBe("好冷……喵！");
    input("cue-text", "好冷……喵");
    const failure = vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("disk full"); });
    button("save").click();
    await flushMicrotasks(60);
    failure.mockRestore();
    expect(button("bubble-reset").hidden).toBe(false);
    expect(saved().bubblePlacement).toBeUndefined();
    button("save").click();
    await flushMicrotasks(60);
    const position = saved().bubblePlacement!;
    expect(position.tip.x).toBeLessThan(0.75);
    expect(position.center.x).toBeLessThan(position.tip.x);
    button("open").click();
    await flushMicrotasks(20);
    button("bubble-position").click();
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS + 100);
    expect(button("save").disabled).toBe(true);
    expect(Number.parseFloat(center().style.left)).toBeLessThan(Number.parseFloat(tip().style.left));
    button("bubble-reset").click();
    expect(document.activeElement).toBe(button("bubble-position"));
    expect(content()).toBeUndefined();
    expect(root.querySelector("[data-action-preview-line]")?.textContent).toBe("好");
    button("cancel").click();
    expect(saved().bubblePlacement).toEqual(position);
  });

  it("maps the filtered preview back to its row and keeps placement during timing repairs and reordering", async () => {
    const { root, button, input, field, savedGroup } = await openMaterials();
    const materialId = savedGroup().visual.materialPool.materials[0].id;
    vi.useFakeTimers();
    mockPetClip(120);
    mockBubbleLayout();
    button("open").click();
    await flushMicrotasks(20);
    input("timeline-range", "1200");
    button("add-line-at").click();
    expect(button("bubble-position").disabled).toBe(true);
    button("bubble-position", 1).click();
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS + 100);
    button("bubble-handle=center").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(button("bubble-reset", 0).hidden).toBe(true);
    expect(button("bubble-reset", 1).hidden).toBe(false);
    input('cue-text="1"', "变字后的位置");
    expect(root.querySelector("[data-clip-point-error]:not(:empty)")).not.toBeNull();
    button("cue-trial", 1).click();
    await vi.advanceTimersByTimeAsync(80);
    expect(root.querySelector("[data-pet-action-line]")?.textContent).toMatch(/^变/);
    button("align", 1).click();
    button("point-remove").click();
    button("point-remove").click();
    input('cue-text="0"', "变字后的位置");
    input("timeline-range", "400");
    button("move-here", 1).click();
    expect(field('cue-time="0"').value).toBe("400");
    button("save").click();
    await flushMicrotasks(60);
    const cues = findPetActionClipLines(savedGroup().lines!, materialId, "ice")!.cues;
    expect(cues[0].bubblePlacement).toBeDefined();
    expect(cues[1]).toEqual({ atMs: 1200, text: "变字后的位置" });
  });

  it("runs a local trial, discards the draft on Escape and restores focus", async () => {
    const { root, button, bindings } = await openMaterials();
    const before = bindings();
    const trigger = button("open");
    trigger.click();
    await vi.waitFor(() => expect(button("play=clip").disabled).toBe(false));
    expect(button("play=clip").disabled).toBe(false);
    button("play=static").click();
    expect(button("stop").disabled).toBe(false);
    button("stop").focus();
    button("stop").click();
    await vi.waitFor(() => expect(document.activeElement).toBe(button("play=static")));
    button("toggle").click();
    expect(button("save").disabled).toBe(false);
    expect(bindings()).toEqual(before);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(root.querySelector("[data-clip-stage]")).toBeNull();
    expect(bindings()).toEqual(before);
    expect(document.activeElement).toBe(trigger);
  });

  it("keeps the draft and the material manager open when Escape cancels IME composition", async () => {
    const { button, input, field } = await openMaterials();
    const opener = button("open");
    opener.click();
    const text = input("cue-text", "好冷呀……喵。");
    text.focus();
    for (const flags of [{ isComposing: true }, { keyCode: 229 }]) {
      const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...flags });
      text.dispatchEvent(escape);
      expect(escape.defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(text);
      expect(field("cue-text").value).toBe("好冷呀……喵。");
    }
    text.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.activeElement).toBe(opener);
  });

  it("uses the last scrub during a portrait return flip and replays the clip from zero", async () => {
    const { root, button, input, field } = await openMaterials();
    vi.useFakeTimers();
    mockPetClip(120);
    button("open").click();
    button("play=static").click();
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS + 50);
    input("timeline-range", "2800");
    input("timeline-range", "3000");
    await vi.advanceTimersByTimeAsync(2 * PET_FLIP_TRANSITION_MS + 100);
    const frame = () => root.querySelector<HTMLCanvasElement>("[data-clip-stage] canvas.pet-clip")?.dataset.frame;
    expect(frame()).toBe("72");
    expect(button("pause").textContent).toBe("继续");
    expect(root.querySelector("[data-clip-stage] + [data-action-preview-line]")?.textContent).toBe("好冷");
    button("play=clip").click();
    expect(field("timeline-range").value).toBe("0");
    await vi.advanceTimersByTimeAsync(2 * PET_FLIP_TRANSITION_MS + 100);
    expect(Number(frame())).toBeLessThan(24);
    expect(button("pause").textContent).toBe("暂停");
  });

  it.each([
    ["rest-popsicle", 120, 2800, 67, "好冷……喵"],
    ["xiaoz-butterfly", 240, 7334, 176, "喵呜……"],
  ] as const)("seeks before playing %s, edits the paused caption and replays from frame zero", async (id, frameCount, ms, frame, text) => {
    const { root, button, input, field } = await openMaterials(undefined, undefined, id);
    vi.useFakeTimers();
    mockPetClip(frameCount);
    const visibleFrame = () => root.querySelector<HTMLCanvasElement>("[data-clip-stage] canvas.pet-clip")?.dataset.frame;
    const caption = () => root.querySelector("[data-clip-stage] + [data-action-preview-line]")?.textContent;
    button("open").click();
    input("timeline-range", String(ms));
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS + 4000);
    expect(visibleFrame()).toBe(String(frame));
    expect(caption()).toBe(text[0]);
    expect(button("pause").textContent).toBe("继续");
    const index = id === "xiaoz-butterfly" ? 1 : 0;
    button("align", index).click();
    if (id === "xiaoz-butterfly") {
      // The two consecutive ellipses have separate keyboard targets.
      expect(button("point-seek", 1).getAttribute("aria-label")).toContain("8250");
      expect(button("point-seek", 2).getAttribute("aria-label")).toContain("8625");
      input("timeline-range", "7750");
      await vi.advanceTimersByTimeAsync(50);
      expect(visibleFrame()).toBe("186");
      expect(caption()).toBe("喵");
      button("point-marker").click();
      await vi.advanceTimersByTimeAsync(50);
      expect(visibleFrame()).toBe("188");
      expect(caption()).toBe("喵呜");
      button("cue-marker").click();
      await vi.advanceTimersByTimeAsync(50);
      expect(visibleFrame()).toBe("24");
      expect(caption()).toBe("喵");
      input("timeline-range", "5000");
      await vi.advanceTimersByTimeAsync(50);
      expect(visibleFrame()).toBe("120");
      expect(caption()).toBeUndefined();
      button("cue-seek", 1).click();
      await vi.advanceTimersByTimeAsync(50);
    } else {
      button("point-seek").click();
      await vi.advanceTimersByTimeAsync(50);
      expect(visibleFrame()).toBe("72");
      expect(caption()).toBe("好冷");
      input("timeline-range", "2999");
      await vi.advanceTimersByTimeAsync(50);
      expect(caption()).toBe("好");
      button("point-move").click();
      expect(caption()).toBe("好冷");
      input("timeline-range", "2800");
      await vi.advanceTimersByTimeAsync(50);
    }
    input(`cue-text="${index}"`, "刚写的句子");
    expect(caption()).toBe("刚");
    expect(root.querySelector("[data-clip-point-error]:not(:empty)")?.textContent).toContain("重新指定");
    root.querySelectorAll("[data-clip-point]").forEach(() => button("point-remove").click());
    await vi.advanceTimersByTimeAsync(50);
    expect(visibleFrame()).toBe(String(frame));
    expect(caption()).toBe("刚");
    button("cue-trial", index).click();
    await vi.advanceTimersByTimeAsync(140);
    expect(Number(visibleFrame())).toBeGreaterThan(frame);
    button("pause").click();
    const paused = visibleFrame();
    await vi.advanceTimersByTimeAsync(1000);
    expect(visibleFrame()).toBe(paused);
    button("pause").click();
    await vi.advanceTimersByTimeAsync(100);
    expect(Number(visibleFrame())).toBeGreaterThan(Number(paused));
    button("play=clip").click();
    expect(field("timeline-range").value).toBe("0");
    await vi.advanceTimersByTimeAsync(2 * PET_FLIP_TRANSITION_MS + 100);
    expect(Number(visibleFrame())).toBeLessThan(24);
    expect(caption()).toBeUndefined();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    button("open").click();
    expect(field(`cue-text="${index}"`).value).toBe(text);
  });

  it("moves a single beat, retries without losing it, then reopens and cancels a later edit", async () => {
    const { root, button, input, field, storage, savedGroup } = await openMaterials();
    const materialId = savedGroup().visual.materialPool.materials[0].id;
    const saved = () => findPetActionClipLines(savedGroup().lines!, materialId, "ice")!.cues[0];
    const original = saved();
    button("open").click();
    button("align").click();
    expect(button("grapheme").disabled).toBe(true);
    input("timeline-range", "3060");
    button("grapheme", 1).click();
    button("point-pin").click();
    expect(button("point-marker").dataset.clipPointMarker).toBe("3060");
    expect(saved()).toEqual(original);
    const failure = vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("disk full"); });
    button("save").click();
    await flushMicrotasks(60);
    failure.mockRestore();
    expect(saved()).toEqual(original);
    expect(button("point-marker").dataset.clipPointMarker).toBe("3060");
    button("save").click();
    await flushMicrotasks(60);
    expect(saved().revealPoints).toEqual([{ graphemeIndex: 1, atMs: 3060 }, original.revealPoints![1]]);
    button("open").click();
    button("align").click();
    button("point-marker").click();
    expect(field("timeline-range").value).toBe("3060");
    button("point-remove").click();
    expect(root.querySelectorAll("[data-clip-point]")).toHaveLength(1);
    button("cancel").click();
    expect(saved().revealPoints).toHaveLength(2);
  });

  it("moves the entire line, preserves unique glyphs and requires repair for an ambiguous or late point", async () => {
    const { root, button, input, savedGroup } = await openMaterials();
    const materialId = savedGroup().visual.materialPool.materials[0].id;
    button("open").click();
    button("align").click();
    const times = () => [...root.querySelectorAll<HTMLElement>("[data-clip-point-marker]")].map(item => item.dataset.clipPointMarker);
    const message = () => root.querySelector("[data-clip-point-error]")!.textContent;
    input("timeline-range", "2500");
    button("move-here").click();
    expect(times()).toEqual(["2700", "3534"]);
    input("cue-time", "");
    input("cue-time", "4100");
    expect(message()).toContain("移除");
    button("save").click();
    expect(document.activeElement).toBe(button("point-move", 1));
    input("cue-time", "2700");
    expect(times()).toEqual(["2900", "3734"]);
    input("cue-text", "  👩🏽‍🎤好冷冷……喵。 ");
    expect(message()).toContain("重新指定");
    expect(button("point-reassign").disabled).toBe(true);
    button("grapheme", 2).click();
    button("point-reassign").click();
    expect(message()).toBe("");
    input("timeline-range", "3734");
    button("add-line-at").click();
    input('cue-text="1"', "咦？");
    expect(message()).toContain("移除");
    input('cue-time="1"', "3900");
    expect(message()).toBe("");
    button("save").click();
    await flushMicrotasks(60);
    expect(findPetActionClipLines(savedGroup().lines!, materialId, "ice")?.cues).toEqual([
      { atMs: 2700, text: "👩🏽‍🎤好冷冷……喵。", revealPoints: [
        { graphemeIndex: 2, atMs: 2900 }, { graphemeIndex: 6, atMs: 3734 },
      ] },
      { atMs: 3900, text: "咦？" },
    ]);
  });

  it("flags the out-of-order next cue and keeps the previous cue's timing in the paused preview", async () => {
    const { root, button, input } = await openMaterials();
    vi.useFakeTimers();
    mockPetClip(120);
    button("open").click();
    input("timeline-range", "4000");
    button("add-line-at").click();
    input('cue-text="1"', "好吃！");
    input("timeline-range", "2999");
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS + 100);
    const caption = () => root.querySelector("[data-clip-stage] + [data-action-preview-line]")?.textContent;
    expect(caption()).toBe("好");
    const time = input('cue-time="1"', "1000");
    expect(caption()).toBe("好");
    expect(root.querySelector("[data-clip-point-error]")?.textContent).toBe("");
    button("save").click();
    expect(document.activeElement).toBe(time);
    expect(root.querySelector("[data-clip-notice]")?.textContent).toContain("第 2 句");
    input('cue-time="1"', "3800");
    expect(root.querySelector("[data-clip-point-error]")?.textContent).toContain("移除");
  });

  it("keeps timing editable with reduced motion and rejects points out of order", async () => {
    const { root, button, input, savedGroup } = await openMaterials();
    const materialId = savedGroup().visual.materialPool.materials[0].id;
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), addEventListener() {} }));
    button("open").click();
    await flushMicrotasks(32);
    expect(button("play=clip").disabled).toBe(true);
    expect(button("cue-trial").disabled).toBe(true);
    expect(button("bubble-position").disabled).toBe(true);
    expect(root.querySelector("[data-clip-status]")?.textContent).toContain("无法摆放气泡");
    button("align").click();
    button("point-remove").click();
    button("point-remove").click();
    input("cue-text", "好冷……喵。");
    input("timeline-range", "3020");
    button("grapheme", 1).click();
    button("point-pin").click();
    button("grapheme", 1).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement).toBe(button("grapheme", 2));
    button("point-pin").click();
    button("save").click();
    expect(document.activeElement).toBe(button("point-seek", 1));
    button("point-remove", 1).click();
    expect(root.querySelector("[data-clip-point-error]")?.textContent).toBe("");
    button("save").click();
    await flushMicrotasks(60);
    expect(findPetActionClipLines(savedGroup().lines!, materialId, "ice")?.cues[0].revealPoints)
      .toEqual([{ graphemeIndex: 1, atMs: 3020 }]);
  });

  it("focuses the offending cue, preserves unfinished edits across changes and retries the same draft after a write failure", async () => {
    const { button, input, field, savedGroup, storage } = await openMaterials();
    const original = savedGroup();
    const materialId = original.visual.materialPool.materials[0].id;
    button("open").click();
    input("timeline-range", "1200");
    button("add-line-at").click();
    expect(document.activeElement).toBe(field('cue-text="0"'));
    expect(field('cue-time="1"').value).toBe("2800");
    button("save").click();
    expect(field('cue-text="0"').getAttribute("aria-invalid")).toBe("true");
    input('cue-text="0"', " 🧊 ");
    const invalid = input('cue-time="1"', "5000");
    button("save").click();
    expect(document.activeElement).toBe(invalid);
    input('cue-time="1"', "1200");
    button("save").click();
    expect(document.activeElement).toBe(invalid);
    input('cue-time="1"', "2200");
    input('cue-text="1"', "🍦".repeat(49));
    button("save").click();
    expect(document.activeElement).toBe(field('cue-text="1"'));
    input('cue-text="1"', "🍦".repeat(48));
    button("save").click();
    expect(document.activeElement).toBe(button("point-seek"));
    button("point-remove").click();
    button("point-remove").click();
    button("add-description-at").click();
    input('description-cue-text="2"', "冰".repeat(161));
    button("save").click();
    expect(document.activeElement).toBe(field('description-cue-text="2"'));
    input('description-cue-text="2"', "望着冰棍。");
    button("toggle").click();
    expect(field('description-cue-text="2"').value).toBe("望着冰棍。");
    const failure = vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("disk full"); });
    button("save").click();
    await flushMicrotasks(60);
    failure.mockRestore();
    expect(savedGroup()).toEqual(original);
    expect(button("save").disabled).toBe(false);
    expect(field('cue-text="0"').value).toBe(" 🧊 ");
    expect(field('cue-text="0"').disabled).toBe(false);
    button("save").click();
    await flushMicrotasks(60);
    expect(button("save")).toBeUndefined();
    expect(findPetActionClipLines(savedGroup().lines!, materialId, "ice")?.cues).toEqual([
      { atMs: 1200, text: "🧊" }, { atMs: 2200, text: "🍦".repeat(48) },
    ]);
    expect(savedGroup().descriptions).toContainEqual(expect.objectContaining({
      clipId: "ice", cues: expect.arrayContaining([{ atMs: 1200, description: "望着冰棍。" }]),
    }));
  });

  it("lists the exact clip content before detaching or replacing and leaves the still presentation intact", async () => {
    const { button, choice, savedGroup, root, input, field } = await openMaterials();
    const original = savedGroup();
    button("open").click();
    input("cue-text", "新的台词 <br>");
    button("unbind").click();
    const warning = root.querySelector('[role="alertdialog"]')!;
    expect(warning.textContent).toContain("新的台词 <br>");
    expect(warning.querySelector("br")).toBeNull();
    expect(warning.textContent).toContain("轻轻缩了缩肩膀");
    expect(warning.textContent).not.toContain("要来一口吗");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(field("cue-text").value).toBe("新的台词 <br>");
    expect(document.activeElement).toBe(button("unbind"));
    choice("butterfly").click();
    button("confirm").click();
    expect(field("cue-text")).toBeNull();
    expect(field("description-cue-text")).toBeNull();
    expect(savedGroup()).toEqual(original);
    button("add-line-at").click();
    input("cue-text", "蝴蝶！");
    button("save").click();
    await flushMicrotasks(48);
    expect(savedGroup().lines).toEqual([
      expect.objectContaining({ clipId: "butterfly", cues: [{ atMs: 0, text: "蝴蝶！" }] }),
    ]);
    expect(savedGroup().descriptions).toBeUndefined();
  });

  it("keeps a rejected clip draft open for a different choice and commits only the valid replacement", async () => {
    const preferences = withPopsicleAlternate(createEditablePetPreferences());
    const source = structuredClone(getActiveSuite(preferences));
    source.id = "broken-source";
    source.name = "已丢失分页的副本";
    source.clips!.ice.pages[0] = { type: "user", assetId: "user:imported/broken/sheet-0" };
    preferences.suiteLibrary.suites.push(source);
    const readIndexJson = vi.fn(async () => null);
    const driver = { readIndexJson } as unknown as AppDataAssetStoreDriver;
    const { root, button, bindings, choice } = await openMaterials(preferences, driver);
    expect(bindings()[1]).toBeUndefined();
    button("open", 1).click();
    button("kind=flip").click();
    choice("ice", source.name).click();
    button("save").click();
    await flushMicrotasks(32);
    expect(readIndexJson).toHaveBeenCalledOnce();
    expect(root.querySelector<HTMLElement>("[data-clip-notice]")?.textContent ?? "").toContain("失效");
    expect(button("library").disabled).toBe(false);
    expect(choice("ice", source.name).getAttribute("aria-pressed")).toBe("true");
    expect(bindings()[1]).toBeUndefined();
    choice("ice").click();
    button("save").click();
    await flushMicrotasks(48);
    expect(button("save")).toBeUndefined();
    expect(bindings()[1]).toEqual({ id: "ice", enabled: true });
  });

  it("saves another flip, disables both in one draft and unbinds only the requested material", async () => {
    const { button, bindings, storage, choice } = await openMaterials(withPopsicleAlternate(createEditablePetPreferences()));
    const save = async () => {
      button("save").click();
      expect(button("save").disabled).toBe(true);
      await flushMicrotasks(48);
      expect(button("save")).toBeUndefined();
    };
    button("open", 1).click();
    button("kind=flip").click();
    choice("ice").click();
    expect(bindings()[1]).toBeUndefined();
    await save();
    const ref = { id: "ice", enabled: true };
    expect(bindings()).toEqual([ref, ref]);
    button("review").click();
    button("target", 1).click();
    button("disable-flips").click();
    expect(bindings()).toEqual([ref, ref]);
    await save();
    expect(bindings().map(binding => binding?.enabled)).toEqual([false, false]);
    button("open", 1).click();
    button("unbind").click();
    await save();
    expect(bindings()).toEqual([{ ...ref, enabled: false }, undefined]);
    expect(getActiveSuite(readSandboxPreferences(storage)).clips?.ice).toBeDefined();
  });

  it("saves bundled system clips in a browser without loading the Tauri asset index", async () => {
    const readIndexJson = vi.fn(async () => { throw new Error("Tauri invoke is unavailable in a browser"); });
    const driver = { readIndexJson } as unknown as AppDataAssetStoreDriver;
    const preferences = withPopsicleAlternate(createEditablePetPreferences());
    const { button, bindings, choice, root } = await openMaterials(preferences, driver);

    button("open", 1).click();
    button("kind=flip").click();
    const butterfly = choice("butterfly");
    const portrait = butterfly.querySelector("img")!.src;
    butterfly.click();
    button("save").click();
    await flushMicrotasks(48);

    expect(button("save")).toBeUndefined();
    expect(bindings()[1]).toEqual({ id: "butterfly", enabled: true });
    expect(readIndexJson).not.toHaveBeenCalled();
    button("open", 1).click();
    const original = Array.from(root.querySelectorAll("[data-clip-choice]"))
      .find(row => row.querySelector("strong")?.textContent === "扑蝴蝶");
    expect(original?.querySelector("img")?.src).toBe(portrait);
    expect(original?.getAttribute("aria-pressed")).toBe("true");
  });
});
