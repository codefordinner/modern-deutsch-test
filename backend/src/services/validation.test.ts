import assert from 'node:assert/strict';
import test from 'node:test';
import { caseModelsSchema } from '../validation';

const model = (exampleDe: string, target: string) => [{
  id: 'case', construction: 'jemandem helfen', exampleDe, exampleRu: 'Я помогаю.',
  complements: [{ id: 'object', target, grammaticalCase: 'dativ' }],
}];

test('validates that the case target is a whole word in the example', () => {
  assert.equal(caseModelsSchema.safeParse(model('Ich helfe dir.', 'dir')).success, true);
  assert.equal(caseModelsSchema.safeParse(model('Dir helfe ich.', 'dir')).success, true);
  for (const [example, target] of [['Die Kinder spielen.', 'der'], ['Ich helfe dir.', 'den Mann']]) {
    const result = caseModelsSchema.safeParse(model(example, target));
    assert.equal(result.success, false);
    if (!result.success) assert.deepEqual(result.error.issues[0].path, [0, 'complements', 0, 'target']);
  }
});
