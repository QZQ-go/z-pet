import { describe, expect, it } from 'vitest';
import { OPENCODE_GO_SERVICE_PRESET_BASE_URL } from '../ai/ai-service-preset-catalog';
import {
	PI_LIVE_ACCEPTANCE_PROFILE_PATTERN,
	validatePiLiveBaseURL,
	validatePiLiveCredentialRef,
	validatePiLiveModel,
	validatePiLiveProfile,
} from './e2e-pi-live-view';

const windowsCiProfile = 'C:\\Users\\demo\\AppData\\Roaming\\com.qzq.zpet.ci';

describe('Pi live provider acceptance isolation', () => {
	it('accepts the CI acceptance identity and the dedicated live identity only', () => {
		expect(PI_LIVE_ACCEPTANCE_PROFILE_PATTERN.test('com.qzq.zpet.ci')).toBe(true);
		expect(validatePiLiveProfile(windowsCiProfile)).toBe('com.qzq.zpet.ci');
		expect(validatePiLiveProfile('/tmp/com.qzq.zpet.pi-live-1792570361945')).toBe('com.qzq.zpet.pi-live-1792570361945');
	});

	it.each([
		'C:\\Users\\demo\\AppData\\Roaming\\com.qzq.zpet',
		'C:\\Users\\demo\\AppData\\Roaming\\com.qzq.zpet.dev',
		'C:\\Users\\demo\\AppData\\Roaming\\com.qzq.zpet.ci.other',
		'/tmp/comXqzqXzpetXci',
		'/tmp/com.qzq.zpet.ci/child',
	])('rejects a non-acceptance profile %s', (value) => {
		expect(() => validatePiLiveProfile(value)).toThrow('isolated acceptance profile');
	});

	it('accepts only the OpenCode Go subscription endpoint', () => {
		expect(validatePiLiveBaseURL('https://opencode.ai/inference/go/openai/v1')).toBe(OPENCODE_GO_SERVICE_PRESET_BASE_URL);
		// The retired subscription address is normalized to the current one by the
		// product catalog before it can be saved; the acceptance target follows.
		expect(validatePiLiveBaseURL('https://opencode.ai/zen/go/v1')).toBe(OPENCODE_GO_SERVICE_PRESET_BASE_URL);
	});

	it('accepts the explicitly selected alternate service only for opt-in synthetic acceptance', () => {
		const explicit = 'https://memory-provider.example/v1';
		expect(validatePiLiveBaseURL(explicit, true)).toBe(explicit);
		expect(() => validatePiLiveBaseURL(explicit)).toThrow('OpenCode Go subscription endpoint');
		for (const url of ['http://memory-provider.example/v1', 'https://user@memory-provider.example/v1', 'https://memory-provider.example/v1?key=secret', 'https://memory-provider.example/v1#fragment', 'malformed']) {
			expect(() => validatePiLiveBaseURL(url, true)).toThrow('OpenCode Go subscription endpoint');
		}
	});

	it.each([
		'https://api.openai.com/v1',
		'https://opencode.ai/zen/v1',
		'https://opencode.ai/inference/go/anthropic/v1',
		'https://opencode.ai/inference/openai/v1',
		'http://opencode.ai/inference/go/openai/v1',
		'https://user@opencode.ai/inference/go/openai/v1',
		'',
	])('rejects a non-subscription destination %s', (value) => {
		expect(() => validatePiLiveBaseURL(value)).toThrow('OpenCode Go subscription endpoint');
	});

	it('accepts any explicit Go model id and rejects malformed ones', () => {
		expect(validatePiLiveModel('kimi-k3')).toBe('kimi-k3');
		expect(validatePiLiveModel(' qwen3.8-flash ')).toBe('qwen3.8-flash');
		for (const value of ['', null, 'has space', '-leading-dash', 'a'.repeat(97)]) {
			expect(() => validatePiLiveModel(value)).toThrow('explicit OpenCode Go model id');
		}
	});

	it('accepts only pre-seeded connection credential refs', () => {
		expect(validatePiLiveCredentialRef('ai-connection:pi-live-acceptance')).toBe('ai-connection:pi-live-acceptance');
		for (const value of ['openai-compatible', 'ai-connection:', 'ai-connection:has space', '', null]) {
			expect(() => validatePiLiveCredentialRef(value)).toThrow('pre-seeded connection credential ref');
		}
	});
});
