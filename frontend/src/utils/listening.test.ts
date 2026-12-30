import { describe, expect, it } from 'vitest';
import { buildListeningQuiz, questionCountLabel } from './listening';
import { emptySyncData, mergeSyncData } from './srsSyncData';

describe('buildListeningQuiz', () => {
  it('keeps listening scores in the synced progress', () => {
    const local = emptySyncData();
    const remote = emptySyncData();
    remote.scores.listening = { correct: 2, total: 3, streak: 1, bestStreak: 2, updatedAt: 10 };
    expect(mergeSyncData(local, remote).scores.listening.total).toBe(3);
  });
  it('uses Russian question count forms', () => {
    expect([1, 2, 5, 21, 22].map(questionCountLabel)).toEqual([
      '1 вопрос', '2 вопроса', '5 вопросов', '21 вопрос', '22 вопроса',
    ]);
  });
  it('selects distinct questions and preserves option mapping', () => {
    const questions = Array.from({ length: 30 }, (_, index) => ({
      id: String(index), prompt: `Question ${index}`,
      options: ['A', 'B', 'C', 'D'],
    }));
    const quiz = buildListeningQuiz(questions, 12, () => 0);
    expect(quiz).toHaveLength(12);
    expect(new Set(quiz.map((question) => question.id)).size).toBe(12);
    for (const question of quiz) {
      expect(question.options).toEqual(question.originalIndices.map((index) => questions[0].options[index]));
      expect(new Set(question.originalIndices).size).toBe(4);
    }
  });
});
