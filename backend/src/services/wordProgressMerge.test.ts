import assert from 'node:assert/strict';
import test from 'node:test';
import { emptySyncData } from './srsSync';
import { mergeWordProgressIds, removeUnknownWordProgress } from './wordProgressMerge';

test('rekeys SRS cards and resolves collisions by newest review, then stronger progress', () => {
  const data = emptySyncData();
  data.srs.words['old:ru_to_de:plural'] = {
    box: 5, streak: 3, mistakes: 0,
    lastReviewed: '2026-06-02T10:00:00.000Z',
    nextReview: '2026-06-10T10:00:00.000Z',
  };
  data.srs.words['keep:ru_to_de:plural'] = {
    box: 2, streak: 1, mistakes: 2,
    lastReviewed: '2026-06-02T10:00:00.000Z',
    nextReview: '2026-06-03T10:00:00.000Z',
  };
  data.srs.articles['old:article'] = {
    box: 1, streak: 0, mistakes: 1,
    lastReviewed: '2026-06-01T10:00:00.000Z',
    nextReview: '2026-06-02T10:00:00.000Z',
  };

  const merged = JSON.parse(mergeWordProgressIds(JSON.stringify(data), 'keep', ['old'])) as typeof data;

  assert.deepEqual(Object.keys(merged.srs.words), ['keep:ru_to_de:plural']);
  assert.equal(merged.srs.words['keep:ru_to_de:plural'].box, 5);
  assert.ok(merged.srs.articles['keep:article']);
  assert.equal(merged.srs.articles['old:article'], undefined);
});

test('drops cached progress for deleted word ids', () => {
  const data = emptySyncData();
  data.srs.words['active:ru_to_de:base'] = {
    box: 1, streak: 0, mistakes: 0,
    lastReviewed: '2026-06-01T10:00:00.000Z',
    nextReview: '2026-06-02T10:00:00.000Z',
  };
  data.srs.words['deleted:ru_to_de:base'] = data.srs.words['active:ru_to_de:base'];

  const removedIds = removeUnknownWordProgress(data, new Set(['active']));

  assert.deepEqual(Object.keys(data.srs.words), ['active:ru_to_de:base']);
  assert.deepEqual(removedIds, ['deleted']);
});

test('preserves pronoun SRS keys while removing unknown dictionary word progress', () => {
  const data = emptySyncData();
  data.srs.pronouns['dativ:ich'] = {
    box: 2, streak: 1, mistakes: 0,
    lastReviewed: '2026-06-01T10:00:00.000Z',
    nextReview: '2026-06-03T10:00:00.000Z',
  };

  const removedIds = removeUnknownWordProgress(data, new Set());

  assert.deepEqual(removedIds, []);
  assert.ok(data.srs.pronouns['dativ:ich']);
});
