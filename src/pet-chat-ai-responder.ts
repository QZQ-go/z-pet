import { createPersistentAiCredentialStore } from './ai/ai-credential-store';
import type { AiCredentialStore } from './ai/ai-credential-store';
import type { AiTextStreamRunner } from './ai/ai-gateway';
import type { AiGatewayService } from './ai/ai-gateway-service';
import { createAiGatewayService } from './ai/ai-gateway-service';
import type { AiTextStreamProviderId } from './ai/ai-provider-registry';
import { createStorageAiSettingsStore, type AiSettingsStore } from './ai/ai-settings-store';
import { createDefaultAiSdkTextStreamRunner } from './ai/ai-sdk-text-stream-runner';
import { createTauriKeychainAiCredentialPersistence } from './ai/ai-tauri-credential-persistence';
import type { PetChatResponder } from './pet-chat-app';

export type PetChatIdFactory = () => string;

export interface CreatePetChatAiResponderInput {
  service: AiGatewayService;
  providerId: AiTextStreamProviderId;
  modelId: string;
  baseURL?: string;
  suiteId: string;
  createId?: PetChatIdFactory;
}

export interface CreateDefaultPetChatAiResponderInput {
  env?: Readonly<Record<string, string | undefined>>;
  aiSettingsStore?: AiSettingsStore;
  credentialStore?: AiCredentialStore;
  runTextStream?: AiTextStreamRunner;
  providerId?: AiTextStreamProviderId;
  modelId?: string;
  baseURL?: string;
  suiteId?: string;
  createId?: PetChatIdFactory;
}

const DEFAULT_PROVIDER_ID: AiTextStreamProviderId = 'openai';
const DEFAULT_MODEL_ID = 'gpt-4o-mini';
const DEFAULT_SUITE_ID = 'current-suite';

function createRandomId(): string {
  return crypto.randomUUID();
}

export function createPetChatAiResponder(input: CreatePetChatAiResponderInput): PetChatResponder {
  const createId = input.createId ?? createRandomId;

  return ({ messages }) => input.service.streamTextChat({
    conversationId: createId(),
    messageId: createId(),
    suiteId: input.suiteId,
    providerId: input.providerId,
    modelId: input.modelId,
    baseURL: input.baseURL,
    messages,
  });
}

export async function createDefaultPetChatAiResponder(
  input: CreateDefaultPetChatAiResponderInput = {},
): Promise<PetChatResponder> {
  const aiSettings = input.aiSettingsStore?.getSnapshot()
    ?? (typeof window === 'undefined'
      ? { providerId: DEFAULT_PROVIDER_ID, modelId: DEFAULT_MODEL_ID }
      : createStorageAiSettingsStore(window.localStorage).getSnapshot());
  const credentialStore = input.credentialStore
    ?? await createPersistentAiCredentialStore(createTauriKeychainAiCredentialPersistence());
  const service = createAiGatewayService({
    env: input.env ?? {},
    credentialStore,
    runTextStream: input.runTextStream ?? createDefaultAiSdkTextStreamRunner(),
  });

  return createPetChatAiResponder({
    service,
    providerId: input.providerId ?? aiSettings.providerId,
    modelId: input.modelId ?? aiSettings.modelId,
    baseURL: input.baseURL ?? aiSettings.baseURL,
    suiteId: input.suiteId ?? DEFAULT_SUITE_ID,
    createId: input.createId,
  });
}
