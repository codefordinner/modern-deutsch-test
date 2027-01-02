import type { ListeningGeneration, ListeningPassage, ListeningQuestion } from '../api/listening';

export interface QuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  /** Original option index for each displayed option; never sent to learners as a correct answer. */
  originalIndices: number[];
}

const questionPlural = new Intl.PluralRules('ru-RU');
export function formatListeningTime(seconds: number): string {
  const total = Math.floor(Number.isFinite(seconds) && seconds > 0 ? seconds : 0);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function questionCountLabel(value: number): string {
  const form = questionPlural.select(value);
  return `${value} ${form === 'one' ? 'вопрос' : form === 'few' ? 'вопроса' : 'вопросов'}`;
}

export function actionableListeningGenerations(
  jobs: ListeningGeneration[], passages: ListeningPassage[],
): ListeningGeneration[] {
  const unpublished = new Set(passages.filter((passage) => !passage.isActive).map((passage) => passage.id));
  return jobs.filter((job) => job.status !== 'completed' || (job.passageId && unpublished.has(job.passageId)));
}

export function shuffleItems<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

export function buildListeningQuiz(questions: ListeningQuestion[], count: number,
  random: () => number = Math.random): QuizQuestion[] {
  return shuffleItems(questions.filter((question): question is ListeningQuestion & { id: string } =>
    Boolean(question.id) && question.options.length === 4), random)
    .slice(0, Math.max(0, Math.min(count, questions.length)))
    .map((question) => {
      const originalIndices = shuffleItems([0, 1, 2, 3], random);
      return {
        id: question.id, prompt: question.prompt, originalIndices,
        options: originalIndices.map((index) => question.options[index]),
      };
    });
}

export type ListeningProgress = { listened: boolean; answeredIds: string[]; correctIds?: string[]; updatedAt?: number; resetAt?: number };
export type ListeningStatus = 'new' | 'listened' | 'partial' | 'completed';

export function listeningCompletion(progress: ListeningProgress | undefined, questionIds: readonly string[]) {
  const known = new Set(questionIds);
  const answered = new Set(progress?.correctIds?.filter((id) => known.has(id)) ?? []);
  const status: ListeningStatus = known.size > 0 && answered.size === known.size ? 'completed'
    : answered.size > 0 ? 'partial' : progress?.listened ? 'listened' : 'new';
  return { status, answered: answered.size, total: known.size };
}

export function remainingListeningQuestions(questions: ListeningQuestion[], progress: ListeningProgress | undefined): ListeningQuestion[] {
  const answered = new Set(progress?.correctIds ?? []);
  const remaining = questions.filter((question) => !question.id || !answered.has(question.id));
  return remaining.length ? remaining : questions;
}
