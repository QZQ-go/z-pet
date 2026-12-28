import {
  inspectAiModelPoolReadiness, resolveAiChatReadiness, resolveAiModelPoolReadiness,
  type AiCredentialStatus, type AiCredentialStatusReader, type AiChatReadiness, type AiModelPoolReadiness,
} from '../ai/ai-chat-readiness';
import type { AiModelSelection, AiSettingsConfiguration, AiSettingsSnapshot, AiSettingsStore } from '../ai/ai-settings-store';
import { getChatModelKey, getModelSwitchOptions } from './pet-chat-ai-routing-state';
import type { PetChatSession } from './pet-chat-session-state';

interface PetChatReadinessOptions {
  aiSettingsStore: AiSettingsStore | undefined;
  requiresConfiguration: boolean;
  readCredentialStatus: AiCredentialStatusReader | undefined;
  aiPersistenceFailure: { reason: 'timeout' | 'load-failed' } | undefined;
  isConversationPersistenceUnavailable: boolean;
  isHostedChatUnavailable: boolean;
  isDisposed: () => boolean;
  getActiveSession: () => PetChatSession | undefined;
  getCurrentAiSettings: () => AiSettingsConfiguration | undefined;
  getSessionModelSelection: (session: PetChatSession) => AiModelSelection | null | undefined;
  isUnboundEmptySession: (session: PetChatSession) => boolean;
  getStoredSelection: (session: PetChatSession) => AiModelSelection | null | undefined;
  getDraftSelection: (session: PetChatSession) => AiModelSelection | undefined;
  pinDraftSelection: (session: PetChatSession, selection: AiModelSelection) => void;
  isSubmissionBlocked: () => boolean;
  isReplacementBlocked: () => boolean;
  onSettingsKeyChange: () => void;
  syncAssistantRoute: (route: Pick<AiSettingsSnapshot, 'providerId' | 'modelId' | 'apiFormat' | 'baseURL'> | undefined, refreshStore: boolean) => void;
  render: () => void;
}

