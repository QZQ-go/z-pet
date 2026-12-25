import { LogicalPosition } from '@tauri-apps/api/dpi';

export type WindowChromeOs = 'mac' | 'windows' | 'other';

/**
 * 页内 HTML5 拖放（模型池排序等）要求 WebView 不带 Tauri 的原生 drag-drop handler：该 handler
 * 默认启用并接管整段拖放会话（回调无条件返回 true，wry 不再回退到 WKWebView / WebView2 的原生
 * 处理），页面只剩 dragstart 而收不到 dragover / drop。前端不消费 `tauri://drag-*` 事件，外部
 * 文件拖入由 `external-file-drop-guard.ts` 兜底。宿主侧的同一事实是 `tauri.conf.json` 主窗口的
 * `dragDropEnabled: false` 与 `windowing.rs` `build_tool_window` 的 `disable_drag_drop_handler()`：
 * 同一个控制台 / 聊天窗口可能由托盘菜单（Rust）或页面（这里）创建，几处必须同时保持。
 */
export const HTML5_DRAG_DROP_WEBVIEW_OPTIONS = { dragDropEnabled: false } as const;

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
