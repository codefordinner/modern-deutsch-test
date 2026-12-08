import assert from 'node:assert/strict';
import test from 'node:test';
import { alignPictureSegments, buildPictureCheckPrompt } from './picture';

test('picture feedback rules do not equate reasonable image alternatives with falsehoods', () => {
  const prompt = buildPictureCheckPrompt({
    profilePrompt: 'Проверь описание.',
    severity: 3,
    reference: 'Auf dem Bild steht ein Mann.',
    answer: 'Auf dem Foto sieht man eine Person.',
  });
  assert.match(prompt, /Эталон — ориентир/u);
  assert.match(prompt, /правдоподобный альтернативный вариант/u);
  assert.match(prompt, /note на русском/u);
  assert.match(prompt, /только утверждение, явно противоречащее/u);
  assert.match(prompt, /Ответ пользователя/u);
});

test('aligns whitespace and line-break differences to the exact learner answer', () => {
  const segments = alignPictureSegments('Ich sehe\n  einen Hund.', [
    { text: 'Ich sehe', severity: 'good' },
    { text: 'einen Hund.', severity: 'neutral' },
  ]);
  assert.deepEqual(segments.map(({ text }) => text), ['Ich sehe\n  ', 'einen Hund.']);
  assert.equal(segments.map(({ text }) => text).join(''), 'Ich sehe\n  einen Hund.');
});

test('rebuilds one exact neutral segment when model text cannot be aligned', () => {
  assert.deepEqual(alignPictureSegments('Ich sehe einen Hund.', [
    { text: 'Ich sehe ein Katze.', severity: 'error' },
  ]), [{
    text: 'Ich sehe einen Hund.',
    severity: 'neutral',
    note: 'Оценка приведена к исходному тексту ответа.',
  }]);
});
