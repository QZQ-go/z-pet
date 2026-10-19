import { type AiCredentialRef, type AiCredentialStore } from '../ai/ai-credential-store';
import type { AiChatMessage, AiChatStreamMessage, AiTextStreamRunner } from '../ai/ai-gateway';
import { type AiGatewayService, createAiGatewayService } from '../ai/ai-gateway-service';
import { createCompanionAgentBridge } from '../ai/companion-agent-bridge';
import { createCompanionGatewayAdapter } from '../ai/companion-gateway-adapter';
import type { AiApiFormat } from '../ai/ai-model-routing';
import type { AiTextStreamProviderId } from '../ai/ai-provider-registry';
import { getAiCredentialPolicyForSettings, type AiCredentialPolicy, type AiServicePresetId } from '../ai/ai-service-preset-catalog';
import {
  type AiConnectionModel,
  type AiSettingsStore,
  type AiSettingsSnapshot,
  resolveAiModelSelection,
} from '../ai/ai-settings-store';
import { getDefaultAiPersistenceBootstrap } from '../ai/ai-persistence-bootstrap';
import { createTauriAiTextStreamRunner } from '../ai/ai-tauri-text-chat-runner';
import {
  createPetAiRuntimeCapabilityPrompt,
  createPetAiPersonaSystemPrompt,
  clonePetAiPersona,
  hasPetAiPersonaContext,
  type PetAiPersona,
} from '../ai/pet-ai-persona';
import {
  clonePetKnowledgeSkill,
  type PetKnowledgeSkill,
} from '../ai/pet-knowledge-skill';
import { assemblePetKnowledgeContextForQuery } from '../ai/pet-knowledge-recall';
import {
  assemblePetSkillMetadataSection,
  assemblePetSkillInvocationSection,
  resolvePetSkillInvocation,
} from '../skills/pet-skill-chat-assembly';
import type { PetChatSkillsSnapshot } from '../skills/pet-skill-contract';
import type { PetChatResponder } from './pet-chat-app';
import {
	assembleAiContextMessages,
	MAX_AI_CONTEXT_CHARS,
	MAX_AI_CONTEXT_MESSAGES,
	MAX_AI_CONTEXT_SUMMARY_CHARS,
} from './pet-chat-ai-message-projection';
import { resolveActiveSuiteCompanionIdentity } from '../state/pet-suite-companion-identity';
import type { PetPreferences } from '../state/pet-preferences';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import { DEFAULT_PET_SUITE_ID } from '../state/pet-preferences-types';

export type PetChatIdFactory = () => string;

export interface CreatePetChatAiResponderInput {
  service: AiGatewayService;
  providerId: AiTextStreamProviderId;
  servicePresetId?: AiServicePresetId;
  modelId: string;
  apiFormat?: AiApiFormat;
  model?: AiConnectionModel | null;
  credentialRef?: AiCredentialRef;
  credentialPolicy?: AiCredentialPolicy;
  baseURL?: string;
  suiteId: string;
  aiPersona?: PetAiPersona;
  /** Suite-owned read-only lore skill; matched excerpts join the system prompt per turn. */
  knowledgeSkill?: PetKnowledgeSkill;
  /** Send-boundary snapshot of enabled agent skills (auto metadata + explicit bodies). */
  skillsSnapshot?: PetChatSkillsSnapshot;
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
  servicePresetId?: AiServicePresetId;
  modelId?: string;
  apiFormat?: AiApiFormat;
  model?: AiConnectionModel | null;
  baseURL?: string;
  suiteId?: string;
  aiPersona?: PetAiPersona;
  knowledgeSkill?: PetKnowledgeSkill;
  skillsSnapshot?: PetChatSkillsSnapshot;
  suppressPersona?: boolean;
  /** 发送边界捕获的 canonical snapshot；由 bootstrap 的 repository service 提供。 */
  petPreferencesSnapshot?: PetPreferences;
  installedAssetRegistry?: InstalledAssetRegistry;
  createId?: PetChatIdFactory;
}

const DEFAULT_SUITE_ID = DEFAULT_PET_SUITE_ID;

function createRandomId(): string {
  return crypto.randomUUID();
}

