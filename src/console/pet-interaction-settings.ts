import { petInteractionHost, type PetInteractionStatus } from "../shell/pet-interaction";
import { desktopPetSettings } from "../state/pet-interaction-settings";
import { FREE_ACTIVITY_LINE_CHANCE_PERCENTS, type FreeActivityLineChancePercent, type PetPreferences } from "../state/pet-preferences-types";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import { createSelectMenuController, renderSelectMenu, syncSelectMenuFromSelect } from "./select-menu";
import { fitSelectMenuWithinContainer } from "./select-menu-fit";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

const rows = [
  {
    key: "actionLinesEnabled",
    title: "显示动作台词",
    help: "所有桌宠共用，可离线显示，关闭后仍可在蓝图试演。",
  },
  {
    key: "touchAi",
    title: "触摸时用 AI 回应",
    help: "点击桌宠上半身或下半身并触发绑定动作时，会将本次触摸、公开角色设定和最近最多 3 轮主聊天文字发给模型，可能产生费用。回应显示在桌面，可接着追问。",
  },
  {
    key: "activityContext",
    title: "聊天时带上刚才的自由活动",
    help: "下一条主聊天可能附带刚才的动作描述和已显示的台词。播放时不调用模型。",
  },
] as const;

type SettingKey = typeof rows[number]["key"];
type Settings = ReturnType<typeof desktopPetSettings>;

const chanceLabels: Record<FreeActivityLineChancePercent, string> = { 10: "少", 25: "适中", 75: "多", 100: "每次" };
const chanceOptions = FREE_ACTIVITY_LINE_CHANCE_PERCENTS.map(chance => ({
  value: String(chance), label: `${chanceLabels[chance]} · ${chance}%`,
}));

export function renderPetInteractionSettings(settings: Settings): string {
  const [actionLines, ...chatControls] = rows.map(({ key, title, help }) => {
    const selected = settings[key];
    const needsModel = key !== "actionLinesEnabled";
    return `<div class="pet-ui-settings-row pet-console-general-row">
        <div class="pet-ui-settings-row__copy">
          <strong id="interaction-${key}">${title}</strong>
          <span id="interaction-${key}-help">${help}</span>
        </div>
        <div class="pet-ui-settings-row__actions pet-console-general-row__actions">
          <button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" role="switch"
            data-pet-interaction="${key}" aria-checked="${selected}" aria-labelledby="interaction-${key}"
            aria-describedby="interaction-${key}-help${needsModel ? " interaction-model" : ""}"
            ${needsModel && !selected ? "disabled" : ""}>${selected ? "已开启" : "已关闭"}</button>
        </div>
      </div>`;
  });
  const chance = String(settings.freeActivityLineChancePercent);
  return `<section class="pet-ui-settings-group pet-console-general-group" data-pet-interactions>
    <div class="pet-ui-settings-group__header pet-console-general-group__header"><h2>桌宠互动</h2></div>
    <div class="pet-ui-settings-block pet-console-advanced-block pet-console-advanced-block--allow-overlay">
      ${actionLines}
      <div class="pet-ui-settings-row pet-console-general-row">
        <div class="pet-ui-settings-row__copy">
          <strong>自由活动台词频率</strong>
          <span id="free-activity-line-chance-help">所有桌宠共用，仅在活动配有台词时生效。</span>
        </div>
        <div class="pet-ui-settings-row__actions pet-console-general-row__actions">
          <div class="pet-console-activity-line-frequency">
            <select class="pet-ui-native-select-proxy" data-free-activity-line-chance aria-hidden="true" tabindex="-1"${settings.actionLinesEnabled ? "" : " disabled"}>
              ${chanceOptions.map(({ value, label }) => `<option value="${value}"${value === chance ? " selected" : ""}>${label}</option>`).join("")}
            </select>
            ${renderSelectMenu({
              options: chanceOptions,
              currentValue: chance,
              ariaLabel: "自由活动台词频率",
              ariaDescribedby: "free-activity-line-chance-help",
              menuAttribute: "data-free-activity-line-menu",
              disabled: !settings.actionLinesEnabled,
            })}
          </div>
        </div>
      </div>
      ${chatControls.join("")}
      <div id="interaction-model" class="pet-console-interaction-model" role="status">正在读取当前桌宠的主聊天模型…</div>
    </div>
  </section>`;
}

const unavailableReasons: Record<string, string> = {
  "unsupported-platform": "请在桌面应用中使用互动聊天。",
  "suite-not-active": "桌宠已切换，请重新打开通用设置。",
  "model-not-selected": "请先为当前桌宠的主聊天选择模型。",
  "empty-model-pool": "请在 AI 设置中添加并启用模型。",
  "model-unavailable": "服务或模型已停用或移除，请在 AI 设置中检查。",
  "missing-credential": "请在 AI 设置中填写模型服务的 API Key。",
  "credential-unavailable": "暂时无法读取模型服务的 API Key，请稍后重试。",
  "route-unsupported": "当前主聊天模型暂不支持互动聊天。",
  "app-quiescing": "应用正在退出。",
  "settings-unavailable": "暂时无法读取模型设置，请稍后再试。",
  "host-unavailable": "暂时无法读取主聊天，请稍后再试。",
  occupied: "主聊天正在使用中。",
};

