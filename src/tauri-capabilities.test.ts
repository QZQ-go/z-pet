import { describe, expect, it } from 'vitest';
import capabilityConfig from '../src-tauri/capabilities/default.json';
import windowsToolChrome from '../src-tauri/capabilities/windows-tool-chrome.json';

interface TauriCapabilityConfig {
  windows: string[];
  permissions: string[];
}

describe('tauri capability config', () => {
  it('limits custom caption permissions to Windows tool windows', () => {
    expect(windowsToolChrome.platforms).toEqual(['windows']);
    expect(windowsToolChrome.windows).toEqual([
      'pet-chat', 'pet-console', 'pet-story', 'pet-assistant-space', 'pet-gallery-preview', 'pet-lab',
    ]);
    expect(windowsToolChrome.permissions).toEqual([
      'core:window:allow-minimize', 'core:window:allow-toggle-maximize',
      'core:window:allow-is-maximized', 'core:window:allow-is-focused',
    ]);
  });
  it('allows the desktop pet to toggle click-through, drag, resize, close, open the console window, and use suite package dialogs', () => {
    const config = capabilityConfig as TauriCapabilityConfig;

		expect(config.windows).toContain('main');
		expect(config.windows).toContain('pet-console');
		expect(config.windows).toContain('pet-chat');
		expect(config.windows).toContain('pet-gallery-preview');
		expect(config.windows).toContain('pet-resize-editor');
    expect(config.permissions).toContain('core:webview:allow-create-webview-window');
    expect(config.permissions).toContain('core:window:allow-create');
    expect(config.permissions).toContain('core:window:allow-show');
    expect(config.permissions).toContain('core:window:allow-hide');
    expect(config.permissions).toContain('core:window:allow-is-visible');
    expect(config.permissions).toContain('core:window:allow-set-focus');
    expect(config.permissions).toContain('core:window:allow-set-ignore-cursor-events');
    expect(config.permissions).toContain('core:window:allow-current-monitor');
    expect(config.permissions).toContain('core:window:allow-monitor-from-point');
    expect(config.permissions).toContain('core:window:allow-set-position');
    expect(config.permissions).toContain('core:window:allow-set-size');
    expect(config.permissions).toContain('core:window:allow-start-dragging');
    expect(config.permissions).toContain('core:window:allow-start-resize-dragging');
    expect(config.permissions).toContain('core:window:allow-close');
    expect(config.permissions).toContain('core:event:allow-emit');
    expect(config.permissions).toContain('core:event:allow-listen');
    expect(config.permissions).toContain('dialog:allow-save');
    expect(config.permissions).toContain('dialog:allow-open');
  });
});
