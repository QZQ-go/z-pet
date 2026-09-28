import { LogicalPosition } from '@tauri-apps/api/dpi';

export type WindowChromeOs = 'mac' | 'windows' | 'other';

/**
 * Tool windows keep the native decorated frame on Windows and Linux. Only
 * macOS opts into the overlay titlebar because that is where the traffic-light
 * controls are part of the product layout.
 */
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

export function resolveNativeToolWindowChrome(): {
  titleBarStyle?: 'overlay';
  hiddenTitle?: boolean;
  trafficLightPosition?: LogicalPosition;
} {
  if (resolveWindowChromeOs() !== 'mac') return {};

  return {
    titleBarStyle: 'overlay',
    hiddenTitle: true,
    trafficLightPosition: new LogicalPosition(16, 18),
  };
}
