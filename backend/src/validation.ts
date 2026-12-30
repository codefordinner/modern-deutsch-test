import { z } from 'zod';
import { PARTS_OF_SPEECH, REQUIRED_CASES, findCaseTarget } from '@sprachfunke/shared';

/** Shared zod schemas for request bodies (see middleware/validate.ts). */

const nullableString = z.string().trim().max(2000).nullable().optional();
const emptyableString = z.string().trim().max(2000).optional();
// `normalizeWordBody` (middleware) rewrites legacy 'ist'/'hat' to 'sein'/'haben'
// before validation, so only the canonical values (plus '' for "clear") are legal here.
const hilfsverbSchema = z.union([z.literal('haben'), z.literal('sein'), z.literal('')]).nullable().optional();
const requiredCaseSchema = z.union([
  z.enum(REQUIRED_CASES), z.literal(''), z.null(),
]).optional();
export const partizip2DistractorsSchema = z.array(z.string().trim().min(1).max(100)).max(10)
  .refine((forms) => new Set(forms.map((form) => form.toLocaleLowerCase('de'))).size === forms.length, {
    message: 'Неверные формы Partizip II не должны повторяться',
  }).optional();

export function conflictsWithPartizip2(correct: string | null | undefined, distractors: readonly string[]): boolean {
  return Boolean(correct && distractors.some((form) => form.toLocaleLowerCase('de') === correct.trim().toLocaleLowerCase('de')));
}
const verbCaseModelSchema = z.object({
  id: z.string().trim().min(1).max(100),
  construction: z.string().trim().min(1).max(500),
  exampleDe: z.string().trim().min(1).max(2000),
  exampleRu: z.string().trim().min(1).max(2000),
  complements: z.array(z.object({
    id: z.string().trim().min(1).max(100),
    target: z.string().trim().min(1).max(200),
    grammaticalCase: z.enum(REQUIRED_CASES),
    preposition: z.string().trim().max(100).nullable().optional(),
  }).strict()).min(1).max(10),
}).strict().superRefine((model, context) => {
  model.complements.forEach((complement, index) => {
    if (!findCaseTarget(model.exampleDe, complement.target)) {
      context.addIssue({
        code: 'custom',
        path: ['complements', index, 'target'],
        message: 'Дополнение должно встречаться в немецком примере как отдельное слово или фраза',
      });
    }
  });
});
export const caseModelsSchema = z.array(verbCaseModelSchema).max(50).optional();

// A word's text fields are all optional strings; the API normalises '' to null.
export const wordFieldsSchema = {
  de: z.string().trim().min(1, 'немецкое слово не может быть пустым').max(500),
  ru: z.string().trim().min(1, 'перевод не может быть пустым').max(2000),
  hint: nullableString,
  exampleDe: nullableString,
  exampleRu: nullableString,
  plural: nullableString,
  feminine: nullableString,
  praeteritum: nullableString,
  partizip2: nullableString,
  partizip2Distractors: partizip2DistractorsSchema,
  hilfsverb: hilfsverbSchema,
  praesensIch: nullableString,
  praesensDu: nullableString,
  praesensErSieEs: nullableString,
  praesensWir: nullableString,
  praesensIhr: nullableString,
  praesensSie: nullableString,
  requiredCase: requiredCaseSchema,
  caseModels: caseModelsSchema,
};

// `partOfSpeech` accepts the five known values plus null/'' for "auto".
export const partOfSpeechSchema = z
  .union([z.enum(PARTS_OF_SPEECH), z.literal(''), z.null()])
  .optional();

const categoryIdsSchema = z.array(z.string().min(1)).min(1, 'нужна хотя бы одна категория').optional();
const categoryIdSchema = z.string().min(1).optional();

export const createWordSchema = z.object({
  de: wordFieldsSchema.de,
  ru: wordFieldsSchema.ru,
  hint: wordFieldsSchema.hint,
  exampleDe: wordFieldsSchema.exampleDe,
  exampleRu: wordFieldsSchema.exampleRu,
  partOfSpeech: partOfSpeechSchema,
  plural: wordFieldsSchema.plural,
  feminine: wordFieldsSchema.feminine,
  praeteritum: wordFieldsSchema.praeteritum,
  partizip2: wordFieldsSchema.partizip2,
  partizip2Distractors: wordFieldsSchema.partizip2Distractors,
  hilfsverb: wordFieldsSchema.hilfsverb,
  praesensIch: wordFieldsSchema.praesensIch,
  praesensDu: wordFieldsSchema.praesensDu,
  praesensErSieEs: wordFieldsSchema.praesensErSieEs,
  praesensWir: wordFieldsSchema.praesensWir,
  praesensIhr: wordFieldsSchema.praesensIhr,
  praesensSie: wordFieldsSchema.praesensSie,
  requiredCase: wordFieldsSchema.requiredCase,
  caseModels: wordFieldsSchema.caseModels,
  categoryIds: categoryIdsSchema,
  categoryId: categoryIdSchema,
});

// PUT may omit any field to leave it unchanged, so everything is optional.
// `ru` is a required DB column, so when present it must be a non-empty string.
export const updateWordSchema = z.object({
  de: z.string().trim().min(1, 'немецкое слово не может быть пустым').max(500).optional(),
  ru: z.string().trim().min(1, 'перевод не может быть пустым').max(2000).optional(),
  hint: nullableString,
  exampleDe: nullableString,
  exampleRu: nullableString,
  partOfSpeech: partOfSpeechSchema,
  plural: nullableString,
  feminine: nullableString,
  praeteritum: nullableString,
  partizip2: nullableString,
  partizip2Distractors: partizip2DistractorsSchema,
  hilfsverb: hilfsverbSchema,
  praesensIch: nullableString,
  praesensDu: nullableString,
  praesensErSieEs: nullableString,
  praesensWir: nullableString,
  praesensIhr: nullableString,
  praesensSie: nullableString,
  requiredCase: requiredCaseSchema,
  caseModels: caseModelsSchema,
  categoryIds: categoryIdsSchema,
  categoryId: categoryIdSchema,
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'название категории не может быть пустым').max(200),
  icon: z.string().max(20).optional(),
  color: z.string().max(30).optional(),
  isBuiltin: z.boolean().optional(),
  parentId: z.string().min(1).nullable().optional(),
});

export const updateCategorySchema = z.object({
  name: z.string().trim().min(1, 'название категории не может быть пустым').max(200).optional(),
  icon: z.string().max(20).optional(),
  color: z.string().max(30).optional(),
  parentId: z.string().min(1).nullable().optional(),
});

export type CreateWordBody = z.infer<typeof createWordSchema>;
export type UpdateWordBody = z.infer<typeof updateWordSchema>;
export type CreateCategoryBody = z.infer<typeof createCategorySchema>;
export type UpdateCategoryBody = z.infer<typeof updateCategorySchema>;