export function createPetChatReadiness({
  aiSettingsStore, requiresConfiguration, readCredentialStatus, aiPersistenceFailure,
  isConversationPersistenceUnavailable, isHostedChatUnavailable, isDisposed, getActiveSession,
  getCurrentAiSettings, getSessionModelSelection, isUnboundEmptySession, getStoredSelection,
  getDraftSelection, pinDraftSelection, isSubmissionBlocked, isReplacementBlocked,
  onSettingsKeyChange, syncAssistantRoute, render,
}: PetChatReadinessOptions) {
  let credentialStatus: AiCredentialStatus | 'checking' = readCredentialStatus ? 'checking' : 'available';
  let credentialSettingsKey = '';
  let readinessRevision = 0;
  let isCheckingSubmission = false;
  let settingsRefreshFailed = false;
  let renderedReadinessKey = '';
  let submissionCheckOwner: object | undefined;

  let poolDefaultSelection: AiModelSelection | undefined;
  let poolDefaultSettingsKey = '';
  let poolDefaultReadiness: AiChatReadiness = { status: 'checking', message: '正在检查 AI 配置…' };

  function getPoolSettingsKey(): string {
    return JSON.stringify([
      aiSettingsStore?.getModelPoolOrder() ?? [],
      aiSettingsStore?.getConfigurations().map(({ id, models, providerId, baseURL, credentialRef, authPolicy, servicePresetId }) =>
        [id, providerId, baseURL, credentialRef, authPolicy, servicePresetId, models]),
    ]);
  }

  function settingsKey(): string {
    const settings = getCurrentAiSettings();
    if (!settings) return '';
    const model = settings.models?.find((candidate) => candidate.id === settings.modelId);
    return JSON.stringify([
      settings.id, settings.providerId, settings.servicePresetId, settings.modelId,
      settings.apiFormat, settings.baseURL, settings.authPolicy, settings.credentialRef, model,
    ]);
  }

  function applyPoolReadiness(result: AiModelPoolReadiness, poolKey: string): void {
    const { readiness, configuration } = result;
    poolDefaultSettingsKey = poolKey;
    poolDefaultReadiness = readiness;
    poolDefaultSelection = readiness.status === 'ready' && configuration
      ? { configurationId: configuration.id, modelId: configuration.modelId }
      : undefined;
    const session = getActiveSession();
    if (session && isUnboundEmptySession(session) && poolDefaultSelection) {
      credentialSettingsKey = settingsKey();
      credentialStatus = 'available';
      pinDraftSelection(session, poolDefaultSelection);
    }
  }

  function readinessRenderKey(): string {
    return JSON.stringify([settingsKey(), getReadiness(), poolDefaultSelection, poolDefaultReadiness, aiSettingsStore?.getConfigurations().map((item) => [item.id, item.serviceName, item.models]), aiSettingsStore?.getImageUnderstandingModel() ?? null]);
  }

  function renderReadinessChange(): void {
    if (renderedReadinessKey !== readinessRenderKey()) render();
  }

  function getReplacementModel(readiness: AiChatReadiness) {
    const session = getActiveSession();
    const selection = session && getSessionModelSelection(session);
    if (readiness.status !== 'blocked' || !selection || !poolDefaultSelection || !aiSettingsStore
      || poolDefaultSettingsKey !== getPoolSettingsKey() || getChatModelKey(selection) === getChatModelKey(poolDefaultSelection)
      || readiness.retryable || isReplacementBlocked()) return undefined;
    const options = getModelSwitchOptions(aiSettingsStore);
    return options.find((candidate) => candidate.key === getChatModelKey(poolDefaultSelection!));
  }

  function getAiSetupReadiness(readiness: AiChatReadiness): AiChatReadiness {
    if (readiness.reason || readiness.retryable) return readiness;
    const session = getActiveSession();
    if (session && getSessionModelSelection(session) && poolDefaultSettingsKey === getPoolSettingsKey()
      && poolDefaultReadiness.status === 'blocked') return poolDefaultReadiness;
    return readiness;
  }

  function getReadiness(): AiChatReadiness {
    if (isConversationPersistenceUnavailable) {
      return { status: 'blocked', message: '聊天记录存储暂不可用，发送已暂停；草稿已保留，请重试。', retryable: true };
    }
    if (!requiresConfiguration) return { status: 'ready', message: '' }; // Explicitly injected/demo surface.
    if (aiPersistenceFailure) {
      // 存储级降级优先于“尚未配置”：不能把读取失败误报成配置缺失。
      return {
        status: 'blocked',
        message: aiPersistenceFailure.reason === 'timeout'
          ? 'AI 配置存储加载超时，正在后台继续读取；也可稍后重试。'
          : 'AI 配置存储暂不可用，无法读取本机设置与凭据；请重试或检查本机存储权限。',
        retryable: true,
      };
    }
    if (settingsRefreshFailed) return { status: 'blocked', message: '暂时无法读取 AI 配置，请重试', retryable: true };
    const settings = getCurrentAiSettings();
    const activeSession = getActiveSession();
    const storedSelection = activeSession && getStoredSelection(activeSession);
    const draftSelection = activeSession && getDraftSelection(activeSession);
    if (storedSelection && draftSelection && getChatModelKey(storedSelection) !== getChatModelKey(draftSelection)) {
      return { status: 'blocked', message: '此会话已在其他窗口使用另一模型，请重新选择。草稿已保留。' };
    }
    if (aiSettingsStore && activeSession && isUnboundEmptySession(activeSession)) {
      if (poolDefaultSettingsKey !== getPoolSettingsKey()) return { status: 'checking', message: '正在检查 AI 配置…' };
      if (poolDefaultReadiness.status === 'ready' && isHostedChatUnavailable) {
        return { status: 'blocked', message: '聊天服务暂不可用，发送已暂停。' };
      }
      return poolDefaultReadiness;
    }
    if (!settings && activeSession && getSessionModelSelection(activeSession)) {
      const readiness: AiChatReadiness = { status: 'blocked', message: '此会话的模型已不可用，请重新选择' };
      return getAiSetupReadiness(readiness);
    }
    if (!settings) {
      const configurations = aiSettingsStore?.getConfigurations() ?? [];
      if (configurations.length > 0) {
        const hasEnabledModel = configurations.some((configuration) => configuration.models.some((model) => model.enabled));
        return { status: 'blocked', message: hasEnabledModel ? '请选择聊天模型' : '请在 AI 设置中添加或启用模型' };
      }
    }
    const status = readCredentialStatus && settingsKey() !== credentialSettingsKey
      ? 'checking' : credentialStatus;
    const readiness = resolveAiChatReadiness(settings, status);
    return readiness.status === 'ready' && isHostedChatUnavailable
      ? { status: 'blocked', message: '聊天服务暂不可用，发送已暂停。' }
      : readiness;
  }

  async function refreshReadiness(refreshStore = false): Promise<void> {
    const revision = ++readinessRevision;
    if (refreshStore) {
      let failed = false;
      try { await aiSettingsStore?.refresh?.(); }
      catch { failed = true; }
      if (isDisposed() || revision !== readinessRevision) return;
      settingsRefreshFailed = failed;
    }
    if (isDisposed() || revision !== readinessRevision) return;
    const activeSession = getActiveSession();
    const poolKey = getPoolSettingsKey();
    const isCurrent = () => !isDisposed() && revision === readinessRevision && poolKey === getPoolSettingsKey();
    const needsPoolDefault = Boolean(activeSession && isUnboundEmptySession(activeSession));
    if (aiSettingsStore && poolDefaultSettingsKey !== poolKey) {
      applyPoolReadiness(inspectAiModelPoolReadiness(aiSettingsStore, readCredentialStatus ? undefined : () => 'available'), poolKey);
      renderReadinessChange();
    }
    if (needsPoolDefault && aiSettingsStore && readCredentialStatus) {
      const poolResult = await resolveAiModelPoolReadiness(aiSettingsStore, readCredentialStatus, isCurrent);
      if (!poolResult || !isCurrent()) return;
      applyPoolReadiness(poolResult, poolKey);
    }
    const settings = getCurrentAiSettings();
    syncAssistantRoute(settings ? {
      providerId: settings.providerId, modelId: settings.modelId, apiFormat: settings.apiFormat, baseURL: settings.baseURL,
    } : undefined, refreshStore);
    const nextSettingsKey = settingsKey();
    if (credentialSettingsKey !== nextSettingsKey) {
      credentialStatus = readCredentialStatus ? 'checking' : 'available';
      onSettingsKeyChange();
    }
    credentialSettingsKey = nextSettingsKey;
    renderReadinessChange();
    if (!needsPoolDefault && settings && readCredentialStatus && resolveAiChatReadiness(settings, 'checking').status === 'checking') {
      let nextStatus: AiCredentialStatus;
      try { nextStatus = await readCredentialStatus(settings); }
      catch { nextStatus = 'unavailable'; }
      if (!isCurrent() || nextSettingsKey !== settingsKey()) return;
      credentialStatus = nextStatus;
    }
    if (!isCurrent()) return;
    const selection = activeSession && getSessionModelSelection(activeSession);
    if (!needsPoolDefault && aiSettingsStore && selection && getReadiness().status === 'blocked') {
      const result = await resolveAiModelPoolReadiness(aiSettingsStore, readCredentialStatus, isCurrent);
      if (!result || !isCurrent()) return;
      applyPoolReadiness(result, poolKey);
    }
    renderReadinessChange();
  }

  async function prepareChatSubmission(): Promise<boolean> {
    if (isCheckingSubmission || isDisposed() || isSubmissionBlocked()) return false;
    const operationOwner = {};
    submissionCheckOwner = operationOwner;
    isCheckingSubmission = true;
    try {
      if (requiresConfiguration) await refreshReadiness(true);
    return getReadiness().status === 'ready' && !isDisposed() && !isSubmissionBlocked();
    } finally {
    if (submissionCheckOwner === operationOwner) {
      submissionCheckOwner = undefined;
      isCheckingSubmission = false;
    }
    }
  }

  return {
    get: getReadiness,
    getPoolSelection() {
      return poolDefaultSettingsKey === getPoolSettingsKey() && poolDefaultReadiness.status === 'ready'
        ? poolDefaultSelection : undefined;
    },
    getReplacementModel,
    isCheckingSubmission: () => isCheckingSubmission,
    renderIfChanged: renderReadinessChange,
    markRendered() { renderedReadinessKey = readinessRenderKey(); },
    refresh: refreshReadiness,
    async refreshStore() {
      await aiSettingsStore?.refresh?.();
      if (!isDisposed()) settingsRefreshFailed = false;
    },
    refreshIfStale() {
      if (isDisposed() || (settingsKey() === credentialSettingsKey
        && (!aiSettingsStore || poolDefaultSettingsKey === getPoolSettingsKey()))) return;
      const revision = readinessRevision;
      queueMicrotask(() => {
        if (!isDisposed() && revision === readinessRevision) void refreshReadiness();
      });
    },
    prepareSubmission: prepareChatSubmission,
    resetSubmissionCheck() {
      submissionCheckOwner = undefined;
      isCheckingSubmission = false;
    },
    invalidate() { readinessRevision += 1; },
    settingsKey,
  };
}
