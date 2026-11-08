import { describe, expect, it } from 'vitest';
import { validatePiImagesFixture } from './e2e-pi-images-view';

const profile = '/Library/Application Support/com.qzq.zpet.pi-responses-images-1792484509986/';

describe('Pi image WebView acceptance isolation', () => {
	it('accepts only the dedicated profile and explicit IPv4 loopback origin', () => {
		expect(validatePiImagesFixture(profile, 'http://127.0.0.1:43210')).toBe('http://127.0.0.1:43210');
	});

	it.each([
		'/Library/Application Support/com.qzq.zpet/',
		'/tmp/comXqzqXzpetXpi-responses-images-1',
		'/tmp/com.qzq.zpet.pi-responses-images-1/child',
	])('rejects non-isolated profile %s', (value) => {
		expect(() => validatePiImagesFixture(value, 'http://127.0.0.1:43210')).toThrow('isolated profile');
	});

	it.each([
		'https://api.openai.com',
		'http://localhost:43210',
		'http://127.0.0.1',
		'http://127.0.0.1:43210/v1',
		'http://key@127.0.0.1:43210',
		'http://127.0.0.1:43210?target=remote',
	])('rejects non-fixture destination %s', (value) => {
		expect(() => validatePiImagesFixture(profile, value)).toThrow('loopback origin');
	});
});
