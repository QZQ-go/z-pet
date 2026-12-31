// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { PetPreferencesPersistenceError } from '../state/pet-preferences';
import { mountPetConsoleApp } from './app';
import { createStorageStub, createTestAppearance, seedTwoSuitePreferences, openSuitePanel } from './test-helpers';
import { readSandboxPreferences } from '../pet-app/test-helpers';
import { mountPreferencesPersistenceErrorHandlers } from './preferences-persistence-errors';

describe('preference persistence error feedback', () => {
  it('handles only persistence failures and removes both listeners on teardown', () => {
    const onFailure = vi.fn();
    const cleanup = mountPreferencesPersistenceErrorHandlers(onFailure);
    const error = new PetPreferencesPersistenceError(new Error('Storage full'));
    const rejected = new Event('unhandledrejection', { cancelable: true });
    Object.defineProperty(rejected, 'reason', { value: error });
    try {
      const event = new ErrorEvent('error', { error, cancelable: true });
      window.dispatchEvent(event);
      window.dispatchEvent(rejected);
      expect(event.defaultPrevented).toBe(true);
      expect(rejected.defaultPrevented).toBe(true);
      expect(onFailure).toHaveBeenCalledTimes(2);
      const unrelated = new Event('unhandledrejection', { cancelable: true });
      Object.defineProperty(unrelated, 'reason', { value: 'unrelated' });
      window.dispatchEvent(unrelated);
      expect(unrelated.defaultPrevented).toBe(false);
      expect(onFailure).toHaveBeenCalledTimes(2);
    } finally {
      cleanup();
    }
    window.dispatchEvent(rejected);
    expect(onFailure).toHaveBeenCalledTimes(2);
  });

  it('reports a failed console command without switching suites or showing success', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    vi.stubGlobal("localStorage", storage);
    await seedTwoSuitePreferences(storage);
    const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
    try {
      openSuitePanel(root);
      vi.spyOn(storage, 'setItem').mockImplementation(() => {
        throw new DOMException('Storage full', 'QuotaExceededError');
      });
      const switchAction = root.querySelector<HTMLButtonElement>('[data-suite-switch="suite-bunny"]');
      expect(switchAction).not.toBeNull();
      switchAction!.click();
      await vi.waitFor(() => {
        // 新链路失败反馈来自提交 outcome，比全局兜底更精确。
        expect(root.querySelector('[data-console-toast-host]')?.textContent).toContain('切换失败');
      });
      expect(readSandboxPreferences(storage).suiteLibrary.activeSuiteId).toBe("default-suite");
      expect(root.querySelector('[data-console-toast-item][data-tone="success"]')).toBeNull();
    } finally {
      cleanup();
      vi.restoreAllMocks();
    }
  });
});
