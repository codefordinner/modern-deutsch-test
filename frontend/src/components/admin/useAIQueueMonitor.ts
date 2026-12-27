import { useEffect, useState } from "react";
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

    const refresh = () => {
      void Promise.all([getAIBulkJobs(), fetchAIQueue()])
        .then(([jobs, snapshot]) => {
          setBulkJobs(
            jobs.jobs.filter(
              (job) => !job.operation || !EXCLUDED_OPERATIONS.has(job.operation),
            ),
          );
          setQueue(snapshot);
        })
        .catch(() => undefined);
    };

    refresh();
    const fallback = window.setInterval(refresh, 5000);
    const ticker = window.setInterval(() => setClock(Date.now()), 1000);
    return () => {
      source.close();
      window.clearInterval(fallback);
      window.clearInterval(ticker);
    };
  }, [enabled]);

  return { queue, bulkJobs, clock };
}
