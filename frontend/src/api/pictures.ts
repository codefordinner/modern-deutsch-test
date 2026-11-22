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
export const checkPictureAnswer = (id: string, answer: string, severity?: number) => request<PictureCheckResult>(`/pictures/${id}/check-answer`, { method: 'POST', body: { answer, ...(severity === undefined ? {} : { severity }) }, auth: true });
export const formatPictureAnswer = (id: string, answer: string) => request<{ answer: string }>(`/pictures/${id}/format-answer`, { method: 'POST', body: { answer }, auth: true });
export const testPicturePrompt = (pictureId: string, answer: string, severity = 3) => request<PictureCheckResult>('/pictures/prompt-test', { method: 'POST', body: { pictureId, answer, severity }, auth: true });
