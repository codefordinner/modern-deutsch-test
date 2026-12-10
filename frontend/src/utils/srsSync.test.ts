import { describe, expect, it } from 'vitest';
import { getNextSyncDelay, shouldRequestFullAccountSnapshot } from './srsSync';

describe('learner account hydration', () => {
  it('requests the full snapshot before account settings are loaded in memory', () => {
    expect(shouldRequestFullAccountSnapshot(false, false)).toBe(true);
  });

  it('keeps account switching on the full-snapshot path', () => {
    expect(shouldRequestFullAccountSnapshot(true, true)).toBe(true);
  });

  it('allows the cursor to be used after settings were hydrated', () => {
    expect(shouldRequestFullAccountSnapshot(false, true)).toBe(false);
  });
});

describe('sync debounce max wait', () => {
  it('uses the normal debounce before the max wait approaches', () => {
    expect(getNextSyncDelay(1_000, 10_000)).toBe(2500);
  });

  it('forces a push at the 20-second max wait despite continued changes', () => {
    expect(getNextSyncDelay(1_000, 19_000)).toBe(2000);
    expect(getNextSyncDelay(1_000, 21_000)).toBe(0);
  });
});
