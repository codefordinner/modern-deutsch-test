import type { AIBulkJob } from '../api/adminWords';

export type PollResult =
  | { state: 'finished'; job: AIBulkJob }
  | { state: 'timeout' }
  | { state: 'cancelled' };

function waitForNextPoll(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      globalThis.clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = globalThis.setTimeout(done, delayMs);
    signal.addEventListener('abort', done, { once: true });
  });
}

export async function pollAIBulkJob(
  id: string,
  load: (id: string) => Promise<AIBulkJob>,
  signal: AbortSignal,
  { intervalMs = 1500, maxWaitMs = 30 * 60_000 } = {},
): Promise<PollResult> {
  const deadline = Date.now() + maxWaitMs;
  while (!signal.aborted && Date.now() < deadline) {
    let job: AIBulkJob;
    try {
      job = await load(id);
    } catch (error) {
      if (signal.aborted) return { state: 'cancelled' };
      throw error;
    }
    if (signal.aborted) return { state: 'cancelled' };
    if (job.status === 'completed' || job.status === 'failed') return { state: 'finished', job };
    await waitForNextPoll(intervalMs, signal);
  }
  return { state: signal.aborted ? 'cancelled' : 'timeout' };
}
