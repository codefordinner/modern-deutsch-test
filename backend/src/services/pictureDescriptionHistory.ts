import { prisma } from '../db';
import type { PictureCheckResult } from './aiSettings';

export async function savePictureDescriptionHistory(input: {
  learnerId: string;
  jobId: string;
  pictureId: string;
  pictureTitle: string;
  pictureUpdatedAt: Date;
  answer: string;
  result: PictureCheckResult;
}) {
  return prisma.pictureDescriptionHistory.upsert({
    where: { jobId: input.jobId },
    create: {
      learnerId: input.learnerId,
      jobId: input.jobId,
      pictureId: input.pictureId,
      pictureTitle: input.pictureTitle,
      pictureUpdatedAt: input.pictureUpdatedAt,
      answer: input.answer,
      result: JSON.stringify(input.result),
      score: input.result.score,
    },
    update: {},
    select: { id: true },
  });
}
