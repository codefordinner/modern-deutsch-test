import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { FormEvent } from 'react';
import { getErrorMessage } from '../api/request';
import { useCategories, useWords } from './useDictionary';
import { useSRSProgress } from './useSRSProgress';
import { asBool, oneOf, usePersistentState } from './usePersistentState';
import { srsKeys } from '../utils/srs';
import { pickClosestAnswer } from '../utils/answerDiff';
import { answersMatch, cleanText, currentMatchOptions } from '../utils/answerMatch';
import { buildWordCards } from '../utils/wordCards';
import { buildHint } from '../utils/wordHint';
import type { DirectionMode } from '../utils/wordCards';
import type { Word, Feedback, AnswerCheck, WordDirection, WordFormType, SRSRecord } from '../types';
import { markSyncSettingsChanged } from '../utils/srsSync';
import { splitTranslations } from '../utils/translations';
import { germanVariants } from '../utils/germanVariants';

export type { DirectionMode } from '../utils/wordCards';

const ARTICLE_PREFIX = /^(der|die|das)\s+/i;

/** The German text the learner has to produce for this form of the word. */
function germanTarget(word: Word, formType: WordFormType): string {
  if (formType === 'plural' && word.plural) return word.plural;
  if (formType === 'feminine' && word.feminine) return word.feminine;
  return word.de;
}

/** Quiz settings are backed by the authenticated learner profile. */
interface WordsSettings {
  directionMode: DirectionMode;
  selectedCats: string[];
  requireArticle: boolean;
  enableBase: boolean;
  enablePlural: boolean;
  enableFeminine: boolean;
}

const DEFAULT_SETTINGS: WordsSettings = {
  directionMode: 'ru_to_de',
  selectedCats: ['all'],
  requireArticle: true,
  enableBase: true,
  enablePlural: false,
  enableFeminine: false,
};
const sanitizeDirection = oneOf<DirectionMode>(['ru_to_de', 'de_to_ru', 'mixed', 'de_to_ru_audio'], DEFAULT_SETTINGS.directionMode);

function sanitizeSettings(raw: unknown): WordsSettings {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const cats = Array.isArray(r.selectedCats) ? r.selectedCats.filter((c): c is string => typeof c === 'string') : null;
  return {
    directionMode: sanitizeDirection(r.directionMode),
    selectedCats: cats ?? DEFAULT_SETTINGS.selectedCats,
    requireArticle: asBool(r.requireArticle, DEFAULT_SETTINGS.requireArticle),
    enableBase: asBool(r.enableBase, DEFAULT_SETTINGS.enableBase),
    enablePlural: asBool(r.enablePlural, DEFAULT_SETTINGS.enablePlural),
    enableFeminine: asBool(r.enableFeminine, DEFAULT_SETTINGS.enableFeminine),
  };
}

/**
 * State and rules of the words trainer: loading the dictionary, the
 * quiz settings (persisted), building the pool of (word, direction, form) cards,
 * picking the next one (SRS-weighted) and checking an answer. `WordsTrainer` is
 * left with layout only.
 */
