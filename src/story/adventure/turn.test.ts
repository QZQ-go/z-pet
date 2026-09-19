import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiChatEvent } from '../../ai/ai-chat-events';
import type { PetChatResponderInput } from '../../chat/pet-chat-reply-controller';
import type { AdventurePurpose, AdventureResolution, AdventureWorld } from './types';
import { getAdventureContext, resolveAdventureAction } from './world';
import { AdventureTurnError, parseAdventurePlannerResponse, runAdventureTurn, type AdventureTurnInput } from './turn';

vi.mock('./world', async (importOriginal) => ({
  ...await importOriginal<typeof import('./world')>(),
  getAdventureContext: vi.fn(),
  resolveAdventureAction: vi.fn(),
}));

const PUBLIC_CONTEXT = '当前位置：风铃广场。你是屏幕另一侧的搭档，小Z身上有三枚铜币。旅店inn亮着灯。';
const PRIVATE_MOTIVE = 'PRIVATE_INNKEEPER_MOTIVE_NOT_REVEALED';
const makeWorld = (): AdventureWorld => ({ version: 2, storyId: 'windbell-first-light', location: 'square', coins: 3,
  inventory: [], knownFactIds: [], visited: ['square'], flags: [], actionHistory: [], phase: 'dusk' });
const started = (request: PetChatResponderInput, suiteId = 'suite') => ({ type: 'chat-started' as const,
  conversationId: request.conversationId!, messageId: request.messageId!, suiteId, providerId: 'openai', modelId: 'fixture' });
const delta = (request: PetChatResponderInput, text: string) => ({ type: 'chat-text-delta' as const,
  conversationId: request.conversationId!, messageId: request.messageId!, delta: text });
const completed = (request: PetChatResponderInput) => ({ type: 'chat-completed' as const,
  conversationId: request.conversationId!, messageId: request.messageId! });

type Captured = { purpose: AdventurePurpose; request: PetChatResponderInput };
function setup(plan = '{"kind":"chat"}', resolution?: Partial<AdventureResolution>) {
  const world = makeWorld();
  const requests: Captured[] = [];
  vi.mocked(getAdventureContext).mockReturnValue(PUBLIC_CONTEXT);
  vi.mocked(resolveAdventureAction).mockImplementation((_world, action) => ({
    world, accepted: true, changed: false, observation: '', ...resolution,
    ...(action.kind === 'chat' ? { world, observation: '', npc: undefined, changed: false } : {}),
  }));
  const outputs: Record<AdventurePurpose, string> = {
    planner: plan,
    world: '老板把价目牌推近了些：“住一晚五枚，不过可以帮忙换住宿。”',
    companion: '我们先看看告示吧。我想知道需要帮什么忙，再决定要不要接。',
  };
  const input: AdventureTurnInput = {
    world, messages: [], input: '你觉得下一步怎么做？', address: '搭档', runId: 'run', suiteId: 'suite',
    signal: new AbortController().signal,
    createResponder: async (purpose = 'companion') => async function* (request) {
      requests.push({ purpose, request });
      yield started(request); yield delta(request, outputs[purpose]); yield completed(request);
    },
  };
  return { input, requests, outputs, world };
}

beforeEach(() => vi.clearAllMocks());

