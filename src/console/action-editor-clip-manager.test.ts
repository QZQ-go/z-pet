// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTION_WORKFLOW_NAVIGATE_EVENT } from "../action-authoring/pet-action-workflow-events";
import { BUNDLED_SYSTEM_GALLERY_ITEMS } from "../asset-store/pet-bundled-assets";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import { flushMicrotasks, readSandboxPreferences, seedSandboxPreferences } from "../pet-app/test-helpers";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { getActiveSuite, updateActiveSuite } from "../state/pet-preferences-service-state";
import * as clipResolver from "../runtime/pet-clip-resolver";
import { PET_FLIP_TRANSITION_MS } from "../runtime/pet-runtime-contract";
import { findPetActionClipLines } from "../suite/pet-action-line-selection";
import { projectPetActionEditorInputsFromActionGroupsV2, type PetActionGroupMaterialV2 } from "../suite/pet-action-group-v2";
import { clipMaterials, installedClipChoices } from "./action-editor-clip-draft";
import { mountPetConsoleApp } from "./app";
import { createStorageStub, createTestAppearance } from "./test-helpers";

function withPopsicleAlternate(preferences: ReturnType<typeof createDefaultPetPreferences>) {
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
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function openMaterials(
  preferences = createDefaultPetPreferences(),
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

describe("free activity material clips", () => {
  it("runs a local trial, discards the draft on Escape and restores focus", async () => {
    const { root, button, bindings } = await openMaterials();
    const before = bindings();
    const trigger = button("open");
    trigger.click();
    await vi.waitFor(() => expect(button("play=clip").disabled).toBe(false));
    expect(button("play=clip").disabled).toBe(false);
    button("play=static").click();
    expect(button("stop").disabled).toBe(false);
    button("stop").click();
    button("toggle").click();
    expect(button("save").disabled).toBe(false);
    expect(bindings()).toEqual(before);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(root.querySelector("[data-clip-stage]")).toBeNull();
    expect(bindings()).toEqual(before);
    expect(document.activeElement).toBe(trigger);
  });

  it.each([
    ["rest-popsicle", 90, 1900, 45, "嘶，冰到牙了。"],
    ["xiaoz-butterfly", 240, 8000, 192, "呜呜..."],
  ] as const)("seeks before playing %s, edits the paused caption and replays from frame zero", async (id, frameCount, ms, frame, text) => {
    const { root, button, input, field } = await openMaterials(undefined, undefined, id);
    vi.useFakeTimers();
    // Leave the player, its progress events and the actual preview session connected.
    vi.spyOn(clipResolver, "resolveClip").mockResolvedValue({ ok: true, description: {
      kind: "flip", width: 16, height: 16, fps: 24, frameCount, pageCount: frameCount / 6, columns: 3, rows: 2,
      alignment: { centerX: 8, baselineY: 15, scale: 1 },
      readPage: async () => new Blob(),
      decodePage: async () => ({
        image: { width: 48, height: 32, close() {} } as ImageBitmap,
        masks: new Uint8Array(6 * 32),
      }),
    } });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    const visibleFrame = () => root.querySelector<HTMLCanvasElement>("[data-clip-stage] canvas.pet-clip")?.dataset.frame;
    const caption = () => root.querySelector("[data-clip-stage] + [data-action-preview-line]")?.textContent;
    button("open").click();
    input("timeline-range", String(ms));
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS + 4000);
    expect(visibleFrame()).toBe(String(frame));
    expect(caption()).toBe(text);
    expect(button("pause").textContent).toBe("继续");
    if (id === "xiaoz-butterfly") {
      button("cue-marker").click();
      await vi.advanceTimersByTimeAsync(50);
      expect(visibleFrame()).toBe("24");
      expect(caption()).toBe("哇，有一只蝴蝶～");
      input("timeline-range", "5000");
      await vi.advanceTimersByTimeAsync(50);
      expect(visibleFrame()).toBe("120");
      expect(caption()).toBeUndefined();
      button("cue-seek", 1).click();
      await vi.advanceTimersByTimeAsync(50);
    }
    const index = id === "xiaoz-butterfly" ? 1 : 0;
    input(`cue-text="${index}"`, "刚写的句子");
    await vi.advanceTimersByTimeAsync(50);
    expect(visibleFrame()).toBe(String(frame));
    expect(caption()).toBe("刚写的句子");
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

  it("focuses the offending cue, preserves unfinished edits across changes and retries the same draft after a write failure", async () => {
    const { button, input, field, savedGroup, storage } = await openMaterials();
    const original = savedGroup();
    const materialId = original.visual.materialPool.materials[0].id;
    button("open").click();
    input("timeline-range", "1200");
    button("add-line-at").click();
    expect(document.activeElement).toBe(field('cue-text="0"'));
    expect(field('cue-time="1"').value).toBe("1900");
    button("save").click();
    expect(field('cue-text="0"').getAttribute("aria-invalid")).toBe("true");
    input('cue-text="0"', " 🧊 ");
    const invalid = input('cue-time="1"', "3750");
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
    button("add-description-at").click();
    input('description-cue-text="1"', "冰".repeat(161));
    button("save").click();
    expect(document.activeElement).toBe(field('description-cue-text="1"'));
    input('description-cue-text="1"', "望着冰棍。");
    button("toggle").click();
    expect(field('description-cue-text="1"').value).toBe("望着冰棍。");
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
      { atMs: 1200, text: "🧊" }, { atMs: 2200, text: "🍦".repeat(48) }, { atMs: 3000, text: "好冰……" },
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
    expect(warning.textContent).toContain("缩起肩膀");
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
    const preferences = withPopsicleAlternate(createDefaultPetPreferences());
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
    expect(choice("ice", source.name).getAttribute("aria-pressed")).toBe("true");
    expect(bindings()[1]).toBeUndefined();
    choice("ice").click();
    button("save").click();
    await flushMicrotasks(48);
    expect(button("save")).toBeUndefined();
    expect(bindings()[1]).toEqual({ id: "ice", enabled: true });
  });

  it("saves another flip, disables both in one draft and unbinds only the requested material", async () => {
    const { button, bindings, storage, choice } = await openMaterials(withPopsicleAlternate(createDefaultPetPreferences()));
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
    const preferences = withPopsicleAlternate(createDefaultPetPreferences());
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
