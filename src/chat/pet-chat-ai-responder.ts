import { type AiCredentialRef, type AiCredentialStore, createPersistentAiCredentialStore } from '../ai/ai-credential-store';
import type { AiChatMessage, AiTextStreamRunner } from '../ai/ai-gateway';
import { type AiGatewayService, createAiGatewayService } from '../ai/ai-gateway-service';
import { createCompanionAgentBridge } from '../ai/companion-agent-bridge';
import { createCompanionGatewayAdapter } from '../ai/companion-gateway-adapter';
import type { AiApiFormat } from '../ai/ai-model-routing';
import type { AiTextStreamProviderId } from '../ai/ai-provider-registry';
import { getAiCredentialPolicyForSettings, type AiCredentialPolicy } from '../ai/ai-service-preset-catalog';
import {
  type AiConnectionModel,
  type AiSettingsStore,
  type AiSettingsSnapshot,
  resolveAiModelSelection,
  createStorageAiSettingsStore,
} from '../ai/ai-settings-store';
import { createTauriAppScopedAiSettingsStore } from '../ai/ai-settings-persistence';
import { createTauriLocalFileAiCredentialPersistence } from '../ai/ai-tauri-credential-persistence';
import { createTauriAiTextStreamRunner } from '../ai/ai-tauri-text-chat-runner';
import {
  createPetAiRuntimeCapabilityPrompt,
  createPetAiPersonaSystemPrompt,
  clonePetAiPersona,
  hasPetAiPersonaContext,
  type PetAiPersona,
} from '../ai/pet-ai-persona';
import type { PetChatResponder } from './pet-chat-app';
import { loadPetPreferences } from '../state/pet-preferences';
import { resolveActiveSuiteCompanionIdentity } from '../state/pet-suite-companion-identity';

export type PetChatIdFactory = () => string;

export interface CreatePetChatAiResponderInput {
  service: AiGatewayService;
  providerId: AiTextStreamProviderId;
  modelId: string;
  apiFormat?: AiApiFormat;
  model?: AiConnectionModel | null;
  credentialRef?: AiCredentialRef;
  credentialPolicy?: AiCredentialPolicy;
  baseURL?: string;
  suiteId: string;
  aiPersona?: PetAiPersona;
  /** Internal non-character requests supply their own system instructions. */
  suppressPersona?: boolean;
  createId?: PetChatIdFactory;
}

export interface CreateDefaultPetChatAiResponderInput {
  env?: Readonly<Record<string, string | undefined>>;
  aiSettingsStore?: AiSettingsStore;
  /** Immutable selection captured at the send boundary. */
  aiSettings?: AiSettingsSnapshot;
  credentialStore?: AiCredentialStore;
  runTextStream?: AiTextStreamRunner;
  providerId?: AiTextStreamProviderId;
  modelId?: string;
  apiFormat?: AiApiFormat;
  model?: AiConnectionModel | null;
  baseURL?: string;
  suiteId?: string;
  aiPersona?: PetAiPersona;
  suppressPersona?: boolean;
  petPreferencesStorage?: Pick<Storage, 'getItem'>;
  createId?: PetChatIdFactory;
}

const DEFAULT_SUITE_ID = 'current-suite';

function createRandomId(): string {
  return crypto.randomUUID();
}

export function createPetChatAiResponder(input: CreatePetChatAiResponderInput): PetChatResponder {
  const createId = input.createId ?? createRandomId;
  const personaSnapshot = input.aiPersona ? clonePetAiPersona(input.aiPersona) : undefined;
  const bridge = createCompanionAgentBridge(createCompanionGatewayAdapter(input.service, {
    providerId: input.providerId,
    modelId: input.modelId,
    apiFormat: input.apiFormat,
    model: input.model,
    credentialRef: input.credentialRef,
    credentialPolicy: input.credentialPolicy,
    baseURL: input.baseURL,
  }));

  return (responderInput) => {
    const systemPrompt = personaSnapshot && hasPetAiPersonaContext(personaSnapshot)
      ? createPetAiPersonaSystemPrompt(personaSnapshot)
      : createPetAiRuntimeCapabilityPrompt();

    return bridge.streamTurn({
      turn: {
        conversationId: responderInput.conversationId ?? createId(),
        messageId: responderInput.messageId ?? createId(),
        suiteId: input.suiteId,
        turnId: createId(),
      },
      signal: responderInput.signal,
      traceId: responderInput.traceId,
      appendTrace: responderInput.appendTrace,
      messages: [
        ...(!input.suppressPersona ? [createSystemAiChatMessage(systemPrompt)] : []),
        ...responderInput.messages,
      ],
    });
  };
}

