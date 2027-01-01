// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEditablePetPreferences } from '../state/editable-pet-test-fixture';
import { createDefaultPetAppearanceConfig } from '../asset-store/pet-appearance';
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from '../asset-store/pet-bundled-assets';
import { createFakePreferencesRepository } from '../state/pet-preferences-repository-fake';
import { createPetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { createPetPreferencesOperations } from '../state/pet-preferences-service-operations';
import { mountPetChatApp } from './pet-chat-app';
import { createPetAssetGeometryResolver } from '../asset-store/pet-asset-geometry';
import { DEFAULT_PET_CHAT_STAGE_PROFILE } from '../state/pet-chat-stage-profile';
import { resolvePetChatCompanionStageFit, resolvePetChatStageRecommendedOffsetY, resolvePetChatStageVisualBounds } from './pet-chat-companion-stage';

const mountainGeometry = {
  imageSize: { width: 1500, height: 2000 },
  bounds: { left: 0.14, top: 0.46, right: 0.86, bottom: 0.936 },
};

function expectedStageOffsets(containerHeight: number) {
  const visualBounds = resolvePetChatStageVisualBounds(mountainGeometry);
  const input = { containerWidth: 300, containerHeight, visualBounds, visualGeometryStatus: 'ready' as const };
  const bottom = resolvePetChatCompanionStageFit({ ...input, chatStage: DEFAULT_PET_CHAT_STAGE_PROFILE })!;
  const offsetY = resolvePetChatStageRecommendedOffsetY(bottom, visualBounds, visualBounds.top)!;
  const recommended = resolvePetChatCompanionStageFit({ ...input, chatStage: { ...DEFAULT_PET_CHAT_STAGE_PROFILE, offsetY } })!;
  return { bottom: bottom.layout.offsetY, recommended: recommended.layout.offsetY };
}

const cleanups: Array<() => void> = [];
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 300, 500));
});
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

