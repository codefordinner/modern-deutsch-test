import { Router, Request, Response } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { requireAdmin } from '../middleware/auth.middleware';
import { inferPartOfSpeech, isPartOfSpeech } from '../services/partOfSpeech';
import type { PartOfSpeech } from '../services/partOfSpeech';
import {
  ImportFormatError,
  MAX_IMPORT_ROWS,
  TEXT_FIELDS,
  duplicateKey,
  extractRawImport,
  normalizeRows,
  resolvePartOfSpeech,
} from '../services/wordImport';
import { WORD_INCLUDE, serializeWord } from '../services/wordCategories';
import { checkWordsWithAI, detectRequiredCases, redistributeCategories } from '../services/aiSettings';
import type { WordCheckField } from '../services/aiSettings';
import { REQUIRED_CASES } from '@sprachfunke/shared';
import type { SharedVerbCaseModel } from '@sprachfunke/shared';
import { recordAIError } from '../services/aiErrorLog';
import { AIServiceError } from '../services/aiErrorLog';
import { rateLimit } from 'express-rate-limit';
import { listAIBulkJobs, persistAIBulkJob, readAIBulkJob, startAIBulkJob } from '../services/aiBulkJobs';
import { resolveWordCheckDuplicates } from '../services/wordCheckDuplicates';
import { normalizeCategoryName } from '../services/wordCategories';
import { mergeWordProgressIds } from '../services/wordProgressMerge';

/**
 * Admin-only tools for working with many words at once:
 *  - bulk change of category / part of speech, bulk delete;
 *  - duplicate detection and merging;
 *  - import preview (parse + validate without writing, so the admin can edit rows).
 * Everything here requires an admin session.
 */
const router = Router();

const MAX_IDS = 5000;
const CHUNK = 500; // stays well below SQLite's bound-variable limit
const aiBulkLimiter = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Слишком много запросов к ИИ. Подождите минуту.' } });

function readIds(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const ids = [...new Set(value.filter((v): v is string => typeof v === 'string' && v.length > 0))];
  return ids.length > 0 && ids.length <= MAX_IDS ? ids : null;
}

function chunked<T>(items: T[]): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) result.push(items.slice(i, i + CHUNK));
  return result;
}

/** "Перенести в категорию": the words end up in exactly this one category (their other categories are dropped). */
router.post('/bulk/category', requireAdmin, async (req: Request, res: Response) => {
  try {
    const ids = readIds(req.body?.ids);
    const categoryId = req.body?.categoryId;
    if (!ids || typeof categoryId !== 'string') return res.status(400).json({ error: 'Нужны ids и categoryId' });
    if (!(await prisma.category.findUnique({ where: { id: categoryId } }))) {
      return res.status(404).json({ error: 'Категория не найдена' });
    }

    const count = await prisma.$transaction(async (tx) => {
      let updated = 0;
      for (const chunk of chunked(ids)) {
        const existing = await tx.word.findMany({ where: { id: { in: chunk } }, select: { id: true } });
        for (const word of existing) {
          await tx.word.update({
            where: { id: word.id },
            data: { category: { connect: { id: categoryId } }, extraCategories: { set: [] } },
          });
        }
        updated += existing.length;
      }
      return updated;
    }, { timeout: 120_000 });
    res.json({ success: true, count });
  } catch (error) {
    res.status(500).json({ error: 'Не удалось изменить категорию' });
  }
});

router.post('/bulk/part-of-speech', requireAdmin, async (req: Request, res: Response) => {
  try {
    const ids = readIds(req.body?.ids);
    const value = req.body?.partOfSpeech ?? null;
    if (!ids) return res.status(400).json({ error: 'Нужен список ids' });
    if (value !== null && !isPartOfSpeech(value)) return res.status(400).json({ error: 'Недопустимая часть речи' });

    const count = await prisma.$transaction(async (tx) => {
      let updated = 0;
      for (const chunk of chunked(ids)) {
        updated += (await tx.word.updateMany({ where: { id: { in: chunk } }, data: { partOfSpeech: value } })).count;
      }
      return updated;
    });
    res.json({ success: true, count });
  } catch (error) {
    res.status(500).json({ error: 'Не удалось изменить часть речи' });
  }
});

