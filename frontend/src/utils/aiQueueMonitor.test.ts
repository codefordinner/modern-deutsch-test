import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getAIBulkJobs } from '../api/adminWords';
import { fetchAIQueue } from '../api/settings';
import { startAIQueueMonitor } from './aiQueueMonitor';

vi.mock('../api/adminWords', () => ({ getAIBulkJobs: vi.fn() }));
vi.mock('../api/settings', () => ({ fetchAIQueue: vi.fn(), openAIQueueStream: () => new EventSource('/') }));

const snapshot = { active: 0, waiting: 0, concurrency: 2, items: [] };
let source: EventSource;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', class {
    constructor() { source = this as unknown as EventSource; }
    close = vi.fn();
  });
  vi.mocked(getAIBulkJobs).mockResolvedValue({ jobs: [] });
  vi.mocked(fetchAIQueue).mockResolvedValue(snapshot);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function message() {
  source.onmessage?.(new MessageEvent('message', { data: JSON.stringify(snapshot) }));
}

it('polls only bulk summaries while streaming and releases timers on close', async () => {
  const queue = vi.fn();
  const monitor = startAIQueueMonitor(queue, vi.fn());
  message();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(getAIBulkJobs).toHaveBeenCalledTimes(3);
  expect(fetchAIQueue).not.toHaveBeenCalled();
  expect(queue).toHaveBeenCalledWith(snapshot);
  monitor.stop();
  expect(source.close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('falls back once per outage and ignores a late HTTP response after SSE recovers', async () => {
  const queue = vi.fn();
  let resolve!: (value: typeof snapshot) => void;
  const pending = new Promise<typeof snapshot>((done) => { resolve = done; });
  vi.mocked(fetchAIQueue).mockResolvedValueOnce(snapshot).mockReturnValueOnce(pending);
  const monitor = startAIQueueMonitor(queue, vi.fn());
  message();
  source.onerror?.(new Event('error'));
  source.onerror?.(new Event('error'));
  await vi.advanceTimersByTimeAsync(15_000);
  expect(fetchAIQueue).toHaveBeenCalledTimes(2);
  expect(queue).toHaveBeenCalledTimes(2);
  message();
  resolve({ ...snapshot, active: 1 });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(queue).toHaveBeenCalledTimes(3);
  expect(queue).toHaveBeenLastCalledWith(snapshot);
  expect(fetchAIQueue).toHaveBeenCalledTimes(2);
  monitor.stop();
});

it('does not overlap slow jobs polls or restore results from before a clear', async () => {
  const jobs = vi.fn();
  let resolve!: (value: { jobs: [] }) => void;
  const pending = new Promise<{ jobs: [] }>((done) => { resolve = done; });
  vi.mocked(getAIBulkJobs).mockReturnValueOnce(pending);
  vi.mocked(getAIBulkJobs).mockResolvedValue({ jobs: [] });
  const monitor = startAIQueueMonitor(vi.fn(), jobs);
  message();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(getAIBulkJobs).toHaveBeenCalledOnce();
  monitor.refreshAfterClear();
  resolve({ jobs: [] });
  await vi.advanceTimersByTimeAsync(0);
  expect(jobs).toHaveBeenCalledOnce();
  expect(fetchAIQueue).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(getAIBulkJobs).toHaveBeenCalledTimes(4);
  monitor.stop();
});

