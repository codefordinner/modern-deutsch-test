export const NUMBER_CATEGORIES = Object.freeze([
  { id: "0-12", min: 0, max: 12 },
  { id: "13-20", min: 13, max: 20 },
  { id: "21-99", min: 21, max: 99 },
  { id: "100-999", min: 100, max: 999 },
  { id: "999-100000", min: 999, max: 100_000 },
] as const);
export type NumberCategoryId = (typeof NUMBER_CATEGORIES)[number]["id"];
export const DEFAULT_NUMBER_CATEGORIES: NumberCategoryId[] = ["0-12", "13-20", "21-99"];

export function sanitizeNumberCategories(raw: unknown): NumberCategoryId[] {
  const value = typeof raw === "object" && raw !== null ? raw as Record<string, unknown> : {};
  const ids = value.selected;
  if (Array.isArray(ids)) {
    const selected = NUMBER_CATEGORIES.map(({ id }) => id).filter((id) => ids.includes(id));
    return selected.length ? selected : [...DEFAULT_NUMBER_CATEGORIES];
  }
  const min = value.min;
  const max = value.max;
  if (typeof min === "number" && typeof max === "number"
    && Number.isInteger(min) && Number.isInteger(max) && min >= 0 && max > min && max <= 999_999_999) {
    const selected = NUMBER_CATEGORIES.filter((category) => category.min <= max && category.max >= min).map(({ id }) => id);
    return selected.length ? selected : [...DEFAULT_NUMBER_CATEGORIES];
  }
  return [...DEFAULT_NUMBER_CATEGORIES];
}
