import { invoke } from '@tauri-apps/api/core';
import { bootstrapAiPersistence } from '../ai/ai-persistence-bootstrap';

/**
 * ZP-2026-0084 隔离 E2E view：`?view=e2e-ai-persistence`（Rust 侧由
 * `ZPET_AI_PERSISTENCE_E2E=1` 导航进入；编排脚本以隔离 HOME 启动，凭据
 * 只写入 e2e 专用 `~/.zpet/credentials.json`，不触碰真实用户凭据）。
 *
 * action=save 走与控制台保存流程同序的三步（saveConfiguration →
 * setCredential → flush），action=read 冷启动读回同一连接与凭据状态；
 * 结果经 `e2e_report_result` 打印（`ZPET_E2E_RESULT:` 行），用于桌面
 * 重启一致性验收。
 */

const E2E_CONNECTION_SERVICE_NAME = 'zpet-ai-persistence-e2e';
const E2E_MODEL_ID = 'e2e-model';

interface E2eAiPersistenceSummary {
  status: string;
  operation: string;
  configurationId: string | null;
  credentialRef: string | null;
  modelId: string | null;
  credentialStatus: string | null;
  nativeCredentialPresent: boolean | null;
}

async function report(root: HTMLElement, summary: E2eAiPersistenceSummary): Promise<void> {
  root.dataset.e2eAiPersistenceStatus = summary.status;
  try {
    await invoke('e2e_report_result', { payload: JSON.stringify(summary) });
  } catch {
    // 通道失败时结果仍留在 DOM，供人工检查。
  }
}

export async function mountE2eAiPersistenceView(root: HTMLElement): Promise<void> {
  const action = new URL(window.location.href).searchParams.get('action') ?? 'read';
  const bootstrap = bootstrapAiPersistence();
  const outcome = await bootstrap.whenSettled();

  if (outcome.status !== 'ready') {
    await report(root, {
      status: `bootstrap-${outcome.status}-${outcome.reason}`,
      operation: action,
      configurationId: null,
      credentialRef: null,
      modelId: null,
      credentialStatus: null,
      nativeCredentialPresent: null,
    });
    return;
  }

  const { aiSettingsStore, aiCredentialStore } = outcome;

  if (action === 'save') {
    try {
      const saved = aiSettingsStore.saveConfiguration({
        providerId: 'openai-compatible',
        serviceName: E2E_CONNECTION_SERVICE_NAME,
        modelId: E2E_MODEL_ID,
        modelIds: [E2E_MODEL_ID],
        baseURL: 'https://e2e.invalid/v1',
      });
      await aiCredentialStore.setCredential(saved.credentialRef, 'e2e-placeholder-key');
      await aiSettingsStore.flush?.();
      await report(root, {
        status: 'saved',
        operation: 'save',
        configurationId: saved.id,
        credentialRef: saved.credentialRef,
        modelId: saved.modelId,
        credentialStatus: 'configured',
        nativeCredentialPresent: true,
      });
    } catch (error) {
      await report(root, {
        status: `save-failed-${error instanceof Error ? error.message : 'unknown'}`,
        operation: 'save',
        configurationId: null,
        credentialRef: null,
        modelId: null,
        credentialStatus: null,
        nativeCredentialPresent: null,
      });
    }
    return;
  }

  const configuration = aiSettingsStore
    .getConfigurations()
    .find((candidate) => candidate.serviceName === E2E_CONNECTION_SERVICE_NAME);
  if (!configuration) {
    await report(root, {
      status: 'read-missing-connection',
      operation: 'read',
      configurationId: null,
      credentialRef: null,
      modelId: null,
      credentialStatus: null,
      nativeCredentialPresent: null,
    });
    return;
  }

  let nativeCredentialPresent: boolean | null = null;
  try {
    nativeCredentialPresent = await invoke<boolean>('ai_has_chat_credential', {
      providerId: configuration.providerId,
      credentialRef: configuration.credentialRef,
    });
  } catch {
    nativeCredentialPresent = null;
  }

  await report(root, {
    status: 'read-ready',
    operation: 'read',
    configurationId: configuration.id,
    credentialRef: configuration.credentialRef,
    modelId: configuration.modelId,
    credentialStatus: aiCredentialStore.getCredentialStatus(configuration.credentialRef).status,
    nativeCredentialPresent,
  });
}
