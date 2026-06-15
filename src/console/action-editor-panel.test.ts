// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetConsoleApp } from "./app";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import {
  loadPetPreferences,
  savePetPreferences,
} from "../state/pet-preferences";
import {
  createStorageStub,
  createTestAppearance,
  expectDefaultSuiteRestPhoneSource,
  getActionEditorActionCard,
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

describe("action-editor-panel", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    createPetConsoleToastControllerMock.mockClear();
    toastControllerShowMock.mockClear();
    window.history.replaceState({}, "", "http://localhost:3000/");
  });

  it("opens the actionEditor picker as an assets child page instead of switching to gallery selection mode", () => {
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
    expect(root.querySelector("[data-action-editor-action-card]")).toBeNull();
    expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
    expect(root.querySelector("[data-gallery-selection-slot]")).toBeNull();
    expect(root.querySelector("[data-gallery-apply]")).toBeNull();
    expectDefaultSuiteRestPhoneSource(loadPetPreferences(storage));
    expect(loadPetPreferences(storage).actionGroupMaterialPools).toEqual([]);
    expect(
      root.querySelector("[data-action-editor-state-group-entry]"),
    ).toBeNull();
  });

  it("opens the same actionEditor picker child page from the preview trigger without switching to gallery mode", () => {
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
      root.querySelector('[data-action-editor-picker-page="rest-phone"]'),
    ).not.toBeNull();
    expect(root.querySelector("[data-action-editor-action-card]")).toBeNull();
    expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
    expect(root.querySelector("[data-gallery-selection-slot]")).toBeNull();
    expect(root.querySelector("[data-gallery-apply]")).toBeNull();
  });

  it("shows the selected action context on the actionEditor picker page", () => {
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

  it("manages action group material pools from the actionEditor child page", () => {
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

    getActionEditorActionCard(root, "rest-phone")
      .querySelector<HTMLButtonElement>(
        '[data-action-editor-manage-materials="rest-phone"]',
      )
      ?.click();

    expect(
      root.querySelector('[data-action-editor-material-manager="rest-phone"]'),
    ).not.toBeNull();
    expect(
      root.querySelector('[data-action-editor-material-empty="rest-phone"]'),
    ).not.toBeNull();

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

    clickMaterialAction(
      '[data-action-editor-material-add="rest-phone"][data-action-editor-material-catalog-item="gallery-2"]',
    );
    clickMaterialAction(
      '[data-action-editor-material-add="rest-phone"][data-action-editor-material-catalog-item="rest-phone"]',
    );

    let preferences = loadPetPreferences(storage);

    expect(preferences.actionGroupMaterialPools).toEqual([
      {
        actionGroupId: "rest-phone",
        coverAssetRef: { type: "user", assetId: "user:gallery-2" },
        materialRefs: [
          {
            assetRef: { type: "user", assetId: "user:gallery-2" },
            enabled: true,
            label: "Happy pose",
          },
          {
            assetRef: { type: "system", assetId: "default-pet/rest-phone" },
            enabled: true,
            label: "自由活动 · 手机",
          },
        ],
      },
    ]);
    expect(
      preferences.suiteLibrary.suites[0]?.actionGroupMaterialPools?.[0],
    ).toMatchObject({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "user", assetId: "user:gallery-2" },
      materialRefs: preferences.actionGroupMaterialPools?.[0]?.materialRefs,
    });

    clickMaterialAction(
      '[data-action-editor-material-cover="rest-phone"][data-action-editor-material-ref="user:user:gallery-2"]',
    );
    clickMaterialAction(
      '[data-action-editor-material-toggle="rest-phone"][data-action-editor-material-ref="system:default-pet/rest-phone"]',
    );

    preferences = loadPetPreferences(storage);

    expect(preferences.actionGroupMaterialPools?.[0]?.coverAssetRef).toEqual({
      type: "user",
      assetId: "user:gallery-2",
    });
    expect(
      preferences.actionGroupMaterialPools?.[0]?.materialRefs.find(
        (materialRef) => materialRef.assetRef.assetId === "user:gallery-1",
      )?.enabled,
    ).toBeUndefined();
    expect(
      preferences.actionGroupMaterialPools?.[0]?.materialRefs.find(
        (materialRef) =>
          materialRef.assetRef.assetId === "default-pet/rest-phone",
      )?.enabled,
    ).toBe(false);

    clickMaterialAction(
      '[data-action-editor-material-remove="rest-phone"][data-action-editor-material-ref="user:user:gallery-2"]',
    );

    preferences = loadPetPreferences(storage);

    expect(preferences.actionGroupMaterialPools?.[0]).toEqual({
      actionGroupId: "rest-phone",
      coverAssetRef: { type: "system", assetId: "default-pet/rest-phone" },
      materialRefs: [
        {
          assetRef: { type: "system", assetId: "default-pet/rest-phone" },
          enabled: false,
          label: "自由活动 · 手机",
        },
      ],
    });
    expect(toastControllerShowMock).toHaveBeenCalledWith({
      title: "素材已移除",
      message: "user:user:gallery-2",
      tone: "success",
    });
  });

  it("renders and persists suite trigger bindings from action-group cards", () => {
    const root = document.createElement("div");
    const storage = createStorageStub();

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAssetsPanel(root);

    expect(root.querySelector("[data-action-editor-workspace]")).not.toBeNull();
    expect(root.querySelector("[data-action-editor-list-workspace]")).not.toBeNull();
    expect(root.querySelector("[data-action-editor-status]")?.textContent).toContain(
      "素材画廊",
    );
    expect(root.querySelector("[data-action-editor-inspector]")?.textContent).toContain(
      "动作组",
    );
    expect(
      root.querySelector("[data-action-editor-trigger-bindings]"),
    ).toBeNull();

    const headBindingSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="feedback-head-pat"][data-action-editor-trigger-current-token="pet-click.head"] [data-action-editor-trigger-source]',
    );
    const bodyBindingSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="feedback-shy"][data-action-editor-trigger-current-token="pet-click.body"] [data-action-editor-trigger-source]',
    );
    const contextMenuBindingSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="feedback-phone-call"][data-action-editor-trigger-current-token="context-menu.feedback"] [data-action-editor-trigger-source]',
    );
    const schedulerRestPhoneSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="rest-phone"][data-action-editor-trigger-current-token="scheduler.free-activity"] [data-action-editor-trigger-source]',
    );
    const aiStarryBindingSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="expression"][data-action-editor-trigger-current-token="ai.action.expression"] [data-action-editor-trigger-source]',
    );
    const aiSingingBindingSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="expression-singing"][data-action-editor-trigger-current-token="ai.action.expression-singing"] [data-action-editor-trigger-source]',
    );
    const aiCryingBindingSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="expression-crying"][data-action-editor-trigger-current-token="ai.action.expression-crying"] [data-action-editor-trigger-source]',
    );
    const aiAngryBindingSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="expression-angry"][data-action-editor-trigger-current-token="ai.action.expression-angry"] [data-action-editor-trigger-source]',
    );
    const aiHappyBindingSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="expression-happy"][data-action-editor-trigger-current-token="ai.action.expression-happy"] [data-action-editor-trigger-source]',
    );
    const aiSleepyBindingSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="expression-sleepy"][data-action-editor-trigger-current-token="ai.action.expression-sleepy"] [data-action-editor-trigger-source]',
    );
    const aiSmugBindingSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="expression-smug"][data-action-editor-trigger-current-token="ai.action.expression-smug"] [data-action-editor-trigger-source]',
    );
    const aiConfusedBindingSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="expression-confused"][data-action-editor-trigger-current-token="ai.action.expression-confused"] [data-action-editor-trigger-source]',
    );

    if (
      !headBindingSource ||
      !bodyBindingSource ||
      !contextMenuBindingSource ||
      !schedulerRestPhoneSource ||
      !aiStarryBindingSource ||
      !aiSingingBindingSource ||
      !aiCryingBindingSource ||
      !aiAngryBindingSource ||
      !aiHappyBindingSource ||
      !aiSleepyBindingSource ||
      !aiSmugBindingSource ||
      !aiConfusedBindingSource
    ) {
      throw new Error(
        "Expected action editor trigger binding controls to mount",
      );
    }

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

    const nextExpressionHappyHeadSource = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-rule="expression-happy"][data-action-editor-trigger-current-token="pet-click.head"] [data-action-editor-trigger-source]',
    );

    if (!nextExpressionHappyHeadSource) {
      throw new Error("Expected remounted trigger binding control");
    }

    expect(nextExpressionHappyHeadSource.value).toBe("user");
    nextExpressionHappyHeadSource.value = "none";
    nextExpressionHappyHeadSource.dispatchEvent(
      new Event("change", { bubbles: true }),
    );

    expect(
      loadPetPreferences(storage).triggerBindings["pet-click.head"],
    ).toBeNull();
  });

  it("returns from the actionEditor picker child page to the flat actionEditor action list", () => {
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

    const backAction = root.querySelector<HTMLElement>(
      "[data-action-editor-picker-back]",
    );

    if (!backAction) {
      throw new Error("Expected actionEditor picker back action to mount");
    }

    backAction.click();

    expect(root.querySelector("[data-action-editor-picker]")).toBeNull();
    expect(
      root.querySelector('[data-action-editor-action-card="rest-phone"]'),
    ).not.toBeNull();
    expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
  });

  it("opens the actionEditor picker child page with lightweight picker chrome without switching to gallery mode", () => {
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

    const pickerHeading = root.querySelector<HTMLElement>(
      "[data-action-editor-picker] .pet-console-section__heading",
    );
    const pickerSearch = root.querySelector<HTMLInputElement>(
      "[data-action-editor-picker-search]",
    );
    const pickerSearchIcon = root.querySelector<SVGElement>(
      "[data-action-editor-picker-search-icon]",
    );

    expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();
    expect(
      root.querySelector("[data-action-editor-picker-preview]"),
    ).toBeNull();
    expect(pickerSearch).not.toBeNull();
    expect(pickerSearchIcon).not.toBeNull();
    expect(
      root.querySelector(
        "[data-action-editor-picker] .pet-action-editor-picker__header [data-action-editor-picker-back]",
      ),
    ).not.toBeNull();
    expect(
      root.querySelector(
        ".pet-action-editor-picker-page__header [data-action-editor-picker-back]",
      ),
    ).toBeNull();
    expect(
      root.querySelector<HTMLElement>("[data-action-editor-picker-back]")
        ?.textContent,
    ).toContain("返回素材画廊");
    expect(
      root.querySelector("[data-action-editor-picker-back] svg"),
    ).toBeNull();
    expect(
      root.querySelector("[data-action-editor-picker-feedback]"),
    ).toBeNull();
    expect(pickerHeading?.textContent).toContain("Picker / rest-phone");
    expect(pickerHeading?.textContent).toContain("添加动作素材");
    expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
    expect(
      root.querySelector('[data-action-editor-picker-page="rest-phone"]'),
    ).not.toBeNull();
    expect(root.querySelector("[data-action-editor-action-card]")).toBeNull();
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

  it("writes the chosen thumbnail back into the active actionEditor slot and closes the picker", () => {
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
    expect(preferences.actionGroupMaterialPools).toEqual([
      {
        actionGroupId: "rest-phone",
        coverAssetRef: { type: "user", assetId: "user:gallery-2" },
        materialRefs: [
          {
            assetRef: { type: "user", assetId: "user:gallery-2" },
            enabled: true,
            label: "Happy pose",
          },
        ],
      },
    ]);
    expect(
      preferences.suiteLibrary.suites[0]?.actionGroupsV2?.groups.find(
        (group) => group.id === "rest-phone",
      )?.visual.materialPool.materials,
    ).toEqual([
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

  it("keeps the actionEditor picker child page open when apply fails after an external preference change", () => {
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
      root.querySelector('[data-action-editor-picker-page="rest-phone"]'),
    ).not.toBeNull();
    expect(
      root.querySelector("[data-action-editor-picker-feedback]"),
    ).toBeNull();
    expect(toastControllerShowMock).toHaveBeenCalledWith({
      title: "应用失败",
      message: "所选图片已无法解析，请重新选择。",
    });
    expect(root.querySelector("[data-action-editor-action-card]")).toBeNull();
  });

  it("shows uploaded and system assets together inside the actionEditor picker child page", () => {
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
      root.querySelector('[data-action-editor-picker-page="rest-phone"]'),
    ).not.toBeNull();
    expect(root.querySelector("[data-action-editor-action-card]")).toBeNull();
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
