import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import tauriConfig from '../src-tauri/tauri.conf.json';

interface TauriCapabilityPermission {
  identifier: string;
  allow?: unknown[];
  deny?: unknown[];
}

interface TauriCapabilityConfig {
  identifier: string;
  local?: boolean;
  remote?: unknown;
  windows: string[];
  platforms?: string[];
  permissions: (string | TauriCapabilityPermission)[];
}

const capabilityProfiles: TauriCapabilityConfig[] = readdirSync(resolve('src-tauri/capabilities'))
  .filter((name) => name.endsWith('.json'))
  .map((name) => JSON.parse(readFileSync(resolve('src-tauri/capabilities', name), 'utf8')) as TauriCapabilityConfig);

const formalWindows = [
  'main', 'pet-console', 'pet-chat', 'pet-resize-editor', 'pet-quick-input',
  'pet-story', 'pet-gallery-preview', 'pet-lab', 'pet-assistant-space',
];

function permissionIdentifiers(profile: TauriCapabilityConfig): string[] {
  return profile.permissions.map((permission) =>
    typeof permission === 'string' ? permission : permission.identifier);
}

function permissionsFor(label: string, platform = 'macOS'): Set<string> {
  return new Set(capabilityProfiles
    .filter((profile) => profile.windows.includes(label) && (!profile.platforms || profile.platforms.includes(platform)))
    .flatMap(permissionIdentifiers));
}

const aiStorePermissions = ['store:allow-load', 'store:allow-reload', 'store:allow-get', 'store:allow-set', 'store:allow-save'];

