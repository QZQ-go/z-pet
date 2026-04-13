import type { PetAppearanceConfig, PetVisualSlot } from './pet-appearance';
import { getPetSlotBindings, replacePetAssetSource, resolveAssetForSlot } from './pet-appearance';
import { DEFAULT_PET_REST_CONFIG } from './pet-runtime-contract';
import {
  clampIdleRestDelayMs,
  clampRestDurationMs,
  loadPetPreferences,
  PREFERENCES_KEY,
  savePetPreferences,
} from './pet-preferences';

const PET_VISUAL_SLOTS: Array<{ slot: PetVisualSlot; title: string; description: string }> = [
  { slot: 'idle', title: 'Idle', description: '待机基准姿态' },
  { slot: 'working', title: 'Work', description: '被点击后的工作状态' },
  { slot: 'rest-phone', title: 'Break / Phone', description: '空闲后摸鱼刷手机' },
  { slot: 'rest-tiptoe', title: 'Break / Tiptoe', description: '空闲后踮脚张望' },
];

interface MountPetConsoleAppOptions {
  appearance: PetAppearanceConfig;
  storage?: Storage;
}

function createFallbackStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();

  return {
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
  };
}

function resolveStorage(candidate: Storage | undefined): Pick<Storage, 'getItem' | 'setItem'> {
  if (candidate && typeof candidate.getItem === 'function' && typeof candidate.setItem === 'function') {
    return candidate;
  }

  if (window.localStorage && typeof window.localStorage.getItem === 'function') {
    return window.localStorage;
  }

  return createFallbackStorage();
}

function applySavedAppearanceSources(
  baseAppearance: PetAppearanceConfig,
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
): PetAppearanceConfig {
  const slotBindings = getPetSlotBindings(baseAppearance);

  return Object.entries(appearanceSources).reduce((appearanceConfig, [slot, source]) => {
    if (!source) {
      return appearanceConfig;
    }

    return replacePetAssetSource(appearanceConfig, slotBindings[slot as PetVisualSlot], {
      src: source,
      hitTestSrc: source,
    });
  }, baseAppearance);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.addEventListener('load', () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
        return;
      }

      reject(new Error('Unsupported file reader result'));
    }, { once: true });
    reader.addEventListener('error', () => reject(reader.error ?? new Error('Failed to read image file')), { once: true });
    reader.readAsDataURL(file);
  });
}

function formatDuration(milliseconds: number): string {
  const seconds = milliseconds / 1000;
  return Number.isInteger(seconds) ? `${seconds.toFixed(0)}s` : `${seconds.toFixed(1)}s`;
}

function renderConsoleMarkup({
  petScale,
  idleRestDelayMs,
  restDurationMs,
  appearance,
  appearanceSources,
}: {
  petScale: number;
  idleRestDelayMs: number;
  restDurationMs: number;
  appearance: PetAppearanceConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
}): string {
  const customizedCount = Object.keys(appearanceSources).length;

  return `
    <div class="pet-console-shell">
      <aside class="pet-console-sidebar">
        <p class="pet-console-sidebar__eyebrow">z-pet</p>
        <h1 class="pet-console-sidebar__title">Control Console</h1>
        <p class="pet-console-sidebar__lead">独立管理窗口，统一控制桌宠节奏、素材和当前配置状态。</p>
        <dl class="pet-console-metrics">
          <div class="pet-console-metric">
            <dt>Scale</dt>
            <dd data-console-metric="scale">${petScale.toFixed(2)}x</dd>
          </div>
          <div class="pet-console-metric">
            <dt>Idle Loop</dt>
            <dd data-console-metric="idle-rest-delay">${formatDuration(idleRestDelayMs)}</dd>
          </div>
          <div class="pet-console-metric">
            <dt>Break Stay</dt>
            <dd data-console-metric="rest-duration">${formatDuration(restDurationMs)}</dd>
          </div>
          <div class="pet-console-metric">
            <dt>Overrides</dt>
            <dd data-console-metric="override-count">${customizedCount}</dd>
          </div>
        </dl>
      </aside>
      <main class="pet-console-main">
        <section class="pet-console-section">
          <div class="pet-console-section__header">
            <div>
              <p class="pet-console-section__eyebrow">Runtime</p>
              <h2>行为节奏</h2>
            </div>
            <button class="pet-console-button pet-console-button--ghost" type="button" data-action="reset-all">恢复默认</button>
          </div>
          <div class="pet-console-slider-grid">
            <label class="pet-console-field" for="console-idle-rest-delay">
              <span>空闲切换频率</span>
              <input id="console-idle-rest-delay" data-setting="idle-rest-delay" type="range" min="5000" max="60000" step="1000" value="${idleRestDelayMs}" />
              <output data-setting-output="idle-rest-delay">${formatDuration(idleRestDelayMs)}</output>
            </label>
            <label class="pet-console-field" for="console-rest-duration">
              <span>摸鱼停留时长</span>
              <input id="console-rest-duration" data-setting="rest-duration" type="range" min="2000" max="20000" step="500" value="${restDurationMs}" />
              <output data-setting-output="rest-duration">${formatDuration(restDurationMs)}</output>
            </label>
          </div>
        </section>
        <section class="pet-console-section">
          <div class="pet-console-section__header">
            <div>
              <p class="pet-console-section__eyebrow">Assets</p>
              <h2>形象资源管理</h2>
            </div>
            <p class="pet-console-section__caption">选择图片后会立即写入配置，主桌宠窗口会自动刷新。</p>
          </div>
          <div class="pet-console-asset-grid">
            ${PET_VISUAL_SLOTS.map(({ slot, title, description }) => `
              <article class="pet-console-asset-card">
                <div class="pet-console-asset-card__preview-wrap">
                  <img class="pet-console-asset-card__preview" data-settings-preview="${slot}" src="${resolveAssetForSlot(appearance, slot).src}" alt="${title}" />
                </div>
                <div class="pet-console-asset-card__body">
                  <div class="pet-console-asset-card__copy">
                    <h3>${title}</h3>
                    <p>${description}</p>
                    <strong data-settings-status="${slot}">${appearanceSources[slot] ? 'Custom' : 'Default'}</strong>
                  </div>
                  <div class="pet-console-asset-card__actions">
                    <label class="pet-console-button pet-console-button--primary">
                      <span>导入图片</span>
                      <input data-settings-input="${slot}" type="file" accept="image/*" />
                    </label>
                    <button class="pet-console-button pet-console-button--ghost" type="button" data-action="reset-asset" data-slot="${slot}"${appearanceSources[slot] ? '' : ' disabled'}>恢复默认</button>
                  </div>
                </div>
              </article>
            `).join('')}
          </div>
        </section>
      </main>
    </div>
  `.trim();
}

