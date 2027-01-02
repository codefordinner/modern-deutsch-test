import { ApiError, request, UserFacingError } from './request';

export interface Picture {
  id: string;
  title?: string | null;
  description?: string | null;
  imageUrl: string;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export const getPictures = (signal?: AbortSignal) => request<Picture[]>('/pictures', { auth: true, signal });
export const getAdminPictures = () => request<Picture[]>('/pictures/admin', { auth: true });
export const createPicture = (data: { title?: string; description?: string; dataUrl: string; isActive: boolean }) => request<Picture>('/pictures', { method: 'POST', body: data, auth: true });
export const updatePicture = (id: string, data: Partial<Pick<Picture, 'title' | 'description' | 'isActive'>> & { dataUrl?: string }) => request<Picture>(`/pictures/${id}`, { method: 'PUT', body: data, auth: true });
export const deletePicture = (id: string) => request<{ success: boolean }>(`/pictures/${id}`, { method: 'DELETE', auth: true });
export interface PictureDescriptionJob {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  operation?: string;
  result?: Picture;
  error?: string;
}

const pictureDescriptionErrors: Record<string, string> = {
  MISSING_API_KEY: 'Сначала настройте API-ключ Gemini',
  MISSING_MODEL: 'Для заполнения не выбрана модель Gemini',
  INVALID_API_KEY: 'Ключ Gemini недействителен',
  GEMINI_UNAVAILABLE: 'Gemini не смог обработать изображение',
  AI_RATE_LIMITED: 'Gemini временно ограничил запросы. Попробуйте позже.',
  GEMINI_REQUEST_FAILED: 'Gemini отклонил запрос. Проверьте настройки ИИ.',
  AI_TIMEOUT: 'ИИ не ответил вовремя. Попробуйте ещё раз.',
  AI_QUEUE_TIMEOUT: 'Очередь ИИ перегружена. Попробуйте позже.',
  INVALID_AI_RESPONSE: 'Gemini вернул некорректный ответ',
};

export const generatePictureDescription = (id: string) =>
  request<{ jobId: string }>(`/pictures/${id}/ai-description`, {
    method: 'POST',
    auth: true,
  });

export const getPictureDescriptionJob = (jobId: string) =>
  request<PictureDescriptionJob>(`/pictures/admin/ai-jobs/${encodeURIComponent(jobId)}`, {
    auth: true,
  });

export async function waitForPictureDescription(jobId: string): Promise<Picture> {
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => globalThis.setTimeout(resolve, 1_500));
    const job = await getPictureDescriptionJob(jobId);
    if (job.status === 'completed' && job.result) return job.result;
    if (job.status === 'failed') {
      throw new ApiError(
        pictureDescriptionErrors[job.error ?? ''] ?? 'Не удалось заполнить описание через ИИ',
        502,
      );
    }
  }
  throw new ApiError('ИИ всё ещё обрабатывает картинку. Проверьте результат позже.', 408);
}
export interface PictureCheckResult { segments: Array<{ text: string; severity: 'neutral' | 'good' | 'style' | 'error' | 'lie'; note?: string; correction?: string }>; report: string; score: number; maxScore: number; categories: { content: number; grammar: number; vocabulary: number; fluency: number }; correctedText: string; level: string; usefulExpressions: string[] }
export interface PictureAIJob { id: string; status: 'queued' | 'running' | 'completed' | 'failed'; operation?: string; resourceId?: string; error?: string; result?: { type: 'check'; value: PictureCheckResult; answer: string; pictureId: string; historyId?: string } | { type: 'format'; answer: string; pictureId: string } }
export const checkPictureAnswer = (id: string, answer: string, severity?: number) => request<{ jobId: string }>(`/pictures/${id}/check-answer`, { method: 'POST', body: { answer, ...(severity === undefined ? {} : { severity }) }, auth: true });
export const formatPictureAnswer = (id: string, answer: string) => request<{ jobId: string }>(`/pictures/${id}/format-answer`, { method: 'POST', body: { answer }, auth: true });
export const getPictureAIJob = (id: string) => request<PictureAIJob>(`/pictures/ai-jobs/${encodeURIComponent(id)}`, { auth: true });
export const getLatestPictureAIJob = () => request<PictureAIJob | null>('/pictures/ai-jobs/latest', { auth: true, allowNull: true });
export async function waitForPictureAIJob(
  id: string,
  options: { signal?: AbortSignal; onStatus?: (status: PictureAIJob['status']) => void } = {},
): Promise<PictureAIJob> {
  const deadline = Date.now() + 35 * 60_000;
  const delays = [1_500, 3_000, 5_000, 10_000];
  let attempt = 0;
  while (Date.now() < deadline) {
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    await new Promise<void>((resolve, reject) => {
      const timer = globalThis.setTimeout(() => { options.signal?.removeEventListener('abort', abort); resolve(); }, delays[Math.min(attempt++, delays.length - 1)]);
      const abort = () => { globalThis.clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
      options.signal?.addEventListener('abort', abort, { once: true });
    });
    const job = await getPictureAIJob(id);
    options.onStatus?.(job.status);
    if (job.status === 'completed' || job.status === 'failed') return job;
  }
  throw new UserFacingError('Проверка всё ещё выполняется на сервере. Можно уйти — результат появится в истории проверок.');
}

export interface PictureHistoryItem {
  id: string; pictureTitle: string; answer: string; score: number; createdAt: string; viewedAt: string | null;
}
export interface PictureHistoryDetail extends PictureHistoryItem {
  pictureUpdatedAt: string | null; imageUrl: string | null; result: PictureCheckResult;
}
export interface PictureHistoryPage { items: PictureHistoryItem[]; unreadCount: number; nextCursor: string | null }
export const getPictureHistory = (cursor?: string | null, unread = false) => request<PictureHistoryPage>(
  `/pictures/history?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}${unread ? '&unread=true' : ''}`,
  { auth: true },
);
export const getCompletedPictureIds = (signal?: AbortSignal) => request<string[]>('/pictures/history/completed-ids', { auth: true, signal });
export const getPictureHistoryDetail = (id: string) => request<PictureHistoryDetail>(`/pictures/history/${encodeURIComponent(id)}`, { auth: true });
export const markPictureHistoryViewed = (id: string) => request<{ success: boolean; unreadCount: number }>(
  `/pictures/history/${encodeURIComponent(id)}/viewed`, { method: 'POST', auth: true },
);

interface PicturePromptTestJob {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  error?: string;
  result?: { type: 'prompt-test'; value: PictureCheckResult };
}

const promptTestErrors: Record<string, string> = {
  MISSING_API_KEY: 'Сначала настройте API-ключ Gemini.',
  MISSING_MODEL: 'Для проверки промпта не выбрана модель Gemini.',
  AI_TIMEOUT: 'ИИ не ответил вовремя. Проверьте логи ИИ.',
  AI_QUEUE_TIMEOUT: 'Очередь ИИ перегружена. Попробуйте позже.',
  AI_RATE_LIMITED: 'Gemini временно ограничил запросы. Попробуйте позже.',
  INVALID_API_KEY: 'Ключ Gemini недействителен.',
};

export async function testPicturePrompt(pictureId: string, answer: string, severity = 3): Promise<PictureCheckResult> {
  const { jobId } = await request<{ jobId: string }>('/pictures/prompt-test', {
    method: 'POST',
    body: { pictureId, answer, severity },
    auth: true,
  });
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => globalThis.setTimeout(resolve, 1_500));
    const job = await request<PicturePromptTestJob>(`/pictures/admin/ai-jobs/${encodeURIComponent(jobId)}`, {
      auth: true,
    });
    if (job.status === 'completed' && job.result?.type === 'prompt-test') return job.result.value;
    if (job.status === 'failed') {
      throw new ApiError(promptTestErrors[job.error ?? ''] ?? 'Не удалось проверить промпт. Проверьте логи ИИ.', 502);
    }
  }
  throw new ApiError('Проверка промпта ещё выполняется. Её состояние доступно в логах ИИ.', 408);
}
