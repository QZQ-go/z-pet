import { createCompanionMemoryPrompt, createTauriCompanionMemoryClient, isCompanionMemoryAvailable, type CompanionMemorySnapshot, type CompanionMemoryClient } from '../assistant/companion-memory';
import { type AiCredentialRef, type AiCredentialStore } from '../ai/ai-credential-store';
import type { AiChatEvent } from '../ai/ai-chat-events';
import type { AiChatMessage, AiChatStreamMessage, AiImageAnalysisRouteSnapshot, AiTextStreamRunner } from '../ai/ai-gateway';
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
import { createAgentExecutionPrompt } from '../ai/agent-execution-prompt';
import {
  clonePetKnowledgeSkill,
  type PetKnowledgeSkill,
} from '../ai/pet-knowledge-skill';
import { assemblePetKnowledgeContextForQuery } from '../ai/pet-knowledge-recall';
import {
  assemblePetSkillMetadataSection,
  assemblePetSkillInvocationSection,
  resolvePetSkillInvocation,
  type PetSkillInvocationAssembly,
  type PetSkillMetadataAssembly,
} from '../skills/pet-skill-chat-assembly';
import type { PetChatSkillsSnapshot } from '../skills/pet-skill-contract';
import type { PetChatResponder } from './pet-chat-app';
import {
	assembleAiContextMessages,
	getAiMessageSize,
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
  /** ZP-2026-0159 C：图像理解用途路线快照；发送边界捕获，未配置为 undefined。 */
  imageAnalysisRoute?: AiImageAnalysisRouteSnapshot;
  suiteId: string;
  aiPersona?: PetAiPersona;
  memorySnapshot?: CompanionMemorySnapshot;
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
  /** ZP-2026-0159 C：显式快照路径自带图像理解路线；省略时从设置存储解析。 */
  imageAnalysisRoute?: AiImageAnalysisRouteSnapshot;
  suiteId?: string;
  aiPersona?: PetAiPersona;
  memorySnapshot?: CompanionMemorySnapshot;
  knowledgeSkill?: PetKnowledgeSkill;
  skillsSnapshot?: PetChatSkillsSnapshot;
  suppressPersona?: boolean;
  /** 发送边界捕获的 canonical snapshot；由 bootstrap 的 repository service 提供。 */
  memoryClient?: CompanionMemoryClient | null;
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
  const memorySnapshot = input.memorySnapshot ? { ...input.memorySnapshot } : undefined;
  if (memorySnapshot && memorySnapshot.suiteId !== input.suiteId) throw new Error("私人记忆归属不匹配，请重试。");
  const bridge = createCompanionAgentBridge(createCompanionGatewayAdapter(input.service, {
    providerId: input.providerId,
    servicePresetId: input.servicePresetId,
    modelId: input.modelId,
    apiFormat: input.apiFormat,
    model: input.model,
    credentialRef: input.credentialRef,
    credentialPolicy: input.credentialPolicy,
    baseURL: input.baseURL,
    ...(input.imageAnalysisRoute ? { imageAnalysisRoute: input.imageAnalysisRoute } : {}),
  }));

  return (responderInput) => {
    const conversationId = responderInput.conversationId ?? createId();
    const messageId = responderInput.messageId ?? createId();
    const traceId = responderInput.traceId ?? `chat:${conversationId}:${messageId}`;
    const appendTrace = responderInput.appendTrace;
    // Fixed-order system blocks. The host execution contract and companion
    // prompt are separate required blocks retained whole for this turn; lore
    // excerpts and Skill metadata are optional
    // and keep their boundaries only while recent conversation still fits. An
    // explicitly invoked guide is required for this turn and is shortened with a
    // visible marker before history gives way.
    const systemBlocks: AiChatStreamMessage[] = [];
    // Internal non-character requests supply their own instructions and never
    // receive the pet conversation rules.
    if (!input.suppressPersona) {
      systemBlocks.push(createSystemAiChatMessage(createAgentExecutionPrompt()));
      const personaPrompt = personaSnapshot && hasPetAiPersonaContext(personaSnapshot)
        ? createPetAiPersonaSystemPrompt(personaSnapshot)
        : createPetAiRuntimeCapabilityPrompt();
      systemBlocks.push(createSystemAiChatMessage(personaPrompt));
    }
    if (!input.suppressPersona && memorySnapshot) {
      systemBlocks.push(createSystemAiChatMessage(createCompanionMemoryPrompt(memorySnapshot)));
    }
    const fixedSystemBlockChars = systemBlocks.reduce((sum, block) => sum + getAiMessageSize(block), 0);
    const optionalBlockIndices: number[] = [];
    const latestUserQuery = input.suppressPersona ? undefined : findLatestUserMessageText(responderInput.messages);
    let loreBlockIndex: number | undefined;
    let knowledgeAssembly: ReturnType<typeof assemblePetKnowledgeContextForQuery> | undefined;
    let metadataBlockIndex: number | undefined;
    let metadataAssembly: PetSkillMetadataAssembly | undefined;

    // Lore recall runs per turn against the latest user message; only a
    // small matched excerpt set joins the system prompt, and internal
    // non-character requests never consult the lore skill.
    if (!input.suppressPersona && knowledgeSkillSnapshot && latestUserQuery) {
      const loreAssembly = assemblePetKnowledgeContextForQuery({
        skill: knowledgeSkillSnapshot,
        query: latestUserQuery,
        suiteId: input.suiteId,
      });

      if (loreAssembly) {
        knowledgeAssembly = loreAssembly;
        loreBlockIndex = systemBlocks.length;
        optionalBlockIndices.push(systemBlocks.length);
        systemBlocks.push(createSystemAiChatMessage(loreAssembly.systemPromptSection));
      }
    }

    // Agent skills follow the same per-turn discipline as lore: visible skills
    // contribute short metadata to the routing context. An explicit `$name`
    // loads a body here; the agent loop can use skills_load on demand. Internal
    // non-character requests never consult skills.
    if (!input.suppressPersona && skillsSnapshot && skillsSnapshot.skills.length > 0) {
      const skillMetadataAssembly = assemblePetSkillMetadataSection(skillsSnapshot);
      if (skillMetadataAssembly) {
        metadataAssembly = skillMetadataAssembly;
        metadataBlockIndex = systemBlocks.length;
        optionalBlockIndices.push(systemBlocks.length);
        systemBlocks.push(createSystemAiChatMessage(skillMetadataAssembly.systemPromptSection));
      }
    }

    const invocationMatch = latestUserQuery && skillsSnapshot
      ? resolvePetSkillInvocation(latestUserQuery, skillsSnapshot)
      : undefined;
    let invocationAssembly: PetSkillInvocationAssembly | undefined;
    if (invocationMatch) {
      // The explicitly invoked guide is required for this turn, so it may use
      // everything the persona block and the current request leave free; older
      // history and the optional blocks give way first.
      const guideBudgetChars = MAX_AI_CONTEXT_CHARS
        - fixedSystemBlockChars
        - resolveCurrentTurnCharCount(responderInput.messages);
      invocationAssembly = assemblePetSkillInvocationSection(invocationMatch, { maxChars: guideBudgetChars });
      if (invocationAssembly) {
        systemBlocks.push(createSystemAiChatMessage(invocationAssembly.systemPromptSection));
      }
    }

    const assembledMessages = assembleAiContextMessages(
      systemBlocks.length > 0 ? [...systemBlocks, ...responderInput.messages] : responderInput.messages,
      {
        maxChars: MAX_AI_CONTEXT_CHARS,
        maxMessages: MAX_AI_CONTEXT_MESSAGES,
        summaryMaxChars: MAX_AI_CONTEXT_SUMMARY_CHARS,
        ...(systemBlocks.length > 0 ? {
          // Optional blocks are only candidates: the projection keeps them whole
          // when recent conversation leaves room and drops them whole when not.
          preserveMessageIndices: systemBlocks
            .map((_block, index) => index)
            .filter((index) => !optionalBlockIndices.includes(index)),
          optionalMessageIndices: optionalBlockIndices,
        } : {}),
      },
    );

    // Traces describe what this request actually carries: an optional block that
    // the budget dropped is reported as skipped, never as injected.
    if (knowledgeAssembly) {
      const injected = loreBlockIndex !== undefined && assembledMessages.messages.includes(systemBlocks[loreBlockIndex]);
      appendTrace?.({
        traceId,
        conversationId,
        messageId,
        step: 'knowledge-recall',
        result: injected ? 'ok' : 'skipped',
        ...(injected ? {} : { reason: 'context-budget' }),
        payloadSummary: {
          skillFingerprint: knowledgeAssembly.trace.skillFingerprint,
          totalChunks: knowledgeAssembly.trace.totalChunks,
          injectedChars: knowledgeAssembly.trace.injectedChars,
          budgetChars: knowledgeAssembly.trace.budgetChars,
          chunkIndexes: knowledgeAssembly.trace.selectedChunks.map((chunk) => chunk.chunkIndex),
          truncatedCount: knowledgeAssembly.trace.selectedChunks.filter((chunk) => chunk.truncated).length,
          matchReasons: knowledgeAssembly.trace.selectedChunks.map((chunk) => chunk.matchReason),
          injected,
        },
      });
    }

    if (metadataAssembly) {
      const injected = metadataBlockIndex !== undefined && assembledMessages.messages.includes(systemBlocks[metadataBlockIndex]);
      appendTrace?.({
        traceId,
        conversationId,
        messageId,
        step: 'skill-metadata',
        result: injected ? 'ok' : 'skipped',
        ...(injected ? {} : { reason: 'context-budget' }),
        payloadSummary: {
          skillCount: metadataAssembly.trace.skillCount,
          truncatedCount: metadataAssembly.trace.truncatedCount,
          injectedChars: metadataAssembly.trace.injectedChars,
          budgetChars: metadataAssembly.trace.budgetChars,
          injected,
        },
      });
    }

    if (invocationMatch) {
      appendTrace?.({
        traceId,
        conversationId,
        messageId,
        step: 'skill-load',
        result: invocationAssembly?.trace.loaded ? 'ok' : 'skipped',
        ...(invocationAssembly ? {} : { reason: 'context-budget' }),
        payloadSummary: invocationAssembly?.trace ?? {
          skillId: invocationMatch.skill.skillId,
          fingerprint: invocationMatch.skill.fingerprint,
          sourceKind: invocationMatch.skill.skillId.split('/')[0] ?? 'unknown',
          loaded: false,
          truncated: false,
          bodyChars: 0,
          budgetChars: 0,
          budgetLimited: false,
        },
      });
    }

    // Required blocks and the current request either fit together or the turn is
    // refused with an explicit over-limit result; the request is never sent with
    // a shortened question or a silently missing guide.
    if (assembledMessages.overLimit || (invocationMatch && !invocationAssembly)) {
      responderInput.onContextBudget?.('over-limit');
      appendTrace?.({
        traceId,
        conversationId,
        messageId,
        step: 'request-assembly',
        result: 'rejected',
        reason: invocationMatch && !invocationAssembly ? 'skill-guide-budget' : 'context-budget',
        payloadSummary: {
          requiredChars: assembledMessages.totalCharCount,
          maxChars: assembledMessages.maxChars,
          requiredMessages: assembledMessages.messages.length,
          guideRequested: Boolean(invocationMatch),
        },
      });
      return createContextOverLimitStream(conversationId, messageId);
    }

    // A reduced or shortened assembly leaves one record of what actually went
    // out; an untouched request needs no extra trace.
    const omittedOptionalBlocks = optionalBlockIndices
      .filter((index) => !assembledMessages.messages.includes(systemBlocks[index]))
      .length;
    const guideTruncated = Boolean(invocationAssembly?.trace.truncated);
    if (assembledMessages.contextBudget !== 'full' || omittedOptionalBlocks > 0 || guideTruncated) {
      appendTrace?.({
        traceId,
        conversationId,
        messageId,
        step: 'request-assembly',
        result: 'ok',
        payloadSummary: {
          contextBudget: assembledMessages.contextBudget,
          systemBlocks: systemBlocks.length,
          omittedOptionalBlocks,
          guideIncluded: Boolean(invocationAssembly),
          guideTruncated,
          totalCharCount: assembledMessages.totalCharCount,
          maxChars: assembledMessages.maxChars,
          // Scope: the WebView's initial request. Pi appends its own capability
          // text, dynamic context and tool schemas, and later tool results are
          // outside this budget as well.
          budgetScope: 'frontend-initial-request',
        },
      });
    }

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

/**
 * Character count of the turn the model must answer, resolved with the same rule
 * as the projection: the newest user message, else the last message.
 */
function resolveCurrentTurnCharCount(messages: readonly AiChatStreamMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === 'user') return getAiMessageSize(messages[index]);
  }
  return messages.length > 0 ? getAiMessageSize(messages[messages.length - 1]) : 0;
}

