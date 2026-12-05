import { invoke } from '@tauri-apps/api/core';
import { appLocalDataDir } from '@tauri-apps/api/path';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { LogicalSize } from '@tauri-apps/api/dpi';
import { getDefaultAiPersistenceBootstrap } from '/src/ai/ai-persistence-bootstrap';
import { getHostedChatClient } from '/src/chat/hosted-chat';
import { openPetChatWindow, PET_CHAT_LOCATE_MESSAGE_EVENT } from '/src/shell/pet-chat-window';
import { halfReply, imageBase64, mainModel, replyFor, suite, turns, visionModel } from './fixtures.mjs';

const label = getCurrentWebviewWindow().label;
const log = '[data-chat-messages]';
const composer = '[data-chat-input]';
const forkSelector = '[data-chat-fork-message]';
const article = (role, messageId) => `article[data-chat-message="${role}"][data-chat-message-id="${messageId}"]`;
const query = (selector) => document.querySelector(selector);
const activeId = () => query(log)?.dataset.conversationId;
const current = () => getSession(activeId());

function check(condition, label) {
  if (!condition) throw new Error(label);
}
async function until(predicate, label, ms = 30_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await predicate();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  throw new Error('Timed out: ' + label);
}
async function click(selector) {
  const element = await until(() => {
    const node = query(selector);
    return node && !node.disabled && node;
  }, selector);
  element.click();
}
async function type(selector, value) {
  const element = await until(() => query(selector), selector);
  element.value = value;
  element.dispatchEvent(new Event('input', { bubbles: true }));
}
async function control(name, data) {
  const response = await fetch('/fork-qa/' + name, data === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error('Fixture control request failed: ' + name);
  return response.json();
}
const getSession = (sessionId) => invoke('chat_get_session', { input: { sessionId } });
async function settle(sessionId, content, status = 'completed') {
  return until(async () => {
    if (query('[data-chat-stop]')) return;
    const session = await getSession(sessionId);
    const reply = session?.messages.find(message => message.role === 'assistant'
      && message.metadata?.status === status && (content === undefined || message.content === content));
    return reply && query(article('pet', reply.id)) && reply;
  }, `display of ${status} reply ${content ?? ''}`);
}
async function show(sessionId) {
  await getCurrentWebviewWindow().emit(PET_CHAT_LOCATE_MESSAGE_EVENT, { sessionId });
  await until(() => activeId() === sessionId && query(composer), 'session opened');
}
async function send(text) {
  await type(composer, text);
  query(composer).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await until(() => {
    const alert = [...document.querySelectorAll('.pet-chat-history-notice')].find(row => row.textContent.includes('消息尚未'));
    if (alert) throw new Error(alert.textContent);
    return query(composer)?.value === '' || query('[data-chat-stop]');
  }, 'submit ' + text, 7000);
}
async function newSession() {
  const previous = activeId();
  await click('[data-chat-titlebar-new-session]');
  return until(() => activeId() && activeId() !== previous && activeId(), 'new session');
}
const forkInput = (sessionId, attemptId, requestId, suiteId = suite) => ({ input: { sessionId, attemptId, requestId, suiteId } });
const hostedFork = (sessionId, attemptId, requestId, suiteId) =>
  invoke('fork_hosted_chat_session', forkInput(sessionId, attemptId, requestId, suiteId));
async function reject(operation, pattern, label) {
  try {
    await operation;
  } catch (error) {
    check(pattern.test(String(error)), label + ': ' + String(error));
    return;
  }
  throw new Error('Unexpected success: ' + label);
}
function assertNoFork(role, id, label) {
  check(!query(article(role, id) + ' ' + forkSelector), label);
}
async function forkWithUi(sessionId, reply) {
  const action = article('pet', reply.id) + ' ' + forkSelector;
  await until(() => query(action)?.getAttribute('aria-label') === '从这里创建分支', 'completed reply has labeled fork action');
  const source = await getSession(sessionId);
  await click(action);
  const branchId = await until(() => activeId() && activeId() !== sessionId && activeId(), 'created fork selected');
  await until(() => query(composer)?.value === '' && document.activeElement === query(composer), 'empty focused fork composer');
  const branch = await getSession(branchId);
  check(branch.suiteId === source.suiteId && branch.modelSelection?.configurationId === source.modelSelection?.configurationId
    && branch.modelSelection?.modelId === mainModel, 'suite, connection and model inherited');
  check(branch.forkedFrom?.sessionId === sessionId && branch.forkedFrom?.messageId === reply.id, 'direct fork point preserved');
  return branch;
}
async function addImage() {
  const input = await until(() => query('[data-chat-attachment-input]'), 'image picker input');
  const bytes = Uint8Array.from(atob(imageBase64), char => char.charCodeAt(0));
  const files = new DataTransfer();
  files.items.add(new File([bytes], 'fork-fixture.png', { type: 'image/png' }));
  input.files = files.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => query('[data-chat-attachment-drafts] img'), 'selected image in the production composer');
}
async function ensureSettled(client, sessionId, attemptId, state = 'succeeded') {
  return until(async () => (await client.list(suite, sessionId)).turns.find(turn =>
    turn.target.attemptId === attemptId && turn.state === state && !turn.projectionPending), 'host state ' + state);
}
async function imageVisible() {
  await until(() => query('[data-chat-message-attachments] img')?.naturalWidth === 1, 'one-pixel fork image loaded in WebView');
}
async function toolkitFacts() {
  const { tasks } = await invoke('assistant_snapshot', { suiteId: suite });
  return tasks.reduce((sum, task) => sum + task.operations.length, 0);
}
function firstUser(session) {
  return session.messages.find(row => row.role === 'user');
}

