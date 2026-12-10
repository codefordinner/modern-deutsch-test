import { useCallback, useEffect, useRef, useState } from 'react';
import { pickCardBySRS, sanitizeSRSMap, updateSRS } from '../utils/srs';
import type { SRSMap } from '../utils/srs';
import { isDue } from '../utils/srsDue';
import { useStudyPrefs } from '../utils/studyPrefs';
import { pickRandom } from '../utils/random';
import { getSrsPromotionThreshold } from '../utils/srsWeights';
import { useUISettings } from './useUISettings';
import { markSrsReset, markSyncSettingsChanged, scheduleSync, SRS_SYNCED_EVENT, toSrsTrainer } from '../utils/srsSync';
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

const persistTimers = new Map<string, ReturnType<typeof setTimeout>>();
function cancelPersist(key: string): void {
  const timer = persistTimers.get(key);
  if (timer !== undefined) clearTimeout(timer);
  persistTimers.delete(key);
}

function schedulePersist(key: string, value: unknown): void {
  cancelPersist(key);
  persistTimers.set(key, setTimeout(() => {
    persistTimers.delete(key);
    writeJSON(key, value);
  }, 150));
}

/**
 * Shared SRS (Leitner) state for a trainer: the "use SRS" flag and the
 * per-card progress map, both persisted in localStorage under
 * `${storagePrefix}_use_srs` / `${storagePrefix}_srs_state`.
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
 * - When signed in with Telegram, changes are pushed to the server shortly after
 *   and progress from other devices arrives through SRS_SYNCED_EVENT (utils/srsSync.ts).
 */
export function useSRSProgress(storagePrefix: string) {
  const useSrsKey = `${storagePrefix}_use_srs`;
  const stateKey = `${storagePrefix}_srs_state`;

  const [useSRS, setUseSRSState] = useState<boolean>(() => {
    const saved = hasAccountTrainerSettings() ? getAccountSettingValue(useSrsKey) : readJSON<unknown>(useSrsKey, true);
    return typeof saved === 'boolean' ? saved : true;
  });
  const [srsMap, setSrsMap] = useState<SRSMap>(() => sanitizeSRSMap(readJSON<unknown>(stateKey, {})));
  const [{ dueOnly }] = useStudyPrefs();
  const [uiSettings] = useUISettings();

  const srsMapRef = useRef(srsMap);
  useEffect(() => {
    srsMapRef.current = srsMap;
  }, [srsMap]);

  const lastKeyRef = useRef<string | undefined>(undefined);

  // Progress merged in from the server (another device answered) → refresh our copy.
  useEffect(() => {
    const onSynced = () => {
      cancelPersist(stateKey);
      const next = sanitizeSRSMap(readJSON<unknown>(stateKey, {}));
      srsMapRef.current = next;
      setSrsMap(next);
    };
    window.addEventListener(SRS_SYNCED_EVENT, onSynced);
    return () => window.removeEventListener(SRS_SYNCED_EVENT, onSynced);
  }, [stateKey]);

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
      if (!useSRS) return;
      const threshold = uiSettings.useAdminSrsPromotionThreshold ? getSrsPromotionThreshold() : 1;
      const next = updateSRS(srsMapRef.current, key, isCorrect, new Date(), threshold);
      srsMapRef.current = next;
      setSrsMap(next);
      schedulePersist(stateKey, next);
      scheduleSync();
    },
    [useSRS, stateKey, uiSettings.useAdminSrsPromotionThreshold]
  );

  const resetSRS = useCallback(() => {
    cancelPersist(stateKey);
    srsMapRef.current = {};
    setSrsMap({});
    try {
      localStorage.removeItem(stateKey);
    } catch {
      // ignore
    }
    // Tell the other devices too, otherwise the sync would bring the old progress back.
    const trainer = toSrsTrainer(storagePrefix);
    if (trainer) {
      markSrsReset(trainer);
      scheduleSync();
    }
  }, [stateKey, storagePrefix]);

  const pickCard = useCallback(
    <T>(items: T[], keyFn: (item: T) => string): T | undefined => {
      let pool = items;
      if (useSRS && dueOnly) {
        const now = Date.now();
        pool = items.filter((item) => isDue(srsMapRef.current[keyFn(item)], now));
      }
      if (pool.length === 0) return undefined;

      const excludeKey = lastKeyRef.current;
      let picked: T | undefined;
      if (useSRS) {
        picked = pickCardBySRS(pool, srsMapRef.current, keyFn, { excludeKey });
      } else {
        const others = excludeKey !== undefined ? pool.filter((item) => keyFn(item) !== excludeKey) : pool;
        picked = pickRandom(others.length > 0 ? others : pool);
      }

      if (picked !== undefined) lastKeyRef.current = keyFn(picked);
      return picked;
    },
    [useSRS, dueOnly]
  );

  return { useSRS, setUseSRS, srsMap, recordAnswer, resetSRS, pickCard };
}
