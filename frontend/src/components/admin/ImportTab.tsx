import type { Category } from '../../types';
import { ImportReviewCard } from './ImportReviewCard';
import { WordFillCard } from './WordFillCard';

interface ImportTabProps {
  categories: Category[];
  onRefresh: () => void;
}

export function ImportTab({ categories, onRefresh }: ImportTabProps) {
  return (
    <div className="import-stack">
      <WordFillCard categories={categories} onRefresh={onRefresh} />
      <details className="import-manual">
        <summary>Ручной импорт слов</summary>
        <div className="import-stack">
          <ImportReviewCard categories={categories} onRefresh={onRefresh} />
        </div>
      </details>
    </div>
  );
}
