import { describe, expect, it } from 'vitest';
import { createDefaultPetAppearanceConfig } from '../pet-appearance';
import { createPetImageManager } from './pet-image-manager';

describe('createPetImageManager', () => {
  it('resolves a shared snapshot for a visual slot', () => {
    const manager = createPetImageManager({
      appearance: createDefaultPetAppearanceConfig({
        idle: '/idle.png',
        working: '/working.png',
        'rest-phone': '/phone.png',
        'rest-tiptoe': '/tiptoe.png',
        'rest-popsicle': '/popsicle.png',
        'rest-looking': '/looking.png',
        'feedback-head-pat': '/head-pat.png',
        'feedback-shy': '/shy.png',
        'feedback-phone-call': '/phone-call.png',
      }),
    });

    expect(manager.resolveSnapshot('rest-phone')).toEqual({
      slot: 'rest-phone',
      assetKey: 'rest-phone',
      src: '/phone.png',
      hitTestSrc: '/phone.png',
    });
  });

  it('keeps appearance state isolated from constructor input and getAppearance callers', () => {
    const appearance = createDefaultPetAppearanceConfig({
      idle: '/idle.png',
      working: '/working.png',
      'rest-phone': '/phone.png',
      'rest-tiptoe': '/tiptoe.png',
      'rest-popsicle': '/popsicle.png',
      'rest-looking': '/looking.png',
      'feedback-head-pat': '/head-pat.png',
      'feedback-shy': '/shy.png',
      'feedback-phone-call': '/phone-call.png',
    });
    const manager = createPetImageManager({ appearance });

    const snapshot = manager.getAppearance();
    snapshot.assets.idle.src = '/mutated.png';
    appearance.assets.idle.src = '/input-mutated.png';

    expect(manager.getAppearance().assets.idle.src).toBe('/idle.png');
  });

  it('updates appearance state and resolves snapshots from the new appearance', () => {
    const manager = createPetImageManager({
      appearance: createDefaultPetAppearanceConfig({
        idle: '/idle.png',
        working: '/working.png',
        'rest-phone': '/phone.png',
        'rest-tiptoe': '/tiptoe.png',
        'rest-popsicle': '/popsicle.png',
        'rest-looking': '/looking.png',
        'feedback-head-pat': '/head-pat.png',
        'feedback-shy': '/shy.png',
        'feedback-phone-call': '/phone-call.png',
      }),
    });

    const nextAppearance = createDefaultPetAppearanceConfig({
      idle: '/idle-2.png',
      working: '/working-2.png',
      'rest-phone': '/phone-2.png',
      'rest-tiptoe': '/tiptoe-2.png',
      'rest-popsicle': '/popsicle-2.png',
      'rest-looking': '/looking-2.png',
      'feedback-head-pat': '/head-pat-2.png',
      'feedback-shy': '/shy-2.png',
      'feedback-phone-call': '/phone-call-2.png',
    });

    manager.updateAppearance(nextAppearance);

    expect(manager.getAppearance()).toEqual(nextAppearance);
    expect(manager.resolveSnapshot('working')).toEqual({
      slot: 'working',
      assetKey: 'working',
      src: '/working-2.png',
      hitTestSrc: '/working-2.png',
    });
  });
});
