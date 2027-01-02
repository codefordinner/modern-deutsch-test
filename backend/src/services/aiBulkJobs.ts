import { randomUUID } from 'node:crypto';
import { prisma } from '../db';
import { trackBackgroundTask } from './shutdown';

export type AIBulkJobStatus = 'queued' | 'running' | 'completed' | 'failed';
export interface AIBulkJob { id: string; ownerId?: string; quotaDay?: string; operation?: string; resourceId?: string; status: AIBulkJobStatus; total: number; completed: number; count?: number; result?: unknown; error?: string; createdAt: string; startedAt?: string; finishedAt?: string }
const jobs = new Map<string, AIBulkJob>();
const activeLearnerJobs = new Set<string>();
const MAX_JOBS = 100;
const processStartedAt = new Date();

export function claimLearnerJob(ownerId: string): boolean {
  if (activeLearnerJobs.has(ownerId)) return false;
  activeLearnerJobs.add(ownerId);
  return true;
}
export function releaseLearnerJob(ownerId: string): void { activeLearnerJobs.delete(ownerId); }

function trim(): void {
  const finished = [...jobs.values()].filter((job) => job.status === 'completed' || job.status === 'failed').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const expired = finished.slice(0, Math.max(0, finished.length - MAX_JOBS));
  for (const job of expired) jobs.delete(job.id);
  if (expired.length > 0) trackBackgroundTask(prisma.aiBulkJob.deleteMany({ where: { id: { in: expired.map((job) => job.id) } } })
    .catch((error) => console.error('[ai] failed to prune bulk jobs:', error)));
}

export function startAIBulkJob(
  total: number,
  run: (job: AIBulkJob) => Promise<number>,
  onError?: (error: unknown) => Promise<void> | void,
  ownerId?: string,
  quotaDay?: string,
  operation?: string,
  resourceId?: string,
): AIBulkJob {
  const job: AIBulkJob = { id: randomUUID(), ...(ownerId ? { ownerId } : {}), ...(quotaDay ? { quotaDay } : {}), ...(operation ? { operation } : {}), ...(resourceId ? { resourceId } : {}), status: 'queued', total, completed: 0, createdAt: new Date().toISOString() };
  if (ownerId) activeLearnerJobs.add(ownerId);
  jobs.set(job.id, job);
  let errorHandled = false;
  const work = Promise.resolve().then(async () => {
    await prisma.aiBulkJob.create({ data: { id: job.id, ownerId: job.ownerId ?? null, quotaDay: job.quotaDay ?? null, operation: job.operation ?? null, resourceId: job.resourceId ?? null, status: job.status, total: job.total, completed: 0, createdAt: new Date(job.createdAt) } });
    job.status = 'running';
    job.startedAt = new Date().toISOString();
    await persistAIBulkJob(job);
    try { job.count = await run(job); job.status = 'completed'; }
    catch (error) {
      job.status = 'failed';
      job.error = error instanceof Error ? error.message : 'AI_ERROR';
      // The HTTP request has already returned 202 by this point. Keep error
      // reporting attached to the job itself instead of relying on a route
      // catch block that can no longer observe this failure.
      try { await onError?.(error); } catch (loggingError) {
        console.error('[ai] failed to record background job error:', loggingError);
      }
      errorHandled = true;
    }
    job.finishedAt = new Date().toISOString();
    await persistAIBulkJob(job);
    if (ownerId) activeLearnerJobs.delete(ownerId);
    trim();
  }).catch(async (error) => {
    job.status = 'failed';
    job.error = error instanceof Error ? error.message : 'AI_ERROR';
    job.finishedAt = new Date().toISOString();
    try { await prisma.aiBulkJob.upsert({ where: { id: job.id }, create: { id: job.id, ownerId: ownerId ?? null, quotaDay: quotaDay ?? null, operation: operation ?? null, resourceId: resourceId ?? null, status: job.status, total, completed: 0, error: job.error, createdAt: new Date(job.createdAt), startedAt: job.startedAt ? new Date(job.startedAt) : null, finishedAt: new Date(job.finishedAt) }, update: { status: job.status, error: job.error, startedAt: job.startedAt ? new Date(job.startedAt) : null, finishedAt: new Date(job.finishedAt) } }); }
    catch (persistError) { console.error('[ai] failed to persist bulk job error:', persistError); }
    if (!errorHandled) {
      try { await onError?.(error); } catch (loggingError) { console.error('[ai] failed to report background job error:', loggingError); }
    }
    if (ownerId) activeLearnerJobs.delete(ownerId);
  });
  trackBackgroundTask(work);
  return job;
}

export async function persistAIBulkJob(job: AIBulkJob): Promise<void> {
  await prisma.aiBulkJob.update({
    where: { id: job.id },
    data: {
      status: job.status,
      ownerId: job.ownerId ?? null,
      quotaDay: job.quotaDay ?? null,
      operation: job.operation ?? null,
      resourceId: job.resourceId ?? null,
      completed: job.completed,
      count: job.count ?? null,
      result: job.result === undefined ? null : JSON.stringify(job.result),
      startedAt: job.startedAt ? new Date(job.startedAt) : null,
      error: job.error ?? null,
      finishedAt: job.finishedAt ? new Date(job.finishedAt) : null,
    },
  });
}

