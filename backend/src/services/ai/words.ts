import {
  AI_PROFILE_CATEGORY_REDISTRIBUTION,
  AI_PROFILE_REQUIRED_CASE,
  AI_PROFILE_WORD_CHECK,
  AI_PROFILE_WORD_FILL,
  DEFAULT_AI_BATCH_SIZE,
  MAX_AI_BATCH_WORDS,
  MAX_AI_PROMPT_WORDS,
  MAX_WORD_FILL_CHARS,
  MAX_WORD_FILL_WORDS,
  readStored,
} from '../aiSettings';
import type { WordCheckCorrection, WordCheckField, WordCheckResult } from '../aiSettings';
import { callGemini, getGeminiTiming, readGeminiText, recordGeminiSuccess } from './gemini';
import type { GeminiSuccessTrace } from './gemini';
import { normalizeCategoryName } from '../wordCategories';
import { AIServiceError } from '../aiErrorLog';

/**
 * Turns a raw word list into structured word entries via Gemini (the `wordFill`
 * profile). Returns the generated JSON text plus the word count, or an error code.
 */
export async function generateWordFill(input: {
  words: string;
  categories: string[];
  defaultCategory?: string;
}): Promise<{ json: string; count: number }> {
  const stored = await readStored();
  if (!stored?.apiKey) throw new Error('MISSING_API_KEY');
  const profile = stored.profiles[AI_PROFILE_WORD_FILL];
  if (!profile?.model) throw new Error('MISSING_MODEL');

  const text = input.words.trim();
  if (!text) throw new Error('EMPTY_WORDS');
  if (text.length > MAX_WORD_FILL_CHARS) throw new Error('WORDS_TOO_LONG');
  if (text.split(/\r?\n/).filter((line) => line.trim()).length > MAX_WORD_FILL_WORDS) throw new Error('WORDS_TOO_MANY');

  const categoryLine =
    input.categories.length > 0
      ? input.categories.map((c) => `«${c}»`).join(', ')
      : input.defaultCategory
        ? `«${input.defaultCategory}»`
        : '(категорий пока нет — придумай короткие подходящие названия)';

  const prompt = `${profile.prompt}\n\nДоступные категории: ${categoryLine}.${input.defaultCategory ? ` Если в слове не указана категория — используй «${input.defaultCategory}».` : ''}\n\nСписок слов:\n${text}`;

  const wordFillSchema = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        ...Object.fromEntries(['de','ru','partOfSpeech','hint','exampleDe','exampleRu','plural','feminine','praeteritum','partizip2','hilfsverb','praesensIch','praesensDu','praesensErSieEs','praesensWir','praesensIhr','praesensSie'].map((key) => [key, { type: 'STRING' }])),
        category: { anyOf: [{ type: 'STRING' }, { type: 'ARRAY', items: { type: 'STRING' } }] },
      },
      required: ['de', 'ru'],
    },
  };
  const response = await callGemini({
    profile,
    apiKey: stored.apiKey,
    profileId: AI_PROFILE_WORD_FILL,
    operation: 'word-fill',
    prompt,
    timeout: 240_000,
    parts: [{ text: prompt }],
    schema: wordFillSchema,
    maxOutputTokens: 8192,
    thinkingBudget: 512,
  });
  const raw = await readGeminiText(response);

  const json = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    const error = new AIServiceError('INVALID_AI_RESPONSE', { model: profile.model, prompt, response: raw, queueWaitMs: getGeminiTiming(response).queueWaitMs });
    error.durationMs = getGeminiTiming(response).durationMs;
    throw error;
  }
  const isGeneratedWord = (value: unknown): value is Record<string, unknown> & { de: string; ru: string } => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const row = value as Record<string, unknown>;
    return (
      typeof row.de === 'string' &&
      Boolean(row.de.trim()) &&
      typeof row.ru === 'string' &&
      Boolean(row.ru.trim())
    );
  };
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    parsed.some((row) => !isGeneratedWord(row))
  ) {
    const error = new AIServiceError('INVALID_AI_RESPONSE', { model: profile.model, prompt, response: raw, queueWaitMs: getGeminiTiming(response).queueWaitMs });
    error.durationMs = getGeminiTiming(response).durationMs;
    throw error;
  }
  if (parsed.length > MAX_WORD_FILL_WORDS) throw new Error('WORDS_TOO_MANY');

  await recordGeminiSuccess({
    operation: 'word-fill',
    profileId: AI_PROFILE_WORD_FILL,
    model: profile.model,
    prompt,
    responseText: raw,
    responseStatus: response.status,
    ...getGeminiTiming(response),
  });
  return { json, count: parsed.length };
}

