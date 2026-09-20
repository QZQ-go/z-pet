import type { PetStageVisualSnapshot, PetVisualSlot } from '../asset-store/pet-appearance';
import type { PetPerformancePowerMode } from './pet-performance-profile';
import { getPetModeClass, type PetMode } from './pet-state';

export interface PetStageContextMenuAction {
  id: string;
  label: string;
  destructive?: boolean;
  checked?: boolean;
}

export interface PetStageContextMenuGroup {
  label: string;
  kind?: 'danger';
  actions: readonly PetStageContextMenuAction[];
}

export interface RenderPetStageOptions {
  visualSnapshot: PetStageVisualSnapshot;
  petScale?: number;
  contextMenuGroups?: readonly PetStageContextMenuGroup[];
  resizeUi?: {
    isMenuOpen: boolean;
    menuX: number;
    menuY: number;
    isEditing: boolean;
    scaleLabel: string;
  };
  settingsUi?: {
    isOpen: boolean;
    idleRestDelayMs: number;
    restDurationMs: number;
    performancePowerMode: PetPerformancePowerMode;
    appearancePreviewSources: Record<PetVisualSlot, string>;
    customizedSlots: Partial<Record<PetVisualSlot, boolean>>;
  };
}

export interface RenderPetSubjectStageOptions {
  visualSnapshot: PetStageVisualSnapshot;
  petScale?: number;
  label?: string;
}

const resizeCorners = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
const petVisualSlots: Array<{ slot: PetVisualSlot; label: string }> = [
  { slot: 'idle', label: '待机' },
  { slot: 'working', label: '工作' },
  { slot: 'rest-phone', label: '摸鱼玩手机' },
  { slot: 'rest-tiptoe', label: '摸鱼踮脚' },
  { slot: 'rest-popsicle', label: '摸鱼吃冰棍' },
  { slot: 'rest-looking', label: '摸鱼张望' },
  { slot: 'feedback-head-pat', label: '触发摸头' },
  { slot: 'feedback-shy', label: '触发害羞' },
  { slot: 'feedback-phone-call', label: '触发打电话' },
  { slot: 'feedback-thinking', label: '聊天思考' },
  { slot: 'expression', label: '表情星星眼' },
  { slot: 'expression-singing', label: '表情唱歌' },
  { slot: 'expression-crying', label: '表情大哭' },
  { slot: 'expression-angry', label: '表情生气' },
  { slot: 'expression-happy', label: '表情开心' },
  { slot: 'expression-sleepy', label: '表情困倦' },
  { slot: 'expression-smug', label: '表情得意' },
  { slot: 'expression-confused', label: '表情疑惑' },
];
const PET_STAGE_BASE_WIDTH_PX = 320;
const PET_STAGE_BASE_HEIGHT_PX = 440;

function getPetCardClass(mode: PetMode): string {
  return mode === 'working'
    ? 'pet-card pet-card--working pet-card--front-visible'
    : 'pet-card pet-card--idle pet-card--front-visible';
}

function formatDurationLabel(durationMs: number): string {
  const seconds = durationMs / 1000;
  return Number.isInteger(seconds) ? `${seconds} 秒` : `${seconds.toFixed(1)} 秒`;
}

function renderSettingsAssetPreview({
  slot,
  label,
  source,
}: {
  slot: PetVisualSlot;
  label: string;
  source: string;
}): string {
  const hasSource = source.trim().length > 0;
  const sourceAttribute = hasSource ? ` src="${source}"` : '';

  return `
    <span class="pet-settings-asset-card__preview-frame">
      <img class="pet-settings-asset-card__preview" data-settings-preview="${slot}"${sourceAttribute} alt="${label}" loading="lazy"${hasSource ? '' : ' hidden'} />
      <span class="pet-settings-asset-card__empty-preview" data-settings-empty-preview="${slot}"${hasSource ? ' hidden' : ''}>未配置素材</span>
    </span>
  `.trim();
}

export function renderPetMotionLayerStack(imageMarkup: string): string {
	return `
    <div class="pet-motion-frame" data-pet-motion-layer="frame">
      <div class="pet-motion-frame-bob" data-pet-motion-sublayer="translate-y-bob">
        <div class="pet-motion-frame-overshoot" data-pet-motion-sublayer="overshoot-bounce">
          <div class="pet-motion-frame-freeze" data-pet-motion-sublayer="freeze-then-release">
            <div class="pet-motion-frame-alert" data-pet-motion-sublayer="alert-pop">
              <div class="pet-motion-tilt" data-pet-motion-layer="tilt">
                <div class="pet-motion-scale" data-pet-motion-layer="scale">
                  <div class="pet-motion-mask" data-pet-motion-layer="mask">
                    ${imageMarkup}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
	`.trim();
}

