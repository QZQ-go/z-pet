import type { ConversationContextBudget, ConversationMessageInterruptionReason, ConversationMessageOrigin, ConversationMessageStatus, ConversationModelSelection } from './conversation-store';

export const PET_CHAT_HISTORY_KEY = 'z-pet.chat-history.v2';
export const OBSOLETE_PET_CHAT_HISTORY_KEY = 'z-pet.chat-history.v1';

export type PetChatHistoryMessageRole = 'user' | 'assistant' | 'system';

export type PetChatHistoryMessageMetadata = {
  contextBudget?: ConversationContextBudget;
  status?: ConversationMessageStatus;
  interruptionReason?: ConversationMessageInterruptionReason;
  workRequestId?: string;
  provider?: string;
  model?: string;
  apiFormat?: string;
  errorCode?: string;
  endpointKind?: string;
  baseURLOrigin?: string;
  credentialSource?: string;
  statusCode?: number;
  failureStage?: string;
};

export type PetChatHistoryMessageAttachment = {
  id: string;
  sessionId: string;
  messageId: string;
  kind: 'image';
  mediaType: 'image/png' | 'image/jpeg' | 'image/webp';
  displayName: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  storageRef: string;
  dataUrl?: string;
  createdAt: string;
};

export type PetChatHistoryMessage = {
  sequence?: number;
  origin?: ConversationMessageOrigin;
  id: string;
  role: PetChatHistoryMessageRole;
  content: string;
  createdAt: string;
  parentId?: string;
  includeInAiHistory: boolean;
  metadata?: PetChatHistoryMessageMetadata;
  attachments?: PetChatHistoryMessageAttachment[];
};

export type PetChatHistorySession = {
  companionDay?: string;
  linearHistory?: boolean;
  historyRevision?: number;
  forkedFrom?: ConversationMessageOrigin;
  suiteId?: string;
  id: string;
  title: string;
  titleSource?: 'default' | 'first-user-message' | 'ai-generated' | 'user-renamed';
  titleGeneratedAt?: string;
  titleGenerationModelId?: string;
  titleGenerationErrorCode?: string;
  modelSelection?: ConversationModelSelection;
  createdAt: string;
  updatedAt: string;
  currentMessageId?: string;
  messages: PetChatHistoryMessage[];
};

export type PetChatHistorySnapshot = {
  workSessionIds?: Record<string, string>;
  schemaVersion: 2;
  activeSessionId?: string;
  sessions: PetChatHistorySession[];
};

export type PetChatHistoryStore = {
  getSnapshot: () => PetChatHistorySnapshot;
  setSnapshot: (snapshot: unknown, options?: { strict?: boolean }) => void;
  upsertSession: (session: unknown) => PetChatHistorySession | undefined;
  deleteSession: (sessionId: string) => void;
};

export type PetChatHistoryStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function createEmptyPetChatHistorySnapshot(): PetChatHistorySnapshot {
  return {
    schemaVersion: 2,
    sessions: [],
  };
}

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readStringFromUnknown(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  return readString(value);
}

function readPositiveInteger(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }

  const normalized = Math.trunc(value);
  return normalized > 0 ? normalized : undefined;
}

function isValidDateString(value: string): boolean {
  return value.length > 0 && !Number.isNaN(Date.parse(value));
}

function normalizeDateString(value: unknown, fallback: string): string {
  const candidate = readString(value);

  return isValidDateString(candidate) ? new Date(candidate).toISOString() : fallback;
}

function normalizeRole(value: unknown): PetChatHistoryMessageRole {
  if (value === 'user' || value === 'assistant' || value === 'system') {
    return value;
  }

  if (value === 'pet') {
    return 'assistant';
  }

  return 'assistant';
}

function normalizeTitleSource(value: unknown): PetChatHistorySession['titleSource'] {
  if (
    value === 'default'
    || value === 'first-user-message'
    || value === 'ai-generated'
    || value === 'user-renamed'
  ) {
    return value;
  }

  return undefined;
}

function normalizeOptionalDateString(value: unknown): string | undefined {
  const candidate = readString(value);

  return isValidDateString(candidate) ? new Date(candidate).toISOString() : undefined;
}

function normalizeOptionalString(value: unknown): string | undefined {
  const candidate = readString(value);

  return candidate || undefined;
}