type AiWordInput = { id: string; de: string; ru: string; [key: string]: unknown };
function isFatalAIError(error: unknown): boolean {
  if (error instanceof AIServiceError) {
    return !['INVALID_AI_RESPONSE', 'AI_RESPONSE_TRUNCATED', 'AI_RESPONSE_BLOCKED'].includes(error.code);
  }
  if (error instanceof Error) return !['INVALID_AI_RESPONSE', 'INCOMPLETE_AI_RESPONSE'].includes(error.message);
  return true;
}

async function generateBatchJson(
  profileId: string,
  words: AiWordInput[],
  context: string,
  onProgress?: (completed: number) => Promise<void> | void,
): Promise<{ results: unknown[]; traces: GeminiSuccessTrace[] }> {
  const stored = await readStored();
  if (!stored?.apiKey) throw new Error('MISSING_API_KEY');
  const profile = stored.profiles[profileId];
  if (!profile?.model) throw new Error('MISSING_MODEL');
  if (!words.length) throw new Error('EMPTY_WORDS');
  if (words.length > MAX_AI_BATCH_WORDS) throw new Error('WORDS_TOO_MANY');
  const batchSize = Math.max(
    10,
    Math.min(MAX_AI_PROMPT_WORDS, MAX_AI_BATCH_WORDS, Math.round(Number(profile.batchSize) || DEFAULT_AI_BATCH_SIZE)),
  );
  const chunks: AiWordInput[][] = [];
  for (let i = 0; i < words.length; i += batchSize) chunks.push(words.slice(i, i + batchSize));
  const generate = async (chunk: AiWordInput[]) => {
    const prompt = `${profile.prompt}\n\n${context}\n\nСлова:\n${JSON.stringify(chunk)}`;
    const operation =
      profileId === AI_PROFILE_REQUIRED_CASE
        ? 'required-case'
        : profileId === AI_PROFILE_WORD_CHECK
          ? 'word-check'
          : 'category-redistribution';
    const itemSchema = profileId === AI_PROFILE_REQUIRED_CASE
      ? { type: 'OBJECT', properties: { id: { type: 'STRING' }, requiredCase: { type: 'STRING', enum: ['nominativ', 'akkusativ', 'dativ', 'genitiv', 'null'] } }, required: ['id', 'requiredCase'] }
      : profileId === AI_PROFILE_CATEGORY_REDISTRIBUTION
        ? { type: 'OBJECT', properties: { id: { type: 'STRING' }, categories: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['id', 'categories'] }
        : { type: 'OBJECT', properties: { id: { type: 'STRING' }, issues: { type: 'ARRAY', items: { type: 'OBJECT', properties: { field: { type: 'STRING' }, severity: { type: 'STRING', enum: ['error', 'warning'] }, message: { type: 'STRING' }, suggestion: { type: 'STRING' } }, required: ['field', 'severity', 'message'] } }, corrections: { type: 'ARRAY', items: { type: 'OBJECT', properties: { field: { type: 'STRING' }, value: { anyOf: [{ type: 'STRING' }, { type: 'NULL' }] } }, required: ['field', 'value'] } } }, required: ['id', 'issues', 'corrections'] };
    const response = await callGemini({
      profile,
      apiKey: stored.apiKey,
      profileId,
      operation,
      prompt,
      timeout: 240_000,
      parts: [{ text: prompt }],
      schema: { type: 'ARRAY', items: itemSchema },
      maxOutputTokens: 8192,
      thinkingBudget: 512,
    });
    const raw = await readGeminiText(response);
    return {
      raw,
      trace: {
        operation,
        profileId,
        model: profile.model,
        prompt,
        responseText: raw,
        responseStatus: response.status,
        ...getGeminiTiming(response),
      } satisfies GeminiSuccessTrace,
    };
  };
  const responses: Array<Awaited<ReturnType<typeof generate>>> = [];
  const all: unknown[] = [];
  let nextIndex = 0;
  let completedWords = 0;
  let fatalError: unknown;
  const parseResponse = (raw: string): unknown[] => {
    const parsed = JSON.parse(raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '').trim());
    if (!Array.isArray(parsed)) throw new Error('INVALID_AI_RESPONSE');
    return parsed;
  };
  let allowedCategoryNames: Set<string> | undefined;
  if (profileId === AI_PROFILE_CATEGORY_REDISTRIBUTION) {
    const categoryContext = /^Разрешённые категории:\s*(\[.*\])$/s.exec(context)?.[1];
    try {
      const categories = categoryContext ? JSON.parse(categoryContext) : [];
      if (Array.isArray(categories)) allowedCategoryNames = new Set(categories.filter((value): value is string => typeof value === 'string').map(normalizeCategoryName));
    } catch { allowedCategoryNames = new Set(); }
  }
  const isCompleteItem = (item: unknown): item is Record<string, unknown> => {
    if (typeof item !== 'object' || item === null || typeof (item as Record<string, unknown>).id !== 'string') return false;
    const row = item as Record<string, unknown>;
    if (profileId === AI_PROFILE_CATEGORY_REDISTRIBUTION) return Array.isArray(row.categories) && row.categories.length > 0 && row.categories.every((value) => typeof value === 'string' && (!allowedCategoryNames || allowedCategoryNames.has(normalizeCategoryName(value))));
    if (profileId === AI_PROFILE_REQUIRED_CASE) return row.requiredCase === null || row.requiredCase === 'null' || ['nominativ', 'akkusativ', 'dativ', 'genitiv'].includes(String(row.requiredCase).toLowerCase());
    return Array.isArray(row.issues);
  };
  const processChunk = async (chunk: AiWordInput[]): Promise<void> => {
    if (fatalError) return;
    try {
      const response = await generate(chunk);
      const parsed = parseResponse(response.raw);
      const chunkIds = new Set(chunk.map((word) => word.id));
      const valid = parsed.filter((item) => isCompleteItem(item) && chunkIds.has(String((item as { id: string }).id)));
      if (valid.length !== chunk.length) throw new Error('INCOMPLETE_AI_RESPONSE');
      all.push(...valid);
      responses.push(response);
      completedWords += chunk.length;
      await onProgress?.(completedWords);
    } catch (error) {
      if (isFatalAIError(error)) {
        fatalError ??= error;
        throw error;
      }
      if (fatalError) return;
      if (chunk.length === 1) {
        completedWords += 1;
        await onProgress?.(completedWords);
        return;
      }
      const middle = Math.ceil(chunk.length / 2);
      await processChunk(chunk.slice(0, middle));
      await processChunk(chunk.slice(middle));
    }
  };
  const worker = async () => {
    while (true) {
      if (fatalError) return;
      const index = nextIndex++;
      if (index >= chunks.length) return;
      await processChunk(chunks[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, chunks.length) }, worker));
  if (fatalError) throw fatalError;
  return { results: all, traces: responses.map((response) => response.trace) };
}