function renderPetContextMenuGroups(groups: readonly PetStageContextMenuGroup[] = []): string {
  return groups.map((group, index) => `
        ${index > 0 ? '<div class="pet-context-menu__separator" role="separator" aria-hidden="true"></div>' : ''}
        <div class="pet-context-menu__group${group.kind === 'danger' ? ' pet-context-menu__group--danger' : ''}" role="group" aria-label="${group.label}">
          ${group.actions.map((action) => {
            const role = typeof action.checked === 'boolean' ? 'menuitemcheckbox' : 'menuitem';
            const checkedAttribute = typeof action.checked === 'boolean'
              ? ` aria-checked="${action.checked ? 'true' : 'false'}" data-checked="${action.checked ? 'true' : 'false'}"`
              : '';
            return `<button class="pet-context-menu__action" role="${role}" type="button" data-action="${action.id}"${checkedAttribute}${action.destructive ? ' data-destructive="true"' : ''}>${action.label}</button>`;
          }).join('')}
        </div>
      `.trim()).join('');
}

export function renderPetSubjectStage({
  visualSnapshot,
  petScale = 1,
  label = "Desktop pet",
}: RenderPetSubjectStageOptions): string {
  const petCardClass = getPetCardClass(visualSnapshot.mode);
  const subjectFrameWidth = Math.round(PET_STAGE_BASE_WIDTH_PX * petScale);
  const subjectFrameHeight = Math.round(PET_STAGE_BASE_HEIGHT_PX * petScale);
  const stageStyle = `--pet-scale: ${petScale}; --pet-subject-frame-width: ${subjectFrameWidth}px; --pet-subject-frame-height: ${subjectFrameHeight}px;`;

  return `
    <div class="pet-stage ${getPetModeClass(visualSnapshot)} pet-stage--embedded" data-embedded-pet-stage style="${stageStyle}">
      <div class="pet-central-stage">
        <div class="pet-subject-frame" data-pet-subject-frame>
          <div class="${petCardClass}" role="img" aria-label="${label}">
            <div class="pet-card__flip-layer">
              <div class="pet-card__face pet-card__face--front pet-card__face--idle">
                ${renderPetMotionLayerStack(`<img class="pet-image pet-card__image pet-card__image--front" src="${visualSnapshot.frontAssetSrc}" alt="${label}" draggable="false" />`)}
              </div>
              <div class="pet-card__face pet-card__face--back pet-card__face--working">
                ${renderPetMotionLayerStack(`<img class="pet-image pet-card__image pet-card__image--back" src="${visualSnapshot.backAssetSrc}" alt="${label}" draggable="false" />`)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `.trim();
}