async function seed(client) {
  await until(() => query(composer) && !query(composer).readOnly && !query(composer).disabled
    && query('[data-chat-model-label]')?.textContent.includes(mainModel), 'configured composer ready');
  const sessionId = activeId();
  await send(turns.source);
  const a = await settle(sessionId, turns.a);
  await ensureSettled(client, sessionId, a.id);
  const user = firstUser(await getSession(sessionId));
  assertNoFork('user', user.id, 'first user message exposes no fork');
  check(query(article('pet', a.id) + ' ' + forkSelector), 'first completed reply is eligible');
  await click(article('user', user.id) + ' [data-chat-edit-message]');
  check(!query('[data-chat-message-editor] [data-chat-edit-fork]'), 'editor has no fork operation');
  await click('[data-chat-edit-cancel]');

  await click(article('pet', a.id) + ' [data-chat-regenerate-message]');
  if (query('[data-chat-regenerate-confirm]')) await click('[data-chat-regenerate-confirm]');
  const b = await settle(sessionId, turns.b);
  await ensureSettled(client, sessionId, b.id);
  await send(turns.oldTail);
  await settle(sessionId, replyFor(turns.oldTail));
  const oldUser = (await getSession(sessionId)).messages.find(row => row.content === turns.oldTail);
  assertNoFork('user', oldUser.id, 'subsequent user message exposes no fork');
  await click(article('user', oldUser.id) + ' [data-chat-edit-message]');
  await type('[data-chat-edit-input]', turns.newTail);
  await click('[data-chat-edit-save]');
  await settle(sessionId, replyFor(turns.newTail));
  check(activeId() === sessionId, 'edit resend keeps original conversation');

  await send(turns.stop);
  const running = await until(() => (query(log)?.textContent.includes(halfReply(turns.stop)) && query('[data-chat-stop]')), 'streamed half reply');
  check(running && ![...document.querySelectorAll('article[data-chat-message="pet"]')].some(node =>
    node.textContent.includes(halfReply(turns.stop)) && node.querySelector(forkSelector)), 'no fork on streaming reply');
  await reject(hostedFork(sessionId, a.id, crypto.randomUUID()), /active|busy|running/, 'active source refuses fork');
  await click('[data-chat-stop]');
  const stopped = await settle(sessionId, undefined, 'cancelled');
  assertNoFork('pet', stopped.id, 'no fork on stopped reply');

  await send(turns.failure);
  const failed = await settle(sessionId, undefined, 'failed');
  assertNoFork('pet', failed.id, 'no fork on failed reply');

  const imageSession = await newSession();
  await addImage();
  await send(turns.image);
  const imageReply = await settle(imageSession, replyFor(turns.image));
  await ensureSettled(client, imageSession, imageReply.id);
  const attachment = firstUser(await getSession(imageSession)).attachments[0];
  check(attachment?.mediaType === 'image/png', 'source image stored');
  await show(sessionId);
  await send(turns.interruption);
  await until(() => query(log)?.textContent.includes(halfReply(turns.interruption)), 'half reply before forced exit');
  const interrupted = await until(async () => (await client.list(suite, sessionId)).turns.find(turn =>
    turn.message === turns.interruption && turn.state === 'running'), 'running turn before forced exit');
  await control('kill', { source: { sessionId, a: a.id, b: b.id, failed: failed.id, interrupted: interrupted.target.attemptId },
    originalImage: { sessionId: imageSession, attemptId: imageReply.id, attachment } });
}
async function create(state) {
  const { source, originalImage } = state;
  const before = await toolkitFacts();
  const revision = await current();
  await reject(invoke('chat_fork_session', { input: {
    sessionId: source.sessionId, messageId: source.b, expectedHistoryRevision: revision.historyRevision,
    expectedMessageIds: revision.messages.map(message => message.id),
  } }), /hosted-conversation-write-required/, 'legacy writer guard');
  await reject(hostedFork(source.sessionId, source.b, crypto.randomUUID(), 'other-suite'), /suite|not-found/, 'foreign suite');
  await reject(hostedFork(originalImage.sessionId, source.b, crypto.randomUUID()), /hosted-fork-reply-unavailable/, 'foreign conversation attempt');
  await reject(hostedFork(source.sessionId, source.failed, crypto.randomUUID()), /succeeded|completed|eligible|attempt|reply/, 'failed attempt');
  const a = await hostedFork(source.sessionId, source.a, crypto.randomUUID());
  const b = await forkWithUi(source.sessionId, { id: source.b });
  await show(a.id);
  const fromA = await current();
  check(fromA.messages.length === 2 && fromA.messages[1].content === turns.a, 'A branch uses original reply');
  const second = await forkWithUi(a.id, fromA.messages[1]);
  await show(originalImage.sessionId);
  const image = await forkWithUi(originalImage.sessionId, { id: originalImage.attemptId });
  const attachment = firstUser(image).attachments[0];
  check(attachment.id !== originalImage.attachment.id && attachment.storageRef !== originalImage.attachment.storageRef, 'fork has an independent attachment identity');
  await imageVisible();
  const viewports = await viewportFacts();
  check(await toolkitFacts() === before, 'creating forks never touches the tool surface');
  await control('done', { created: { a: a.id, b: b.id, second: second.id, image: image.id, attachment }, createToolOperations: 0, viewports });
}
async function viewportFacts() {
  const window = getCurrentWindow();
  await window.setMinSize(new LogicalSize(500, 400));
  await window.setMaxSize(new LogicalSize(1200, 900));
  const results = [];
  for (const [width, height] of [[1100, 760], [820, 620], [560, 420]]) {
    await window.setSize(new LogicalSize(width, height));
    await until(() => innerWidth === width && innerHeight === height, 'viewport resized');
    const box = query(log);
    const action = query(forkSelector);
    action.focus();
    const rect = action.getBoundingClientRect();
    check(document.activeElement === action && rect.left >= 0 && rect.right <= innerWidth
      && box.scrollWidth === box.clientWidth && document.documentElement.scrollWidth <= innerWidth,
    'fork action focus and viewport sizing');
    results.push({ width, height, dpr: devicePixelRatio, messageWidth: box.clientWidth });
  }
  return results;
}
async function rebuild(state) {
  const { source, created } = state;
  const before = await toolkitFacts();
  for (const [id, answer, originalAttempt] of [[created.a, turns.a, source.a], [created.b, turns.b, source.b], [created.second, turns.a, source.a]]) {
    await show(id);
    const reply = await settle(id, answer);
    const session = await getSession(id);
    check(session.messages.length === 2 && reply.origin?.sessionId === source.sessionId && reply.origin?.messageId === originalAttempt,
      'rebuilt reply retains its first origin');
    const originalUser = firstUser(await getSession(source.sessionId));
    const user = firstUser(session);
    check(user.origin?.sessionId === source.sessionId && user.origin?.messageId === originalUser.id && user.createdAt === originalUser.createdAt,
      'rebuilt user retains its first origin and timestamp');
    if (id !== created.b) {
      await until(() => query(log)?.textContent.includes('来源对话的工作记录'), 'original work available in rebuilt branch');
    }
    assertNoFork('pet', reply.id, 'rollback hides fork action on copied completed reply');
  }
  const hits = await invoke('chat_search_messages', { input: { suiteId: suite, query: turns.a, limit: 30, offset: 0 } });
  check(hits.length === 1 && hits[0].sessionId === source.sessionId && hits[0].message.id === source.a, 'search finds only the original');
  await show(created.image);
  await imageVisible();
  check(await toolkitFacts() === before, 'cold open and projection rebuild never execute tools');
  await show(created.a);
  await send(turns.continueA);
  await settle(created.a, replyFor(turns.continueA));
  await show(created.b);
  await send(turns.continueB);
  await settle(created.b, replyFor(turns.continueB));
  const originalId = state.originalImage.sessionId;
  const row = await until(() => query(`[data-chat-session-row][data-chat-session-id="${originalId}"]`), 'original image session row');
  row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 140 }));
  await click('[data-chat-session-delete]');
  await click('[data-chat-delete-confirm]');
  await until(async () => !query('[data-chat-delete-dialog]') && await getSession(originalId) === null, 'source image conversation deleted');
  await control('done', { rebuilt: 4, reopenedToolOperations: 0, searchHits: hits.length });
}
async function imageFollowUp(state) {
  const id = state.created.image;
  check(await getSession(state.originalImage.sessionId) === null, 'image source absent after deletion');
  await imageVisible();
  await send(turns.imageFollowUp);
  await settle(id, replyFor(turns.imageFollowUp));
  await control('done', { imageReadableAfterSourceDeletion: true });
}
async function crash(state, checkpoint) {
  const source = state.crashSource;
  await control('crashing', {});
  await hostedFork(source.sessionId, source.attemptId, 'fork-crash-' + checkpoint);
  throw new Error('Checkpoint returned instead of exiting: ' + checkpoint);
}
async function resumeCrash(state, checkpoint) {
  const source = state.crashSource;
  const requestId = 'fork-crash-' + checkpoint;
  const fork = await hostedFork(source.sessionId, source.attemptId, requestId);
  const replay = await hostedFork(source.sessionId, source.attemptId, requestId);
  check(replay.id === fork.id, 'same request returns same branch');
  await show(fork.id);
  await settle(fork.id, replyFor(turns.image));
  await imageVisible();
  const receipt = { checkpoint, id: fork.id, attachment: firstUser(await current()).attachments[0] };
  if (checkpoint === 'before-receipt') {
    await show(source.sessionId);
    const another = await forkWithUi(source.sessionId, { id: source.attemptId });
    check(another.id !== fork.id, 'new UI action creates independent fork');
    receipt.another = { id: another.id, attachment: firstUser(another).attachments[0] };
  }
  await control('done', { resumed: receipt });
}
async function legacy() {
  await newSession();
  const id = activeId();
  await send(turns.legacy);
  const reply = await settle(id, replyFor(turns.legacy));
  assertNoFork('user', firstUser(await current()).id, 'legacy user exposes no fork');
  const branch = await forkWithUi(id, reply);
  await send(turns.legacyFollowUp);
  await settle(branch.id, replyFor(turns.legacyFollowUp));
  await control('done', { legacyContinued: true });
}
async function configure(origin) {
  const persistence = await getDefaultAiPersistenceBootstrap().whenSettled();
  check(persistence.status === 'ready', 'AI settings initialized');
  const ai = persistence.aiSettingsStore;
  const configuration = ai.saveConfiguration({
    providerId: 'openai-compatible', servicePresetId: 'custom-openai-compatible', serviceName: 'Fork QA',
    modelId: mainModel, modelIds: [mainModel, visionModel], apiFormat: 'openai-chat-completions',
    baseURL: origin + '/v1', authPolicy: 'required',
    models: [mainModel, visionModel].map(id => ({
      id, added: true, enabled: true, source: 'manual', supportsToolCalls: true, supportsVision: id === visionModel,
    })),
  });
  await persistence.aiCredentialStore.setCredential(configuration.credentialRef, 'synthetic-fork-fixture-token');
  ai.setDefaultChatModel({ configurationId: configuration.id, modelId: mainModel });
  ai.setImageUnderstandingModel({ configurationId: configuration.id, modelId: visionModel });
  ai.setTitleTaskModel(null);
  await ai.flush();
  return configuration.id;
}
async function run() {
  if (!('__TAURI_INTERNALS__' in window) || !['main', 'pet-chat'].includes(label)) return;
  check((await appLocalDataDir()).includes('com.qzq.zpet.fork-e2e-'), 'isolated identifier required');
  const { stage, state, origin, checkpoint } = await control('stage');
  if (label === 'main') {
    if (stage === 'seed') await configure(origin);
    const sessionId = {
      recovered: state.source?.sessionId,
      create: state.source?.sessionId,
      rebuild: state.created?.a,
      'image-follow-up': state.created?.image,
      crash: state.crashSource?.sessionId,
      'resume-crash': state.crashSource?.sessionId,
    }[stage];
    await openPetChatWindow({
      ...(sessionId ? { focusTarget: { sessionId } } : {}),
    });
    await control('ready', {});
    return;
  }
  await until(async () => (await control('ready')).ready, 'window handoff ready');
  await until(async () => activeId() && query(composer) && activeId() === await invoke('chat_get_active_session_id'),
    'production chat persisted');
  await new Promise(resolve => setTimeout(resolve, 1200));
  const client = await getHostedChatClient();
  check(Boolean(client) === (stage !== 'legacy'), 'requested runtime mode enabled');
  if (stage === 'seed') await seed(client);
  if (stage === 'recovered') {
    const { sessionId, interrupted } = state.source;
    await ensureSettled(client, sessionId, interrupted, 'interrupted');
    await until(() => query(article('pet', interrupted)), 'interrupted reply restored');
    assertNoFork('pet', interrupted, 'no fork on interrupted reply');
    await control('done', { interruptedVisible: true });
  }
  if (stage === 'create') await create(state);
  if (stage === 'rebuild') await rebuild(state);
  if (stage === 'image-follow-up') await imageFollowUp(state);
  if (stage === 'seed-crash') {
    const sessionId = await newSession();
    await addImage();
    await send(turns.image);
    const reply = await settle(sessionId, replyFor(turns.image));
    await ensureSettled(client, sessionId, reply.id);
    await control('done', { crashSource: { sessionId, attemptId: reply.id, attachment: firstUser(await current()).attachments[0] } });
  }
  if (stage === 'crash') await crash(state, checkpoint);
  if (stage === 'resume-crash') await resumeCrash(state, checkpoint);
  if (stage === 'legacy') await legacy();
}
void run().catch(error => control('error', { label, message: error instanceof Error ? error.message + '\n' + error.stack : String(error) }));