router.post('/bulk/delete', requireAdmin, async (req: Request, res: Response) => {
  try {
    const ids = readIds(req.body?.ids);
    if (!ids) return res.status(400).json({ error: 'Нужен список ids' });

    const count = await prisma.$transaction(async (tx) => {
      let deleted = 0;
      for (const chunk of chunked(ids)) {
        deleted += (await tx.word.deleteMany({ where: { id: { in: chunk } } })).count;
      }
      return deleted;
    });
    res.json({ success: true, count });
  } catch (error) {
    res.status(500).json({ error: 'Не удалось удалить слова' });
  }
});

router.post('/ai/redistribute-categories', requireAdmin, aiBulkLimiter, async (req: Request, res: Response) => {
  try {
    const ids = readIds(req.body?.ids);
    if (!ids) return res.status(400).json({ error: 'Нужен список ids' });
    const [words, categories] = await Promise.all([
      prisma.word.findMany({ where: { id: { in: ids } }, select: { id: true, de: true, ru: true } }),
      prisma.category.findMany({ select: { id: true, name: true } }),
    ]);
    if (words.length === 0) return res.status(404).json({ error: 'Выбранные слова не найдены' });
    const job = startAIBulkJob(words.length, async (state) => {
        const result = await redistributeCategories(words, categories.map((c) => c.name), async (completed) => { state.completed = completed; await persistAIBulkJob(state); });
       const selectedIds = new Set(words.map((word) => word.id));
       const byName = new Map(categories.map((c) => [normalizeCategoryName(c.name), c.id]));
        const updates: Array<{ id: string; promise: Prisma.PrismaPromise<unknown> }> = [];
       for (const item of result) {
         if (!selectedIds.has(item.id)) continue;
         const categoryIds = item.categories.map((name) => byName.get(normalizeCategoryName(name)));
         if (categoryIds.some((id): id is undefined => id === undefined) || categoryIds.length === 0) throw new Error('INVALID_AI_RESPONSE');
         const uniqueCategoryIds = [...new Set(categoryIds)];
         updates.push({
           id: item.id,
           promise: prisma.word.update({
             where: { id: item.id },
             data: { categoryId: uniqueCategoryIds[0], extraCategories: { set: uniqueCategoryIds.slice(1).map((id) => ({ id })) } },
           }),
         });
       }
        const outcomes = await Promise.allSettled(updates.map(({ promise }) => promise));
        const updatedIds = new Set(updates.flatMap(({ id }, index) => outcomes[index].status === 'fulfilled' ? [id] : []));
        state.result = { updated: updatedIds.size, skippedIds: words.filter((word) => !updatedIds.has(word.id)).map((word) => word.id) };
        state.completed = state.total;
        return updatedIds.size;
       }, (error) => recordAIError({ operation: 'category-redistribution', profileId: 'categoryRedistribution', error }));
    res.status(202).json(job);
  } catch (error) {
    await recordAIError({ operation: 'category-redistribution', profileId: 'categoryRedistribution', error }).catch(() => undefined);
    res.status(502).json({ error: error instanceof Error && error.message === 'MISSING_MODEL' ? 'Для перераспределения категорий не выбрана модель Gemini' : 'ИИ не смог перераспределить категории' });
  }
});