export async function redistributeCategories(
  words: AiWordInput[],
  categories: string[],
  onProgress?: (completed: number) => Promise<void> | void,
): Promise<Array<{ id: string; categories: string[] }>> {
  const generated = await generateBatchJson(
    AI_PROFILE_CATEGORY_REDISTRIBUTION,
    words,
    `Разрешённые категории: ${JSON.stringify(categories)}`,
    onProgress,
  );
  const result = generated.results;
  const allowed = new Map(categories.map((category) => [normalizeCategoryName(category), category]));
  const expected = new Set(words.map((word) => word.id));
  const seen = new Set<string>();
  const normalized = result.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const row = item as Record<string, unknown>;
    if (typeof row.id !== 'string' || !expected.has(row.id) || seen.has(row.id)) return [];
    if (
      !Array.isArray(row.categories) ||
      row.categories.length === 0 ||
      row.categories.some((value) => typeof value !== 'string' || !allowed.has(normalizeCategoryName(value)))
    ) return [];
    const names = row.categories.flatMap((value) => {
      const canonical = allowed.get(normalizeCategoryName(value as string));
      return canonical ? [canonical] : [];
    });
    if (names.length === 0) return [];
    seen.add(row.id);
    return [{ id: row.id, categories: [...new Set(names)] }];
  });
  for (const trace of generated.traces) await recordGeminiSuccess(trace);
  return normalized;
}

export async function detectRequiredCases(
  words: AiWordInput[],
  onProgress?: (completed: number) => Promise<void> | void,
): Promise<Array<{ id: string; requiredCase: 'nominativ' | 'akkusativ' | 'dativ' | 'genitiv' | null }>> {
  const generated = await generateBatchJson(
    AI_PROFILE_REQUIRED_CASE,
    words,
    'Допустимые значения requiredCase: nominativ, akkusativ, dativ, genitiv или null.',
    onProgress,
  );
  const result = generated.results;
  const valid = new Set(['nominativ', 'akkusativ', 'dativ', 'genitiv']);
  const expected = new Set(words.map((word) => word.id));
  const seen = new Set<string>();
  const normalized = result.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const row = item as Record<string, unknown>;
    if (typeof row.id !== 'string' || !expected.has(row.id) || seen.has(row.id)) return [];
    const requiredCase =
      row.requiredCase === null || row.requiredCase === 'null'
        ? null
        : typeof row.requiredCase === 'string'
          ? row.requiredCase.trim().toLowerCase()
          : row.requiredCase;
    if (
      (requiredCase !== null && (typeof requiredCase !== 'string' || !valid.has(requiredCase)))
    ) return [];
    seen.add(row.id);
    return [{
      id: row.id,
      requiredCase: requiredCase as 'nominativ' | 'akkusativ' | 'dativ' | 'genitiv' | null,
    }];
  });
  for (const trace of generated.traces) await recordGeminiSuccess(trace);
  return normalized;
}