export function useWordsQuizEngine(onAnswer: (isCorrect: boolean) => void) {
  // ---- data (shared with the other trainers and the admin panel, see api/queryCache.ts) ----
  const wordsQuery = useWords();
  const categoriesQuery = useCategories();
  const { refetch: refetchWords } = wordsQuery;
  const { refetch: refetchCategories } = categoriesQuery;
  const { words } = wordsQuery;
  const { categories } = categoriesQuery;

  // ---- settings (survive reloads and later visits) ----
  const [settings, setSettings] = usePersistentState<WordsSettings>('words_settings', DEFAULT_SETTINGS, sanitizeSettings);
  const { directionMode, requireArticle, enableBase, enablePlural, enableFeminine } = settings;

  const patch = useCallback((p: Partial<WordsSettings>) => setSettings((prev) => ({ ...prev, ...p })), [setSettings]);
  const setDirectionMode = useCallback((v: DirectionMode) => patch({ directionMode: v }), [patch]);
  const setSelectedCats = useCallback((v: string[]) => { patch({ selectedCats: v }); markSyncSettingsChanged(); }, [patch]);
  const setRequireArticle = useCallback((v: boolean) => patch({ requireArticle: v }), [patch]);
  const setEnableBase = useCallback((v: boolean) => patch({ enableBase: v }), [patch]);
  const setEnablePlural = useCallback((v: boolean) => patch({ enablePlural: v }), [patch]);
  const setEnableFeminine = useCallback((v: boolean) => patch({ enableFeminine: v }), [patch]);

  // A saved selection may name categories that were deleted (or come from another server's backup):
  // ignore the vanished ones, and if nothing is left fall back to "all". An explicitly cleared list stays empty.
  const selectedCats = useMemo(() => {
    const saved = settings.selectedCats;
    if (saved.length === 0 || saved.includes('all') || categories.length === 0) return saved;
    const valid = saved.filter((id) => categories.some((c) => c.id === id));
    return valid.length > 0 ? valid : ['all'];
  }, [settings.selectedCats, categories]);

  const { useSRS, setUseSRS, srsMap, recordAnswer, resetSRS, pickCard } = useSRSProgress('words');

  // ---- current card ----
  const [currentWord, setCurrentWord] = useState<Word | null>(null);
  const [activeDirection, setActiveDirection] = useState<WordDirection>('ru_to_de');
  const [currentFormType, setCurrentFormType] = useState<WordFormType>('base');
  const [userInput, setUserInput] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  /** How many times "Подсказка" was pressed on the current card. */
  const [hintLevel, setHintLevel] = useState(0);
  const [emptySubmitCount, setEmptySubmitCount] = useState(0);
  const [selectedPool, setSelectedPool] = useState<ReturnType<typeof buildWordCards> | null>(null);
  const [cardRevision, setCardRevision] = useState(0);
  const audioRevealed = useRef(false);

  const failedQuery = [wordsQuery, categoriesQuery].find((q) => !q.hasData && q.error !== undefined);
  const loadError = failedQuery ? getErrorMessage(failedQuery.error, 'Не удалось загрузить слова') : null;
  const isLoading = !loadError && (wordsQuery.isLoading || categoriesQuery.isLoading);

  const reload = useCallback(() => {
    void refetchWords();
    void refetchCategories();
  }, [refetchWords, refetchCategories]);

  // Every card the trainer can ask with the current filters (also what the SRS screen counts).
  const cards = useMemo(
    () => buildWordCards(words, { directionMode, selectedCats, categories, enableBase, enablePlural, enableFeminine }),
    [words, directionMode, selectedCats, categories, enableBase, enablePlural, enableFeminine]
  );
  const poolKeys = useMemo(() => cards.map((c) => c.key), [cards]);
  // Words exist and a category is chosen, yet the form filters leave nothing to ask.
  const isPoolEmpty = !isLoading && !loadError && words.length > 0 && selectedCats.length > 0 && cards.length === 0;

  const nextWord = useCallback(() => {
    audioRevealed.current = false;
    setHintLevel(0);
    setEmptySubmitCount(0);
    const chosenCard = pickCard(cards, (c) => c.key);
    setSelectedPool(cards);
    if (!chosenCard) { setCurrentWord(null); return; }

    setCurrentWord(chosenCard.word);
    setCardRevision((revision) => revision + 1);
    setActiveDirection(chosenCard.direction);
    setCurrentFormType(chosenCard.formType);
    setUserInput('');
    setFeedback(null);
  }, [cards, pickCard]);

  // `nextWord` changes exactly when the dictionary, the filters or the SRS
  // switch change, so this re-deals a card whenever any of them does.
  useEffect(() => {
    if (words.length > 0) queueMicrotask(nextWord);
  }, [words.length, nextWord]);

  // ---- hint: article first (when the answer has one), then one more letter per press ----
  const hint = useMemo(() => {
    if (!currentWord) return buildHint('', 0);
    const target =
      activeDirection === 'ru_to_de'
        ? germanTarget(currentWord, currentFormType)
        : (splitTranslations(currentWord.ru)[0] ?? currentWord.ru);
    return buildHint(target, hintLevel);
  }, [currentWord, activeDirection, currentFormType, hintLevel]);

  const requestHint = useCallback(() => {
    if (feedback) return;
    setHintLevel((level) => Math.min(level + 1, hint.maxLevel));
  }, [feedback, hint.maxLevel]);

  const handleInputChange = useCallback((value: string) => {
    setUserInput(value);
    setEmptySubmitCount(0);
  }, []);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (feedback) { nextWord(); return; }
    if (audioRevealed.current) return;
    if (!currentWord) return;
    // Ignore the first empty check; a second consecutive one is an explicit wrong answer.
    const isEmpty = !cleanText(userInput);
    if (isEmpty && emptySubmitCount === 0) {
      setEmptySubmitCount(1);
      return;
    }
    setEmptySubmitCount(0);

    const expectedTarget = germanTarget(currentWord, currentFormType);

    // Case, stray/double spaces and Unicode form never matter; ae/oe/ue/ss for ä/ö/ü/ß is a user setting.
    let isCorrect: boolean;
    if (activeDirection === 'ru_to_de') {
      // Without the article requirement both "der Tisch" and "Tisch" are right.
      const targetVariants = germanVariants(expectedTarget);
      const withoutParenthetical = targetVariants.map((variant) => variant.replace(/\s*\([^)]*\)/g, '').trim());
      const accepted = [...targetVariants, ...withoutParenthetical];
      if (!requireArticle) accepted.push(...targetVariants.map((variant) => variant.replace(ARTICLE_PREFIX, '')));
      isCorrect = answersMatch(userInput, accepted, currentMatchOptions());
    } else {
      const translations = splitTranslations(currentWord.ru);
      isCorrect = answersMatch(userInput, [...translations, ...translations.map((variant) => variant.replace(/\s*\([^)]*\)/g, '').trim())], { foldYo: true });
    }

    if (!isCorrect || hintLevel === 0) {
      recordAnswer(srsKeys.word(currentWord.id, activeDirection, currentFormType), isCorrect);
    }

    // What to show as "Правильно" and what to compare the input against.
    let check: AnswerCheck;
    if (activeDirection === 'ru_to_de') {
      // With the article requirement off, the article is displayed but not
      // part of the comparison (the user wasn't asked to type it).
      const article = requireArticle ? undefined : expectedTarget.match(ARTICLE_PREFIX)?.[0];
      check = { user: userInput, expected: expectedTarget, isCorrect, neutralPrefix: article };
    } else {
      // Several translations may be accepted ("a, b / c") — diff against the
      // one the user came closest to and list the rest.
      const variants = splitTranslations(currentWord.ru);
      const closest = pickClosestAnswer(userInput, variants);
      check = {
        user: userInput,
        expected: closest || currentWord.ru,
        isCorrect,
        alternatives: variants.length > 1 ? variants : undefined,
      };
    }

    const hintSuffix = currentWord.hint ? ` (${currentWord.hint})` : '';
    setFeedback({
      isCorrect,
      message: `Отлично! ${expectedTarget} = ${currentWord.ru}${hintSuffix}`,
      checks: [check],
    });
    if (!isCorrect || hintLevel === 0) onAnswer(isCorrect);
  };

  const currentSrsItem: SRSRecord | undefined = currentWord
    ? srsMap[srsKeys.word(currentWord.id, activeDirection, currentFormType)]
    : undefined;
  const recordReveal = () => {
    if (!currentWord || activeDirection !== 'de_to_ru_audio' || feedback || audioRevealed.current) return;
    audioRevealed.current = true;
    recordAnswer(srsKeys.word(currentWord.id, activeDirection, currentFormType), false);
    onAnswer(false);
  };

  return {
    // data
    words, categories, isLoading, loadError, reload, isPoolEmpty,
    // settings
    directionMode, setDirectionMode,
    selectedCats, setSelectedCats,
    requireArticle, setRequireArticle,
    enableBase, setEnableBase,
    enablePlural, setEnablePlural,
    enableFeminine, setEnableFeminine,
    // SRS
    useSRS, setUseSRS, srsMap, resetSRS, poolKeys, recordReveal,
    // current card
    currentWord, activeDirection, currentFormType, currentSrsItem,
    userInput, setUserInput, handleInputChange, feedback,
    hint, requestHint, emptySubmitHint: emptySubmitCount > 0,
    nextWord, handleSubmit, selectionReady: selectedPool === cards, cardRevision,
  };
}
