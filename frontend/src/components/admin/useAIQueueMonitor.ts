import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { AIBulkJob } from "../../api/adminWords";
import type { AIQueueSnapshot } from "../../api/settings";
import { activeAIEntries, failedAIEntries } from "../../utils/aiQueueDisplay";
import { startAIQueueMonitor } from "../../utils/aiQueueMonitor";

const EXCLUDED_OPERATIONS = new Set([
  "picture-description",
  "picture-format",
  "picture-check",
  "prompt-test",
]);

function subscribeVisibility(notify: () => void) {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}

const queueStatusOrder: Record<AIQueueSnapshot["items"][number]["status"], number> = {
  running: 0, queued: 1, failed: 2, completed: 3,
};

export function useAIQueueMonitor() {
  const visible = useSyncExternalStore(subscribeVisibility, () => !document.hidden);
  const [queue, setQueue] = useState<AIQueueSnapshot | null>(null);
  const [bulkJobs, setBulkJobs] = useState<AIBulkJob[]>([]);
  const monitor = useRef<ReturnType<typeof startAIQueueMonitor> | null>(null);

  useEffect(() => {
    if (!visible) return;
    monitor.current = startAIQueueMonitor(setQueue, (jobs) => {
      setBulkJobs(jobs.filter((job) => !job.operation || !EXCLUDED_OPERATIONS.has(job.operation)));
    });
    return () => {
      monitor.current?.stop();
      monitor.current = null;
    };
  }, [visible]);

  return useMemo(() => {
    const items = queue?.items?.toSorted((a, b) =>
      queueStatusOrder[a.status] - queueStatusOrder[b.status] || b.createdAt.localeCompare(a.createdAt),
    ) ?? [];
    const activeEntries = activeAIEntries(items, bulkJobs);
    return {
      visible, enabled: visible, queue, bulkJobs, activeEntries,
      activeCount: activeEntries.jobs.length + activeEntries.requests.length,
      failedEntries: failedAIEntries(items, bulkJobs),
      refreshAfterClear: () => monitor.current?.refreshAfterClear(),
    };
  }, [visible, queue, bulkJobs]);
}
