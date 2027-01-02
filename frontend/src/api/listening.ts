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
  questionIds?: string[];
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
export interface ListeningGeneration {
  id: string;
  topic: string;
  level: string;
  count: number;
  status: 'queued' | 'text_generating' | 'text_ready' | 'questions_generating' | 'questions_ready' | 'saving' | 'completed' | 'failed';
  passageId: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}
export const getListeningPassages = (signal?: AbortSignal) =>
  request<ListeningPassage[]>('/listening', { auth: true, signal });
export const getListeningPassage = (id: string, signal?: AbortSignal) =>
  request<ListeningPassage>(`/listening/${encodeURIComponent(id)}`, { auth: true, signal });
export const getListeningAudio = (id: string, index: number, signal: AbortSignal) =>
  request<Blob>(`/listening/${encodeURIComponent(id)}/audio/${index}`, { auth: true, responseType: 'blob', signal });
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
export const getListeningGenerations = () =>
  request<ListeningGeneration[]>('/listening/admin/generations', { auth: true });
export const startListeningGeneration = (topic: string, level: string, count: number) =>
  request<{ jobId: string }>('/listening/admin/generations', {
    method: 'POST', body: { topic, level, count }, auth: true,
  });
export const retryListeningGeneration = (id: string) =>
  request<{ jobId: string }>(`/listening/admin/generations/${encodeURIComponent(id)}/retry`, {
    method: 'POST', auth: true,
  });
