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
