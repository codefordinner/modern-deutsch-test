import { describe, expect, it } from 'vitest';
import { shouldRequestFullAccountSnapshot } from './srsSync';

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