export function mountPetConsoleApp(
  root: HTMLElement,
  {
    appearance,
    storage,
  }: MountPetConsoleAppOptions,
): void {
  const preferencesStorage = resolveStorage(storage);
  let preferences = loadPetPreferences(preferencesStorage);
  let appearanceConfig = applySavedAppearanceSources(appearance, preferences.appearanceSources);

  function persist(): void {
    savePetPreferences(preferencesStorage, preferences);
  }

  function syncMarkup(): void {
    root.innerHTML = renderConsoleMarkup({
      petScale: preferences.petScale,
      idleRestDelayMs: preferences.restConfig.idleRestDelayMs,
      restDurationMs: preferences.restConfig.restDurationMs,
      appearance: appearanceConfig,
      appearanceSources: preferences.appearanceSources,
    });

    const idleRestDelayInput = root.querySelector<HTMLInputElement>('[data-setting="idle-rest-delay"]');
    const restDurationInput = root.querySelector<HTMLInputElement>('[data-setting="rest-duration"]');
    const resetAllAction = root.querySelector<HTMLElement>('[data-action="reset-all"]');

    if (!idleRestDelayInput || !restDurationInput || !resetAllAction) {
      throw new Error('Console controls failed to mount');
    }

    const handleRestConfigChange = (): void => {
      preferences = {
        ...preferences,
        restConfig: {
          ...preferences.restConfig,
          idleRestDelayMs: clampIdleRestDelayMs(Number(idleRestDelayInput.value)),
          restDurationMs: clampRestDurationMs(Number(restDurationInput.value)),
        },
      };
      persist();
      syncMarkup();
    };

    idleRestDelayInput.addEventListener('input', handleRestConfigChange);
    restDurationInput.addEventListener('input', handleRestConfigChange);

    PET_VISUAL_SLOTS.forEach(({ slot }) => {
      const input = root.querySelector<HTMLInputElement>(`[data-settings-input="${slot}"]`);
      const resetAction = root.querySelector<HTMLButtonElement>(`[data-action="reset-asset"][data-slot="${slot}"]`);

      if (!input || !resetAction) {
        throw new Error(`Console asset controls for ${slot} failed to mount`);
      }

      input.addEventListener('change', async () => {
        const file = input.files?.[0];

        if (!file) {
          return;
        }

        const dataUrl = await readFileAsDataUrl(file);
        preferences = {
          ...preferences,
          appearanceSources: {
            ...preferences.appearanceSources,
            [slot]: dataUrl,
          },
        };
        appearanceConfig = applySavedAppearanceSources(appearance, preferences.appearanceSources);
        persist();
        syncMarkup();
      });

      resetAction.addEventListener('click', () => {
        preferences = {
          ...preferences,
          appearanceSources: Object.fromEntries(
            Object.entries(preferences.appearanceSources).filter(([currentSlot]) => currentSlot !== slot),
          ) as Partial<Record<PetVisualSlot, string>>,
        };
        appearanceConfig = applySavedAppearanceSources(appearance, preferences.appearanceSources);
        persist();
        syncMarkup();
      });
    });

    resetAllAction.addEventListener('click', () => {
      const currentScale = preferences.petScale;
      preferences = {
        petScale: currentScale,
        restConfig: { ...DEFAULT_PET_REST_CONFIG },
        appearanceSources: {},
      };
      appearanceConfig = appearance;
      persist();
      syncMarkup();
    });
  }

  syncMarkup();

  window.addEventListener('storage', (event) => {
    if (event.key && event.key !== PREFERENCES_KEY) {
      return;
    }

    preferences = loadPetPreferences(preferencesStorage);
    appearanceConfig = applySavedAppearanceSources(appearance, preferences.appearanceSources);
    syncMarkup();
  });
}
