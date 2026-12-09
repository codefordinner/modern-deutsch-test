import type { SrsSyncData } from '../types';
import { request } from './request';

export interface LearnerSrsSyncResponse {
  data: SrsSyncData;
  revision: number;
  removedWordIds: string[];
}

export const syncLearnerSrs = (data: SrsSyncData, sinceRevision = -1, keepalive = false) =>
  request<LearnerSrsSyncResponse>('/learner-auth/progress/srs', {
    method: 'POST',
    body: { data, sinceRevision },
    auth: true,
    keepalive,
  });
