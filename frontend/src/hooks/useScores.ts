import { useCallback, useSyncExternalStore } from 'react';
import type { ScoredTab } from '../config/tabs';
import { getProgress, subscribeProgress, updateProgress } from '../utils/progressStore';
import { incrementDailyCount } from '../utils/studyPrefs';
import { getSyncGeneration, scheduleSync } from '../utils/srsSync';

const getScores = () => getProgress().scores;

function addAnswer(tab: ScoredTab, isCorrect: boolean) {
  const scores = getScores();
  const current = scores[tab];
  const streak = isCorrect ? current.streak + 1 : 0;
  const next = {
    correct: current.correct + (isCorrect ? 1 : 0),
    total: current.total + 1,
    streak,
    bestStreak: Math.max(current.bestStreak, streak),
    updatedAt: Math.max(Date.now(), current.updatedAt + 1),
  };
  updateProgress({ scores: { ...scores, [tab]: next } });
  incrementDailyCount();
  scheduleSync();
}

export function useScores() {
  const scores = useSyncExternalStore(subscribeProgress, getScores, getScores);
  const generation = getSyncGeneration();
  const recordAnswer = useCallback((tab: ScoredTab, isCorrect: boolean) => {
    if (generation === getSyncGeneration()) addAnswer(tab, isCorrect);
  }, [generation]);
  const resetScore = useCallback((tab: ScoredTab) => {
    if (generation !== getSyncGeneration()) return;
    const current = getScores();
    const updatedAt = Math.max(Date.now(), current[tab].updatedAt + 1);
    const next = { correct: 0, total: 0, streak: 0, bestStreak: 0, updatedAt };
    updateProgress({ scores: { ...current, [tab]: next } });
    scheduleSync();
  }, [generation]);
  return { scores, recordAnswer, resetScore };
}
