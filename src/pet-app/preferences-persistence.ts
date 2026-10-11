import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import type { PetPreferencesSubmitOutcome } from '../state/pet-preferences-repository-service';

/**
 * 主窗口侧偏好提交的失败反馈（ZP-2026-0067 Wave 2）：
 * 只有 repository commit 确认成功（committed / unchanged）才视为已保存；
 * 冲突或存储失败记录低敏诊断，会话内已应用的视觉状态保持，但不显示虚假成功。
 */
export async function persistPetHostPreferenceCommit(
  commit: () => Promise<PetPreferencesSubmitOutcome>,
  operation: 'resize-scale',
): Promise<void> {
  let outcome: PetPreferencesSubmitOutcome;

  try {
    outcome = await commit();
  } catch (error) {
    recordRendererDiagnostic({
      surface: 'main',
      category: 'pet-host-preferences-save-failed',
      severity: 'warn',
      message: 'resized scale is active for this session but could not be saved',
      error,
      payload: { operation, outcome: 'exception' },
    });
    return;
  }

  if (outcome.status === 'committed' || outcome.status === 'unchanged') {
    return;
  }

  recordRendererDiagnostic({
    surface: 'main',
    category: 'pet-host-preferences-save-failed',
    severity: 'warn',
    message: 'resized scale is active for this session but could not be saved',
    payload: {
      operation,
      outcome: outcome.status,
      ...(outcome.status === 'conflict' ? { reason: outcome.reason } : {}),
    },
  });
}
