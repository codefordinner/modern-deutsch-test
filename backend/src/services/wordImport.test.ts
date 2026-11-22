import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeRows } from './wordImport';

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
