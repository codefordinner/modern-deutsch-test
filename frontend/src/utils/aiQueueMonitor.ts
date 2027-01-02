import { getAIBulkJobs, type AIBulkJob } from '../api/adminWords';
import { fetchAIQueue, openAIQueueStream, type AIQueueSnapshot } from '../api/settings';

const POLL_MS = 5000;

function poll<T>(load: (signal: AbortSignal) => Promise<T>, publish: (value: T) => void) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  let inFlight = false;
  async function refresh() {
    if (inFlight) return;
    inFlight = true;
    try {
      const value = await load(AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]));
      if (!controller.signal.aborted) publish(value);
    } catch {
      // Keep the last snapshot on transient errors.
    } finally {
      inFlight = false;
    }
    if (!controller.signal.aborted) timer = setTimeout(refresh, POLL_MS);
  }
  void refresh();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}

export function startAIQueueMonitor(
  setQueue: (snapshot: AIQueueSnapshot) => void,
  setJobs: (jobs: AIBulkJob[]) => void,
) {
  // Bulk jobs have a separate lifecycle and are not part of the SSE stream.
  const pollJobs = () => poll(getAIBulkJobs, ({ jobs }) => setJobs(jobs));
  let stopJobs = pollJobs();
  let stopFallback: (() => void) | undefined;
  let fallbackRevision = 0;
  let source: EventSource | undefined;
  function startFallback() {
    stopFallback ??= poll(fetchAIQueue, setQueue);
  }
  function stopQueueFallback() {
    fallbackRevision += 1;
    stopFallback?.();
    stopFallback = undefined;
  }

  // The server sends a snapshot immediately, even for an empty queue.
  const initialTimeout = setTimeout(startFallback, POLL_MS);
  try {
    source = openAIQueueStream();
    source.onerror = startFallback;
    source.onmessage = (event) => {
      let snapshot: AIQueueSnapshot;
      try {
        snapshot = JSON.parse(event.data);
        if (!Array.isArray(snapshot?.items)) return;
      } catch {
        return;
      }
      clearTimeout(initialTimeout);
      stopQueueFallback();
      setQueue(snapshot);
    };
  } catch {
    startFallback();
  }

  return {
    refreshAfterClear() {
      stopJobs();
      stopJobs = pollJobs();
      // Clearing history also emits an up-to-date SSE snapshot.
      if (stopFallback) {
        stopQueueFallback();
        const requestRevision = fallbackRevision;
        const currentFallback = poll(fetchAIQueue, (snapshot) => {
          if (requestRevision === fallbackRevision) setQueue(snapshot);
        });
        stopFallback = currentFallback;
      }
    },
    stop() {
      clearTimeout(initialTimeout);
      source?.close();
      stopFallback?.();
      stopJobs();
    },
  };
}

