const assert = require('node:assert/strict');
const { test } = require('node:test');

const commonjs = require('@sprachfunke/shared');

test('both package entry points preserve the public exports', async () => {
  const names = [
    'ADMIN_TABS', 'ANALYTICS_TRAINER_TYPES', 'DEFAULT_NUMBER_CATEGORIES', 'DEFAULT_SRS_WEIGHTS',
    'MAX_BOX_WEIGHT', 'NUMBER_CATEGORIES', 'PARTS_OF_SPEECH', 'REQUIRED_CASES', 'SCORE_TRAINERS',
    'RESET_TRAINERS', 'SRS_BOX_COUNT', 'SRS_TRAINERS', 'TRAINERS', 'WORD_TEXT_FIELDS', 'emptySyncData', 'findCaseTarget',
    'isDailyReset', 'joinPcmWav', 'mergeDaily', 'mergeSyncData', 'sanitizeDaily',
    'sanitizeNumberCategories', 'sanitizeSyncData', 'sanitizeWeights',
  ];
  const esm = await import('@sprachfunke/shared');
  for (const name of names) {
    assert.notEqual(commonjs[name], undefined, name);
    if (typeof commonjs[name] === 'function') assert.equal(typeof esm[name], 'function', name);
    else assert.deepEqual(esm[name], commonjs[name], name);
  }
});

test('registry preserves progress keys and independent defaults for each trainer', () => {
  const { TRAINERS, SCORE_TRAINERS, SRS_TRAINERS, RESET_TRAINERS, ANALYTICS_TRAINER_TYPES } = commonjs;
  assert.equal(new Set(TRAINERS.map(({ id }) => id)).size, TRAINERS.length);
  assert.deepEqual(SCORE_TRAINERS, ['numbers', 'words', 'articles', 'verbs', 'pronouns', 'listening']);
  assert.deepEqual(RESET_TRAINERS, [...SRS_TRAINERS, 'listening']);
  assert.deepEqual(ANALYTICS_TRAINER_TYPES, [
    'numbers', 'words', 'articles', 'verbs', 'time', 'pictures', 'pronouns', 'listening', 'admin',
  ]);
  const snapshot = commonjs.emptySyncData();
  assert.deepEqual(Object.keys(snapshot.srs), SRS_TRAINERS);
  assert.deepEqual(Object.keys(snapshot.settings.trainerPrefs.srs), [...SRS_TRAINERS, 'dueOnly']);
  assert.deepEqual(Object.keys(snapshot.scores), SCORE_TRAINERS);
  assert.deepEqual(Object.keys(snapshot.resetAt), RESET_TRAINERS);
  assert.equal(new Set(Object.values(snapshot.srs)).size, SRS_TRAINERS.length);
  assert.equal(new Set(Object.values(snapshot.scores)).size, SCORE_TRAINERS.length);
  for (const id of RESET_TRAINERS) snapshot.resetAt[id] = 123;
  const merged = commonjs.mergeSyncData(commonjs.emptySyncData(), commonjs.sanitizeSyncData(snapshot));
  assert.deepEqual(merged.resetAt, snapshot.resetAt);
});

test('CommonJS entry exposes shared runtime API', () => {
  assert.deepEqual(commonjs.SRS_TRAINERS, ['words', 'verbs', 'articles', 'pronouns']);
  assert.deepEqual(commonjs.sanitizeWeights([20, 20, 20, 20, 20]), [20, 20, 20, 20, 20]);
  assert.equal(commonjs.sanitizeWeights([0, 0, 0, 0, 0]), null);
});

test('ES module entry exposes the same runtime API', async () => {
  const esm = await import('@sprachfunke/shared');
  assert.deepEqual(esm.SRS_TRAINERS, commonjs.SRS_TRAINERS);
  assert.deepEqual(esm.emptySyncData(), commonjs.emptySyncData());
  assert.deepEqual(
    esm.mergeSyncData(esm.emptySyncData(), esm.emptySyncData()),
    commonjs.mergeSyncData(commonjs.emptySyncData(), commonjs.emptySyncData()),
  );
});

test('both builds join PCM samples from slices with non-zero byte offsets', async () => {
  const wav = Buffer.from('524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000', 'hex');
  const storage = Buffer.concat([Buffer.alloc(7), wav, wav]);
  const first = storage.subarray(7, 7 + wav.length);
  const second = storage.subarray(7 + wav.length);
  first.writeInt16LE(42, 44);
  second.writeInt16LE(-42, 44);
  for (const { joinPcmWav } of [commonjs, await import('@sprachfunke/shared')]) {
    const result = Buffer.from(joinPcmWav([first, second]));
    assert.equal(result.readUInt32LE(4), result.length - 8);
    assert.equal(result.readUInt32LE(40), 4);
    assert.equal(result.readInt16LE(44), 42);
    assert.equal(result.readInt16LE(46), -42);
  }
});
