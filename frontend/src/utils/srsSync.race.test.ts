import { afterEach, describe, expect, it, vi } from 'vitest';
import { syncLearnerSrs } from '../api/srs';
import type { LearnerSrsSyncResponse } from '../api/srs';
import { emptySyncData } from './srsSyncData';
import { clearAccountTrainerSettings, getAccountTrainerSettings } from './trainerSettingsStore';
import { prepareLearnerSyncUser, setLearnerSyncUser, syncNow } from './srsSync';

vi.mock('../api/srs', () => ({ syncLearnerSrs: vi.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

describe('account switches during SRS sync', () => {
  afterEach(() => {
    setLearnerSyncUser(null);
    clearAccountTrainerSettings();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('discards the previous account response before writing local progress or settings', async () => {
    const stored = new Map<string, string>([['app_learner_profile_id', 'learner-a']]);
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value); },
      removeItem: (key: string) => { stored.delete(key); },
    });
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    const first = deferred<LearnerSrsSyncResponse>();
    const second = deferred<LearnerSrsSyncResponse>();
    vi.mocked(syncLearnerSrs)
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    setLearnerSyncUser('learner-a');
    const oldSync = syncNow();
    await vi.waitFor(() => expect(syncLearnerSrs).toHaveBeenCalledTimes(1));
    prepareLearnerSyncUser('learner-b');
    setLearnerSyncUser('learner-b');
    const newSync = syncNow();

    const oldData = emptySyncData();
    oldData.settings.dailyGoal = 42;
    oldData.srs.words['old-card'] = {
      box: 1, streak: 0, mistakes: 0,
      lastReviewed: new Date().toISOString(), nextReview: new Date().toISOString(),
    };
    first.resolve({ data: oldData, revision: 1, removedWordIds: [] });
    await vi.waitFor(() => expect(syncLearnerSrs).toHaveBeenCalledTimes(2));
    expect(stored.has('words_srs_state')).toBe(false);
    expect(getAccountTrainerSettings()).toBeNull();

    const newData = emptySyncData();
    newData.settings.dailyGoal = 12;
    second.resolve({ data: newData, revision: 2, removedWordIds: [] });
    await Promise.all([oldSync, newSync]);
    expect(getAccountTrainerSettings()?.dailyGoal).toBe(12);
    expect(stored.get('app_learner_profile_id')).toBe('learner-b');
    expect(stored.has('words_srs_state')).toBe(false);
  });

  it('discards a failed request from an old account instead of showing its error', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    const first = deferred<LearnerSrsSyncResponse>();
    vi.mocked(syncLearnerSrs)
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValueOnce({ data: emptySyncData(), revision: 0, removedWordIds: [] });
    setLearnerSyncUser('learner-a');
    const oldSync = syncNow();
    await vi.waitFor(() => expect(syncLearnerSrs).toHaveBeenCalledTimes(1));
    setLearnerSyncUser('learner-b');
    const newSync = syncNow();
    first.reject(new Error('old session'));
    await Promise.all([oldSync, newSync]);
    expect(syncLearnerSrs).toHaveBeenCalledTimes(2);
    expect(getAccountTrainerSettings()).not.toBeNull();
  });
});
