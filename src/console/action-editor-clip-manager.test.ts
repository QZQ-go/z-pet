// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTION_WORKFLOW_NAVIGATE_EVENT } from "../action-authoring/pet-action-workflow-events";
import { BUNDLED_SYSTEM_GALLERY_ITEMS } from "../asset-store/pet-bundled-assets";
import { flushMicrotasks, readSandboxPreferences, seedSandboxPreferences } from "../pet-app/test-helpers";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { getActiveSuite } from "../state/pet-preferences-service-state";
import { clipMaterials } from "./action-editor-clip-draft";
import { mountPetConsoleApp } from "./app";
import { createStorageStub, createTestAppearance } from "./test-helpers";

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function openMaterials(preferences = createDefaultPetPreferences()) {
  const root = document.createElement("div");
  document.body.append(root);
  const storage = createStorageStub();
  vi.stubGlobal("localStorage", storage);
  await seedSandboxPreferences(storage, { ...preferences, freeActivityClipsEnabled: false });
  dispose = await mountPetConsoleApp(root, {
    appearance: createTestAppearance(), storage, bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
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
  return { root, storage, button, bindings };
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
    const { button, bindings } = await openMaterials(preferences);
    button("open", 1).click();
    button("kind=flip").click();
    button("choice", 1).click();
    button("save").click();
    await flushMicrotasks(32);
    expect(button("notice").textContent).toContain("失效");
    expect(button("choice", 1).getAttribute("aria-pressed")).toBe("true");
    expect(bindings()[1]).toBeUndefined();
    button("choice").click();
    button("save").click();
    await flushMicrotasks(48);
    expect(button("save")).toBeUndefined();
    expect(bindings()[1]).toEqual({ id: "ice", enabled: true });
  });

  it("saves another flip, disables both in one draft and unbinds only the requested material", async () => {
    const { button, bindings, storage } = await openMaterials();
    const save = async () => {
      button("save").click();
      expect(button("save").disabled).toBe(true);
      await flushMicrotasks(48);
      expect(button("save")).toBeUndefined();
    };
    button("open", 1).click();
    button("kind=flip").click();
    button("choice").click();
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
});
