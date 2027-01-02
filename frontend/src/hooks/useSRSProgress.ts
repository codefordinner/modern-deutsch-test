import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { pickCardBySRS, updateSRS } from '../utils/srs';
import type { SrsTrainer } from '../types';
import { getProgress, subscribeProgress, updateProgress } from '../utils/progressStore';
import { isDue } from '../utils/srsDue';
import { useStudyPrefs } from '../utils/studyPrefs';
import { pickRandom } from '../utils/random';
import { getSrsPromotionThreshold } from '../utils/srsWeights';
import { getSyncGeneration, markSyncSettingsChanged, scheduleSync } from '../utils/srsSync';
import { getAccountSettingValue, hasAccountTrainerSettings, updateAccountSetting } from '../utils/trainerSettingsStore';

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return (JSON.parse(raw) as T) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Non-blocking: progress just won't persist across reloads.
  }
}

/**
 * Shared SRS (Leitner) state for a trainer: the account preference and card map.
 *
 * - `pickCard` chooses the next card (box-weighted when SRS is on, uniformly
 *   random otherwise), never repeats the previous card straight away when
 *   there is a choice, and always reads the latest progress, so it is safe
 *   to call from memoised callbacks.
 *   With SRS on and the global "only cards to review" preference set, only due
 *   cards (see utils/srsDue.ts) are considered; when none is due it returns
 *   `undefined` — the trainer then shows its "all done for today" state.
 *   `pickCard` changes identity when that preference changes, which makes the
 *   trainers deal a fresh card.
 * - `recordAnswer` updates and persists progress; it does nothing while SRS is off.
 * - Local answers and server updates share the current account's progress store.
 */
export function useSRSProgress(trainer: SrsTrainer) {
  const useSrsKey = `${trainer}_use_srs`;
  const generation = getSyncGeneration();

  const [useSRS, setUseSRSState] = useState<boolean>(() => {
    const saved = hasAccountTrainerSettings() ? getAccountSettingValue(useSrsKey) : readJSON<unknown>(useSrsKey, true);
    return typeof saved === 'boolean' ? saved : true;
  });
  const getMap = useCallback(() => getProgress().srs[trainer], [trainer]);
  const srsMap = useSyncExternalStore(subscribeProgress, getMap, getMap);
  const [{ dueOnly }] = useStudyPrefs();

  const lastKeyRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const onSettingsUpdated = () => {
      const saved = hasAccountTrainerSettings() ? getAccountSettingValue(useSrsKey) : readJSON<unknown>(useSrsKey, true);
      setUseSRSState(typeof saved === 'boolean' ? saved : true);
    };
    window.addEventListener('app-storage-updated', onSettingsUpdated);
    return () => window.removeEventListener('app-storage-updated', onSettingsUpdated);
  }, [useSrsKey]);

  const setUseSRS = useCallback(
    (value: boolean) => {
      setUseSRSState(value);
      if (hasAccountTrainerSettings()) updateAccountSetting(useSrsKey, value);
      else writeJSON(useSrsKey, value);
      markSyncSettingsChanged();
    },
    [useSrsKey]
  );

  const recordAnswer = useCallback(
    (key: string, isCorrect: boolean) => {
      if (!useSRS || generation !== getSyncGeneration()) return;
      const threshold = getSrsPromotionThreshold();
      const { srs, resetAt } = getProgress();
      const now = new Date(Math.max(Date.now(), resetAt[trainer] + 1));
      const next = updateSRS(srs[trainer], key, isCorrect, now, threshold);
      updateProgress({ srs: { ...srs, [trainer]: next } });
      scheduleSync();
    },
    [useSRS, trainer, generation]
  );

  const resetSRS = useCallback(() => {
    if (generation !== getSyncGeneration()) return;
    const { srs, resetAt } = getProgress();
    updateProgress({
      srs: { ...srs, [trainer]: {} },
      resetAt: { ...resetAt, [trainer]: Math.max(Date.now(), resetAt[trainer] + 1) },
    });
    scheduleSync();
  }, [trainer, generation]);

  const pickCard = useCallback(
    <T>(items: T[], keyFn: (item: T) => string): T | undefined => {
      let pool = items;
      const current = getMap();
      if (useSRS && dueOnly) {
        const now = Date.now();
        pool = items.filter((item) => isDue(current[keyFn(item)], now));
      }
      if (pool.length === 0) return undefined;

      const excludeKey = lastKeyRef.current;
      let picked: T | undefined;
      if (useSRS) {
        picked = pickCardBySRS(pool, current, keyFn, { excludeKey });
      } else {
        const others = excludeKey !== undefined ? pool.filter((item) => keyFn(item) !== excludeKey) : pool;
        picked = pickRandom(others.length > 0 ? others : pool);
      }

      if (picked !== undefined) lastKeyRef.current = keyFn(picked);
      return picked;
    },
    [useSRS, dueOnly, getMap]
  );

  return { useSRS, setUseSRS, srsMap, recordAnswer, resetSRS, pickCard };
}
