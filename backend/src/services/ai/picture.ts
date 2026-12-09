import {
  AI_PROFILE_PICTURE_CHECK,
  AI_PROFILE_PICTURE_DESCRIPTION,
  AI_PROFILE_PICTURE_FORMAT,
  MAX_PICTURE_ANSWER_LENGTH,
  readStored,
} from '../aiSettings';
import type { PictureCheckResult, PictureCheckSeverity, PictureMetadata } from '../aiSettings';
import { callGemini, getGeminiTiming, readGeminiText, recordGeminiSuccess } from './gemini';
import { AIServiceError } from '../aiErrorLog';

const PICTURE_GEMINI_TIMEOUT_MS = 9 * 60_000;

type PictureSegment = {
  text: string;
  severity: PictureCheckSeverity;
  note?: string;
  correction?: string;
};

export function buildPictureCheckPrompt(input: {
  profilePrompt: string;
  severity: number;
  reference: string;
  answer: string;
}): string {
  return `${input.profilePrompt}\n\nПравила проверки:\n- Оценивай только то, что ученик действительно написал. Эталон — ориентир, но не полный список допустимых наблюдений.\n- Не отмечай пропуск детали как языковую ошибку или ложное утверждение; полноту учитывай только в критерии содержания и соразмерно важности деталей.\n- Не объявляй правдоподобный альтернативный вариант ложью только из-за отличия от эталона.\n- Отмечай как lie только утверждение, явно противоречащее видимым деталям изображения. Если деталь неоднозначна, не штрафуй за неё.\n- Для каждого сегмента с severity error|style|lie обязательно укажи note на русском: коротко объясни причину и правило/смысл исправления. Для error|style|lie укажи correction — более правильный или естественный немецкий вариант этого фрагмента. Для остальных correction опусти.\n- Не придумывай детали изображения, грамматические ошибки или исправления. При сомнении используй severity neutral.\n\nЖёсткость проверки: ${Math.max(1, Math.min(5, Math.round(input.severity)))} из 5. Эталонное описание (только ориентир, не исчерпывающий ответ):\n${input.reference}\n\nОтвет пользователя:\n${input.answer}`;
}

/** Restores the exact learner text to the model's segment boundaries when their tokens align. */
export function alignPictureSegments(answer: string, segments: PictureSegment[]): PictureSegment[] {
  const answerTokens = [...answer.matchAll(/[\p{L}\p{N}]+|[^\p{L}\p{N}\s]+/gu)];
  const segmentTokenCounts = segments.map((segment) =>
    [...segment.text.matchAll(/[\p{L}\p{N}]+|[^\p{L}\p{N}\s]+/gu)].length,
  );
  const segmentTokens = segments.flatMap((segment) =>
    [...segment.text.matchAll(/[\p{L}\p{N}]+|[^\p{L}\p{N}\s]+/gu)].map(([token]) => token),
  );
  const sourceTokens = answerTokens.map(([token]) => token);
  const canAlign =
    sourceTokens.length > 0 &&
    sourceTokens.length === segmentTokens.length &&
    sourceTokens.every((token, index) => token === segmentTokens[index]);

  if (canAlign) {
    let tokenIndex = 0;
    return segments.map((segment, index) => {
      const count = segmentTokenCounts[index];
      const start = answerTokens[tokenIndex]?.index ?? 0;
      tokenIndex += count;
      const end = answerTokens[tokenIndex]?.index ?? answer.length;
      return { ...segment, text: answer.slice(start, end) };
    });
  }

  // Keep evaluation available when the model drops/reorders text, without inventing
  // corrections that cannot be mapped confidently to the learner's original answer.
  return [{
    text: answer,
    severity: 'neutral',
    note: 'Оценка приведена к исходному тексту ответа.',
  }];
}

