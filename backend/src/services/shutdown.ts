// One lifetime per server process, shared by workers started at boot and by HTTP requests.
const controller = new AbortController();
export const shutdownSignal = controller.signal;
const pending = new Set<Promise<unknown>>();

export function requestShutdown(): void {
  controller.abort();
}

/** Callers own error handling. Keep Prisma connected until detached writes have settled. */
export function trackBackgroundTask(task: Promise<unknown>): void {
  pending.add(task);
  const finished = () => pending.delete(task);
  void task.then(finished, finished);
}

export async function drainBackgroundTasks(): Promise<void> {
  while (pending.size) await Promise.allSettled(pending);
}
