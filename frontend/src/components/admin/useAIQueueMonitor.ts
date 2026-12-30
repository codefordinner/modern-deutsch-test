import { useCallback, useEffect, useRef, useState } from "react";
import { getAIBulkJobs, type AIBulkJob } from "../../api/adminWords";
import { fetchAIQueue, type AIQueueSnapshot } from "../../api/settings";

const EXCLUDED_OPERATIONS = new Set([
  "picture-description",
  "picture-format",
  "picture-check",
  "prompt-test",
]);

export function useAIQueueMonitor(enabled: boolean) {
  const [queue, setQueue] = useState<AIQueueSnapshot | null>(null);
  const [bulkJobs, setBulkJobs] = useState<AIBulkJob[]>([]);
  const [clock, setClock] = useState(0);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const requestRevision = revision.current;
    const [jobs, snapshot] = await Promise.all([getAIBulkJobs(), fetchAIQueue()]);
    if (requestRevision !== revision.current) return;
    setBulkJobs(jobs.jobs.filter((job) => !job.operation || !EXCLUDED_OPERATIONS.has(job.operation)));
    setQueue(snapshot);
  }, []);
  const refreshAfterClear = useCallback(async () => {
    revision.current += 1;
    await refresh();
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;

    const source = new EventSource("/api/settings/ai/queue");
    source.onmessage = (event) => {
      try {
        setQueue(JSON.parse(event.data) as AIQueueSnapshot);
      } catch {
        // Ignore malformed server-sent events.
      }
    };

    const poll = () => { void refresh().catch(() => undefined); };
    poll();
    const fallback = window.setInterval(poll, 5000);
    const ticker = window.setInterval(() => setClock(Date.now()), 1000);
    return () => {
      source.close();
      window.clearInterval(fallback);
      window.clearInterval(ticker);
    };
  }, [enabled, refresh]);

  return { queue, bulkJobs, clock, refreshAfterClear };
}
