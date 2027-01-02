import { prisma } from '../db';
import { generateListeningQuestions, generateListeningText } from './ai/listening';
import { passageSchema } from './listening';
import { shutdownSignal, trackBackgroundTask } from './shutdown';

const pendingStatuses = [
  'queued', 'text_generating', 'text_ready', 'questions_generating', 'questions_ready', 'saving',
];
const MAX_FINISHED_JOBS = 100;
let activeWorker: Promise<void> | null = null;
let wakeup = false;

export async function createListeningGeneration(topic: string, level: string, count: number) {
  const job = await prisma.listeningGenerationJob.create({
    data: { topic, level, count },
  });
  launchListeningGeneration();
  return job;
}

export function listListeningGenerations() {
  return prisma.listeningGenerationJob.findMany({
    select: {
      id: true, topic: true, level: true, count: true, status: true,
      passageId: true, error: true, createdAt: true, updatedAt: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}

/** Checkpoint each expensive AI response; the final passage and completion are atomic. */
export async function runListeningGeneration(
  id: string,
  generateText = generateListeningText,
  generateQuestions = generateListeningQuestions,
): Promise<void> {
  try {
    let job = await prisma.listeningGenerationJob.findUniqueOrThrow({ where: { id } });
    if (job.status === 'queued' || job.status === 'text_generating') {
      job = await prisma.listeningGenerationJob.update({
        where: { id }, data: { status: 'text_generating' },
      });
      const { title, text } = await generateText(job.topic, job.level);
      job = await prisma.listeningGenerationJob.update({
        where: { id }, data: { title, text, status: 'text_ready' },
      });
    }
    if (shutdownSignal.aborted) return;
    if (job.status === 'text_ready' || job.status === 'questions_generating') {
      if (!job.text) throw new Error('INVALID_AI_RESPONSE');
      const text = job.text;
      job = await prisma.listeningGenerationJob.update({
        where: { id }, data: { status: 'questions_generating' },
      });
      const questions = await generateQuestions(text, job.count);
      job = await prisma.listeningGenerationJob.update({
        where: { id }, data: { questions: JSON.stringify(questions), status: 'questions_ready' },
      });
    }
    if (job.status !== 'questions_ready' && job.status !== 'saving') return;
    job = await prisma.listeningGenerationJob.update({
      where: { id }, data: { status: 'saving' },
    });
    let questions: unknown;
    try { questions = JSON.parse(job.questions ?? ''); }
    catch { throw new Error('INVALID_AI_RESPONSE'); }
    const parsed = passageSchema.safeParse({
      title: job.title, text: job.text, level: job.level, isActive: false, questions,
    });
    if (!parsed.success || parsed.data.questions.length !== job.count)
      throw new Error('INVALID_AI_RESPONSE');
    await prisma.$transaction(async (tx) => {
      const { questions: items, ...data } = parsed.data;
      const passage = await tx.listeningPassage.create({
        data: { ...data, questions: { create: items.map((question, position) => ({
          prompt: question.prompt, options: JSON.stringify(question.options), answer: question.answer, position,
        })) } },
      });
      await tx.listeningGenerationJob.update({
        where: { id }, data: {
          passageId: passage.id, status: 'completed', error: null, questions: null,
        },
      });
    });
  } catch (error) {
    if (shutdownSignal.aborted) return;
    const code = error instanceof Error ? error.message : '';
    const safeCode = /^[A-Z][A-Z_0-9]{2,60}$/u.test(code) ? code : 'AI_ERROR';
    await prisma.listeningGenerationJob.update({
      where: { id }, data: { status: 'failed', error: safeCode },
    });
  }
}

export async function retryListeningGeneration(id: string) {
  const job = await prisma.listeningGenerationJob.findUnique({ where: { id } });
  if (!job || job.status !== 'failed') return null;
  const status = job.questions ? 'questions_ready' : job.text && job.title ? 'text_ready' : 'queued';
  const updated = await prisma.listeningGenerationJob.update({
    where: { id }, data: { status, error: null },
  });
  launchListeningGeneration();
  return updated;
}

async function pruneFinishedGenerations(): Promise<void> {
  const old = await prisma.listeningGenerationJob.findMany({
    where: { status: { in: ['completed', 'failed'] } },
    orderBy: { createdAt: 'desc' },
    skip: MAX_FINISHED_JOBS,
    select: { id: true },
  });
  if (old.length) await prisma.listeningGenerationJob.deleteMany({
    where: { id: { in: old.map((job) => job.id) } },
  });
}

function nextPendingJob() {
  return prisma.listeningGenerationJob.findFirst({
    where: { status: { in: pendingStatuses } }, orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
}

export function launchListeningGeneration(firstJob?: { id: string } | null): void {
  if (shutdownSignal.aborted) return;
  if (activeWorker) { wakeup = true; return; }
  activeWorker = (async () => {
    let job = firstJob === undefined ? await nextPendingJob() : firstJob;
    while (job && !shutdownSignal.aborted) {
      await runListeningGeneration(job.id);
      job = await nextPendingJob();
    }
    if (!shutdownSignal.aborted) await pruneFinishedGenerations();
  })().catch((error) => {
    console.error('[listening] generation worker failed:', error);
  }).finally(() => {
    activeWorker = null;
    if (wakeup) { wakeup = false; launchListeningGeneration(); }
  });
  trackBackgroundTask(activeWorker);
}

/** Jobs with saved inputs and checkpoints are safe to resume on startup. */
export async function resumeListeningGenerations(): Promise<void> {
  launchListeningGeneration(await nextPendingJob());
}