router.post('/ai/required-case', requireAdmin, aiBulkLimiter, async (req: Request, res: Response) => {
  try {
    const ids = readIds(req.body?.ids);
    if (!ids) return res.status(400).json({ error: 'Нужен список ids' });
    const selectedWords = await prisma.word.findMany({ where: { id: { in: ids } }, select: { id: true, de: true, ru: true, partOfSpeech: true, praeteritum: true, partizip2: true, category: { select: { name: true } } } });
    const words = selectedWords
      .filter((word) => word.partOfSpeech === 'verb' || (word.partOfSpeech === null && inferPartOfSpeech({ de: word.de, praeteritum: word.praeteritum, partizip2: word.partizip2, categoryName: word.category.name }) === 'verb'))
      .map(({ id, de, ru }) => ({ id, de, ru }));
    if (words.length === 0) return res.status(400).json({ error: 'Среди выбранных слов нет глаголов' });
    const job = startAIBulkJob(words.length, async (state) => {
        const result = await detectRequiredCases(words, async (completed) => { state.completed = completed; await persistAIBulkJob(state); });
       const selectedIds = new Set(words.map((word) => word.id));
       const updates: Array<{ id: string; promise: Prisma.PrismaPromise<unknown> }> = [];
        for (const item of result) {
          if (selectedIds.has(item.id) && item.requiredCase !== null) {
            updates.push({ id: item.id, promise: prisma.word.update({ where: { id: item.id }, data: { requiredCase: item.requiredCase } }) });
          }
        }
        const outcomes = await Promise.allSettled(updates.map(({ promise }) => promise));
        const updatedIds = new Set(updates.flatMap(({ id }, index) => outcomes[index].status === 'fulfilled' ? [id] : []));
        state.result = { updated: updatedIds.size, skippedIds: words.filter((word) => !updatedIds.has(word.id)).map((word) => word.id) };
        state.completed = state.total;
        return updatedIds.size;
       }, (error) => recordAIError({ operation: 'required-case', profileId: 'requiredCase', error }));
    res.status(202).json(job);
  } catch (error) {
    await recordAIError({ operation: 'required-case', profileId: 'requiredCase', error }).catch(() => undefined);
    res.status(502).json({ error: error instanceof Error && error.message === 'MISSING_MODEL' ? 'Для определения падежей не выбрана модель Gemini' : 'ИИ не смог определить падежи' });
  }
});

