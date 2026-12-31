// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createDesktopPetActionEditorModel,
  type PetActionEditorActionGroupSummary,
} from "../suite/pet-action-editor-model";
import { DEFAULT_PET_TRIGGER_BINDINGS } from "../state/pet-preferences";
import { ACTION_WORKFLOW_NAVIGATE_EVENT } from "../action-authoring/pet-action-workflow-events";
import { mountPetConsoleApp } from "./app";
import { renderActionEditorMaterialPoolPage } from "./action-editor-material-pool";
import { fitActionEditorSelectMenu } from "./action-editor-select-field";
import {
  renderActionEditorActionTemplateField,
  resolveActionEditorTemplateFieldOptions,
} from "./action-editor-template-field";
import {
  createStorageStub,
  seedEditableSuitePreferences,
  createTestAppearance,
  getActionEditorActionCard,
  openActionEditorAdvancedEditor,
  openActionEditorCreateGroupForm,
} from "./test-helpers";
import {
  flushMicrotasks,
  readSandboxPreferences,
} from "../pet-app/test-helpers";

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

function createSummary(
  overrides: Partial<PetActionEditorActionGroupSummary> = {},
): PetActionEditorActionGroupSummary {
  return {
    templateCatalogEntries: [],
    availableAppliedActions: [],
    templateCandidateGroups: [],
    defaultAppliedActionId: null,
    selectedAppliedActionId: null,
    runtimeSelectedAppliedActionId: null,
    selectedTemplateFailureReason: null,
    selectedTemplatePlaybackLabel: null,
    usesSystemDefault: false,
    canSwitchAction: true,
    runtimeActionSummary: "待机",
    ...overrides,
  } as unknown as PetActionEditorActionGroupSummary;
}

function readMenuOptions(menu: HTMLElement): HTMLButtonElement[] {
  return Array.from(
    menu.querySelectorAll<HTMLButtonElement>("[data-select-menu-option]"),
  );
}

async function mountConsole(storage: Storage): Promise<HTMLElement> {
  const root = document.createElement("div");
  document.body.append(root);
  vi.stubGlobal("localStorage", storage);
  await seedEditableSuitePreferences(storage);
  await mountPetConsoleApp(root, {
    appearance: createTestAppearance(),
    storage,
  });
  return root;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  toastControllerShowMock.mockClear();
});

