import {
  AI_PROFILE_PICTURE_CHECK,
  AI_PROFILE_PICTURE_DESCRIPTION,
  AI_PROFILE_PICTURE_FORMAT,
  MAX_PICTURE_ANSWER_LENGTH,
  readStored,
} from '../aiSettings';
import type { PictureCheckResult, PictureCheckSeverity, PictureMetadata } from '../aiSettings';
import { callGemini, readGeminiText, recordGeminiSuccess } from './gemini';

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
  const startedAt = Date.now();
  const response = await callGemini({
    profile,
    apiKey: stored.apiKey,
    profileId: AI_PROFILE_PICTURE_DESCRIPTION,
    operation: 'picture-description',
    prompt: profile.prompt,
    timeout: 120_000,
    parts: [{ text: profile.prompt }, { inline_data: { mime_type: match[1], data: match[2] } }],
    schema: {
      type: 'OBJECT',
      properties: { title: { type: 'STRING' }, description: { type: 'STRING' } },
      required: ['title', 'description'],
    },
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
    throw new Error('INVALID_AI_RESPONSE');
  }
  if (typeof parsed !== 'object' || parsed === null) throw new Error('INVALID_AI_RESPONSE');
  const result = parsed as Record<string, unknown>;
  if (
    typeof result.title !== 'string' ||
    typeof result.description !== 'string' ||
    !result.title.trim() ||
    !result.description.trim()
  )
    throw new Error('INVALID_AI_RESPONSE');
  const metadata = { title: result.title.trim().slice(0, 200), description: result.description.trim().slice(0, 5000) };
  await recordGeminiSuccess({
    operation: 'picture-description',
    profileId: AI_PROFILE_PICTURE_DESCRIPTION,
    model: profile.model,
    prompt: profile.prompt,
    responseText: text,
    responseStatus: response.status,
    durationMs: Date.now() - startedAt,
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
  const startedAt = Date.now();
  const response = await callGemini({
    profile,
    apiKey: stored.apiKey,
    profileId: AI_PROFILE_PICTURE_FORMAT,
    operation: 'picture-format',
    prompt,
    timeout: 240_000,
    parts: [{ text: prompt }],
  });
  const text = await readGeminiText(response);
  if (!text.trim()) throw new Error('INVALID_AI_RESPONSE');
  const formatted = text
    .replace(/^```(?:text)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  if (formatted.length > MAX_PICTURE_ANSWER_LENGTH) throw new Error('INVALID_AI_RESPONSE');
  const sourceWords = answer.match(/[\p{L}\p{N}]+/gu) ?? [];
  const formattedWords = formatted.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (
    sourceWords.length !== formattedWords.length ||
    sourceWords.some((word, index) => word !== formattedWords[index])
  )
    throw new Error('INVALID_AI_RESPONSE');
  await recordGeminiSuccess({
    operation: 'picture-format',
    profileId: AI_PROFILE_PICTURE_FORMAT,
    model: profile.model,
    prompt,
    responseText: text,
    responseStatus: response.status,
    durationMs: Date.now() - startedAt,
  });
  return formatted;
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
  const startedAt = Date.now();
  const response = await callGemini({
    profile,
    apiKey: stored.apiKey,
    profileId: AI_PROFILE_PICTURE_CHECK,
    operation: 'picture-check',
    prompt,
    timeout: 240_000,
    parts: [{ text: prompt }, { inline_data: { mime_type: match[1], data: match[2] } }],
    json: true,
  });
  const text = await readGeminiText(response);
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      text
        .replace(/^```json\s*/i, '')
        .replace(/\s*```$/, '')
        .trim(),
    );
  } catch {
    throw new Error('INVALID_AI_RESPONSE');
  }
  if (typeof parsed !== 'object' || parsed === null) throw new Error('INVALID_AI_RESPONSE');
  const result = parsed as Record<string, unknown>;
  if (
    !Array.isArray(result.segments) ||
    typeof result.report !== 'string' ||
    result.report.length > 5_000
  )
    throw new Error('INVALID_AI_RESPONSE');
  const segments = result.segments.map((segment) => {
    if (typeof segment !== 'object' || segment === null) throw new Error('INVALID_AI_RESPONSE');
    const item = segment as Record<string, unknown>;
    const severity = item.severity;
    if (
      typeof item.text !== 'string' ||
      !item.text ||
      !['neutral', 'good', 'style', 'error', 'lie'].includes(String(severity))
    )
      throw new Error('INVALID_AI_RESPONSE');
    if (item.note !== undefined && (typeof item.note !== 'string' || item.note.length > 500))
      throw new Error('INVALID_AI_RESPONSE');
    if (['style', 'error', 'lie'].includes(String(severity)) && (typeof item.note !== 'string' || !item.note.trim()))
      throw new Error('INVALID_AI_RESPONSE');
    if (
      item.correction !== undefined &&
      (typeof item.correction !== 'string' || !item.correction.trim() || item.correction.length > 500)
    )
      throw new Error('INVALID_AI_RESPONSE');
    return {
      text: item.text,
      severity: severity as PictureCheckSeverity,
      ...(typeof item.note === 'string' ? { note: item.note } : {}),
      ...(typeof item.correction === 'string' ? { correction: item.correction.trim() } : {}),
    };
  });
  if (typeof result.categories !== 'object' || result.categories === null)
    throw new Error('INVALID_AI_RESPONSE');
  const rawCategories = result.categories as Record<string, unknown>;
  const category = (key: string) => {
    const value = rawCategories[key];
    if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 25)
      throw new Error('INVALID_AI_RESPONSE');
    return Number(value);
  };
  const categories = {
    content: category('content'),
    grammar: category('grammar'),
    vocabulary: category('vocabulary'),
    fluency: category('fluency'),
  };
  const score = categories.content + categories.grammar + categories.vocabulary + categories.fluency;
  const alignedSegments = alignPictureSegments(input.answer, segments);
  if (typeof result.correctedText !== 'string' || result.correctedText.length > MAX_PICTURE_ANSWER_LENGTH)
    throw new Error('INVALID_AI_RESPONSE');
  if (typeof result.level !== 'string' || !/^(?:A[12]|B[12]|C1)$/.test(result.level))
    throw new Error('INVALID_AI_RESPONSE');
  if (
    !Array.isArray(result.usefulExpressions) ||
    result.usefulExpressions.length > 5 ||
    result.usefulExpressions.some(
      (item) => typeof item !== 'string' && (typeof item !== 'object' || item === null),
    )
  )
    throw new Error('INVALID_AI_RESPONSE');
  const usefulExpressions = result.usefulExpressions.map((item) => {
    if (typeof item === 'string') return item.trim().slice(0, 300);
    const object = item as Record<string, unknown>;
    const german = typeof object.german === 'string' ? object.german.trim() : '';
    const russian = typeof object.russian === 'string' ? object.russian.trim() : '';
    const value = german && russian ? `${german} — ${russian}` : german || russian;
    if (!value) throw new Error('INVALID_AI_RESPONSE');
    return value.slice(0, 300);
  });
  const checked = {
    segments: alignedSegments,
    report: result.report,
    score,
    maxScore: 100 as const,
    categories,
    correctedText: result.correctedText,
    level: result.level,
    usefulExpressions,
  };
  await recordGeminiSuccess({
    operation: 'picture-check',
    profileId: AI_PROFILE_PICTURE_CHECK,
    model: profile.model,
    prompt,
    responseText: text,
    responseStatus: response.status,
    durationMs: Date.now() - startedAt,
  });
  return checked;
}
