import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { markSyncSettingsChanged } from '../utils/srsSync';
import { getAccountSettingValue, hasAccountTrainerSettings, readDeviceSetting, refreshDeviceSetting, updateAccountSetting, writeDeviceSetting } from '../utils/trainerSettingsStore';

const ACCOUNT_SETTING_KEYS = new Set([
  'words_settings', 'categories_sync', 'numbers_direction', 'numbers_range', 'verbs_mode',
  'verbs_praesens_submode', 'verbs_category', 'time_display_mode', 'time_step_mode', 'articles_category',
  'words_use_srs', 'verbs_use_srs', 'articles_use_srs', 'pronouns_use_srs', 'pronouns_case_mode',
]);
const values = new Map<string, unknown>();
const snapshots = new Map<string, { json: string | undefined; value: unknown }>();
const listeners = new Map<string, Set<() => void>>();

if (typeof window !== 'undefined') {
  window.addEventListener('app-storage-updated', (event) => {
    const keys = (event as CustomEvent<{ keys?: unknown }>).detail?.keys;
    for (const key of ACCOUNT_SETTING_KEYS) {
      if (!Array.isArray(keys) || keys.includes(key)) values.delete(key);
    }
  });
}

function notify(key: string): void {
  listeners.get(key)?.forEach((listener) => listener());
}

/**
 * One external settings store backed by the learner profile or device storage.
 * Stored values are run through `sanitize` first:
 * anything missing, corrupted or from an older version falls back to defaults
 * instead of breaking the trainer. Every storage access is in try/catch.
 *
 * Learner settings are immutable account-store entries; device-only settings
 * are persisted through the same store API.
 */
export function usePersistentState<T>(
  key: string,
  defaultValue: T,
  sanitize: (raw: unknown) => T
): [T, Dispatch<SetStateAction<T>>] {
  const isAccountSetting = ACCOUNT_SETTING_KEYS.has(key);
  const sanitizeRef = useRef(sanitize);
  useEffect(() => {
    sanitizeRef.current = sanitize;
  }, [sanitize]);
  const readCurrent = useCallback((): T => {
    if (isAccountSetting) return hasAccountTrainerSettings() ? sanitizeRef.current(getAccountSettingValue(key)) : defaultValue;
    return readDeviceSetting(key, defaultValue, sanitizeRef.current);
  }, [defaultValue, isAccountSetting, key]);
  const getSnapshot = useCallback((): T => {
    if (!values.has(key)) {
      const value = readCurrent();
      values.set(key, value);
      snapshots.set(key, { json: JSON.stringify(value), value });
    }
    return values.get(key) as T;
  }, [key, readCurrent]);
  const subscribe = useCallback((listener: () => void) => {
    const keyListeners = listeners.get(key) ?? new Set<() => void>();
    keyListeners.add(listener);
    listeners.set(key, keyListeners);
    const onSynced = (event: Event) => {
      const keys = (event as CustomEvent<{ keys?: unknown }>).detail?.keys;
      if (Array.isArray(keys) && !keys.includes(key)) return;
      try {
        const next = isAccountSetting
          ? readCurrent()
          : refreshDeviceSetting(key, defaultValue, sanitizeRef.current);
        const json = JSON.stringify(next);
        const previous = snapshots.get(key);
        if (previous?.json === json) {
          values.set(key, previous.value);
          return;
        }
        snapshots.set(key, { json, value: next });
        values.set(key, next);
        notify(key);
      } catch {
        // ignore unavailable or malformed storage
      }
    };
    window.addEventListener('app-storage-updated', onSynced);
    return () => {
      keyListeners.delete(listener);
      if (keyListeners.size === 0) listeners.delete(key);
      window.removeEventListener('app-storage-updated', onSynced);
    };
  }, [defaultValue, isAccountSetting, key, readCurrent]);
  const value = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const setPersistentValue: Dispatch<SetStateAction<T>> = useCallback((action) => {
    const previous = getSnapshot();
    const next = typeof action === 'function' ? (action as (previous: T) => T)(previous) : action;
    snapshots.set(key, { json: JSON.stringify(next), value: next });
    values.set(key, next);
    if (isAccountSetting) {
      if (hasAccountTrainerSettings()) updateAccountSetting(key, next);
      markSyncSettingsChanged();
    } else {
      writeDeviceSetting(key, next);
    }
    notify(key);
  }, [getSnapshot, isAccountSetting, key]);
  return [value, setPersistentValue];
}

/** Sanitizer for a value that must be one of a fixed list of strings. */
export const oneOf =
  <T extends string>(allowed: readonly T[], fallback: T) =>
  (raw: unknown): T =>
    allowed.includes(raw as T) ? (raw as T) : fallback;

/** Sanitizer for a boolean field of a stored object. */
export const asBool = (raw: unknown, fallback: boolean): boolean => (typeof raw === 'boolean' ? raw : fallback);
