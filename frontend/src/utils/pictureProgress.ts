import type { PictureCheckResult } from '../api/pictures';

export const PICTURE_PROGRESS_KEY = 'picture_description_progress';

export interface PictureProgress {
  attempts: number;
  totalScore: number;
  categories: PictureCheckResult['categories'];
}

const emptyCategories = (): PictureProgress['categories'] => ({
  content: 0,
  grammar: 0,
  vocabulary: 0,
  fluency: 0,
});

function isProgress(value: unknown): value is PictureProgress {
  if (!value || typeof value !== 'object') return false;
  const progress = value as Partial<PictureProgress>;
  return Number.isSafeInteger(progress.attempts) && (progress.attempts ?? 0) > 0
    && Number.isFinite(progress.totalScore) && (progress.totalScore ?? -1) >= 0
    && Boolean(progress.categories)
    && ['content', 'grammar', 'vocabulary', 'fluency'].every((key) => {
      const score = progress.categories?.[key as keyof PictureProgress['categories']];
      return Number.isFinite(score) && (score ?? -1) >= 0;
    });
}

export function addPictureAttempt(
  progress: PictureProgress | null,
  result: Pick<PictureCheckResult, 'score' | 'categories'>,
): PictureProgress {
  const current = progress ?? { attempts: 0, totalScore: 0, categories: emptyCategories() };
  return {
    attempts: current.attempts + 1,
    totalScore: current.totalScore + result.score,
    categories: {
      content: current.categories.content + result.categories.content,
      grammar: current.categories.grammar + result.categories.grammar,
      vocabulary: current.categories.vocabulary + result.categories.vocabulary,
      fluency: current.categories.fluency + result.categories.fluency,
    },
  };
}

function readProgressMap(): Record<string, PictureProgress> {
  try {
    const raw = localStorage.getItem(PICTURE_PROGRESS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, PictureProgress] => isProgress(entry[1])),
    );
  } catch {
    return {};
  }
}

export function loadPictureProgress(learnerId: string | null): PictureProgress | null {
  if (!learnerId) return null;
  return readProgressMap()[learnerId] ?? null;
}

export function savePictureProgress(learnerId: string | null, progress: PictureProgress): void {
  if (!learnerId) return;
  try {
    localStorage.setItem(PICTURE_PROGRESS_KEY, JSON.stringify({
      ...readProgressMap(),
      [learnerId]: progress,
    }));
  } catch {
    // Keep the trainer usable when browser storage is unavailable.
  }
}

export function clearPictureProgress(): void {
  try {
    localStorage.removeItem(PICTURE_PROGRESS_KEY);
  } catch {
    // The local summary is best-effort and must not block logout.
  }
}