/** Generates editable Russian metadata for one picture. All Gemini calls stay in this module. */
export async function generatePictureMetadata(dataUrl: string): Promise<PictureMetadata> {
  const stored = await readStored();
  if (!stored?.apiKey) throw new Error('MISSING_API_KEY');
  const profile = stored.profiles[AI_PROFILE_PICTURE_DESCRIPTION];
  if (!profile?.model) throw new Error('MISSING_MODEL');
  const match = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,(.+)$/.exec(dataUrl);
  if (!match) throw new Error('INVALID_IMAGE');
  const response = await callGemini({
    profile,
    apiKey: stored.apiKey,
    profileId: AI_PROFILE_PICTURE_DESCRIPTION,
    operation: 'picture-description',
    prompt: profile.prompt,
    timeout: PICTURE_GEMINI_TIMEOUT_MS,
    parts: [{ text: profile.prompt }, { inline_data: { mime_type: match[1], data: match[2] } }],
    schema: {
      type: 'OBJECT',
      properties: { title: { type: 'STRING' }, description: { type: 'STRING' } },
      required: ['title', 'description'],
    },
    maxOutputTokens: 4096,
    thinkingBudget: 256,
  });
  const text = await readGeminiText(response);
  const jsonText = text
    .replace(/^```json\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    const timing = getGeminiTiming(response);
    const error = new AIServiceError('INVALID_AI_RESPONSE', { model: profile.model, prompt: profile.prompt, response: text, queueWaitMs: timing.queueWaitMs });
    error.durationMs = timing.durationMs;
    throw error;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    const timing = getGeminiTiming(response);
    const error = new AIServiceError('INVALID_AI_RESPONSE', { model: profile.model, prompt: profile.prompt, response: text, queueWaitMs: timing.queueWaitMs });
    error.durationMs = timing.durationMs;
    throw error;
  }
  const result = parsed as Record<string, unknown>;
  if (
    typeof result.title !== 'string' ||
    typeof result.description !== 'string' ||
    !result.title.trim() ||
    !result.description.trim()
  ) {
    const timing = getGeminiTiming(response);
    const error = new AIServiceError('INVALID_AI_RESPONSE', { model: profile.model, prompt: profile.prompt, response: text, queueWaitMs: timing.queueWaitMs });
    error.durationMs = timing.durationMs;
    throw error;
  }
  const metadata = { title: result.title.trim().slice(0, 200), description: result.description.trim().slice(0, 5000) };
  await recordGeminiSuccess({
    operation: 'picture-description',
    profileId: AI_PROFILE_PICTURE_DESCRIPTION,
    model: profile.model,
    prompt: profile.prompt,
    responseText: text,
    responseStatus: response.status,
    ...getGeminiTiming(response),
  });
  return metadata;
}

export async function formatPictureAnswer(answer: string): Promise<string> {
  const stored = await readStored();
  const profile = stored?.profiles[AI_PROFILE_PICTURE_FORMAT];
  if (!stored?.apiKey) throw new Error('MISSING_API_KEY');
  if (!profile?.model) throw new Error('MISSING_MODEL');
  if (!answer.trim()) throw new Error('EMPTY_ANSWER');
  if (answer.length > MAX_PICTURE_ANSWER_LENGTH) throw new Error('ANSWER_TOO_LONG');
  const prompt = `${profile.prompt}\n\nТекст пользователя:\n${answer}`;
  const response = await callGemini({
    profile,
    apiKey: stored.apiKey,
    profileId: AI_PROFILE_PICTURE_FORMAT,
    operation: 'picture-format',
    prompt,
    timeout: PICTURE_GEMINI_TIMEOUT_MS,
    parts: [{ text: prompt }],
    maxOutputTokens: 2048,
    thinkingBudget: 128,
  });
  const text = await readGeminiText(response);
  const invalidResponse = () => {
    const timing = getGeminiTiming(response);
    const error = new AIServiceError('INVALID_AI_RESPONSE', { model: profile.model, prompt, response: text, queueWaitMs: timing.queueWaitMs });
    error.durationMs = timing.durationMs;
    return error;
  };
  if (!text.trim()) throw invalidResponse();
  const formatted = text
    .replace(/^```(?:text)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  if (formatted.length > MAX_PICTURE_ANSWER_LENGTH) throw invalidResponse();
  const sourceWords = answer.match(/[\p{L}\p{N}]+/gu) ?? [];
  const formattedWords = formatted.match(/[\p{L}\p{N}]+/gu) ?? [];
  const preservedAnswer =
    sourceWords.length !== formattedWords.length ||
    sourceWords.some((word, index) => word.toLowerCase() !== formattedWords[index].toLowerCase())
      ? answer
      : formatted;
  await recordGeminiSuccess({
    operation: 'picture-format',
    profileId: AI_PROFILE_PICTURE_FORMAT,
    model: profile.model,
    prompt,
    responseText: text,
    responseStatus: response.status,
    ...getGeminiTiming(response),
  });
  return preservedAnswer;
}

export async function checkPictureAnswer(input: {
  imageDataUrl: string;
  reference: string;
  answer: string;
  severity?: number;
}): Promise<PictureCheckResult> {
  const stored = await readStored();
  const profile = stored?.profiles[AI_PROFILE_PICTURE_CHECK];
  if (!stored?.apiKey) throw new Error('MISSING_API_KEY');
  if (!profile?.model) throw new Error('MISSING_MODEL');
  if (typeof input.answer !== 'string' || !input.answer.trim()) throw new Error('EMPTY_ANSWER');
  if (input.answer.length > MAX_PICTURE_ANSWER_LENGTH) throw new Error('ANSWER_TOO_LONG');
  const match = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,(.+)$/.exec(input.imageDataUrl);
  if (!match) throw new Error('INVALID_IMAGE');
  const prompt = buildPictureCheckPrompt({
    profilePrompt: profile.prompt,
    severity: input.severity || profile.severity || 3,
    reference: input.reference,
    answer: input.answer,
  });
  const response = await callGemini({
    profile,
    apiKey: stored.apiKey,
    profileId: AI_PROFILE_PICTURE_CHECK,
    operation: 'picture-check',
    prompt,
    timeout: PICTURE_GEMINI_TIMEOUT_MS,
    parts: [{ text: prompt }, { inline_data: { mime_type: match[1], data: match[2] } }],
    schema: {
      type: 'OBJECT',
      properties: {
        segments: { type: 'ARRAY', items: { type: 'OBJECT', properties: { text: { type: 'STRING' }, severity: { type: 'STRING', enum: ['neutral', 'good', 'style', 'error', 'lie'] }, note: { type: 'STRING' }, correction: { type: 'STRING' } }, required: ['text', 'severity'] } },
        report: { type: 'STRING' },
        categories: { type: 'OBJECT', properties: { content: { type: 'INTEGER' }, grammar: { type: 'INTEGER' }, vocabulary: { type: 'INTEGER' }, fluency: { type: 'INTEGER' } }, required: ['content', 'grammar', 'vocabulary', 'fluency'] },
        correctedText: { type: 'STRING' }, level: { type: 'STRING' }, usefulExpressions: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['segments', 'report', 'categories', 'correctedText', 'level', 'usefulExpressions'],
    },
    maxOutputTokens: 4096,
    thinkingBudget: 512,
    logContent: false,
  });
  const text = await readGeminiText(response);
  const timing = getGeminiTiming(response);
  const invalidResponse = () => {
    const error = new AIServiceError('INVALID_AI_RESPONSE', { model: profile.model, queueWaitMs: timing.queueWaitMs });
    error.durationMs = timing.durationMs;
    return error;
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      text
        .replace(/^```json\s*/i, '')
        .replace(/\s*```$/, '')
        .trim(),
    );
  } catch {
    throw invalidResponse();
  }
  if (typeof parsed !== 'object' || parsed === null) throw invalidResponse();
  const result = parsed as Record<string, unknown>;
  const rawSegments = Array.isArray(result.segments) ? result.segments : [];
  const segments = rawSegments.flatMap((segment) => {
    if (typeof segment !== 'object' || segment === null) return [];
    const item = segment as Record<string, unknown>;
    if (typeof item.text !== 'string' || !item.text.trim()) return [];
    const validSeverity = ['neutral', 'good', 'style', 'error', 'lie'].includes(String(item.severity));
    const severity = validSeverity ? item.severity as PictureCheckSeverity : 'neutral';
    return {
      text: item.text.slice(0, MAX_PICTURE_ANSWER_LENGTH),
      severity,
      ...(typeof item.note === 'string' && item.note.trim() ? { note: item.note.trim().slice(0, 500) } : {}),
      ...(typeof item.correction === 'string' && item.correction.trim() ? { correction: item.correction.trim().slice(0, 500) } : {}),
    };
  });
  const rawCategories = typeof result.categories === 'object' && result.categories !== null ? result.categories as Record<string, unknown> : {};
  const category = (key: string) => {
    const value = Number(rawCategories[key]);
    return Number.isFinite(value) ? Math.max(0, Math.min(25, Math.round(value))) : 0;
  };
  const categories = {
    content: category('content'),
    grammar: category('grammar'),
    vocabulary: category('vocabulary'),
    fluency: category('fluency'),
  };
  const score = categories.content + categories.grammar + categories.vocabulary + categories.fluency;
  const alignedSegments = alignPictureSegments(input.answer, segments);
  const correctedText = typeof result.correctedText === 'string' ? result.correctedText.trim().slice(0, MAX_PICTURE_ANSWER_LENGTH) : input.answer;
  const levelText = typeof result.level === 'string' ? result.level.trim().toUpperCase() : '';
  const level = /^(?:A1|A2|B1|B2|C1)$/.test(levelText) ? levelText : levelText.startsWith('A1') ? 'A1' : levelText.startsWith('A2') ? 'A2' : levelText.startsWith('B1') ? 'B1' : levelText.startsWith('B2') ? 'B2' : levelText.startsWith('C') ? 'C1' : categories.content + categories.grammar + categories.vocabulary + categories.fluency < 35 ? 'A2' : 'B1';
  const expressionItems = Array.isArray(result.usefulExpressions) ? result.usefulExpressions.slice(0, 5) : [];
  const usefulExpressions = expressionItems.flatMap((item) => {
    if (typeof item === 'string') return item.trim() ? [item.trim().slice(0, 300)] : [];
    const object = item as Record<string, unknown>;
    if (!object || typeof object !== 'object') return [];
    const german = typeof object.german === 'string' ? object.german.trim() : '';
    const russian = typeof object.russian === 'string' ? object.russian.trim() : '';
    const value = german && russian ? `${german} — ${russian}` : german || russian;
    return value ? [value.slice(0, 300)] : [];
  });
  const checked = {
    segments: alignedSegments,
    report: typeof result.report === 'string' ? result.report.trim().slice(0, 5000) : 'Проверка завершена. Посмотрите на отдельные замечания и исправления.',
    score,
    maxScore: 100 as const,
    categories,
    correctedText,
    level,
    usefulExpressions,
  };
  await recordGeminiSuccess({
    operation: 'picture-check',
    profileId: AI_PROFILE_PICTURE_CHECK,
    model: profile.model,
    prompt: '',
    responseText: '',
    responseStatus: response.status,
    ...timing,
  });
  return checked;
}