router.post('/ai/check', requireAdmin, aiBulkLimiter, async (req: Request, res: Response) => {
  try {
    const ids = readIds(req.body?.ids);
    if (!ids) return res.status(400).json({ error: 'Нужен список ids' });
    const rows = await prisma.word.findMany({ where: { id: { in: ids } }, include: WORD_INCLUDE });
    if (!rows.length) return res.status(400).json({ error: 'Слова не найдены' });
    const categoryNames = new Map(rows.map((word) => [word.id, [word.category.name, ...word.extraCategories.map((category) => category.name)]]));
    const structural = rows.map((word) => {
      const issues: Array<{ field: string; severity: 'error' | 'warning'; message: string }> = [];
      const text = (value: string | null | undefined) => Boolean(value?.trim());
      if (!text(word.de)) issues.push({ field: 'de', severity: 'error', message: 'Не заполнено немецкое слово' });
      if (!text(word.ru)) issues.push({ field: 'ru', severity: 'error', message: 'Не заполнен перевод' });
      if (!categoryNames.get(word.id)?.length) issues.push({ field: 'category', severity: 'error', message: 'Не указана категория' });
      const isVerb = word.partOfSpeech === 'verb' || (word.partOfSpeech === null && inferPartOfSpeech({ de: word.de, praeteritum: word.praeteritum, partizip2: word.partizip2, categoryName: categoryNames.get(word.id)?.[0] }) === 'verb');
      if (isVerb) {
        if (!text(word.praeteritum)) issues.push({ field: 'praeteritum', severity: 'warning', message: 'Не заполнен Präteritum' });
        if (!text(word.partizip2)) issues.push({ field: 'partizip2', severity: 'warning', message: 'Не заполнен Partizip II' });
        if (!text(word.praesensWir)) issues.push({ field: 'praesensWir', severity: 'warning', message: 'Не заполнена форма Präsens для wir' });
        if (!text(word.praesensSie)) issues.push({ field: 'praesensSie', severity: 'warning', message: 'Не заполнена форма Präsens для sie/Sie' });
        if (word.hilfsverb && word.hilfsverb !== 'haben' && word.hilfsverb !== 'sein') issues.push({ field: 'hilfsverb', severity: 'error', message: 'Недопустимый вспомогательный глагол' });
        if (word.requiredCase && !REQUIRED_CASES.includes(word.requiredCase as (typeof REQUIRED_CASES)[number])) issues.push({ field: 'requiredCase', severity: 'error', message: 'Недопустимый падеж' });
      }
      return { id: word.id, issues };
    });
    const job = startAIBulkJob(rows.length, async (state) => {
       const ai = await checkWordsWithAI(rows.map((word) => ({ id: word.id, de: word.de, ru: word.ru, exampleDe: word.exampleDe, exampleRu: word.exampleRu, category: categoryNames.get(word.id), partOfSpeech: word.partOfSpeech, plural: word.plural, feminine: word.feminine, praeteritum: word.praeteritum, partizip2: word.partizip2, hilfsverb: word.hilfsverb, praesensIch: word.praesensIch, praesensDu: word.praesensDu, praesensErSieEs: word.praesensErSieEs, praesensWir: word.praesensWir, praesensIhr: word.praesensIhr, praesensSie: word.praesensSie, requiredCase: word.requiredCase }), async (completed: number) => { state.completed = completed; await persistAIBulkJob(state); }));
       const byId = new Map(ai.results.map((item) => [item.id, item]));
      const result = structural.map((item) => {
        const checked = byId.get(item.id);
        return { ...item, issues: [...item.issues, ...(checked?.issues ?? [])], corrections: checked?.corrections ?? [] };
      });

      // Corrections are applied by the server-side job, not by the browser.
      // Closing the admin tab after starting the job must not interrupt saving.
      const currentRows = await prisma.word.findMany({ select: { id: true, de: true } });
      const currentIds = new Set(currentRows.map((word) => word.id));
      for (const item of result) if (!currentIds.has(item.id)) throw new Error('WORD_NOT_FOUND');
      const safeResult = resolveWordCheckDuplicates(result, currentRows);

      const updates: Prisma.PrismaPromise<unknown>[] = [];
      for (const item of safeResult) {
        if (item.corrections.length === 0) continue;
        const data: Record<string, unknown> = {};
        for (const correction of item.corrections) data[correction.field as WordCheckField] = correction.value;
        if (typeof data.de === 'string') {
          const german = data.de.trim();
          data.de = german;
          data.normalizedDe = duplicateKey(german);
        }
        for (const field of ['ru', 'hint', 'exampleDe', 'exampleRu', 'plural', 'feminine', 'praeteritum', 'partizip2', 'praesensIch', 'praesensDu', 'praesensErSieEs', 'praesensWir', 'praesensIhr', 'praesensSie']) {
          if (typeof data[field] === 'string') data[field] = data[field].trim() || null;
        }
        updates.push(prisma.word.update({ where: { id: item.id }, data: data as Prisma.WordUpdateInput }));
      }
      if (updates.length > 0) {
        try {
          await prisma.$transaction(updates);
        } catch (error) {
          if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') throw new Error('DUPLICATE_WORD');
          throw error;
        }
      }
       state.result = {
         rows: safeResult.map(({ id, issues, corrections }) => ({ id, issues, correctionsApplied: corrections.length })),
         skippedIds: ai.skippedIds,
       };
      state.completed = state.total;
      return updates.length;
    }, (error) => recordAIError({ operation: 'word-check', profileId: 'wordCheck', error }));
    return res.status(202).json(job);
  } catch (error) {
    await recordAIError({ operation: 'word-check', profileId: 'wordCheck', error }).catch(() => undefined);
    return res.status(502).json({ error: error instanceof Error && error.message === 'MISSING_MODEL' ? 'Для проверки слов не выбрана модель Gemini' : 'ИИ не смог проверить слова' });
  }
});

router.get('/ai/jobs', requireAdmin, async (_req: Request, res: Response) => {
  res.json({ jobs: await listAIBulkJobs() });
});

router.get('/ai/jobs/:jobId', requireAdmin, async (req: Request, res: Response) => {
  const job = await readAIBulkJob(req.params.jobId as string);
  if (!job || job.ownerId) return res.status(404).json({ error: 'Задание ИИ не найдено' });
  return res.json(job);
});

