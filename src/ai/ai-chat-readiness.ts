import { invoke } from '@tauri-apps/api/core';
import { getAiProvider } from './ai-provider-registry';
import { getAiCredentialPolicyForSettings } from './ai-service-preset-catalog';
import type { AiSettingsConfiguration, AiSettingsSnapshot } from './ai-settings-store';

export type AiCredentialStatus = 'available' | 'missing' | 'unavailable';
export type AiCredentialStatusReader = (settings: AiSettingsSnapshot) => Promise<AiCredentialStatus>;
/**
 * ZP-2026-0088：readiness 只证明"结构上已配置"（模型启用、地址合法、凭据存在），
 * 不证明服务端真的有该模型或账号有权使用。是否测通不决定 readiness，
 * 也不在 composer 追加提示；真实失败由消息区的错误反馈说明。
 */
export type AiChatReadiness = {
  status: 'ready' | 'checking' | 'blocked';
  message: string;
  retryable?: boolean;
};

export function resolveAiChatReadiness(
  settings: AiSettingsConfiguration | undefined,
  credentialStatus: AiCredentialStatus | 'checking',
): AiChatReadiness {
  if (!settings) return { status: 'blocked', message: '尚未配置或启用 AI 连接' };
  if (!settings.models.some((model) => model.enabled && model.id === settings.modelId)) {
    return { status: 'blocked', message: '请在 AI 设置中选择并启用模型' };
  }
  const provider = getAiProvider(settings.providerId);
  if (provider.requiresBaseUrl) {
    try {
      const url = new URL(settings.baseURL || provider.defaultBaseURL || '');
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    } catch {
      return { status: 'blocked', message: '请补全 AI 连接的 API 地址' };
    }
  }
  if (getAiCredentialPolicyForSettings(settings) !== 'required') {
    return { status: 'ready', message: '' };
  }
  if (credentialStatus === 'checking') return { status: 'checking', message: '正在检查 AI 配置…' };
  if (credentialStatus === 'missing') return { status: 'blocked', message: '请补充当前 AI 连接的 API Key' };
  if (credentialStatus === 'unavailable') return { status: 'blocked', message: '暂时无法读取 AI 凭据，请重试', retryable: true };
  return { status: 'ready', message: '' };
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
