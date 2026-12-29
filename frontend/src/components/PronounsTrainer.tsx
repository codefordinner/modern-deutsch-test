import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Sliders } from 'lucide-react';
import { usePersistentState } from '../hooks/usePersistentState';
import { useSRSProgress } from '../hooks/useSRSProgress';
import { nextPronounCard, PRONOUN_CASE_GUIDANCE, PRONOUN_CASE_LABELS, pronounAnswerMatches, pronounCardsFor } from '../utils/pronouns';
import type { PronounCaseMode } from '../utils/pronouns';
import { useEnterToContinue } from '../hooks/useEnterToContinue';
import { ModeSwitch } from './ModeSwitch';
import { ToolbarButton } from './ToolbarButton';
import { Modal } from './Modal';
import { SRSIdleCard } from './srs/SRSIdleCard';
import { SRSSettingsSection } from './srs/SRSSettingsSection';
import { ModeUISettings } from './ModeUISettings';
import { EmptySubmitHint, FeedbackSlot } from './FeedbackBox';
import type { Feedback } from '../types';
import { useUISettings } from '../hooks/useUISettings';

const CASE_OPTIONS = [
  { value: 'mixed', label: 'Все падежи', short: 'Все' },
  { value: 'nominativ', label: 'Nominativ' },
  { value: 'akkusativ', label: 'Akkusativ' },
  { value: 'dativ', label: 'Dativ' },
  { value: 'genitiv', label: 'Genitiv' },
] as const;

const isCaseMode = (value: unknown): value is PronounCaseMode =>
  value === 'mixed' || value === 'nominativ' || value === 'akkusativ' || value === 'dativ' || value === 'genitiv';

export function PronounsTrainer({ onAnswer }: { onAnswer: (isCorrect: boolean) => void }) {
  const [caseMode, setCaseMode] = usePersistentState<PronounCaseMode>('pronouns_case_mode', 'mixed', (value) =>
    isCaseMode(value) ? value : 'mixed',
  );
  const { useSRS, setUseSRS, srsMap, recordAnswer, resetSRS, pickCard } = useSRSProgress('pronouns');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [current, setCurrent] = useState(() => nextPronounCard(pronounCardsFor(caseMode)));
  const [answer, setAnswer] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [emptySubmitCount, setEmptySubmitCount] = useState(0);
  const answerInputRef = useRef<HTMLInputElement>(null);
  const [uiSettings] = useUISettings();

  const cards = useMemo(() => pronounCardsFor(caseMode), [caseMode]);
  const cardKeys = useMemo(() => cards.map((card) => card.key), [cards]);
  const nextCard = useCallback(() => {
    const next = pickCard(cards, (item) => item.key);
    setCurrent(next);
    setAnswer('');
    setFeedback(null);
    setEmptySubmitCount(0);
  }, [cards, pickCard]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const next = pickCard(cards, (item) => item.key);
      setCurrent(next);
      setAnswer('');
      setFeedback(null);
      setEmptySubmitCount(0);
    });
    return () => { active = false; };
  }, [cards, pickCard]);

  useEffect(() => {
    if (current && feedback === null && uiSettings.autoFocus) answerInputRef.current?.focus();
  }, [current, feedback, uiSettings.autoFocus]);

  const submitAnswer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!current || feedback) return;
    if (!answer.trim() && emptySubmitCount === 0) {
      setEmptySubmitCount(1);
      return;
    }

    const isCorrect = !!answer.trim() && pronounAnswerMatches(current, answer);
    setEmptySubmitCount(0);
    setFeedback({
      isCorrect,
      message: `${current.answer} — правильная форма для «${current.hint}».`,
      checks: [{ user: answer, expected: current.answer, isCorrect, caseSensitive: current.key.endsWith(':Sie') }],
    });
    recordAnswer(current.key, isCorrect);
    onAnswer(isCorrect);
  };
  const handleInputChange = (value: string) => {
    setAnswer(value);
    setEmptySubmitCount(0);
  };
  useEnterToContinue(feedback !== null, nextCard);

  const caseLabel = current ? PRONOUN_CASE_LABELS[current.case] : '';
  const caseGuidance = current ? PRONOUN_CASE_GUIDANCE[current.case] : null;

  return (
    <>
      <div className="trainer-toolbar">
        <ModeSwitch options={CASE_OPTIONS} value={caseMode} onChange={setCaseMode} ariaLabel="Выберите падеж" />
        <ToolbarButton icon={<Sliders size={16} />} label="Настройки" onClick={() => setIsSettingsOpen(true)} />
      </div>

      {useSRS && !current ? (
        <SRSIdleCard exhausted />
      ) : (
        <section className="pronouns-practice" aria-labelledby="pronouns-prompt">
          <div className="question-card pronouns-question-card">
            {current && (
              <>
                <div className="question-header">
                  <span className="question-prompt-label">Напишите личное местоимение</span>
                </div>
                <h2 id="pronouns-prompt" className="question-text pronouns-target">{current.hint}</h2>
                {caseGuidance && (
                  <>
                    <div className="question-subtext pronouns-case-guide">
                      <strong>{caseLabel}</strong> · {caseGuidance.question}
                    </div>
                    {current.case === 'genitiv' && (
                      <div className="question-subtext question-subtext--hint pronouns-genitive-hint">
                        💡 Genitiv личных местоимений встречается редко; чаще его заменяют другими конструкциями.
                      </div>
                    )}
                  </>
                )}
                <form className="pronouns-answer-form" onSubmit={submitAnswer}>
                  <label htmlFor="pronouns-answer">Введите форму по-немецки</label>
                  <input
                    ref={answerInputRef}
                    id="pronouns-answer"
                    name="answer"
                    className="text-input pronouns-answer-input"
                    type="text"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={answer}
                    readOnly={feedback !== null}
                    onChange={(event) => handleInputChange(event.target.value)}
                  />
                  {feedback === null ? (
                    <button key="check" className="btn-primary" type="submit">Проверить</button>
                  ) : (
                    <button key="next" className="btn-primary" type="button" onClick={nextCard} autoFocus={uiSettings.autoFocus}>Дальше (Enter)</button>
                  )}
                </form>
                <EmptySubmitHint show={feedback === null && emptySubmitCount > 0} />
                <FeedbackSlot feedback={feedback} />
                {feedback && caseGuidance && (
                  <div className="word-example pronouns-example" aria-label="Пример употребления">
                    <div lang="de">{caseGuidance.exampleDe}</div>
                    <div className="word-example-translation">{caseGuidance.exampleRu}</div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {isSettingsOpen && (
        <Modal title="Настройки местоимений" onClose={() => setIsSettingsOpen(false)} initialFocus="dialog">
          <div className="modal-body">
            <SRSSettingsSection
              description="Повторяйте формы по системе Лейтнера. Отдельная карточка — местоимение в конкретном падеже."
              keys={cardKeys}
              srsState={srsMap}
              useSRS={useSRS}
              scope={caseMode === 'mixed' ? 'все падежи' : caseLabel}
              resetConfirmText="Сбросить интервальное повторение местоимений?"
              onToggleUseSRS={setUseSRS}
              onResetSRS={resetSRS}
            />
            <ModeUISettings />
          </div>
        </Modal>
      )}
    </>
  );
}