describe('adventure model orchestration', () => {
  it('stages an old one-step ending plan, permits a later farewell, and keeps short rest reversible', async () => {
    const real = await vi.importActual<typeof import('./world')>('./world');
    const { input, outputs } = setup('{"kind":"rest","target":"lodging"}');
    vi.mocked(getAdventureContext).mockImplementation(real.getAdventureContext);
    vi.mocked(resolveAdventureAction).mockImplementation(real.resolveAdventureAction);
    input.world = real.resolveAdventureAction(real.createAdventureWorld(), { kind: 'travel', target: 'inn' }).world;
    input.world = real.resolveAdventureAction(input.world, { kind: 'help', target: 'innkeeper' }).world;
    input.input = '好，床铺歇歇吧～';
    const rested = await runAdventureTurn(input);
    expect(rested.world.ending).toBeUndefined();
    expect(rested.world.flags).toContain('taking-break');
    input.world = rested.world;
    outputs.planner = '{"kind":"finish-night","target":"lodging"}';
    input.input = '今晚就睡了';
    const prepared = await runAdventureTurn(input);
    expect(prepared.action.kind).toBe('prepare-night');
    expect(prepared.world.flags).toContain('night-prepared');
    expect(prepared.world.ending).toBeUndefined();
    input.world = prepared.world;
    input.input = '晚安，结束这一夜吧';
    const ended = await runAdventureTurn(input);
    expect(ended.world.ending?.id).toBe('quiet-night');
  });

  it('sends no undiscovered names or legacy leaks on arrival, then introduces only the person actually addressed', async () => {
    const real = await vi.importActual<typeof import('./world')>('./world');
    const { input, requests, outputs } = setup('{"kind":"travel","target":"landing"}');
    vi.mocked(getAdventureContext).mockImplementation(real.getAdventureContext);
    vi.mocked(resolveAdventureAction).mockImplementation(real.resolveAdventureAction);
    input.world = real.createAdventureWorld();
    input.input = '沿坡道去河岸看看';
    const arrived = await runAdventureTurn(input);
    expect(JSON.stringify(requests)).not.toMatch(/阿澈|岚姨|麦叔|见习引航员|第一次独立|怕求助/);
    expect(JSON.stringify(arrived.messages)).not.toContain('阿澈');

    requests.length = 0;
    input.world = arrived.world;
    input.messages = [{ id: 'legacy', role: 'assistant', kind: 'dialogue', text: '阿澈就在岸灯旁，听镇上人说他第一次值班。' }];
    input.input = '你怎么知道他的名字？'; outputs.planner = '{"kind":"chat"}';
    await runAdventureTurn(input);
    expect(JSON.stringify(requests)).not.toMatch(/阿澈|听镇上人说他第一次值班/);
    expect(input.world.knownFactIds).not.toContain('ferrykeeper-introduced');

    requests.length = 0;
    input.input = '过去打个招呼，问他叫什么';
    outputs.planner = '{"kind":"talk","target":"ferrykeeper","topic":"about"}';
    outputs.world = '“我叫阿澈，是这里的见习引航员。”';
    const greeted = await runAdventureTurn(input);
    expect(greeted.world.knownFactIds).toContain('ferrykeeper-introduced');
    expect(greeted.world.knownFactIds).not.toContain('welcome-purpose');
    expect(JSON.stringify(requests.find((entry) => entry.purpose === 'world'))).toContain('我叫阿澈');
    expect(JSON.stringify(requests)).not.toMatch(/岚姨|麦叔|第一次独立|怕求助/);
  });

  it('executes a typed progression control without asking a model to reinterpret it', async () => {
    const { input, requests } = setup('invalid planner response', { observation: '阿澈已经回来了。' });
    input.action = { kind: 'wait', target: 'ferrykeeper-return' };
    input.input = '等阿澈回来';
    const result = await runAdventureTurn(input);
    expect(requests.map((entry) => entry.purpose)).toEqual(['companion']);
    expect(resolveAdventureAction).toHaveBeenCalledWith(input.world, input.action);
    expect(result.action).toEqual(input.action);
  });

  it('returns the rule refusal directly even when a companion would claim sleep succeeded', async () => {
    const { input, requests, outputs, world } = setup('{"kind":"rest"}', {
      accepted: false, observation: '小Z仍在渡口，可以先回留灯旅店再休息。',
    });
    outputs.companion = '我已经钻进被窝睡着了，明天见！';
    const result = await runAdventureTurn({ ...input, input: '睡吧' });
    expect(requests.map((entry) => entry.purpose)).toEqual(['planner']);
    expect(result.world).toBe(world);
    expect(result.messages[result.messages.length - 1]?.text).toContain('仍在渡口');
    expect(JSON.stringify(result.messages)).not.toContain('被窝');
  });

  it('keeps advice as a dialogue-only turn, with no new observation or mutation', async () => {
    const { input, requests, world } = setup();
    const before = JSON.stringify(world);
    const result = await runAdventureTurn(input);
    expect(requests.map((entry) => entry.purpose)).toEqual(['planner', 'companion']);
    expect(result.action).toEqual({ kind: 'chat' });
    expect(result.world).toBe(world);
    expect(JSON.stringify(world)).toBe(before);
    expect(result.messages).toEqual([expect.objectContaining({ kind: 'dialogue', speaker: '小Z' })]);
    expect(requests[0].request.messages[0].content).toContain('不要把“你觉得要不要去旅店”当成“去旅店”');
  });

  it('uses public context for intent and a separate scoped private NPC request', async () => {
    const provisional = { ...makeWorld(), location: 'inn' as const, knownFactIds: ['room-price'] };
    const { input, requests } = setup('{"kind":"talk","target":"innkeeper","topic":"住宿","approach":"提出帮忙换住宿"}', {
      world: provisional, changed: true, observation: '老板说一晚五枚铜币，可以帮忙换住处。',
      npc: { id: 'innkeeper', name: '老板娘', context: PRIVATE_MOTIVE, allowedFacts: ['一晚五枚铜币', '可以帮忙换住处'] },
    });
    input.input = '问问老板能不能帮忙换住宿';
    const feedback: AiChatEvent[] = [];
    const visible: string[] = [];
    input.onFeedback = (event) => feedback.push(event);
    input.onText = (text) => visible.push(text);
    const result = await runAdventureTurn(input);
    expect(requests.map((entry) => entry.purpose)).toEqual(['planner', 'world', 'companion']);
    expect(JSON.stringify(requests[0].request.messages)).toContain(PUBLIC_CONTEXT);
    expect(JSON.stringify(requests[0].request.messages)).not.toContain(PRIVATE_MOTIVE);
    expect(JSON.stringify(requests[1].request.messages)).toContain(PRIVATE_MOTIVE);
    expect(JSON.stringify(requests[2].request.messages)).not.toContain(PRIVATE_MOTIVE);
    expect(JSON.stringify(requests[2].request.messages)).toContain('老板把价目牌');
    expect(result.messages.map((message) => message.kind)).toEqual(['observation', 'npc', 'dialogue']);
    expect(result.world).toBe(provisional);
    expect(feedback.filter((event) => event.type === 'chat-text-delta')).toHaveLength(1);
    expect(JSON.stringify(feedback)).not.toContain('"kind":"talk"');
    expect(JSON.stringify(feedback)).not.toContain(PRIVATE_MOTIVE);
    expect(visible).toEqual(['我们先看看告示吧。我想知道需要帮什么忙，再决定要不要接。']);
  });

  it('does not repeat a user message already present at the end of history', async () => {
    const { input, requests } = setup();
    input.messages = [{ id: 'user', role: 'user', kind: 'dialogue', text: input.input }];
    await runAdventureTurn(input);
    for (const entry of requests) expect(entry.request.messages.filter((message) => message.role === 'user')).toHaveLength(1);
  });

  it.each(['planner', 'world', 'companion'] as const)('does not return provisional state when %s fails', async (failedPurpose) => {
    const provisional = { ...makeWorld(), coins: 0 };
    const { input, world } = setup('{"kind":"talk","target":"innkeeper"}', {
      world: provisional, changed: true, observation: '一次交谈',
      npc: { id: 'innkeeper', name: '老板', context: PRIVATE_MOTIVE, allowedFacts: [] },
    });
    const before = JSON.stringify(world);
    const factory = input.createResponder;
    input.createResponder = async (purpose) => purpose !== failedPurpose ? factory(purpose) : async function* (request) {
      yield started(request);
      yield delta(request, '未完成');
      yield { type: 'chat-failed', conversationId: request.conversationId!, messageId: request.messageId!, error: 'provider-unavailable', recoverable: true };
    };
    await expect(runAdventureTurn(input)).rejects.toMatchObject({ code: `adventure-${failedPurpose}-failed` });
    expect(JSON.stringify(world)).toBe(before);
  });

  it('aborts between phases without committing the planned action', async () => {
    const { input, requests, world } = setup('{"kind":"travel","target":"inn"}', {
      world: { ...makeWorld(), location: 'inn' }, changed: true, observation: '抵达旅店。',
    });
    const controller = new AbortController(); input.signal = controller.signal;
    input.onPhase = (purpose) => { if (purpose === 'companion') controller.abort(); };
    await expect(runAdventureTurn(input)).rejects.toMatchObject({ name: 'AbortError' });
    expect(requests).toHaveLength(1);
    expect(world.location).toBe('square');
  });

  it('cancels an uncooperative stage without waiting for its next token', async () => {
    const { input } = setup();
    const controller = new AbortController(); input.signal = controller.signal;
    input.createResponder = async () => async function* (request) {
      yield started(request);
      queueMicrotask(() => controller.abort());
      await new Promise<void>(() => {});
    };
    await expect(runAdventureTurn(input)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('cancels while the responder factory is still loading', async () => {
    const { input } = setup();
    const controller = new AbortController(); input.signal = controller.signal;
    input.createResponder = () => {
      queueMicrotask(() => controller.abort());
      return new Promise(() => {});
    };
    await expect(runAdventureTurn(input)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('keeps raw setup/provider errors out of the public error', async () => {
    const { input } = setup();
    input.createResponder = async () => { throw new Error('PRIVATE_PROVIDER_RESPONSE'); };
    try { await runAdventureTurn(input); throw new Error('unexpected success'); }
    catch (error) {
      expect(error).toBeInstanceOf(AdventureTurnError);
      expect((error as AdventureTurnError).publicMessage).not.toContain('PRIVATE_PROVIDER_RESPONSE');
    }
  });

  it('rejects malformed JSON and illegal action patches before world resolution', async () => {
    for (const plan of ['好的，{"kind":"chat"}', '{"kind":"grant","coins":999}', '{"kind":"chat","ending":"win"}']) {
      const { input, requests } = setup(plan);
      await expect(runAdventureTurn(input)).rejects.toBeInstanceOf(AdventureTurnError);
      expect(requests).toHaveLength(2);
    }
    expect(resolveAdventureAction).not.toHaveBeenCalled();
  });

  it('explains a well-shaped unavailable action without changing the world or forcing a retry', async () => {
    const { input, requests } = setup('{"kind":"travel","target":"secret-room"}');
    vi.mocked(resolveAdventureAction).mockReturnValue({ world: input.world, accepted: false, changed: false, observation: '未知目标' });
    const result = await runAdventureTurn(input);
    expect(result.world).toBe(input.world);
    expect(result.messages[0]).toMatchObject({ kind: 'observation', text: '未知目标' });
    expect(requests).toHaveLength(1);
    expect(result.messages[1].text).toContain('还没有完成');
    expect(result.messages[1].text).toContain('未知目标');
  });

  it('ignores mismatched conversation, message and suite events, and ignores events after completion', async () => {
    const { input } = setup();
    input.createResponder = async (purpose = 'companion') => async function* (request) {
      yield started(request, 'other-suite');
      yield delta(request, 'UNOWNED');
      yield started(request);
      yield { ...delta(request, 'WRONG-CONVERSATION'), conversationId: 'elsewhere' };
      yield { ...delta(request, 'WRONG-MESSAGE'), messageId: 'earlier-phase' };
      yield { ...completed(request), messageId: 'earlier-phase' };
      yield delta(request, purpose === 'planner' ? '{"kind":"chat"}' : '一起商量吧。');
      yield completed(request);
      yield delta(request, 'LATE');
    };
    const result = await runAdventureTurn(input);
    expect(result.messages[0].text).toBe('一起商量吧。');
  });

  it('requires a matching start and terminal event', async () => {
    const { input } = setup();
    input.createResponder = async () => async function* (request) {
      yield delta(request, '{"kind":"chat"}'); yield completed(request);
    };
    await expect(runAdventureTurn(input)).rejects.toMatchObject({ code: 'adventure-planner-incomplete' });
  });

  it('repairs malformed planner formatting once without showing it or changing state', async () => {
    const { input, outputs, world } = setup();
    let plannerCalls = 0;
    input.createResponder = async (purpose = 'companion') => async function* (request) {
      yield started(request);
      yield delta(request, purpose === 'planner' && ++plannerCalls === 1 ? '我觉得先看看。' : outputs[purpose]);
      yield completed(request);
    };
    const result = await runAdventureTurn(input);
    expect(plannerCalls).toBe(2);
    expect(result.world).toBe(world);
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].kind).toBe('dialogue');
  });

  it('does not accumulate companion speaker labels in history or streamed text', async () => {
    const { input, requests, outputs } = setup();
    input.messages = [{ id: 'previous', role: 'assistant', kind: 'dialogue', speaker: '小Z', text: '小Z：小Z：我听着呢。' }];
    outputs.companion = '小Z：小Z：那我们慢慢来。';
    const visible: string[] = []; input.onText = (text) => visible.push(text);
    const result = await runAdventureTurn(input);
    expect(JSON.stringify(requests[1].request.messages)).not.toContain('小Z：小Z：我听着呢');
    expect(visible).toEqual(['那我们慢慢来。']);
    expect(result.messages[0].text).toBe('那我们慢慢来。');
  });
});

describe('planner JSON boundary', () => {
  it('accepts a single fenced JSON intent and bounded freeform approach', () => {
    expect(parseAdventurePlannerResponse('```json\n{"kind":"help","approach":"先问问需要什么"}\n```')).toEqual({ kind: 'help', approach: '先问问需要什么' });
  });
  it.each(['[]', 'null', '{"kind":"CHAT"}', '{"kind":"chat","target":12}', '{"kind":"chat","approach":"' + 'a'.repeat(601) + '"}'])('rejects invalid action %s', (value) => {
    expect(() => parseAdventurePlannerResponse(value)).toThrow(AdventureTurnError);
  });
});
