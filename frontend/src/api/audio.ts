import { request } from './request';
import type { AudioKind } from './settings';

export async function getSpeechAudio(text: string, kind: 'word' | 'sentence' = 'word'): Promise<Blob> {
  const params = new URLSearchParams({ text, kind });
  return request<Blob>(`/audio?${params.toString()}`, { responseType: 'blob', auth: true });
}

export interface AudioCacheStats { total: number; words: number; sentences: number; passages: number }
export const getAudioCacheStats = () => request<AudioCacheStats>('/audio/admin/stats', { auth: true });
export const clearAudioCache = (kind: AudioKind) => request<{ count: number }>(`/audio/admin/cache?kind=${kind}`, { method: 'DELETE', auth: true });
export interface AudioRegenerationJob { id: string; kind: AudioKind | null; status: 'running' | 'completed' | 'failed'; total: number; generated: number; remaining: number; durationMs: number; averageMs: number | null; error: string | null; createdAt: string; updatedAt: string }
export const getAudioRegenerationJob = async (kind: AudioKind) => (await request<{ job: AudioRegenerationJob | null }>(`/audio/admin/regenerate-words?kind=${kind}`, { auth: true })).job;
export const regenerateWordAudio = (kind: AudioKind) => request<AudioRegenerationJob>('/audio/admin/regenerate-words', { method: 'POST', body: { kind }, auth: true });
export const fillMissingAudioCache = (kind: AudioKind) => request<AudioRegenerationJob>('/audio/admin/fill-missing', { method: 'POST', body: { kind }, auth: true });

export const previewAudioSettings = (text: string, settings: import('./settings').AudioSettings) =>
  request<Blob>('/audio/admin/preview', { method: 'POST', body: { text, settings }, auth: true, responseType: 'blob' });
