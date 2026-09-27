import { describe, expect, it, vi } from 'vitest';
import { createTauriSkillRegistryClient, type SkillRegistryCall } from './pet-skill-registry-client';
import type { PetSkillRegistrySnapshot } from './pet-skill-contract';

function registrySnapshot(overrides: Record<string, unknown> = {}): PetSkillRegistrySnapshot {
	return {
		format: 'z-pet-skills-registry',
		version: 1,
		policy: { externalDiscovery: false },
		sources: [],
		skills: [],
		imports: [],
		scannedAt: 0,
		...overrides,
	} as PetSkillRegistrySnapshot;
}

function createClient(results: Record<string, unknown>) {
	const call = vi.fn(async (command: string) => {
		const value = results[command];
		if (value === undefined) {
			throw new Error(`unexpected command ${command}`);
		}
		return value;
	}) as unknown as SkillRegistryCall;
	return { client: createTauriSkillRegistryClient(call), call };
}

describe('createTauriSkillRegistryClient', () => {
	it('sanitizes registry snapshots and passes the suite filter', async () => {
		const { client, call } = createClient({
			skills_registry_snapshot: registrySnapshot({
				invocationBySkill: { 'builtin/hatch-pet': 'explicit', 'global:agents/x': 'bad-mode' },
			}),
		});
		const snapshot = await client.registrySnapshot('suite-1');
		expect(snapshot?.invocationBySkill).toEqual({ 'builtin/hatch-pet': 'explicit' });
		expect(call).toHaveBeenCalledWith('skills_registry_snapshot', { suiteId: 'suite-1' });
	});

	it('returns undefined for malformed snapshots instead of trusting them', async () => {
		const { client } = createClient({ skills_registry_snapshot: { format: 'other' } });
		expect(await client.registrySnapshot()).toBeUndefined();
	});

	it('forwards refresh through the native command', async () => {
		const { client, call } = createClient({
			skills_refresh: registrySnapshot({ policy: { externalDiscovery: true } }),
		});
		const snapshot = await client.refresh();
		expect(snapshot?.policy.externalDiscovery).toBe(true);
		expect(call).toHaveBeenCalledWith('skills_refresh');
	});

	it('validates set_external_discovery acks', async () => {
		const ok = createClient({ skills_set_external_discovery: { ok: true, code: 'ok', externalDiscovery: true } });
		expect(await ok.client.setExternalDiscovery(true)).toEqual({ externalDiscovery: true });
		const bad = createClient({ skills_set_external_discovery: { ok: false, code: 'skills-state-write-failed' } });
		expect(await bad.client.setExternalDiscovery(true)).toBeUndefined();
	});

	it('validates set_invocation acks', async () => {
		const ok = createClient({
			skills_set_invocation: { ok: true, code: 'ok', skillId: 'builtin/hatch-pet', invocation: 'auto' },
		});
		expect(await ok.client.setInvocation('suite-1', 'builtin/hatch-pet', 'auto')).toEqual({
			skillId: 'builtin/hatch-pet',
			invocation: 'auto',
		});
	});

	it('sanitizes chat snapshots and drops disabled skills', async () => {
		const { client } = createClient({
			skills_chat_snapshot: {
				format: 'z-pet-skills-chat-snapshot',
				version: 1,
				skills: [
					{
						skillId: 'import/banana-image-gen',
						name: 'banana-image-gen',
						description: 'Gen.',
						invocation: 'explicit',
						fingerprint: 'a'.repeat(64),
						body: 'Body',
						bodyTruncated: false,
					},
					{
						skillId: 'global:agents/off-skill',
						name: 'off-skill',
						description: 'Off.',
						invocation: 'off',
						fingerprint: 'b'.repeat(64),
						body: 'Body',
						bodyTruncated: false,
					},
				],
			},
		});
		const snapshot = await client.chatSnapshot('suite-1');
		expect(snapshot?.skills.map((skill) => skill.skillId)).toEqual(['import/banana-image-gen']);
	});
});
