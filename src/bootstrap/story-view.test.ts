// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootstrapAiPersistence, resetDefaultAiPersistenceBootstrapForTests } from '../ai/ai-persistence-bootstrap';
import { createMemoryAiCredentialStore, type AiCredentialStore } from '../ai/ai-credential-store';
import { createMemoryAiSettingsStore, type AiSettingsStore } from '../ai/ai-settings-store';
import { mountStoryView } from './story-view';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import { PREFERENCES_KEY } from '../state/pet-preferences';
import type { PetPreferences, PetSuite } from '../state/pet-preferences-types';
import { createPetStoryResponder } from '../story/pet-story-responder';
import { runAdventureTurn, type AdventureTurnInput, type AdventureTurnResult } from '../story/adventure/turn';
import { createAdventureRun, createAdventureStore } from '../story/adventure/store';
import { createStoryRun } from '../story/pet-story-model';
import { createPetStoryStore } from '../story/pet-story-store';
import { commitSandboxPreferencesFromAnotherWindow, flushMicrotasks, readSandboxPreferences, seedSandboxPreferences } from "../pet-app/test-helpers";
import { createStorageStub } from "../console/test-helpers";

const { currentWindowMock } = vi.hoisted(() => ({
  currentWindowMock: {
    show: vi.fn(async () => undefined),
    setFocus: vi.fn(async () => undefined),
    onCloseRequested: vi.fn(async () => () => undefined),
  },
}));

vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => currentWindowMock }));
vi.mock('../shell/pet-story-window', () => ({ activatePetStoryWindow: vi.fn(async () => undefined) }));
vi.mock('../shell/pet-console-window', () => ({ openPetConsoleWindow: vi.fn(async () => undefined) }));

vi.mock('../ai/ai-chat-readiness', () => ({
  readAiCredentialStatus: vi.fn(async () => 'available'),
  resolveAiChatReadiness: vi.fn(() => ({ status: 'ready', message: '' })),
}));
vi.mock('../story/pet-story-responder', () => ({ createPetStoryResponder: vi.fn(() => async function* () {}) }));
vi.mock('../story/adventure/turn', () => ({ runAdventureTurn: vi.fn() }));

