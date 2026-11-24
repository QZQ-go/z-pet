import { createFilter } from 'vite';
import { describe, expect, it } from 'vitest';
import tauriConfig from '../src-tauri/tauri.conf.json';
import packageMetadata from '../package.json';
import { resolvePetWindowLayout } from './pet-app/layout';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface TauriWindowConfig {
  width: number;
  height: number;
  decorations: boolean;
  transparent: boolean;
  alwaysOnTop: boolean;
  acceptFirstMouse: boolean;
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
      acceptFirstMouse: true,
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
    expect(effectiveRuntimeSize).toEqual({ width: 392, height: 512 });
    expect(hiddenStartupSize).not.toEqual(effectiveRuntimeSize);
  });
});

describe('tauri updater config', () => {
  it('ships signed macOS/Windows updater artifacts and one stable HTTPS feed', () => {
    const config = tauriConfig as {
      bundle: { createUpdaterArtifacts?: boolean; targets: string[]; macOS?: { signingIdentity?: string } };
      plugins?: { updater?: { pubkey?: string; endpoints?: string[]; windows?: { installMode?: string } } };
    };

    expect(config.bundle.createUpdaterArtifacts).toBe(true);
    expect(config.bundle.targets).toEqual(['app', 'dmg', 'nsis']);
    expect(config.bundle.macOS?.signingIdentity).toBe('-');
    expect(config.plugins?.updater?.pubkey).toMatch(/^dW50cnVzdGVkIGNvbW1lbnQ6/);
    expect(config.plugins?.updater?.endpoints).toEqual([
      'https://qzq.zone/z-pet-updates/stable/latest.json',
    ]);
    expect(config.plugins?.updater?.endpoints?.every((endpoint) => endpoint.startsWith('https://'))).toBe(true);
    expect(config.plugins?.updater?.windows?.installMode).toBe('passive');
  });

  it('keeps the shipped first release independent of GitHub', () => {
    const config = tauriConfig as { plugins?: { updater?: { endpoints?: string[] } } };
    const endpoints = config.plugins?.updater?.endpoints ?? [];
    expect(endpoints.length).toBeGreaterThan(0);
    expect(endpoints.some((endpoint) => /github\.com|githubusercontent\.com/.test(endpoint))).toBe(false);
    expect(endpoints).toContain('https://qzq.zone/z-pet-updates/stable/latest.json');
  });
});

describe('tauri Windows installer config', () => {
  it('uses the maintained NSIS template for in-place manual upgrades', () => {
    const config = tauriConfig as {
      bundle: { windows?: { nsis?: { template?: string } } };
    };
    const templatePath = config.bundle.windows?.nsis?.template;
    const templateSource = readFileSync(resolve('src-tauri', templatePath ?? ''), 'utf8');

    expect(templatePath).toBe('windows/installer.nsi');
    expect(existsSync(resolve('src-tauri', templatePath ?? ''))).toBe(true);
    expect(templateSource).toMatch(
      /\$\{If\} \$PassiveMode = 0\s+\$\{AndIf\} \$WixMode = 0\s+\$\{AndIf\} \$R0 >= 0\s+Abort/,
    );
    expect(templateSource).toContain('${ElseIf} $R0 = -1');
    expect(templateSource).toContain('$(newerVersionInstalled)');
  });
});

describe('Pi runtime resource config', () => {
  it('builds and maps the complete worker, skills and authoring directory into app resources', () => {
    expect(packageMetadata.scripts['build:pi']).toBe('node ops/pi/build-runtime.mjs');
    expect(packageMetadata.scripts.build).toContain('npm run build:pi');
    // The managed Python runtime is prepared by an explicit build step and is
    // never committed; the tracked README keeps the resource mapping valid.
    expect(packageMetadata.scripts['build:python']).toBe('node ops/authoring/prepare-python-runtime.mjs');
    expect(packageMetadata.scripts.build).toContain('npm run build:authoring');
    expect(packageMetadata.scripts['build:authoring']).toBe('node ops/build-authoring-components.mjs');
    expect(tauriConfig.build.beforeDevCommand).toBe('npm run build:pi && npm run build:authoring && npm run dev');
    expect(tauriConfig.build.beforeBuildCommand).toBe('npm run build');
    expect(tauriConfig.bundle.resources).toEqual({
      'resources/pi/': 'pi/',
      'resources/skills/': 'skills/',
      'resources/authoring/': 'authoring/',
      '../NOTICE.md': 'licenses/NOTICE.txt',
      '../LICENSE': 'licenses/z-pet-MIT.txt',
      '../src/assets/LICENSE.md': 'licenses/character-assets-CC-BY-NC-SA-4.0.txt',
    });
    expect(existsSync(resolve('src-tauri/resources/authoring/README.md'))).toBe(true);
  });

  it('ships the project and character asset license sources referenced by the bundle', () => {
    const notice = readFileSync(resolve('NOTICE.md'), 'utf8');
    const projectLicense = readFileSync(resolve('LICENSE'), 'utf8');
    const assetLicense = readFileSync(resolve('src/assets/LICENSE.md'), 'utf8');

    expect(notice).toContain('licenses/z-pet-MIT.txt');
    expect(notice).toContain('licenses/character-assets-CC-BY-NC-SA-4.0.txt');
    expect(notice).toContain('pi/THIRD-PARTY-NOTICES.txt');
    expect(projectLicense).toContain('MIT License');
    expect(projectLicense).toContain('Copyright (c) 2026 qzq');
    expect(assetLicense).toContain('CC BY-NC-SA 4.0');
    expect(assetLicense).toContain('qzq / z-pet');
  });

});

describe('tauri asset protocol config', () => {
  const isAllowedAssetPath = createFilter(
    tauriConfig.app.security.assetProtocol.scope.allow,
    undefined,
    { resolve: false },
  );

  it('exposes only app-local pet images and chat attachments through the built-in asset protocol', () => {
    const config = tauriConfig as {
      app: { security: TauriSecurityConfig };
    };

    expect(config.app.security.assetProtocol).toEqual({
      enable: true,
      scope: {
        allow: ['$APPLOCALDATA/pet-images/**', '$APPLOCALDATA/chat/attachments/**'],
      },
    });
    expect(config.app.security.csp['img-src']).toContain('asset:');
    expect(config.app.security.csp['img-src']).toContain('http://asset.localhost');
  });

  it.each([
    '$APPLOCALDATA/pet-images/user/uploaded/image.webp',
    '$APPLOCALDATA/chat/attachments/session-1/attachment-1.png',
  ])('allows persisted image path %s', (path) => {
    expect(isAllowedAssetPath(path)).toBe(true);
  });

  it.each([
    '$APPLOCALDATA/chat/chat.sqlite',
    '$APPLOCALDATA/chat/chat.sqlite-wal',
    '$APPLOCALDATA/chat/chat.sqlite-shm',
    '$APPLOCALDATA/chat/attachments-backup/private.png',
    '$APPLOCALDATA/pet-images-backup/private.png',
    '$APPLOCALDATA/preferences.json',
    '$HOME/.zpet/credentials.json',
  ])('does not expose private data path %s', (path) => {
    expect(isAllowedAssetPath(path)).toBe(false);
  });
});
