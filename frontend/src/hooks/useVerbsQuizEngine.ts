import { useState, useEffect, useCallback, useMemo } from 'react';
import type { Dispatch, FormEvent, SetStateAction } from 'react';
import { getErrorMessage } from '../api/request';
import { useCategories, useVerbs } from './useDictionary';
import { oneOf, usePersistentState } from './usePersistentState';
import { useSRSProgress } from './useSRSProgress';
import { answersMatch, cleanText, currentMatchOptions } from '../utils/answerMatch';
import {
  buildVerbCards,
  filterVerbsByCategories,
  isCardInSelection,
  selectVerbCards,
  verbPracticeModeFromPrefs,
  verbPrefsFromPracticeMode,
} from '../utils/verbCards';
import type { PraesensSubMode, VerbCard, VerbPracticeMode, VerbQuizMode } from '../utils/verbCards';
import { buildPartizip2Options } from '../utils/verbQuiz';
import { praesensAnswers } from '../utils/verbConjugation';
import { markSyncSettingsChanged } from '../utils/srsSync';
import type { Feedback, SRSRecord } from '../types';

export type { PraesensSubMode, VerbPracticeMode, VerbQuizMode } from '../utils/verbCards';

const sanitizeMode = oneOf<VerbQuizMode>(['praesens', 'stammformen', 'multiple_choice', 'required_case'], 'stammformen');

const SUBMODE_STORAGE_KEY = 'verbs_praesens_submode';
const sanitizeSubMode = oneOf<PraesensSubMode>(['praesens', 'form_to_infinitive', 'both'], 'both');
const DEFAULT_CATEGORIES = ['all'];

/** Stored category selection: `['all']`, a list of ids, or `[]` (explicitly cleared). */
function sanitizeCategories(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((item): item is string => typeof item === 'string');
  return DEFAULT_CATEGORIES;
}

/**
 * State and rules of the verbs trainer: loading, choosing the next question,
 * checking answers and recording SRS progress. `VerbsTrainer` is left with
 * layout only.
 *
 * What can be asked is defined by the cards from `utils/verbCards.ts` (the SRS
 * screen counts the same cards). Each card has its own Leitner box: every verb
 * quiz mode, every Präsens pronoun and each direction (Спряжение vs
 * Форма → Инфинитив) is tracked separately, so mastering one form doesn't hide
 * the others.
 */
