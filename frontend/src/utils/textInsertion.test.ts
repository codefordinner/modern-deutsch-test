import { describe, expect, it } from 'vitest';
import { insertAtSelection } from './textInsertion';

describe('insertAtSelection', () => {
  it('inserts at the caret', () => {
    expect(insertAtSelection('Grun', 2, 2, 'ü')).toEqual({ value: 'Grüun', caret: 3 });
  });

  it('replaces the selected text', () => {
    expect(insertAtSelection('Grun', 1, 3, 'ü')).toEqual({ value: 'Gün', caret: 2 });
  });

  it('appends when selection is unavailable', () => {
    expect(insertAtSelection('Hallo', null, null, 'ß')).toEqual({ value: 'Halloß', caret: 6 });
  });
});
