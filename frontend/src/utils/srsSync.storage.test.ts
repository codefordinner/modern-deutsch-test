import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { syncLearnerSrs } from '../api/srs';
import { useScores } from '../hooks/useScores';
import { useSRSProgress } from '../hooks/useSRSProgress';
import { readListeningProgress, resetListeningProgress, updateListeningProgress } from './listeningProgress';
import { srsKeys } from './srs';
import { getSyncStatus, setLearnerSyncUser, syncNow } from './srsSync';
import { emptySyncData, mergeSyncData } from './srsSyncData';
import { getDailyCount } from './studyPrefs';
import { hasCacheWriteFailure } from './progressStore';

vi.mock('../api/srs', () => ({ syncLearnerSrs: vi.fn() }));

const card = srsKeys.word('word1', 'ru_to_de', 'base');

function trainer() {
  let hooks!: { score: ReturnType<typeof useScores>; cards: ReturnType<typeof useSRSProgress> };
  function Trainer() {
    hooks = { score: useScores(), cards: useSRSProgress('words') };
    return null;
  }
  renderToString(createElement(Trainer));
  return hooks;
}

function browser(mode: 'blocked' | 'full' | 'normal', stored = new Map<string, string>()) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', {
    getItem(key: string) {
      if (mode === 'blocked') throw new DOMException('Denied', 'SecurityError');
      return stored.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (mode !== 'normal') throw new DOMException('Full', 'QuotaExceededError');
      stored.set(key, value);
    },
    removeItem(key: string) {
      if (mode === 'blocked') throw new DOMException('Denied', 'SecurityError');
      stored.delete(key);
    },
  });
}

afterEach(() => {
  setLearnerSyncUser(null);
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('learner progress without writable browser storage', () => {
  it.each(['blocked', 'full'] as const)('sends and restores answers when storage is %s', async (mode) => {
    browser(mode, new Map([['app_learner_profile_id', 'a']]));
    let remote = emptySyncData();
    vi.mocked(syncLearnerSrs).mockImplementation(async (data) => {
      remote = mergeSyncData(remote, data);
      return { data: remote, revision: 1, removedWordIds: [] };
    });
    setLearnerSyncUser('a');
    await syncNow();
    expect(hasCacheWriteFailure()).toBe(false);
    const { score, cards } = trainer();
    cards.recordAnswer(card, true);
    score.recordAnswer('words', true);
    updateListeningProgress('text', { listened: true });
    updateListeningProgress('text', { answeredIds: ['q'], correctIds: ['q'] });
    score.recordAnswer('listening', true);
    await syncNow();
    expect(hasCacheWriteFailure()).toBe(true);
    expect(remote.scores.words.total).toBe(1);
    expect(remote.scores.listening.total).toBe(1);
    expect(remote.daily.count).toBe(2);
    expect(remote.srs.words[card]).toBeDefined();
    expect(remote.listening.text).toMatchObject({ listened: true, correctIds: ['q'] });

    setLearnerSyncUser(null);
    expect(hasCacheWriteFailure()).toBe(false);
    expect(readListeningProgress()).toEqual({});
    expect(getDailyCount()).toBe(0);
    setLearnerSyncUser('a');
    await syncNow();
    expect(trainer().cards.srsMap[card]).toEqual(remote.srs.words[card]);
    expect(trainer().score.scores.words.total).toBe(1);
    expect(readListeningProgress()).toEqual(remote.listening);
    expect(getDailyCount()).toBe(2);
    expect(getSyncStatus().state).toBe('ok');
  });

  it('keeps edits during a request, retries failed uploads and propagates resets', async () => {
    vi.useFakeTimers();
    browser('blocked');
    let remote = emptySyncData();
    const api = vi.mocked(syncLearnerSrs).mockImplementation(async (data) => {
      remote = mergeSyncData(remote, data);
      return { data: remote, revision: 1, removedWordIds: [] };
    });
    setLearnerSyncUser('a');
    await syncNow();
    const { cards, score } = trainer();
    const pending = syncNow();
    cards.recordAnswer(card, true);
    score.recordAnswer('words', true);
    updateListeningProgress('text', { listened: true });
    await pending;
    expect(trainer().score.scores.words.total).toBe(1);
    api.mockRejectedValueOnce(new Error('offline'));
    await syncNow();
    expect(getSyncStatus().state).toBe('error');
    await syncNow();
    await syncNow();
    expect(remote.srs.words[card]).toBeDefined();
    expect(remote.scores.words.total).toBe(1);
    expect(remote.daily.count).toBe(1);
    expect(remote.listening.text.listened).toBe(true);

    vi.advanceTimersByTime(10);
    cards.resetSRS();
    score.resetScore('words');
    resetListeningProgress('text');
    await syncNow();
    expect(remote.resetAt.words).toBe(Date.now());
    expect(remote.srs.words).toEqual({});
    expect(remote.scores.words.total).toBe(0);
    expect(remote.listening.text.listened).toBe(false);
  });

  it.each(['blocked', 'full'] as const)('isolates accounts when storage is %s', async (mode) => {
    browser(mode, new Map([['app_learner_profile_id', 'a']]));
    const api = vi.mocked(syncLearnerSrs).mockImplementation(async (data) => ({
      data, revision: 5, removedWordIds: [],
    }));
    setLearnerSyncUser('a');
    await syncNow();
    const old = trainer();
    old.cards.recordAnswer(card, true);
    old.score.recordAnswer('words', true);
    updateListeningProgress('text', { listened: true });
    await syncNow();
    setLearnerSyncUser('b');
    old.cards.recordAnswer(card, false);
    old.score.recordAnswer('words', false);
    await syncNow();
    const [sent, owner, revision] = api.mock.lastCall!;
    expect(owner).toBe('b');
    expect(revision).toBe(-1);
    expect(sent.srs.words).toEqual({});
    expect(sent.scores.words.total).toBe(0);
    expect(sent.daily.count).toBe(0);
    expect(sent.listening).toEqual({});
    expect(trainer().cards.srsMap).toEqual({});
    expect(readListeningProgress()).toEqual({});
  });

  it('recovers a legacy snapshot only for its owner and ignores stale cache reads after login', async () => {
    const stored = new Map([
      ['app_learner_profile_id', 'a'],
      ['app_scores', JSON.stringify({ words: { total: 7, correct: 5 } })],
      ['app_listening_progress', JSON.stringify({ text: { answeredIds: ['q'] } })],
      ['app_srs_sync_revision', '99'],
    ]);
    browser('full', stored);
    const api = vi.mocked(syncLearnerSrs).mockImplementation(async (data) => ({
      data, revision: 3, removedWordIds: [],
    }));
    setLearnerSyncUser('a');
    await syncNow();
    expect(api.mock.lastCall?.[2]).toBe(-1);
    expect(trainer().score.scores.words.total).toBe(7);
    trainer().score.recordAnswer('words', true);
    updateListeningProgress('text', { answeredIds: ['new'] });
    await syncNow();
    expect(api.mock.lastCall?.[0].scores.words.total).toBe(8);
    expect(readListeningProgress().text.answeredIds).toEqual(['q', 'new']);

    browser('normal', stored);
    setLearnerSyncUser('b');
    await syncNow();
    expect(api.mock.lastCall?.[0].scores.words.total).toBe(0);
    expect(readListeningProgress()).toEqual({});
    expect(stored.get('app_learner_profile_id')).toBe('b');
  });
});
