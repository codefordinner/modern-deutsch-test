import { useEffect, useState } from "react";
import { getAIBulkJobs } from "../../api/adminWords";
import { fetchAIQueue } from "../../api/settings";

export function useActiveAITaskCount() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    const refresh = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const [bulkResult, queue] = await Promise.all([
          getAIBulkJobs(),
          fetchAIQueue(),
        ]);
        if (!active) return;
        const activeBulkJobs = bulkResult.jobs.filter(
          (job) => job.status === "queued" || job.status === "running",
        ).length;
        const activeQueueItems = queue.items.filter(
          (item) => item.status === "queued" || item.status === "running",
        ).length;
        setCount(activeBulkJobs + activeQueueItems);
      } catch {
        // Keep the latest known count if a temporary refresh fails.
      } finally {
        inFlight = false;
      }
    };

    void refresh();
    const interval = window.setInterval(() => void refresh(), 5000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  return count;
}