export async function readAIBulkJob(id: string): Promise<AIBulkJob | null> {
  const cached = jobs.get(id);
  if (cached) return cached;
  const row = await prisma.aiBulkJob.findUnique({ where: { id } });
  if (!row) return null;
  let result: unknown;
  try { result = row.result ? JSON.parse(row.result) : undefined; } catch { result = undefined; }
  const job: AIBulkJob = {
    id: row.id,
    ...(row.ownerId ? { ownerId: row.ownerId } : {}),
    ...(row.quotaDay ? { quotaDay: row.quotaDay } : {}),
    ...(row.operation ? { operation: row.operation } : {}),
    ...(row.resourceId ? { resourceId: row.resourceId } : {}),
    status: row.status as AIBulkJobStatus,
    total: row.total,
    completed: row.completed,
    ...(row.count === null ? {} : { count: row.count }),
    ...(result === undefined ? {} : { result }),
    ...(row.error ? { error: row.error } : {}),
    createdAt: row.createdAt.toISOString(),
    ...(row.startedAt ? { startedAt: row.startedAt.toISOString() } : {}),
    ...(row.finishedAt ? { finishedAt: row.finishedAt.toISOString() } : {}),
  };
  return job;
}

export function hasActiveLearnerJob(ownerId: string): boolean { return activeLearnerJobs.has(ownerId); }

export async function readLatestLearnerJob(ownerId: string): Promise<AIBulkJob | null> {
  const recentAfter = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const row = await prisma.aiBulkJob.findFirst({ where: { ownerId, createdAt: { gte: recentAfter } }, orderBy: { createdAt: 'desc' } });
  if (!row) return null;
  const cached = jobs.get(row.id);
  if (cached) return cached;
  let result: unknown;
  try { result = row.result ? JSON.parse(row.result) : undefined; } catch { result = undefined; }
  return {
    id: row.id, ownerId, ...(row.quotaDay ? { quotaDay: row.quotaDay } : {}), ...(row.operation ? { operation: row.operation } : {}), ...(row.resourceId ? { resourceId: row.resourceId } : {}),
    status: row.status as AIBulkJobStatus, total: row.total, completed: row.completed,
    ...(row.count === null ? {} : { count: row.count }), ...(result === undefined ? {} : { result }),
    ...(row.error ? { error: row.error } : {}), createdAt: row.createdAt.toISOString(),
    ...(row.startedAt ? { startedAt: row.startedAt.toISOString() } : {}),
    ...(row.finishedAt ? { finishedAt: row.finishedAt.toISOString() } : {}),
  };
}

export async function listAIBulkJobs(limit = 100): Promise<AIBulkJob[]> {
  const rows = await prisma.aiBulkJob.findMany({
    where: { ownerId: null },
    select: {
      id: true, status: true, total: true, completed: true, count: true, error: true,
      operation: true, resourceId: true, createdAt: true, startedAt: true, finishedAt: true,
    },
    orderBy: { createdAt: 'desc' },
    take: Math.max(1, Math.min(200, limit)),
  });
  return rows.map((row) => {
    return {
      id: row.id,
      status: row.status as AIBulkJobStatus,
      total: row.total,
      completed: row.completed,
      ...(row.count === null ? {} : { count: row.count }),
      ...(row.error ? { error: row.error } : {}),
      ...(row.operation ? { operation: row.operation } : {}),
      ...(row.resourceId ? { resourceId: row.resourceId } : {}),
      createdAt: row.createdAt.toISOString(),
      ...(row.startedAt ? { startedAt: row.startedAt.toISOString() } : {}),
      ...(row.finishedAt ? { finishedAt: row.finishedAt.toISOString() } : {}),
    };
  });
}

/** Clear admin history without touching learner jobs or unfinished work. */
export async function clearFinishedAdminAIBulkJobs(): Promise<void> {
  const where = { ownerId: null, status: { in: ['completed', 'failed'] } };
  await prisma.aiBulkJob.deleteMany({ where });
  for (const [id, job] of jobs) {
    if (!job.ownerId && (job.status === 'completed' || job.status === 'failed')) jobs.delete(id);
  }
}

/** Preserve active jobs across restarts as visible interrupted records. */
export async function recoverAIBulkJobs(): Promise<void> {
  const now = new Date();
  const interrupted = await prisma.aiBulkJob.findMany({
    where: {
      OR: [
        { status: { in: ['queued', 'running'] }, createdAt: { lt: processStartedAt } },
        { status: 'failed', quotaDay: { not: null } },
      ],
    },
    select: { id: true, ownerId: true, quotaDay: true, status: true },
  });
  await prisma.$transaction(async (tx) => {
    for (const job of interrupted) {
      const interruptedOnBoot = job.status === 'queued' || job.status === 'running';
      await tx.aiBulkJob.update({ where: { id: job.id }, data: { ...(interruptedOnBoot ? { status: 'failed', error: 'AI_JOB_INTERRUPTED', finishedAt: now } : {}), quotaDay: null } });
      if (job.ownerId && job.quotaDay) {
        for (const userId of [job.ownerId, '__global__']) {
          await tx.$executeRaw`UPDATE "AiDailyUsage" SET "count" = "count" - 1 WHERE "userId" = ${userId} AND "day" = ${job.quotaDay} AND "count" > 0`;
          await tx.$executeRaw`DELETE FROM "AiDailyUsage" WHERE "userId" = ${userId} AND "day" = ${job.quotaDay} AND "count" <= 0`;
        }
      }
    }
  });
  const oldJobs = await prisma.aiBulkJob.findMany({ orderBy: { createdAt: 'desc' }, skip: MAX_JOBS, select: { id: true } });
  if (oldJobs.length > 0) await prisma.aiBulkJob.deleteMany({ where: { id: { in: oldJobs.map((job) => job.id) } } });
}
