import { useCallback, useEffect, useRef } from 'react';
import { getAIBulkJob } from '../../api/adminWords';
import { pollAIBulkJob } from '../../utils/aiBulkPolling';

export function useAIBulkJobPoller() {
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    controller.current = new AbortController();
    return () => {
      controller.current?.abort();
      controller.current = null;
    };
  }, []);

  return useCallback((id: string) => {
    const signal = controller.current?.signal;
    if (!signal) return Promise.resolve({ state: 'cancelled' } as const);
    return pollAIBulkJob(id, getAIBulkJob, signal);
  }, []);
}
