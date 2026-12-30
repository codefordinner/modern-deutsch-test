import crypto from 'crypto';
import { prisma } from '../db';
import { readAudioSettings, type AudioSettings } from './audioSettings';
import { splitListeningText } from './listening';

export const MAX_AUDIO_TEXT_LENGTH = 10_000;
const DEFAULT_PIPER_URL = 'http://piper-tts:5000';
const inFlight = new Map<string, Promise<Buffer>>();
const AUDIO_DB_RETRIES = 6;
const AUDIO_DB_RETRY_DELAY_MS = 250;
const WORD_ATTEMPTS = 2;
const PIPER_CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.PIPER_CONCURRENCY) || 2));
/** Сколько слов Piper синтезирует одновременно при массовой генерации (CPU-bound, 2 обычно достаточно). */
const REGEN_CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.AUDIO_REGEN_CONCURRENCY) || 2));

// SQLite allows only one writer at a time. Piper generation can stay parallel,
// but writing several (potentially large) WAV blobs and job updates in parallel
// makes the Prisma SQLite connector wait for its busy timeout.
let audioDbWriteQueue: Promise<void> = Promise.resolve();
let piperSlots = PIPER_CONCURRENCY;
const piperWaiters: Array<() => void> = [];

async function withPiperSlot<T>(operation: () => Promise<T>): Promise<T> {
  while (piperSlots === 0) await new Promise<void>((resolve) => piperWaiters.push(resolve));
  piperSlots -= 1;
  try { return await operation(); }
  finally {
    piperSlots += 1;
    piperWaiters.shift()?.();
  }
}

async function withAudioDbWriteLock<T>(operation: () => Promise<T>): Promise<T> {
  const previous = audioDbWriteQueue;
  let release!: () => void;
  audioDbWriteQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        return await operation();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const retryable = /timed out|database is locked|SQLITE_BUSY|transaction.?timeout/i.test(message);
        if (!retryable || attempt >= AUDIO_DB_RETRIES) throw error;
        await new Promise((resolve) => setTimeout(resolve, AUDIO_DB_RETRY_DELAY_MS * (attempt + 1)));
      }
    }
  } finally {
    release();
  }
}

export type AudioKind = 'word' | 'sentence' | 'passage';

export const normalizeAudioText = (text: string): string => text.replace(/[()\[\]\/]/g, ' ').normalize('NFC').trim();

export function audioCacheKey(text: string, kind: AudioKind, settings: AudioSettings): string {
  return crypto.createHash('sha256').update(`${kind}\0${JSON.stringify(settings)}\0${normalizeAudioText(text)}`).digest('hex');
}

export async function resolveAudioCacheKey(text: string, kind: AudioKind): Promise<string> {
  const { settings } = await readAudioSettings();
  return audioCacheKey(normalizeAudioText(text), kind, settings);
}

export async function generateAudioPreview(text: string, settings: AudioSettings): Promise<Buffer> {
  return withPiperSlot(() => generateAudioPreviewUnbounded(text, settings));
}

async function generateAudioPreviewUnbounded(text: string, settings: AudioSettings): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(process.env.PIPER_TIMEOUT_MS || 30_000));
  try {
    const response = await fetch(`${(process.env.PIPER_URL || DEFAULT_PIPER_URL).replace(/\/$/, '')}/synthesize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        voice: settings.voice,
        length_scale: settings.lengthScale,
        noise_scale: settings.noiseScale,
        noise_w_scale: settings.noiseWScale,
        sentence_silence: settings.sentenceSilence,
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Piper returned HTTP ${response.status}`);
    const audio = Buffer.from(await response.arrayBuffer());
    if (audio.length < 12 || audio.subarray(0, 4).toString() !== 'RIFF') throw new Error('Piper returned invalid WAV');
    return audio;
  } finally {
    clearTimeout(timer);
  }
}

/** Cheap existence check: does not load the WAV blob. */
async function audioExists(cacheKey: string): Promise<boolean> {
  return (await prisma.audioCache.findUnique({ where: { cacheKey }, select: { id: true } })) !== null;
}

export async function getOrCreateAudio(text: string, kind: AudioKind = 'word'): Promise<Buffer> {
  return (await getOrCreateAudioWithKey(text, kind)).audio;
}

