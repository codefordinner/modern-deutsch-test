import { once } from 'node:events';
import { createServer } from 'node:http';
import { createApp } from './app';
import { serverOptions } from './config';
import { prisma, tuneSqlite } from './db';
import { recoverAIBulkJobs } from './services/aiBulkJobs';
import { readStored as readAIStoredSettings } from './services/aiSettings';
import { resumeAudioRegeneration } from './services/audio';
import { backfillNormalizedKeys } from './services/backfillNormalizedKeys';
import { backfillPartOfSpeech } from './services/backfillPartOfSpeech';
import { backfillProgressCounters } from './services/learnerProgress';
import { resumeListeningGenerations } from './services/listeningGeneration';
import { startMaintenance } from './services/maintenance';
import { drainBackgroundTasks, requestShutdown, shutdownSignal } from './services/shutdown';

type CloseFrontend = () => Promise<void>;
type ConfigureApp = (app: ReturnType<typeof createApp>) => Promise<void | CloseFrontend>;
const SHUTDOWN_TIMEOUT_MS = 30_000;

async function initialize(): Promise<void> {
  await tuneSqlite();
  await backfillPartOfSpeech();
  await backfillNormalizedKeys();
  await backfillProgressCounters();
  await recoverAIBulkJobs();
  // AI is optional. A missing encryption key must not disable the other trainers.
  await readAIStoredSettings().catch(() => console.warn('[ai] settings unavailable'));
  if (shutdownSignal.aborted) return;
  await resumeAudioRegeneration();
  await resumeListeningGenerations();
  startMaintenance();
}

export async function runServer(mode: 'backend' | 'combined', configure?: ConfigureApp): Promise<void> {
  const { port, host, trustProxy } = serverOptions(mode);
  let ready = false;
  const app = createApp(trustProxy, () => ready && !shutdownSignal.aborted);
  const server = createServer(app);
  let closeFrontend: void | CloseFrontend = undefined;
  let deadline: NodeJS.Timeout | undefined;
  const stop = () => {
    if (deadline) return;
    deadline = setTimeout(() => {
      console.error('[server] shutdown timed out');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    requestShutdown();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    closeFrontend = await configure?.(app);
    if (shutdownSignal.aborted) return;
    server.listen({ port, host });
    await once(server, 'listening');
    await initialize();
    if (shutdownSignal.aborted) return;
    ready = true;
    console.log(`Server running on port ${port}`);
    await once(shutdownSignal, 'abort');
  } catch (error) {
    console.error('[server] startup failed:', error);
    process.exitCode = 1;
  } finally {
    stop();
    try {
      const closed = await Promise.allSettled([server[Symbol.asyncDispose](), closeFrontend?.()]);
      if (closed.some((result) => result.status === 'rejected')) {
        console.error('[server] HTTP or frontend shutdown failed');
        process.exitCode = 1;
      }
      await drainBackgroundTasks();
      await prisma.$disconnect();
    } finally {
      clearTimeout(deadline);
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    }
  }
}
