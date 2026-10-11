import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { invokeTauriCommand } from './tauri-command-policy';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';

let relayTokenPromise: Promise<string> | undefined;
type RelayHandler = (event: { payload: unknown }) => void;
interface RelaySubscription { handlers: Set<RelayHandler>; unlisten: UnlistenFn }
const listenersByEvent = new Map<string, Promise<RelaySubscription>>();
function getRelayToken(): Promise<string> {
  return relayTokenPromise ??= invokeTauriCommand<string>('read_chat_event_relay_token').catch((error) => {
    relayTokenPromise = undefined;
    throw error;
  });
}

export function emitAuthenticatedChatEvent(eventName: string, payload: unknown): Promise<void> {
  return invokeTauriCommand('relay_chat_runtime_event', { eventName, payload });
}

export function cancelChatRuntimeHandoff(handoffId: string): Promise<void> {
  return invokeTauriCommand('cancel_chat_runtime_handoff', { handoffId });
}

export async function listenAuthenticatedChatEvent(
  eventName: string,
  handler: RelayHandler,
): Promise<UnlistenFn> {
  let pending = listenersByEvent.get(eventName);
  if (!pending) {
    pending = createSubscription(eventName).catch((error) => {
      listenersByEvent.delete(eventName);
      throw error;
    });
    listenersByEvent.set(eventName, pending);
  }
  const subscription = await pending;
  subscription.handlers.add(handler);
  return () => {
    subscription.handlers.delete(handler);
    if (!subscription.handlers.size && listenersByEvent.get(eventName) === pending) {
      listenersByEvent.delete(eventName);
      subscription.unlisten();
    }
  };
}

async function createSubscription(eventName: string): Promise<RelaySubscription> {
  const token = await getRelayToken();
  if (!token) throw new Error('event-relay-token-unavailable');
  const handlers = new Set<RelayHandler>();
  const unlisten = await listen(eventName, async (event) => {
    if (!handlers.size) return;
    if (typeof event.payload !== 'object' || event.payload === null) return;
    const { nativeRelayToken, nativeRelaySignature: _signature,
      nativeRelayTarget: _target, nativeRelayEventName: _eventName, ...payload } = event.payload as Record<string, unknown>;
    if (nativeRelayToken !== token) return;
    const verified = await invokeTauriCommand<boolean>('verify_chat_runtime_event', { eventName, payload: event.payload }).catch(() => false);
    if (!verified) return;
    for (const handler of [...handlers]) {
      if (!handlers.has(handler)) continue;
      try { handler({ payload }); } catch (error) {
        recordRendererDiagnostic({ surface: 'main', category: 'event-relay-consumer-failed',
          severity: 'warn', message: 'Runtime event consumer failed', payload: { eventName }, error });
      }
    }
  }, { target: { kind: 'WebviewWindow', label: getCurrentWebviewWindow().label } });
  return { handlers, unlisten };
}
