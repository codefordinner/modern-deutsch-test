import { describe, expect, it, vi } from 'vitest';
import { randomNumberInCategories, sanitizeNumberCategories } from './numberCategories';

describe('number categories', () => {
  it('migrates a legacy range to every intersecting category', () => {
    expect(sanitizeNumberCategories({ min: 13, max: 20 })).toEqual(['13-20']);
    expect(sanitizeNumberCategories({ min: 10, max: 1000 })).toEqual([
      '0-12', '13-20', '21-99', '100-999', '999-100000',
    ]);
  });

  it('rejects empty and unknown selections', () => {
    expect(sanitizeNumberCategories({ selected: [] })).toEqual(['0-12', '13-20', '21-99']);
    expect(sanitizeNumberCategories({ selected: ['wrong', '21-99', '21-99'] })).toEqual(['21-99']);
  });

  it('chooses only selected intervals, including nonadjacent ones', () => {
    const random = vi.spyOn(Math, 'random');
    try {
      random.mockReturnValueOnce(0).mockReturnValueOnce(0.99999);
      expect(randomNumberInCategories(['0-12', '100-999'])).toBe(0);
      expect(randomNumberInCategories(['0-12', '100-999'])).toBe(999);
    } finally {
      random.mockRestore();
    }
  });

  it('does not repeat the previous value or count shared boundary twice', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      expect(randomNumberInCategories(['13-20'], 13)).toBe(14);
      expect(randomNumberInCategories(['100-999', '999-100000'], 999)).toBe(100);
      expect(randomNumberInCategories(['999-100000'], 999)).toBe(1000);
    } finally {
      random.mockRestore();
    }
  });
});
