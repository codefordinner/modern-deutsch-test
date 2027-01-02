import { z } from 'zod';

export const MAX_PASSAGE_LENGTH = 10_000;
export const MAX_LISTENING_QUESTIONS = 30;
export const MAX_SEGMENT_LENGTH = 200;

const questionSchema = z.object({
  id: z.string().min(1).max(100).optional(),
  prompt: z.string().trim().min(1).max(500),
  options: z.array(z.string().trim().min(1).max(300)).length(4),
  answer: z.number().int().min(0).max(3),
}).refine((value) => new Set(value.options.map((option) => option.toLocaleLowerCase('de'))).size === 4, {
  message: 'Варианты ответа не должны повторяться',
}).refine((value) => !/[\u0400-\u04ff]/u.test(`${value.prompt} ${value.options.join(' ')}`), {
  message: 'Вопрос и ответы должны быть на немецком',
});

export const passageSchema = z.object({
  title: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(MAX_PASSAGE_LENGTH),
  level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1']),
  isActive: z.boolean(),
  questions: z.array(questionSchema).min(1).max(MAX_LISTENING_QUESTIONS),
}).refine((value) => new Set(value.questions.flatMap((question) => question.id ? [question.id] : [])).size ===
  value.questions.filter((question) => question.id).length, { message: 'ID вопросов не должны повторяться' })
  .refine((value) => value.text.trim().split(/\s+/u).every((token) => token.length <= MAX_SEGMENT_LENGTH), {
    message: 'Слишком длинное слово для озвучки',
  });

/** Keep sentences intact when possible, splitting oversized ones only between words. */
export function splitListeningText(text: string): string[] {
  const sentences = text.trim().split(/(?<=[.!?]["“”»«')\]]*)\s+/u);
  const chunks: string[] = [];
  function append(part: string) {
    const last = chunks.at(-1);
    if (last && last.length + 1 + part.length <= MAX_SEGMENT_LENGTH)
      chunks[chunks.length - 1] = `${last} ${part}`;
    else chunks.push(part);
  }
  for (const sentence of sentences) {
    let current = '';
    for (const token of sentence.trim().split(/\s+/u)) {
      if (!token) continue;
      if (token.length > MAX_SEGMENT_LENGTH) throw new Error('SEGMENT_TOO_LONG');
      if (current && `${current} ${token}`.length > MAX_SEGMENT_LENGTH) {
        append(current);
        current = '';
      }
      current = current ? `${current} ${token}` : token;
    }
    if (current) append(current);
  }
  return chunks;
}

/** Adjacent fragments cannot fit in 200 characters, so 10,000 characters
 * yield at most 99 fragments and 25 requests, even for awkward word lengths. */
export function listeningAudioSegments(text: string): string[][] {
  const fragments = splitListeningText(text);
  const segments: string[][] = [];
  const perRequest = 4;
  for (let i = 0; i < fragments.length; i += perRequest) {
    segments.push(fragments.slice(i, i + perRequest));
  }
  return segments;
}

export function parseQuestionOptions(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) && parsed.length === 4 && parsed.every((option) => typeof option === 'string')
      ? parsed : [];
  } catch { return []; }
}