export function createPetChatAiResponder(input: CreatePetChatAiResponderInput): PetChatResponder {
  const createId = input.createId ?? createRandomId;
  const personaSnapshot = input.aiPersona ? clonePetAiPersona(input.aiPersona) : undefined;
  const knowledgeSkillSnapshot = input.knowledgeSkill ? clonePetKnowledgeSkill(input.knowledgeSkill) : undefined;
  // The skills snapshot is captured at the send boundary (the responder is
  // created once per turn), so mid-turn source edits cannot pollute this
  // turn's metadata or loaded bodies.
  const skillsSnapshot = input.skillsSnapshot;
  const bridge = createCompanionAgentBridge(createCompanionGatewayAdapter(input.service, {
    providerId: input.providerId,
    servicePresetId: input.servicePresetId,
    modelId: input.modelId,
    apiFormat: input.apiFormat,
    model: input.model,
    credentialRef: input.credentialRef,
    credentialPolicy: input.credentialPolicy,
    baseURL: input.baseURL,
  }));

  return (responderInput) => {
    const conversationId = responderInput.conversationId ?? createId();
    const messageId = responderInput.messageId ?? createId();
    let systemPrompt = personaSnapshot && hasPetAiPersonaContext(personaSnapshot)
      ? createPetAiPersonaSystemPrompt(personaSnapshot)
      : createPetAiRuntimeCapabilityPrompt();

    // Lore recall runs per turn against the latest user message; only a
    // small matched excerpt set joins the system prompt, and internal
    // non-character requests never consult the lore skill.
    if (!input.suppressPersona && knowledgeSkillSnapshot) {
      const latestUserQuery = findLatestUserMessageText(responderInput.messages);
      if (latestUserQuery) {
        const knowledgeAssembly = assemblePetKnowledgeContextForQuery({
          skill: knowledgeSkillSnapshot,
          query: latestUserQuery,
          suiteId: input.suiteId,
        });

        if (knowledgeAssembly) {
          systemPrompt = `${systemPrompt}\n\n${knowledgeAssembly.systemPromptSection}`;
          responderInput.appendTrace?.({
            traceId: responderInput.traceId ?? `chat:${conversationId}:${messageId}`,
            conversationId,
            messageId,
            step: 'knowledge-recall',
            result: 'ok',
            payloadSummary: {
              skillFingerprint: knowledgeAssembly.trace.skillFingerprint,
              totalChunks: knowledgeAssembly.trace.totalChunks,
              injectedChars: knowledgeAssembly.trace.injectedChars,
              budgetChars: knowledgeAssembly.trace.budgetChars,
              chunkIndexes: knowledgeAssembly.trace.selectedChunks.map((chunk) => chunk.chunkIndex),
              truncatedCount: knowledgeAssembly.trace.selectedChunks.filter((chunk) => chunk.truncated).length,
              matchReasons: knowledgeAssembly.trace.selectedChunks.map((chunk) => chunk.matchReason),
            },
          });
        }
      }
    }

    // Agent skills follow the same per-turn discipline as lore: visible skills
    // contribute short metadata to the routing context. An explicit `$name`
    // loads a body here; the agent loop can use skills_load on demand.
    // Internal
    // non-character requests never consult skills.
    if (!input.suppressPersona && skillsSnapshot && skillsSnapshot.skills.length > 0) {
      const latestUserQuery = findLatestUserMessageText(responderInput.messages);
      const metadataAssembly = assemblePetSkillMetadataSection(skillsSnapshot);
      if (metadataAssembly) {
        systemPrompt = `${systemPrompt}\n\n${metadataAssembly.systemPromptSection}`;
        responderInput.appendTrace?.({
          traceId: responderInput.traceId ?? `chat:${conversationId}:${messageId}`,
          conversationId,
          messageId,
          step: 'skill-metadata',
          result: 'ok',
          payloadSummary: {
            skillCount: metadataAssembly.trace.skillCount,
            truncatedCount: metadataAssembly.trace.truncatedCount,
            injectedChars: metadataAssembly.trace.injectedChars,
            budgetChars: metadataAssembly.trace.budgetChars,
          },
        });
      }

      if (latestUserQuery) {
        const invocationMatch = resolvePetSkillInvocation(latestUserQuery, skillsSnapshot);
        if (invocationMatch) {
          const invocationAssembly = assemblePetSkillInvocationSection(invocationMatch);
          systemPrompt = `${systemPrompt}\n\n${invocationAssembly.systemPromptSection}`;
          responderInput.appendTrace?.({
            traceId: responderInput.traceId ?? `chat:${conversationId}:${messageId}`,
            conversationId,
            messageId,
            step: 'skill-load',
            result: invocationAssembly.trace.loaded ? 'ok' : 'skipped',
            payloadSummary: invocationAssembly.trace,
          });
        }
      }
    }

    const systemMessage = !input.suppressPersona ? createSystemAiChatMessage(systemPrompt) : undefined;
    const assembledMessages = assembleAiContextMessages(
      systemMessage ? [systemMessage, ...responderInput.messages] : responderInput.messages,
      {
        maxChars: MAX_AI_CONTEXT_CHARS,
        maxMessages: MAX_AI_CONTEXT_MESSAGES,
        summaryMaxChars: MAX_AI_CONTEXT_SUMMARY_CHARS,
        ...(systemMessage ? { preserveMessageIndices: [0] } : {}),
      },
    );

    responderInput.onContextBudget?.(assembledMessages.contextBudget);

    return bridge.streamTurn({
      turn: {
        conversationId,
        messageId,
        suiteId: input.suiteId,
        turnId: responderInput.turnId ?? createId(),
      },
      signal: responderInput.signal,
      traceId: responderInput.traceId,
      appendTrace: responderInput.appendTrace,
      messages: assembledMessages.messages,
    });
  };
}

