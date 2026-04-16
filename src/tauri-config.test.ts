import { describe, expect, it } from 'vitest';
import tauriConfig from '../src-tauri/tauri.conf.json';

interface TauriWindowConfig {
  decorations: boolean;
  transparent: boolean;
  alwaysOnTop: boolean;
  resizable: boolean;
  shadow: boolean;
}

interface TauriBundleConfig {
  active: boolean;
  targets: string[];
}

describe('tauri window config', () => {
  it('uses a frameless transparent always-on-top shell for the desktop pet', () => {
    const config = tauriConfig as {
      app: { windows: TauriWindowConfig[] };
      bundle: TauriBundleConfig;
    };

    expect(config.app.windows).toHaveLength(1);
    expect(config.app.windows[0]).toMatchObject({
      decorations: false,
      transparent: true,
      alwaysOnTop: true,
      resizable: true,
      shadow: false,
    });

    expect(config.bundle.active).toBe(true);
    expect(config.bundle.targets).toEqual(['app', 'dmg', 'nsis']);
  });
});
