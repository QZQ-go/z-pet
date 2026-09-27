/**
 * Tauri client for the native skill registry (ZP-2026-0081). The WebView
 * never scans directories itself; every read goes through the Rust commands
 * so the default zero-scan guarantee for external global roots holds.
 */
import { invoke as TauriInvoke } from '@tauri-apps/api/core';
import {
	sanitizePetChatSkillsSnapshot,
	sanitizePetSkillRegistrySnapshot,
	type PetChatSkillsSnapshot,
	type PetSkillInvocationMode,
	type PetSkillRegistrySnapshot,
} from './pet-skill-contract';

export type SkillRegistryCall = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export interface PetSkillRegistryClient {
	registrySnapshot(suiteId?: string): Promise<PetSkillRegistrySnapshot | undefined>;
	refresh(): Promise<PetSkillRegistrySnapshot | undefined>;
	setExternalDiscovery(enabled: boolean): Promise<{ externalDiscovery: boolean } | undefined>;
	setInvocation(suiteId: string, skillId: string, invocation: PetSkillInvocationMode): Promise<{ skillId: string; invocation: PetSkillInvocationMode } | undefined>;
	chatSnapshot(suiteId?: string): Promise<PetChatSkillsSnapshot | undefined>;
}

export function createTauriSkillRegistryClient(call: SkillRegistryCall = TauriInvoke): PetSkillRegistryClient {
	return {
		async registrySnapshot(suiteId) {
			const raw = await call<unknown>('skills_registry_snapshot', suiteId ? { suiteId } : undefined);
			return sanitizePetSkillRegistrySnapshot(raw);
		},
		async refresh() {
			const raw = await call<unknown>('skills_refresh');
			return sanitizePetSkillRegistrySnapshot(raw);
		},
		async setExternalDiscovery(enabled) {
			const raw = await call<Record<string, unknown>>('skills_set_external_discovery', { enabled });
			if (raw?.ok !== true || typeof raw.externalDiscovery !== 'boolean') {
				return undefined;
			}
			return { externalDiscovery: raw.externalDiscovery };
		},
		async setInvocation(suiteId, skillId, invocation) {
			const raw = await call<Record<string, unknown>>('skills_set_invocation', {
				suiteId,
				skillId,
				invocation,
			});
			if (raw?.ok !== true || typeof raw.skillId !== 'string' || typeof raw.invocation !== 'string') {
				return undefined;
			}
			return {
				skillId: raw.skillId,
				invocation: raw.invocation as PetSkillInvocationMode,
			};
		},
		async chatSnapshot(suiteId) {
			const raw = await call<unknown>('skills_chat_snapshot', suiteId ? { suiteId } : undefined);
			return sanitizePetChatSkillsSnapshot(raw);
		},
	};
}
