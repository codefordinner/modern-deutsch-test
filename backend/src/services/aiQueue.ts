import { randomUUID } from 'node:crypto';
import { config } from '../config';
import { AIServiceError, normalizeAIError, recordAIError } from './aiErrorLog';
import { wasAIErrorLogged } from './aiErrorState';
import { shutdownSignal } from './shutdown';

export type AIQueueStatus = 'queued' | 'running' | 'completed' | 'failed';
export type AIQueuePriority = 'interactive' | 'batch';
export interface AIQueueItem {
  id: string;
  operation: string;
  profileId?: string;
  model?: string;
  status: AIQueueStatus;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
}

type Task = {
  item: AIQueueItem;
  operation: string;
  priority: AIQueuePriority;
  run: (signal: AbortSignal) => Promise<unknown>;
  prompt?: string;
  logContent?: boolean;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
  controller: AbortController;
  queueTimeout?: ReturnType<typeof setTimeout>;
};
const tasks: Task[] = [];
const items = new Map<string, AIQueueItem>();
const listeners = new Set<(snapshot: AIQueueItem[]) => void>();
const MAX_HISTORY = 100;
let active = 0;
let starting = 0;
const CONCURRENCY = config.aiQueueConcurrency;
const DEFAULT_REQUESTS_PER_MINUTE = 10;
let requestsPerMinute = DEFAULT_REQUESTS_PER_MINUTE;
const requestStarts: number[] = [];

function snapshot(): AIQueueItem[] {
  return [...items.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
function notify(): void {
  const value = snapshot();
  for (const listener of listeners) {
    try { listener(value); } catch { /* Disconnected SSE clients must not affect processing. */ }
  }
}
function trim(): void {
  const finished = snapshot().filter((item) => item.status === 'completed' || item.status === 'failed');
  for (const item of finished.slice(0, Math.max(0, finished.length - MAX_HISTORY))) items.delete(item.id);
}

function schedulePictureQueueTimeout(task: Task): void {
  if (!task.operation.startsWith('picture-')) return;
  task.queueTimeout = setTimeout(() => {
    if (task.item.status !== 'queued') return;
    const queuedIndex = tasks.indexOf(task);
    if (queuedIndex >= 0) {
      tasks.splice(queuedIndex, 1);
      task.item.status = 'failed';
      task.item.error = 'AI_QUEUE_TIMEOUT';
      task.item.finishedAt = new Date().toISOString();
      const failure = new AIServiceError('AI_QUEUE_TIMEOUT', { queueWaitMs: Math.max(0, Date.now() - Date.parse(task.item.createdAt)) });
      void recordAIError({ operation: task.operation, profileId: task.item.profileId, error: failure }).finally(() => task.reject(failure));
      notify();
    }
    task.controller.abort();
    void pump();
  }, 5 * 60_000);
}

function nextTaskIndex(): number {
  const interactiveIndex = tasks.findIndex((task) => task.priority === 'interactive');
  if (interactiveIndex >= 0) return interactiveIndex;
  const batchIndex = tasks.findIndex((task) => task.priority === 'batch');
  const canUseReservedSlot = CONCURRENCY > 1 && active + starting < CONCURRENCY - 1;
  const queueOtherwiseIdle = active + starting === 0;
  return batchIndex >= 0 && (canUseReservedSlot || queueOtherwiseIdle) ? batchIndex : -1;
}

async function pump(): Promise<void> {
  while (active + starting < CONCURRENCY) {
    const index = nextTaskIndex();
    if (index < 0) return;
    const [task] = tasks.splice(index, 1);
    if (!task) return;
    starting++;
    notify();
    let started = false;
    let attemptStartedAt = 0;
    let attempts = 0;
    const signal = AbortSignal.any([task.controller.signal, shutdownSignal]);
    try {
      while (true) {
        await waitForRequestSlot(task.operation, signal);
        if (task.queueTimeout) clearTimeout(task.queueTimeout);
        if (!started) {
          starting--;
          active++;
          started = true;
          attemptStartedAt = Date.now();
          task.item.status = 'running';
          task.item.startedAt = new Date(attemptStartedAt).toISOString();
          notify();
        }
        attempts++;
        try {
          const result = await task.run(signal);
          if (result instanceof Response && !result.ok && task.operation !== 'models') {
            const response = await result.clone().text().catch(() => undefined);
            throw new AIServiceError(
              result.status === 401 || result.status === 403 ? 'INVALID_API_KEY'
                : result.status === 429 ? 'AI_RATE_LIMITED'
                  : result.status === 408 || result.status === 504 ? 'AI_TIMEOUT'
                    : result.status >= 500 ? 'GEMINI_UNAVAILABLE' : 'GEMINI_REQUEST_FAILED',
              {
                providerStatus: result.status,
                model: task.item.model,
                ...(task.logContent === false ? {} : { prompt: task.prompt, response }),
              },
            );
          }
          if (result instanceof Response && !result.ok) {
            task.item.status = 'failed';
            task.item.error = `HTTP_${result.status}`;
          } else {
            task.item.status = 'completed';
          }
          task.item.finishedAt = new Date().toISOString();
          task.resolve(result);
          break;
        } catch (error) {
          const failure = normalizeAIError(error, { model: task.item.model, prompt: task.prompt });
          const code = failure instanceof AIServiceError ? failure.code : '';
          const retryable = code === 'AI_RATE_LIMITED' || code === 'GEMINI_UNAVAILABLE';
          if (!retryable || attempts >= 3 || signal.aborted) throw failure;
          const backoff = Math.min(4_000, 400 * (2 ** (attempts - 1))) + Math.floor(Math.random() * 250);
          await abortableDelay(backoff, signal);
        }
      }
    } catch (error) {
      task.item.status = 'failed';
      task.item.finishedAt = new Date().toISOString();
      if (shutdownSignal.aborted) {
        task.item.error = 'AI_JOB_INTERRUPTED';
        task.reject(new AIServiceError(task.item.error));
        continue;
      }
      const durationMs = attemptStartedAt ? Date.now() - attemptStartedAt : undefined;
      const failure = normalizeAIError(error, { model: task.item.model, prompt: task.prompt });
      if (failure && typeof failure === 'object') {
        const details = failure as { durationMs?: number; queueWaitMs?: number; model?: string; prompt?: string };
        if (durationMs !== undefined) details.durationMs ??= durationMs;
        details.queueWaitMs ??= Math.max(0, (started ? attemptStartedAt : Date.now()) - Date.parse(task.item.createdAt));
        if (!details.model && task.item.model) details.model = task.item.model;
        if (!details.prompt && task.prompt) details.prompt = task.prompt;
      }
      if (!wasAIErrorLogged(failure) && !(failure instanceof AIServiceError && failure.logged)) await recordAIError({ operation: task.operation, profileId: task.item.profileId, error: failure, durationMs });
      task.item.error = failure instanceof Error ? failure.message : 'AI_ERROR';
      task.reject(failure);
    } finally {
      if (task.queueTimeout) clearTimeout(task.queueTimeout);
      if (started) active--;
      else starting--;
      trim();
      notify();
      void pump();
    }
  }
}

/** Updates the shared provider request limit without restarting the queue. */
export function configureAIRequestRateLimit(value: number): void {
  requestsPerMinute = Math.max(1, Math.min(60, Math.round(value)));
}

async function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw new AIServiceError('AI_QUEUE_TIMEOUT');
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); reject(new AIServiceError('AI_QUEUE_TIMEOUT')); };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function waitForRequestSlot(operation: string, signal: AbortSignal): Promise<void> {
  // Model-catalog requests are synchronous admin UX, not durable jobs. Fail
  // quickly rather than holding the HTTP request until a proxy times it out.
  const maxWaitMs = operation === 'models' ? 15_000 : operation.startsWith('picture-') ? 5 * 60_000 : 10 * 60_000;
  const startedWaitingAt = Date.now();
  while (true) {
    if (signal.aborted) throw new AIServiceError('AI_QUEUE_TIMEOUT');
    const now = Date.now();
    while (requestStarts.length && requestStarts[0] <= now - 60_000) requestStarts.shift();
    if (requestStarts.length < requestsPerMinute) { requestStarts.push(now); return; }
    const remainingWait = maxWaitMs - (now - startedWaitingAt);
    if (remainingWait <= 0) throw new AIServiceError('AI_QUEUE_TIMEOUT');
    const waitMs = Math.max(50, requestStarts[0] + 60_000 - now);
    await abortableDelay(Math.min(waitMs, remainingWait), signal);
  }
}

