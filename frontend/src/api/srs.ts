import type { LearnerSrsSyncResponse } from '@sprachfunke/shared';
import type { SrsSyncData } from '../types';
import { request } from './request';

export type { LearnerSrsSyncResponse };

export const syncLearnerSrs = (data: SrsSyncData, expectedUserId: string, sinceRevision = -1, keepalive = false) =>
  request<LearnerSrsSyncResponse>('/learner-auth/progress/srs', {
    method: 'POST',
    body: { data, expectedUserId, sinceRevision },
    auth: true,
    keepalive,
  });
