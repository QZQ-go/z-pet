// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPetAppearanceConfig } from '../asset-store/pet-appearance';
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from '../asset-store/pet-bundled-assets';
import { createFakePreferencesRepository } from '../state/pet-preferences-repository-fake';
import { createPetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { createPetPreferencesOperations } from '../state/pet-preferences-service-operations';
import { mountPetChatApp } from './pet-chat-app';

const cleanups: Array<() => void> = [];
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 300, 500));
});
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

async function setup() {
  const repository = createFakePreferencesRepository();
  const service = createPetPreferencesRepositoryService({ repository });
  await service.mount();
  const operations = createPetPreferencesOperations(service);
  const save = vi.spyOn(operations, 'setActiveSuiteChatStage');
  const root = document.createElement('div');
  document.body.append(root);
  const controller = mountPetChatApp(root, {
    layoutVariant: 'rail-stage',
    companionStageSnapshot: {
      appearance: createDefaultPetAppearanceConfig(DEFAULT_BUNDLED_PET_ASSET_SOURCES),
      preferences: service.getSnapshot()!,
    },
    petPreferencesOperations: operations,
  });
  const unsubscribe = service.subscribe((preferences) => controller.setCompanionStagePreferences(preferences));
  cleanups.push(() => { unsubscribe(); controller.dispose(); service.unmount(); });
  await vi.waitFor(() => expect(root.querySelector('[data-companion-stage-status="ready"]')).not.toBeNull());
  const stage = () => root.querySelector<HTMLElement>('[data-chat-companion-stage]')!;
  const click = (name: string) => root.querySelector<HTMLButtonElement>(`[data-chat-stage-${name}]`)!.click();
  const open = async () => {
    stage().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 80 }));
    root.querySelector<HTMLButtonElement>('[data-chat-companion-action="adjust-chat-stage"]')!.click();
    await vi.waitFor(() => expect(root.querySelector('[data-chat-stage-scale]')).not.toBeNull());
  };
  const scale = (value: number) => {
    const input = root.querySelector<HTMLInputElement>('[data-chat-stage-scale]')!;
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const profile = () => service.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === service.getSnapshot()!.suiteLibrary.activeSuiteId)?.chatStage;
  return { repository, service, operations, save, root, controller, stage, click, open, scale, profile };
}

describe('chat stage adjustment', () => {
  it('previews in place, supports keyboard movement, and cancels without a commit', async () => {
    const t = await setup();
    const runtime = t.root.querySelector('.pet-stage')!;
    const originalWidth = (runtime as HTMLElement).style.getPropertyValue('--pet-subject-frame-width');
    await t.open();
    t.scale(0.7);
    t.stage().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowUp' }));
    expect(t.root.querySelector('.pet-stage')).toBe(runtime);
    expect((runtime as HTMLElement).style.getPropertyValue('--pet-subject-frame-width')).not.toBe(originalWidth);
    expect(t.profile()).toBeUndefined();
    t.root.querySelector('[data-chat-stage-adjustment]')!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
    expect(t.root.querySelector('[data-chat-stage-adjustment]')).toBeNull();
    expect((runtime as HTMLElement).style.getPropertyValue('--pet-subject-frame-width')).toBe(originalWidth);
    expect(t.save).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(t.stage());
  });

  it('saves dragged normalized offsets and removes the override on restore-default/save', async () => {
    const t = await setup();
    const desktopScale = t.service.getSnapshot()!.petScale;
    await t.open();
    t.scale(0.7);
    t.stage().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 150, clientY: 250 }));
    t.stage().dispatchEvent(new MouseEvent('pointermove', { bubbles: true, cancelable: true, clientX: 190, clientY: 220 }));
    t.stage().dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    t.click('save');
    await vi.waitFor(() => expect(t.root.querySelector('[data-chat-stage-adjustment]')).toBeNull());
    expect(t.profile()).toMatchObject({ scaleMultiplier: 0.7 });
    expect(t.profile()!.offsetX).toBeGreaterThan(0);
    expect(t.profile()!.offsetY).toBeLessThan(0);
    expect(t.service.getSnapshot()!.petScale).toBe(desktopScale);
    await t.open();
    expect(t.root.querySelector<HTMLInputElement>('[data-chat-stage-scale]')!.value).toBe('0.7');
    t.click('reset');
    expect(t.profile()!.scaleMultiplier).toBe(0.7);
    t.click('save');
    await vi.waitFor(() => expect(t.profile()).toBeUndefined());
  });

  it('retains the draft after storage failure and allows retry', async () => {
    const t = await setup();
    await t.open();
    t.scale(0.8);
    t.repository.setNextCommitFault('storage-failure');
    t.click('save');
    await vi.waitFor(() => expect(t.root.querySelector('[data-chat-stage-adjustment-status]')?.textContent).toBe('保存失败，请重试'));
    expect(t.root.querySelector<HTMLInputElement>('[data-chat-stage-scale]')!.value).toBe('0.8');
    expect(t.profile()).toBeUndefined();
    t.click('save');
    await vi.waitFor(() => expect(t.profile()?.scaleMultiplier).toBe(0.8));
  });

  it('pins a pending save to the editing suite and ignores its late UI response after a switch', async () => {
    const t = await setup();
    const firstId = t.service.getSnapshot()!.suiteLibrary.activeSuiteId;
    await t.operations.duplicateActiveSuite('第二套组');
    const secondId = t.service.getSnapshot()!.suiteLibrary.activeSuiteId;
    await t.operations.setActiveSuiteId(firstId);
    const originalSave = createPetPreferencesOperations(t.service).setActiveSuiteChatStage;
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    t.save.mockImplementationOnce(async (profile, id) => { await held; return originalSave(profile, id); });
    await t.open();
    t.scale(0.65);
    t.click('save');
    expect(t.root.querySelector<HTMLButtonElement>('[data-chat-stage-save]')!.disabled).toBe(true);
    await t.operations.setActiveSuiteId(secondId);
    expect(t.root.querySelector('[data-chat-stage-adjustment]')).toBeNull();
    release();
    await vi.waitFor(() => expect(t.service.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === firstId)?.chatStage?.scaleMultiplier).toBe(0.65));
    expect(t.service.getSnapshot()!.suiteLibrary.activeSuiteId).toBe(secondId);
    expect(t.profile()).toBeUndefined();
    await t.open();
    expect(t.root.querySelector<HTMLInputElement>('[data-chat-stage-scale]')!.value).toBe('1');
  });
});