export function enqueueAI<T>(
  operation: string,
  profileId: string | undefined,
  run: (signal: AbortSignal) => Promise<T>,
  model?: string,
  trace?: { prompt?: string; priority?: AIQueuePriority; logContent?: boolean },
): Promise<T> {
  if (shutdownSignal.aborted) return Promise.reject(new AIServiceError('AI_JOB_INTERRUPTED'));
  const item: AIQueueItem = {
    id: randomUUID(), operation, ...(profileId ? { profileId } : {}), ...(model ? { model } : {}),
    status: 'queued', createdAt: new Date().toISOString(),
  };
  items.set(item.id, item);
  notify();
  return new Promise<T>((resolve, reject) => {
    const task: Task = {
      item, operation, priority: trace?.priority ?? (operation.startsWith('picture-') ? 'interactive' : 'batch'),
      run, prompt: trace?.prompt, logContent: trace?.logContent,
      resolve: resolve as (value: unknown) => void, reject, controller: new AbortController(),
    };
    tasks.push(task);
    schedulePictureQueueTimeout(task);
    void pump();
  });
}

export function readAIQueue(): { items: AIQueueItem[]; active: number; waiting: number; concurrency: number } {
  return { items: snapshot(), active, waiting: tasks.length + starting, concurrency: CONCURRENCY };
}
/** Remove only historical requests; queued and running requests must remain observable. */
export function clearFinishedAIQueueItems(): void {
  for (const [id, item] of items) {
    if (item.status === 'completed' || item.status === 'failed') items.delete(id);
  }
  notify();
}
export function subscribeAIQueue(listener: (snapshot: AIQueueItem[]) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
