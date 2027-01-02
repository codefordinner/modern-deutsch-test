import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_SEGMENT_LENGTH, passageSchema, splitListeningText } from './listening';

const question = {
  prompt: 'Was ist passiert?',
  options: ['Das erste', 'Das zweite', 'Das dritte', 'Das vierte'],
  answer: 0,
};

test('splits passages without dropping words or punctuation', () => {
  const text = `${'Ein langer Satz mit vielen Worten. '.repeat(15)}Noch ein Satz!`;
  const chunks = splitListeningText(text);
  assert.ok(chunks.length > 2);
  assert.ok(chunks.every((chunk) => chunk.length <= MAX_SEGMENT_LENGTH));
  assert.equal(chunks.join(' ').replace(/\s+/g, ' '), text.trim().replace(/\s+/g, ' '));
});

test('packs short sentences while preserving decimals, quotes and sentence boundaries', () => {
  const short = Array(61).fill('Guten Tag!').join(' ');
  const packed = splitListeningText(short);
  assert.ok(packed.length <= 4);
  assert.equal(packed.join(' '), short);
  for (const text of ['Es kostet 3.50 Euro.', 'Er ruft: „Komm!“ Dann geht er.']) {
    const chunks = splitListeningText(text);
    assert.equal(chunks.join(' '), text);
  }
  const first = `${'a'.repeat(175)} Er ruft: „Komm!“`;
  assert.deepEqual(splitListeningText(`${first} Dann geht er.`), [first, 'Dann geht er.']);
});

test('rejects unspeakably long tokens and invalid multiple choice questions', () => {
  assert.throws(() => splitListeningText('a'.repeat(MAX_SEGMENT_LENGTH + 1)));
  const valid = { title: 'Ein Text', text: 'Ein Text.', level: 'A2', isActive: true, questions: [question] };
  assert.equal(passageSchema.safeParse(valid).success, true);
  assert.equal(passageSchema.safeParse({ ...valid, questions: [{ ...question, options: ['gleich', 'gleich', 'andere', 'vier'] }] }).success, false);
  assert.equal(passageSchema.safeParse({ ...valid, questions: [{ ...question, answer: 4 }] }).success, false);
  assert.equal(passageSchema.safeParse({ ...valid, questions: [{ ...question, prompt: 'Что произошло?' }] }).success, false);
  assert.equal(passageSchema.safeParse({ ...valid, questions: [{
    ...question, options: ['Первое', ...question.options.slice(1)],
  }] }).success, false);
  assert.equal(passageSchema.safeParse({ ...valid, questions: Array(31).fill(question) }).success, false);
  assert.equal(passageSchema.safeParse({ ...valid, text: 'a'.repeat(MAX_SEGMENT_LENGTH + 1) }).success, false);
});
