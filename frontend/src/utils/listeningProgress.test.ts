import { afterEach, describe, expect, it, vi } from 'vitest';
import { startProgressSession } from './progressStore';
import { readListeningProgress, resetListeningProgress, updateListeningProgress } from './listeningProgress';

afterEach(() => vi.unstubAllGlobals());

describe('listening passage reset', () => {
  it('clears only the selected passage and preserves a sync tombstone', () => {
    const data = new Map<string, string>([['app_learner_profile_id', 'a'], ['app_listening_progress', JSON.stringify({
      first: { listened: true, answeredIds: ['a'] },
      second: { listened: true, answeredIds: ['b'] },
    })]]);
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    });
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    startProgressSession('a');
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    try {
      resetListeningProgress('first');
      const reset = readListeningProgress();
      expect(reset.first).toMatchObject({ listened: false, answeredIds: [], correctIds: [], resetAt: Date.now() });
      expect(reset.second).toEqual({ listened: true, answeredIds: ['b'] });
      updateListeningProgress('first', { answeredIds: ['new'] });
      expect(readListeningProgress().first).toMatchObject({ listened: false, answeredIds: ['new'], correctIds: [], resetAt: Date.now(), updatedAt: Date.now() + 1 });
    } finally { vi.useRealTimers(); }
  });
});