export async function getOrCreateAudioWithKey(text: string, kind: AudioKind = 'word'): Promise<{ audio: Buffer; cacheKey: string }> {
  const normalized = normalizeAudioText(text);
  if (!normalized || normalized.length > MAX_AUDIO_TEXT_LENGTH) throw new Error('Invalid audio text');
  const { settings } = await readAudioSettings();
  const cacheKey = audioCacheKey(normalized, kind, settings);
  const cached = await prisma.audioCache.findUnique({ where: { cacheKey } });
  if (cached) return { audio: Buffer.from(cached.audio), cacheKey };

  const existing = inFlight.get(cacheKey);
  if (existing) return { audio: await existing, cacheKey };
  const pending = generateAudioPreview(normalized, settings).then(async (audio) => {
    await withAudioDbWriteLock(() => prisma.audioCache.upsert({
        where: { cacheKey },
        create: { cacheKey, kind, text: normalized, audio, mimeType: 'audio/wav' },
        update: { audio, text: normalized, kind, mimeType: 'audio/wav' },
      }));
    return audio;
  }).finally(() => inFlight.delete(cacheKey));
  inFlight.set(cacheKey, pending);
  return { audio: await pending, cacheKey };
}

let activeRegeneration: Promise<void> | null = null;

/**
 * Clears the whole audio cache and the finished regeneration jobs, so the admin panel
 * doesn't keep showing an old "failed" status. A job that is really running in this
 * process is left alone.
 */
export async function clearAudioCache(): Promise<number> {
  const result = await withAudioDbWriteLock(() => prisma.audioCache.deleteMany());
  await withAudioDbWriteLock(() =>
    prisma.audioRegenerationJob.deleteMany({ where: activeRegeneration ? { status: { not: 'running' } } : {} })
  );
  return result.count;
}

export type AudioRegenerationStatus = 'running' | 'completed' | 'failed';
export interface AudioRegenerationJob {
  id: string;
  status: AudioRegenerationStatus;
  total: number;
  generated: number;
  durationMs: number;
  averageMs: number | null;
  remaining: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

const serializeRegenerationJob = (job: {
  id: string; status: string; total: number; generated: number; durationMs: number; error: string | null; createdAt: Date; updatedAt: Date;
}): AudioRegenerationJob => ({
  id: job.id,
  status: job.status as AudioRegenerationStatus,
  total: job.total,
  generated: job.generated,
  durationMs: job.durationMs,
  averageMs: job.generated > 0 ? Math.round(job.durationMs / job.generated) : null,
  remaining: Math.max(0, job.total - job.generated),
  error: job.error,
  createdAt: job.createdAt.toISOString(),
  updatedAt: job.updatedAt.toISOString(),
});

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 300);

async function generateAudioWithRetry(text: string, kind: AudioKind): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= WORD_ATTEMPTS; attempt++) {
    try {
      await getOrCreateAudio(text, kind);
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/**
 * `fresh` = a new job: old dictionary-word and example audio is dropped first. A resumed
 * job (after a restart) keeps what is already generated and only fills in missing audio.
 * A single audio item that fails does NOT abort the job: it is counted and reported at the end.
 */
async function runRegeneration(jobId: string, fresh: boolean): Promise<void> {
  const [words, passages] = await Promise.all([
    prisma.word.findMany({ select: { de: true, exampleDe: true } }),
    prisma.listeningPassage.findMany({ where: { isActive: true }, select: { text: true } }),
  ]);
  const entries = new Map<string, { text: string; kind: AudioKind }>();
  for (const word of words) {
    const text = normalizeAudioText(word.de);
    if (text) entries.set(`word\0${text}`, { text, kind: 'word' });
    const example = normalizeAudioText(word.exampleDe ?? '');
    if (example) entries.set(`sentence\0${example}`, { text: example, kind: 'sentence' });
  }
  for (const passage of passages) {
    for (const segment of splitListeningText(passage.text)) {
      const text = normalizeAudioText(segment);
      if (text) entries.set(`passage\0${text}`, { text, kind: 'passage' });
    }
  }
  const items = [...entries.values()];
  const { settings } = await readAudioSettings();

  if (fresh) {
    const exampleTexts = items.filter((item) => item.kind === 'sentence').map((item) => item.text);
    await withAudioDbWriteLock(() => prisma.audioCache.deleteMany({
      where: { OR: [{ kind: 'word' }, { kind: 'passage' }, ...(exampleTexts.length ? [{ kind: 'sentence', text: { in: exampleTexts } }] : [])] },
    }));
  }
  const startedAt = Date.now();
  await withAudioDbWriteLock(() => prisma.audioRegenerationJob.update({ where: { id: jobId }, data: { total: items.length, generated: 0, durationMs: 0, status: 'running', error: null } }));

  let next = 0;
  let generated = 0;
  let failed = 0;
  let firstError = '';
  let lastPersisted = 0;
  // Progress is best effort: a failed progress write must never abort the job.
  const persistProgress = async (force = false) => {
    if (!force && generated === lastPersisted) return;
    lastPersisted = generated;
    try {
      await withAudioDbWriteLock(() => prisma.audioRegenerationJob.update({
        where: { id: jobId },
        data: { generated, durationMs: Math.max(0, Date.now() - startedAt) },
      }));
    } catch (error) {
      console.warn('[audio] progress update failed:', errorText(error));
    }
  };
  const worker = async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      const { text, kind } = items[index];
      try {
        if (!(await audioExists(audioCacheKey(text, kind, settings)))) await generateAudioWithRetry(text, kind);
      } catch (error) {
        failed++;
        if (!firstError) firstError = `«${text}»: ${errorText(error)}`;
        console.error(`[audio] ${kind} failed:`, text, errorText(error));
      }
      generated++;
      await persistProgress();
    }
  };
  await Promise.all(Array.from({ length: Math.min(REGEN_CONCURRENCY, items.length || 1) }, worker));

  await withAudioDbWriteLock(() => prisma.audioRegenerationJob.update({
    where: { id: jobId },
    data: {
      status: 'completed',
      total: items.length,
      generated,
      durationMs: Math.max(0, Date.now() - startedAt),
      error: failed > 0 ? `Не удалось озвучить записей: ${failed}. Первая ошибка: ${firstError}` : null,
    },
  }));
}

