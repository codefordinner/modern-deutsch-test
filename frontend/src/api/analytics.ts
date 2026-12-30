import type { AnalyticsStats } from '../types';
import { ApiError, request } from './request';

export interface LearnerProgressDay {
  date: string;
  answers: number;
  correct: number;
}

export function trackEvent(eventType: string, trainerType?: string, isCorrect?: boolean): void {
  request('/analytics/event', { method: 'POST', body: { eventType, trainerType, isCorrect }, auth: true }).catch(() => {});
}

export async function getLearnerProgress(range: '7' | '30' | 'all' = '30'): Promise<LearnerProgressDay[]> {
  const data = await request<{ days?: LearnerProgressDay[] }>(`/analytics/progress?range=${range}`, { auth: true });
  if (!Array.isArray(data.days) || data.days.some((day) =>
    typeof day?.date !== 'string' || !Number.isInteger(day.answers) || day.answers < 0 ||
    !Number.isInteger(day.correct) || day.correct < 0 || day.correct > day.answers
  )) throw new ApiError('Сервер вернул статистику в неожиданном формате', 200);
  return data.days;
}

export async function getStats(days = 30): Promise<AnalyticsStats> {
  const data = await request<Partial<AnalyticsStats>>(`/analytics/stats?days=${days}`, { auth: true });
  if (
    typeof data.totals !== 'object' || data.totals === null || !Array.isArray(data.daily) ||
    !Array.isArray(data.weekly) || !Array.isArray(data.hourly) || !Array.isArray(data.weekdays) || !Array.isArray(data.heatmap)
  ) throw new ApiError('Сервер вернул статистику в неожиданном формате', 200);
  return data as AnalyticsStats;
}

export async function clearVisitStats(): Promise<void> {
  await request('/analytics/visits', { method: 'DELETE', auth: true });
}