describe("action editor shared select fields", () => {
  it("mirrors grouped template candidates between the native proxy and the compact menu", () => {
    const { nativeOptions, menuOptions, currentValue } =
      resolveActionEditorTemplateFieldOptions(
        createSummary({
          usesSystemDefault: true,
          selectedAppliedActionId: null,
          availableAppliedActions: [
            { id: "expression-pop", label: "Pop" },
            { id: "notice-pop", label: "Notice" },
          ],
          templateCandidateGroups: [
            {
              scope: "slot-local",
              label: "同状态组",
              options: [{ id: "expression-pop", label: "Pop", baseSlot: "expression" }],
            },
            {
              scope: "cross-slot",
              label: "其它状态组",
              options: [{ id: "notice-pop", label: "Notice", baseSlot: "idle" }],
            },
          ],
        }),
      );

    expect(nativeOptions).toContain('<option value="" selected>默认待机</option>');
    expect(nativeOptions).toContain('<optgroup label="同状态组">');
    expect(nativeOptions).toContain('<optgroup label="其它状态组">');
    expect(menuOptions).toEqual([
      { value: "", label: "默认待机" },
      { value: "expression-pop", label: "Pop", group: "同状态组" },
      { value: "notice-pop", label: "Notice", group: "其它状态组" },
    ]);
    expect(currentValue).toBe("");
  });

  it("keeps a retired template as a disabled entry instead of flattening or clearing it", () => {
    const { nativeOptions, menuOptions, currentValue } =
      resolveActionEditorTemplateFieldOptions(
        createSummary({
          selectedAppliedActionId: "notice-pop",
          availableAppliedActions: [{ id: "expression-pop", label: "Pop" }],
        }),
      );

    expect(nativeOptions).toContain(
      '<option value="notice-pop" selected disabled data-action-editor-unavailable-template="true">不可用：notice-pop</option>',
    );
    expect(menuOptions).toContainEqual({
      value: "notice-pop",
      label: "不可用：notice-pop",
      disabled: true,
    });
    expect(currentValue).toBe("notice-pop");
  });

  it("renders a disabled placeholder when the action group has no registered template", () => {
    const { nativeOptions, menuOptions, currentValue } =
      resolveActionEditorTemplateFieldOptions(createSummary());
    const root = document.createElement("div");
    root.innerHTML = `<select>${nativeOptions}</select>`;
    document.body.append(root);
    const select = root.querySelector<HTMLSelectElement>("select")!;

    expect(nativeOptions).toBe(
      '<option value="" disabled>该动作组尚未注册模板</option>',
    );
    expect(select.value).toBe("");
    expect(select.querySelector("option")?.disabled).toBe(true);
    expect(menuOptions).toEqual([
      { value: "", label: "该动作组尚未注册模板", disabled: true },
    ]);
    expect(currentValue).toBe("");
  });

  it("opens upward when the scroll host has no room below", () => {
    const host = document.createElement("div");
    host.setAttribute("data-console-main-scroll", "");
    host.innerHTML = renderActionEditorActionTemplateField({
      actionGroupId: "rest-phone",
      summary: createSummary({
        availableAppliedActions: [{ id: "expression-pop", label: "Pop" }],
      }),
      disabled: false,
    });
    document.body.append(host);
    const menu = host.querySelector<HTMLElement>(
      '[data-action-editor-action-template-menu="rest-phone"]',
    )!;
    const list = menu.querySelector<HTMLElement>(".pet-ui-select-menu__list")!;
    vi.spyOn(host, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 600, 700),
    );
    vi.spyOn(menu, "getBoundingClientRect").mockReturnValue(
      new DOMRect(20, 660, 200, 34),
    );
    Object.defineProperty(list, "scrollHeight", { value: 400, configurable: true });

    fitActionEditorSelectMenu(menu);

    expect(menu.classList.contains("is-opening-up")).toBe(true);
    expect(menu.style.getPropertyValue("--pet-ui-select-menu-list-max-height")).toBe(
      "220px",
    );
  });

  it("caps the list to the space actually available inside the scroll host", () => {
    const host = document.createElement("div");
    host.setAttribute("data-console-main-scroll", "");
    host.innerHTML = renderActionEditorActionTemplateField({
      actionGroupId: "rest-phone",
      summary: createSummary({
        availableAppliedActions: [{ id: "expression-pop", label: "Pop" }],
      }),
      disabled: false,
    });
    document.body.append(host);
    const menu = host.querySelector<HTMLElement>(
      '[data-action-editor-action-template-menu="rest-phone"]',
    )!;
    const list = menu.querySelector<HTMLElement>(".pet-ui-select-menu__list")!;
    vi.spyOn(host, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 600, 420),
    );
    vi.spyOn(menu, "getBoundingClientRect").mockReturnValue(
      new DOMRect(20, 180, 200, 34),
    );
    Object.defineProperty(list, "scrollHeight", { value: 400, configurable: true });

    fitActionEditorSelectMenu(menu);

    expect(menu.classList.contains("is-opening-up")).toBe(false);
    expect(menu.style.getPropertyValue("--pet-ui-select-menu-list-max-height")).toBe(
      "200px",
    );
  });

  it("renders the hidden proxy and the compact menu together for the template field", () => {
    const markup = renderActionEditorActionTemplateField({
      actionGroupId: "rest-phone",
      summary: createSummary({
        availableAppliedActions: [{ id: "expression-pop", label: "Pop" }],
      }),
      disabled: false,
    });
    const root = document.createElement("div");
    root.innerHTML = markup;
    document.body.append(root);

    const select = root.querySelector<HTMLSelectElement>("select");
    const menu = root.querySelector<HTMLElement>(
      '[data-action-editor-action-template-menu="rest-phone"]',
    );
    expect(select?.classList.contains("pet-ui-native-select-proxy")).toBe(true);
    expect(select?.getAttribute("aria-hidden")).toBe("true");
    expect(select?.tabIndex).toBe(-1);
    expect(menu?.classList.contains("pet-ui-select-menu--compact")).toBe(true);
    expect(
      menu?.querySelector<HTMLButtonElement>("[data-select-menu-trigger]")?.id,
    ).toBe("action-editor-action-template-rest-phone-trigger");
    expect(readMenuOptions(menu!).map((option) => option.dataset.selectMenuValue)).toEqual([
      "expression-pop",
    ]);
  });

  it("opens upward and caps the list height when the scroll host has no room below", () => {
    const host = document.createElement("div");
    host.setAttribute("data-console-main-scroll", "");
    host.innerHTML = renderActionEditorActionTemplateField({
      actionGroupId: "rest-phone",
      summary: createSummary({
        availableAppliedActions: [{ id: "expression-pop", label: "Pop" }],
      }),
      disabled: false,
    });
    document.body.append(host);
    const menu = host.querySelector<HTMLElement>(
      '[data-action-editor-action-template-menu="rest-phone"]',
    )!;
    const list = menu.querySelector<HTMLElement>(".pet-ui-select-menu__list")!;
    vi.spyOn(host, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 600, 700),
    );
    vi.spyOn(menu, "getBoundingClientRect").mockReturnValue(
      new DOMRect(20, 660, 200, 34),
    );
    Object.defineProperty(list, "scrollHeight", { value: 400, configurable: true });

    fitActionEditorSelectMenu(menu);

    expect(menu.classList.contains("is-opening-up")).toBe(true);
    expect(menu.style.getPropertyValue("--pet-ui-select-menu-list-max-height")).toBe(
      "220px",
    );
  });

  it("drives the action template proxy from the compact menu in the advanced editor", async () => {
    const storage = createStorageStub();
    const root = await mountConsole(storage);
    openActionEditorAdvancedEditor(root);

    const card = getActionEditorActionCard(root, "rest-phone");
    const select = card.querySelector<HTMLSelectElement>(
      '[data-action-editor-action-template="rest-phone"]',
    );
    const menu = card.querySelector<HTMLElement>(
      '[data-action-editor-action-template-menu="rest-phone"]',
    );

    if (!select || !menu) {
      throw new Error("Expected the advanced action template select to mount");
    }

    expect(select.classList.contains("pet-ui-native-select-proxy")).toBe(true);
    expect(
      Array.from(
        menu.querySelectorAll<HTMLElement>(".pet-ui-select-menu__group-label"),
        (label) => label.textContent,
      ),
    ).toEqual(
      Array.from(select.querySelectorAll("optgroup"), (group) =>
        group.getAttribute("label"),
      ),
    );

    const target = readMenuOptions(menu).find(
      (option) => option.dataset.selectMenuValue !== select.value,
    );

    if (!target) {
      throw new Error("Expected a different template candidate to switch to");
    }

    const nextTemplateId = target.dataset.selectMenuValue;
    menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger]")?.click();
    target.click();

    expect(select.value).toBe(nextTemplateId);
    expect(
      menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger]")?.textContent,
    ).toContain(target.textContent?.trim() ?? "");

    await flushMicrotasks(12);

    expect(
      readSandboxPreferences(storage).actionEditorActionGroupSettings["free-activity"],
    ).toMatchObject({ selectedAppliedActionId: nextTemplateId });
    expect(toastControllerShowMock).toHaveBeenCalledWith({
      title: "动作模板已保存",
      message: target.textContent?.trim(),
      tone: "success",
    });
  });

  it("drives trigger source and target bindings from the compact menus", async () => {
    const storage = createStorageStub();
    const root = await mountConsole(storage);
    openActionEditorAdvancedEditor(root);

    const card = getActionEditorActionCard(root, "feedback-head-pat");
    const sourceSelect = card.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-source="feedback-head-pat"]',
    );
    const sourceMenu = card.querySelector<HTMLElement>(
      '[data-action-editor-trigger-source-menu="feedback-head-pat"]',
    );
    const targetMenu = card.querySelector<HTMLElement>(
      '[data-action-editor-trigger-target-menu="feedback-head-pat"]',
    );

    if (!sourceSelect || !sourceMenu || !targetMenu) {
      throw new Error("Expected the advanced trigger selects to mount");
    }

    expect(sourceSelect.classList.contains("pet-ui-native-select-proxy")).toBe(true);
    expect(sourceSelect.value).toBe("user");
    expect(readMenuOptions(targetMenu).map((option) => option.dataset.selectMenuValue)).toEqual(
      Array.from(
        card.querySelector<HTMLSelectElement>(
          '[data-action-editor-trigger-target="feedback-head-pat"]',
        )?.options ?? [],
        (option) => option.value,
      ),
    );

    const sourceTrigger = sourceMenu.querySelector<HTMLButtonElement>(
      "[data-select-menu-trigger]",
    );
    sourceTrigger?.click();
    const noneOption = readMenuOptions(sourceMenu).find(
      (option) => option.dataset.selectMenuValue === "none",
    );
    noneOption?.click();

    expect(sourceSelect.value).toBe("none");
    expect(sourceTrigger?.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(sourceTrigger);

    await flushMicrotasks(12);

    expect(
      readSandboxPreferences(storage).triggerBindings["pet-click.head"],
    ).toBeNull();
    expect(toastControllerShowMock).toHaveBeenCalledWith({
      title: "触发映射已保存",
      message: "触发映射已解除",
      tone: "success",
    });
  });

  it("restores focus to the visible trigger of the token the blueprint asked for", async () => {
    const storage = createStorageStub();
    const root = await mountConsole(storage);

    root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
    root.querySelector<HTMLElement>("[data-action-workflow-blueprint-root]")?.dispatchEvent(
      new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
        bubbles: true,
        detail: { section: "action-editor", triggerToken: "pet-click.head" },
      }),
    );

    const rule = root.querySelector<HTMLElement>(
      '[data-action-editor-trigger-rule="feedback-head-pat"]',
    );
    // 焦点落到触发目标的可见 trigger（隐藏代理不再接收焦点）。
    const focusedTrigger = rule?.querySelector<HTMLButtonElement>(
      '[data-action-editor-trigger-target-menu] [data-select-menu-trigger]',
    );
    const focusedProxy = rule?.querySelector<HTMLSelectElement>(
      '[data-action-editor-trigger-target]',
    );

    expect(focusedTrigger).not.toBeNull();
    expect(focusedProxy?.getAttribute("data-action-editor-trigger-focused")).toBe("true");
    expect(document.activeElement).toBe(focusedTrigger);
  });

  it("keeps the material pool inspector on the same shared fields", () => {
    const model = createDesktopPetActionEditorModel({
      appearanceSources: {},
      actionGroupSettings: {},
    });
    const actionGroup = model.actionGroups.find(
      (candidate) => candidate.id === "rest-phone",
    );

    if (!actionGroup) {
      throw new Error("Expected the rest-phone action group in the editor model");
    }

    const markup = renderActionEditorMaterialPoolPage({
      actionGroup,
      systemItems: [],
      galleryItems: [],
      preferencesSnapshot: { gallerySystemItemNames: {} },
      triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS, "pet-click.head": "rest-phone" },
      showAdvancedInspector: true,
      showBackAction: false,
    });
    const root = document.createElement("div");
    root.innerHTML = markup;
    document.body.append(root);

    const templateSelect = root.querySelector<HTMLSelectElement>(
      '[data-action-editor-action-template="rest-phone"]',
    );
    expect(templateSelect?.classList.contains("pet-ui-native-select-proxy")).toBe(true);
    expect(
      root.querySelector('[data-action-editor-action-template-menu="rest-phone"]'),
    ).not.toBeNull();
    expect(
      root.querySelector('[data-action-editor-trigger-source-menu="rest-phone"]'),
    ).not.toBeNull();
    expect(root.textContent).not.toContain("<select");
  });

  it("wires the create / copy template form selects to the shared menu", async () => {
    const storage = createStorageStub();
    const root = await mountConsole(storage);
    const form = openActionEditorCreateGroupForm(root);

    form
      .querySelector<HTMLButtonElement>('[data-action-template-authoring-open="create"]')
      ?.click();
    const editor = form.querySelector<HTMLElement>("[data-action-template-authoring-editor]");
    expect(editor?.hidden).toBe(false);

    const baseSlotSelect = form.querySelector<HTMLSelectElement>(
      "[data-action-template-base-slot]",
    );
    const playbackSelect = form.querySelector<HTMLSelectElement>(
      "[data-action-template-playback]",
    );
    const timingSelect = form.querySelector<HTMLSelectElement>(
      "[data-action-template-timing-policy]",
    );
    const baseSlotMenu = form.querySelector<HTMLElement>(
      "[data-action-template-base-slot-menu]",
    );
    const playbackMenu = form.querySelector<HTMLElement>(
      "[data-action-template-playback-menu]",
    );
    const timingMenu = form.querySelector<HTMLElement>(
      "[data-action-template-timing-policy-menu]",
    );

    if (
      !baseSlotSelect ||
      !playbackSelect ||
      !timingSelect ||
      !baseSlotMenu ||
      !playbackMenu ||
      !timingMenu
    ) {
      throw new Error("Expected the template authoring selects to mount");
    }

    expect(baseSlotSelect.classList.contains("pet-ui-native-select-proxy")).toBe(true);
    expect(playbackSelect.classList.contains("pet-ui-native-select-proxy")).toBe(true);
    expect(timingSelect.classList.contains("pet-ui-native-select-proxy")).toBe(true);

    // 复制已有模板：代理值由代码写入后，可见 trigger 必须同步同一状态。
    form
      .querySelector<HTMLButtonElement>('[data-action-template-authoring-open="copy"]')
      ?.click();
    const playbackTrigger = playbackMenu.querySelector<HTMLButtonElement>(
      "[data-select-menu-trigger]",
    );
    const timingTrigger = timingMenu.querySelector<HTMLButtonElement>(
      "[data-select-menu-trigger]",
    );
    const baseSlotTrigger = baseSlotMenu.querySelector<HTMLButtonElement>(
      "[data-select-menu-trigger]",
    );
    const selectedLabel = (select: HTMLSelectElement): string =>
      select.selectedOptions[0]?.textContent?.trim() ?? "";

    expect(playbackTrigger?.textContent).toContain(selectedLabel(playbackSelect));
    expect(timingTrigger?.textContent).toContain(selectedLabel(timingSelect));
    expect(baseSlotTrigger?.textContent).toContain(selectedLabel(baseSlotSelect));

    // 通过共享菜单切换节奏 / 播放方式，仍需驱动原有的周期字段联动。
    const cycleField = form.querySelector<HTMLElement>("[data-action-template-cycle-field]");
    timingTrigger?.click();
    readMenuOptions(timingMenu)
      .find((option) => option.dataset.selectMenuValue === "preset")
      ?.click();
    playbackTrigger?.click();
    readMenuOptions(playbackMenu)
      .find((option) => option.dataset.selectMenuValue === "loop")
      ?.click();

    expect(timingSelect.value).toBe("preset");
    expect(playbackSelect.value).toBe("loop");
    expect(cycleField?.hidden).toBe(true);
    expect(
      form.querySelector<HTMLElement>("[data-action-template-cycle-label]")?.textContent,
    ).toBe("完成预算（毫秒）");
  });

  it("wires the new action-group row selectors to the shared menu and the popup fit", async () => {
    const storage = createStorageStub();
    const root = await mountConsole(storage);
    const form = openActionEditorCreateGroupForm(root);

    const fields = [
      {
        select: "[data-action-editor-create-group-state-group]",
        menu: "[data-action-editor-create-group-state-group-menu]",
        triggerId: "action-editor-create-group-state-group-trigger",
        label: "归属状态组",
      },
      {
        select: "[data-action-editor-create-group-slot]",
        menu: "[data-action-editor-create-group-slot-menu]",
        triggerId: "action-editor-create-group-slot-trigger",
        label: "基准动作槽位",
      },
      {
        select: "[data-action-editor-create-group-template]",
        menu: "[data-action-editor-create-group-template-menu]",
        triggerId: "action-editor-create-group-template-trigger",
        label: "动作模板",
      },
    ];

    for (const field of fields) {
      const select = form.querySelector<HTMLSelectElement>(field.select);
      const menu = form.querySelector<HTMLElement>(field.menu);
      const list = menu?.querySelector<HTMLElement>(".pet-ui-select-menu__list");

      if (!select || !menu || !list) {
        throw new Error(`Expected ${field.label} to mount as a shared select field`);
      }

      // 行内 label 指向可见 trigger，原生 select 只是 aria-hidden 代理。
      expect(select.classList.contains("pet-ui-native-select-proxy")).toBe(true);
      expect(select.getAttribute("aria-hidden")).toBe("true");
      expect(menu.closest(".pet-action-editor-select-field")?.querySelector("select")).toBe(select);
      expect(
        form.querySelector(`[for="${field.triggerId}"]`)?.textContent,
      ).toContain(field.label);

      const trigger = menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger]");
      expect(list.hidden).toBe(true);

      trigger?.click();
      expect(list.hidden).toBe(false);
      // 展开前走共享的空间拟合：jsdom 无布局，属性被写入即证明接线生效。
      expect(menu.style.getPropertyValue("--pet-ui-select-menu-list-max-height")).not.toBe("");
      expect(trigger?.getAttribute("aria-expanded")).toBe("true");

      trigger?.click();
      expect(list.hidden).toBe(true);
    }
  });
});