// ---- Duplicates -------------------------------------------------------------

/** Groups of words with the same German form (same rule the import uses: case/spaces/Unicode form ignored). */
router.get('/duplicates', requireAdmin, async (_req: Request, res: Response) => {
  try {
    const words = (await prisma.word.findMany({ include: WORD_INCLUDE, orderBy: { createdAt: 'asc' } })).map(serializeWord);

    const byKey = new Map<string, typeof words>();
    for (const word of words) {
      const key = duplicateKey(word.de);
      const list = byKey.get(key) ?? [];
      list.push(word);
      byKey.set(key, list);
    }

    const groups = [...byKey.entries()]
      .filter(([, list]) => list.length > 1)
      .map(([key, list]) => ({ key, words: list }))
      .sort((a, b) => a.key.localeCompare(b.key, 'de'));

    res.json({ groups, total: groups.length });
  } catch (error) {
    res.status(500).json({ error: 'Не удалось найти дубликаты' });
  }
});

/**
 * Keeps one word and deletes the others, first copying over every field the kept
 * word is missing (the first non-empty value among the removed words wins).
 * The kept word also joins every category the removed words were in.
 */
router.post('/duplicates/merge', requireAdmin, async (req: Request, res: Response) => {
  try {
    const keepId = req.body?.keepId;
    const removeIds = readIds(req.body?.removeIds)?.filter((id) => id !== keepId);
    if (typeof keepId !== 'string' || !removeIds || removeIds.length === 0) {
      return res.status(400).json({ error: 'Нужны keepId и removeIds' });
    }

    const keeperRow = await prisma.word.findUnique({ where: { id: keepId }, include: WORD_INCLUDE });
    if (!keeperRow) return res.status(404).json({ error: 'Слово не найдено' });
    const keeper = serializeWord(keeperRow);

    const removedRows = await prisma.word.findMany({
      where: { id: { in: removeIds } },
      include: WORD_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });
    const removed = removedRows.map(serializeWord);
    if (removed.length !== removeIds.length) return res.status(404).json({ error: 'Некоторые слова не найдены' });
    const keeperKey = duplicateKey(keeper.de);
    if (removed.some((w) => duplicateKey(w.de) !== keeperKey)) {
      return res.status(400).json({ error: 'Объединять можно только слова с одинаковой немецкой формой' });
    }

    const patch: Record<string, string> = {};
    for (const field of [...TEXT_FIELDS, 'partOfSpeech'] as const) {
      if (keeper[field]) continue;
      const donor = removed.find((w) => w[field]);
      if (donor?.[field]) patch[field] = donor[field] as string;
    }
    const caseModels = new Map<string, SharedVerbCaseModel>();
    for (const model of [...(keeper.caseModels ?? []), ...removed.flatMap((word) => word.caseModels ?? [])]) {
      if (!caseModels.has(model.id)) caseModels.set(model.id, model);
    }
    const partizip2Distractors = [...new Set(
      [keeper, ...removed].flatMap((word) => word.partizip2Distractors ?? []),
    )];

    // Union of the categories: the kept word's primary stays primary, everything else becomes additional.
    const allCategoryIds = new Set<string>([keeper.categoryId]);
    for (const w of [keeper, ...removed]) {
      allCategoryIds.add(w.categoryId);
      w.categories.forEach((category) => allCategoryIds.add(category.id));
    }
    allCategoryIds.delete(keeper.categoryId);

    // Read progress inside the transaction and update only rows containing a removed word id.
    // Revision checks prevent an in-flight SRS sync from being overwritten by this merge.
    let merged = false;
    for (let attempt = 0; attempt < 3 && !merged; attempt += 1) {
      try {
        await prisma.$transaction(async (tx) => {
          const progressRows = new Map<string, { data: string; revision: number }>();
          for (const ids of chunked(removeIds)) {
            const rows = await tx.learnerProgress.findMany({
              where: {
                OR: ids.map((id) => ({ data: { contains: `"${id}:` } })),
              },
              select: { userId: true, data: true, revision: true },
            });
            for (const row of rows) progressRows.set(row.userId, { data: row.data, revision: row.revision });
          }

          await tx.word.deleteMany({ where: { id: { in: removeIds } } });
          await tx.word.update({
            where: { id: keepId },
            data: {
              normalizedDe: keeperKey,
              ...(patch as Prisma.WordUpdateInput),
              caseModels: JSON.stringify([...caseModels.values()]),
              partizip2Distractors: JSON.stringify(partizip2Distractors),
              extraCategories: { set: [...allCategoryIds].map((id) => ({ id })) },
            },
          });
          for (const [userId, row] of progressRows) {
            const data = mergeWordProgressIds(row.data, keepId, removeIds);
            if (data === row.data) continue;
            const updated = await tx.learnerProgress.updateMany({
              where: { userId, revision: row.revision },
              data: { data, revision: { increment: 1 } },
            });
            if (updated.count !== 1) throw new Error('PROGRESS_CHANGED');
          }
        }, { timeout: 30_000 });
        merged = true;
      } catch (error) {
        if (!(error instanceof Error) || error.message !== 'PROGRESS_CHANGED' || attempt === 2) throw error;
      }
    }

    res.json({ success: true, removed: removeIds.length, filledFields: Object.keys(patch) });
  } catch (error) {
    res.status(500).json({ error: 'Не удалось объединить слова' });
  }
});

