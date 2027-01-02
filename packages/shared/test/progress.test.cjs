const assert = require('node:assert/strict');
const { test } = require('node:test');
const server = require('@sprachfunke/shared');

test('legacy progress survives a client/server round trip and a retry from the older device', async () => {
  const client = await import('@sprachfunke/shared');
  const lastReviewed = '2025-01-01T10:00:00.000Z';
  const key = 'word:ru_to_de:base';
  const old = client.sanitizeSyncData({
    srs: { words: { [key]: { box: 3, lastReviewed } } },
    scores: { words: { correct: 7, total: 10 } },
    daily: { day: '2025-01-01', count: 10 },
    settings: { updatedAt: 12, trainerPrefs: { numbers: { range: { min: 15, max: 30 } } } },
    listening: { text: { listened: true, answeredIds: ['q1'] } },
  });
  assert.deepEqual(old.srs.words[key], { box: 3, streak: 0, mistakes: 0, lastReviewed, nextReview: lastReviewed });
  assert.deepEqual(old.scores.words, { correct: 7, total: 10, streak: 0, bestStreak: 0, updatedAt: 0 });
  assert.deepEqual(old.listening.text, { listened: true, answeredIds: ['q1'] });
  assert.equal(old.settings.trainerPrefsUpdatedAt, 12);
  assert.deepEqual(old.settings.trainerPrefs.numbers.range.selected, ['13-20', '21-99']);

  const other = server.sanitizeSyncData({
    settings: { dailyGoal: 42, updatedAt: 20 },
    daily: { day: '', count: 0, updatedAt: 20 },
    listening: { text: { answeredIds: ['q2'], correctIds: ['q2'], updatedAt: 20 } },
  });
  const merged = server.mergeSyncData(server.sanitizeSyncData(old), other);
  assert.equal(merged.settings.dailyGoal, 42);
  assert.deepEqual(merged.settings.trainerPrefs, old.settings.trainerPrefs);
  assert.deepEqual(merged.srs.words, old.srs.words);
  assert.deepEqual(merged.scores.words, old.scores.words);
  assert.deepEqual(merged.daily, other.daily);
  assert.deepEqual(merged.listening.text, {
    listened: true, answeredIds: ['q1', 'q2'], correctIds: ['q2'], updatedAt: 20,
  });
  assert.deepEqual(client.sanitizeSyncData(JSON.parse(JSON.stringify(merged))), merged);
  assert.deepEqual(server.mergeSyncData(merged, old), merged);
});

test('new snapshots do not share mutable defaults across learners', () => {
  const first = server.emptySyncData();
  const second = server.emptySyncData();
  first.settings.trainerPrefs.numbers.range.selected.length = 0;
  first.scores.words.total++;
  first.settings.wordsCategories.push('extra');
  assert.deepEqual(second.settings.trainerPrefs.numbers.range.selected, ['0-12', '13-20', '21-99']);
  assert.equal(second.scores.words.total, 0);
  assert.deepEqual(second.settings.wordsCategories, ['all']);
});

test('normalization filters invalid keys and preserves the difference between attempts and correct answers', () => {
  const entry = {
    listened: true,
    answeredIds: ['q1', 'constructor', 'q2', 'q1', null, ''],
    correctIds: ['q2', 'prototype', 'q2', 'x'.repeat(201)],
  };
  const card = { box: 2, lastReviewed: '2025-01-01' };
  const snapshot = server.sanitizeSyncData({
    listening: { text: entry, constructor: entry, '': entry },
    srs: { words: { ['__proto__']: card, prototype: card, valid: card } },
  });
  assert.deepEqual(snapshot.listening, {
    text: { listened: true, answeredIds: ['q1', 'q2'], correctIds: ['q2'] },
  });
  assert.deepEqual(Object.keys(snapshot.srs.words), ['valid']);
});