export function useVerbsQuizEngine(onAnswer: (ok: boolean) => void) {
  // The chosen quiz mode survives reloads and later visits.
  const [mode, setMode] = usePersistentState<VerbQuizMode>(
    'verbs_mode',
    'stammformen',
    sanitizeMode
  );
  const verbsQuery = useVerbs();
  const categoriesQuery = useCategories();
  const { refetch: refetchVerbs } = verbsQuery;
  const { refetch: refetchCategories } = categoriesQuery;
  const { verbs } = verbsQuery;
  const { categories } = categoriesQuery;
  const failedQuery = [verbsQuery, categoriesQuery].find((query) => !query.hasData && query.error !== undefined);
  const loadError = failedQuery ? getErrorMessage(failedQuery.error, 'Не удалось загрузить глаголы') : null;
  const isLoading = !loadError && (verbsQuery.isLoading || categoriesQuery.isLoading);

  const [currentCard, setCurrentCard] = useState<VerbCard | null>(null);
  const [praesensSubMode, setPraesensSubMode] = usePersistentState<PraesensSubMode>(SUBMODE_STORAGE_KEY, 'both', sanitizeSubMode);
  const [savedCats, setSavedCats] = usePersistentState<string[]>('verbs_category', DEFAULT_CATEGORIES, sanitizeCategories);
  const setSelectedCats = useCallback((value: string[]) => {
    setSavedCats(value);
    markSyncSettingsChanged();
  }, [setSavedCats]);
  // A saved category may have been deleted since: ignore vanished ids and fall
  // back to "all". An explicitly cleared list stays empty.
  const selectedCats = useMemo(() => {
    if (savedCats.length === 0 || savedCats.includes('all') || categories.length === 0) return savedCats;
    const valid = savedCats.filter((id) => categories.some((category) => category.id === id));
    return valid.length > 0 ? valid : ['all'];
  }, [savedCats, categories]);

  const [userInput, setUserInput] = useState('');
  const [emptySubmitCount, setEmptySubmitCount] = useState(0);
  const [praeteritumInput, setPraeteritumInput] = useState('');
  const [partizip2Input, setPartizip2Input] = useState('');
  const [hilfsverbInput, setHilfsverbInput] = useState('haben');
  const [requiredCaseInput, setRequiredCaseInput] = useState('');
  const [mcOptions, setMcOptions] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [selectedPool, setSelectedPool] = useState<VerbCard[] | null>(null);
  const { useSRS, setUseSRS, srsMap, recordAnswer, resetSRS, pickCard } = useSRSProgress('verbs');

  const reload = useCallback(() => {
    void refetchVerbs();
    void refetchCategories();
  }, [refetchVerbs, refetchCategories]);

  const modeChoice = verbPracticeModeFromPrefs(mode, praesensSubMode);
  const setModeChoice = useCallback((choice: VerbPracticeMode) => {
    const next = verbPrefsFromPracticeMode(choice, praesensSubMode);
    setMode(next.mode);
    setPraesensSubMode(next.praesensSubMode);
  }, [praesensSubMode, setMode, setPraesensSubMode]);

  const filteredVerbs = useMemo(() => filterVerbsByCategories(verbs, selectedCats, categories), [verbs, selectedCats, categories]);
  const allCards = useMemo(() => buildVerbCards(filteredVerbs), [filteredVerbs]);
  const poolKeys = useMemo(() => allCards.map((card) => card.key), [allCards]);
  const pool = useMemo(() => selectVerbCards(allCards, mode, praesensSubMode), [allCards, mode, praesensSubMode]);
  // Wrong options of the multiple-choice question are other verbs' real Partizip II forms.
  const partizip2Pool = useMemo(
    () => allCards.filter((c) => c.kind === 'multiple_choice').map((c) => c.verb),
    [allCards]
  );

  const nextQuestion = useCallback(() => {
    setUserInput('');
    setEmptySubmitCount(0);
    setPraeteritumInput('');
    setPartizip2Input('');
    setHilfsverbInput('haben');
    setRequiredCaseInput('');
    setFeedback(null);

    const chosen = pickCard(pool, (card) => card.key);
    setSelectedPool(pool);
    setCurrentCard(chosen ?? null);
    if (chosen?.kind === 'multiple_choice') setMcOptions(buildPartizip2Options(chosen.verb, partizip2Pool));
  }, [pool, pickCard, partizip2Pool]);

  // `nextQuestion` changes exactly when the verbs, the mode, the sub-mode or
  // the SRS switch change, so this re-deals a question whenever any of them does.
  useEffect(() => {
    if (verbs.length === 0) return;
    let active = true;
    queueMicrotask(() => {
      if (active) nextQuestion();
    });
    return () => { active = false; };
  }, [verbs.length, nextQuestion]);

  // Right after a mode or category switch the old card is still in state for
  // one render; never show it outside the current pool.
  const card = currentCard && pool.some((item) => item.key === currentCard.key)
    && isCardInSelection(currentCard.kind, mode, praesensSubMode)
    ? currentCard
    : null;
  const currentVerb = card?.verb ?? null;
  const isReverse = card !== null && card.kind.startsWith('infinitive_from_');

  const currentSrsItem: SRSRecord | undefined = card ? srsMap[card.key] : undefined;

  const recordResult = (ok: boolean) => {
    if (!card) return;
    recordAnswer(card.key, ok);
    onAnswer(ok);
  };

  const handlePraesensSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (feedback) { nextQuestion(); return; }
    if (!card || card.kind !== 'praesens') return;
    if (!cleanText(userInput) && emptySubmitCount === 0) {
      setEmptySubmitCount(1);
      return;
    }
    setEmptySubmitCount(0);
    const expected = card.form ?? '';
    const ok = answersMatch(userInput, praesensAnswers(card.pronoun!, expected), currentMatchOptions());
    setFeedback({
      isCorrect: ok,
      message: `Верно: ${card.pronoun} ${expected}`,
      checks: [{ user: userInput, expected, isCorrect: ok }],
    });
    recordResult(ok);
  };

  const handleFormToInfinitiveSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (feedback) { nextQuestion(); return; }
    if (!card || !isReverse) return;
    if (!cleanText(userInput) && emptySubmitCount === 0) {
      setEmptySubmitCount(1);
      return;
    }
    setEmptySubmitCount(0);
    const infinitive = card.verb.de.trim();
    const matchingInfinitives = pool
      .filter((candidate) => candidate.kind === card.kind
        && candidate.form === card.form
        && candidate.pronoun === card.pronoun)
      .map((candidate) => candidate.verb.de.trim());
    const acceptedInfinitives = matchingInfinitives.length > 0 ? matchingInfinitives : [infinitive];
    const ok = answersMatch(userInput, acceptedInfinitives, currentMatchOptions());
    // Präsens-sourced forms are shown with their pronoun (ich/du/...);
    // Präteritum and Partizip II are a single fixed form with no pronoun.
    const shownForm = card.kind === 'infinitive_from_praesens' ? `${card.pronoun} ${card.form}` : card.form;
    setFeedback({
      isCorrect: ok,
      message: `Верно: ${shownForm} → ${card.verb.de}`,
      checks: [{ user: userInput, expected: infinitive, isCorrect: ok, alternatives: acceptedInfinitives.filter((answer) => answer !== infinitive) }],
    });
    recordResult(ok);
  };

  const handleStammSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (feedback) { nextQuestion(); return; }
    if (!card || card.kind !== 'stammformen') return;
    if (!cleanText(praeteritumInput) && !cleanText(partizip2Input) && emptySubmitCount === 0) {
      setEmptySubmitCount(1);
      return;
    }
    setEmptySubmitCount(0);
    const verb = card.verb;
    const options = currentMatchOptions();
    const expectedHilfsverb = verb.hilfsverb ?? '';
    const okPr = answersMatch(praeteritumInput, verb.praeteritum || '', options);
    const okP2 = answersMatch(partizip2Input, verb.partizip2 || '', options);
    const okH = answersMatch(hilfsverbInput, expectedHilfsverb);
    const ok = okPr && okP2 && okH;
    setFeedback({
      isCorrect: ok,
      message: `${verb.de} – ${verb.praeteritum || '—'} – ${verb.partizip2 || '—'} (${expectedHilfsverb || 'Hilfsverb не указан'})`,
      // All three fields are listed: the wrong ones as "Вы ввели / Правильно", the right ones as a single ✓ line.
      checks: [
        { label: 'Präteritum', user: praeteritumInput, expected: verb.praeteritum || '', isCorrect: okPr },
        { label: 'Partizip II', user: partizip2Input, expected: verb.partizip2 || '', isCorrect: okP2 },
        { label: 'Hilfsverb', user: hilfsverbInput, expected: expectedHilfsverb || '', isCorrect: okH, userLabel: 'Вы выбрали' },
      ],
    });
    recordResult(ok);
  };

  const handleSelectOption = (option: string) => {
    if (!card || card.kind !== 'multiple_choice') return;
    const ok = option === card.verb.partizip2?.trim();
    setFeedback({ isCorrect: ok, message: `${card.verb.de} -> Partizip II: ${card.verb.partizip2}` });
    recordResult(ok);
  };

  const handleCaseSelect = (selectedCase: string) => {
    if (feedback) return;
    if (!card || card.kind !== 'required_case') return;
    const labels: Record<string, string> = { nominativ: 'Nominativ', akkusativ: 'Akkusativ', dativ: 'Dativ', genitiv: 'Genitiv' };
    const questions: Record<string, string> = { nominativ: 'кто? что?', akkusativ: 'кого? что?', dativ: 'кому? чему?', genitiv: 'кого? чего?' };
    const model = card.verb.caseModels?.find((item) => item.id === card.caseModelId);
    const complement = model?.complements.find((item) => item.id === card.complementId);
    const expected = complement?.grammaticalCase ?? card.verb.requiredCase;
    if (!expected) return;
    const ok = selectedCase === expected;
    setRequiredCaseInput(selectedCase);
    const expectedWithQuestions = `${labels[expected]} — вопросы: ${questions[expected]}`;
    setFeedback({ isCorrect: ok, message: `${model?.construction ?? card.verb.de} → ${expectedWithQuestions}`, checks: [{ user: labels[selectedCase], expected: expectedWithQuestions, isCorrect: ok, label: 'case', kind: 'case' }] });
    recordResult(ok);
  };

  const isPoolEmpty = !isLoading && !loadError && verbs.length > 0 && selectedCats.length > 0 && pool.length === 0;
  const handleUserInputChange: Dispatch<SetStateAction<string>> = (value) => {
    setUserInput(typeof value === 'function' ? value(userInput) : value);
    setEmptySubmitCount(0);
  };
  const handlePraeteritumChange = (value: string) => {
    setPraeteritumInput(value);
    setEmptySubmitCount(0);
  };
  const handlePartizip2Change = (value: string) => {
    setPartizip2Input(value);
    setEmptySubmitCount(0);
  };
  const handleHilfsverbChange = (value: string) => {
    setHilfsverbInput(value);
    setEmptySubmitCount(0);
  };

  return {
    // data
    verbs, categories, selectedCats, setSelectedCats, selectedVerbCount: filteredVerbs.length,
    isLoading, loadError, reload, isPoolEmpty, selectionReady: selectedPool === pool,
    // mode
    modeChoice, setModeChoice,
    // SRS
    useSRS, setUseSRS, srsMap, poolKeys, resetSRS,
    // current question
    currentVerb,
    currentCaseModel: card?.kind === 'required_case' ? card.verb.caseModels?.find((item) => item.id === card.caseModelId) : undefined,
    currentCaseComplement: card?.kind === 'required_case' ? card.verb.caseModels?.find((item) => item.id === card.caseModelId)?.complements.find((item) => item.id === card.complementId) : undefined,
    currentPronoun: card?.pronoun ?? '',
    currentPraesensType: (card?.kind === 'praesens' ? 'praesens' : 'form_to_infinitive') as 'praesens' | 'form_to_infinitive',
    currentFormText: isReverse ? (card.form ?? '') : '',
    expectedPraesens: card?.kind === 'praesens' ? (card.form ?? '') : '',
    mcOptions,
    currentSrsItem,
    // inputs
    userInput, setUserInput: handleUserInputChange,
    praeteritumInput, setPraeteritumInput: handlePraeteritumChange,
    partizip2Input, setPartizip2Input: handlePartizip2Change,
    hilfsverbInput, setHilfsverbInput: handleHilfsverbChange,
    requiredCaseInput, setRequiredCaseInput,
    feedback, emptySubmitHint: emptySubmitCount > 0,
    // actions
    nextQuestion, handlePraesensSubmit, handleFormToInfinitiveSubmit, handleStammSubmit, handleSelectOption, handleCaseSelect,
  };
}
