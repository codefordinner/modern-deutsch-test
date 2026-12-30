import type { ListeningQuestion } from '../api/listening';

export interface QuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  /** Original option index for each displayed option; never sent to learners as a correct answer. */
  originalIndices: number[];
}

const questionPlural = new Intl.PluralRules('ru-RU');
export function questionCountLabel(value: number): string {
  const form = questionPlural.select(value);
  return `${value} ${form === 'one' ? 'вопрос' : form === 'few' ? 'вопроса' : 'вопросов'}`;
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
