import { invoke } from '@tauri-apps/api/core';
import type { PetSuiteHandoffHooks } from './pet-preferences-service-operations';

type Invoke = <T>(command: string, args: Record<string, unknown>) => Promise<T>;

export function createTauriPetSuiteHandoffHooks(
	call: Invoke = invoke,
): PetSuiteHandoffHooks {
	return {
		begin: (suiteId, targetSuiteId, token) => call<{ token: string; requestIds: string[] }>(
			'assistant_begin_suite_handoff', { suiteId, targetSuiteId, token },
		),
		listActiveRequestIds: async (suiteId, targetSuiteId, token) => {
			const gate = await call<{ token: string; requestIds: string[] }>(
				'assistant_begin_suite_handoff', { suiteId, targetSuiteId, token },
			);
			if (gate.token !== token) throw new Error('handoff-token-changed');
			return gate.requestIds;
		},
		stopRequest: async (suiteId, requestId, token) => {
			await call('assistant_stop_suite_handoff_request', { suiteId, requestId, token });
		},
		end: async (suiteId, token) => {
			await call('assistant_end_suite_handoff', { suiteId, token });
		},
		releaseCommitted: async (activeSuiteId) => {
			await call('assistant_release_committed_suite_handoffs', { activeSuiteId });
		},
	};
}
