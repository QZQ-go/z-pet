import { describe, expect, it } from 'vitest';
import capabilityConfig from '../src-tauri/capabilities/default.json';

interface TauriCapabilityConfig {
  permissions: string[];
}

describe('tauri capability config', () => {
  it('allows the desktop pet to toggle click-through, drag, and close its window', () => {
    const config = capabilityConfig as TauriCapabilityConfig;

    expect(config.permissions).toContain('core:window:allow-set-ignore-cursor-events');
    expect(config.permissions).toContain('core:window:allow-set-position');
    expect(config.permissions).toContain('core:window:allow-set-size');
    expect(config.permissions).toContain('core:window:allow-start-dragging');
    expect(config.permissions).toContain('core:window:allow-close');
  });
});