function findLatestUserMessageText(messages: readonly AiChatStreamMessage[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== 'user') {
      continue;
    }

    if (typeof message.content === 'string' && message.content.trim().length > 0) {
      return message.content;
    }

    const parts = 'parts' in message ? message.parts : [];
    const joined = parts
      .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
      .map((part) => part.text)
      .join('\n')
      .trim();

    return joined.length > 0 ? joined : undefined;
  }

  return undefined;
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
  // ZP-2026-0084：settings / credential 兜底统一走窗口级共享 bootstrap，
  // 不再各自创建第二份持久化实例或回退 WebView localStorage。
  const needsDefaultStores = !input.aiSettingsStore || !input.credentialStore;
  const persistenceOutcome = needsDefaultStores && typeof window !== 'undefined'
    ? await getDefaultAiPersistenceBootstrap().whenSettled()
    : undefined;
  const aiSettingsStore = input.aiSettingsStore
    ?? (input.aiSettings ? undefined
      : persistenceOutcome?.status === 'ready' ? persistenceOutcome.aiSettingsStore : undefined);
  const aiSettings = input.aiSettings ?? resolveAiModelSelection(aiSettingsStore);
  if (!aiSettings || !aiSettings.models?.some((model) => model.enabled && model.id === (input.modelId ?? aiSettings.modelId))) {
    throw new Error("AI connection or model is not configured");
  }
  const credentialStore = input.credentialStore
    ?? (persistenceOutcome?.status === 'ready' ? persistenceOutcome.aiCredentialStore : undefined);
  if (!credentialStore) {
    // Fail closed：AI 持久化不可用时不创建隐式内存凭据实现。
    throw new Error("AI credential store is unavailable");
  }
  const service = createAiGatewayService({
    env: input.env ?? {},
    credentialStore,
    runTextStream: input.runTextStream ?? createTauriAiTextStreamRunner(),
  });
  const petPreferences = input.aiPersona
    ? undefined
    : input.petPreferencesSnapshot;
  const companionIdentity = petPreferences
    ? resolveActiveSuiteCompanionIdentity(petPreferences, input.installedAssetRegistry)
    : undefined;

  return createPetChatAiResponder({
    service,
    providerId: input.providerId ?? aiSettings.providerId,
    servicePresetId: input.servicePresetId ?? aiSettings.servicePresetId,
    modelId: input.modelId ?? aiSettings.modelId,
    apiFormat: input.apiFormat ?? aiSettings.apiFormat,
    model: input.model ?? findAiSettingsModelMetadata(aiSettings, input.modelId ?? aiSettings.modelId),
    credentialRef: aiSettings.credentialRef,
    credentialPolicy: getAiCredentialPolicyForSettings(aiSettings),
    baseURL: input.baseURL ?? aiSettings.baseURL,
    suiteId: input.suiteId ?? companionIdentity?.suiteId ?? petPreferences?.suiteLibrary.activeSuiteId ?? DEFAULT_SUITE_ID,
    aiPersona: input.aiPersona ?? companionIdentity?.aiPersona,
    knowledgeSkill: input.knowledgeSkill ?? companionIdentity?.knowledgeSkill,
    skillsSnapshot: input.skillsSnapshot,
    suppressPersona: input.suppressPersona,
    createId: input.createId,
  });
}

function findAiSettingsModelMetadata(
  aiSettings: { models?: readonly AiConnectionModel[] },
  modelId: string,
): AiConnectionModel | null {
  return aiSettings.models?.find((model) => model.id === modelId) ?? null;
}
