import { createContext, useCallback, useContext, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { QueryStore } from './queryStore';

export const QueryStoreContext = createContext<QueryStore | null>(null);

function useQueryStore() {
  const store = useContext(QueryStoreContext);
  if (!store) throw new Error('Missing session query store');
  return store;
}

export function useInvalidateQueries() {
  return useQueryStore().invalidate;
}

export interface UseQueryOptions {
  staleTimeMs?: number;
  enabled?: boolean;
}

export interface UseQueryResult<T> {
  data: T | undefined;
  error: unknown;
  isLoading: boolean;
  isFetching: boolean;
  refetch: () => Promise<void>;
}

export function useQuery<T>(
  key: string,
  fetcher: (signal: AbortSignal) => Promise<T>,
  { staleTimeMs, enabled = true }: UseQueryOptions = {},
): UseQueryResult<T> {
  const store = useQueryStore();
  const fetcherRef = useRef(fetcher);
  useLayoutEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);

  const subscribe = useCallback((notify: () => void) => {
    if (!enabled) return () => {};
    return store.subscribe(key, (signal) => fetcherRef.current(signal), notify, staleTimeMs);
  }, [store, key, enabled, staleTimeMs]);
  const snapshot = () => store.read<T>(key);
  const state = useSyncExternalStore(subscribe, snapshot, snapshot);
  const refetch = useCallback(() => store.refetch(key), [store, key]);

  return {
    ...state,
    isLoading: enabled && state.data === undefined && state.error === undefined,
    refetch,
  };
}