async function setup(withGeometry = false, builtin = false) {
  const repository = createFakePreferencesRepository();
  const service = createPetPreferencesRepositoryService({ repository });
  await service.mount();
  const operations = createPetPreferencesOperations(service);
  if (!builtin) {
    await repository.initializeDefault();
    const envelope = repository.readDecodedEnvelope()!;
    envelope.preferences = createEditablePetPreferences();
    repository.writeCanonicalRaw(JSON.stringify(envelope));
    await service.reload();
  }
  const save = vi.spyOn(operations, 'setActiveSuiteChatStage');
  const root = document.createElement('div');
  document.body.append(root);
  const controller = mountPetChatApp(root, {
    layoutVariant: 'rail-stage',
    companionStageSnapshot: {
      appearance: createDefaultPetAppearanceConfig(DEFAULT_BUNDLED_PET_ASSET_SOURCES),
      preferences: service.getSnapshot()!,
      ...(withGeometry ? {
        assetGeometryResolver: createPetAssetGeometryResolver({
          loadVisualGeometry: async () => mountainGeometry,
        }),
      } : {}),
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
  const offsetY = () => parseFloat(root.querySelector<HTMLElement>('.pet-stage')!.style.getPropertyValue('--pet-stage-offset-y'));
  return { repository, service, operations, save, root, controller, stage, click, open, scale, profile, offsetY };
}

describe('chat stage adjustment', () => {
  it('keeps the bundled stage visible without a stage editing command', async () => {
    const t = await setup(false, true);
    t.stage().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(t.root.querySelector('[data-chat-companion-menu]')).not.toBeNull();
    expect(t.root.querySelector('[data-chat-companion-action="adjust-chat-stage"]')).toBeNull();
    expect(t.save).not.toHaveBeenCalled();
  });

  it('automatically positions an unconfigured suite on mount and resize without saving an override', async () => {
    const t = await setup(true);
    const tall = expectedStageOffsets(500);
    expect(tall.recommended).toBeLessThan(tall.bottom);
    await vi.waitFor(() => expect(t.offsetY()).toBeCloseTo(tall.recommended, 2));
    const host = t.root.querySelector<HTMLElement>('[data-chat-companion-stage-runtime]')!;
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 380));
    window.dispatchEvent(new Event('resize'));
    const shorter = expectedStageOffsets(380);
    expect(t.offsetY()).toBeCloseTo(shorter.recommended, 2);
    await t.open();
    expect(t.offsetY()).toBeCloseTo(shorter.recommended, 2);
    t.stage().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowUp' }));
    expect(t.offsetY()).toBeCloseTo(shorter.recommended - 4, 2);
    t.click('cancel');
    expect(t.offsetY()).toBeCloseTo(shorter.recommended, 2);
    expect(t.save).not.toHaveBeenCalled();
    await t.open();
    t.click('save');
    await vi.waitFor(() => expect(t.root.querySelector('[data-chat-stage-adjustment]')).toBeNull());
    expect(t.profile()).toBeUndefined();
    expect(t.offsetY()).toBeCloseTo(shorter.recommended, 2);
  });

  it('respects a saved bottom position and previews automatic placement on restore-default', async () => {
    const t = await setup(true);
    await t.operations.setActiveSuiteChatStage(DEFAULT_PET_CHAT_STAGE_PROFILE);
    const expected = expectedStageOffsets(500);
    await vi.waitFor(() => expect(t.offsetY()).toBeCloseTo(expected.bottom, 2));
    await t.open();
    t.click('reset');
    await vi.waitFor(() => expect(t.offsetY()).toBeCloseTo(expected.recommended, 2));
    expect(t.profile()).toEqual(DEFAULT_PET_CHAT_STAGE_PROFILE);
    t.click('cancel');
    expect(t.offsetY()).toBeCloseTo(expected.bottom, 2);
    await t.open();
    t.click('reset');
    t.click('save');
    await vi.waitFor(() => expect(t.profile()).toBeUndefined());
    expect(t.offsetY()).toBeCloseTo(expected.recommended, 2);
  });

  it('preserves a manual profile until asked to preview the recommendation and saves the visible result', async () => {
    const t = await setup(true);
    const original = { schemaVersion: 1 as const, scaleMultiplier: 1.5, offsetX: 0.2, offsetY: -0.04 };
    await vi.waitFor(() => expect(t.stage().dataset.petStageVisualGeometryStatus).toBe('ready'));
    await t.operations.setActiveSuiteChatStage(original);
    const position = () => (t.root.querySelector('.pet-stage') as HTMLElement).style.getPropertyValue('--pet-stage-offset-y');
    const originalPosition = position();
    await t.open();
    const recommend = () => t.root.querySelector<HTMLButtonElement>('[data-chat-stage-recommend]')!;
    await vi.waitFor(() => expect(recommend().disabled).toBe(false));
    expect(position()).toBe(originalPosition);
    expect(t.root.querySelector<HTMLOutputElement>('[data-chat-stage-scale-output]')?.value).toBe('请求 150% · 实际 100% · 宽度已用满');
    recommend().click();
    const preview = position();
    expect(preview).not.toBe(originalPosition);
    recommend().click();
    expect(position()).toBe(preview);
    expect(t.profile()).toEqual(original);
    t.click('cancel');
    expect(position()).toBe(originalPosition);
    await t.open();
    recommend().click();
    t.click('save');
    await vi.waitFor(() => expect(t.root.querySelector('[data-chat-stage-adjustment]')).toBeNull());
    expect(t.profile()).toMatchObject({ scaleMultiplier: 1.5, offsetX: 0.2 });
    expect(t.profile()!.offsetY).toBeLessThan(original.offsetY);
    expect(position()).toBe(preview);
  });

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

  it('restores the saved position after cancelling a drag preview', async () => {
    const t = await setup();
    const stage = () => t.root.querySelector<HTMLElement>('.pet-stage')!;
    const originalX = stage().style.getPropertyValue('--pet-stage-offset-x');
    const originalY = t.offsetY();
    await t.open();
    t.scale(0.7);
    t.stage().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 150, clientY: 250 }));
    t.stage().dispatchEvent(new MouseEvent('pointermove', { bubbles: true, cancelable: true, clientX: 190, clientY: 220 }));
    t.stage().dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(t.offsetY()).not.toBe(originalY);
    t.click('cancel');
    expect(stage().style.getPropertyValue('--pet-stage-offset-x')).toBe(originalX);
    expect(t.offsetY()).toBe(originalY);
    expect(t.save).not.toHaveBeenCalled();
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

  it('submits once after repeated renders', async () => {
    const t = await setup();
    await t.open();
    t.scale(0.8);
    t.controller.setCompanionStagePreferences(t.service.getSnapshot()!);
    t.controller.setCompanionStagePreferences(t.service.getSnapshot()!);
    t.click('save');
    await vi.waitFor(() => expect(t.profile()?.scaleMultiplier).toBe(0.8));
    expect(t.save).toHaveBeenCalledTimes(1);
  });

  it('does not refresh a disposed view when its save resolves', async () => {
    const t = await setup();
    const snapshot = t.service.getSnapshot()!;
    let finish!: (result: Awaited<ReturnType<typeof t.operations.setActiveSuiteChatStage>>) => void;
    t.save.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await t.open();
    t.scale(0.8);
    t.click('save');
    const panel = t.root.querySelector('[data-chat-stage-adjustment]');
    t.controller.dispose();
    finish({ status: 'committed', snapshot, committedRevision: 1 });
    await Promise.resolve();
    await Promise.resolve();
    expect(t.root.querySelector('[data-chat-stage-adjustment]')).toBe(panel);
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