export async function getAudioRegenerationJob(): Promise<AudioRegenerationJob | null> {
  const job = await prisma.audioRegenerationJob.findFirst({ orderBy: { createdAt: 'desc' } });
  return job ? serializeRegenerationJob(job) : null;
}

function launch(jobId: string, fresh: boolean): void {
  activeRegeneration = runRegeneration(jobId, fresh).catch(async (error) => {
    console.error('[audio] regeneration failed:', error);
    await withAudioDbWriteLock(() =>
      prisma.audioRegenerationJob.update({ where: { id: jobId }, data: { status: 'failed', error: errorText(error) || 'Неизвестная ошибка генерации' } })
    ).catch(() => {});
  }).finally(() => { activeRegeneration = null; });
}

async function startAudioJob(fresh: boolean): Promise<AudioRegenerationJob> {
  return withRegenerationLock(async () => {
    const existing = await prisma.audioRegenerationJob.findFirst({ where: { status: 'running' }, orderBy: { createdAt: 'desc' } });
    if (existing) {
      if (!activeRegeneration) launch(existing.id, false);
      return serializeRegenerationJob(existing);
    }

    const job = await prisma.audioRegenerationJob.create({ data: { status: 'running' } });
    launch(job.id, fresh);
    return serializeRegenerationJob(job);
  });
}

/** Drop existing dictionary and listening audio and regenerate from scratch. */
export function startAudioRegeneration(): Promise<AudioRegenerationJob> {
  return startAudioJob(true);
}

/** Preserve existing audio and generate only missing current dictionary entries. */
export function fillMissingAudioCache(): Promise<AudioRegenerationJob> {
  return startAudioJob(false);
}

// A double-click on "regenerate" must not create two jobs / two run loops. The
// findFirst→create sequence above is not atomic, so serialise it per process.
let regenerationLock: Promise<void> = Promise.resolve();
function withRegenerationLock<T>(operation: () => Promise<T>): Promise<T> {
  const previous = regenerationLock;
  let release!: () => void;
  regenerationLock = new Promise<void>((resolve) => { release = resolve; });
  return previous.then(operation).finally(release);
}

/** Resume a job after a backend restart; already generated words are kept. */
export async function resumeAudioRegeneration(): Promise<void> {
  const running = await prisma.audioRegenerationJob.findFirst({ where: { status: 'running' }, orderBy: { createdAt: 'desc' } });
  if (running) await startAudioRegeneration();
}

export async function audioCacheStats() {
  const [total, words, sentences, passages] = await Promise.all([
    prisma.audioCache.count(),
    prisma.audioCache.count({ where: { kind: 'word' } }),
    prisma.audioCache.count({ where: { kind: 'sentence' } }),
    prisma.audioCache.count({ where: { kind: 'passage' } }),
  ]);
  return { total, words, sentences, passages };
}
