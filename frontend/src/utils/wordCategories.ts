import type { Category, Word } from '../types';

// A word can belong to several categories but is still ONE dictionary entry, so it is one card in
// every trainer. Use these helpers instead of reading `word.categoryId` (that is only the primary
// category). They also work with an older cached API response that has no `categoryIds`.

/** Ids of all the word's categories (the primary one first). */
export function wordCategoryIds(word: Word): string[] {
  return word.categoryIds && word.categoryIds.length > 0 ? word.categoryIds : [word.categoryId];
}

/** All the word's categories (the primary one first). */
export function wordCategories(word: Word): Category[] {
  if (word.categories && word.categories.length > 0) return word.categories;
  return word.category ? [word.category] : [];
}

/** A child category is always shown with its parent to avoid ambiguous labels in flat lists. */
export function categoryDisplayName(category: Category, categories: readonly Category[]): string {
  const parent = category.parentId ? categories.find((item) => item.id === category.parentId) : undefined;
  return parent ? `${parent.name} › ${category.name}` : category.name;
}

export function categoryDisplayLabel(category: Category, categories: readonly Category[]): string {
  const parent = category.parentId ? categories.find((item) => item.id === category.parentId) : undefined;
  return `${category.icon || parent?.icon || '📌'} ${categoryDisplayName(category, categories)}`;
}

/** Keeps each parent next to its children even when the API returns categories out of order. */
export function orderCategoriesHierarchically(categories: readonly Category[]): Category[] {
  const byParent = new Map<string, Category[]>();
  const ids = new Set(categories.map((category) => category.id));
  const roots = categories.filter((category) => !category.parentId || !ids.has(category.parentId));
  for (const category of categories) {
    if (category.parentId && ids.has(category.parentId)) {
      byParent.set(category.parentId, [...(byParent.get(category.parentId) ?? []), category]);
    }
  }
  return roots.flatMap((root) => [root, ...(byParent.get(root.id) ?? [])]);
}

export const wordInCategory = (word: Word, categoryId: string, categories: readonly Category[] = []): boolean =>
  wordInAnyCategory(word, [categoryId], categories);

/** A selected parent includes words assigned directly to it and to its direct children. */
export function categoryScopeIds(categories: readonly Category[], selected: readonly string[]): Set<string> {
  if (selected.includes('all')) return new Set(categories.map((category) => category.id));
  const ids = new Set(selected);
  for (const category of categories) {
    if (category.parentId && selected.includes(category.parentId)) ids.add(category.id);
  }
  return ids;
}

/** Whether the word is in at least one of the selected categories (`'all'` selects everything). */
export const wordInAnyCategory = (word: Word, selected: readonly string[], categories: readonly Category[] = []): boolean => {
  const scope = categoryScopeIds(categories, selected);
  return selected.includes('all') || wordCategoryIds(word).some((id) => scope.has(id));
};

/** Toggle a category in trainer settings without keeping redundant parent + child selections. */
export function toggleCategorySelection(categories: readonly Category[], selected: readonly string[], id: string): string[] {
  const category = categories.find((item) => item.id === id);
  const descendants = category ? categories.filter((item) => item.parentId === id).map((item) => item.id) : [];
  const subtree = [id, ...descendants];
  if (selected.includes('all')) {
    const excluded = category?.parentId
      ? [category.parentId, id]
      : subtree;
    return categories.map((item) => item.id).filter((itemId) => !excluded.includes(itemId));
  }

  const parentSelected = Boolean(category?.parentId && selected.includes(category.parentId));
  if (parentSelected) {
    const parentId = category?.parentId;
    if (!parentId) return [...selected];
    return [
      ...selected.filter((itemId) => itemId !== parentId),
      ...categories.filter((item) => item.parentId === parentId && item.id !== id).map((item) => item.id),
    ];
  }
  if (selected.includes(id)) {
    return selected.filter((itemId) => !subtree.includes(itemId));
  }
  return [...selected.filter((itemId) => !descendants.includes(itemId)), id];
}

/** "☕ Повседневные слова, 👥 Семья и люди" */
export const formatCategories = (word: Word, fallbackIcon = '📌'): string =>
  wordCategories(word)
    .map((c) => `${c.icon || fallbackIcon} ${c.name}`)
    .join(', ');
