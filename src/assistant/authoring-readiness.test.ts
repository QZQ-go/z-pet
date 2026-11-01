import { describe, expect, it } from 'vitest';
import contract from '../../contracts/authoring-readiness.v2.json';
import {
	AUTHORING_PHASE_ORDER,
	AUTHORING_READINESS_VERSION,
	AUTHORING_SKILL_ID,
	type AuthoringCheckResult,
} from './authoring-readiness';

/**
 * Pins the renderer projection to the shared readiness contract so the
 * worker, native broker and renderer cannot drift apart silently
 * (ZP-2026-0158 A).
 */
describe('authoring readiness shared contract', () => {
	it('shares the version, skill identity and phase order', () => {
		expect(contract.version).toBe(AUTHORING_READINESS_VERSION);
		expect(contract.authoringSkillId).toBe(AUTHORING_SKILL_ID);
		expect(contract.phases.map((phase) => phase.phase)).toEqual([...AUTHORING_PHASE_ORDER]);
	});

	it('keeps every declared status inside the frozen vocabulary', () => {
		const vocabulary = new Set(contract.statusVocabulary);
		for (const phase of contract.phases) {
			for (const status of phase.allowedStatuses) {
				expect(vocabulary.has(status)).toBe(true);
			}
		}
	});

	it('produces a contract-shaped example the renderer type accepts', () => {
		const example = contract.resultExample as unknown as AuthoringCheckResult;
		expect(example.readinessVersion).toBe(AUTHORING_READINESS_VERSION);
		expect(example.phases.map((phase) => phase.phase)).toEqual([...AUTHORING_PHASE_ORDER]);
		const skill = example.phases[0];
		expect(skill.skillId).toBe(AUTHORING_SKILL_ID);
		// The revision handoff is only pinned for a ready skill.
		if (skill.status !== 'ready') {
			expect(skill.fingerprint).toBeNull();
		} else {
			expect(skill.fingerprint).toMatch(/^[a-f0-9]{64}$/);
		}
	});

	it('documents one rejection reason per invalid result', () => {
		expect(contract.invalidResults.length).toBeGreaterThan(0);
		for (const entry of contract.invalidResults) {
			expect(entry.id).toBeTruthy();
			expect(entry.reason).toBeTruthy();
			expect(entry.result.phases.length).toBeGreaterThan(0);
		}
	});
});
