import { invoke } from '@tauri-apps/api/core';
import { getAiProvider } from './ai-provider-registry';
import { getAiCredentialPolicyForSettings } from './ai-service-preset-catalog';
import { resolveAiModelPoolCandidates, type AiSettingsConfiguration, type AiSettingsSnapshot, type AiSettingsStore } from './ai-settings-store';

export type AiCredentialStatus = 'available' | 'missing' | 'unavailable';
export type AiCredentialStatusReader = (settings: AiSettingsSnapshot) => Promise<AiCredentialStatus>;
export type AiChatBlockedReason = 'empty-pool' | 'disabled' | 'missing-address' | 'missing-key' | 'credential-read-error';
/**
 * ZP-2026-0088：readiness 只证明"结构上已配置"（模型启用、地址合法、凭据存在），
 * 不证明服务端真的有该模型或账号有权使用。是否测通不决定 readiness，
 * 也不在 composer 追加提示；真实失败由消息区的错误反馈说明。
 */
export type AiChatReadiness = {
  status: 'ready' | 'checking' | 'blocked';
  message: string;
  retryable?: boolean;
  reason?: AiChatBlockedReason;
  configurationId?: string;
};

export type AiModelPoolReadiness = {
  configuration?: AiSettingsConfiguration;
  readiness: AiChatReadiness;
};

export function resolveAiChatReadiness(
  settings: AiSettingsConfiguration | undefined,
  credentialStatus: AiCredentialStatus | 'checking',
): AiChatReadiness {
  if (!settings) return { status: 'blocked', reason: 'empty-pool', message: '尚未配置或启用 AI 连接' };
  if (!settings.models.some((model) => model.enabled && model.id === settings.modelId)) {
    return { status: 'blocked', reason: 'disabled', configurationId: settings.id, message: '请在 AI 设置中选择并启用模型' };
  }
  const provider = getAiProvider(settings.providerId);
  if (provider.requiresBaseUrl) {
    try {
      const url = new URL(settings.baseURL || provider.defaultBaseURL || '');
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    } catch {
      return { status: 'blocked', reason: 'missing-address', configurationId: settings.id, message: '请补全 AI 连接的 API 地址' };
    }
  }
  if (getAiCredentialPolicyForSettings(settings) !== 'required') {
    return { status: 'ready', message: '' };
  }
  if (credentialStatus === 'checking') return { status: 'checking', message: '正在检查 AI 配置…' };
  if (credentialStatus === 'missing') return { status: 'blocked', reason: 'missing-key', configurationId: settings.id, message: '请补充当前 AI 连接的 API Key' };
  if (credentialStatus === 'unavailable') return { status: 'blocked', reason: 'credential-read-error', configurationId: settings.id, message: '暂时无法读取 AI 凭据，请重试', retryable: true };
  return { status: 'ready', message: '' };
}

function emptyModelPoolReadiness(store: AiSettingsStore | undefined): AiChatReadiness {
  if (store?.getModelPoolOrder().length) {
    return { status: 'blocked', reason: 'disabled', message: '请在 AI 设置中启用模型' };
  }
  return { status: 'blocked', reason: 'empty-pool', message: '请先在 AI 设置中添加模型' };
}

/** Uses known status only, waiting at the first route whose credentials are still being checked. */
export function inspectAiModelPoolReadiness(
  store: AiSettingsStore | undefined,
  readStatusSync?: (settings: AiSettingsConfiguration) => AiCredentialStatus | 'checking',
): AiModelPoolReadiness {
  let firstBlocked: AiChatReadiness | undefined;
  for (const { configuration } of resolveAiModelPoolCandidates(store)) {
    const initial = resolveAiChatReadiness(configuration, 'checking');
    let readiness = initial;
    if (initial.status === 'checking' && readStatusSync) {
      readiness = resolveAiChatReadiness(configuration, readStatusSync(configuration));
    }
    if (readiness.status !== 'blocked') return { configuration, readiness };
    if (readiness.retryable) return { readiness };
    firstBlocked ??= readiness;
  }
  return { readiness: firstBlocked ?? emptyModelPoolReadiness(store) };
}

/** Checks each candidate in order. Unknown credential state stops selection until retry. */
export async function resolveAiModelPoolReadiness(
  store: AiSettingsStore | undefined,
  readStatus?: AiCredentialStatusReader,
  isCurrent: () => boolean = () => true,
): Promise<AiModelPoolReadiness | undefined> {
  if (!isCurrent()) return undefined;
  let firstBlocked: AiChatReadiness | undefined;
  for (const { configuration } of resolveAiModelPoolCandidates(store)) {
    let readiness = resolveAiChatReadiness(configuration, 'checking');
    if (readiness.status === 'checking') {
      let credentialStatus: AiCredentialStatus = 'available';
      if (readStatus) {
        try {
          credentialStatus = await readStatus(configuration);
        } catch {
          credentialStatus = 'unavailable';
        }
      }
      if (!isCurrent()) return undefined;
      readiness = resolveAiChatReadiness(configuration, credentialStatus);
    }
    if (readiness.status === 'ready') return { configuration, readiness };
    if (readiness.retryable) return { readiness };
    firstBlocked ??= readiness;
  }
  return { readiness: firstBlocked ?? emptyModelPoolReadiness(store) };
}

/** Native credential lookup returns only presence, never the key or an upstream response. */
export const readAiCredentialStatus: AiCredentialStatusReader = async (settings) => {
  if (getAiCredentialPolicyForSettings(settings) !== 'required') return 'available';
  try {
    const present = await invoke<unknown>('ai_has_chat_credential', {
      providerId: settings.providerId,
      credentialRef: settings.credentialRef,
    });
    return present === true ? 'available' : present === false ? 'missing' : 'unavailable';
  } catch {
    return 'unavailable';
  }
};