const WORD_CHECK_FIELDS = new Set<WordCheckField>([
  'de',
  'ru',
  'hint',
  'exampleDe',
  'exampleRu',
  'partOfSpeech',
  'plural',
  'feminine',
  'praeteritum',
  'partizip2',
  'hilfsverb',
  'praesensIch',
  'praesensDu',
  'praesensErSieEs',
  'praesensWir',
  'praesensIhr',
  'praesensSie',
  'requiredCase',
]);
const PART_OF_SPEECH_VALUES = new Set(['noun', 'verb', 'adjective', 'adverb', 'other']);
const REQUIRED_CASE_VALUES = new Set(['nominativ', 'akkusativ', 'dativ', 'genitiv']);

function parseWordCheckCorrections(value: unknown): WordCheckCorrection[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const row = item as Record<string, unknown>;
    const field = row.field;
    const rawValue = row.value;
    if (typeof field !== 'string' || !WORD_CHECK_FIELDS.has(field as WordCheckField) || seen.has(field))
      return [];
    if (rawValue !== null && typeof rawValue !== 'string') return [];
    if (typeof rawValue === 'string' && rawValue.length > 2000) return [];
    if ((field === 'de' || field === 'ru') && (typeof rawValue !== 'string' || !rawValue.trim()))
      return [];
    if (field === 'partOfSpeech' && rawValue !== null && !PART_OF_SPEECH_VALUES.has(rawValue))
      return [];
    if (field === 'hilfsverb' && rawValue !== null && rawValue !== 'haben' && rawValue !== 'sein')
      return [];
    if (field === 'requiredCase' && rawValue !== null && !REQUIRED_CASE_VALUES.has(rawValue))
      return [];
    seen.add(field);
    return [{ field: field as WordCheckField, value: typeof rawValue === 'string' ? rawValue.trim() : null }];
  });
}

export async function checkWordsWithAI(words: AiWordInput[], onProgress?: (completed: number) => Promise<void> | void): Promise<{ results: WordCheckResult[]; skippedIds: string[] }> {
  const generated = await generateBatchJson(
    AI_PROFILE_WORD_CHECK,
    words,
    'Проверяй каждую запись полностью, включая все переданные формы и категорию. Помимо issues обязательно верни corrections: массив безопасных исправлений с полями field и value. Добавляй туда только изменения, в которых уверен; если уверенного исправления нет, верни corrections=[].',
    onProgress,
  );
  const result = generated.results;
  const expected = new Set(words.map((word) => word.id));
  const seen = new Set<string>();
  const checked = result.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const row = item as Record<string, unknown>;
    if (typeof row.id !== 'string' || !expected.has(row.id) || seen.has(row.id) || !Array.isArray(row.issues)) return [];
    seen.add(row.id);
    const issues = row.issues.flatMap((issue) => {
      if (typeof issue !== 'object' || issue === null) return [];
      const value = issue as Record<string, unknown>;
      if (
        typeof value.field !== 'string' || !WORD_CHECK_FIELDS.has(value.field as WordCheckField) ||
        (value.severity !== 'error' && value.severity !== 'warning') ||
        typeof value.message !== 'string' ||
        (value.suggestion !== undefined && typeof value.suggestion !== 'string')
      )
        return [];
      return [{
        field: value.field,
        severity: value.severity as 'error' | 'warning',
        message: value.message.slice(0, 1000),
        ...(value.suggestion ? { suggestion: (value.suggestion as string).slice(0, 1000) } : {}),
      }];
    });
    return [{ id: row.id, issues, corrections: parseWordCheckCorrections(row.corrections) }];
  });
  for (const trace of generated.traces) await recordGeminiSuccess(trace);
  const checkedIds = new Set(checked.map((item) => item.id));
  return { results: checked, skippedIds: words.filter((word) => !checkedIds.has(word.id)).map((word) => word.id) };
}
