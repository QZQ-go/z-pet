import { describe, expect, it } from 'vitest';
import tauriConfig from '../src-tauri/tauri.conf.json';
import { resolvePetWindowLayout } from './pet-app/layout';

interface TauriWindowConfig {
  width: number;
  height: number;
  decorations: boolean;
  transparent: boolean;
  alwaysOnTop: boolean;
  resizable: boolean;
  shadow: boolean;
  visible: boolean;
}

interface TauriBundleConfig {
  active: boolean;
  targets: string[];
}

interface TauriSecurityConfig {
  csp: { 'img-src': string };
  assetProtocol: {
    enable: boolean;
    scope: { allow: string[] };
  };
}

describe('tauri window config', () => {
  it('uses a frameless transparent always-on-top shell for the desktop pet', () => {
    const config = tauriConfig as {
      app: { windows: TauriWindowConfig[] };
      bundle: TauriBundleConfig;
    };

    expect(config.app.windows).toHaveLength(1);
    expect(config.app.windows[0]).toMatchObject({
      width: 360,
      height: 480,
      decorations: false,
      transparent: true,
      alwaysOnTop: true,
      resizable: true,
      shadow: false,
      visible: false,
    });

    expect(config.bundle.active).toBe(true);
    expect(config.bundle.targets).toEqual(['app', 'dmg', 'nsis']);
  });

  it('keeps the hidden startup size distinct from the effective runtime layout', () => {
    const config = tauriConfig as {
      app: { windows: TauriWindowConfig[] };
    };
    const hiddenStartupSize = {
      width: config.app.windows[0].width,
      height: config.app.windows[0].height,
    };
    const effectiveRuntimeSize = resolvePetWindowLayout(1, false);

    expect(hiddenStartupSize).toEqual({ width: 360, height: 480 });
    expect(effectiveRuntimeSize).toEqual({ width: 464, height: 584 });
    expect(hiddenStartupSize).not.toEqual(effectiveRuntimeSize);
  });
});

describe('tauri asset protocol config', () => {
  it('exposes only app-local pet images through the built-in asset protocol', () => {
    const config = tauriConfig as {
      app: { security: TauriSecurityConfig };
    };

    expect(config.app.security.assetProtocol).toEqual({
      enable: true,
      scope: {
        allow: ['$APPLOCALDATA/pet-images/**'],
      },
    });
    expect(config.app.security.csp['img-src']).toContain('asset:');
    expect(config.app.security.csp['img-src']).toContain('http://asset.localhost');
  });
});
