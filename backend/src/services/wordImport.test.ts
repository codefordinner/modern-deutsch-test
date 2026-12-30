import assert from 'node:assert/strict';
import test from 'node:test';
import { extractRawImport, normalizeRows } from './wordImport';

test('keeps comma-separated Russian translations together', () => {
  const parsed = extractRawImport('gehen, идти, ходить');
  const result = normalizeRows(parsed.rows);

  assert.equal(result.errors.length, 0);
  assert.equal(result.rows[0].ru, 'идти, ходить');
  assert.deepEqual(result.rows[0].fields, {});
});

test('imports a German word without a separator as a row with an empty translation', () => {
  const parsed = extractRawImport('Hund');
  assert.deepEqual(parsed.rows, [{ de: 'Hund', ru: '', plural: '', hint: '' }]);
});

test('preserves a parent category name in JSON metadata', () => {
  const parsed = extractRawImport(JSON.stringify({
    categories: [{ name: 'Unterwegs', parentName: 'Wortschatz', icon: '🚶', color: '#123456' }],
    words: [],
  }));
  assert.deepEqual(parsed.categories, [{
    name: 'Unterwegs', parentName: 'Wortschatz', icon: '🚶', color: '#123456',
  }]);
});

test('normalizes accepted requiredCase values to lowercase', () => {
  const result = normalizeRows([{ de: 'warten', ru: 'ждать', requiredCase: 'Akkusativ' }]);

  assert.equal(result.errors.length, 0);
  assert.equal(result.rows[0].fields.requiredCase, 'akkusativ');
});

test('rejects unsupported requiredCase values', () => {
  const result = normalizeRows([{ de: 'warten', ru: 'ждать', requiredCase: 'Dativus' }]);

  assert.equal(result.rows.length, 0);
  assert.match(result.errors[0].message, /requiredCase/);
});

test('round-trips only complete verb government models without deriving them from legacy requiredCase', () => {
  const model = {
    id: 'double', construction: 'jemandem etwas erklären',
    exampleDe: 'Ich erkläre dir die Regel.', exampleRu: 'Я объясняю тебе правило.',
    complements: [
      { id: 'recipient', target: 'dir', grammaticalCase: 'dativ' },
      { id: 'object', target: 'die Regel', grammaticalCase: 'akkusativ' },
    ],
  };
  const result = normalizeRows([{ de: 'erklären', ru: 'объяснять', requiredCase: 'dativ', caseModels: [model] }]);
  assert.equal(result.errors.length, 0);
  assert.deepEqual(result.rows[0].caseModels, [model]);
  assert.equal(result.rows[0].fields.requiredCase, 'dativ');
  const legacyOnly = normalizeRows([{ de: 'helfen', ru: 'помогать', requiredCase: 'dativ' }]);
  assert.equal(legacyOnly.rows[0].caseModels, undefined);
});

test('rejects incomplete or unverified case model payloads during import', () => {
  const result = normalizeRows([{ de: 'warten', ru: 'ждать', caseModels: [{
    id: 'auf', construction: 'warten auf', exampleDe: '', exampleRu: 'ждать',
    complements: [{ id: 'bus', target: 'den Bus', preposition: 'auf', grammaticalCase: 'akkusativ' }],
  }] }]);
  assert.equal(result.rows.length, 0);
  assert.match(result.errors[0].message, /модели управления/);
});

test('rejects case models whose target is absent or only inside another word', () => {
  for (const target of ['der', 'den Mann']) {
    const result = normalizeRows([{ de: 'sehen', ru: 'видеть', caseModels: [{
      id: 'invalid', construction: 'jemanden sehen', exampleDe: 'Die Kinder spielen.', exampleRu: 'Дети играют.',
      complements: [{ id: 'object', target, grammaticalCase: 'akkusativ' }],
    }] }]);
    assert.equal(result.rows.length, 0);
    assert.match(result.errors[0].message, /модели управления/);
  }
});

test('preserves verified distractors on import and rejects invalid lists', () => {
  const row = { de: 'gehen', ru: 'идти', partizip2: 'gegangen', partizip2Distractors: ['gegeht', 'gegingen'] };
  assert.deepEqual(normalizeRows([row]).rows[0].partizip2Distractors, row.partizip2Distractors);
  assert.equal(normalizeRows([{ ...row, partizip2Distractors: ['gegeht', 'gegeht'] }]).rows.length, 0);
  assert.equal(normalizeRows([{ ...row, partizip2Distractors: ['gegangen'] }]).rows.length, 0);
});
