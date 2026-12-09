import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { savePictureDescriptionHistory } from './pictureDescriptionHistory';

test('successful picture check history is stored once per job with the full learner result', async () => {
  const learner = await prisma.telegramUser.create({
    data: { telegramId: `picture-history-service-${Date.now()}` },
  });
  const picture = await prisma.picture.create({
    data: { title: 'Парк', dataUrl: 'data:image/png;base64,cGljdHVyZQ==' },
  });
  const result = {
    segments: [{ text: 'Der Mann geht.', severity: 'good' as const }],
    report: 'Хорошо описано.',
    score: 80,
    maxScore: 100 as const,
    categories: { content: 20, grammar: 20, vocabulary: 20, fluency: 20 },
    correctedText: 'Der Mann geht.',
    level: 'B1',
    usefulExpressions: ['im Park — в парке'],
  };
  const input = {
    learnerId: learner.id,
    jobId: `picture-history-service-job-${learner.id}`,
    pictureId: picture.id,
    pictureTitle: picture.title!,
    pictureUpdatedAt: picture.updatedAt,
    answer: 'Der Mann geht.',
    result,
  };

  const first = await savePictureDescriptionHistory(input);
  const retry = await savePictureDescriptionHistory(input);
  const rows = await prisma.pictureDescriptionHistory.findMany({
    where: { learnerId: learner.id, jobId: input.jobId },
  });

  assert.equal(first.id, retry.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].answer, input.answer);
  assert.equal(rows[0].pictureTitle, input.pictureTitle);
  assert.equal(rows[0].score, result.score);
  assert.deepEqual(JSON.parse(rows[0].result), result);
});
