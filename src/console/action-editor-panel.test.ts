// @vitest-environment jsdom

import { createEditablePetPreferences } from "../state/editable-pet-test-fixture";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetConsoleApp as mountConsoleApp } from "./app";
import { createActionEditorPickerCatalog } from "./action-editor-gallery-catalog-adapter";
import { renderActionEditorPickerItemsMarkup, resolveActionEditorPickerItemAssetRef } from "./action-editor-picker";
import { createSystemGalleryItems } from "./panels";
import { BUILT_IN_ASSET_REGISTRY } from "../asset-store/pet-asset-registry";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { BUNDLED_SYSTEM_GALLERY_ITEMS } from "../asset-store/pet-bundled-assets";
import { ACTION_WORKFLOW_NAVIGATE_EVENT } from "../action-authoring/pet-action-workflow-events";
import { getActiveSuite, setActiveSuiteInPreferences, updateActiveSuite } from "../state/pet-preferences-service-state";
import { PREFERENCES_SANDBOX_STORAGE_KEY } from "../state/pet-preferences-sandbox-keys";
import {
  loadPetPreferences,
  type PetPreferences,
} from "../state/pet-preferences";
import {
  createStorageStub,
  seedEditableSuitePreferences,
  createTestAppearance,
  expectDefaultSuiteRestPhoneSource,
  getActionEditorActionCard,
  openActionEditorAdvancedEditor,
  openActionEditorAssetsPanel,
  openRestPhoneActionEditorPicker,
} from "./test-helpers";
import { commitSandboxPreferencesFromAnotherWindow, readSandboxPreferences, flushMicrotasks, seedSandboxPreferences } from "../pet-app/test-helpers";

const { createPetConsoleToastControllerMock, toastControllerShowMock } =
  vi.hoisted(() => {
    const toastControllerShowMock = vi.fn(() => "pet-console-toast-0");

    return {
      createPetConsoleToastControllerMock: vi.fn(() => ({
        show: toastControllerShowMock,
        dismiss: vi.fn(),
        clear: vi.fn(),
        destroy: vi.fn(),
      })),
      toastControllerShowMock,
    };
  });

vi.mock("./pet-console-toast", () => ({
  createPetConsoleToastController: createPetConsoleToastControllerMock,
}));

const bundledPhoneItem = {
  id: "bundled-xiaoz-rest-phone-2",
  assetId: "system:bundled/xiaoz-rest-phone-2",
  name: "小Z（休息态-玩手机-2）",
  originalImageName: "pet-xiaoz-rest-phone-2.webp",
  userImageName: "",
  src: BUILT_IN_ASSET_REGISTRY["bundled/xiaoz-rest-phone-2"].src,
};

function getActionGroupMaterialPool(
  preferences: PetPreferences,
  actionGroupId: string,
) {
  return preferences.actionGroupMaterialPools?.find(
    (pool) => pool.actionGroupId === actionGroupId,
  );
}

function getActionGroupMaterialAssetIds(
  preferences: PetPreferences,
  actionGroupId: string,
): string[] {
  return getActionGroupMaterialPool(preferences, actionGroupId)
    ?.materialRefs.map((materialRef) => materialRef.assetRef.assetId) ?? [];
}

function openBlueprintMaterialPool(root: HTMLElement, actionGroupId: string): void {
  root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
  root.querySelector<HTMLElement>("[data-action-workflow-blueprint-root]")?.dispatchEvent(
    new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
      bubbles: true,
      detail: { section: "assets", actionGroupId },
    }),
  );
}

const mountedConsoleDisposers = new Set<() => void>();

async function mountPetConsoleApp(...options: Parameters<typeof mountConsoleApp>): Promise<() => void> {
  const unmount = await mountConsoleApp(...options);
  const dispose = () => {
    if (mountedConsoleDisposers.delete(dispose)) unmount();
  };
  mountedConsoleDisposers.add(dispose);
  return dispose;
}

