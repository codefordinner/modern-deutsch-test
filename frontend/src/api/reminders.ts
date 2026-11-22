import { request } from './request';

export type ReminderMode = 'off' | 'incomplete' | 'always';
export interface ReminderSchedule {
  time: string;
  days: number[];
}
export interface ReminderPreferences {
  mode: ReminderMode;
  schedule: ReminderSchedule[];
  timezone: string;
}

export const getReminderPreferences = () => request<ReminderPreferences>('/learner-auth/reminders', { auth: true });
export const saveReminderPreferences = (preferences: ReminderPreferences) =>
  request<ReminderPreferences>('/learner-auth/reminders', { method: 'PUT', body: preferences, auth: true });