// ---- Import preview -----------------------------------------------------------

/**
 * Parses and validates pasted import data WITHOUT writing anything and returns
 * the rows in an editable shape. The admin fixes them in the UI and then sends
 * the corrected list to the normal /words/import endpoint.
 * `category` of a row is a string; several categories are separated by " | ".
 */
router.post('/import/preview', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { data, defaultCategoryId, partOfSpeech } = req.body ?? {};
    if (typeof data !== 'string' || !data.trim()) return res.status(400).json({ error: 'Нет данных для импорта' });
    if (partOfSpeech && !isPartOfSpeech(partOfSpeech)) return res.status(400).json({ error: 'Недопустимая часть речи' });

    let raw;
    try {
      raw = extractRawImport(data);
    } catch (e) {
      if (e instanceof ImportFormatError) return res.status(400).json({ error: e.message });
      throw e;
    }
    if (raw.rows.length === 0) return res.status(400).json({ error: 'В данных не найдено ни одного слова' });
    if (raw.rows.length > MAX_IMPORT_ROWS) {
      return res.status(400).json({ error: `Слишком много слов за раз (максимум ${MAX_IMPORT_ROWS})` });
    }

    let defaultCategoryName = '';
    if (defaultCategoryId) {
      const found = await prisma.category.findUnique({ where: { id: String(defaultCategoryId) } });
      if (!found) return res.status(400).json({ error: 'Категория по умолчанию не найдена' });
      defaultCategoryName = found.name;
    }

    const { rows, errors } = normalizeRows(raw.rows);
    const existing = await prisma.word.findMany({ select: { de: true } });
    const seen = new Set(existing.map((w) => duplicateKey(w.de)));
    const fallback: PartOfSpeech | null = partOfSpeech ?? null;

    const items = rows.map((row) => {
      const key = duplicateKey(row.de);
      const status = seen.has(key) ? ('duplicate' as const) : ('ok' as const);
      seen.add(key);
      const names = row.categories.length > 0 ? row.categories : defaultCategoryName ? [defaultCategoryName] : [];
      return {
        index: row.index,
        de: row.de,
        ru: row.ru,
        category: names.join(' | '),
        partOfSpeech: resolvePartOfSpeech(row, names.join(' '), fallback),
        fields: row.fields,
        caseModels: row.caseModels ?? [],
        partizip2Distractors: row.partizip2Distractors ?? [],
        status,
      };
    });

    res.json({ rows: items, errors, categories: raw.categories, total: raw.rows.length });
  } catch (error) {
    console.error('[import preview] failed:', error);
    res.status(500).json({ error: 'Preview failed' });
  }
});

export default router;
