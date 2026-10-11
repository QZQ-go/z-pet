import { getCurrentWindow } from '@tauri-apps/api/window';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import { resolveDiagnosticSurfaceFromView } from '../diagnostics/local-diagnostics';
import { isTauriRuntime } from '../pet-app/runtime-environment';
import { resolveWindowChromeOs, type WindowChromeOs } from './window-chrome-policy';

type Unlisten = () => void;
type WindowCommand = 'minimize' | 'maximize' | 'close';

export interface WindowsWindowChromePort {
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
  isMaximized(): Promise<boolean>;
  isFocused(): Promise<boolean>;
  onResized(handler: () => void): Promise<Unlisten>;
  onFocusChanged(handler: (focused: boolean) => void): Promise<Unlisten>;
}

export interface MountWindowsWindowChromeOptions {
  root: HTMLElement;
  view: string | null;
  os?: WindowChromeOs;
  /** Explicit null renders a preview with unavailable native commands disabled. */
  port?: WindowsWindowChromePort | null;
  title?: string;
}

const WINDOW_TITLES: Readonly<Record<string, string>> = {
  chat: '聊天',
  console: '控制台',
  story: '异闻簿',
  'assistant-space': '空间',
  'gallery-preview': '图库预览',
  lab: '素材实验室',
  playground: '预览',
};

const GLYPHS = {
  minimize: '<path d="M1 6h10"/>',
  maximize: '<rect x="1.5" y="1.5" width="9" height="9"/>',
  restore: '<path d="M4 3.5v-2h6.5V8h-2M1.5 4h6.5v6.5H1.5z"/>',
  close: '<path d="m1.5 1.5 9 9m0-9-9 9"/>',
} as const;

const mountedChrome = new WeakMap<HTMLElement, Unlisten>();

function createTauriWindowPort(): WindowsWindowChromePort | null {
  if (!isTauriRuntime()) return null;
  const currentWindow = getCurrentWindow();
  return {
    minimize: () => currentWindow.minimize(),
    toggleMaximize: () => currentWindow.toggleMaximize(),
    // close preserves native close-request handlers, including unsaved work.
    close: () => currentWindow.close(),
    isMaximized: () => currentWindow.isMaximized(),
    isFocused: () => currentWindow.isFocused(),
    onResized: (handler) => currentWindow.onResized(() => handler()),
    onFocusChanged: (handler) => currentWindow.onFocusChanged(({ payload }) => handler(payload)),
  };
}

function glyph(name: keyof typeof GLYPHS): string {
  return `<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true" focusable="false">${GLYPHS[name]}</svg>`;
}

/**
 * Mount outside the page root so chat and console rerenders cannot replace
 * native window controls or detach the page's delegated event listeners.
 */
