/**
 * Staged authoring readiness projection (ZP-2026-0158 A/B/C/D, v4).
 *
 * Mirrors `contracts/authoring-readiness.v4.json`, which the native broker and
 * the Pi worker validate against. The renderer does not fabricate readiness:
 * it only consumes native `authoring_check` results, so this module exists to
 * keep the phase vocabulary and identity spellings identical across the three
 * layers. The shared fixture test pins this file to the contract.
 */

export const AUTHORING_READINESS_VERSION = 4;

export const AUTHORING_SKILL_ID = 'builtin/zpet-character-production';

export const AUTHORING_PHASE_ORDER = [
	'skill',
	'runtime-managed-python',
	'runtime-node',
	'authoring-component',
	'image-input',
	'image-provider',
] as const;

export type AuthoringPhaseName = (typeof AUTHORING_PHASE_ORDER)[number];

export interface AuthoringSkillPhase {
	phase: 'skill';
	status: 'ready' | 'missing' | 'not-ready' | 'unknown';
	skillId: typeof AUTHORING_SKILL_ID;
	/** 64-char hex revision; only pinned when status is ready. */
	fingerprint: string | null;
}

export interface AuthoringManagedPythonPhase {
	phase: 'runtime-managed-python';
	/**
	 * v3 (ZP-2026-0158 B): `ready` is backed by the delivered runtime manifest
	 * and its version fact; a system interpreter never satisfies the phase.
	 */
	status: 'ready' | 'missing' | 'unknown' | 'version-mismatch';
	version: string | null;
}

export interface AuthoringNodePhase {
	phase: 'runtime-node';
	status: 'ready' | 'missing' | 'unknown' | 'version-mismatch';
	version: string | null;
	source: 'bundled' | 'explicit' | null;
}

export interface AuthoringComponentPhase {
	phase: 'authoring-component';
	status: 'ready' | 'missing' | 'unknown' | 'invalid' | 'version-mismatch';
	component: 'zpet-v2-assembler';
	version: string | null;
}

export interface AuthoringImageInputPhase {
	phase: 'image-input';
	/**
	 * v2 route-aware status (ZP-2026-0158 D): every v6 wire format carries
	 * bounded image parts together with application tools, so `ready` follows
	 * the Pi transport switch; `unsupported` means the transport is off.
	 */
	status: 'ready' | 'unsupported';
}

export interface AuthoringImageProviderPhase {
	phase: 'image-provider';
	status: 'configured' | 'not-configured' | 'unknown';
	/** Configuration presence only — never an auth, reachability or quota fact. */
	credentialPresent: boolean;
}

export type AuthoringPhase =
	| AuthoringSkillPhase
	| AuthoringManagedPythonPhase
	| AuthoringNodePhase
	| AuthoringComponentPhase
	| AuthoringImageInputPhase
	| AuthoringImageProviderPhase;

export interface AuthoringCheckResult {
	ok: true;
	code: 'ok';
	readinessVersion: typeof AUTHORING_READINESS_VERSION;
	phases: [
		AuthoringSkillPhase,
		AuthoringManagedPythonPhase,
		AuthoringNodePhase,
		AuthoringComponentPhase,
		AuthoringImageInputPhase,
		AuthoringImageProviderPhase,
	];
}