function sanitizeMetadata(value: unknown): PetChatHistoryMessageMetadata | undefined {
  const candidate = readRecord(value);
  const metadata: PetChatHistoryMessageMetadata = {};
  if (candidate.contextBudget === 'full' || candidate.contextBudget === 'summarized' || candidate.contextBudget === 'trimmed' || candidate.contextBudget === 'over-limit') {
    metadata.contextBudget = candidate.contextBudget;
  }
  if (candidate.status === 'streaming' || candidate.status === 'completed' || candidate.status === 'failed' || candidate.status === 'cancelled' || candidate.status === 'interrupted') {
    metadata.status = candidate.status;
  }
  if (candidate.interruptionReason === 'user-stop' || candidate.interruptionReason === 'session-switch' || candidate.interruptionReason === 'suite-switch' || candidate.interruptionReason === 'disposed' || candidate.interruptionReason === 'superseded' || candidate.interruptionReason === 'worker-execution' || candidate.interruptionReason === 'channel' || candidate.interruptionReason === 'persistence' || candidate.interruptionReason === 'unknown') {
    metadata.interruptionReason = candidate.interruptionReason;
  }
  const workRequestId = readString(candidate.workRequestId);
  if (workRequestId) metadata.workRequestId = workRequestId;
  const provider = readString(candidate.provider);
  const model = readString(candidate.model);
  const apiFormat = readString(candidate.apiFormat);
  const errorCode = readString(candidate.errorCode);
  const endpointKind = readString(candidate.endpointKind);
  const baseURLOrigin = readString(candidate.baseURLOrigin);
  const credentialSource = readString(candidate.credentialSource);
  const statusCode = readPositiveInteger(candidate.statusCode);
  const failureStage = readString(candidate.failureStage);

  if (provider) {
    metadata.provider = provider;
  }
  if (model) {
    metadata.model = model;
  }
  if (apiFormat) {
    metadata.apiFormat = apiFormat;
  }
  if (errorCode) {
    metadata.errorCode = errorCode;
  }
  if (endpointKind) {
    metadata.endpointKind = endpointKind;
  }
  if (baseURLOrigin) {
    metadata.baseURLOrigin = baseURLOrigin;
  }
  if (credentialSource) {
    metadata.credentialSource = credentialSource;
  }
  if (statusCode !== undefined) {
    metadata.statusCode = statusCode;
  }
  if (failureStage) {
    metadata.failureStage = failureStage;
  }

  return Object.keys(metadata).length > 0 ? metadata : undefined;
}

function sanitizeImageAttachment(value: unknown, sessionId: string, messageId: string, fallbackCreatedAt: string): PetChatHistoryMessageAttachment | undefined {
  const candidate = readRecord(value);
  const id = readStringFromUnknown(candidate.id);
  const mediaType = readString(candidate.mediaType);
  const displayName = readString(candidate.displayName) || '未命名图片';
  const sizeBytes = typeof candidate.sizeBytes === 'number' && Number.isFinite(candidate.sizeBytes)
    ? Math.trunc(candidate.sizeBytes)
    : 0;
  const storageRef = readString(candidate.storageRef) || readString(candidate.dataUrl);

  if (!id || candidate.kind !== 'image' || !['image/png', 'image/jpeg', 'image/webp'].includes(mediaType) || sizeBytes <= 0 || !storageRef) {
    return undefined;
  }

  const attachment: PetChatHistoryMessageAttachment = {
    id,
    sessionId,
    messageId,
    kind: 'image',
    mediaType: mediaType as 'image/png' | 'image/jpeg' | 'image/webp',
    displayName,
    sizeBytes,
    storageRef,
    createdAt: normalizeDateString(candidate.createdAt, fallbackCreatedAt),
  };
  const width = typeof candidate.width === 'number' && Number.isFinite(candidate.width) ? Math.trunc(candidate.width) : 0;
  const height = typeof candidate.height === 'number' && Number.isFinite(candidate.height) ? Math.trunc(candidate.height) : 0;
  const dataUrl = readString(candidate.dataUrl);

  if (width > 0) {
    attachment.width = width;
  }
  if (height > 0) {
    attachment.height = height;
  }
  if (dataUrl) {
    attachment.dataUrl = dataUrl;
  }

  return attachment;
}

function sanitizeOrigin(value: unknown): ConversationMessageOrigin | undefined {
  const candidate = readRecord(value);
  const sessionId = readString(candidate.sessionId);
  const messageId = readString(candidate.messageId);
  return sessionId && messageId ? { sessionId, messageId } : undefined;
}

function readNonNegativeInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function sanitizeMessage(value: unknown, sessionId: string, fallbackCreatedAt: string): PetChatHistoryMessage | undefined {
  const candidate = readRecord(value);
  const id = readStringFromUnknown(candidate.id);
  const content = readString(candidate.content);
  const rawAttachments = Array.isArray(candidate.attachments) ? candidate.attachments : [];
  const attachments = rawAttachments
    .map((attachment) => sanitizeImageAttachment(attachment, sessionId, id, fallbackCreatedAt))
    .filter((attachment): attachment is PetChatHistoryMessageAttachment => Boolean(attachment));

  if (!id) {
    return undefined;
  }

  const message: PetChatHistoryMessage = {
    id,
    role: normalizeRole(candidate.role),
    content,
    createdAt: normalizeDateString(candidate.createdAt, fallbackCreatedAt),
    includeInAiHistory: typeof candidate.includeInAiHistory === 'boolean' ? candidate.includeInAiHistory : true,
  };
  const sequence = readNonNegativeInteger(candidate.sequence);
  const origin = sanitizeOrigin(candidate.origin);
  if (sequence !== undefined) message.sequence = sequence;
  if (origin) message.origin = origin;
  const parentId = readStringFromUnknown(candidate.parentId);
  const metadata = sanitizeMetadata(candidate.metadata);

  if (parentId) {
    message.parentId = parentId;
  }
  if (metadata) {
    message.metadata = metadata;
  }
  if (attachments.length > 0) {
    message.attachments = attachments;
  }

  return message;
}

function sanitizeSession(value: unknown): PetChatHistorySession | undefined {
  const candidate = readRecord(value);
  const id = readStringFromUnknown(candidate.id);

  if (!id) {
    return undefined;
  }

  const rawMessages = Array.isArray(candidate.messages) ? candidate.messages : [];
  const updatedAt = normalizeDateString(candidate.updatedAt, new Date(0).toISOString());
  const createdAt = normalizeDateString(candidate.createdAt, updatedAt);
  const sanitizedMessages = rawMessages
    .map((message) => sanitizeMessage(message, id, updatedAt))
    .filter((message): message is PetChatHistoryMessage => Boolean(message));
  const messages = sanitizedMessages
    .sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0))
    .map((message, sequence, ordered) => ({ ...message, sequence, parentId: ordered[sequence - 1]?.id }));
  const session: PetChatHistorySession = {
    id,
    title: readString(candidate.title) || '未命名会话',
    createdAt,
    updatedAt,
    messages,
  };
  session.linearHistory = true;
  const revision = readNonNegativeInteger(candidate.historyRevision);
  session.historyRevision = revision ?? 0;
  const forkedFrom = sanitizeOrigin(candidate.forkedFrom);
  if (forkedFrom) session.forkedFrom = forkedFrom;
  const suiteId = readString(candidate.suiteId);
  if (suiteId) session.suiteId = suiteId;
  const day = readString(candidate.companionDay);
  if (suiteId && /^\d{4}-\d{2}-\d{2}$/.test(day)) session.companionDay = day;
  const rawSelection = readRecord(candidate.modelSelection);
  const configurationId = readString(rawSelection.configurationId);
  const modelId = readString(rawSelection.modelId);
  if (configurationId && modelId) {
    session.modelSelection = { configurationId, modelId };
  }
  const currentMessageId = messages[messages.length - 1]?.id;
  const titleSource = normalizeTitleSource(candidate.titleSource);
  const titleGeneratedAt = normalizeOptionalDateString(candidate.titleGeneratedAt);
  const titleGenerationModelId = normalizeOptionalString(candidate.titleGenerationModelId);
  const titleGenerationErrorCode = normalizeOptionalString(candidate.titleGenerationErrorCode);

  if (titleSource) {
    session.titleSource = titleSource;
  }
  if (titleGeneratedAt) {
    session.titleGeneratedAt = titleGeneratedAt;
  }
  if (titleGenerationModelId) {
    session.titleGenerationModelId = titleGenerationModelId;
  }
  if (titleGenerationErrorCode) {
    session.titleGenerationErrorCode = titleGenerationErrorCode;
  }
  if (currentMessageId) {
    session.currentMessageId = currentMessageId;
  }

  return session;
}

function cloneSnapshot(snapshot: PetChatHistorySnapshot): PetChatHistorySnapshot {
  const clonedSnapshot: PetChatHistorySnapshot = {
    schemaVersion: 2,
    sessions: snapshot.sessions.map((session) => ({
      ...session,
      modelSelection: session.modelSelection ? { ...session.modelSelection } : undefined,
      forkedFrom: session.forkedFrom ? { ...session.forkedFrom } : undefined,
      messages: session.messages.map((message) => ({
        ...message,
        metadata: message.metadata ? { ...message.metadata } : undefined,
        origin: message.origin ? { ...message.origin } : undefined,
        attachments: message.attachments?.map((attachment) => ({ ...attachment })),
      })),
    })),
  };

  if (snapshot.activeSessionId) {
    clonedSnapshot.activeSessionId = snapshot.activeSessionId;
  }
  if (snapshot.workSessionIds) clonedSnapshot.workSessionIds = { ...snapshot.workSessionIds };

  return clonedSnapshot;
}

