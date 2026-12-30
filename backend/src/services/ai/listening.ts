import { AI_PROFILE_LISTENING_QUESTIONS, AI_PROFILE_LISTENING_TEXT, readStored } from '../aiSettings';
import { AIServiceError, recordAIError } from '../aiErrorLog';
import { MAX_LISTENING_QUESTIONS, MAX_PASSAGE_LENGTH, passageSchema, splitListeningText } from '../listening';
import { callGemini, getGeminiTiming, readGeminiText, recordGeminiSuccess } from './gemini';

async function generate(profileId: typeof AI_PROFILE_LISTENING_TEXT | typeof AI_PROFILE_LISTENING_QUESTIONS,
  operation: string, context: string, schema: Record<string, unknown>, maxOutputTokens: number): Promise<unknown> {
  try {
    const stored = await readStored();
    if (!stored?.apiKey) throw new Error('MISSING_API_KEY');
    const profile = stored.profiles[profileId];
    if (!profile?.model) throw new Error('MISSING_MODEL');
    const prompt = `${profile.prompt}\n\n${context}`;
    const response = await callGemini({
      apiKey: stored.apiKey, profile, profileId, operation, prompt, parts: [{ text: prompt }],
      schema, maxOutputTokens, timeout: 720_000,
    });
    const text = await readGeminiText(response);
    let result: unknown;
    try { result = JSON.parse(text.replace(/^```json\s*/i, '').replace(/\s*```$/u, '').trim()); }
    catch {
      const timing = getGeminiTiming(response);
      throw new AIServiceError('INVALID_AI_RESPONSE', { model: profile.model, prompt, response: text, queueWaitMs: timing.queueWaitMs });
    }
    await recordGeminiSuccess({
      operation, profileId, model: profile.model, prompt, responseText: text,
      responseStatus: response.status, ...getGeminiTiming(response),
    });
    return result;
  } catch (error) {
    await recordAIError({ operation, profileId, error }).catch(() => undefined);
    throw error;
  }
}

const questionShape = {
  type: 'OBJECT', properties: {
    prompt: { type: 'STRING' },
    options: { type: 'ARRAY', items: { type: 'STRING' } },
    answer: { type: 'INTEGER' },
  }, required: ['prompt', 'options', 'answer'],
};

export async function generateListeningText(topic: string, level: string) {
  const result = await generate(AI_PROFILE_LISTENING_TEXT, 'listening-text',
    `Тема: ${topic}\nУровень: ${level}`, {
      type: 'OBJECT', properties: {
        title: { type: 'STRING' }, text: { type: 'STRING' },
      }, required: ['title', 'text'],
    }, 8192);
  if (!result || typeof result !== 'object') throw new Error('INVALID_AI_RESPONSE');
  const data = result as Record<string, unknown>;
  if (typeof data.title !== 'string' || !data.title.trim() || data.title.length > 200 ||
      typeof data.text !== 'string' || !data.text.trim() || data.text.length > MAX_PASSAGE_LENGTH)
    throw new Error('INVALID_AI_RESPONSE');
  try { splitListeningText(data.text); } catch { throw new Error('INVALID_AI_RESPONSE'); }
  return { title: data.title.trim(), text: data.text.trim(), level };
}

export async function generateListeningQuestions(text: string, count: number) {
  const result = await generate(AI_PROFILE_LISTENING_QUESTIONS, 'listening-questions',
    `Создай ровно ${count} вопросов по следующему немецкому тексту. Используй только сведения из текста. ВАЖНО: и каждый вопрос (prompt), и все варианты ответа (options) должны быть написаны на НЕМЕЦКОМ языке, даже если настройки профиля требуют другого языка.\n\n${text}`,
    { type: 'OBJECT', properties: {
      questions: { type: 'ARRAY', items: questionShape },
    }, required: ['questions'] }, Math.min(16384, 1500 + count * 450));
  if (!result || typeof result !== 'object') throw new Error('INVALID_AI_RESPONSE');
  const questions = (result as { questions?: unknown }).questions;
  if (!Array.isArray(questions) || questions.length !== count || count > MAX_LISTENING_QUESTIONS ||
    !passageSchema.shape.questions.safeParse(questions).success ||
    questions.some((question) => /[\u0400-\u04ff]/u.test(
      `${question.prompt} ${question.options.join(' ')}`)))
    throw new Error('INVALID_AI_RESPONSE');
  return questions;
}
