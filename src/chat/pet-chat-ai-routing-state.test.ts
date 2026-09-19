import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { describe, expect, it } from 'vitest';
import {
  getActiveConnectionModel,
  getModelSwitchOptions,
  getRouteVisionCapabilityFromSettings,
  resolveCurrentAiSettings,
} from './pet-chat-ai-routing-state';

describe('pet-chat-ai-routing-state', () => {
  it('has no runtime settings or catalog candidates without configured models', () => {
    const store = createMemoryAiSettingsStore();
    expect(resolveCurrentAiSettings(store)).toBeUndefined();
    expect(getModelSwitchOptions(store)).toEqual([]);
    expect(resolveCurrentAiSettings(undefined)).toBeUndefined();
  });

  it('lists enabled models across connections without collapsing identical model IDs', () => {
    const store = createMemoryAiSettingsStore();
    const first = store.saveConfiguration({ providerId: 'openai', serviceName: 'Personal account', modelId: 'shared-model' });
    const second = store.saveConfiguration({ providerId: 'openai', serviceName: 'Work account', modelId: 'shared-model', models: [
      { id: 'shared-model', enabled: true, source: 'manual' },
      { id: 'second-model', enabled: true, source: 'remote' },
      { id: 'disabled-model', enabled: false, source: 'remote' },
    ] });
    const options = getModelSwitchOptions(store);
    expect(options.map((option) => [option.configurationId, option.modelId])).toEqual([
      [first.id, 'shared-model'], [second.id, 'shared-model'], [second.id, 'second-model'],
    ]);
    expect(new Set(options.map((option) => option.key)).size).toBe(3);
    expect(resolveCurrentAiSettings(store, options[1])?.credentialRef).toBe(second.credentialRef);
    store.deleteConfiguration(second.id);
    expect(resolveCurrentAiSettings(store, options[1])).toBeUndefined();
  });

  it('uses the selected account model metadata, independently of defaults', () => {
    const store = createMemoryAiSettingsStore();
    store.saveConfiguration({ providerId: 'openai-compatible', serviceName: 'Text account', modelId: 'same-id', baseURL: 'http://localhost:8000/v1' });
    const vision = store.saveConfiguration({
      providerId: 'openai-compatible', serviceName: 'Vision account', modelId: 'same-id', baseURL: 'http://localhost:8001/v1',
      apiFormat: 'openai-chat-completions',
      models: [{ id: 'same-id', enabled: true, source: 'manual', supportsVision: true }],
    });
    const snapshot = resolveCurrentAiSettings(store, { configurationId: vision.id, modelId: 'same-id' });
    expect(getActiveConnectionModel(store, snapshot)?.supportsVision).toBe(true);
    expect(getRouteVisionCapabilityFromSettings(store, snapshot)).toBe(true);
    expect(getRouteVisionCapabilityFromSettings(undefined, undefined)).toBe(false);
  });
});
