// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetConsoleApp } from "./app";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { BUNDLED_SYSTEM_GALLERY_ITEMS } from "../asset-store/pet-bundled-assets";
import {
  loadPetPreferences,
  savePetPreferences,
  type PetPreferences,
} from "../state/pet-preferences";
import {
  createStorageStub,
  createTestAppearance,
  expectDefaultSuiteRestPhoneSource,
  getActionEditorActionCard,
  openActionEditorAdvancedEditor,
  openActionEditorAssetsPanel,
  openRestPhoneActionEditorPicker,
} from "./test-helpers";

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

describe("action-editor-panel", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    createPetConsoleToastControllerMock.mockClear();
    toastControllerShowMock.mockClear();
    window.history.replaceState({}, "", "http://localhost:3000/");
  });

  it("opens the actionEditor picker as a secondary window without leaving the assets list", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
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
    expectDefaultSuiteRestPhoneSource(loadPetPreferences(storage));
    expect(getActionGroupMaterialAssetIds(loadPetPreferences(storage), "rest-phone")).toEqual([
      "default-pet/rest-phone",
      "bundled/xiaoz-rest-phone-2",
      "bundled/xiaoz-rest-phone-3",
    ]);
    expect(
      root.querySelector("[data-action-editor-state-group-entry]"),
    ).toBeNull();
  });

  it("opens the same actionEditor picker secondary window from the preview trigger without switching to gallery mode", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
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

  it("shows the selected action context on the actionEditor picker secondary window", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {
        "feedback-shy": {
          durationMs: 7000,
          selectedAppliedActionId: "panic-shake",
        },
      },
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAssetsPanel(root);
    getActionEditorActionCard(root, "feedback-shy")
      .querySelector<HTMLElement>(
        '[data-action-editor-choose-library="feedback-shy"]',
      )
      ?.click();

    expect(root.textContent).toContain("当前模板：害羞抖动");
  });

  it("closes the actionEditor picker secondary window without leaving the assets list", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    mountPetConsoleApp(root, {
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

  it("manages action group material pools from the material manager", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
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

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAssetsPanel(root);

    const clickMaterialAction = (selector: string): void => {
      const action = root.querySelector<HTMLButtonElement>(selector);

      if (!action) {
        const availableActions = Array.from(
          root.querySelectorAll<HTMLButtonElement>(
            "[data-action-editor-material-add]",
          ),
        )
          .map(
            (candidate) =>
              `${candidate.dataset.actionEditorMaterialAdd}:${candidate.dataset.actionEditorMaterialCatalogItem}`,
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
    getActionEditorActionCard(root, "rest-phone")
      .querySelector<HTMLButtonElement>(
        '[data-action-editor-add-material="rest-phone"]',
      )
      ?.click();
    clickMaterialAction('[data-action-editor-picker-item="rest-phone"]');

    let preferences = loadPetPreferences(storage);

    const restPhonePool = getActionGroupMaterialPool(preferences, "rest-phone");
    expect(restPhonePool).toEqual({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "system", assetId: "default-pet/rest-phone" },
      materialRefs: [
        {
          assetRef: { type: "system", assetId: "default-pet/rest-phone" },
          enabled: true,
        },
        {
          assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
          enabled: true,
        },
        {
          assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-3" },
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
      preferences.suiteLibrary.suites[0]?.actionGroupMaterialPools?.find(
        (pool) => pool.actionGroupId === "rest-phone",
      ),
    ).toMatchObject({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "system", assetId: "default-pet/rest-phone" },
      materialRefs: restPhonePool?.materialRefs,
    });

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
      '[data-action-editor-material-toggle="rest-phone"][data-action-editor-material-ref="system:default-pet/rest-phone"]',
    );

    preferences = loadPetPreferences(storage);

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
          materialRef.assetRef.assetId === "default-pet/rest-phone",
      )?.enabled,
    ).toBe(false);

    clickMaterialAction(
      '[data-action-editor-material-toggle="rest-phone"][data-action-editor-material-ref="user:user:gallery-2"]',
    );

    preferences = loadPetPreferences(storage);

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

    preferences = loadPetPreferences(storage);

    expect(getActionGroupMaterialPool(preferences, "rest-phone")?.coverAssetRef).toEqual({
      type: "user",
      assetId: "user:gallery-2",
    });

    clickMaterialAction(
      '[data-action-editor-material-remove="rest-phone"][data-action-editor-material-ref="user:user:gallery-2"]',
    );

    preferences = loadPetPreferences(storage);

    expect(getActionGroupMaterialPool(preferences, "rest-phone")).toEqual({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
      materialRefs: [
          {
            assetRef: { type: "system", assetId: "default-pet/rest-phone" },
            enabled: false,
          },
          {
            assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
            enabled: true,
          },
          {
            assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-3" },
            enabled: true,
          },
      ],
    });
    expect(toastControllerShowMock).toHaveBeenCalledWith({
      title: "素材已移除",
      message: "user:user:gallery-2",
      tone: "success",
    });
  });

  it("keeps the advanced editor free of material switching controls", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "rest-phone": "/rest-phone.webp",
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

    mountPetConsoleApp(root, {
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

    const preferences = loadPetPreferences(storage);

    expect(preferences.appearanceSources["rest-phone"]).toBe("/rest-phone.webp");
    expect(getActionGroupMaterialPool(preferences, "rest-phone")).toEqual({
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

  it("renders and persists suite trigger bindings from action-group cards", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    mountPetConsoleApp(root, {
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

    expect(loadPetPreferences(storage).triggerBindings["pet-click.head"]).toBe(
      "expression-happy",
    );
    expect(
      loadPetPreferences(storage).suiteLibrary.suites[0]?.triggerBindings?.[
        "pet-click.head"
      ],
    ).toBe("expression-happy");
    expect(
      loadPetPreferences(storage).triggerBindings["ai.action.expression-happy"],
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

    expect(
      loadPetPreferences(storage).triggerBindings["pet-click.head"],
    ).toBeNull();
  });

  it("closes the actionEditor picker secondary window and keeps the flat actionEditor action list", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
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

  it("opens the actionEditor picker secondary window with lightweight picker chrome without switching to gallery mode", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "rest-phone": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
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

    mountPetConsoleApp(root, {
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
    expect(pickerDialog?.textContent).toContain("自由活动 · 手机");
    expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
    expect(
      root.querySelector('[data-action-editor-picker-modal="rest-phone"]'),
    ).not.toBeNull();
    expect(root.querySelector("[data-action-editor-action-card]")).not.toBeNull();
  });

  it("updates the lightweight picker current item on hover without restoring the removed preview block", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "rest-phone": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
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

    mountPetConsoleApp(root, {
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
      appliedItem.getAttribute("data-action-editor-picker-item-current"),
    ).toBe("true");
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

  it("resets the lightweight picker current item to the applied item when hover ends", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "rest-phone": "data:image/png;base64,gallery-idle",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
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

    mountPetConsoleApp(root, {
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

  it("updates the lightweight picker current item on keyboard focus and resets it on blur", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "rest-phone": "data:image/png;base64,gallery-idle",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
        {
          id: "gallery-2",
          name: "Happy pose",
          originalImageName: "happy-pose.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-happy",
        },
      ],
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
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

  it("keeps actionEditor picker search focus and value while filtering results", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    document.body.append(root);

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "rest-phone": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
        {
          id: "gallery-2",
          name: "Happy pose",
          originalImageName: "happy-pose.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-happy",
        },
      ],
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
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

  it("keeps keyboard focus on the same picker item while current-item styling updates on focus", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    document.body.append(root);

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "rest-phone": "data:image/png;base64,gallery-idle",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
        {
          id: "gallery-2",
          name: "Happy pose",
          originalImageName: "happy-pose.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-happy",
        },
      ],
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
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

  it("adds the chosen thumbnail to the active action group pool and keeps the existing default material", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "rest-phone": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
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

    mountPetConsoleApp(root, {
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

    const preferences = loadPetPreferences(storage);
    expect(preferences.appearanceSources["rest-phone"]).toBe("/rest-phone.webp");
    expect(getActionGroupMaterialPool(preferences, "rest-phone")).toEqual({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "system", assetId: "default-pet/rest-phone" },
      materialRefs: [
        {
          assetRef: { type: "system", assetId: "default-pet/rest-phone" },
          enabled: true,
        },
        {
          assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
          enabled: true,
        },
        {
          assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-3" },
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
      preferences.suiteLibrary.suites[0]?.actionGroupsV2?.groups.find(
        (group) => group.id === "rest-phone",
      )?.visual.materialPool.materials,
    ).toEqual([
      expect.objectContaining({
        assetRef: { type: "system", assetId: "default-pet/rest-phone" },
        enabled: true,
      }),
      expect.objectContaining({
        assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
        enabled: true,
      }),
      expect.objectContaining({
        assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-3" },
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

  it("keeps existing bundled materials without duplicating the selected asset", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "rest-phone": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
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

    const preferences = loadPetPreferences(storage);

    expect(getActionGroupMaterialPool(preferences, "rest-phone")).toEqual({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "system", assetId: "default-pet/rest-phone" },
      materialRefs: [
        {
          assetRef: {
            type: "system",
            assetId: "default-pet/rest-phone",
          },
          enabled: true,
        },
        {
          assetRef: {
            type: "system",
            assetId: "bundled/xiaoz-rest-phone-2",
          },
          enabled: true,
        },
        {
          assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-3" },
          enabled: true,
        },
      ],
    });
    expect(
      preferences.suiteLibrary.suites[0]?.actionGroupsV2?.groups.find(
        (group) => group.id === "rest-phone",
      )?.visual.materialPool.materials,
    ).toEqual([
      expect.objectContaining({
        assetRef: { type: "system", assetId: "default-pet/rest-phone" },
        enabled: true,
      }),
      expect.objectContaining({
        assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
        enabled: true,
      }),
      expect.objectContaining({
        assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-3" },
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

  it("keeps the actionEditor picker secondary window open when apply fails after an external preference change", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "rest-phone": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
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

    const before = loadPetPreferences(storage);
    const activeSuiteId = before.suiteLibrary.activeSuiteId;

    savePetPreferences(storage, {
      ...before,
      galleryItems: [],
      localAppState: {
        ...before.localAppState,
        galleryItems: [],
      },
      suiteLibrary: {
        ...before.suiteLibrary,
        suites: before.suiteLibrary.suites.map((suite) =>
          suite.id === activeSuiteId ? { ...suite, galleryItems: [] } : suite,
        ),
      },
    });

    item.click();

    expect(loadPetPreferences(storage).appearanceSources["rest-phone"]).toBe(
      before.appearanceSources["rest-phone"],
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

  it("shows uploaded and system assets together inside the actionEditor picker secondary window", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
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

  it("clears the embedded actionEditor picker state on ordinary sidebar navigation", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      galleryItems: [
        {
          id: "gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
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

  it("removes the embedded picker feedback region and keeps toast feedback external to the picker subtree", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "rest-phone": "/rest-phone.webp",
      },
      actionEditorActionGroupSettings: {
        "rest-phone": {
          durationMs: 6500,
          selectedAppliedActionId: null,
        },
      },
      galleryItems: [
        {
          id: "gallery-1",
          name: "Quiet idle",
          originalImageName: "quiet-idle.png",
          userImageName: "",
          src: "data:image/png;base64,gallery-idle",
        },
      ],
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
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
