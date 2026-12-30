import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { prisma } from '../db';
import { requireAdmin, requireLearner } from '../middleware/auth.middleware';
import { getOrCreateAudioWithKey } from '../services/audio';
import { readAIBulkJob, startAIBulkJob } from '../services/aiBulkJobs';
import { generateListeningQuestions, generateListeningText } from '../services/ai/listening';
import { MAX_LISTENING_QUESTIONS, parseQuestionOptions, passageSchema, splitListeningText } from '../services/listening';

const router = Router();
const audioLimiter = rateLimit({
  windowMs: 60_000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Слишком много запросов озвучки. Подождите минуту.' },
});
const serialize = (passage: {
  id: string; title: string; text: string; level: string; isActive: boolean; updatedAt: Date;
  questions: Array<{ id: string; prompt: string; options: string; answer: number; position: number }>;
}, admin: boolean) => ({
  id: passage.id, title: passage.title, level: passage.level, isActive: passage.isActive,
  updatedAt: passage.updatedAt.toISOString(),
  ...(admin ? { text: passage.text } : {}),
  questionCount: passage.questions.length,
  ...(admin ? { questions: passage.questions.map((question) => ({
    id: question.id, prompt: question.prompt, options: parseQuestionOptions(question.options),
    answer: question.answer,
  })) } : {}),
});

router.get('/admin', requireAdmin, async (_req, res) => {
  try {
    const passages = await prisma.listeningPassage.findMany({
      include: { questions: { orderBy: { position: 'asc' } } }, orderBy: { createdAt: 'desc' },
    });
    res.set('Cache-Control', 'no-store');
    res.json(passages.map((passage) => serialize(passage, true)));
  } catch { res.status(500).json({ error: 'Не удалось загрузить тексты' }); }
});

router.get('/admin/ai-jobs/:id', requireAdmin, async (req, res) => {
  const job = await readAIBulkJob(req.params.id as string);
  if (!job || !['listening-text', 'listening-questions'].includes(job.operation ?? ''))
    return res.status(404).json({ error: 'Задача не найдена' });
  res.set('Cache-Control', 'no-store');
  return res.json(job);
});

router.post('/admin/ai/text', requireAdmin, async (req, res) => {
  const topic = req.body?.topic;
  const level = req.body?.level;
  if (typeof topic !== 'string' || !topic.trim() || topic.length > 300 ||
    !['A1', 'A2', 'B1', 'B2', 'C1'].includes(level))
    return res.status(400).json({ error: 'Укажите тему и уровень текста' });
  const job = startAIBulkJob(1, async (state) => {
    state.result = await generateListeningText(topic.trim(), level);
    state.completed = 1;
    return 1;
  }, undefined, undefined, undefined, 'listening-text');
  return res.status(202).json({ jobId: job.id });
});

router.post('/admin/ai/questions', requireAdmin, async (req, res) => {
  const text = req.body?.text;
  const count = req.body?.count;
  if (typeof text !== 'string' || !text.trim() || text.length > 10_000 ||
    !Number.isInteger(count) || count < 1 || count > MAX_LISTENING_QUESTIONS)
    return res.status(400).json({ error: 'Укажите текст и число вопросов от 1 до 30' });
  const job = startAIBulkJob(1, async (state) => {
    state.result = await generateListeningQuestions(text, count);
    state.completed = 1;
    return 1;
  }, undefined, undefined, undefined, 'listening-questions');
  return res.status(202).json({ jobId: job.id });
});

router.get('/', requireLearner, async (_req, res) => {
  try {
    const passages = await prisma.listeningPassage.findMany({
      where: { isActive: true, questions: { some: {} } },
      include: { questions: { select: { id: true } } }, orderBy: { createdAt: 'asc' },
    });
    res.set('Cache-Control', 'no-store');
    res.json(passages.map((passage) => serialize({
      ...passage, questions: passage.questions.map((question) =>
        ({ ...question, prompt: '', options: '[]', answer: 0, position: 0 })),
    }, false)));
  } catch { res.status(500).json({ error: 'Не удалось загрузить тексты' }); }
});

router.get('/:id', requireLearner, async (req, res) => {
  try {
    const passage = await prisma.listeningPassage.findUnique({
      where: { id: req.params.id as string }, include: { questions: { orderBy: { position: 'asc' } } },
    });
    if (!passage || !passage.isActive || !passage.questions.length)
      return res.status(404).json({ error: 'Текст не найден' });
    res.set('Cache-Control', 'no-store');
    return res.json({
      ...serialize(passage, false), text: passage.text, segments: splitListeningText(passage.text),
      questions: passage.questions.map((question) => ({
        id: question.id, prompt: question.prompt, options: parseQuestionOptions(question.options),
      })),
    });
  } catch { return res.status(500).json({ error: 'Не удалось загрузить текст' }); }
});

