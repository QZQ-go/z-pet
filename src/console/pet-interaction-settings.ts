import { petInteractionHost, type PetInteractionStatus } from "../shell/pet-interaction";
import { desktopPetSettings } from "../state/pet-interaction-settings";
import type { PetPreferences } from "../state/pet-preferences-types";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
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
    help: "摸头或点击身体时，将本次触摸、公开角色设定和最近最多 3 轮主聊天文字发给模型，可能产生费用。回应显示在桌面，可接着追问。",
  },
  {
    key: "activityContext",
    title: "聊天时带上刚才的自由活动",
    help: "下一条主聊天可能附带刚才的动作描述和已显示的台词。播放时不调用模型。",
  },
] as const;

type SettingKey = typeof rows[number]["key"];
type Settings = ReturnType<typeof desktopPetSettings>;

export function renderPetInteractionSettings(settings: Settings): string {
  const controls = rows.map(({ key, title, help }) => {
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
  return `<section class="pet-ui-settings-group pet-console-general-group" data-pet-interactions>
    <div class="pet-ui-settings-group__header pet-console-general-group__header"><h2>桌宠互动</h2></div>
    <div class="pet-ui-settings-block pet-console-advanced-block">
      ${controls.join("")}
      <div id="interaction-model" class="pet-console-interaction-model" role="status">正在读取当前桌宠的主聊天模型…</div>
    </div>
  </section>`;
}

const unavailableReasons: Record<string, string> = {
  "unsupported-platform": "请在桌面应用中使用互动聊天。",
  "suite-not-active": "桌宠已切换，请重新打开通用设置。",
  "chat-not-established": "先与当前桌宠建立主聊天，即可开启两项聊天功能。",
  "model-not-selected": "请先为当前桌宠的主聊天选择模型。",
  "model-unavailable": "主聊天的服务或模型已停用，请在 AI 设置中检查。",
  "missing-credential": "请在 AI 设置中填写主聊天服务的 API Key。",
  "route-unsupported": "当前主聊天模型暂不支持互动聊天。",
  "app-quiescing": "应用正在退出。",
  "settings-unavailable": "暂时无法读取模型设置，请稍后再试。",
  "host-unavailable": "暂时无法读取主聊天，请稍后再试。",
  occupied: "主聊天正在使用中。",
};

function describeModel(status: PetInteractionStatus): string {
  const model = [status.providerName, status.modelName].filter(Boolean).join(" · ");
  const reason = status.available ? "" : unavailableReasons[status.reason ?? ""] ?? "暂时无法读取主聊天设置，请稍后再试。";
  const scope = model && `两项聊天设置仅对当前桌宠生效，使用 ${model}。`;
  const cost = model && "带互动的追问若涉及工具，会用原问题再请求一次模型，可能额外计费。";
  return [scope, cost, reason].filter(Boolean).join("");
}

export function mountPetInteractionSettings({ root, signal, getPreferences, save, onError, readStatus = petInteractionHost.status }: {
  root: HTMLElement;
  signal: AbortSignal;
  getPreferences(): PetPreferences;
  save(suiteId: string, key: SettingKey, enabled: boolean): Promise<PetPreferencesSubmitOutcome>;
  onError(): void;
  readStatus?: (suiteId: string) => Promise<PetInteractionStatus>;
}): void {
  const info = root.querySelector<HTMLElement>("#interaction-model")!;
  const switches = rows.map(({ key }) => ({ key, button: root.querySelector<HTMLButtonElement>(`[data-pet-interaction="${key}"]`)! }));
  let ready = false;
  let generation = 0;
  let pending: SettingKey | undefined;
  function sync() {
    const settings = desktopPetSettings(getPreferences());
    for (const { key, button } of switches) {
      const selected = settings[key];
      button.disabled = !!pending || (key !== "actionLinesEnabled" && !selected && !ready);
      button.setAttribute("aria-checked", String(selected));
      button.textContent = selected ? "已开启" : "已关闭";
    }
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
  for (const { key, button } of switches) {
    button.addEventListener("click", async () => {
      if (button.disabled || pending) return;
      const settings = desktopPetSettings(getPreferences());
      const focused = document.activeElement === button;
      pending = key;
      sync();
      let saved = false;
      try {
        const outcome = await save(settings.suiteId, key, !settings[key]);
        saved = outcome.status === "committed" || outcome.status === "unchanged";
      } catch {
        // A failed commit keeps the previously confirmed value.
      }
      if (signal.aborted) return;
      pending = undefined;
      sync();
      if (focused && document.activeElement === document.body) button.focus({ preventScroll: true });
      if (!saved) onError();
      if (settings.suiteId !== getPreferences().suiteLibrary.activeSuiteId) void refresh();
    }, { signal });
  }
  window.addEventListener("focus", refresh, { signal });
  void refresh();
}