function createSystemAiChatMessage(systemPrompt: string): AiChatMessage {
  return {
    role: 'system',
    content: systemPrompt,
    parts: [{ type: 'text', text: systemPrompt }],
  };
}

export async function createDefaultPetChatAiResponder(
  input: CreateDefaultPetChatAiResponderInput = {},
): Promise<PetChatResponder> {
  const aiSettingsStore = input.aiSettingsStore ?? (input.aiSettings ? undefined : await resolveDefaultAiSettingsStore());
  const aiSettings = input.aiSettings ?? resolveAiModelSelection(aiSettingsStore);
  if (!aiSettings || !aiSettings.models?.some((model) => model.enabled && model.id === (input.modelId ?? aiSettings.modelId))) {
    throw new Error("AI connection or model is not configured");
  }
  const credentialStore = input.credentialStore
    ?? await createPersistentAiCredentialStore(createTauriLocalFileAiCredentialPersistence());
  const service = createAiGatewayService({
    env: input.env ?? {},
    credentialStore,
    runTextStream: input.runTextStream ?? createTauriAiTextStreamRunner(),
  });
  const petPreferences = input.aiPersona
    ? undefined
    : loadPetPreferences(resolvePetPreferencesStorage(input.petPreferencesStorage));
  const companionIdentity = petPreferences
    ? resolveActiveSuiteCompanionIdentity(petPreferences)
    : undefined;

  return createPetChatAiResponder({
    service,
    providerId: input.providerId ?? aiSettings.providerId,
    modelId: input.modelId ?? aiSettings.modelId,
    apiFormat: input.apiFormat ?? aiSettings.apiFormat,
    model: input.model ?? findAiSettingsModelMetadata(aiSettings, input.modelId ?? aiSettings.modelId),
    credentialRef: aiSettings.credentialRef,
    credentialPolicy: getAiCredentialPolicyForSettings(aiSettings),
    baseURL: input.baseURL ?? aiSettings.baseURL,
    suiteId: input.suiteId ?? companionIdentity?.suiteId ?? petPreferences?.suiteLibrary.activeSuiteId ?? DEFAULT_SUITE_ID,
    aiPersona: input.aiPersona ?? companionIdentity?.aiPersona,
    suppressPersona: input.suppressPersona,
    createId: input.createId,
  });
}

async function resolveDefaultAiSettingsStore(): Promise<AiSettingsStore | undefined> {
  if (typeof window === 'undefined') {
    return undefined;
  }

  if ('__TAURI_INTERNALS__' in window || '__TAURI__' in window) {
    try {
      return await createTauriAppScopedAiSettingsStore({
        legacyStorage: window.localStorage,
      });
    } catch {
      // Fall back to WebView-local settings when the app-scoped store is unavailable.
    }
  }

  return createStorageAiSettingsStore(window.localStorage);
}

function resolvePetPreferencesStorage(storage: Pick<Storage, 'getItem'> | undefined): Pick<Storage, 'getItem'> {
  if (storage) {
    return storage;
  }

  if (typeof window !== 'undefined') {
    return window.localStorage;
  }

  return {
    getItem() {
      return null;
    },
  };
}

function findAiSettingsModelMetadata(
  aiSettings: { models?: readonly AiConnectionModel[] },
  modelId: string,
): AiConnectionModel | null {
  return aiSettings.models?.find((model) => model.id === modelId) ?? null;
}