export function sanitizePetChatHistorySnapshot(value: unknown): PetChatHistorySnapshot {
  const candidate = readRecord(value);
  const rawSessions = Array.isArray(candidate.sessions) ? candidate.sessions : [];
  const sessions = rawSessions
    .map(sanitizeSession)
    .filter((session): session is PetChatHistorySession => Boolean(session))
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
  const activeSessionId = readStringFromUnknown(candidate.activeSessionId);
  const snapshot: PetChatHistorySnapshot = {
    schemaVersion: 2,
    sessions,
  };

  const workIds = readRecord(candidate.workSessionIds);
  const selections = sessions.filter((session) => session.suiteId && !session.companionDay && workIds[session.suiteId] === session.id);
  if (selections.length) snapshot.workSessionIds = Object.fromEntries(selections.map((session) => [session.suiteId!, session.id]));
  if (activeSessionId && sessions.some((session) => session.id === activeSessionId && !session.companionDay)) {
    snapshot.activeSessionId = activeSessionId;
  }

  return snapshot;
}

function createPetChatHistoryStoreApi(
  readSnapshot: () => PetChatHistorySnapshot,
  writeSnapshot: (snapshot: PetChatHistorySnapshot, strict?: boolean) => void,
): PetChatHistoryStore {
  return {
    getSnapshot() {
      return cloneSnapshot(readSnapshot());
    },
    setSnapshot(snapshot, options) {
      writeSnapshot(sanitizePetChatHistorySnapshot(snapshot), options?.strict);
    },
    upsertSession(session) {
      const sanitizedSession = sanitizeSession(session);

      if (!sanitizedSession) {
        return undefined;
      }

      const snapshot = readSnapshot();
      const sessionIndex = snapshot.sessions.findIndex((candidate) => candidate.id === sanitizedSession.id);
      const sessions = sessionIndex >= 0
        ? snapshot.sessions.map((candidate, index) => index === sessionIndex ? sanitizedSession : candidate)
        : [...snapshot.sessions, sanitizedSession];

      writeSnapshot({
        ...snapshot,
        schemaVersion: 2,
        sessions,
      });

      return {
        ...sanitizedSession,
        modelSelection: sanitizedSession.modelSelection ? { ...sanitizedSession.modelSelection } : undefined,
        messages: sanitizedSession.messages.map((message) => ({
          ...message,
          attachments: message.attachments?.map((attachment) => ({ ...attachment })),
        })),
      };
    },
    deleteSession(sessionId) {
      const snapshot = readSnapshot();

		writeSnapshot({
			...snapshot,
			schemaVersion: 2,
			activeSessionId: snapshot.activeSessionId === sessionId ? undefined : snapshot.activeSessionId,
			sessions: snapshot.sessions.filter((session) => session.id !== sessionId),
		});
    },
  };
}

export function createMemoryPetChatHistoryStore(seed?: unknown): PetChatHistoryStore {
  let snapshot = sanitizePetChatHistorySnapshot(seed);

  return createPetChatHistoryStoreApi(
    () => snapshot,
    (nextSnapshot) => {
      snapshot = sanitizePetChatHistorySnapshot(nextSnapshot);
    },
  );
}

export function createStoragePetChatHistoryStore(storage: PetChatHistoryStorage, options: { strictRead?: boolean } = {}): PetChatHistoryStore {
	// Development reset: the previous generation is explicitly discarded and never imported.
	storage.removeItem(OBSOLETE_PET_CHAT_HISTORY_KEY);
	const readSnapshot = (): PetChatHistorySnapshot => {
		let stored: string | null;

		try {
			stored = storage.getItem(PET_CHAT_HISTORY_KEY);
		} catch (error) {
			if (options.strictRead) throw error;
			return createEmptyPetChatHistorySnapshot();
		}

		if (!stored) {
			return createEmptyPetChatHistorySnapshot();
		}

    try {
      const parsed: unknown = JSON.parse(stored);
      return readRecord(parsed).schemaVersion === 2
        ? sanitizePetChatHistorySnapshot(parsed)
        : createEmptyPetChatHistorySnapshot();
    } catch {
      return createEmptyPetChatHistorySnapshot();
    }
  };

	return createPetChatHistoryStoreApi(
		readSnapshot,
		(nextSnapshot, strict) => {
			try {
				storage.setItem(PET_CHAT_HISTORY_KEY, JSON.stringify(sanitizePetChatHistorySnapshot(nextSnapshot)));
			} catch (error) {
				if (strict) throw error;
				// Persisting chat history is best-effort: storage quota, browser privacy mode,
				// or renderer storage failures must not interrupt the active chat session.
			}
		},
	);
}
