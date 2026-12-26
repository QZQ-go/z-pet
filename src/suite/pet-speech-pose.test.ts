import { describe, expect, it } from 'vitest';
import {
	DEFAULT_PET_SPEECH_POSE_FREQUENCY,
	isSamePetSpeechPoseConfig,
	isSpeechPoseExplicitlyUnbound,
	PET_SPEECH_POSE_CONFIG_VERSION,
	PET_SPEECH_POSE_FREQUENCIES,
	PET_SPEECH_POSE_FREQUENCY_LABELS,
	sanitizePetSpeechPoseConfig,
} from './pet-speech-pose';

describe('sanitizePetSpeechPoseConfig', () => {
	it('accepts a valid config and fills the default reply frequency', () => {
		expect(DEFAULT_PET_SPEECH_POSE_FREQUENCY).toBe('reply');
		expect(sanitizePetSpeechPoseConfig({ version: 1, actionGroupIds: ['talk-a', 'talk-b'] })).toEqual({
			version: PET_SPEECH_POSE_CONFIG_VERSION,
			actionGroupIds: ['talk-a', 'talk-b'],
			frequency: 'reply',
		});
		expect(sanitizePetSpeechPoseConfig({ version: 1, actionGroupIds: ['talk-a'], frequency: 'paragraph' })).toEqual({
			version: 1,
			actionGroupIds: ['talk-a'],
			frequency: 'paragraph',
		});
	});

	it('returns an independent normalized copy', () => {
		const input = { version: 1, actionGroupIds: ['talk-a'], frequency: 'reply' };
		const sanitized = sanitizePetSpeechPoseConfig(input);
		expect(sanitized).toEqual(input);
		expect(sanitized).not.toBe(input);
		expect(sanitized?.actionGroupIds).not.toBe(input.actionGroupIds);
	});

	it('keeps an empty candidate list as an explicit unbinding', () => {
		const config = sanitizePetSpeechPoseConfig({ version: 1, actionGroupIds: [] });
		expect(config).toEqual({ version: 1, actionGroupIds: [], frequency: 'reply' });
		expect(isSpeechPoseExplicitlyUnbound(config)).toBe(true);
	});

	it('dedupes ids in order and drops blank or non-string entries', () => {
		const config = sanitizePetSpeechPoseConfig({
			version: 1,
			actionGroupIds: ['talk-b', 'talk-a', 'talk-b', '', '   ', 42, null, 'talk-a'],
		});
		expect(config?.actionGroupIds).toEqual(['talk-b', 'talk-a']);
	});

	it.each([
		['undefined', undefined],
		['null', null],
		['an array', [{ version: 1, actionGroupIds: [] }]],
		['a string', 'speech'],
		['a number', 1],
		['a wrong version', { version: 2, actionGroupIds: ['talk-a'] }],
		['a missing version', { actionGroupIds: ['talk-a'] }],
		['non-array ids', { version: 1, actionGroupIds: 'talk-a' }],
		['an unknown frequency', { version: 1, actionGroupIds: ['talk-a'], frequency: 'sentence' }],
	])('rejects %s', (_label, value) => {
		expect(sanitizePetSpeechPoseConfig(value)).toBeUndefined();
	});
});

describe('isSpeechPoseExplicitlyUnbound', () => {
	it('distinguishes never configured, explicitly unbound, and bound', () => {
		expect(isSpeechPoseExplicitlyUnbound(undefined)).toBe(false);
		expect(isSpeechPoseExplicitlyUnbound(sanitizePetSpeechPoseConfig({ version: 1, actionGroupIds: [] }))).toBe(true);
		expect(isSpeechPoseExplicitlyUnbound(sanitizePetSpeechPoseConfig({ version: 1, actionGroupIds: ['talk-a'] }))).toBe(false);
	});
});

describe('isSamePetSpeechPoseConfig', () => {
	const reply = sanitizePetSpeechPoseConfig({ version: 1, actionGroupIds: ['talk-a', 'talk-b'] });
	const sameReply = sanitizePetSpeechPoseConfig({ version: 1, actionGroupIds: ['talk-a', 'talk-b'] });
	const paragraph = sanitizePetSpeechPoseConfig({ version: 1, actionGroupIds: ['talk-a', 'talk-b'], frequency: 'paragraph' });
	const reordered = sanitizePetSpeechPoseConfig({ version: 1, actionGroupIds: ['talk-b', 'talk-a'] });
	const shorter = sanitizePetSpeechPoseConfig({ version: 1, actionGroupIds: ['talk-a'] });
	const unbound = sanitizePetSpeechPoseConfig({ version: 1, actionGroupIds: [] });
	const sameUnbound = sanitizePetSpeechPoseConfig({ version: 1, actionGroupIds: [] });

	it('treats never configured and explicitly unbound as different choices', () => {
		expect(isSamePetSpeechPoseConfig(undefined, undefined)).toBe(true);
		expect(isSamePetSpeechPoseConfig(undefined, unbound)).toBe(false);
		expect(isSamePetSpeechPoseConfig(unbound, undefined)).toBe(false);
		expect(isSamePetSpeechPoseConfig(reply, undefined)).toBe(false);
		expect(isSamePetSpeechPoseConfig(undefined, reply)).toBe(false);
		expect(isSamePetSpeechPoseConfig(unbound, sameUnbound)).toBe(true);
	});

	it('compares frequency and candidate order, not object identity', () => {
		expect(reply).not.toBe(sameReply);
		expect(isSamePetSpeechPoseConfig(reply, sameReply)).toBe(true);
		expect(isSamePetSpeechPoseConfig(reply, paragraph)).toBe(false);
		expect(isSamePetSpeechPoseConfig(reply, reordered)).toBe(false);
		expect(isSamePetSpeechPoseConfig(reply, shorter)).toBe(false);
		expect(isSamePetSpeechPoseConfig(shorter, reply)).toBe(false);
	});
});

describe('PET_SPEECH_POSE_FREQUENCY_LABELS', () => {
	it('labels every supported frequency', () => {
		expect(PET_SPEECH_POSE_FREQUENCIES).toEqual(['reply', 'paragraph']);
		for (const frequency of PET_SPEECH_POSE_FREQUENCIES) {
			expect(PET_SPEECH_POSE_FREQUENCY_LABELS[frequency].trim().length).toBeGreaterThan(0);
		}
	});
});