function describeModel(status: PetInteractionStatus): string {
  const model = [status.providerName, status.modelName].filter(Boolean).join(" · ");
  const reason = status.available ? "" : unavailableReasons[status.reason ?? ""] ?? "暂时无法读取主聊天设置，请稍后再试。";
  const scope = model && (status.modelSource === "model-pool"
    ? `互动暂用 ${model}（模型池中第一个可用模型）。`
    : `互动使用当前桌宠已选的 ${model}。`);
  const firstMessage = model && "主聊天会在首条正式消息受理时建立。";
  const cost = model && "带互动的追问若涉及工具，会用原问题再请求一次模型，可能额外计费。";
  return [scope, firstMessage, cost, reason].filter(Boolean).join("");
}

export function mountPetInteractionSettings({ root, signal, getPreferences, save, saveActivityLineChance, onError, readStatus = petInteractionHost.status }: {
  root: HTMLElement;
  signal: AbortSignal;
  getPreferences(): PetPreferences;
  save(suiteId: string, key: SettingKey, enabled: boolean): Promise<PetPreferencesSubmitOutcome>;
  saveActivityLineChance(chance: FreeActivityLineChancePercent): Promise<PetPreferencesSubmitOutcome>;
  onError(): void;
  readStatus?: (suiteId: string) => Promise<PetInteractionStatus>;
}): void {
  const info = root.querySelector<HTMLElement>("#interaction-model")!;
  const switches = rows.map(({ key }) => ({ key, button: root.querySelector<HTMLButtonElement>(`[data-pet-interaction="${key}"]`)! }));
  const menu = root.querySelector<HTMLElement>("[data-free-activity-line-menu]")!;
  const select = root.querySelector<HTMLSelectElement>("[data-free-activity-line-chance]")!;
  const trigger = menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger]")!;
  createSelectMenuController({ menus: [menu], signal, dismissOnOutsidePointerDown: true, dismissOnScroll: true })
    .mountSelectMenu({
      menu, select,
      onBeforeOpen: () => fitSelectMenuWithinContainer(menu, menu.closest<HTMLElement>("[data-console-main-scroll]")),
    });
  let ready = false;
  let generation = 0;
  let pending = false;
  function sync() {
    const settings = desktopPetSettings(getPreferences());
    for (const { key, button } of switches) {
      const selected = settings[key];
      button.disabled = pending || (key !== "actionLinesEnabled" && !selected && !ready);
      button.setAttribute("aria-checked", String(selected));
      button.textContent = selected ? "已开启" : "已关闭";
    }
    select.value = String(settings.freeActivityLineChancePercent);
    select.disabled = pending || !settings.actionLinesEnabled;
    syncSelectMenuFromSelect({ menu, select });
  }
  async function refresh() {
    const id = ++generation;
    const suiteId = getPreferences().suiteLibrary.activeSuiteId;
    const status: PetInteractionStatus = await readStatus(suiteId).catch(() => ({ available: false }));
    if (signal.aborted || id !== generation || suiteId !== getPreferences().suiteLibrary.activeSuiteId) return;
    info.textContent = describeModel(status);
    ready = status.available || status.reason === "occupied";
    sync();
  }
  async function commit(control: HTMLButtonElement, write: () => Promise<PetPreferencesSubmitOutcome>) {
    const suiteId = getPreferences().suiteLibrary.activeSuiteId;
    const focused = document.activeElement === control;
    pending = true;
    sync();
    let saved = false;
    try {
      const outcome = await write();
      saved = outcome.status === "committed" || outcome.status === "unchanged";
    } catch {
      // A failed commit keeps the previously confirmed value.
    }
    if (signal.aborted) return;
    pending = false;
    sync();
    if (focused && document.activeElement === document.body) control.focus({ preventScroll: true });
    if (!saved) onError();
    if (suiteId !== getPreferences().suiteLibrary.activeSuiteId) void refresh();
  }
  for (const { key, button } of switches) {
    button.addEventListener("click", () => {
      if (button.disabled || pending) return;
      const settings = desktopPetSettings(getPreferences());
      void commit(button, () => save(settings.suiteId, key, !settings[key]));
    }, { signal });
  }
  select.addEventListener("change", () => {
    const chance = FREE_ACTIVITY_LINE_CHANCE_PERCENTS.find(value => String(value) === select.value);
    if (select.disabled || pending || chance === undefined) {
      sync();
      return;
    }
    void commit(trigger, () => saveActivityLineChance(chance));
  }, { signal });
  window.addEventListener("focus", refresh, { signal });
  void refresh();
}
