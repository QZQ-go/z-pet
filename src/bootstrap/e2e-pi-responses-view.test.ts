import { describe, expect, it } from 'vitest';
import { validatePiResponsesFixture } from './e2e-pi-responses-view';

const profile = '/Library/Application Support/com.qzq.zpet.pi-responses-1792484509986/';
describe('Pi Responses acceptance isolation', () => {
  it('accepts only the dedicated profile and explicit IPv4 loopback origin', () => {
    expect(validatePiResponsesFixture(profile, 'http://127.0.0.1:43210')).toBe('http://127.0.0.1:43210');
  });
  it.each(['/Library/Application Support/com.qzq.zpet/', '/tmp/comXqzqXzpetXpi-responses-1', '/tmp/com.qzq.zpet.pi-responses-1/child'])('rejects non-isolated profile %s', value => {
    expect(() => validatePiResponsesFixture(value, 'http://127.0.0.1:43210')).toThrow('isolated profile');
  });
  it.each(['https://api.openai.com', 'http://localhost:43210', 'http://127.0.0.1', 'http://127.0.0.1:43210/v1', 'http://key@127.0.0.1:43210', 'http://127.0.0.1:43210?target=remote'])('rejects non-fixture destination %s', value => {
    expect(() => validatePiResponsesFixture(profile, value)).toThrow('loopback origin');
  });
});
