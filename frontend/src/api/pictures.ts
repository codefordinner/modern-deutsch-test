import { request } from './request';

export interface Picture {
  id: string;
  title?: string | null;
  description?: string | null;
  imageUrl: string;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export const getPictures = () => request<Picture[]>('/pictures', { auth: true });
export const getAdminPictures = () => request<Picture[]>('/pictures/admin', { auth: true });
export const createPicture = (data: { title?: string; description?: string; dataUrl: string; isActive: boolean }) => request<Picture>('/pictures', { method: 'POST', body: data, auth: true });
export const updatePicture = (id: string, data: Partial<Pick<Picture, 'title' | 'description' | 'isActive'>> & { dataUrl?: string }) => request<Picture>(`/pictures/${id}`, { method: 'PUT', body: data, auth: true });
export const deletePicture = (id: string) => request<{ success: boolean }>(`/pictures/${id}`, { method: 'DELETE', auth: true });
export const generatePictureDescription = (id: string) => request<Picture>(`/pictures/${id}/ai-description`, { method: 'POST', auth: true });
export interface PictureCheckResult { segments: Array<{ text: string; severity: 'neutral' | 'good' | 'style' | 'error' | 'lie'; note?: string; correction?: string }>; report: string; score: number; maxScore: number; categories: { content: number; grammar: number; vocabulary: number; fluency: number }; correctedText: string; level: string; usefulExpressions: string[] }
export interface PictureAIJob { id: string; status: 'queued' | 'running' | 'completed' | 'failed'; operation?: string; resourceId?: string; error?: string; result?: { type: 'check'; value: PictureCheckResult; answer: string; pictureId: string } | { type: 'format'; answer: string; pictureId: string } }
export const checkPictureAnswer = (id: string, answer: string, severity?: number) => request<{ jobId: string }>(`/pictures/${id}/check-answer`, { method: 'POST', body: { answer, ...(severity === undefined ? {} : { severity }) }, auth: true });
export const formatPictureAnswer = (id: string, answer: string) => request<{ jobId: string }>(`/pictures/${id}/format-answer`, { method: 'POST', body: { answer }, auth: true });
export const getPictureAIJob = (id: string) => request<PictureAIJob>(`/pictures/ai-jobs/${encodeURIComponent(id)}`, { auth: true });
export const getLatestPictureAIJob = () => request<PictureAIJob | null>('/pictures/ai-jobs/latest', { auth: true, allowNull: true });
export async function waitForPictureAIJob(id: string): Promise<PictureAIJob> {
  const deadline = Date.now() + 8 * 60_000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => window.setTimeout(resolve, 1_500));
    const job = await getPictureAIJob(id);
    if (job.status === 'completed' || job.status === 'failed') return job;
  }
  throw new Error('Время ожидания проверки истекло. Результат можно будет восстановить при следующем открытии тренажёра.');
}
export const testPicturePrompt = (pictureId: string, answer: string, severity = 3) => request<PictureCheckResult>('/pictures/prompt-test', { method: 'POST', body: { pictureId, answer, severity }, auth: true });