/** Refuses the turn locally: the model is never asked a shortened question. */
async function* createContextOverLimitStream(conversationId: string, messageId: string): AsyncIterable<AiChatEvent> {
  yield { type: 'chat-failed', conversationId, messageId, error: 'context-over-limit', recoverable: true };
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

  const suiteId = input.suiteId ?? companionIdentity?.suiteId ?? petPreferences?.suiteLibrary.activeSuiteId ?? DEFAULT_SUITE_ID;
  // Both full chat and quick input capture their suite at the send boundary.
  // A host failure must abort the send, never look like empty memory.
  const memoryClient = input.memoryClient === null ? undefined : input.memoryClient ?? (isCompanionMemoryAvailable() ? createTauriCompanionMemoryClient() : undefined);
  let memorySnapshot = input.suppressPersona ? undefined : input.memorySnapshot;
  if (!input.suppressPersona && !memorySnapshot && memoryClient) {
    try { memorySnapshot = await memoryClient.read({ suiteId }); }
    catch { throw new Error('私人记忆读取失败，本轮尚未发送。请重试。'); }
  }
  if (memorySnapshot && memorySnapshot.suiteId !== suiteId) throw new Error('私人记忆归属不匹配，请重试。');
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
    // ZP-2026-0159 C：图像理解用途在发送边界解析为一次性路线快照；
    // 未配置或所选连接/模型已失效时保持未配置，模型不会看到 analyze_image。
    imageAnalysisRoute: input.imageAnalysisRoute ?? resolveImageUnderstandingRoute(aiSettingsStore),
    suiteId,
    memorySnapshot,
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

/**
 * ZP-2026-0159 C：把图像理解用途选择解析为委托分析路线快照。沿用主选择
 * 的解析规则（连接与模型必须启用有效），不做模型名称猜测；sanitize 层
 * 已保证只可能选中显式 supportsVision 的模型。
 */
function resolveImageUnderstandingRoute(
  store: AiSettingsStore | undefined,
): AiImageAnalysisRouteSnapshot | undefined {
  const selection = store?.getImageUnderstandingModel();
  if (!selection) return undefined;
  const configuration = resolveAiModelSelection(store, selection);
  if (!configuration) return undefined;
  return {
    providerId: configuration.providerId,
    modelId: selection.modelId,
    ...(configuration.apiFormat ? { apiFormat: configuration.apiFormat } : {}),
    ...(configuration.baseURL ? { baseURL: configuration.baseURL } : {}),
    ...(configuration.credentialRef ? { credentialRef: configuration.credentialRef } : {}),
    credentialPolicy: getAiCredentialPolicyForSettings(configuration),
    ...(configuration.servicePresetId ? { servicePresetId: configuration.servicePresetId } : {}),
  };
}
