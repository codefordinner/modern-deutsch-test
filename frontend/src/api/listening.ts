import { request } from './request';

export interface ListeningQuestion {
  id?: string;
  prompt: string;
  options: string[];
  answer?: number;
}
export interface ListeningPassage {
  id: string;
  title: string;
  level: string;
  isActive: boolean;
  updatedAt: string;
  questionCount: number;
  text?: string;
  segments?: string[];
  questions?: ListeningQuestion[];
}
export interface ListeningDraft {
  title: string;
  text: string;
  level: string;
  isActive: boolean;
  questions: ListeningQuestion[];
}
export const getListeningPassages = () => request<ListeningPassage[]>('/listening', { auth: true });
export const getListeningPassage = (id: string) => request<ListeningPassage>(`/listening/${encodeURIComponent(id)}`, { auth: true });
export const getListeningAudio = (id: string, index: number) =>
  request<Blob>(`/listening/${encodeURIComponent(id)}/audio/${index}`, { auth: true, responseType: 'blob' });
export const checkListeningAnswers = (id: string, answers: Array<{ id: string; answer: number }>) =>
  request<{ results: Array<{ id: string; correct: boolean; answer: number }> }>(
    `/listening/${encodeURIComponent(id)}/check`, { auth: true, method: 'POST', body: { answers } });
export const getAdminListeningPassages = () => request<ListeningPassage[]>('/listening/admin', { auth: true });
export const createListeningPassage = (draft: ListeningDraft) =>
  request<ListeningPassage>('/listening', { method: 'POST', body: draft, auth: true });
export const updateListeningPassage = (id: string, draft: ListeningDraft) =>
  request<ListeningPassage>(`/listening/${encodeURIComponent(id)}`, { method: 'PUT', body: draft, auth: true });
export const deleteListeningPassage = (id: string) =>
  request<{ ok: boolean }>(`/listening/${encodeURIComponent(id)}`, { method: 'DELETE', auth: true });
export const generateListeningText = (topic: string, level: string) =>
  request<{ jobId: string }>('/listening/admin/ai/text', { method: 'POST', body: { topic, level }, auth: true });
export const generateListeningQuestions = (text: string, count: number) =>
  request<{ jobId: string }>('/listening/admin/ai/questions', { method: 'POST', body: { text, count }, auth: true });
export const getListeningAIJob = (id: string) => request<{
  status: 'queued' | 'running' | 'completed' | 'failed';
  result?: unknown; error?: string;
}>(`/listening/admin/ai-jobs/${encodeURIComponent(id)}`, { auth: true });
