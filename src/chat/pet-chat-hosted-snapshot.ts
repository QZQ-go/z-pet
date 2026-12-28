import { createEmojiEmotionPetActionIntent, extractEmojiEmotionSignal } from '../ai/emoji-emotion-router';
import { isHostedTurnActive, type HostedChatClient, type HostedChatSnapshot, type HostedTurn } from './hosted-chat';
import { COMPANION_MESSAGES_PER_PAGE as messagePageSize, prependPage } from './pet-chat-companion-timeline';
import type { PetChatExecutionOwner } from './pet-chat-execution-owner';
import { hostedStageTurnId } from './pet-chat-hosted-turns';
import { hostedReplyText } from './pet-chat-hosted-work-events';
import type { PetChatPersistenceController } from './pet-chat-persistence-controller';
import type { PetChatHistoryLoadStatus, PetChatMessage, PetChatSession } from './pet-chat-session-state';

const HOSTED_READ_REPLIES_KEY = 'zpet.hosted-chat.read-replies';
const HOSTED_READ_REPLIES_LIMIT = 128;

export type SuiteHistoryIdentity = Readonly<{ suiteId?: string; generation: number }>;

interface HostedSnapshotOptions {
  root: HTMLElement;
  hostedChat: HostedChatClient | undefined;
  dual: boolean;
  executionOwner: Pick<PetChatExecutionOwner, 'getIsWindowHidden' | 'setHostedTurns' | 'routePresenceFeedback' | 'unreadCompletedSessions'>;
  persistence: Pick<PetChatPersistenceController, 'persistMessageContent'>;
  captureSuiteHistoryIdentity: () => SuiteHistoryIdentity;
  isCurrentSuiteHistoryIdentity: (identity: SuiteHistoryIdentity) => boolean;
  getActiveSession: () => PetChatSession;
  getSessionById: (sessionId: string) => PetChatSession | undefined;
  getState: () => { sessionId: string; historyLoadStatus: PetChatHistoryLoadStatus; canRevealCompanion: boolean };
  isReplyVisible: (turn: HostedTurn) => boolean;
  mergeMissingSessions: (identity: SuiteHistoryIdentity) => Promise<void>;
  openCompanion: () => Promise<void>;
  registerUnloadedCompanion: (sessionId: string, companionDay: string) => void;
  waitForHistory: () => Promise<void>;
  loadConversationSession: (sessionId: string) => Promise<PetChatSession | undefined>;
  replaceSession: (session: PetChatSession) => void;
  startHostedTitleTask: (sessionId: string) => void;
  onActiveTurnStatus: (sessionId: string, turn: HostedTurn | undefined) => void;
  onCompactionPersisted: () => void;
  requestAssistantRefresh: () => unknown;
  scheduleStreamingMessageRender: (session: PetChatSession, message: PetChatMessage) => void;
  render: (options: { preserveMessageScroll: boolean }) => void;
}

function workEventsKey(turn: HostedTurn | undefined): string {
  return (turn?.events ?? [])
    .map((event) => event.kind === 'tool'
      ? `${event.seq}:${event.name ?? ''}:${event.operationId ?? ''}:${event.outcome ?? ''}:${event.error}`
      : `${event.seq}:${event.text.length}`)
    .join('|');
}

