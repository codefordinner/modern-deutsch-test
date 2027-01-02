import { request } from './request';

export interface SrsWeightsResponse { weights: number[]; promotionThreshold: number; isDefault: boolean }
export const fetchSrsWeights = (signal?: AbortSignal) => request<SrsWeightsResponse>('/settings/srs-weights', { signal });
export const saveSrsWeights = (weights: number[], promotionThreshold: number) => request<SrsWeightsResponse>('/settings/srs-weights', { method: 'PUT', body: { weights, promotionThreshold }, auth: true });
export const resetSrsWeights = () => request<SrsWeightsResponse>('/settings/srs-weights', { method: 'DELETE', auth: true });

export interface AudioSettings { voice: string; lengthScale: number; noiseScale: number; noiseWScale: number; sentenceSilence: number }
export type AudioKind = 'word' | 'sentence' | 'passage';
export interface AudioSettingsResponse { settings: AudioSettings; isDefault: boolean }
export const fetchAudioSettings = (kind: AudioKind) => request<AudioSettingsResponse>(`/settings/audio-settings?kind=${kind}`, { auth: true });
export const saveAudioSettings = (kind: AudioKind, settings: AudioSettings) => request<AudioSettingsResponse>('/settings/audio-settings', { method: 'PUT', body: { kind, settings }, auth: true });
export const resetAudioSettings = (kind: AudioKind) => request<AudioSettingsResponse>(`/settings/audio-settings?kind=${kind}`, { method: 'DELETE', auth: true });

export interface AIModel { name: string; displayName: string; supportedGenerationMethods: string[] }
export interface AIProfile { model: string; prompt: string; severity?: number; batchSize?: number }
export interface AISettingsResponse { provider: 'gemini'; hasApiKey: boolean; isDefault: boolean; requestsPerMinute: number; profiles: Record<string, AIProfile>; defaultPrompts: Record<string, string> }
export interface AICheckResponse { ok: boolean; message: string; settings: AISettingsResponse }
export const fetchAISettings = () => request<AISettingsResponse>('/settings/ai', { auth: true });
export const fetchAIModels = () => request<{ models: AIModel[] }>('/settings/ai/models', { auth: true });
export const saveAISettings = (profiles: Record<string, AIProfile>, apiKey: string | undefined, requestsPerMinute: number) => request<AISettingsResponse>('/settings/ai', { method: 'PUT', body: { profiles, requestsPerMinute, ...(apiKey ? { apiKey } : {}) }, auth: true });
export const checkAISettings = () => request<AICheckResponse & { models: AIModel[] }>('/settings/ai/check', { method: 'POST', auth: true });
export const resetAIPrompt = (profileId: string) => request<AISettingsResponse>(`/settings/ai/profile/${encodeURIComponent(profileId)}`, { method: 'DELETE', auth: true });
export interface AIErrorLog {
  id: string;
  operation: string;
  profileId: string | null;
  model: string | null;
  errorCode: string;
  providerStatus: number | null;
  message: string;
  durationMs: number | null;
  queueWaitMs: number | null;
  createdAt: string;
}
export interface AIErrorLogDetail extends AIErrorLog { prompt: string | null; response: string | null }

export interface AIErrorLogCounts {
  completed: number;
  errors: number;
}
export const fetchAIErrorLogs = (limit = 200) => request<{ logs: AIErrorLog[]; counts: AIErrorLogCounts }>(`/settings/ai/logs?limit=${limit}`, { auth: true });
export const fetchAIErrorLog = (id: string) => request<AIErrorLogDetail>(`/settings/ai/logs/${encodeURIComponent(id)}`, { auth: true });
export const clearAIErrorLogs = () => request<{ ok: boolean }>('/settings/ai/logs', { method: 'DELETE', auth: true });
export interface AIQueueItem { id: string; operation: string; profileId?: string; model?: string; status: 'queued' | 'running' | 'completed' | 'failed'; createdAt: string; startedAt?: string; finishedAt?: string; error?: string }
export interface AIQueueSnapshot { items: AIQueueItem[]; active: number; waiting: number; concurrency: number }
export const fetchAIQueue = (signal?: AbortSignal) => request<AIQueueSnapshot>('/settings/ai/queue/state', { auth: true, signal });
export const openAIQueueStream = () => new EventSource('/api/settings/ai/queue');

export interface WordFillResult { json: string; count: number }
export interface WordFillJob {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  error?: string;
  result?: WordFillResult;
  count?: number;
}
export const fillWordsViaAI = (words: string, categories: string[], defaultCategory?: string) => request<WordFillJob>('/settings/ai/word-fill', { method: 'POST', body: { words, categories, defaultCategory }, auth: true });
export const getWordFillJob = (id: string) => request<WordFillJob>(`/settings/ai/word-fill/jobs/${encodeURIComponent(id)}`, { auth: true });
