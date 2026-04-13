import { describe, expect, it } from 'vitest';
import tauriConfig from '../src-tauri/tauri.conf.json';

interface TauriWindowConfig {
  decorations: boolean;
  transparent: boolean;
  alwaysOnTop: boolean;
  resizable: boolean;
  shadow: boolean;
}

describe('tauri window config', () => {
  it('uses a frameless transparent always-on-top shell for the desktop pet', () => {
    const config = tauriConfig as {
      app: { windows: TauriWindowConfig[] };
    };

    expect(config.app.windows).toHaveLength(1);
    expect(config.app.windows[0]).toMatchObject({
      decorations: false,
      transparent: true,
      alwaysOnTop: true,
      resizable: false,
      shadow: false,
    });
  });
});
