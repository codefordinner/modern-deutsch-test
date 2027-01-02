import { describe, expect, it, vi } from 'vitest';
import type { AIBulkJob } from '../api/adminWords';
import { pollAIBulkJob } from './aiBulkPolling';

const job = (status: AIBulkJob['status']): AIBulkJob => ({
  id: 'job-1', status, total: 1, completed: 0, createdAt: '2027-01-01T00:00:00.000Z',
});

describe('admin AI job polling', () => {
  it('returns a finished job without another request', async () => {
    const load = vi.fn().mockResolvedValue(job('completed'));
    expect(await pollAIBulkJob('job-1', load, new AbortController().signal))
      .toEqual({ state: 'finished', job: job('completed') });
    expect(load).toHaveBeenCalledOnce();
  });

  it('stops polling when the page unmounts', async () => {
    const controller = new AbortController();
    const load = vi.fn().mockResolvedValue(job('running'));
    const result = pollAIBulkJob('job-1', load, controller.signal);
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
    controller.abort();
    expect(await result).toEqual({ state: 'cancelled' });
    expect(load).toHaveBeenCalledOnce();
  });

  it('does not publish an in-flight result after cancellation', async () => {
    const controller = new AbortController();
    let resolve!: (value: AIBulkJob) => void;
    const load = vi.fn(() => new Promise<AIBulkJob>((done) => { resolve = done; }));
    const result = pollAIBulkJob('job-1', load, controller.signal);
    controller.abort();
    resolve(job('completed'));
    expect(await result).toEqual({ state: 'cancelled' });
  });
});
