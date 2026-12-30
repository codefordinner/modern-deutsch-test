import assert from 'node:assert/strict';
import test from 'node:test';
import { prisma } from '../db';
import { audioCacheKey, clearAudioCache, resolveAudioCacheKey } from './audio';
import { AUDIO_SETTINGS_KEY, DEFAULT_AUDIO_SETTINGS, readAudioSettings, resetAudioSettings, writeAudioSettings } from './audioSettings';

test('legacy audio settings are preserved for other purposes when one profile changes', async () => {
  const legacy = { ...DEFAULT_AUDIO_SETTINGS, lengthScale: 1.4 };
  await prisma.setting.create({ data: { key: AUDIO_SETTINGS_KEY, value: JSON.stringify(legacy) } });
  try {
    assert.deepEqual((await readAudioSettings('passage')).settings, legacy);
    const word = { ...legacy, lengthScale: 0.7 };
    await writeAudioSettings(word, 'word');
    assert.deepEqual((await readAudioSettings('word')).settings, word);
    assert.deepEqual((await readAudioSettings('sentence')).settings, legacy);
    assert.deepEqual((await readAudioSettings('passage')).settings, legacy);
    assert.equal(await prisma.setting.findUnique({ where: { key: AUDIO_SETTINGS_KEY } }), null);
    assert.equal(await resolveAudioCacheKey('Hallo', 'word'), audioCacheKey('Hallo', 'word', word));
    assert.equal(await resolveAudioCacheKey('Hallo', 'passage'), audioCacheKey('Hallo', 'passage', legacy));

    await resetAudioSettings('sentence');
    assert.deepEqual((await readAudioSettings('sentence')).settings, DEFAULT_AUDIO_SETTINGS);
    assert.deepEqual((await readAudioSettings('word')).settings, word);
    assert.deepEqual((await readAudioSettings('passage')).settings, legacy);
    assert.notEqual(audioCacheKey('Hallo', 'word', word), audioCacheKey('Hallo', 'word', legacy));
  } finally {
    await prisma.setting.deleteMany({ where: { key: { startsWith: AUDIO_SETTINGS_KEY } } });
  }
});

test('clearing one audio cache type preserves the other types', async () => {
  const text = `audio-kind-test-${Date.now()}`;
  const cacheKeys = ['word', 'sentence', 'passage'].map((kind) => `${text}-${kind}`);
  try {
    for (const [index, kind] of ['word', 'sentence', 'passage'].entries()) {
      await prisma.audioCache.create({
        data: { cacheKey: cacheKeys[index], kind, text, audio: Buffer.from('RIFFtest') },
      });
    }
    assert.equal(await clearAudioCache('sentence'), 1);
    assert.deepEqual(
      (await prisma.audioCache.findMany({ where: { text }, select: { kind: true } })).map((row) => row.kind).sort(),
      ['passage', 'word'],
    );
  } finally {
    await prisma.audioCache.deleteMany({ where: { text } });
  }
});
