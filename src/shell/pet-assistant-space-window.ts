import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { currentMonitor, getCurrentWindow } from '@tauri-apps/api/window';
import type { AssistantSpaceOwnership } from '../assistant/assistant-space-client';
import type { AssistantWorkspaceBinding } from '../assistant/assistant-client';
import { HTML5_DRAG_DROP_WEBVIEW_OPTIONS, resolveNativeToolWindowChrome } from './window-chrome-policy';

export const PET_ASSISTANT_SPACE_WINDOW_LABEL = 'pet-assistant-space';
export const PET_ASSISTANT_SPACE_IDENTITY_STORAGE_KEY = 'z-pet.assistant-space.identity';

/**
 * 聊天入口以 suite 为身份；空间管理入口改用原生验证过的空间标识，
 * 因此已删除套组也能打开只读文件视图。
 */
export interface PetAssistantSpaceIdentity {
  suiteId?: string;
  spaceId?: string;
  companionName: string;
  ownership?: AssistantSpaceOwnership;
  /** 聊天入口已知的当前绑定（ZP-2026-0181）；空间窗读到快照后以快照为准。 */
  binding?: AssistantWorkspaceBinding;
}

export type OpenPetAssistantSpaceWindowOptions = PetAssistantSpaceIdentity;

/**
 * 保留 / 待确认空间使用中性标题，不把展示名伪装成仍存在的桌宠名称。
 * 共享工作区对所有桌宠相同，标题不带桌宠名；专属工作区标明归属。
 */
export function assistantSpaceWindowTitle(identity: PetAssistantSpaceIdentity): string {
  if (identity.ownership && identity.ownership !== 'attached') return identity.companionName;
  if (identity.binding === 'shared') return '共享工作区';
  if (identity.binding === 'dedicated') return `${identity.companionName}的专属工作区`;
  return `${identity.companionName}的空间`;
}

const DEFAULT_WIDTH = 560;
const DEFAULT_HEIGHT = 640;
const MIN_WIDTH = 400;
const MIN_HEIGHT = 360;
const WINDOW_GAP = 12;

let opening: Promise<void> | undefined;
let browserWindow: Window | null = null;

export function buildPetAssistantSpaceUrl(options: OpenPetAssistantSpaceWindowOptions): string {
  const url = new URL(window.location.href);
  const fixture = import.meta.env.DEV ? url.searchParams.get('assistantFixture') : null;
  url.search = '';
  if (fixture && ['space', 'empty', 'long', 'error'].includes(fixture)) url.searchParams.set('assistantFixture', fixture);
  url.hash = '';
  url.searchParams.set('view', 'assistant-space');
  if (options.suiteId) url.searchParams.set('suiteId', options.suiteId);
  if (options.spaceId) url.searchParams.set('spaceId', options.spaceId);
  if (options.ownership) url.searchParams.set('ownership', options.ownership);
  if (options.binding) url.searchParams.set('binding', options.binding);
  url.searchParams.set('companionName', options.companionName);
  return url.toString();
}

/** Only the explicitly opened companion identity crosses this window boundary. */
function publishIdentity(options: OpenPetAssistantSpaceWindowOptions): void {
  const identity: PetAssistantSpaceIdentity = {
    companionName: options.companionName,
    ...(options.suiteId ? { suiteId: options.suiteId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {}),
    ...(options.ownership ? { ownership: options.ownership } : {}),
    ...(options.binding ? { binding: options.binding } : {}),
  };
  localStorage.setItem(PET_ASSISTANT_SPACE_IDENTITY_STORAGE_KEY, JSON.stringify(identity));
}

function openBrowserWindow(options: OpenPetAssistantSpaceWindowOptions): void {
  if (browserWindow && !browserWindow.closed) {
    browserWindow.focus();
    return;
  }
  const popup = window.open(
    buildPetAssistantSpaceUrl(options),
    PET_ASSISTANT_SPACE_WINDOW_LABEL,
    `popup,width=${DEFAULT_WIDTH},height=${DEFAULT_HEIGHT},resizable=yes`,
  );
  if (!popup) throw new Error('无法打开空间窗口，请允许此页面打开弹出窗口。');
  browserWindow = popup;
  popup.focus();
}

/** Keep the new window in the current monitor's work area without moving chat. */
async function resolveInitialBounds(): Promise<{
  width: number;
  height: number;
  x?: number;
  y?: number;
  center?: boolean;
}> {
  const fallback = { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT, center: true };
  try {
    const parent = getCurrentWindow();
    const [monitor, position, size] = await Promise.all([
      currentMonitor(), parent.outerPosition(), parent.outerSize(),
    ]);
    if (!monitor || !(monitor.scaleFactor > 0)) return fallback;
    const scale = monitor.scaleFactor;
    const area = monitor.workArea;
    const left = area.position.x / scale + WINDOW_GAP;
    const top = area.position.y / scale + WINDOW_GAP;
    const right = (area.position.x + area.size.width) / scale - WINDOW_GAP;
    const bottom = (area.position.y + area.size.height) / scale - WINDOW_GAP;
    const width = Math.min(DEFAULT_WIDTH, Math.max(MIN_WIDTH, right - left));
    const height = Math.min(DEFAULT_HEIGHT, Math.max(MIN_HEIGHT, bottom - top));
    const parentLeft = position.x / scale;
    const besideRight = (position.x + size.width) / scale + WINDOW_GAP;
    const besideLeft = parentLeft - WINDOW_GAP - width;
    const x = besideRight + width <= right
      ? Math.max(left, besideRight)
      : besideLeft >= left ? besideLeft : Math.max(left, right - width);
    const y = Math.max(top, Math.min(position.y / scale, bottom - height));
    return { width, height, x: Math.round(x), y: Math.round(y) };
  } catch {
    // Position lookup is optional; native creation failures still reach the caller.
    return fallback;
  }
}

async function openNativeWindow(options: OpenPetAssistantSpaceWindowOptions): Promise<void> {
  const existing = await WebviewWindow.getByLabel(PET_ASSISTANT_SPACE_WINDOW_LABEL);
  if (existing) {
    await existing.unminimize();
    await existing.show();
    await existing.setFocus();
    return;
  }
  const bounds = await resolveInitialBounds();
  const spaceWindow = new WebviewWindow(PET_ASSISTANT_SPACE_WINDOW_LABEL, {
    url: buildPetAssistantSpaceUrl(options),
    title: assistantSpaceWindowTitle(options),
    ...bounds,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    resizable: true,
    ...resolveNativeToolWindowChrome(),
    ...HTML5_DRAG_DROP_WEBVIEW_OPTIONS,
    transparent: false,
    focus: true,
  });
  await new Promise<void>((resolve, reject) => {
    void spaceWindow.once('tauri://created', () => resolve()).catch(reject);
    void spaceWindow.once('tauri://error', () => {
      reject(new Error('空间窗口未能打开，请重试。'));
    }).catch(reject);
  });
}

/** Reuse one non-modal window; opening space never remounts or resizes chat. */
export function openPetAssistantSpaceWindow(options: OpenPetAssistantSpaceWindowOptions): Promise<void> {
  try {
    publishIdentity(options);
    if (!('__TAURI_INTERNALS__' in window)) {
      // Keep this synchronous with the click so browser popup policies allow it.
      openBrowserWindow(options);
      return Promise.resolve();
    }
    if (opening) return opening;
    opening = openNativeWindow(options).finally(() => { opening = undefined; });
    return opening;
  } catch (error) {
    return Promise.reject(error);
  }
}