export function createPetChatHostedSnapshot({
  root, hostedChat, dual, executionOwner, persistence, captureSuiteHistoryIdentity,
  isCurrentSuiteHistoryIdentity, getActiveSession, getSessionById, getState, isReplyVisible, mergeMissingSessions,
  openCompanion, registerUnloadedCompanion, waitForHistory, loadConversationSession, replaceSession, startHostedTitleTask,
  onActiveTurnStatus, onCompactionPersisted, requestAssistantRefresh, scheduleStreamingMessageRender, render,
}: HostedSnapshotOptions) {
  const { unreadCompletedSessions } = executionOwner;
  const hostedLatest = new Map<string, HostedTurn>();
  const hostedHistory = new Map<string, HostedTurn[]>();
  const pendingHostedCompactionWrites = new Map<string, Set<string>>();
  const hostedConversationTurns = new Map<string, readonly HostedTurn[]>();
  const hostedReadReplies = new Set<string>();
  let hostedForkCreationEnabled = false;
  let unsubscribeHosted: (() => void) | undefined;

  if (hostedChat) {
    try {
      const saved: unknown = JSON.parse(root.ownerDocument.defaultView?.localStorage.getItem(HOSTED_READ_REPLIES_KEY) ?? '[]');
      if (Array.isArray(saved)) for (const key of saved.slice(-HOSTED_READ_REPLIES_LIMIT)) {
        if (typeof key === 'string') hostedReadReplies.add(key);
      }
    } catch { /* A missing read receipt can be rebuilt from the live snapshot. */ }
  }
  function syncHostedUnread(): void {
    const { sessionId: activeSessionId, historyLoadStatus } = getState();
    if (!hostedChat || historyLoadStatus !== 'ready') return;
    for (const [sessionId, turn] of hostedLatest) {
      if (turn.state !== 'succeeded' || turn.projectionPending || turn.completedAtMs == null) continue;
      const readKey = JSON.stringify([turn.target.suiteId, sessionId, turn.target.attemptId]);
      if (sessionId === activeSessionId && !executionOwner.getIsWindowHidden() && (!dual || isReplyVisible(turn))) {
        unreadCompletedSessions.delete(sessionId);
        if (hostedReadReplies.has(readKey)) continue;
        hostedReadReplies.add(readKey);
        if (hostedReadReplies.size > HOSTED_READ_REPLIES_LIMIT) {
          const oldest = hostedReadReplies.values().next().value;
          if (oldest !== undefined) hostedReadReplies.delete(oldest);
        }
        try {
          root.ownerDocument.defaultView?.localStorage.setItem(HOSTED_READ_REPLIES_KEY, JSON.stringify([...hostedReadReplies]));
        } catch { /* The in-memory receipt still covers this window. */ }
      } else if (!hostedReadReplies.has(readKey)) {
        unreadCompletedSessions.add(sessionId);
      }
    }
  }

  /**
   * What the view shows for one conversation: the history read, with the
   * newest attempt replaced by whatever the latest snapshot says. A snapshot
   * only carries the latest attempt, including the work process it records.
   */
  function mergeHostedTurns(sessionId: string): void {
    const latest = hostedLatest.get(sessionId);
    const history = hostedHistory.get(sessionId) ?? [];
    if (!latest) {
      if (hostedConversationTurns.has(sessionId)) hostedConversationTurns.set(sessionId, history);
      return;
    }
    hostedConversationTurns.set(sessionId, [...history.filter((turn) => turn.target.attemptId !== latest.target.attemptId), latest]);
  }

  /**
   * Pi owns compaction, while the chat history owns the user-facing marker.
   * Persist only the enum already used by the context feedback surface. The
   * low-sensitive compaction facts stay in the hosted turn projection and are
   * never copied into the model prompt or a durable message body.
   */
  function persistHostedContextCompaction(sessionId: string, turn: HostedTurn | undefined): boolean {
    if (turn?.contextCompaction !== true) return false;
    const session = getSessionById(sessionId);
    const message = session?.messages.find((candidate) => candidate.id === turn.messageId && candidate.role === 'user');
    if (!session || !message || message.metadata?.contextBudget === 'summarized') return false;
    message.metadata = { ...message.metadata, contextBudget: 'summarized' };
    persistence.persistMessageContent(session, message, { immediate: true });
    if (sessionId === getState().sessionId) onCompactionPersisted();
    return true;
  }

  function applyHostedSnapshot(snapshot: HostedChatSnapshot): void {
    const { sessionId: activeSessionId, historyLoadStatus } = getState();
    if (snapshot.suiteId !== captureSuiteHistoryIdentity().suiteId) return;
    const previousTurns = new Map(hostedLatest);
    hostedLatest.clear();
    for (const turn of snapshot.turns) hostedLatest.set(turn.target.conversationId, turn);
    for (const sessionId of new Set([...previousTurns.keys(), ...hostedLatest.keys()])) mergeHostedTurns(sessionId);
    executionOwner.setHostedTurns([...hostedLatest.values()]);
    let rerender = hostedForkCreationEnabled !== snapshot.forkCreationEnabled;
    hostedForkCreationEnabled = snapshot.forkCreationEnabled;
    let refreshAssistant = false;
    // A step changes when it is named, answered by an operation, or given its result.
    for (const sessionId of new Set([...previousTurns.keys(), ...hostedLatest.keys()])) {
      const previous = previousTurns.get(sessionId);
      const next = hostedLatest.get(sessionId);
      const compactionPersisted = persistHostedContextCompaction(sessionId, next);
      const wasActive = isHostedTurnActive(previous);
      const active = isHostedTurnActive(next);
      if (dual && next && !previous && !getSessionById(sessionId) && historyLoadStatus === 'ready' && !next.companionDay) {
        void mergeMissingSessions(captureSuiteHistoryIdentity());
      }
      const previousAttemptId = previous?.target.attemptId;
      const newAttempt = next?.target.attemptId !== previousAttemptId;
      if (wasActive && (!active || newAttempt)) {
        const identity = { conversationId: sessionId, messageId: previous.messageId,
          turnId: hostedStageTurnId(previous.target.attemptId) };
        const didComplete = next?.state === 'succeeded' && !newAttempt;
        if (didComplete && !next.projectionPending && !next.desktopVisibleAtCompletion && sessionId === activeSessionId
          && !executionOwner.getIsWindowHidden()) {
          const emotion = extractEmojiEmotionSignal(next.reply ?? '');
          const source = { conversationId: sessionId, suiteId: snapshot.suiteId };
          const intent = next.reaction ? { ...next.reaction, ...source, schemaVersion: 1 as const,
            source: 'llm-tool-call' as const, reason: 'assistant-reply' as const }
            : emotion ? createEmojiEmotionPetActionIntent(emotion, source) : undefined;
          if (intent) executionOwner.routePresenceFeedback({ type: 'pet-action-suggested', ...identity, intent });
        }
        executionOwner.routePresenceFeedback({
          type: didComplete ? 'chat-completed' : 'chat-cancelled',
          ...identity,
        });
      }
      if (active) {
        const identity = { conversationId: sessionId, messageId: next.messageId, turnId: hostedStageTurnId(next.target.attemptId) };
        if (!wasActive || newAttempt) {
          executionOwner.routePresenceFeedback({ type: 'chat-started', ...identity, suiteId: snapshot.suiteId, providerId: '', modelId: '' });
        }
        if (next.worked && (!previous?.worked || newAttempt)) {
          executionOwner.routePresenceFeedback({ type: 'chat-execution-started', ...identity,
            executionId: next.target.attemptId, category: 'work' });
        }
      }
      const current = getSessionById(sessionId);
      const reply = current?.messages.find((message) => message.id === next?.target.attemptId);
      // The reply text before a tool call belongs to the work process; the bubble shows what came after.
      const text = next && (active ? hostedReplyText(next, reply?.text) : next.reply);
      if (active && current && reply && typeof text === 'string' && reply.text !== text) {
        reply.text = text;
        if (sessionId === activeSessionId) scheduleStreamingMessageRender(current, reply);
      }
      if (next?.taskId !== previous?.taskId || next?.hostRequestId !== previous?.hostRequestId) refreshAssistant = true;
      // A recorded reply fragment or tool step, or what a step learned, changes what sits before the reply.
      if (next?.requiresChatWindow !== previous?.requiresChatWindow || next?.hostRequestId !== previous?.hostRequestId) rerender = true;
      if (workEventsKey(next) !== workEventsKey(previous)) {
        rerender = true;
        refreshAssistant = true;
      }
      const compactionChanged = next?.contextCompaction === true && previous?.contextCompaction !== true;
      if (newAttempt || next?.state !== previous?.state || next?.taskId !== previous?.taskId || next?.projectionPending !== previous?.projectionPending || compactionChanged || compactionPersisted) {
        rerender = true;
        queueHostedHistoryRead(sessionId);
      }
      if (sessionId === activeSessionId && (wasActive || active)) {
        onActiveTurnStatus(sessionId, active ? next : undefined);
      }
    }
    if (rerender && historyLoadStatus === 'ready') renderHostedUpdate();
    if (refreshAssistant) void requestAssistantRefresh();
  }

  const hostedHistoryReads = new Map<string, symbol>();
  function queueHostedHistoryRead(sessionId: string): void {
    const { sessionId: activeSessionId, historyLoadStatus, canRevealCompanion } = getState();
    const turn = hostedLatest.get(sessionId);
    // Initial snapshots carry one terminal per conversation. Hydration reads the selected page itself.
    if (dual && historyLoadStatus === 'loading') return;
    if (dual && !turn?.companionDay && sessionId !== activeSessionId && !getSessionById(sessionId)?.isHydrated) return;
    if (dual && turn?.companionDay && sessionId !== activeSessionId) {
      // A main-chat turn that started elsewhere (quick input) surfaces when the
      // user is not reading another conversation.
      const active = getActiveSession();
      if (turn.origin === 'pet-quick-input' && !turn.projectionPending
        && canRevealCompanion
        && active.companionDay) {
        void openCompanion();
      } else if (!getSessionById(sessionId) && !turn.projectionPending && historyLoadStatus === 'ready') {
        registerUnloadedCompanion(sessionId, turn.companionDay);
      }
      return;
    }
    if (dual && !turn && getSessionById(sessionId)?.companionDay) return;
    const scope = captureSuiteHistoryIdentity();
    const read = Symbol();
    hostedHistoryReads.set(sessionId, read);
    void waitForHistory().then(async () => {
      if (hostedHistoryReads.get(sessionId) !== read || !isCurrentSuiteHistoryIdentity(scope)) return;
      const next = await loadConversationSession(sessionId);
      if (!next || hostedHistoryReads.get(sessionId) !== read || !isCurrentSuiteHistoryIdentity(scope)) return;
      const latest = hostedLatest.get(sessionId);
      const reply = next.messages.find((message) => message.id === latest?.target.attemptId);
      if (reply && latest && isHostedTurnActive(latest)) reply.text = hostedReplyText(latest, reply.text);
      const current = getSessionById(sessionId);
      // Earlier pages the reader already opened stay above the refreshed tail.
      const preserveEarlier = current?.companionDay && current.messages.length >= messagePageSize
        && current.messages.some((message) => message.id === next.messages[0]?.id);
      if (preserveEarlier && current) {
        const index = current.messages.findIndex((message) => message.id === next.messages[0]?.id);
        replaceSession(prependPage({ ...current, messages: current.messages.slice(0, index) }, next));
      } else replaceSession(next);
      renderHostedUpdate();
      startHostedTitleTask(sessionId);
    }).catch(() => {
      // The next version or explicit history reload can retry the read.
    }).finally(() => {
      if (hostedHistoryReads.get(sessionId) === read) hostedHistoryReads.delete(sessionId);
    });
  }

  function renderHostedUpdate(): void {
    const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
    render({ preserveMessageScroll: Boolean(messages && messages.scrollHeight - messages.scrollTop - messages.clientHeight > 48) });
  }

  function subscribeToHostedChat(): void {
    unsubscribeHosted?.();
    const identity = captureSuiteHistoryIdentity();
    unsubscribeHosted = identity.suiteId ? hostedChat?.subscribe(identity.suiteId, (snapshot) => {
      if (isCurrentSuiteHistoryIdentity(identity)) applyHostedSnapshot(snapshot);
    }) : undefined;
  }

  return {
    subscribe: subscribeToHostedChat,
    syncUnread: syncHostedUnread,
    getLatest: (sessionId: string) => hostedLatest.get(sessionId),
    hasLatest: (sessionId: string) => hostedLatest.has(sessionId),
    latestTurns: () => hostedLatest.values(),
    latestEntries: () => hostedLatest.entries(),
    getHistory: (sessionId: string): readonly HostedTurn[] | undefined => hostedHistory.get(sessionId),
    getProjectedTurns: (sessionId: string) => hostedConversationTurns.get(sessionId),
    isForkCreationEnabled: () => hostedForkCreationEnabled,
    recordHistory(sessionId: string, snapshot: HostedChatSnapshot, prepend: boolean) {
      const prior = hostedHistory.get(sessionId) ?? [];
      hostedHistory.set(sessionId, prepend ? [...snapshot.turns, ...prior] : snapshot.turns);
      mergeHostedTurns(sessionId);
      hostedForkCreationEnabled = snapshot.forkCreationEnabled;
    },
    recordPendingCompaction(sessionId: string, messageIds: Set<string>) {
      if (messageIds.size === 0) return;
      const pending = pendingHostedCompactionWrites.get(sessionId) ?? new Set<string>();
      for (const messageId of messageIds) pending.add(messageId);
      pendingHostedCompactionWrites.set(sessionId, pending);
    },
    persistPendingCompaction(session: PetChatSession) {
      const pending = pendingHostedCompactionWrites.get(session.id);
      if (!pending) return;
      pendingHostedCompactionWrites.delete(session.id);
      for (const messageId of pending) {
        const message = session.messages.find((candidate) => candidate.id === messageId && candidate.role === 'user');
        if (message?.metadata?.contextBudget === 'summarized') {
          persistence.persistMessageContent(session, message, { immediate: true });
        }
      }
    },
    removeConversation(sessionId: string) {
      hostedLatest.delete(sessionId);
      hostedHistoryReads.delete(sessionId);
      hostedHistory.delete(sessionId);
      hostedConversationTurns.delete(sessionId);
      pendingHostedCompactionWrites.delete(sessionId);
    },
    resetForSuiteSwitch() {
      hostedLatest.clear();
      hostedHistory.clear();
      hostedConversationTurns.clear();
      hostedHistoryReads.clear();
      pendingHostedCompactionWrites.clear();
    },
    dispose() {
      unsubscribeHosted?.();
      hostedHistoryReads.clear();
    },
  };
}
