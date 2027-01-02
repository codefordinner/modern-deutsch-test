import { describe, expect, it } from 'vitest';
import { actionableListeningGenerations, buildListeningQuiz, formatListeningTime, listeningCompletion, questionCountLabel, remainingListeningQuestions } from './listening';
import type { ListeningGeneration, ListeningPassage } from '../api/listening';
import { emptySyncData, mergeSyncData, sanitizeSyncData } from './srsSyncData';

describe('buildListeningQuiz', () => {
  it('formats playback time and handles unknown durations', () => {
    expect([0, 9.9, 75.8, Infinity, NaN].map(formatListeningTime)).toEqual([
      '0:00', '0:09', '1:15', '0:00', '0:00',
    ]);
  });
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

describe('actionableListeningGenerations', () => {
  it('hides published and deleted results while keeping unpublished drafts and pending or failed jobs', () => {
    const job = (id: string, status: ListeningGeneration['status'], passageId: string | null = null) =>
      ({ id, status, passageId }) as ListeningGeneration;
    const passage = (id: string, isActive: boolean) => ({ id, isActive }) as ListeningPassage;
    const jobs = [
      job('draft', 'completed', 'draft-passage'),
      job('published', 'completed', 'published-passage'),
      job('deleted', 'completed', 'deleted-passage'),
      job('pending', 'questions_generating'),
      job('failed', 'failed'),
    ];
    expect(actionableListeningGenerations(jobs, [
      passage('draft-passage', false), passage('published-passage', true),
    ])).toEqual([jobs[0], jobs[3], jobs[4]]);
  });
});

describe('listening progress', () => {
  const questions = ['a', 'b', 'c', 'd'].map((id) => ({ id, prompt: id, options: ['A', 'B', 'C', 'D'] }));
  it('distinguishes listening, partial and completed passages', () => {
    expect(listeningCompletion(undefined, ['a', 'b']).status).toBe('new');
    expect(listeningCompletion({ listened: true, answeredIds: [] }, ['a', 'b']).status).toBe('listened');
    expect(listeningCompletion({ listened: true, answeredIds: ['a'], correctIds: ['a'] }, ['a', 'b']).status).toBe('partial');
    expect(listeningCompletion({ listened: false, answeredIds: ['a', 'b'], correctIds: [] }, ['a', 'b']).status).toBe('new');
    expect(listeningCompletion({ listened: false, answeredIds: ['a', 'b'], correctIds: ['a', 'b'] }, ['a', 'b']).status).toBe('completed');
  });
  it('asks only unanswered questions and ignores removed questions', () => {
    const saved = { listened: true, answeredIds: ['a', 'b', 'deleted'], correctIds: ['a', 'deleted'] };
    expect(remainingListeningQuestions(questions, saved).map((question) => question.id)).toEqual(['b', 'c', 'd']);
    expect(buildListeningQuiz(remainingListeningQuestions(questions, saved), 5, () => 0)).toHaveLength(3);
    expect(listeningCompletion(saved, questions.map((question) => question.id)).answered).toBe(1);
    expect(remainingListeningQuestions(questions, { listened: true, answeredIds: ['a', 'b', 'c', 'd'], correctIds: ['a', 'b', 'c', 'd'] })).toEqual(questions);
  });
  it('merges question IDs and playback status across devices and sanitizes malformed data', () => {
    const local = emptySyncData();
    const remote = emptySyncData();
    local.listening.p = { listened: true, answeredIds: ['a'] };
    remote.listening.p = { listened: false, answeredIds: ['b', 'a'] };
    const merged = mergeSyncData(local, remote);
    expect(merged.listening.p).toEqual({ listened: true, answeredIds: ['a', 'b'] });
    expect(mergeSyncData(emptySyncData(), merged).listening.p.answeredIds).toEqual(['a', 'b']);
    const untrusted = JSON.parse('{"listening":{"p":{"listened":true,"answeredIds":["a","a",1,"b"],"correctIds":["a","__proto__","a"]},"__proto__":{"listened":true,"answeredIds":["bad"]}}}');
    const cleaned = sanitizeSyncData(untrusted);
    expect(cleaned.listening.p).toEqual({ listened: true, answeredIds: ['a', 'b'], correctIds: ['a'] });
    expect(Object.hasOwn(cleaned.listening, '__proto__')).toBe(false);
  });
  it('does not restore listening after an administrator resets all progress', () => {
    const old = emptySyncData();
    old.listening.p = { listened: true, answeredIds: ['a'], correctIds: ['a'], updatedAt: 10 };
    const reset = emptySyncData();
    reset.resetAt.listening = 20;
    const merged = mergeSyncData(old, reset);
    expect(merged.listening).toEqual({});
    expect(mergeSyncData(old, merged).listening).toEqual({});
    const fresh = emptySyncData();
    fresh.listening.p = { listened: true, answeredIds: ['b'], correctIds: ['b'], updatedAt: 30 };
    expect(mergeSyncData(merged, fresh).listening.p.correctIds).toEqual(['b']);
  });
  it('keeps a per-passage reset across devices and permits new answers afterward', () => {
    const remote = emptySyncData();
    const reset = emptySyncData();
    remote.listening.p = { listened: true, answeredIds: ['a', 'b'], updatedAt: 10 };
    reset.listening.p = { listened: false, answeredIds: [], resetAt: 20, updatedAt: 20 };
    const merged = mergeSyncData(remote, reset);
    expect(merged.listening.p).toEqual(reset.listening.p);
    expect(mergeSyncData(merged, remote).listening.p).toEqual(reset.listening.p);
    const fresh = emptySyncData();
    fresh.listening.p = { listened: true, answeredIds: ['c'], resetAt: 20, updatedAt: 30 };
    expect(mergeSyncData(merged, fresh).listening.p).toEqual(fresh.listening.p);
    expect(mergeSyncData(sanitizeSyncData({ listening: { p: { listened: true, answeredIds: ['old'] } } }), reset).listening.p).toEqual(reset.listening.p);
  });
});
