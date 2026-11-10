import { expect, it, vi } from 'vitest';
import { isAuthoringReplyComplete, prepareGeneratedAuthoringSession, readAuthoringUiSession } from './e2e-authoring-chat';
import type { ConversationMessage, ConversationMessageStatus, ConversationSession } from '../chat/conversation-store';

const request = { role: 'user' as const, content: 'current request' };
const reply = (content: string, status: ConversationMessageStatus) => ({ role: 'assistant' as const, content, metadata: { status } });

it('requires the current turn to complete with the exact expected reply', () => {
  expect(isAuthoringReplyComplete(undefined, request.content, 'expected')).toBe(false);
  expect(isAuthoringReplyComplete([request], request.content, 'expected')).toBe(false);
  expect(isAuthoringReplyComplete([request, reply('expected', 'streaming')], request.content, 'expected')).toBe(false);
  expect(isAuthoringReplyComplete([request, reply('expected', 'completed')], request.content, 'expected')).toBe(true);
  expect(isAuthoringReplyComplete([request, reply('expected', 'completed'), { role: 'user', content: 'next request' }], request.content, 'expected')).toBe(false);
});

it('fails immediately on a completed failure reply without exposing its body', () => {
  expect(() => isAuthoringReplyComplete([request, reply('native failure with private details', 'completed')], request.content, 'expected'))
    .toThrow(/^authoring-unexpected-final-reply$/);
});

it.each(['failed', 'cancelled', 'interrupted'] as const)('fails immediately when the current reply is %s', (status) => {
  expect(() => isAuthoringReplyComplete([request, reply('private details', status)], request.content, 'expected'))
    .toThrow(`authoring-chat-${status}`);
  expect(isAuthoringReplyComplete([reply('private details', status), request], request.content, 'expected')).toBe(false);
});

const session = (id: string, role?: ConversationMessage['role']): ConversationSession => ({
  id, title: 'acceptance', titleSource: 'default', createdAt: '', updatedAt: '',
  modelSelection: { configurationId: 'test', modelId: 'test' },
  messages: role ? [{ id: 'message', sessionId: id, role, content: '', includeInAiHistory: true, createdAt: '' }] : [],
});

it('reuses an empty UI draft without requiring its SQLite record', async () => {
  const create = vi.fn();
  const read = vi.fn(() => 'same-draft');
  expect(await prepareGeneratedAuthoringSession('same-draft', false, create, read)).toBe('same-draft');
  expect(create).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it('waits for the UI session switch without requiring the new draft to persist first', async () => {
  let id = 'history';
  const create = vi.fn(() => { id = 'new-draft'; });
  const read = vi.fn(() => id);
  expect(await prepareGeneratedAuthoringSession(id, true, create, read)).toBe('new-draft');
  expect(create).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledOnce();
});

it('reads only the mounted UI session and preserves an unpersisted draft as missing', async () => {
  const current = session('current-ui', 'user');
  const read = vi.fn(async (id: string) => id === current.id ? current : session('stale-global', 'assistant'));
  expect(await readAuthoringUiSession(() => current.id, read)).toBe(current);
  expect(read).toHaveBeenCalledWith('current-ui');
  expect(await readAuthoringUiSession(() => 'unpersisted-draft', async () => undefined)).toBeUndefined();
});

it('discards a persisted session that resolves after the UI switches pets', async () => {
  let id = 'prior-pet';
  const read = vi.fn(async (requested: string) => { id = 'current-pet'; return session(requested, 'user'); });
  expect(await readAuthoringUiSession(() => id, read)).toBeUndefined();
  expect(read).toHaveBeenCalledWith('prior-pet');
});
