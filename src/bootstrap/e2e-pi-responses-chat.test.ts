import { describe, expect, it } from 'vitest';
import { isPiResponsesSuiteSwitchObservationValid, type PiResponsesSuiteSwitchObservation } from './e2e-pi-responses-chat';

const expected = {
  suiteId: 'suite-b',
  expectedName: 'Pi Responses E2E Companion 1',
  previousSessionId: 'session-a',
};

const synced: PiResponsesSuiteSwitchObservation = {
  suiteId: 'suite-b',
  companionName: 'Pi Responses E2E Companion 1',
  sessionId: 'session-b',
  activeSessionId: 'session-b',
  sessionSuiteId: 'suite-b',
  conversationId: 'session-b',
};

describe('Pi Responses cross-window suite switch receipt', () => {
  it('accepts only a new, active, hydrated session with the expected suite and companion identity', () => {
    expect(isPiResponsesSuiteSwitchObservationValid(synced, expected)).toBe(true);
    for (const patch of [
      { suiteId: 'suite-a' },
      { companionName: 'old companion' },
      { sessionId: 'session-a' },
      { activeSessionId: 'session-a' },
      { sessionSuiteId: 'suite-a' },
      { conversationId: 'session-a' },
    ]) {
      expect(isPiResponsesSuiteSwitchObservationValid({ ...synced, ...patch }, expected)).toBe(false);
    }
  });
});