export function renderPetStage({
  visualSnapshot,
  petScale = 1,
  contextMenuGroups,
  resizeUi,
  settingsUi,
}: RenderPetStageOptions): string {
  const isEditing = resizeUi?.isEditing ?? false;
  const isMenuOpen = (resizeUi?.isMenuOpen ?? false) && !isEditing;
  const menuX = resizeUi?.menuX ?? 0;
  const menuY = resizeUi?.menuY ?? 0;
  const scaleLabel = resizeUi?.scaleLabel ?? '';
  const isSettingsOpen = settingsUi?.isOpen ?? false;
  const petCardClass = getPetCardClass(visualSnapshot.mode);
  const subjectFrameWidth = Math.round(PET_STAGE_BASE_WIDTH_PX * petScale);
  const subjectFrameHeight = Math.round(PET_STAGE_BASE_HEIGHT_PX * petScale);
  const stageStyle = `--pet-scale: ${petScale}; --pet-subject-frame-width: ${subjectFrameWidth}px; --pet-subject-frame-height: ${subjectFrameHeight}px;`;

  return `
    <div class="pet-shell">
      <div class="pet-context-menu" role="menu" aria-label="Pet options" aria-orientation="vertical"${isMenuOpen ? '' : ' hidden'} style="left: ${menuX}px; top: ${menuY}px;">
        ${renderPetContextMenuGroups(contextMenuGroups)}
      </div>
      <div class="pet-stage ${getPetModeClass(visualSnapshot)}" data-tauri-drag-region style="${stageStyle}">
        <section class="pet-settings-panel"${isSettingsOpen ? '' : ' hidden'}>
          <div class="pet-settings-panel__header">
            <div>
              <p class="pet-settings-panel__eyebrow">PET STUDIO</p>
              <h2 class="pet-settings-panel__title">桌宠设置</h2>
            </div>
            <button class="pet-settings-panel__done" type="button" data-action="close-settings">完成</button>
          </div>
          <section class="pet-settings-panel__section">
            <div class="pet-settings-panel__section-copy">
              <h3>摸鱼节奏</h3>
              <p>调整桌宠多久进入休息，以及每次休息停留多久。</p>
            </div>
            <label class="pet-settings-field">
              <span>空闲切换频率</span>
              <span class="pet-settings-field__control">
                <input data-setting="idle-rest-delay" type="range" min="5000" max="60000" step="1000" value="${settingsUi?.idleRestDelayMs ?? 20000}" />
                <output data-setting-output="idle-rest-delay">${formatDurationLabel(settingsUi?.idleRestDelayMs ?? 20000)}</output>
              </span>
            </label>
            <label class="pet-settings-field">
              <span>摸鱼停留时长</span>
              <span class="pet-settings-field__control">
                <input data-setting="rest-duration" type="range" min="2000" max="20000" step="500" value="${settingsUi?.restDurationMs ?? 5000}" />
                <output data-setting-output="rest-duration">${formatDurationLabel(settingsUi?.restDurationMs ?? 5000)}</output>
              </span>
            </label>
            <fieldset class="pet-settings-field pet-settings-field--segmented">
              <legend>性能模式</legend>
              <span class="pet-settings-segmented-control" role="radiogroup" aria-label="性能模式">
                <label>
                  <input data-setting="performance-power-mode" type="radio" name="performance-power-mode" value="default"${(settingsUi?.performancePowerMode ?? 'default') === 'default' ? ' checked' : ''} />
                  <span>默认</span>
                </label>
                <label>
                  <input data-setting="performance-power-mode" type="radio" name="performance-power-mode" value="low-power"${settingsUi?.performancePowerMode === 'low-power' ? ' checked' : ''} />
                  <span>省电</span>
                </label>
              </span>
            </fieldset>
          </section>
          <section class="pet-settings-panel__section">
            <div class="pet-settings-panel__section-copy">
              <h3>角色素材</h3>
              <p>支持按姿态替换桌宠图片，默认素材随时可以恢复。</p>
            </div>
            <div class="pet-settings-assets">
              ${petVisualSlots.map(({ slot, label }) => `
                <article class="pet-settings-asset-card">
                  ${renderSettingsAssetPreview({
                    slot,
                    label,
                    source: settingsUi?.appearancePreviewSources[slot] ?? '',
                  })}
                  <div class="pet-settings-asset-card__copy">
                    <h4>${label}</h4>
                    <p data-settings-status="${slot}">${settingsUi?.customizedSlots[slot] ? '已自定义素材' : '当前使用默认素材'}</p>
                  </div>
                  <label class="pet-settings-asset-card__upload">
                    上传图片
                    <input data-settings-input="${slot}" type="file" accept="image/*" />
                  </label>
                  <button
                    class="pet-settings-asset-card__reset"
                    type="button"
                    data-action="reset-asset"
                    data-slot="${slot}"${settingsUi?.customizedSlots[slot] ? '' : ' disabled'}
                  >恢复默认</button>
                </article>
              `).join('')}
            </div>
          </section>
          <div class="pet-settings-panel__footer">
            <p>修改会立即生效，桌宠缩放和素材偏好都会在下次启动时保留。</p>
            <button class="pet-settings-panel__ghost" type="button" data-action="reset-settings">恢复全部默认</button>
          </div>
        </section>
        <div class="pet-central-stage">
          <div class="pet-subject-frame" data-pet-subject-frame>
            <button class="${petCardClass}" type="button" aria-label="Toggle pet mode" data-tauri-drag-region="false">
              <div class="pet-card__flip-layer">
                <div class="pet-card__face pet-card__face--front pet-card__face--idle">
                  ${renderPetMotionLayerStack(`<img class="pet-image pet-card__image pet-card__image--front" src="${visualSnapshot.frontAssetSrc}" alt="Desktop pet" draggable="false" />`)}
                </div>
                <div class="pet-card__face pet-card__face--back pet-card__face--working">
                  ${renderPetMotionLayerStack(`<img class="pet-image pet-card__image pet-card__image--back" src="${visualSnapshot.backAssetSrc}" alt="Desktop pet" draggable="false" />`)}
                </div>
              </div>
            </button>
          </div>
        </div>
        <div class="pet-resize-overlay" data-tauri-drag-region="false"${isEditing ? '' : ' hidden'}>
          <div class="pet-visual-frame" data-tauri-drag-region="false">
            ${resizeCorners.map((corner) => `<button class="pet-resize-handle" type="button" aria-label="调整桌宠大小" data-resize-corner="${corner}" data-tauri-drag-region="false"${isEditing ? '' : ' hidden'}></button>`).join('')}
          </div>
          <div class="pet-resize-actions">
            <div class="pet-resize-scale-label" data-resize-scale-label title="双击输入目标大小"${isEditing ? '' : ' hidden'}><span class="pet-resize-scale-label__value" data-resize-scale-label-value role="textbox" aria-label="目标大小百分比" contenteditable="false">${scaleLabel}</span></div>
            <button class="pet-resize-action" type="button" data-action="save-resize" data-tauri-drag-region="false"${isEditing ? '' : ' hidden'}>保存</button>
            <button class="pet-resize-action" type="button" data-action="cancel-resize" data-tauri-drag-region="false"${isEditing ? '' : ' hidden'}>取消</button>
          </div>
        </div>
      </div>
    </div>
  `.trim();
}