router.get('/:id/audio/:index', requireLearner, audioLimiter, async (req: Request, res: Response) => {
  try {
    const passage = await prisma.listeningPassage.findUnique({
      where: { id: req.params.id as string }, select: { text: true, isActive: true },
    });
    if (!passage?.isActive) return res.status(404).json({ error: 'Текст не найден' });
    const index = Number(req.params.index);
    const segments = splitListeningText(passage.text);
    if (!Number.isInteger(index) || index < 0 || index >= segments.length)
      return res.status(404).json({ error: 'Фрагмент не найден' });
    const result = await getOrCreateAudioWithKey(segments[index], 'passage');
    return res.set({ 'Content-Type': 'audio/wav', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).send(result.audio);
  } catch { return res.status(502).json({ error: 'Не удалось озвучить текст' }); }
});

router.post('/:id/check', requireLearner, async (req, res) => {
  const answers: unknown = req.body?.answers;
  if (!Array.isArray(answers) || answers.length < 1 || answers.length > MAX_LISTENING_QUESTIONS ||
    answers.some((item) => !item || typeof item.id !== 'string' || !Number.isInteger(item.answer) ||
      item.answer < 0 || item.answer > 3) ||
    new Set(answers.map((item) => item.id)).size !== answers.length)
    return res.status(400).json({ error: 'Ответьте на вопросы перед проверкой' });
  const passage = await prisma.listeningPassage.findUnique({
    where: { id: req.params.id as string }, include: { questions: true },
  });
  if (!passage?.isActive) return res.status(404).json({ error: 'Текст не найден' });
  const questions = new Map(passage.questions.map((question) => [question.id, question]));
  if (answers.some((item) => !questions.has(item.id)))
    return res.status(400).json({ error: 'Вопрос не относится к тексту' });
  res.set('Cache-Control', 'no-store');
  return res.json({ results: answers.map((item) => ({
    id: item.id, correct: item.answer === questions.get(item.id)!.answer,
    answer: questions.get(item.id)!.answer,
  })) });
});

router.post('/', requireAdmin, async (req, res) => {
  const parsed = passageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Проверьте текст и вопросы: нужны четыре разных варианта и один правильный ответ' });
  if (parsed.data.questions.some((question) => question.id))
    return res.status(400).json({ error: 'Новые вопросы не должны содержать ID' });
  try {
    splitListeningText(parsed.data.text);
    const { questions, ...data } = parsed.data;
    const passage = await prisma.listeningPassage.create({
      data: { ...data, questions: { create: questions.map((question, position) => ({
        prompt: question.prompt, options: JSON.stringify(question.options), answer: question.answer, position,
      })) } },
      include: { questions: { orderBy: { position: 'asc' } } },
    });
    return res.status(201).json(serialize(passage, true));
  } catch { return res.status(500).json({ error: 'Не удалось сохранить текст' }); }
});

router.put('/:id', requireAdmin, async (req, res) => {
  const parsed = passageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Проверьте текст и вопросы: нужны четыре разных варианта и один правильный ответ' });
  try {
    splitListeningText(parsed.data.text);
    const id = req.params.id as string;
    const current = await prisma.listeningPassage.findUnique({
      where: { id }, include: { questions: { select: { id: true } } },
    });
    if (!current) return res.status(404).json({ error: 'Текст не найден' });
    const existing = new Set(current.questions.map((question) => question.id));
    if (parsed.data.questions.some((question) => question.id && !existing.has(question.id)))
      return res.status(400).json({ error: 'Вопрос не принадлежит этому тексту' });
    const { questions, ...data } = parsed.data;
    const passage = await prisma.$transaction(async (tx) => {
      await tx.listeningPassage.update({ where: { id }, data });
      await tx.listeningQuestion.deleteMany({
        where: { passageId: id, id: { notIn: questions.flatMap((question) => question.id ? [question.id] : []) } },
      });
      for (const [position, question] of questions.entries()) {
        const values = { prompt: question.prompt, options: JSON.stringify(question.options), answer: question.answer, position };
        if (question.id) await tx.listeningQuestion.update({ where: { id: question.id }, data: values });
        else await tx.listeningQuestion.create({ data: { passageId: id, ...values } });
      }
      return tx.listeningPassage.findUniqueOrThrow({ where: { id }, include: { questions: { orderBy: { position: 'asc' } } } });
    });
    return res.json(serialize(passage, true));
  } catch { return res.status(500).json({ error: 'Не удалось обновить текст' }); }
});

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    await prisma.listeningPassage.delete({ where: { id: req.params.id as string } });
    return res.json({ ok: true });
  } catch { return res.status(404).json({ error: 'Текст не найден' }); }
});

export default router;