let root: HTMLElement;
let lsStub: Storage;
const turn = vi.mocked(runAdventureTurn);
const responder = vi.mocked(createPetStoryResponder);
const click = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!.click();
function preferencesChanged(preferences: PetPreferences) {
  // 模拟另一窗口并发提交：推进 sandbox canonical revision 并派发 storage 事件。
  commitSandboxPreferencesFromAnotherWindow(window.localStorage, () => preferences);
}
function anotherPet(preferences: PetPreferences): PetSuite {
  return { ...preferences.suiteLibrary.suites[0], id: 'other', name: '另一只桌宠', provenance: { type: 'imported' },
    aiPersona: { schemaVersion: 1, identity: { name: '另一只桌宠' }, soul: { personality: "沉稳" }, speechStyle: { tone: '严肃' } } };
}
function reply(input: AdventureTurnInput): AdventureTurnResult {
  return { world: input.world, action: { kind: 'chat' }, messages: [
    { id: crypto.randomUUID(), role: 'assistant', kind: 'dialogue', text: '我还在这里，和你一起看这盏灯。' },
  ] };
}
function startJourney() {
  click('[data-story-book="adventure"]');
  click('[data-adventure-action="start"]');
}
function write(text: string) {
  const input = root.querySelector<HTMLTextAreaElement>('[data-adventure-field="draft"]')!;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
function send() { root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }

beforeEach(() => {
  // jsdom + Node 实验 localStorage 缺 getItem/clear：整文件用内存 stub 替换。
  lsStub = createStorageStub();
  Object.defineProperty(window, 'localStorage', { value: lsStub, configurable: true });
  root = document.createElement('div'); document.body.append(root);
  turn.mockReset(); responder.mockClear();
  turn.mockImplementation(async (input) => { await input.createResponder('companion'); return reply(input); });
});
afterEach(() => {
  vi.restoreAllMocks();
  // Save-retry tests resolve their pending result before this teardown.
  window.dispatchEvent(new Event('beforeunload'));
  document.body.replaceChildren();
  Object.defineProperty(window, 'localStorage', { value: createStorageStub(), configurable: true });
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
  resetDefaultAiPersistenceBootstrapForTests();
});

describe('story-owned companion in the real window bootstrap', () => {
  it('keeps injected preview storage independent of the browser profile', async () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
    const read = vi.spyOn(lsStub, 'getItem');
    const writeSpy = vi.spyOn(lsStub, 'setItem');
    await mountStoryView(root, storage); startJourney();
    expect(read).not.toHaveBeenCalled(); expect(writeSpy).not.toHaveBeenCalled();
    expect(createAdventureStore(storage, 'default-suite').read()).toHaveLength(1);
  });

  it('rebinds the canonical settings store after a native persistence bootstrap recovers', async () => {
    const failing = vi.fn((): { settings: Promise<AiSettingsStore>; credentials: Promise<AiCredentialStore> } => ({
      settings: Promise.reject(new Error('canonical read failed')),
      credentials: Promise.reject(new Error('canonical read failed')),
    }));
    const bootstrap = bootstrapAiPersistence({
      isTauri: () => true,
      createCanonicalStores: failing,
      timeoutMs: 60_000,
    });
    await bootstrap.whenSettled();
    const browserStorage = createStorageStub();
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });

    await mountStoryView(root, browserStorage, { aiPersistenceBootstrap: bootstrap });
    click('[data-story-book="adventure"]');
    click('[data-adventure-action="start"]');
    write('恢复前不可发送');
    expect(root.querySelector<HTMLButtonElement>('[data-adventure-send]')?.disabled).toBe(true);
    expect(root.textContent).toContain('AI 配置存储暂不可用');

    const recovered = createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'gpt-4o-mini' });
    failing.mockReturnValue({
      settings: Promise.resolve(recovered),
      credentials: Promise.resolve(createMemoryAiCredentialStore()),
    });
    bootstrap.retry();
    await vi.waitFor(() => expect(root.textContent).not.toContain('AI 配置存储暂不可用'));

    write('恢复后可以发送');
    expect(root.querySelector<HTMLButtonElement>('[data-adventure-send]')?.disabled).toBe(false);
    send();
    await vi.waitFor(() => expect(turn).toHaveBeenCalled());
  });

  it('preserves keyboard focus when the window is refocused with unchanged AI readiness', async () => {
    await mountStoryView(root);
    const open = root.querySelector<HTMLButtonElement>('[data-story-book="adventure"]')!;
    open.focus(); window.dispatchEvent(new Event('focus'));
    for (let i = 0; i < 8; i++) await flushMicrotasks(6);
    expect(document.activeElement).toBe(open);
  });

  it('finds an inactive Xiao Z and opens both existing save libraries without switching pets', async () => {
    const preferences = createDefaultPetPreferences();
    preferences.suiteLibrary.suites.push(anotherPet(preferences));
    preferences.suiteLibrary.activeSuiteId = 'other';
    await seedSandboxPreferences(window.localStorage, preferences);
    const original = window.localStorage.getItem(PREFERENCES_KEY);
    const adventure = createAdventureStore(window.localStorage, 'default-suite'); adventure.read();
    adventure.write([createAdventureRun('default-suite', '老搭档', 'existing-adventure')]);
    const legacy = createPetStoryStore(window.localStorage, 'default-suite'); legacy.read();
    legacy.write([createStoryRun('default-suite', '老搭档', 'existing-story')]);
    await mountStoryView(root);
    expect(root.textContent).toContain('本篇由「猫娘小Z」与你同行');
    click('[data-story-book="adventure"]');
    expect(root.querySelector('[data-adventure-resume="existing-adventure"]')).not.toBeNull();
    click('[data-adventure-action="library"]');
    click('[data-story-book="legacy"]');
    expect(root.querySelector('[data-story-resume="existing-story"]')).not.toBeNull();
    expect(window.localStorage.getItem(PREFERENCES_KEY)).toBe(original);
  });

  it('adds the bundled companion to a library containing only an unrelated pet', async () => {
    const preferences = createDefaultPetPreferences();
    preferences.suiteLibrary = { activeSuiteId: 'other', suites: [anotherPet(preferences)] };
    await seedSandboxPreferences(window.localStorage, preferences);
    await mountStoryView(root);
    expect(root.textContent).toContain('本篇由「猫娘小Z」与你同行');
    startJourney(); write('我们看看这里'); send();
    await vi.waitFor(() => expect(root.textContent).toContain('我还在这里'));
    expect(responder.mock.calls[0][0]?.aiPersona?.identity.name).toBe('猫娘小Z');
    expect(readSandboxPreferences(window.localStorage).suiteLibrary).toMatchObject({ activeSuiteId: 'other', suites: [{ id: 'default-suite' }, { id: 'other' }] });
    expect(createAdventureStore(window.localStorage, 'default-suite').read()).toHaveLength(1);
  });

  it('keeps the draft, request and turn persona when the desktop changes during a journey', async () => {
    const preferences = createDefaultPetPreferences();
    const smallZ = preferences.suiteLibrary.suites[0];
    smallZ.id = 'custom-z';
    smallZ.provenance = { type: 'user' };
    preferences.suiteLibrary.activeSuiteId = smallZ.id;
    smallZ.name = '我的小Z';
    smallZ.aiPersona!.identity.name = '小星';
    preferences.suiteLibrary.suites.push(anotherPet(preferences));
    await seedSandboxPreferences(window.localStorage, preferences);
    window.localStorage.setItem('z-pet.story.companion.v1', JSON.stringify({ version: 1, suiteId: smallZ.id, saveSuiteId: smallZ.id }));
    await mountStoryView(root); startJourney(); write('草稿还在');
    preferences.suiteLibrary.activeSuiteId = 'other'; preferencesChanged(preferences);
    await vi.waitFor(() => expect(root.querySelector<HTMLTextAreaElement>('[data-adventure-field="draft"]')?.value).toBe('草稿还在'));
    let release!: () => void;
    let signal!: AbortSignal;
    turn.mockImplementation(async (input) => {
      signal = input.signal;
      await input.createResponder('planner');
      await new Promise<void>((resolve) => { release = resolve; });
      await input.createResponder('companion');
      return reply(input);
    });
    send(); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    smallZ.aiPersona!.identity.name = '下一轮名字'; preferencesChanged(preferences);
    window.dispatchEvent(new Event('focus'));
    expect(signal.aborted).toBe(false);
    release();
    await vi.waitFor(() => expect(root.textContent).toContain('我还在这里'));
    expect(responder.mock.calls.map(([input]) => input?.aiPersona?.identity.name)).toEqual(['小星', '小星']);
    write('继续说说'); send();
    await vi.waitFor(() => expect(responder).toHaveBeenCalledTimes(3)); release();
    await vi.waitFor(() => expect(responder).toHaveBeenCalledTimes(4));
    expect(responder.mock.calls[3][0]?.aiPersona?.identity.name).toBe('下一轮名字');
  });

  it('continues in the same save with default Xiao Z after the participating pet is removed', async () => {
    const preferences = createDefaultPetPreferences();
    preferences.suiteLibrary.suites[0].id = 'custom-z';
    preferences.suiteLibrary.suites[0].provenance = { type: 'user' };
    preferences.suiteLibrary.activeSuiteId = 'custom-z';
    const other = anotherPet(preferences);
    preferences.suiteLibrary.suites.push(other);
    await seedSandboxPreferences(window.localStorage, preferences);
    window.localStorage.setItem('z-pet.story.companion.v1', JSON.stringify({ version: 1, suiteId: 'custom-z', saveSuiteId: 'custom-z' }));
    await mountStoryView(root); startJourney(); write('别弄丢这段旅途');
    const originalId = createAdventureStore(window.localStorage, 'custom-z').read()[0].id;
    preferences.suiteLibrary = { activeSuiteId: other.id, suites: [other] }; preferencesChanged(preferences);
    await vi.waitFor(() => expect(root.textContent).toContain('默认小Z会陪你继续'));
    expect(root.querySelector<HTMLTextAreaElement>('[data-adventure-field="draft"]')?.value).toBe('别弄丢这段旅途');
    send(); await vi.waitFor(() => expect(root.textContent).toContain('我还在这里'));
    expect(createAdventureStore(window.localStorage, 'custom-z').read()[0].id).toBe(originalId);
    expect(responder.mock.calls[0][0]?.aiPersona?.identity.name).toBe('猫娘小Z');
    // The same journey remains reachable after closing and reopening with another pet active.
    window.dispatchEvent(new Event('beforeunload'));
    await mountStoryView(root);
    click('[data-story-book="adventure"]');
    expect(root.querySelector(`[data-adventure-resume="${originalId}"]`)).not.toBeNull();
  });

  it('applies the window theme from bootstrap and stops following it on dispose', async () => {
    const preferences = createDefaultPetPreferences();
    preferences.themePreference = 'dark';
    await seedSandboxPreferences(window.localStorage, preferences);
    await mountStoryView(root);

    expect(document.documentElement.dataset.petTheme).toBe('dark');

    const lightPreferences = readSandboxPreferences(window.localStorage);
    preferencesChanged({ ...lightPreferences, themePreference: 'light' });
    await vi.waitFor(() => {
      expect(document.documentElement.dataset.petTheme).toBe('light');
    });

    // beforeunload 触发窗口 dispose：主题订阅与监听一并停止。
    window.dispatchEvent(new Event('beforeunload'));
    preferencesChanged({ ...lightPreferences, themePreference: 'dark' });
    await flushMicrotasks(4);
    expect(document.documentElement.dataset.petTheme).toBe('light');
    delete document.documentElement.dataset.petTheme;
  });

  it('retains an unsaved story result across desktop switching and allows retrying the save', async () => {
    const preferences = createDefaultPetPreferences(); preferences.suiteLibrary.suites.push(anotherPet(preferences));
    await seedSandboxPreferences(window.localStorage, preferences);
    await mountStoryView(root); startJourney();
    const originalSet = lsStub.setItem.bind(lsStub);
    const failSave = vi.spyOn(lsStub, 'setItem').mockImplementation(((key: string, value: string) => {
      if (key.startsWith('z-pet.story.v2.')) throw new Error('full');
      originalSet(key, value);
    }) as typeof lsStub.setItem);
    write('这轮需要重试保存'); send();
    await vi.waitFor(() => expect(root.querySelector('[data-adventure-action="save"]')).not.toBeNull());
    preferences.suiteLibrary.activeSuiteId = 'other'; preferencesChanged(preferences);
    expect(root.textContent).toContain('我还在这里');
    failSave.mockRestore(); click('[data-adventure-action="save"]');
    const messages = createAdventureStore(window.localStorage, 'default-suite').read()[0].messages;
    expect(messages[messages.length - 1].text).toContain('我还在这里');
    expect(turn).toHaveBeenCalledOnce();
  });
});