export function mountWindowsWindowChrome(options: MountWindowsWindowChromeOptions): Unlisten {
  const { root, view } = options;
  mountedChrome.get(root)?.();
  if ((options.os ?? resolveWindowChromeOs()) !== 'windows'
    || !view || !Object.prototype.hasOwnProperty.call(WINDOW_TITLES, view)) return () => {};

  const doc = root.ownerDocument;
  const html = doc.documentElement;
  let disposed = false;
  let maximizeRevision = 0;
  let focusRevision = 0;
  const unlisteners: Unlisten[] = [];
  const previousChrome = root.dataset.windowChrome;
  const previousMaximized = html.dataset.windowMaximized;
  const previousInactive = html.dataset.windowInactive;
  const titlebar = doc.createElement('header');
  titlebar.className = 'pet-window-titlebar';
  titlebar.dataset.windowView = view;
  titlebar.dataset.tauriDragRegion = '';
  titlebar.setAttribute('aria-label', '窗口标题栏');

  const title = doc.createElement('span');
  title.className = 'pet-window-titlebar__title';
  title.dataset.tauriDragRegion = '';
  title.textContent = options.title ?? WINDOW_TITLES[view];
  titlebar.append(title);

  const captions = doc.createElement('div');
  captions.className = 'pet-window-titlebar__captions';
  captions.dataset.tauriDragRegion = 'false';
  const buttons = {} as Record<WindowCommand, HTMLButtonElement>;
  const labels: Record<WindowCommand, string> = { minimize: '最小化', maximize: '最大化', close: '关闭' };
  for (const command of ['minimize', 'maximize', 'close'] as const) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = `pet-window-caption pet-window-caption--${command}`;
    button.dataset.windowCommand = command;
    button.dataset.tauriDragRegion = 'false';
    button.setAttribute('aria-label', labels[command]);
    button.title = labels[command];
    button.innerHTML = glyph(command);
    captions.append(button);
    buttons[command] = button;
  }
  titlebar.append(captions);
  if (root.parentElement) root.before(titlebar);
  else doc.body.append(titlebar);
  root.dataset.windowChrome = 'custom';
  html.dataset.windowMaximized = 'false';
  html.dataset.windowInactive = 'false';

  function reportFailure(operation: string, error: unknown): void {
    if (!disposed) titlebar.dataset.windowError = operation;
    recordRendererDiagnostic({
      surface: resolveDiagnosticSurfaceFromView(view),
      category: 'window-chrome-error',
      message: 'window chrome operation failed',
      error,
      payload: { view, operation },
    });
  }

  let port: WindowsWindowChromePort | null = null;
  try {
    port = options.port === undefined ? createTauriWindowPort() : options.port;
  } catch (error) {
    reportFailure('initialize', error);
  }
  titlebar.dataset.windowRuntime = port ? 'native' : 'preview';
  for (const button of Object.values(buttons)) button.disabled = port === null;

  async function refreshMaximized(): Promise<void> {
    if (disposed || !port) return;
    const revision = ++maximizeRevision;
    try {
      const maximized = await port.isMaximized();
      if (disposed || revision !== maximizeRevision) return;
      html.dataset.windowMaximized = String(maximized);
      titlebar.dataset.windowMaximized = String(maximized);
      const label = maximized ? '还原' : '最大化';
      buttons.maximize.setAttribute('aria-label', label);
      buttons.maximize.title = label;
      buttons.maximize.innerHTML = glyph(maximized ? 'restore' : 'maximize');
    } catch (error) {
      reportFailure('read-maximized', error);
    }
  }

  function updateFocused(focused: boolean): void {
    if (disposed) return;
    ++focusRevision;
    html.dataset.windowInactive = String(!focused);
    titlebar.dataset.windowInactive = String(!focused);
  }

  async function refreshFocused(): Promise<void> {
    if (!port) return;
    const revision = focusRevision;
    try {
      const focused = await port.isFocused();
      if (!disposed && revision === focusRevision) updateFocused(focused);
    } catch (error) {
      reportFailure('read-focused', error);
    }
  }

  function release(unlisten: Unlisten): void {
    try {
      void Promise.resolve(unlisten()).catch((error) => reportFailure('unlisten', error));
    } catch (error) {
      reportFailure('unlisten', error);
    }
  }

  async function listen(operation: string, register: () => Promise<Unlisten>): Promise<void> {
    try {
      const unlisten = await register();
      if (disposed) release(unlisten);
      else unlisteners.push(unlisten);
    } catch (error) {
      reportFailure(operation, error);
    }
  }

  async function runCommand(command: WindowCommand): Promise<void> {
    if (disposed || !port || buttons[command].disabled) return;
    const button = buttons[command];
    button.disabled = true;
    try {
      if (command === 'minimize') await port.minimize();
      else if (command === 'maximize') {
        await port.toggleMaximize();
        await refreshMaximized();
      } else await port.close();
    } catch (error) {
      reportFailure(command, error);
    } finally {
      if (!disposed) button.disabled = false;
    }
  }

  function handleClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    const button = target?.closest<HTMLButtonElement>('button[data-window-command]');
    if (!button || !captions.contains(button)) return;
    const command = button.dataset.windowCommand as WindowCommand;
    if (Object.prototype.hasOwnProperty.call(buttons, command)) void runCommand(command);
  }
  captions.addEventListener('click', handleClick);

  if (port) {
    void refreshMaximized();
    void refreshFocused();
    void listen('listen-resized', () => port!.onResized(() => { void refreshMaximized(); }));
    void listen('listen-focused', () => port!.onFocusChanged(updateFocused));
  }

  function cleanup(): void {
    if (disposed) return;
    disposed = true;
    captions.removeEventListener('click', handleClick);
    doc.defaultView?.removeEventListener('pagehide', cleanup);
    for (const unlisten of unlisteners.splice(0)) release(unlisten);
    titlebar.remove();
    if (previousChrome === undefined) delete root.dataset.windowChrome;
    else root.dataset.windowChrome = previousChrome;
    if (previousMaximized === undefined) delete html.dataset.windowMaximized;
    else html.dataset.windowMaximized = previousMaximized;
    if (previousInactive === undefined) delete html.dataset.windowInactive;
    else html.dataset.windowInactive = previousInactive;
    mountedChrome.delete(root);
  }
  mountedChrome.set(root, cleanup);
  doc.defaultView?.addEventListener('pagehide', cleanup);
  return cleanup;
}
