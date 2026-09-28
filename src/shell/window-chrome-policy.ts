import { LogicalPosition } from '@tauri-apps/api/dpi';

export type WindowChromeOs = 'mac' | 'windows' | 'other';

/** Platform window chrome stays in the host; product pages share one policy. */
export function resolveWindowChromeOs(): WindowChromeOs {
  const appOs = typeof document !== 'undefined'
    ? document.querySelector<HTMLElement>('#app')?.dataset.os
    : undefined;

  if (appOs) {
    if (appOs === 'mac') return 'mac';
    if (appOs === 'windows') return 'windows';
    return 'other';
  }

  const navigatorRef = typeof navigator !== 'undefined' ? navigator : undefined;
  const platform = `${navigatorRef?.platform ?? ''} ${navigatorRef?.userAgent ?? ''}`;
  if (/mac/i.test(platform)) return 'mac';
  if (/win/i.test(platform)) return 'windows';
  return 'other';
}

export function resolveNativeToolWindowChrome(options: {
  /** Gallery previews retain their existing native macOS titlebar. */
  macTitleBar?: 'overlay' | 'native';
} = {}): {
  decorations: boolean;
  shadow?: boolean;
  titleBarStyle?: 'overlay';
  hiddenTitle?: boolean;
  trafficLightPosition?: LogicalPosition;
} {
  const os = resolveWindowChromeOs();
  if (os === 'windows') return { decorations: false, shadow: true };
  if (os !== 'mac' || options.macTitleBar === 'native') return { decorations: true };

  return {
    decorations: true,
    titleBarStyle: 'overlay',
    hiddenTitle: true,
    trafficLightPosition: new LogicalPosition(16, 18),
  };
}
