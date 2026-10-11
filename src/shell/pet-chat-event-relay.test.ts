import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invoke, listen, recordDiagnostic } = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn(), recordDiagnostic: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen }));
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: () => ({ label: 'main' }) }));
vi.mock('../diagnostics/local-diagnostic-producer', () => ({ recordRendererDiagnostic: recordDiagnostic }));

describe('native chat event relay', () => {
  beforeEach(() => { vi.resetModules(); invoke.mockReset(); listen.mockReset(); recordDiagnostic.mockClear(); });

  it('sends runtime events through the authenticated native command', async () => {
    invoke.mockResolvedValue(undefined);
    const { emitAuthenticatedChatEvent } = await import('./pet-chat-event-relay');
    const payload = { sourceWindow: 'pet-chat', targetWindow: 'main', transportId: 'nonce' };
    await emitAuthenticatedChatEvent('z-pet://chat/pet-action-suggested', payload);
    expect(invoke).toHaveBeenCalledWith('relay_chat_runtime_event', { eventName: 'z-pet://chat/pet-action-suggested', payload });
  });

  it('drops forged global events and accepts only the receiver token', async () => {
    invoke.mockImplementation(async (command: string, args?: { payload?: { nativeRelaySignature?: string } }) =>
      command === 'read_chat_event_relay_token' ? 'receiver-token' : args?.payload?.nativeRelaySignature === 'signed');
    let callback: ((event: { payload: unknown }) => void) | undefined;
    listen.mockImplementation(async (_eventName, handler) => { callback = handler; return () => {}; });
    const { listenAuthenticatedChatEvent } = await import('./pet-chat-event-relay');
    const handler = vi.fn();
    await listenAuthenticatedChatEvent('z-pet://chat/pet-action-suggested', handler);
    const payload = { sourceWindow: 'pet-chat', targetWindow: 'main', transportId: 'nonce' };
    callback?.({ payload });
    callback?.({ payload: { ...payload, nativeRelayToken: 'other-window-token' } });
    callback?.({ payload: { ...payload, nativeRelayToken: 'receiver-token', nativeRelaySignature: 'forged' } });
    callback?.({ payload: { ...payload, nativeRelayToken: 'receiver-token', nativeRelaySignature: 'signed', nativeRelayTarget: 'main', nativeRelayEventName: 'z-pet://chat/pet-action-suggested' } });
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ payload });
    expect(invoke).toHaveBeenCalledWith('read_chat_event_relay_token', undefined);
    expect(listen).toHaveBeenCalledWith('z-pet://chat/pet-action-suggested', expect.any(Function),
      { target: { kind: 'WebviewWindow', label: 'main' } });
  });

  it('does not deliver events whose native verification finishes after disposal', async () => {
    let resolveVerification: (value: boolean) => void = () => {};
    invoke.mockImplementation(async (command: string) => command === 'read_chat_event_relay_token'
      ? 'receiver-token' : new Promise<boolean>((resolve) => { resolveVerification = resolve; }));
    let callback: ((event: { payload: unknown }) => void) | undefined;
    listen.mockImplementation(async (_name, handler) => { callback = handler; return () => {}; });
    const { listenAuthenticatedChatEvent } = await import('./pet-chat-event-relay');
    const handler = vi.fn();
    const unlisten = await listenAuthenticatedChatEvent('event', handler);
    callback?.({ payload: { nativeRelayToken: 'receiver-token', nativeRelaySignature: 'signed' } });
    unlisten();
    resolveVerification(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(handler).not.toHaveBeenCalled();
  });

  it('verifies concurrent ACK listeners once and fans out to every active subscriber', async () => {
    invoke.mockImplementation(async (command: string) => command === 'read_chat_event_relay_token' ? 'receiver-token' : true);
    let callback: ((event: { payload: unknown }) => void) | undefined;
    const nativeUnlisten = vi.fn();
    listen.mockImplementation(async (_name, handler) => { callback = handler; return nativeUnlisten; });
    const { listenAuthenticatedChatEvent } = await import('./pet-chat-event-relay');
    const first = vi.fn(); const second = vi.fn();
    const [stopFirst, stopSecond] = await Promise.all([
      listenAuthenticatedChatEvent('ack', first), listenAuthenticatedChatEvent('ack', second),
    ]);
    callback?.({ payload: { transportId: 'request-b', nativeRelayToken: 'receiver-token', nativeRelaySignature: 'signed' } });
    await vi.waitFor(() => expect(second).toHaveBeenCalledOnce());
    expect(first).toHaveBeenCalledOnce();
    expect(listen).toHaveBeenCalledOnce();
    expect(invoke.mock.calls.filter(([name]) => name === 'verify_chat_runtime_event')).toHaveLength(1);
    stopFirst();
    expect(nativeUnlisten).not.toHaveBeenCalled();
    stopSecond();
    expect(nativeUnlisten).toHaveBeenCalledOnce();
  });

  it('keeps delivering to other subscribers when one consumer throws', async () => {
    invoke.mockImplementation(async (command: string) => command === 'read_chat_event_relay_token' ? 'receiver-token' : true);
    let callback: ((event: { payload: unknown }) => void) | undefined;
    listen.mockImplementation(async (_name, handler) => { callback = handler; return () => {}; });
    const { listenAuthenticatedChatEvent } = await import('./pet-chat-event-relay');
    const second = vi.fn();
    await listenAuthenticatedChatEvent('ack', () => { throw new Error('consumer-failed'); });
    await listenAuthenticatedChatEvent('ack', second);
    callback?.({ payload: { transportId: 'request', nativeRelayToken: 'receiver-token', nativeRelaySignature: 'signed' } });
    await vi.waitFor(() => expect(second).toHaveBeenCalledOnce());
    expect(recordDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ category: 'event-relay-consumer-failed' }));
  });
});
