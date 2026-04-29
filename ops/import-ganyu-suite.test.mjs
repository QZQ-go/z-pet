import { describe, expect, it } from 'vitest';
import {
  applyGanyuSuiteToPreferences,
  createGanyuImportPlan,
  createInstalledAssetIndex,
} from './import-ganyu-suite.mjs';

const FILES = [
  'Q版甘雨.webp',
  'Q版甘雨（休息态-吃冰棍-2）.webp',
  'Q版甘雨（休息态-吃冰棍-3）.webp',
  'Q版甘雨（休息态-吃冰棍）.webp',
  'Q版甘雨（休息态-张望-2）.webp',
  'Q版甘雨（休息态-玩手机）.webp',
  'Q版甘雨（休息态-踮脚观察【Hephaestu】-3）.webp',
  'Q版甘雨（休息态-踮脚观察【Hephaestu】）.webp',
  'Q版甘雨（工作态-3）.webp',
  'Q版甘雨（工作态-认真查资料【Hephaestu】-3）.webp',
  'Q版甘雨（工作态）.webp',
  'Q版甘雨（触发态-害羞）.webp',
  'Q版甘雨（触发态-打电话）.webp',
  'Q版甘雨（触发态-摸头-3）.webp',
];

describe('import-ganyu-suite ops script helpers', () => {
  it('classifies primary Ganyu assets and leaves variants unbound', () => {
    const plan = createGanyuImportPlan(FILES);

    expect(plan.assets).toHaveLength(14);
    expect(plan.boundSlots).toMatchObject({
      idle: 'Q版甘雨.webp',
      working: 'Q版甘雨（工作态）.webp',
      'rest-phone': 'Q版甘雨（休息态-玩手机）.webp',
      'rest-popsicle': 'Q版甘雨（休息态-吃冰棍）.webp',
      'rest-looking': 'Q版甘雨（休息态-张望-2）.webp',
      'rest-tiptoe': 'Q版甘雨（休息态-踮脚观察【Hephaestu】）.webp',
      'feedback-shy': 'Q版甘雨（触发态-害羞）.webp',
      'feedback-phone-call': 'Q版甘雨（触发态-打电话）.webp',
      'feedback-head-pat': 'Q版甘雨（触发态-摸头-3）.webp',
    });
    expect(plan.assets.find((asset) => asset.fileName === 'Q版甘雨（工作态-3）.webp')?.slot).toBeNull();
    expect(new Set(plan.assets.map((asset) => asset.assetId)).size).toBe(plan.assets.length);
  });

  it('adds Q版甘雨 suite without changing the active suite by default', () => {
    const plan = createGanyuImportPlan(FILES);
    const preferences = {
      petScale: 1,
      restConfig: { idleRestDelayMs: 12000, idleRestDelayJitterMs: 5000, restDurationMs: 4500, restDurationJitterMs: 3000 },
      appearanceSources: {},
      appearanceRefs: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      galleryItems: [],
      gallerySystemItemNames: {},
      dividerPercent: 50,
      suiteLibrary: {
        activeSuiteId: 'default-suite',
        suites: [{ id: 'default-suite', name: 'Default Pet', restConfig: { idleRestDelayMs: 12000, idleRestDelayJitterMs: 5000, restDurationMs: 4500, restDurationJitterMs: 3000 }, appearanceSources: {}, appearanceRefs: {}, actionEditorActionGroupSettings: {}, createdActionGroups: [] }],
      },
      localAppState: { petScale: 1, galleryItems: [], gallerySystemItemNames: {}, dividerPercent: 50 },
    };

    const nextPreferences = applyGanyuSuiteToPreferences(preferences, plan, '/Users/qzq/Library/Application Support/com.qzq.zpet/pet-images');
    const ganyuSuite = nextPreferences.suiteLibrary.suites.find((suite) => suite.id === 'user-ganyu-suite');

    expect(nextPreferences.suiteLibrary.activeSuiteId).toBe('default-suite');
    expect(ganyuSuite?.name).toBe('Q版甘雨');
    expect(ganyuSuite?.appearanceRefs.idle).toEqual({ type: 'user', assetId: 'user:upload/ganyu-idle' });
    expect(nextPreferences.galleryItems).toHaveLength(14);
  });

  it('creates installed asset index entries with app data asset URLs', () => {
    const plan = createGanyuImportPlan(['Q版甘雨.webp']);
    const index = createInstalledAssetIndex({ version: 1, assets: [] }, plan, '/Users/qzq/Library/Application Support/com.qzq.zpet/pet-images');

		expect(index.assets).toEqual([
			expect.objectContaining({
				assetId: 'user:upload/ganyu-idle',
				mime: 'image/webp',
				source: 'upload',
				src: 'asset://localhost/%2FUsers%2Fqzq%2FLibrary%2FApplication%20Support%2Fcom.qzq.zpet%2Fpet-images%2Fuploads%2Fganyu-idle.webp',
			}),
		]);
	});

  it('round-trips WebKit localStorage UTF-16LE blob hex', () => {
    const json = JSON.stringify({ suiteLibrary: { suites: [{ name: 'Q版甘雨' }] } });
    const hex = Buffer.from(json, 'utf16le').toString('hex').toUpperCase();

    const decoded = JSON.parse(Buffer.from(hex, 'hex').toString('utf16le'));

    expect(decoded.suiteLibrary.suites[0].name).toBe('Q版甘雨');
  });
});
