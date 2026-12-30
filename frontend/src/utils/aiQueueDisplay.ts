import type { AIBulkJob } from '../api/adminWords';
import type { AIQueueItem } from '../api/settings';

const LISTENING_OPERATIONS = new Set(['listening-text', 'listening-questions']);
const isActive = (item: { status: string }) => item.status === 'running' || item.status === 'queued';

export function aiEntriesForStatus(
  queueItems: AIQueueItem[], bulkJobs: AIBulkJob[],
  matches: (item: { status: string }) => boolean,
) {
  const jobs = bulkJobs.filter(matches);
  const listeningJobs = new Set(jobs.map((job) => job.operation).filter((operation) =>
    operation && LISTENING_OPERATIONS.has(operation)));
  // A listening job owns its Gemini request; the provider queue entry is not
  // another user task. Keep unrelated requests visible.
  const requests = queueItems.filter((item) =>
    matches(item) && !listeningJobs.has(item.operation));
  return { jobs, requests };
}

export const activeAIEntries = (queueItems: AIQueueItem[], bulkJobs: AIBulkJob[]) =>
  aiEntriesForStatus(queueItems, bulkJobs, isActive);

export const failedAIEntries = (queueItems: AIQueueItem[], bulkJobs: AIBulkJob[]) =>
  aiEntriesForStatus(queueItems, bulkJobs, (item) => item.status === 'failed');
