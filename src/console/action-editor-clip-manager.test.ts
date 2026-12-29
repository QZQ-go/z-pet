// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTION_WORKFLOW_NAVIGATE_EVENT } from "../action-authoring/pet-action-workflow-events";
import { BUNDLED_SYSTEM_GALLERY_ITEMS } from "../asset-store/pet-bundled-assets";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import { flushMicrotasks, readSandboxPreferences, seedSandboxPreferences } from "../pet-app/test-helpers";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { getActiveSuite } from "../state/pet-preferences-service-state";
import { clipMaterials, installedClipChoices } from "./action-editor-clip-draft";
import { mountPetConsoleApp } from "./app";
import { createStorageStub, createTestAppearance } from "./test-helpers";

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function openMaterials(
  preferences = createDefaultPetPreferences(),
  appDataAssetStoreDriver?: AppDataAssetStoreDriver,
) {
  const root = document.createElement("div");
  document.body.append(root);
  const storage = createStorageStub();
  vi.stubGlobal("localStorage", storage);
  await seedSandboxPreferences(storage, { ...preferences, freeActivityClipsEnabled: false });
  dispose = await mountPetConsoleApp(root, {
    appearance: createTestAppearance(), storage, bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
    ...(appDataAssetStoreDriver ? { appDataAssetStoreDriver } : {}),
  });
  root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
  root.querySelector<HTMLElement>("[data-action-workflow-blueprint-root]")!.dispatchEvent(
    new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
      bubbles: true, detail: { section: "assets", actionGroupId: "rest-popsicle" },
    }),
  );
  const button = (key: string, index = 0) =>
    root.querySelectorAll<HTMLButtonElement>(`[data-clip-${key}]`)[index];
  const bindings = () => clipMaterials(getActiveSuite(readSandboxPreferences(storage)))
    .filter(item => item.actionGroupId === "rest-popsicle").map(item => item.material.clipRef);
  const choice = (id: string, suiteName = getActiveSuite(preferences).name) => {
    const choices = installedClipChoices(readSandboxPreferences(storage).suiteLibrary.suites);
    const index = choices.findIndex(item => item.id === id && item.suiteName === suiteName);
    const control = root.querySelector<HTMLButtonElement>(`[data-clip-choice="${index}"]`);
    if (!control) throw new Error(`Missing clip choice ${suiteName}/${id}`);
    return control;
  };
  return { root, storage, button, bindings, choice };
}

describe("free activity material clips", () => {
  it("runs a local trial despite the automatic setting, discards the draft on Escape and restores focus", async () => {
    const { root, button, bindings } = await openMaterials();
    const before = bindings();
    const trigger = button("open");
    trigger.click();
    await flushMicrotasks(12);
    expect(button("availability").textContent).toContain("本机已关闭自动短片");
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

  it("keeps a rejected clip draft open for a different choice and commits only the valid replacement", async () => {
    const preferences = createDefaultPetPreferences();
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
    const { button, bindings, storage, choice } = await openMaterials();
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
    expect(readSandboxPreferences(storage).freeActivityClipsEnabled).toBe(false);
  });

  it("saves bundled system clips in a browser without loading the Tauri asset index", async () => {
    const readIndexJson = vi.fn(async () => { throw new Error("Tauri invoke is unavailable in a browser"); });
    const driver = { readIndexJson } as unknown as AppDataAssetStoreDriver;
    const preferences = createDefaultPetPreferences();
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
