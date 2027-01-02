type Fetcher<T> = (signal: AbortSignal) => Promise<T>;

interface QueryState<T> {
  data: T | undefined;
  error: unknown;
  isFetching: boolean;
}

interface Entry {
  state: QueryState<unknown>;
  updatedAt: number;
  subscribers: Map<() => void, Fetcher<unknown>>;
  request?: { controller: AbortController; promise: Promise<void> };
  eviction?: ReturnType<typeof setTimeout>;
}

const EMPTY: QueryState<undefined> = { data: undefined, error: undefined, isFetching: false };
const UNUSED_MS = 5 * 60_000;

// Only JSON responses enter this cache. Preserve references across equal refreshes
// without allocating two serialized copies of the entire dictionary.
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!sameJson(a[i], b[i])) return false;
    }
    return true;
  }
  if (Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  const otherKeys = Object.keys(right);
  if (keys.length !== otherKeys.length) return false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key !== otherKeys[i] && !Object.hasOwn(right, key)) return false;
    if (!sameJson(left[key], right[key])) return false;
  }
  return true;
}

function publish(entry: Entry, state: QueryState<unknown>) {
  entry.state = state;
  entry.subscribers.forEach((_, notify) => notify());
}

function cancel(entry: Entry) {
  entry.request?.controller.abort();
  entry.request = undefined;
  if (entry.state.isFetching) entry.state = { ...entry.state, isFetching: false };
}

function load(entry: Entry): Promise<void> {
  if (entry.request) return entry.request.promise;
  const fetcher = entry.subscribers.values().next().value;
  if (!fetcher) return Promise.resolve();

  const controller = new AbortController();
  const { signal } = controller;
  const promise = fetcher(signal).then(
    (data) => {
      if (signal.aborted) return;
      entry.request = undefined;
      entry.updatedAt = Date.now();
      const previous = entry.state.data;
      publish(entry, { data: sameJson(previous, data) ? previous : data, error: undefined, isFetching: false });
    },
    (error: unknown) => {
      if (signal.aborted) return;
      entry.request = undefined;
      entry.updatedAt = 0;
      publish(entry, { ...entry.state, error, isFetching: false });
    },
  );
  entry.request = { controller, promise };
  publish(entry, { ...entry.state, isFetching: true, error: undefined });
  return promise;
}

/** One store per authenticated session. A disposed store can never start another request. */
export class QueryStore {
  private readonly entries = new Map<string, Entry>();
  private disposed = false;

  read<T>(key: string): QueryState<T> {
    return (this.entries.get(key)?.state ?? EMPTY) as QueryState<T>;
  }

  subscribe(key: string, fetcher: Fetcher<unknown>, notify: () => void, staleTimeMs = 60_000) {
    if (this.disposed) return () => {};
    const entry: Entry = this.entries.get(key) ?? { state: EMPTY, updatedAt: 0, subscribers: new Map() };
    this.entries.set(key, entry);
    clearTimeout(entry.eviction);
    entry.subscribers.set(notify, fetcher);
    if (!entry.updatedAt || Date.now() - entry.updatedAt >= staleTimeMs) void load(entry);

    return () => {
      if (!entry.subscribers.delete(notify) || entry.subscribers.size) return;
      // StrictMode and tab switches can immediately re-subscribe to the same key.
      queueMicrotask(() => {
        if (!entry.subscribers.size) cancel(entry);
      });
      entry.eviction = setTimeout(() => this.entries.delete(key), UNUSED_MS);
    };
  }

  refetch(key: string): Promise<void> {
    const entry = this.entries.get(key);
    return entry ? load(entry) : Promise.resolve();
  }

  invalidate = (prefix: string) => {
    for (const [key, entry] of this.entries) {
      if (!key.startsWith(prefix)) continue;
      cancel(entry);
      entry.updatedAt = 0;
      if (entry.subscribers.size) void load(entry);
    }
  };

  dispose() {
    this.disposed = true;
    for (const entry of this.entries.values()) {
      clearTimeout(entry.eviction);
      cancel(entry);
      entry.subscribers.clear();
    }
    this.entries.clear();
  }
}
