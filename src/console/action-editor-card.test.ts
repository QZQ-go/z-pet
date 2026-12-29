// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  PetActionEditorModel,
  PetActionEditorModelInput,
} from "../suite/pet-action-editor-model";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { mountPetConsoleApp } from "./app";
import {
  createStorageStub,
  createTestAppearance,
  expectDefaultSuiteRestPhoneSource,
  getActionEditorActionCard,
  getVisibleActionEditorActionCards,
  openActionEditorAdvancedEditor,
  openActionEditorAssetsPanel,
  openRestPhoneActionEditorCard,
  seedTwoSuitePreferences,
} from "./test-helpers";
import { readSandboxPreferences, flushMicrotasks, seedSandboxPreferences } from "../pet-app/test-helpers";

type CreateDesktopPetActionEditorModel = (
  input: PetActionEditorModelInput,
) => PetActionEditorModel;

const {
  createDesktopPetActionEditorModelMock,
  createDesktopPetActionEditorModelActualRef,
  createPetConsoleToastControllerMock,
  toastControllerShowMock,
} = vi.hoisted(() => {
  const toastControllerShowMock = vi.fn(() => "pet-console-toast-0");

  return {
    createDesktopPetActionEditorModelMock: vi.fn(),
    createDesktopPetActionEditorModelActualRef: {
      current: null as null | CreateDesktopPetActionEditorModel,
    },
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

vi.mock("../suite/pet-action-editor-model", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../suite/pet-action-editor-model")>();

  createDesktopPetActionEditorModelActualRef.current =
    actual.createDesktopPetActionEditorModel;
  createDesktopPetActionEditorModelMock.mockImplementation(
    actual.createDesktopPetActionEditorModel,
  );

  return {
    ...actual,
    createDesktopPetActionEditorModel: createDesktopPetActionEditorModelMock,
  };
});

describe("action-editor-card", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    createDesktopPetActionEditorModelMock.mockReset();
    createPetConsoleToastControllerMock.mockClear();
    toastControllerShowMock.mockClear();
    if (createDesktopPetActionEditorModelActualRef.current) {
      createDesktopPetActionEditorModelMock.mockImplementation(
        createDesktopPetActionEditorModelActualRef.current,
      );
    }
    window.history.replaceState({}, "", "http://localhost:3000/");
  });

  it("renders 动作编辑 as action-group material gallery rows with visible add tiles", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAssetsPanel(root);

    expect(root.textContent).toContain("动作素材");
    expect(
      root.querySelector("[data-action-editor-state-group-entry]"),
    ).toBeNull();
    expect(
      root.querySelector(
        '[data-action-editor-state-group-detail="free-activity"]',
      ),
    ).toBeNull();
    expect(
      root.querySelectorAll("[data-action-editor-action-card]"),
    ).toHaveLength(21);
    expect(getVisibleActionEditorActionCards(root)).toHaveLength(21);
    const restPhoneCard = getActionEditorActionCard(root, "rest-phone");
    const headPatCard = getActionEditorActionCard(root, "feedback-head-pat");
    const expressionCard = getActionEditorActionCard(root, "expression");
    const expressionSingingCard = getActionEditorActionCard(
      root,
      "expression-singing",
    );
    const restPhoneTag = restPhoneCard.querySelector<HTMLElement>(
      '[data-action-editor-state-tag="free-activity"]',
    );

    expect(restPhoneTag).not.toBeNull();
    expect(restPhoneCard.classList.contains("pet-action-editor-gallery-row")).toBe(true);
    expect(restPhoneTag?.classList.contains("pet-ui-tag")).toBe(true);
    expect(restPhoneTag?.textContent).toBe("自由活动");
    expect(restPhoneCard.querySelector('[data-action-editor-add-material="rest-phone"]')?.textContent).toContain("添加素材");
    expect(
      restPhoneCard.querySelector(".pet-action-editor-gallery-row__pool strong, [data-action-editor-gallery-empty='rest-phone']"),
    ).not.toBeNull();
    expect(
      restPhoneCard.querySelector(".pet-action-editor-action-card__state-meta"),
    ).toBeNull();
    expect(
      restPhoneCard.querySelector('[data-settings-status="rest-phone"]')
        ?.textContent,
    ).toBe("Default");
    expect(
      headPatCard.querySelector(
        '[data-action-editor-trigger-tag="pet-click.head"]',
      )?.textContent,
    ).toBe("摸头");
    expect(
      headPatCard
        .querySelector('[data-action-editor-trigger-tag="pet-click.head"]')
        ?.classList.contains("pet-ui-tag"),
    ).toBe(true);
    expect(
      expressionCard.querySelector(
        '[data-action-editor-trigger-tag="ai.action.expression"]',
      )?.textContent,
    ).toBe("AI 动作 · 星星眼");
    expect(
      restPhoneCard.querySelector('[data-settings-status="rest-phone"]'),
    ).not.toBeNull();
    expect(
      root.querySelector('[data-action-editor-detail-controls="rest-phone"]'),
    ).toBeNull();
    expect(
      root.querySelector("[data-action-editor-material-preview]"),
    ).not.toBeNull();
    expect(
      getActionEditorActionCard(root, "idle").querySelector(
        "[data-action-editor-material-preview]",
      ),
    ).not.toBeNull();
    restPhoneCard.click();
    expect(
      root
        .querySelector("[data-action-editor-material-preview]")
        ?.getAttribute("data-action-editor-material-preview-group"),
    ).toBe("rest-phone");
    expect(
      getActionEditorActionCard(root, "rest-phone").getAttribute(
        "data-action-editor-preview-selected",
      ),
    ).toBe("true");
    expect(
      getActionEditorActionCard(root, "rest-phone").querySelector(
        "[data-action-editor-material-preview]",
      ),
    ).not.toBeNull();
    expect(
      getActionEditorActionCard(root, "idle").querySelector(
        "[data-action-editor-material-preview]",
      ),
    ).toBeNull();
    expect(
      expressionCard.querySelector<HTMLElement>(
        '[data-action-editor-state-tag="expression"]',
      )?.textContent,
    ).toBe("表情");
    expect(expressionCard.textContent).toContain("星星眼表情组");
    expect(expressionSingingCard.textContent).toContain("唱歌表情组");
  });

  it("renders non-default suite blank optional action materials as empty states", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);
    await seedTwoSuitePreferences(storage, "suite-bunny");

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAssetsPanel(root);

    const expressionCard = getActionEditorActionCard(root, "expression");
    const thinkingCard = getActionEditorActionCard(root, "feedback-thinking");
    const emptyPreview = expressionCard.querySelector<HTMLElement>(
      '[data-action-editor-gallery-empty="expression"], [data-action-editor-empty-preview="expression"]',
    );
    const thinkingEmptyPreview = thinkingCard.querySelector<HTMLElement>(
      '[data-action-editor-gallery-empty="feedback-thinking"], [data-action-editor-empty-preview="feedback-thinking"]',
    );

    expect(emptyPreview).not.toBeNull();
    expect(thinkingEmptyPreview).not.toBeNull();
    expect(emptyPreview?.textContent).toContain("未配置素材");
    expect(thinkingEmptyPreview?.textContent).toContain("未配置素材");
  });

  it("renders the actionEditor gallery without five-card pagination truncation", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAssetsPanel(root);

    const nextPage = root.querySelector<HTMLButtonElement>(
      '[data-action-editor-pagination="next"]',
    );
    const previousPage = root.querySelector<HTMLButtonElement>(
      '[data-action-editor-pagination="previous"]',
    );
    const pageStatus = root.querySelector<HTMLElement>(
      "[data-action-editor-pagination-status]",
    );

    expect(
      root.querySelector("[data-action-editor-list-toolbar]"),
    ).not.toBeNull();
    expect(getVisibleActionEditorActionCards(root)).toHaveLength(21);
    expect(pageStatus?.textContent).toBe("第 1/1 页");
    expect(previousPage?.disabled).toBe(true);
    expect(nextPage?.disabled).toBe(true);
  });

  it("filters actionEditor action groups by status group tags and resets pagination", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAssetsPanel(root);

    root
      .querySelector<HTMLButtonElement>(
        '[data-action-editor-pagination="next"]',
      )
      ?.click();

    const filterSelect = root.querySelector<HTMLSelectElement>(
      "[data-action-editor-state-filter]",
    );
    const pageStatus = root.querySelector<HTMLElement>(
      "[data-action-editor-pagination-status]",
    );
    const resultSummary = root.querySelector<HTMLElement>(
      "[data-action-editor-list-summary]",
    );

    expect(filterSelect).not.toBeNull();
    expect(
      root.querySelector("[data-action-editor-state-filter-menu]"),
    ).not.toBeNull();

    if (!filterSelect) {
      throw new Error("Expected actionEditor state filter select to mount");
    }

    root
      .querySelector<HTMLButtonElement>(
        "[data-action-editor-state-filter-menu] [data-select-menu-trigger]",
      )
      ?.click();
    root
      .querySelector<HTMLButtonElement>(
        '[data-action-editor-state-filter-menu] [data-select-menu-value="free-activity"]',
      )
      ?.click();

    expect(filterSelect.value).toBe("free-activity");
    expect(
      root.querySelector<HTMLElement>(
        "[data-action-editor-state-filter-menu] [data-select-menu-trigger]",
      )?.textContent,
    ).toContain("自由活动");
    expect(
      getVisibleActionEditorActionCards(root).map(
        (card) => card.dataset.actionEditorActionCard,
      ),
    ).toEqual(["rest-phone", "rest-tiptoe", "rest-popsicle", "xiaoz-sleep", "xiaoz-stretch", "xiaoz-butterfly"]);
    expect(pageStatus?.textContent).toBe("第 1/1 页");
    expect(resultSummary?.textContent).toBe("自由活动 · 1-6 / 6 项");
    expect(
      root.querySelector<HTMLButtonElement>(
        '[data-action-editor-pagination="previous"]',
      )?.disabled,
    ).toBe(true);
    expect(
      root.querySelector<HTMLButtonElement>(
        '[data-action-editor-pagination="next"]',
      )?.disabled,
    ).toBe(true);

    filterSelect.value = "expression";
    filterSelect.dispatchEvent(new Event("change", { bubbles: true }));

    expect(filterSelect.value).toBe("expression");
    expect(getVisibleActionEditorActionCards(root).map((card) => card.dataset.actionEditorActionCard)).toEqual([
      "expression",
      "expression-singing",
      "expression-crying",
      "expression-angry",
      "expression-happy",
      "expression-sleepy",
      "expression-smug",
      "expression-confused",
    ]);
    expect(resultSummary?.textContent).toBe("表情 · 1-8 / 8 项");

    filterSelect.value = "all";
    filterSelect.dispatchEvent(new Event("change", { bubbles: true }));

    expect(filterSelect.value).toBe("all");
    expect(getVisibleActionEditorActionCards(root)).toHaveLength(21);
    expect(resultSummary?.textContent).toBe("全部 · 1-21 / 21 项");
    expect(pageStatus?.textContent).toBe("第 1/1 页");
    expect(
      Array.from(filterSelect.options).some((option) =>
        option.value.startsWith("trigger:"),
      ),
    ).toBe(false);
    expect(
      root.querySelector('[data-action-editor-state-filter][value^="trigger:"]'),
    ).toBeNull();
  });

  it("places actionEditor reset and detail actions in the gallery row action area", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAssetsPanel(root);

    const card = getActionEditorActionCard(root, "idle");
    const chooseLibrary = card.querySelector<HTMLButtonElement>(
      '[data-action-editor-choose-library="idle"]',
    );
    const reset = card.querySelector<HTMLButtonElement>(
      '[data-action="reset-action-editor-asset"][data-slot="idle"]',
    );
    const rowActions = card.querySelector<HTMLElement>(
      ".pet-action-editor-gallery-row__actions",
    );

    expect(chooseLibrary).not.toBeNull();
    expect(reset).not.toBeNull();
    expect(card.querySelector('[data-action-editor-manage-materials="idle"]')).not.toBeNull();
    expect(rowActions?.contains(chooseLibrary)).toBe(true);
    expect(card.querySelector(".pet-action-editor-action-card__menu")?.contains(reset)).toBe(true);
    // ZP-2026-0097.5：动作组菜单项接共享 pet-ui-menu__item，删除为 --danger。
    const cardMenuItems = Array.from(
      card.querySelectorAll<HTMLElement>(
        ".pet-action-editor-action-card__menu [role='menuitem']",
      ),
    );
    expect(cardMenuItems.length).toBeGreaterThan(0);
    for (const item of cardMenuItems) {
      expect(item.classList.contains("pet-ui-menu__item")).toBe(true);
      expect(item.classList.contains("pet-context-menu__action")).toBe(false);
    }
    expect(
      card
        .querySelector('[data-action-editor-delete-action-group="idle"]')
        ?.classList.contains("pet-ui-menu__item--danger"),
    ).toBe(true);
    expect(card.textContent).not.toContain("当前仅支持从图片库替换素材");
  });

  it("keeps long actionEditor copy inside the info column instead of covering material tiles", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    createDesktopPetActionEditorModelMock.mockImplementation(() => ({
      actionGroups: [
        {
          id: "feedback-shy",
          slot: "feedback-shy",
          definition: {
            id: "feedback-shy",
            behaviorState: "user-feedback",
            visualSlot: "feedback-shy",
            name: "非常长的动作组名称用于验证动作编辑素材画廊行不会被标题撑破",
            description:
              "这是一段非常长的动作组描述，用于验证动作编辑一级页在说明文字很长时仍然保持左侧信息、中间素材池和右侧操作区的稳定布局。",
            stateGroupName: "用户反馈状态组",
            stateGroupTag: "用户反馈",
            stateGroupRuleSummary:
              "结束后回到原状态，并且这段规则摘要同样很长，不能覆盖素材卡片。",
          },
          editable: {
            durationMs: 7000,
            selectedAppliedActionId: "smug-tilt",
            isCustomized: true,
          },
          summary: {
            availableAppliedActions: [
              { id: "smug-tilt", label: "轻轻歪头" },
            ],
            defaultAppliedActionId: "smug-tilt",
            selectedAppliedActionId: "smug-tilt",
            previewAppliedActionId: "smug-tilt",
            selectedAppliedActionLabel: "轻轻歪头",
            runtimeActionLabels: ["轻轻歪头"],
            runtimeActionSummary: "当前模板：轻轻歪头",
            canSwitchAction: true,
            selectedTemplatePlaybackType: "loop",
            selectedTemplatePlaybackLabel: "循环播放",
            selectedAppliedActionEffectPresets: "micro-tilt",
            previewTemplatePlaybackType: "loop",
            previewAppliedActionEffectPresets: "micro-tilt",
            hasRuntimeAction: true,
            stateGroupId: "user-feedback",
            stateGroupName: "用户反馈状态组",
            stateGroupTag: "用户反馈",
            stateGroupRuleSummary:
              "结束后回到原状态，并且这段规则摘要同样很长，不能覆盖素材卡片。",
          },
          materialPool: {
            materials: [
              {
                id: "feedback-shy-cover",
                src: "data:image/png;base64,feedback-shy-cover",
                label: "封面素材",
                enabled: true,
                assetRef: { type: "system", assetId: "default-pet/feedback-shy" },
              },
            ],
            coverMaterial: {
              id: "feedback-shy-cover",
              src: "data:image/png;base64,feedback-shy-cover",
              label: "封面素材",
              enabled: true,
              assetRef: { type: "system", assetId: "default-pet/feedback-shy" },
            },
            enabledMaterials: [
              {
                id: "feedback-shy-cover",
                src: "data:image/png;base64,feedback-shy-cover",
                label: "封面素材",
                enabled: true,
                assetRef: { type: "system", assetId: "default-pet/feedback-shy" },
              },
            ],
          },
        },
      ],
      freeActivityActionGroups: [],
    }));

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAssetsPanel(root);

    const actionCard = getActionEditorActionCard(root, "feedback-shy");
    const info = actionCard.querySelector<HTMLElement>(
      ".pet-action-editor-gallery-row__info",
    );
    const materials = actionCard.querySelector<HTMLElement>(
      ".pet-action-editor-gallery-row__materials",
    );
    const actions = actionCard.querySelector<HTMLElement>(
      ".pet-action-editor-gallery-row__actions",
    );
    const title = actionCard.querySelector<HTMLElement>(
      ".pet-action-editor-action-card__copy h3",
    );
    const description = actionCard.querySelector<HTMLElement>(
      ".pet-action-editor-action-card__description",
    );
    const summaryMeta = actionCard.querySelector<HTMLElement>(
      ".pet-action-editor-action-card__summary-meta",
    );

    expect(info).not.toBeNull();
    expect(materials).toBeNull();
    expect(actions).not.toBeNull();
    expect(title?.textContent).toContain("非常长的动作组名称");
    expect(description?.getAttribute("title")).toContain(
      "这是一段非常长的动作组描述",
    );
    expect(summaryMeta?.textContent).toContain("当前模板：轻轻歪头");
    expect(actions?.querySelector('[data-action-editor-manage-materials="feedback-shy"]')).not.toBeNull();
    const previewMaterialTile = actionCard.querySelector<HTMLElement>(
      '[data-action-editor-material-preview] [data-action-editor-material-tile="feedback-shy"]',
    );
    const previewMaterialButton = actionCard.querySelector<HTMLElement>(
      '[data-action-editor-material-preview] [data-action-editor-preview-material="feedback-shy"]',
    );

    expect(previewMaterialTile).not.toBeNull();
    expect(previewMaterialButton).not.toBeNull();
    expect(
      previewMaterialTile?.querySelector(
        '[data-action-editor-material-menu-trigger]',
      ),
    ).toBeNull();
    expect(
      previewMaterialTile?.querySelector(
        ".pet-action-editor-gallery-row__material-caption, .pet-action-editor-gallery-row__material-meta",
      ),
    ).not.toBeNull();
    expect(
      actionCard.querySelector('[data-action-editor-material-preview] [data-action-editor-add-material="feedback-shy"]'),
    ).not.toBeNull();
    expect(actionCard.querySelector(".pet-action-editor-material-preview__rail-head")).not.toBeNull();
    expect(actionCard.querySelector("[data-action-editor-material-preview]")?.textContent).toContain("封面素材");
    expect(actionCard.querySelector("[data-action-editor-material-preview]")?.textContent).toContain("素材");
    expect(previewMaterialButton?.getAttribute("aria-label")).toContain(
      "封面素材，封面",
    );
  });

  it("renders actionEditor cards and picker copy from layered action-group fields without flat aliases", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    createDesktopPetActionEditorModelMock.mockImplementation(() => ({
      actionGroups: [
        {
          id: "feedback-shy",
          slot: "feedback-shy",
          definition: {
            id: "feedback-shy",
            behaviorState: "user-feedback",
            visualSlot: "feedback-shy",
            name: "害羞反馈组",
            description: "用户触发害羞反馈时使用的动作。",
            stateGroupName: "用户反馈状态组",
            stateGroupTag: "用户反馈",
            stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
          },
          editable: {
            durationMs: 7000,
            selectedAppliedActionId: "expression-angry-pop",
            isCustomized: true,
          },
          summary: {
            availableAppliedActions: [
              { id: "smug-tilt", label: "轻轻歪头" },
              { id: "expression-angry-pop", label: "强力回弹" },
            ],
            defaultAppliedActionId: "smug-tilt",
            selectedAppliedActionId: "expression-angry-pop",
            previewAppliedActionId: "expression-angry-pop",
            selectedAppliedActionLabel: "强力回弹",
            runtimeActionLabels: ["轻轻歪头", "强力回弹"],
            runtimeActionSummary: "当前动作：强力回弹",
            canSwitchAction: true,
            selectedTemplatePlaybackType: "once",
            selectedTemplatePlaybackLabel: "单次播放",
            selectedAppliedActionEffectPresets: "micro-tilt",
            previewTemplatePlaybackType: "once",
            previewAppliedActionEffectPresets: "micro-tilt",
            hasRuntimeAction: true,
            stateGroupId: "user-feedback",
            stateGroupName: "用户反馈状态组",
            stateGroupTag: "用户反馈",
            stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
          },
        },
      ],
    }));

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAssetsPanel(root);

    const actionCard = getActionEditorActionCard(root, "feedback-shy");
    const stateTag = actionCard.querySelector<HTMLElement>(
      '[data-action-editor-state-tag="user-feedback"]',
    );
    const addTile = actionCard.querySelector<HTMLButtonElement>(
      '[data-action-editor-add-material="feedback-shy"]',
    );

    expect(stateTag?.textContent).toBe("用户反馈");
    expect(addTile?.textContent).toContain("添加素材");
    expect(actionCard.textContent).toContain("害羞反馈组");
    expect(
      actionCard.querySelector(".pet-action-editor-action-card__description")
        ?.textContent,
    ).toBe("用户触发害羞反馈时使用的动作。可打断当前状态，结束后回到原状态。");
    expect(
      actionCard.querySelector(".pet-action-editor-action-card__rule-summary"),
    ).toBeNull();
    expect(actionCard.textContent).toContain("未配置素材");
    expect(actionCard.textContent).toContain("Custom");

    addTile?.click();

    const pickerModal = root.querySelector<HTMLElement>(
      '[data-action-editor-picker-modal="feedback-shy"]',
    );

    expect(pickerModal).not.toBeNull();
    expect(pickerModal?.querySelector(".pet-ui-secondary-window__title")?.textContent).toBe("害羞反馈组");
    expect(pickerModal?.textContent).toContain("Action Material");
    expect(pickerModal?.textContent).toContain("当前动作：强力回弹");
    expect(root.querySelector("[data-action-editor-action-card]")).not.toBeNull();
  });

  it("keeps behavior controls out of the basic material workspace", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openRestPhoneActionEditorCard(root);

    expect(
      root.querySelectorAll("[data-action-editor-action-group]"),
    ).toHaveLength(0);
    const inspector = root.querySelector<HTMLElement>(
      '[data-action-editor-detail-inspector="rest-phone"]',
    );

    expect(inspector).toBeNull();
    expect(
      root.querySelector(
        '[data-action-editor-manage-materials="rest-phone"]',
      ),
    ).not.toBeNull();
    expect(root.textContent).not.toContain("触发方式");
    expect(root.textContent).not.toContain("修改后会在下次进入该动作组时生效");
  });

  it("shows a scoped toast when resetting a actionEditor asset back to default", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedSandboxPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "data:image/png;base64,custom-rest-phone",
      },
      actionEditorActionGroupSettings: {},
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    const actionCard = openRestPhoneActionEditorCard(root);
    const resetButton = actionCard.querySelector<HTMLButtonElement>(
      '[data-action="reset-action-editor-asset"][data-slot="free-activity"]',
    );

    if (!resetButton) {
      throw new Error("Expected free-activity reset button to mount");
    }

    resetButton.click();

    await flushMicrotasks(12);
    expectDefaultSuiteRestPhoneSource(readSandboxPreferences(storage));
    expect(toastControllerShowMock).toHaveBeenCalledWith({
      title: "已恢复默认素材",
      message: "玩手机",
      tone: "success",
    });
  });

  it("clears only the current action group material pool when resetting to default", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedSandboxPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        "free-activity": "data:image/png;base64,custom-rest-phone",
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
              label: "自由活动 · 手机",
            },
          ],
        },
        {
          actionGroupId: "feedback-shy",
          coverAssetRef: { type: "system", assetId: "default-pet/feedback-shy" },
          materialRefs: [
            {
              assetRef: { type: "system", assetId: "default-pet/feedback-shy" },
              enabled: true,
              label: "交互反馈 · 害羞",
            },
          ],
        },
      ],
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    const actionCard = openRestPhoneActionEditorCard(root);
    const resetButton = actionCard.querySelector<HTMLButtonElement>(
      '[data-action="reset-action-editor-asset"][data-slot="free-activity"]',
    );

    if (!resetButton) {
      throw new Error("Expected free-activity reset button to mount");
    }

    resetButton.click();

    await flushMicrotasks(12);
    const preferences = readSandboxPreferences(storage);

    expect(preferences.actionGroupMaterialPools).toContainEqual(
      expect.objectContaining({
        actionGroupId: "feedback-shy",
        coverAssetRef: { type: "system", assetId: "default-pet/feedback-shy" },
      }),
    );
    const phone = preferences.actionGroupsV2!.groups.find(group => group.id === "rest-phone")!.visual.materialPool;
    expect(preferences.actionGroupMaterialPools).toContainEqual({
      actionGroupId: "rest-phone",
      coverMaterialId: phone.materials[0].id,
      coverAssetRef: { type: "system", assetId: "default-pet/rest-phone" },
      materialRefs: [
        {
          materialId: phone.materials[0].id,
          assetRef: { type: "system", assetId: "default-pet/rest-phone" },
          enabled: true,
        },
        {
          materialId: phone.materials[1].id,
          assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
          enabled: true,
        },
        {
          materialId: phone.materials[2].id,
          assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-3" },
          enabled: true,
        },
      ],
    });
    expect(
      preferences.suiteLibrary.suites[0]?.actionGroupMaterialPools?.map(
        (pool) => pool.actionGroupId,
      ),
    ).toEqual(expect.arrayContaining(["feedback-shy", "rest-phone"]));
    expectDefaultSuiteRestPhoneSource(preferences);
  });

  it("shows runtime-applied action labels in flat actionEditor cards and removes legacy action-type copy", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await seedSandboxPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {
        "feedback-shy": {
          durationMs: 7000,
          selectedAppliedActionId: "smug-tilt",
        },
      },
      dividerPercent: 50,
    });

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAdvancedEditor(root);

    const tiptoeCard = getActionEditorActionCard(root, "rest-tiptoe");
    const tiptoeSelect = tiptoeCard.querySelector<HTMLSelectElement>(
      '[data-action-editor-action-template="rest-tiptoe"]',
    );

    expect(tiptoeSelect?.selectedOptions[0]?.textContent?.trim()).toBe(
      "强力回弹",
    );
    expect(
      getActionEditorActionCard(root, "rest-tiptoe").textContent,
    ).toContain("单次播放");
    const shyCard = getActionEditorActionCard(root, "feedback-shy");
    const shySelect = shyCard.querySelector<HTMLSelectElement>(
      '[data-action-editor-action-template="feedback-shy"]',
    );

    expect(shySelect?.selectedOptions[0]?.textContent?.trim()).toBe(
      "轻轻歪头",
    );
    expect(shyCard.textContent).toContain("循环播放");
    expect(shyCard.textContent).toContain("动作模板");
    expect(shyCard.textContent).toContain("播放类型");
    expect(shyCard.textContent).toContain("修改后会在下次进入该动作组时生效");
    expect(shyCard.textContent).toContain("静息");
    expect(
      shyCard.querySelector('[data-action-editor-switch-material="feedback-shy"]')
    ).toBeNull();
    expect(
      shyCard.querySelector('[data-action-editor-add-material="feedback-shy"]'),
    ).toBeNull();
    expect(
      shyCard.querySelector("[data-action-editor-material-menu-trigger]"),
    ).toBeNull();
    expect(
      shyCard.querySelector('[data-action-editor-manage-materials="feedback-shy"]'),
    ).toBeNull();
    expect(shyCard.textContent).not.toContain("添加素材");
    expect(shyCard.textContent).not.toContain("素材池");
    expect(shyCard.textContent).not.toContain("动作类型（兼容字段）");
  });

  it("renders idle as unbound by default and keeps the card out of the empty-state branch", async () => {
    const root = document.createElement("div");
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);

    await mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    openActionEditorAssetsPanel(root);

    const idleCard = getActionEditorActionCard(root, "idle");

    expect(idleCard.textContent).toContain("可选模板：静息");
    expect(idleCard.textContent).not.toContain("当前没有可选动作");
    expect(
      idleCard.querySelector('[data-action-editor-summary-meta="idle"]')
        ?.textContent,
    ).toContain("可选模板：静息");
  });
});