describe("action-editor-panel", () => {
  afterEach(() => {
    for (const dispose of mountedConsoleDisposers) dispose();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    createPetConsoleToastControllerMock.mockClear();
    toastControllerShowMock.mockClear();
    window.history.replaceState({}, "", "http://localhost:3000/");
  });

  it("edits the selected instance of two materials sharing a portrait", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);
    const initial = createEditablePetPreferences();
    const groups = structuredClone(initial.actionGroupsV2!);
    const group = groups.groups.find(value => value.id === "rest-phone")!;
    const { assetRef } = group.visual.materialPool.materials[0];
    const first = { assetRef, id: "first", enabled: true, clipRef: { id: "sleep", enabled: false } };
    const second = { assetRef, id: "second", enabled: true, clipRef: { id: "wake", enabled: true } };
    group.visual.materialPool = { coverMaterialId: first.id, materials: [first, second] };
    await seedSandboxPreferences(storage, updateActiveSuite(initial, { actionGroupsV2: groups }));
    const dispose = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
    try {
      openBlueprintMaterialPool(root, group.id);
      const button = (id: string, operation: string) => root.querySelector<HTMLButtonElement>(
        `button[data-action-editor-material-${operation}="rest-phone"][data-action-editor-material-id="${id}"]`,
      )!;
      const pool = () => readSandboxPreferences(storage).actionGroupsV2!.groups
        .find(value => value.id === group.id)!.visual.materialPool;
      expect(button("first", "cover").disabled).toBe(true);
      expect(button("second", "cover").disabled).toBe(false);
      button("second", "cover").click();
      await flushMicrotasks(32);
      expect(pool().coverMaterialId).toBe("second");
      button("first", "toggle").click();
      await flushMicrotasks(32);
      expect(pool()).toEqual({ coverMaterialId: "second", materials: [{ ...first, enabled: false }, second] });
      button("first", "remove").click();
      await flushMicrotasks(32);
      expect(pool()).toEqual({ coverMaterialId: "second", materials: [second] });
    } finally {
      dispose();
    }
  });

  it("lists only the selected material's text, cancels cleanly, and keeps its short clip when replacing its portrait", async () => {
    const root = document.createElement("div");
    document.body.append(root);
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);
    const initial = createEditablePetPreferences();
    const groups = structuredClone(initial.actionGroupsV2!);
    const group = groups.groups.find(({ id }) => id === "rest-popsicle")!;
    const [first] = group.visual.materialPool.materials;
    const sibling = { ...first, id: "same-portrait-other-id", clipRef: undefined };
    group.visual.materialPool.materials.push(sibling);
    group.lines!.push({ trigger: "scheduler.free-activity", materialId: sibling.id, text: "同图另一份的台词。" });
    await seedSandboxPreferences(storage, updateActiveSuite(initial, { actionGroupsV2: groups }));
    const dispose = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
    try {
      openBlueprintMaterialPool(root, group.id);
      const button = (operation: "remove" | "replace") => [...root.querySelectorAll<HTMLButtonElement>("[data-action-editor-material-" + operation + "]")]
        .find(candidate => candidate.dataset.actionEditorMaterialId === first.id)!;
      const dialog = () => root.querySelector<HTMLElement>("[data-action-editor-material-dialog]");
      const saved = () => getActiveSuite(readSandboxPreferences(storage));
      const savedGroup = () => saved().actionGroupsV2!.groups.find(({ id }) => id === group.id)!;
      const accept = () => dialog()!.querySelector<HTMLButtonElement>("[data-material-dialog-confirm]")!.click();

      button("remove").click();
      expect(dialog()?.textContent).toContain("2.8 秒 · 台词「好冷……喵」");
      expect(dialog()?.textContent).toContain("0.4 秒 · 阶段描述");
      expect(dialog()?.textContent).not.toContain("同图另一份的台词。");
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(button("remove"));
      expect(savedGroup().lines).toEqual(group.lines);
      expect(savedGroup().descriptions).toEqual(group.descriptions);
      expect(savedGroup().visual.materialPool.materials).toContainEqual(first);

      button("replace").click();
      expect(dialog()?.textContent).toContain("更换代表图");
      expect(dialog()?.textContent).not.toContain("好冷……喵");
      expect(dialog()?.textContent).not.toContain("同图另一份的台词。");
      const choice = dialog()!.querySelector<HTMLSelectElement>("select")!;
      choice.value = "idle";
      expect(choice.value).toBe("idle");
      accept();
      await vi.waitFor(() => expect(savedGroup().visual.materialPool.materials.find(({ id }) => id === first.id))
        .toMatchObject({ clipRef: first.clipRef, assetRef: { type: "system", assetId: "default-pet/idle" } }));
      expect(savedGroup().lines).toEqual(group.lines);
      expect(savedGroup().descriptions).toEqual(group.descriptions);
      expect(savedGroup().visual.materialPool.materials.find(({ id }) => id === sibling.id)?.assetRef).toEqual(first.assetRef);

      button("remove").click();
      accept();
      await vi.waitFor(() => expect(savedGroup().visual.materialPool.materials.some(({ id }) => id === first.id)).toBe(false));
      expect(savedGroup().lines).toEqual([{ trigger: "scheduler.free-activity", materialId: sibling.id, text: "同图另一份的台词。" }]);
      expect(savedGroup().descriptions).toBeUndefined();
      expect(saved().clips?.ice).toBeUndefined();
    } finally {
      dispose();
    }
  });

  it.each([
    { label: "imported gallery with differently encoded file URLs", provenance: "imported" as const, membership: true, manager: false },
    { label: "user appearance without gallery membership", provenance: "user" as const, membership: false, manager: false },
    { label: "material manager imported gallery", provenance: "imported" as const, membership: true, manager: true },
  ])("saves the real user identity from catalog through picker into the pool: $label", async ({ provenance, membership, manager }) => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);
    const assetId = "user:imported/whale/expression";
    const src = "http://asset.localhost/C%3A/Users/Test/pet-images/imported/whale/happy.webp";
    const gallerySrc = "http://asset.localhost/C:/Users/Test/pet-images/imported/whale/happy.webp";
    const appearanceRefs = { "expression-happy": { type: "user" as const, assetId } };
    const appearanceSources = { "expression-happy": src };
    const galleryItems = membership ? [{
      id: "whale-happy", assetId, name: "鲸鱼娘开心", originalImageName: "whale.webp", userImageName: "", src: gallerySrc,
    }] : [];
    const installedAssetRegistry = { [assetId]: { type: "user" as const, assetId, src, hitTestSrc: src } };
    await seedSandboxPreferences(storage, {
      petScale: 1,
      dividerPercent: 50,
      restConfig: DEFAULT_PET_REST_CONFIG,
      actionEditorActionGroupSettings: {},
      appearanceRefs,
      appearanceSources,
      galleryItems,
      actionGroupMaterialPools: [],
      suiteLibrary: { activeSuiteId: "whale-suite", suites: [{
        id: "whale-suite", name: "鲸鱼娘", provenance: { type: provenance },
        appearanceRefs, appearanceSources, galleryItems,
        actionEditorActionGroupSettings: {}, createdActionGroups: [], actionGroupMaterialPools: [],
      }] },
      installedAssetRegistry,
    });
    const before = readSandboxPreferences(storage);
    if (membership) {
      getActiveSuite(before).galleryItems[0].src = gallerySrc;
      // Patch only this in-memory Storage fixture so mount/refresh also read
      // the differently encoded URL, not just the catalog snapshot above.
      const key = PREFERENCES_SANDBOX_STORAGE_KEY.canonical;
      const raw = JSON.parse(storage.getItem(key)!);
      getActiveSuite(raw.preferences).galleryItems[0].src = gallerySrc;
      raw.preferences.localAppState.galleryItems[0].src = gallerySrc;
      storage.setItem(key, JSON.stringify(raw));
    }
    const catalog = createActionEditorPickerCatalog({
      appearance: createTestAppearance(), bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS, preferencesSnapshot: before,
    });
    expect(catalog.systemItems).toEqual([]);
    expect(catalog.galleryItems).toHaveLength(1);
    const chosen = catalog.galleryItems[0];
    expect(resolveActionEditorPickerItemAssetRef(chosen)).toEqual({ type: "user", assetId });
    const dispose = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage, installedAssetRegistry });
    if (manager) openBlueprintMaterialPool(root, "rest-phone");
    else openRestPhoneActionEditorPicker(root);
    const button = root.querySelector<HTMLButtonElement>(manager
      ? `[data-action-editor-material-add="rest-phone"][data-action-editor-material-catalog-item="${chosen.id}"]`
      : `[data-action-editor-picker-item="${chosen.id}"]`);
    expect(button).not.toBeNull();
    if (!manager) expect(decodeURIComponent(button?.querySelector("img")?.getAttribute("src") ?? "")).toBe(decodeURIComponent(chosen.src));
    button?.click();
    await flushMicrotasks(32);
    const saved = readSandboxPreferences(storage);
    const pool = getActionGroupMaterialPool(saved, "rest-phone");
    expect(pool?.coverMaterialId).toEqual(expect.any(String));
    expect(pool?.materialRefs).toEqual([{ materialId: pool?.coverMaterialId, assetRef: { type: "user", assetId }, enabled: true, label: membership ? "鲸鱼娘开心" : "expression-happy" }]);
    expect(pool?.coverAssetRef).toEqual({ type: "user", assetId });
    expect(getActiveSuite(saved)?.actionGroupsV2?.groups.find((group) => group.id === "rest-phone")?.visual.materialPool.materials)
      .toEqual([expect.objectContaining({ assetRef: { type: "user", assetId } })]);
    expect(root.querySelector("[data-action-editor-picker]")).toBeNull();
    dispose();
  });

  it("keeps default catalog system identities and never assigns them to unknown custom sources", () => {
    expect(createSystemGalleryItems(createTestAppearance())).toEqual([]);
    const catalog = createActionEditorPickerCatalog({
      appearance: createTestAppearance(), bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
      preferencesSnapshot: loadPetPreferences(createStorageStub()),
    });
    const idle = catalog.systemItems.find((item) => item.id === "idle");
    expect(idle).toBeDefined();
    expect(resolveActionEditorPickerItemAssetRef(idle!)).toEqual({ type: "system", assetId: "default-pet/idle" });
    expect(idle?.src).toBe(BUILT_IN_ASSET_REGISTRY["default-pet/idle"].src);
    expect(catalog.systemItems.some((item) => item.id === "bundled-xiaoz-rest-phone-2")).toBe(true);
    const preferences = createEditablePetPreferences();
    getActiveSuite(preferences).appearanceRefs = {};
    getActiveSuite(preferences).galleryItems = [];
    preferences.appearanceSources = { idle: "/custom-unknown.webp" };
    const legacyCatalog = createActionEditorPickerCatalog({
      appearance: createTestAppearance(), bundledGalleryItems: [], preferencesSnapshot: preferences,
    });
    expect(legacyCatalog.systemItems).toEqual([]);
    expect(legacyCatalog.galleryItems[0].src).toBe("/custom-unknown.webp");
    expect(resolveActionEditorPickerItemAssetRef(legacyCatalog.galleryItems[0])).toBeUndefined();
    const root = document.createElement("div");
    root.innerHTML = renderActionEditorPickerItemsMarkup({
      pickerItems: legacyCatalog.allItems, activeCurrentItemId: null, appliedItemId: null,
      preferencesSnapshot: preferences,
    });
    expect(root.querySelector<HTMLButtonElement>("button")?.disabled).toBe(true);
  });

  it("dismisses a user material editor when another window activates the built-in pet", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);
    await seedEditableSuitePreferences(storage);
    const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
    openBlueprintMaterialPool(root, "rest-phone");
    expect(root.querySelector("[data-action-editor-material-manager-modal]")).not.toBeNull();

    commitSandboxPreferencesFromAnotherWindow(storage, preferences =>
      setActiveSuiteInPreferences(preferences, "default-suite"));
    await flushMicrotasks(12);
    expect(root.querySelector("[data-action-workflow-blueprint-root]")).not.toBeNull();
    expect(root.querySelector("[data-action-editor-material-manager-modal]")).toBeNull();
    expect(root.querySelector("[data-action-workflow-create-action]")).toBeNull();

    commitSandboxPreferencesFromAnotherWindow(storage, preferences =>
      setActiveSuiteInPreferences(preferences, "user-suite"));
    await flushMicrotasks(12);
    expect(root.querySelector("[data-action-editor-material-manager-modal]")).toBeNull();
    expect(root.querySelector("[data-action-workflow-create-action]")).not.toBeNull();
    cleanup();
  });

  it("restores default materials from the material pool menu through canonical suite state", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);
    const originalPreferences = createEditablePetPreferences();
    const modifiedPool = getActionGroupMaterialPool(originalPreferences, "rest-phone");
    if (!modifiedPool) throw new Error("Expected default material pool");
    const customizedPreferences = updateActiveSuite(originalPreferences, {
      actionGroupMaterialPools: (originalPreferences.actionGroupMaterialPools ?? []).map((pool) =>
        pool.actionGroupId === "rest-phone"
          ? { ...pool, materialRefs: pool.materialRefs.slice(0, 1) }
          : pool,
      ),
    });
    await seedSandboxPreferences(storage, customizedPreferences);
    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
      bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
    });
    openBlueprintMaterialPool(root, "rest-phone");
    expect(root.querySelectorAll("[data-action-editor-material-item]")).toHaveLength(1);
    expect(root.querySelector("[data-action-editor-material-back]")).toBeNull();
    expect(root.querySelector('[data-console-target="blueprint"]')).not.toBeNull();

    const menu = root.querySelector<HTMLElement>("[data-action-editor-material-pool-menu]");
    const trigger = root.querySelector<HTMLButtonElement>("[data-action-editor-material-pool-menu-trigger]");
    expect(menu?.hidden).toBe(true);
    trigger?.click();
    expect(menu?.hidden).toBe(false);
    expect(trigger?.getAttribute("aria-expanded")).toBe("true");
    // ZP-2026-0097.5：素材池菜单项接共享 pet-ui-menu__item。
    const poolMenuItems = Array.from(menu?.querySelectorAll("[role='menuitem']") ?? []);
    expect(poolMenuItems.length).toBeGreaterThan(0);
    for (const item of poolMenuItems) {
      expect(item.classList.contains("pet-ui-menu__item")).toBe(true);
      expect(item.classList.contains("pet-context-menu__action")).toBe(false);
    }
    trigger?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(menu?.hidden).toBe(true);
    trigger?.click();
    root.querySelector<HTMLButtonElement>('[data-action-editor-reset-action-group-image="rest-phone"]')?.click();

    await flushMicrotasks(12);
    const restored = readSandboxPreferences(storage);
    expect(getActionGroupMaterialAssetIds(restored, "rest-phone")).toEqual(["default-pet/free-activity"]);
    expect(restored.actionGroupsV2?.groups.find((group) => group.id === "rest-phone")?.visual.materialPool.materials).toHaveLength(1);
    expect(restored.triggerBindings).toEqual(originalPreferences.triggerBindings);
    expect(root.querySelector('[data-action-editor-material-manager="rest-phone"]')).not.toBeNull();
    expect(root.querySelector("[data-action-editor-material-pool-menu]")?.hasAttribute("hidden")).toBe(true);
    expect(toastControllerShowMock).toHaveBeenLastCalledWith({
      title: "已恢复默认素材",
      message: "玩手机",
      tone: "success",
    });
    root.querySelector<HTMLButtonElement>('[data-console-target="blueprint"]')?.click();
    expect(root.querySelector("[data-action-workflow-blueprint-root]")).not.toBeNull();
  });

  it("previews a pool material at full size and restores focus when the preview closes", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);
    document.body.append(root);
    await seedEditableSuitePreferences(storage);
    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
      bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
    });
    openBlueprintMaterialPool(root, "rest-phone");
    await flushMicrotasks(12);

    const opener = root.querySelector<HTMLButtonElement>(
      "[data-action-editor-material-preview-open]",
    );
    const preview = root.querySelector<HTMLElement>(
      "[data-action-editor-material-preview]",
    );
    const image = preview?.querySelector<HTMLImageElement>(
      "[data-action-editor-material-preview-image]",
    );
    const label = preview?.querySelector<HTMLElement>(
      "[data-action-editor-material-preview-label]",
    );
    const close = preview?.querySelector<HTMLElement>(
      "[data-action-editor-material-preview-dismiss]",
    );

    expect(opener?.tagName).toBe("BUTTON");
    expect(opener?.getAttribute("aria-label")).toContain("预览");
    expect(preview?.hidden).toBe(true);
    expect(root.isConnected).toBe(true);
    expect(preview?.isConnected).toBe(true);

    opener?.focus();
    opener?.click();
    expect(preview?.isConnected).toBe(true);
    expect(preview?.hidden).toBe(false);
    expect(image?.getAttribute("src")).toBe(
      opener?.dataset.actionEditorMaterialPreviewSrc,
    );
    expect(label?.textContent).toBe(
      opener?.dataset.actionEditorMaterialPreviewLabel,
    );
    expect(document.activeElement).toBe(close);

    close?.click();
    expect(preview?.hidden).toBe(true);
    expect(document.activeElement).toBe(opener);

    opener?.click();
    expect(preview?.hidden).toBe(false);
    opener?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(preview?.hidden).toBe(true);
    expect(document.activeElement).toBe(opener);
    expect(root.querySelector('[data-action-editor-material-manager="rest-phone"]')).not.toBeNull();
  });

  it("keeps the current pool and menu when restoring materials cannot be saved", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);
    await seedEditableSuitePreferences(storage);
    await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
    openBlueprintMaterialPool(root, "rest-phone");
    await flushMicrotasks(12);
    const before = readSandboxPreferences(storage);
    const materialManager = root.querySelector('[data-action-editor-material-manager="rest-phone"]');
    vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("disk full"); });
    root.querySelector<HTMLButtonElement>("[data-action-editor-material-pool-menu-trigger]")?.click();
    root.querySelector<HTMLButtonElement>('[data-action-editor-reset-action-group-image="rest-phone"]')?.click();
    await flushMicrotasks(12);
    expect(readSandboxPreferences(storage)).toEqual(before);
    expect(root.querySelector('[data-action-editor-material-manager="rest-phone"]')).toBe(materialManager);
    expect(root.querySelector<HTMLElement>("[data-action-editor-material-pool-menu]")?.hidden).toBe(false);
    expect(toastControllerShowMock).toHaveBeenLastCalledWith({
      title: "恢复失败",
      message: "素材未能保存，请重试。",
    });
  });

  it("restores a created action material pool without changing its behavior or other actions", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);
    const initial = updateActiveSuite(createEditablePetPreferences(), {
      createdActionGroups: [{
        id: "user-material-reset",
        name: "备用表情",
        stateGroupId: "expression",
        visualSlot: "expression",
        durationMs: 7_500,
        selectedAppliedActionId: "expression-pop",
        assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
      }],
    });
    await seedSandboxPreferences(storage, initial);
    await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
    openBlueprintMaterialPool(root, "user-material-reset");
    expect(root.querySelectorAll("[data-action-editor-material-item]")).toHaveLength(1);
    root.querySelector<HTMLButtonElement>("[data-action-editor-material-pool-menu-trigger]")?.click();
    root.querySelector<HTMLButtonElement>('[data-action-editor-reset-action-group-image="user-material-reset"]')?.click();
    await flushMicrotasks(12);
    const restored = readSandboxPreferences(storage);
    expect(restored.actionGroupsV2?.groups.find((group) => group.id === "user-material-reset")?.visual.materialPool.materials).toEqual([
      expect.objectContaining({ assetRef: { type: "system", assetId: "default-pet/expression" } }),
    ]);
    expect(restored.createdActionGroups[0]).toMatchObject({
      id: "user-material-reset",
      name: "备用表情",
      durationMs: 7_500,
      selectedAppliedActionId: "expression-pop",
    });
    expect(restored.createdActionGroups[0]?.assetRef).toEqual({ type: "system", assetId: "default-pet/expression" });
    expect(restored.triggerBindings).toEqual(initial.triggerBindings);
    expect(getActionGroupMaterialPool(restored, "expression")).toEqual(getActionGroupMaterialPool(initial, "expression"));
    expect(root.querySelector('[data-action-editor-material-manager="user-material-reset"]')).not.toBeNull();
  });

  it("opens the actionEditor picker as a secondary window without leaving the assets list", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
      bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
    });

    openRestPhoneActionEditorPicker(root);

    expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();
    expect(
      root.querySelector('[data-action-editor-picker-modal="rest-phone"]'),
    ).not.toBeNull();
    expect(
      root.querySelector(".pet-ui-secondary-window"),
    ).not.toBeNull();
    expect(root.querySelector("[data-action-editor-action-card]")).not.toBeNull();
    expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
    expect(root.querySelector("[data-gallery-selection-slot]")).toBeNull();
    expect(root.querySelector("[data-gallery-apply]")).toBeNull();
    await flushMicrotasks(12);
    expectDefaultSuiteRestPhoneSource(readSandboxPreferences(storage));
    expect(getActionGroupMaterialAssetIds(readSandboxPreferences(storage), "rest-phone")).toEqual([
      "default-pet/idle",
    ]);
    expect(
      root.querySelector("[data-action-editor-state-group-entry]"),
    ).toBeNull();
  });

  it("opens the same actionEditor picker secondary window from the preview trigger without switching to gallery mode", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root, "preview");

    expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();
    expect(
      root.querySelector('[data-action-editor-picker-modal="rest-phone"]'),
    ).not.toBeNull();
    expect(root.querySelector("[data-action-editor-action-card]")).not.toBeNull();
    expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
    expect(root.querySelector("[data-gallery-selection-slot]")).toBeNull();
    expect(root.querySelector("[data-gallery-apply]")).toBeNull();
  });

  it("shows the selected action context on the actionEditor picker secondary window", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {
        "feedback-shy": {
          durationMs: 7000,
          selectedAppliedActionId: "expression-angry-pop",
        },
      },
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAssetsPanel(root);
    getActionEditorActionCard(root, "feedback-shy")
      .querySelector<HTMLElement>(
        '[data-action-editor-choose-library="feedback-shy"]',
      )
      ?.click();

    expect(root.textContent).toContain("当前模板：强力回弹");
  });

  it("closes the actionEditor picker secondary window without leaving the assets list", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage);
    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    expect(
      root.querySelector('[data-action-editor-picker-modal="rest-phone"]'),
    ).not.toBeNull();

    root
      .querySelector<HTMLButtonElement>("[data-action-editor-picker-close]")
      ?.click();

    expect(root.querySelector("[data-action-editor-picker-modal]")).toBeNull();
    expect(root.querySelector("[data-action-editor-action-card]")).not.toBeNull();
  });

  it("manages action group material pools from the material manager", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        bundledPhoneItem,
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
        {
          id: "gallery-2",
          assetId: "user:gallery-2",
          name: "Happy pose",
          originalImageName: "happy-pose.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-happy",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
      bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
    });

    openActionEditorAssetsPanel(root);

    const clickMaterialAction = (selector: string): void => {
      const action = root.querySelector<HTMLButtonElement>(selector);

      if (!action) {
        const availableActions = Array.from(
          root.querySelectorAll<HTMLButtonElement>(
            "[data-action-editor-material-add], [data-action-editor-picker-item], [data-action-editor-add-material]",
          ),
        )
          .map(
            (candidate) =>
              `${candidate.dataset.actionEditorMaterialAdd ?? candidate.dataset.actionEditorPickerItem ?? candidate.dataset.actionEditorAddMaterial}:${candidate.dataset.actionEditorMaterialCatalogItem ?? ""}`,
          )
          .join(", ");
        throw new Error(
          `Expected material action ${selector} to mount. Available: ${availableActions}`,
        );
      }

      action.click();
    };

    getActionEditorActionCard(root, "rest-phone")
      .querySelector<HTMLButtonElement>(
        '[data-action-editor-add-material="rest-phone"]',
      )
      ?.click();
    clickMaterialAction('[data-action-editor-picker-item="gallery-2"]');
    await flushMicrotasks(32);
    root.querySelector<HTMLButtonElement>("[data-action-editor-picker-close]")?.click();
    openBlueprintMaterialPool(root, "rest-phone");
    clickMaterialAction('[data-action-editor-material-add="rest-phone"][data-action-editor-material-catalog-item="bundled-xiaoz-rest-phone-2"]');

    await flushMicrotasks(12);
    let preferences = readSandboxPreferences(storage);

    const restPhonePool = getActionGroupMaterialPool(preferences, "rest-phone");
    expect(restPhonePool).toMatchObject({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "system", assetId: "default-pet/idle" },
      materialRefs: [
        {
          assetRef: { type: "system", assetId: "default-pet/idle" },
          clipRef: { id: "phone", enabled: true },
          enabled: true,
        },
        {
          assetRef: { type: "user", assetId: "user:gallery-2" },
          enabled: true,
          label: "Happy pose",
        },
        {
          assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
          enabled: true,
        },
      ],
    });
    expect(
      getActiveSuite(preferences)?.actionGroupMaterialPools?.find(
        (pool) => pool.actionGroupId === "rest-phone",
      ),
    ).toMatchObject({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "system", assetId: "default-pet/idle" },
      materialRefs: restPhonePool?.materialRefs,
    });

    root.querySelector<HTMLElement>("[data-action-editor-material-back]")?.click();
    await flushMicrotasks(12);
    openActionEditorAssetsPanel(root);
    const restPhoneCard = getActionEditorActionCard(root, "rest-phone");

    restPhoneCard.click();
    getActionEditorActionCard(root, "rest-phone")
      .querySelector<HTMLButtonElement>('[data-action-editor-action-group-menu-trigger="rest-phone"]')
      ?.click();
    getActionEditorActionCard(root, "rest-phone")
      .querySelector<HTMLButtonElement>('[data-action-editor-manage-materials="rest-phone"]')
      ?.click();

    expect(
      root.querySelector('[data-action-editor-material-manager="rest-phone"]'),
    ).not.toBeNull();

    clickMaterialAction(
      '[data-action-editor-material-cover="rest-phone"][data-action-editor-material-ref="user:user:gallery-2"]',
    );
    clickMaterialAction(
      '[data-action-editor-material-toggle="rest-phone"][data-action-editor-material-ref="system:default-pet/idle"]',
    );

    await flushMicrotasks(12);
    preferences = readSandboxPreferences(storage);

    expect(getActionGroupMaterialPool(preferences, "rest-phone")?.coverAssetRef).toEqual({
      type: "user",
      assetId: "user:gallery-2",
    });
    expect(
      getActionGroupMaterialPool(preferences, "rest-phone")?.materialRefs.find(
        (materialRef) => materialRef.assetRef.assetId === "user:gallery-1",
      )?.enabled,
    ).toBeUndefined();
    expect(
      getActionGroupMaterialPool(preferences, "rest-phone")?.materialRefs.find(
        (materialRef) =>
          materialRef.assetRef.assetId === "default-pet/idle",
      )?.enabled,
    ).toBe(false);

    clickMaterialAction(
      '[data-action-editor-material-toggle="rest-phone"][data-action-editor-material-ref="user:user:gallery-2"]',
    );

    await flushMicrotasks(12);
    preferences = readSandboxPreferences(storage);

    expect(getActionGroupMaterialPool(preferences, "rest-phone")?.coverAssetRef).toEqual({
      type: "system",
      assetId: "bundled/xiaoz-rest-phone-2",
    });
    expect(
      getActionGroupMaterialPool(preferences, "rest-phone")?.materialRefs.find(
        (materialRef) => materialRef.assetRef.assetId === "user:gallery-2",
      )?.enabled,
    ).toBe(false);

    clickMaterialAction(
      '[data-action-editor-material-toggle="rest-phone"][data-action-editor-material-ref="user:user:gallery-2"]',
    );
    clickMaterialAction(
      '[data-action-editor-material-cover="rest-phone"][data-action-editor-material-ref="user:user:gallery-2"]',
    );

    await flushMicrotasks(12);
    preferences = readSandboxPreferences(storage);

    expect(getActionGroupMaterialPool(preferences, "rest-phone")?.coverAssetRef).toEqual({
      type: "user",
      assetId: "user:gallery-2",
    });

    clickMaterialAction(
      '[data-action-editor-material-remove="rest-phone"][data-action-editor-material-ref="user:user:gallery-2"]',
    );

    await flushMicrotasks(12);
    preferences = readSandboxPreferences(storage);

    expect(getActionGroupMaterialPool(preferences, "rest-phone")).toMatchObject({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
      materialRefs: [
          {
            assetRef: { type: "system", assetId: "default-pet/idle" },
            enabled: false,
          },
          {
            assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
            enabled: true,
          },
      ],
    });
    expect(toastControllerShowMock).toHaveBeenCalledWith({
      title: "素材已移除",
      message: "user:user:gallery-2",
      tone: "success",
    });

    expect(root.querySelectorAll("[data-action-editor-material-item]")).toHaveLength(2);
    expect(
      root.querySelector('[data-action-editor-material-count="rest-phone"]')?.textContent,
    ).toBe("2 张素材");
  });

  it("updates the material manager immediately when adding and removing a catalog item", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openBlueprintMaterialPool(root, "rest-phone");

    const addAction = root.querySelector<HTMLButtonElement>(
      '[data-action-editor-material-add="rest-phone"][data-action-editor-material-catalog-item="gallery-1"]',
    );
    expect(addAction).not.toBeNull();
    addAction?.click();
    await flushMicrotasks(12);

    expect(
      root.querySelector('[data-action-editor-material-item="user:user:gallery-1"]'),
    ).not.toBeNull();
    expect(
      root.querySelector('[data-action-editor-material-count="rest-phone"]')?.textContent,
    ).toBe("2 张素材");

    const removeAction = root.querySelector<HTMLButtonElement>(
      '[data-action-editor-material-remove="rest-phone"][data-action-editor-material-ref="user:user:gallery-1"]',
    );
    expect(removeAction).not.toBeNull();
    removeAction?.click();
    await flushMicrotasks(12);

    expect(
      root.querySelector('[data-action-editor-material-item="user:user:gallery-1"]'),
    ).toBeNull();
    expect(
      root.querySelector('[data-action-editor-material-count="rest-phone"]')?.textContent,
    ).toBe("1 张素材");
  });

  it("keeps the advanced editor free of material switching controls", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      actionGroupMaterialPools: [
        {
          actionGroupId: "rest-phone",
          coverAssetRef: { type: "system", assetId: "default-pet/rest-phone" },
          materialRefs: [
            {
              assetRef: { type: "system", assetId: "default-pet/rest-phone" },
              enabled: true,
              label: "手机动作组",
            },
            {
              assetRef: { type: "user", assetId: "user:gallery-1" },
              enabled: true,
              label: "Quiet idle",
            },
          ],
        },
      ],
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
        {
          id: "gallery-2",
          assetId: "user:gallery-2",
          name: "Happy pose",
          originalImageName: "happy-pose.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-happy",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAdvancedEditor(root);

    expect(
      root.querySelector('[data-action-editor-switch-material="rest-phone"]'),
    ).toBeNull();
    expect(
      root.querySelector('[data-action-editor-add-material="rest-phone"]'),
    ).toBeNull();
    expect(
      root.querySelector("[data-action-editor-material-menu-trigger]"),
    ).toBeNull();
    expect(
      root.querySelector(".pet-action-editor-material-preview__rail-head"),
    ).toBeNull();
    expect(
      root.querySelector(".pet-action-editor-gallery-row__material-caption"),
    ).toBeNull();
    expect(
      root.querySelector(
        ".pet-action-editor-gallery-row__material-tile--image-only",
      ),
    ).not.toBeNull();
    expect(
      root.querySelector(
        ".pet-action-editor-gallery-row__material-tile--image-only [data-action-editor-preview-material]",
      ),
    ).not.toBeNull();
    expect(
      root.querySelector('[data-action-editor-manage-materials="rest-phone"]'),
    ).toBeNull();
    expect(root.querySelector("[data-action-editor-picker]")).toBeNull();
    expect(root.textContent).not.toContain("切换素材");

    await flushMicrotasks(12);
    const preferences = readSandboxPreferences(storage);

    expect(preferences.appearanceSources["free-activity"]).toBe("/rest-phone.webp");
    expect(getActionGroupMaterialPool(preferences, "rest-phone")).toMatchObject({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "system", assetId: "default-pet/rest-phone" },
      materialRefs: [
        {
          assetRef: { type: "system", assetId: "default-pet/rest-phone" },
          enabled: true,
          label: "手机动作组",
        },
        {
          assetRef: { type: "user", assetId: "user:gallery-1" },
          enabled: true,
          label: "Quiet idle",
        },
      ],
    });
  });

  it("renders and persists suite trigger bindings from action-group cards", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage);
    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAdvancedEditor(root);

    expect(root.querySelector("[data-action-editor-workspace]")).not.toBeNull();
    expect(root.querySelector("[data-action-editor-list-workspace]")).not.toBeNull();
    expect(root.querySelector("[data-action-editor-advanced-toolbar]")).not.toBeNull();
    expect(root.querySelector("[data-action-editor-inspector]")).not.toBeNull();
    expect(
      root.querySelector("[data-action-editor-trigger-bindings]"),
    ).toBeNull();

    const getTriggerSource = (
      actionGroupId: string,
      token: string,
    ): HTMLSelectElement => {
      getActionEditorActionCard(root, actionGroupId);
      const source = root.querySelector<HTMLSelectElement>(
        `[data-action-editor-trigger-rule="${actionGroupId}"][data-action-editor-trigger-current-token="${token}"] [data-action-editor-trigger-source]`,
      );

      if (!source) {
        throw new Error(
          `Expected ${actionGroupId} trigger binding control to mount`,
        );
      }

      return source;
    };

    const headBindingSource = getTriggerSource(
      "feedback-head-pat",
      "pet-click.head",
    );
    const bodyBindingSource = getTriggerSource(
      "feedback-shy",
      "pet-click.body",
    );
    const contextMenuBindingSource = getTriggerSource(
      "feedback-phone-call",
      "context-menu.feedback",
    );
    const schedulerRestPhoneSource = getTriggerSource(
      "rest-phone",
      "scheduler.free-activity",
    );
    const aiStarryBindingSource = getTriggerSource(
      "expression",
      "ai.action.expression",
    );
    const aiSingingBindingSource = getTriggerSource(
      "expression-singing",
      "ai.action.expression-singing",
    );
    const aiCryingBindingSource = getTriggerSource(
      "expression-crying",
      "ai.action.expression-crying",
    );
    const aiAngryBindingSource = getTriggerSource(
      "expression-angry",
      "ai.action.expression-angry",
    );
    const aiHappyBindingSource = getTriggerSource(
      "expression-happy",
      "ai.action.expression-happy",
    );
    const aiSleepyBindingSource = getTriggerSource(
      "expression-sleepy",
      "ai.action.expression-sleepy",
    );
    const aiSmugBindingSource = getTriggerSource(
      "expression-smug",
      "ai.action.expression-smug",
    );
    const aiConfusedBindingSource = getTriggerSource(
      "expression-confused",
      "ai.action.expression-confused",
    );

    expect(headBindingSource.value).toBe("user");
    expect(bodyBindingSource.value).toBe("user");
    expect(contextMenuBindingSource.value).toBe("user");
    expect(schedulerRestPhoneSource.value).toBe("scheduler");
    expect(aiStarryBindingSource.value).toBe("ai");
    expect(aiSingingBindingSource.value).toBe("ai");
    expect(aiCryingBindingSource.value).toBe("ai");
    expect(aiAngryBindingSource.value).toBe("ai");
    expect(aiHappyBindingSource.value).toBe("ai");
    expect(aiSleepyBindingSource.value).toBe("ai");
    expect(aiSmugBindingSource.value).toBe("ai");
    expect(aiConfusedBindingSource.value).toBe("ai");
    expect(
      root.querySelector(
        '[data-action-editor-trigger-rule="feedback-shy"][data-action-editor-trigger-current-token="ai.expression.shy"]',
      ),
    ).toBeNull();

    aiHappyBindingSource.value = "user";
    aiHappyBindingSource.dispatchEvent(new Event("change", { bubbles: true }));

    await flushMicrotasks(12);
    expect(readSandboxPreferences(storage).triggerBindings["pet-click.head"]).toBe(
      "expression-happy",
    );
    expect(
      getActiveSuite(readSandboxPreferences(storage))?.triggerBindings?.[
        "pet-click.head"
      ],
    ).toBe("expression-happy");
    await flushMicrotasks(12);
    expect(
      readSandboxPreferences(storage).triggerBindings["ai.action.expression-happy"],
    ).toBeNull();
    expect(toastControllerShowMock).toHaveBeenCalledWith({
      title: "触发映射已保存",
      message: "开心表情组",
      tone: "success",
    });

    const nextExpressionHappyHeadSource = getTriggerSource(
      "expression-happy",
      "pet-click.head",
    );

    expect(nextExpressionHappyHeadSource.value).toBe("user");
    nextExpressionHappyHeadSource.value = "none";
    nextExpressionHappyHeadSource.dispatchEvent(
      new Event("change", { bubbles: true }),
    );

    await flushMicrotasks(12);
    expect(
      readSandboxPreferences(storage).triggerBindings["pet-click.head"],
    ).toBeNull();
  });

  it("closes the actionEditor picker secondary window and keeps the flat actionEditor action list", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    const closeAction = root.querySelector<HTMLElement>(
      "[data-action-editor-picker-close]",
    );

    if (!closeAction) {
      throw new Error("Expected actionEditor picker close action to mount");
    }

    closeAction.click();

    expect(root.querySelector("[data-action-editor-picker]")).toBeNull();
    expect(
      root.querySelector('[data-action-editor-action-card="rest-phone"]'),
    ).not.toBeNull();
    expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
  });

  it("opens the actionEditor picker secondary window with lightweight picker chrome without switching to gallery mode", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
        {
          id: "gallery-2",
          assetId: "user:gallery-2",
          name: "Happy pose",
          originalImageName: "happy-pose.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-happy",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    const pickerDialog = root.querySelector<HTMLElement>(
      '[data-action-editor-picker-modal="rest-phone"]',
    );
    const pickerSearch = root.querySelector<HTMLInputElement>(
      "[data-action-editor-picker-search]",
    );
    const pickerSearchIcon = root.querySelector<SVGElement>(
      "[data-action-editor-picker-search-icon]",
    );

    expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();
    expect(pickerDialog).not.toBeNull();
    expect(
      root.querySelector("[data-action-editor-picker-preview]"),
    ).toBeNull();
    expect(pickerSearch).not.toBeNull();
    expect(pickerSearchIcon).not.toBeNull();
    expect(
      root.querySelector(
        ".pet-ui-secondary-window__header [data-action-editor-picker-close]",
      ),
    ).not.toBeNull();
    expect(
      root.querySelector("[data-action-editor-picker-back]"),
    ).toBeNull();
    expect(
      root.querySelector<HTMLElement>(
        ".pet-ui-secondary-window__header [data-action-editor-picker-close]",
      )
        ?.textContent,
    ).toContain("×");
    expect(
      root.querySelector("[data-action-editor-picker-close] svg"),
    ).toBeNull();
    expect(
      root.querySelector("[data-action-editor-picker-feedback]"),
    ).toBeNull();
    expect(pickerDialog?.textContent).toContain("Action Material");
    expect(pickerDialog?.textContent).toContain("玩手机");
    expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
    expect(
      root.querySelector('[data-action-editor-picker-modal="rest-phone"]'),
    ).not.toBeNull();
    expect(root.querySelector("[data-action-editor-action-card]")).not.toBeNull();
  });

  it("updates the lightweight picker current item on hover without restoring the removed preview block", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
        {
          id: "gallery-2",
          assetId: "user:gallery-2",
          name: "Happy pose",
          originalImageName: "happy-pose.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-happy",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    const appliedItem = root.querySelector<HTMLElement>(
      '[data-action-editor-picker-item="gallery-1"]',
    );
    const item = root.querySelector<HTMLElement>(
      '[data-action-editor-picker-item="gallery-2"]',
    );

    if (!appliedItem || !item) {
      throw new Error("Expected actionEditor picker items to mount");
    }

    expect(
      root.querySelectorAll('[data-action-editor-picker-item-current="true"]'),
    ).toHaveLength(1);
    expect(
      root.querySelector("[data-action-editor-picker-preview]"),
    ).toBeNull();

    item.dispatchEvent(new Event("mouseenter", { bubbles: true }));

    expect(
      root
        .querySelector('[data-action-editor-picker-item="gallery-2"]')
        ?.getAttribute("data-action-editor-picker-item-current"),
    ).toBe("true");
    expect(
      root
        .querySelector('[data-action-editor-picker-item="gallery-1"]')
        ?.getAttribute("data-action-editor-picker-item-current"),
    ).toBe("false");
    expect(
      root.querySelector("[data-action-editor-picker-preview]"),
    ).toBeNull();
  });

  it("resets the lightweight picker current item to the applied item when hover ends", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "data:image/png;base64,gallery-idle",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
        {
          id: "gallery-2",
          assetId: "user:gallery-2",
          name: "Happy pose",
          originalImageName: "happy-pose.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-happy",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    const hoveredItem = root.querySelector<HTMLElement>(
      '[data-action-editor-picker-item="gallery-2"]',
    );
    const appliedItem = root.querySelector<HTMLElement>(
      '[data-action-editor-picker-item="gallery-1"]',
    );

    if (!hoveredItem || !appliedItem) {
      throw new Error("Expected actionEditor picker items to mount");
    }

    hoveredItem.dispatchEvent(new Event("mouseenter", { bubbles: true }));
    hoveredItem.dispatchEvent(new Event("mouseleave", { bubbles: true }));

    expect(
      root
        .querySelector('[data-action-editor-picker-item="gallery-1"]')
        ?.getAttribute("data-action-editor-picker-item-applied"),
    ).toBe("true");
    expect(
      root
        .querySelector('[data-action-editor-picker-item="gallery-1"]')
        ?.getAttribute("data-action-editor-picker-item-current"),
    ).toBe("true");
    expect(
      root
        .querySelector('[data-action-editor-picker-item="gallery-2"]')
        ?.getAttribute("data-action-editor-picker-item-current"),
    ).toBe("false");
    expect(
      root.querySelector("[data-action-editor-picker-preview]"),
    ).toBeNull();
  });

  it("updates the lightweight picker current item on keyboard focus and resets it on blur", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "data:image/png;base64,gallery-idle",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
        {
          id: "gallery-2",
          assetId: "user:gallery-2",
          name: "Happy pose",
          originalImageName: "happy-pose.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-happy",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    const appliedItem = root.querySelector<HTMLElement>(
      '[data-action-editor-picker-item="gallery-1"]',
    );
    const focusedItem = root.querySelector<HTMLElement>(
      '[data-action-editor-picker-item="gallery-2"]',
    );

    if (!appliedItem || !focusedItem) {
      throw new Error("Expected actionEditor picker items to mount");
    }

    focusedItem.dispatchEvent(new FocusEvent("focus", { bubbles: true }));

    expect(
      root
        .querySelector('[data-action-editor-picker-item="gallery-2"]')
        ?.getAttribute("data-action-editor-picker-item-current"),
    ).toBe("true");
    expect(
      root
        .querySelector('[data-action-editor-picker-item="gallery-1"]')
        ?.getAttribute("data-action-editor-picker-item-current"),
    ).toBe("false");

    root
      .querySelector<HTMLElement>(
        '[data-action-editor-picker-item="gallery-2"]',
      )
      ?.dispatchEvent(new FocusEvent("blur", { bubbles: true }));

    expect(
      root
        .querySelector('[data-action-editor-picker-item="gallery-1"]')
        ?.getAttribute("data-action-editor-picker-item-current"),
    ).toBe("true");
    expect(
      root
        .querySelector('[data-action-editor-picker-item="gallery-2"]')
        ?.getAttribute("data-action-editor-picker-item-current"),
    ).toBe("false");
    expect(
      root.querySelector("[data-action-editor-picker-preview]"),
    ).toBeNull();
  });

  it("keeps actionEditor picker search focus and value while filtering results", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);
    document.body.append(root);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
        {
          id: "gallery-2",
          assetId: "user:gallery-2",
          name: "Happy pose",
          originalImageName: "happy-pose.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-happy",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    const searchInput = root.querySelector<HTMLInputElement>(
      "[data-action-editor-picker-search]",
    );

    if (!searchInput) {
      throw new Error("Expected actionEditor picker search input to mount");
    }

    searchInput.focus();
    searchInput.value = "Happy";
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));

    expect(root.querySelector("[data-action-editor-picker-search]")).toBe(
      searchInput,
    );
    expect(document.activeElement).toBe(searchInput);
    expect(searchInput.value).toBe("Happy");
    expect(
      root.querySelector('[data-action-editor-picker-item="gallery-2"]'),
    ).not.toBeNull();
    expect(
      root.querySelector('[data-action-editor-picker-item="gallery-1"]'),
    ).toBeNull();
    expect(
      root.querySelector('[data-action-editor-picker-item="idle"]'),
    ).toBeNull();
  });

  it("keeps keyboard focus on the same picker item while current-item styling updates on focus", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);
    document.body.append(root);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "data:image/png;base64,gallery-idle",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
        {
          id: "gallery-2",
          assetId: "user:gallery-2",
          name: "Happy pose",
          originalImageName: "happy-pose.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-happy",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    const pickerItem = root.querySelector<HTMLButtonElement>(
      '[data-action-editor-picker-item="gallery-2"]',
    );

    if (!pickerItem) {
      throw new Error("Expected actionEditor picker item to mount");
    }

    pickerItem.focus();

    expect(
      root.querySelector('[data-action-editor-picker-item="gallery-2"]'),
    ).toBe(pickerItem);
    expect(document.activeElement).toBe(pickerItem);
    expect(
      root
        .querySelector('[data-action-editor-picker-item="gallery-2"]')
        ?.getAttribute("data-action-editor-picker-item-current"),
    ).toBe("true");
    expect(
      root
        .querySelector('[data-action-editor-picker-item="gallery-1"]')
        ?.getAttribute("data-action-editor-picker-item-current"),
    ).toBe("false");
    expect(
      root.querySelector("[data-action-editor-picker-preview]"),
    ).toBeNull();
  });

  it("adds the chosen thumbnail to the active action group pool and keeps the existing default material", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
        {
          id: "gallery-2",
          assetId: "user:gallery-2",
          name: "Happy pose",
          originalImageName: "happy-pose.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-happy",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    const item = root.querySelector<HTMLElement>(
      '[data-action-editor-picker-item="gallery-2"]',
    );

    if (!item) {
      throw new Error("Expected actionEditor picker item to mount");
    }

    item.click();

    await flushMicrotasks(12);
    const preferences = readSandboxPreferences(storage);
    expect(preferences.appearanceSources["free-activity"]).toBe("/rest-phone.webp");
    expect(getActionGroupMaterialPool(preferences, "rest-phone")).toMatchObject({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "system", assetId: "default-pet/idle" },
      materialRefs: [
        {
          assetRef: { type: "system", assetId: "default-pet/idle" },
          clipRef: { id: "phone", enabled: true },
          enabled: true,
        },
        {
          assetRef: { type: "user", assetId: "user:gallery-2" },
          enabled: true,
          label: "Happy pose",
        },
      ],
    });
    expect(
      getActiveSuite(preferences)?.actionGroupsV2?.groups.find(
        (group) => group.id === "rest-phone",
      )?.visual.materialPool.materials,
    ).toEqual([
      expect.objectContaining({
        assetRef: { type: "system", assetId: "default-pet/idle" },
        clipRef: { id: "phone", enabled: true },
        enabled: true,
      }),
      expect.objectContaining({
        assetRef: { type: "user", assetId: "user:gallery-2" },
        enabled: true,
        label: "Happy pose",
      }),
    ]);
    expect(root.querySelector("[data-action-editor-picker]")).toBeNull();
    expect(
      root.querySelector('[data-action-editor-action-card="rest-phone"]'),
    ).not.toBeNull();
    expect(toastControllerShowMock).toHaveBeenCalledWith({
      title: "素材已加入",
      message: "Happy pose",
      tone: "success",
    });
  });

  it("keeps existing bundled materials without duplicating the selected asset", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [bundledPhoneItem],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
      bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
    });

    openRestPhoneActionEditorPicker(root);

    const item = root.querySelector<HTMLElement>(
      '[data-action-editor-picker-item="bundled-xiaoz-rest-phone-2"]',
    );

    if (!item) {
      throw new Error("Expected bundled rest-phone material to mount");
    }

    item.click();

    await flushMicrotasks(12);
    const preferences = readSandboxPreferences(storage);

    expect(getActionGroupMaterialPool(preferences, "rest-phone")).toMatchObject({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "system", assetId: "default-pet/idle" },
      materialRefs: [
        {
          assetRef: {
            type: "system",
            assetId: "default-pet/idle",
          },
          clipRef: { id: "phone", enabled: true },
          enabled: true,
        },
        {
          assetRef: {
            type: "system",
            assetId: "bundled/xiaoz-rest-phone-2",
          },
          enabled: true,
        },
      ],
    });
    expect(
      getActiveSuite(preferences)?.actionGroupsV2?.groups.find(
        (group) => group.id === "rest-phone",
      )?.visual.materialPool.materials,
    ).toEqual([
      expect.objectContaining({
        assetRef: { type: "system", assetId: "default-pet/idle" },
        clipRef: { id: "phone", enabled: true },
        enabled: true,
      }),
      expect.objectContaining({
        assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
        enabled: true,
      }),
    ]);
    expect(root.querySelector("[data-action-editor-picker]")).toBeNull();
    expect(toastControllerShowMock).toHaveBeenCalledWith({
      title: "素材已加入",
      message: "小Z（休息态-玩手机-2）",
      tone: "success",
    });
  });

  it("keeps the actionEditor picker secondary window open when apply fails after an external preference change", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    const item = root.querySelector<HTMLElement>(
      '[data-action-editor-picker-item="gallery-1"]',
    );

    if (!item) {
      throw new Error("Expected actionEditor picker item to mount");
    }

    await flushMicrotasks(12);
    const before = readSandboxPreferences(storage);
    const activeSuiteId = before.suiteLibrary.activeSuiteId;

    // 模拟另一窗口并发清空图库：直接推进 sandbox canonical revision。
    commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
      ...preferences,
      galleryItems: [],
      localAppState: {
        ...preferences.localAppState,
        galleryItems: [],
      },
      suiteLibrary: {
        ...preferences.suiteLibrary,
        suites: preferences.suiteLibrary.suites.map((suite) =>
          suite.id === activeSuiteId ? { ...suite, galleryItems: [] } : suite,
        ),
      },
    }));

    item.click();

    await flushMicrotasks(12);
    expect(readSandboxPreferences(storage).appearanceSources["free-activity"]).toBe(
      before.appearanceSources["free-activity"],
    );
    expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();
    expect(
      root.querySelector('[data-action-editor-picker-modal="rest-phone"]'),
    ).not.toBeNull();
    expect(
      root.querySelector("[data-action-editor-picker-feedback]"),
    ).toBeNull();
    expect(toastControllerShowMock).toHaveBeenCalledWith({
      title: "应用失败",
      message: "所选图片已无法解析，请重新选择。",
    });
    expect(root.querySelector("[data-action-editor-action-card]")).not.toBeNull();
  });

  it("shows uploaded and system assets together inside the actionEditor picker secondary window", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    expect(
      root.querySelector('[data-action-editor-picker-item="idle"]'),
    ).not.toBeNull();
    expect(
      root.querySelector('[data-action-editor-picker-item="gallery-1"]'),
    ).not.toBeNull();
    expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
    expect(
      root.querySelector('[data-action-editor-picker-modal="rest-phone"]'),
    ).not.toBeNull();
    expect(root.querySelector("[data-action-editor-action-card]")).not.toBeNull();
  });

  it("clears the embedded actionEditor picker state on ordinary sidebar navigation", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();

    root.querySelector<HTMLElement>('[data-console-nav="traits"]')?.click();
    root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();

    expect(root.querySelector('[data-console-panel="gallery"]')).not.toBeNull();
    expect(root.querySelector("[data-action-editor-picker]")).toBeNull();
    expect(root.querySelector("[data-gallery-upload]")).not.toBeNull();
    expect(root.querySelector("[data-gallery-selection-slot]")).toBeNull();
    expect(root.querySelector("[data-gallery-apply]")).toBeNull();
  });

  it("removes the embedded picker feedback region and keeps toast feedback external to the picker subtree", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedEditableSuitePreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {
        "free-activity": {
          durationMs: 6500,
          selectedAppliedActionId: null,
        },
      },
      galleryItems: [
        {
          id: "gallery-1",
          assetId: "user:gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorPicker(root);

    const toastHost = root.querySelector<HTMLElement>(
      "[data-console-toast-host]",
    );

    expect(
      root.querySelector("[data-action-editor-picker-feedback]"),
    ).toBeNull();
    expect(root.querySelector("[data-gallery-feedback]")).toBeNull();
    expect(toastHost).not.toBeNull();
  });
});
