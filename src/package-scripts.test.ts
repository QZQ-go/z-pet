import { describe, expect, it } from 'vitest';
import packageJson from '../package.json';

interface PackageJsonScripts {
  scripts: Record<string, string>;
}

describe('package scripts', () => {
  it('exposes local packaging commands for macOS and Windows', () => {
    const { scripts } = packageJson as PackageJsonScripts;

    expect(scripts['tauri:build']).toBe('tauri build');
    expect(scripts['tauri:build:macos']).toBe('npm run tauri:build -- --bundles app,dmg');
    expect(scripts['tauri:build:windows']).toBe('npm run tauri:build -- --bundles nsis');
  });
});