describe('tauri capability isolation', () => {
  it('gives every formal surface its own local profile and denies unknown labels', () => {
    for (const label of formalWindows) {
      const profiles = capabilityProfiles.filter((profile) => !profile.platforms && profile.windows.includes(label));
      expect(profiles, label).toHaveLength(1);
      expect(profiles[0]?.windows, label).toEqual([label]);
    }
    for (const profile of capabilityProfiles) {
      expect(profile.local, profile.identifier).toBe(true);
      expect(profile.remote, profile.identifier).toBeUndefined();
      expect(profile.windows.some((label) => label.includes('*')), profile.identifier).toBe(false);
      expect(permissionIdentifiers(profile).some((permission) => permission.endsWith(':default')), profile.identifier).toBe(false);
    }
    expect(permissionsFor('untrusted-test-window').size).toBe(0);
    expect(capabilityProfiles.map((profile) => profile.identifier)).not.toContain('pet-assets');
    expect(capabilityProfiles.map((profile) => profile.identifier)).not.toContain('assistant-space-launcher');
  });

  it('keeps the host APIs required by click-through, geometry and tool launchers', () => {
    const permissions = permissionsFor('main');
    for (const permission of [
      'core:webview:allow-create-webview-window', 'core:window:allow-get-all-windows',
      'core:window:allow-show', 'core:window:allow-hide', 'core:window:allow-is-visible',
      'core:window:allow-set-focus', 'core:window:allow-set-ignore-cursor-events',
      'core:window:allow-set-always-on-top', 'core:window:allow-current-monitor',
      'core:window:allow-monitor-from-point', 'core:window:allow-set-position',
      'core:window:allow-set-size', 'core:window:allow-start-dragging',
      'core:window:allow-set-min-size',
      'core:window:allow-start-resize-dragging', 'core:window:allow-scale-factor',
      'core:window:allow-outer-position', 'core:window:allow-outer-size', 'core:window:allow-close',
    ]) expect(permissions.has(permission), permission).toBe(true);
    expect([...permissions].some((permission) => /^(store|dialog|opener):/.test(permission))).toBe(false);
  });

  it('retains live AI stores only in their consumer windows', () => {
    for (const label of ['pet-console', 'pet-chat', 'pet-quick-input', 'pet-story']) {
      const permissions = permissionsFor(label);
      for (const permission of aiStorePermissions) expect(permissions.has(permission), `${label}: ${permission}`).toBe(true);
      expect([...permissions].filter((permission) => permission.startsWith('store:')).sort()).toEqual([...aiStorePermissions].sort());
    }
    for (const label of ['main', 'pet-resize-editor', 'pet-gallery-preview', 'pet-lab', 'pet-assistant-space']) {
      expect([...permissionsFor(label)].some((permission) => permission.startsWith('store:')), label).toBe(false);
    }
  });

  it('confines chooser/export and file reveal permissions to their consumers', () => {
    expect(permissionsFor('pet-console').has('dialog:allow-open')).toBe(true);
    expect(permissionsFor('pet-console').has('dialog:allow-save')).toBe(true);
    expect(permissionsFor('pet-console').has('opener:allow-reveal-item-in-dir')).toBe(true);
    expect(permissionsFor('pet-console').has('opener:allow-open-url')).toBe(true);
    expect(permissionsFor('pet-console').has('core:path:allow-resolve-directory')).toBe(true);
    expect(permissionsFor('pet-console').has('core:window:allow-set-title')).toBe(true);
    expect(permissionsFor('pet-console').has('core:window:allow-set-min-size')).toBe(true);
    expect(permissionsFor('pet-chat').has('dialog:allow-open')).toBe(true);
    expect(permissionsFor('pet-lab').has('dialog:allow-open')).toBe(true);
    for (const label of formalWindows.filter((label) => label !== 'pet-console')) {
      const permissions = permissionsFor(label);
      expect(permissions.has('dialog:allow-save'), label).toBe(false);
      expect([...permissions].some((permission) => permission.startsWith('opener:')), label).toBe(false);
    }
    for (const label of ['pet-gallery-preview', 'pet-resize-editor', 'pet-quick-input', 'pet-story', 'pet-assistant-space']) {
      expect([...permissionsFor(label)].some((permission) => permission.startsWith('dialog:')), label).toBe(false);
    }
  });

  it('scopes console external URL opening to https documentation links', () => {
    // openUrl is scope-checked by the plugin: declaring the command without a
    // matching allowed URL fails at runtime with ForbiddenUrl.
    const profile = capabilityProfiles.find((entry) => entry.identifier === 'pet-console');
    const openUrl = profile?.permissions.find((permission) =>
      typeof permission !== 'string' && permission.identifier === 'opener:allow-open-url');
    expect(openUrl).toEqual({ identifier: 'opener:allow-open-url', allow: [{ url: 'https://*' }] });
  });

  it('keeps targeted window messaging and event cleanup available to launchers', () => {
    for (const label of formalWindows) {
      const permissions = permissionsFor(label);
      expect(permissions.has('core:event:allow-listen'), label).toBe(true);
      expect(permissions.has('core:event:allow-unlisten'), label).toBe(true);
    }
    for (const label of ['main', 'pet-console', 'pet-chat', 'pet-quick-input', 'pet-story']) {
      const permissions = permissionsFor(label);
      expect(permissions.has('core:webview:allow-create-webview-window'), label).toBe(true);
      expect(permissions.has('core:window:allow-get-all-windows'), label).toBe(true);
      expect(permissions.has('core:event:allow-emit-to'), label).toBe(true);
    }
    expect(permissionsFor('pet-chat').has('core:window:allow-unminimize')).toBe(true);
    // The SDK's onCloseRequested callback calls destroy after accepting the
    // story's unsaved-work guard, so close permission alone is insufficient.
    expect(permissionsFor('pet-story').has('core:window:allow-destroy')).toBe(true);
    for (const label of ['pet-resize-editor', 'pet-gallery-preview', 'pet-lab', 'pet-assistant-space']) {
      expect(permissionsFor(label).has('core:webview:allow-create-webview-window'), label).toBe(false);
    }
  });

	it('allows the borderless quick input surface to start native window dragging', () => {
		expect(permissionsFor('pet-quick-input').has('core:window:allow-start-dragging')).toBe(true);
	});

  it('limits custom caption permissions to Windows tool windows', () => {
    const profile = capabilityProfiles.find((entry) => entry.identifier === 'windows-tool-chrome');
    expect(profile?.platforms).toEqual(['windows']);
    expect(profile?.windows).toEqual([
      'pet-chat', 'pet-console', 'pet-story', 'pet-assistant-space', 'pet-gallery-preview', 'pet-lab',
    ]);
    const chromePermissions = [
      'core:window:allow-minimize', 'core:window:allow-toggle-maximize',
      'core:window:allow-is-maximized', 'core:window:allow-is-focused',
    ];
    expect(profile?.permissions).toEqual(chromePermissions);
    for (const label of profile?.windows ?? []) {
      for (const permission of chromePermissions) {
        expect(permissionsFor(label, 'windows').has(permission), `${label}: ${permission}`).toBe(true);
        expect(permissionsFor(label, 'macOS').has(permission), `${label}: ${permission}`).toBe(false);
      }
      expect(permissionsFor(label).has('core:window:allow-close'), label).toBe(true);
      expect(permissionsFor(label).has('core:window:allow-start-dragging'), label).toBe(true);
    }
  });

  it('disables the unused global API while production consumers use package imports', () => {
    expect(tauriConfig.app.withGlobalTauri).toBe(false);
    const sourceFiles = readdirSync(resolve('src'), { recursive: true })
      .filter((name) => typeof name === 'string' && name.endsWith('.ts') && !name.endsWith('.test.ts'));
    for (const name of sourceFiles) {
      const source = readFileSync(resolve('src', name.toString()), 'utf8');
      // Presence checks for legacy runtime detection remain compatible; no
      // consumer may call methods through the disabled global namespace.
      expect(/__TAURI__\s*(?:\.|\[)/.test(source), name.toString()).toBe(false);
    }
  });
});
