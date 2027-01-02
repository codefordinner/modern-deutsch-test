import { describe, expect, it } from 'vitest';
import { answersMatch } from './answerMatch';
import { germanVariants } from './germanVariants';

describe('German target variants', () => {
  it('requires the complete noun for both articles', () => {
    const variants = germanVariants('der/die Angestellte');
    expect(variants).toEqual(['der Angestellte', 'die Angestellte']);
    expect(answersMatch('der', variants)).toBe(false);
    expect(answersMatch('die Angestellte', variants)).toBe(true);
    expect(answersMatch('Angestellte', variants)).toBe(false);
    expect(answersMatch('Angestellte', variants.map((variant) => variant.replace(/^(der|die) /, '')))).toBe(true);
  });
});
