import { describe, expect, it } from 'vitest';
import type { Category, Word } from '../types';
import { categoryDisplayLabel, categoryDisplayName, categoryScopeIds, orderCategoriesHierarchically, toggleCategorySelection, wordInAnyCategory } from './wordCategories';

const categories: Category[] = [
  { id: 'verbs', name: 'Глаголы', isBuiltin: false },
  { id: 'weak', name: 'Слабые', parentId: 'verbs', isBuiltin: false },
  { id: 'strong', name: 'Сильные', parentId: 'verbs', isBuiltin: false },
  { id: 'food', name: 'Еда', isBuiltin: false },
];

const word = (categoryId: string): Word => ({ id: categoryId, de: 'gehen', ru: 'идти', categoryId });

describe('category hierarchy', () => {
  it('orders each parent before its children regardless of API order', () => {
    expect(orderCategoriesHierarchically([categories[1], categories[3], categories[0], categories[2]])).toEqual([
      categories[3],
      categories[0],
      categories[1],
      categories[2],
    ]);
  });

  it('keeps child categories unambiguous in flat lists', () => {
    expect(categoryDisplayName(categories[1], categories)).toBe('Глаголы › Слабые');
    expect(categoryDisplayLabel(categories[1], categories)).toBe('📌 Глаголы › Слабые');
    expect(categoryDisplayLabel(categories[3], categories)).toBe('📌 Еда');
  });

  it('includes children when a parent is selected for training', () => {
    expect(categoryScopeIds(categories, ['verbs'])).toEqual(new Set(['verbs', 'weak', 'strong']));
    expect(wordInAnyCategory(word('weak'), ['verbs'], categories)).toBe(true);
    expect(wordInAnyCategory(word('food'), ['verbs'], categories)).toBe(false);
  });

  it('keeps a selected child scoped to that child', () => {
    expect(wordInAnyCategory(word('weak'), ['weak'], categories)).toBe(true);
    expect(wordInAnyCategory(word('strong'), ['weak'], categories)).toBe(false);
  });

  it('replaces a selected parent with its remaining children when one child is excluded', () => {
    expect(toggleCategorySelection(categories, ['verbs'], 'weak')).toEqual(['strong']);
  });

  it('selects a whole parent group after selecting only some children', () => {
    expect(toggleCategorySelection(categories, ['weak'], 'verbs')).toEqual(['verbs']);
  });

  it('excludes only the parent and selected child from an all-categories selection', () => {
    expect(toggleCategorySelection(categories, ['all'], 'weak')).toEqual(['strong', 'food']);
  });
});
