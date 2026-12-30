import { NUMBER_CATEGORIES, sanitizeNumberCategories } from '@sprachfunke/shared';
import type { NumberCategoryId } from '@sprachfunke/shared';

export { sanitizeNumberCategories };

export function randomNumberInCategories(selected: NumberCategoryId[], previous?: number): number {
  // Adjacent categories share 999; count it only once when both are selected.
  const intervals = NUMBER_CATEGORIES.filter(({ id }) => selected.includes(id)).map(({ min, max }) => ({ min, max }));
  let total = 0;
  let lastMax = -1;
  const segments = intervals.map(({ min, max }) => {
    const start = Math.max(min, lastMax + 1);
    const count = max - start + 1;
    const segment = { start, count, offset: total };
    total += count;
    lastMax = max;
    return segment;
  });
  if (!total) return 0;

  const previousSegment = segments.find(({ start, count }) => previous !== undefined && previous >= start && previous < start + count);
  const previousIndex = previousSegment && previous !== undefined ? previousSegment.offset + previous - previousSegment.start : -1;
  let index = Math.floor(Math.random() * (total - (previousIndex >= 0 && total > 1 ? 1 : 0)));
  if (previousIndex >= 0 && total > 1 && index >= previousIndex) index++;
  const segment = segments.find(({ offset, count }) => index < offset + count)!;
  return segment.start + index - segment.offset;
}
