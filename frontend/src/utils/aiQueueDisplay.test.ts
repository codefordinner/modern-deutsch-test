import { describe, expect, it } from 'vitest';
import type { AIBulkJob } from '../api/adminWords';
import type { AIQueueItem } from '../api/settings';
import { activeAIEntries, failedAIEntries } from './aiQueueDisplay';

const job = (id: string, operation: string, status: AIBulkJob['status'] = 'running'): AIBulkJob =>
  ({ id, operation, status, total: 1, completed: 0 });
const request = (id: string, operation: string, status: AIQueueItem['status'] = 'running'): AIQueueItem =>
  ({ id, operation, status, createdAt: '' });

describe('activeAIEntries', () => {
  it('counts a listening generation and its provider request once', () => {
    const entries = activeAIEntries(
      [request('provider', 'listening-text')],
      [job('generation', 'listening-text')],
    );
    expect(entries.jobs).toHaveLength(1);
    expect(entries.requests).toHaveLength(0);
  });

  it('retains independent operations and multiple concurrent listening jobs', () => {
    const entries = activeAIEntries(
      [request('provider1', 'listening-text'), request('provider2', 'listening-text'),
        request('other', 'models')],
      [job('first', 'listening-text'), job('second', 'listening-text')],
    );
    expect(entries.jobs).toHaveLength(2);
    expect(entries.requests.map((item) => item.id)).toEqual(['other']);
  });

  it('keeps a request if there is no active parent job', () => {
    const entries = activeAIEntries(
      [request('orphan', 'listening-questions'), request('word', 'word-fill')],
      [job('finished', 'listening-questions', 'completed')],
    );
    expect(entries.requests.map((item) => item.id)).toEqual(['orphan', 'word']);
    expect(entries.jobs).toHaveLength(0);
  });

  it('does not show both a failed listening job and its failed provider request', () => {
    const entries = failedAIEntries(
      [request('provider', 'listening-text', 'failed'), request('unrelated', 'models', 'failed')],
      [job('generation', 'listening-text', 'failed')],
    );
    expect(entries.jobs).toHaveLength(1);
    expect(entries.requests.map((item) => item.id)).toEqual(['unrelated']);
  });
});
